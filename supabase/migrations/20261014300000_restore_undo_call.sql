-- undo_call era sparita dal database: il pulsante "Annulla ultimo esito" non salvava.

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
