-- Un collaboratore non può più cambiare status o callback_at con un update diretto.
-- Le RPC record_call_outcome e undo_call alzano un flag di transazione che il trigger riconosce.
-- Claim e release (solo assigned_to) e gli update degli admin restano come prima.

create or replace function public.guard_company_collaborator_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;

  if new.status is distinct from old.status
    or new.callback_at is distinct from old.callback_at
  then
    if current_setting('app.via_rpc', true) is distinct from '1' then
      raise exception 'Lo stato e il richiamo si aggiornano solo registrando l''esito';
    end if;
  end if;

  if new.assigned_to is distinct from old.assigned_to then
    if not (
      (old.assigned_to is null and new.assigned_to = auth.uid())
      or (old.assigned_to = auth.uid() and new.assigned_to is null)
    ) then
      raise exception 'Puoi aggiornare solo lo stato e la data del richiamo';
    end if;
  end if;

  if new.name is distinct from old.name
    or new.phone is distinct from old.phone
    or new.email is distinct from old.email
    or new.website is distinct from old.website
    or new.address is distinct from old.address
    or new.city is distinct from old.city
    or new.province is distinct from old.province
    or new.region is distinct from old.region
    or new.employees is distinct from old.employees
    or new.created_at is distinct from old.created_at
    or new.id is distinct from old.id
  then
    raise exception 'Puoi aggiornare solo lo stato e la data del richiamo';
  end if;

  return new;
end;
$$;

drop trigger if exists companies_guard_collaborator_update on public.companies;
create trigger companies_guard_collaborator_update
  before update on public.companies
  for each row
  execute function public.guard_company_collaborator_update();

create or replace function public.record_call_outcome(
  p_company_id uuid,
  p_outcome text,
  p_note text default null,
  p_callback_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.require_active_user();
  v_admin boolean := public.is_admin();
  v_company public.companies%rowtype;
  v_log public.call_logs%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_callback timestamptz := null;
  v_updated int;
  v_claimed int;
  v_max int := public.max_claimed_companies();
begin
  perform set_config('app.via_rpc', '1', true);

  if p_outcome not in (
    'da_chiamare', 'non_risponde', 'da_richiamare', 'accettato', 'pagato', 'rifiutato', 'numero_errato'
  ) then
    raise exception 'Seleziona un esito valido';
  end if;
  if v_note is not null and char_length(v_note) > 2000 then
    raise exception 'La nota non può superare 2000 caratteri';
  end if;

  if p_outcome = 'da_richiamare' then
    if p_callback_at is null then
      raise exception 'Indica data e orario del richiamo';
    end if;
    if p_callback_at <= now() then
      raise exception 'Scegli una data e un orario futuri';
    end if;
    v_callback := p_callback_at;
  end if;

  select * into v_company from public.companies where id = p_company_id for update;
  if not found then
    raise exception 'Azienda non trovata';
  end if;

  if p_outcome = 'pagato' and v_company.status <> 'accettato' then
    raise exception 'Puoi segnare pagato solo un''azienda con la call già fissata';
  end if;

  if not v_admin then
    if v_company.assigned_to is null then
      select count(*)::int into v_claimed
      from public.companies
      where assigned_to = v_uid;
      if v_claimed >= v_max then
        raise exception 'Hai raggiunto il limite di % aziende in carico', v_max;
      end if;

      update public.companies
      set assigned_to = v_uid
      where id = p_company_id
        and assigned_to is null;
      get diagnostics v_updated = row_count;
      if v_updated = 0 then
        raise exception 'Questa azienda è già assegnata a un altro';
      end if;
      select * into v_company from public.companies where id = p_company_id for update;
    elsif v_company.assigned_to <> v_uid then
      raise exception 'Questa azienda è già assegnata a un altro';
    end if;
  end if;

  insert into public.call_logs (company_id, user_id, outcome, note, callback_at)
  values (p_company_id, v_uid, p_outcome, v_note, v_callback)
  returning * into v_log;

  update public.companies
  set status = p_outcome,
      callback_at = v_callback
  where id = p_company_id
  returning * into v_company;

  return jsonb_build_object(
    'company', to_jsonb(v_company),
    'log', to_jsonb(v_log)
  );
end;
$$;

create or replace function public.undo_call(p_log_id uuid)
returns public.companies
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.require_active_user();
  v_admin boolean := public.is_admin();
  v_log public.call_logs%rowtype;
  v_company public.companies%rowtype;
  v_prev public.call_logs%rowtype;
  v_status text;
  v_callback timestamptz;
  v_release boolean := false;
begin
  perform set_config('app.via_rpc', '1', true);

  select * into v_log from public.call_logs where id = p_log_id;
  if not found then
    raise exception 'Chiamata non trovata';
  end if;

  if not v_admin and v_log.user_id <> v_uid then
    raise exception 'Puoi annullare solo le tue chiamate';
  end if;

  select * into v_company from public.companies where id = v_log.company_id for update;
  if not found then
    raise exception 'Azienda non trovata';
  end if;

  if exists (
    select 1
    from public.call_logs as newer
    where newer.company_id = v_log.company_id
      and (
        newer.created_at > v_log.created_at
        or (newer.created_at = v_log.created_at and newer.id > v_log.id)
      )
  ) then
    raise exception 'Puoi annullare solo l''ultima chiamata';
  end if;

  select * into v_prev
  from public.call_logs
  where company_id = v_log.company_id
    and id <> v_log.id
  order by created_at desc, id desc
  limit 1;

  if found then
    v_status := v_prev.outcome;
    v_callback := case when v_prev.outcome = 'da_richiamare' then v_prev.callback_at else null end;
  else
    v_status := 'da_chiamare';
    v_callback := null;
    if v_company.assigned_to = v_log.user_id then
      v_release := true;
    end if;
  end if;

  delete from public.call_logs where id = v_log.id;

  update public.companies
  set status = v_status,
      callback_at = v_callback,
      assigned_to = case when v_release then null else assigned_to end
  where id = v_company.id
  returning * into v_company;

  return v_company;
end;
$$;

revoke all on function public.undo_call(uuid) from public, anon;
grant execute on function public.undo_call(uuid) to authenticated;

notify pgrst, 'reload schema';
