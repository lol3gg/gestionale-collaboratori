-- Le RPC security definer non passano dalla RLS.
-- Il trigger blocca insert/update fuori dai settori dell'utente.
-- La coda e i filtri geografici accettano solo il settore richiesto.

create or replace function public.guard_settore_access()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() = 'service_role' or auth.uid() is null then
    return new;
  end if;
  if not public.utente_ha_settore(new.settore_id) then
    raise exception 'Settore non assegnato';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_settore_access() from public, anon, authenticated;

create trigger c_guard_settore_access
  before insert or update on public.companies
  for each row execute function public.guard_settore_access();

create trigger c_guard_settore_access
  before insert or update on public.company_notes
  for each row execute function public.guard_settore_access();

create trigger c_guard_settore_access
  before insert or update on public.call_logs
  for each row execute function public.guard_settore_access();

create trigger c_guard_settore_access
  before insert or update on public.searches
  for each row execute function public.guard_settore_access();

create trigger c_guard_settore_access
  before insert or update on public.search_jobs
  for each row execute function public.guard_settore_access();

create trigger c_guard_settore_access
  before insert or update on public.search_cells
  for each row execute function public.guard_settore_access();

create trigger c_guard_settore_access
  before insert or update on public.search_results
  for each row execute function public.guard_settore_access();

create trigger c_guard_settore_access
  before insert or update on public.import_batches
  for each row execute function public.guard_settore_access();

create trigger c_guard_settore_access
  before insert or update on public.explanation_bookings
  for each row execute function public.guard_settore_access();

drop function if exists public.next_company_for_call(uuid[]);

create or replace function public.next_company_for_call(
  p_settore_id uuid,
  p_skip uuid[] default '{}'
)
returns public.companies
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.require_active_user();
  v_admin boolean := public.is_admin();
  v_today date := (now() at time zone 'Europe/Rome')::date;
  v_day_start timestamptz := (v_today::timestamp at time zone 'Europe/Rome');
  v_day_end timestamptz := ((v_today + 1)::timestamp at time zone 'Europe/Rome');
  v_company public.companies%rowtype;
  v_skip uuid[] := coalesce(p_skip, '{}');
  v_id uuid;
  v_cooldown_h int;
  v_max_attempts int;
  v_claimed int;
  v_max_claimed int := public.max_claimed_companies();
begin
  if not public.utente_ha_settore(p_settore_id) then
    raise exception 'Settore non assegnato';
  end if;

  select coalesce((value #>> '{}')::int, 4) into v_cooldown_h
  from public.app_settings where key = 'call_retry_cooldown_hours';
  v_cooldown_h := greatest(coalesce(v_cooldown_h, 4), 0);

  select coalesce((value #>> '{}')::int, 5) into v_max_attempts
  from public.app_settings where key = 'call_max_no_answer_attempts';
  v_max_attempts := greatest(coalesce(v_max_attempts, 5), 1);

  select c.id into v_id
  from public.companies as c
  where c.settore_id = p_settore_id
    and c.status = 'da_richiamare'
    and c.callback_at is not null
    and c.callback_at < v_day_start
    and (v_admin or c.assigned_to = v_uid)
    and public.company_has_phone(c.phone, c.phone_e164)
    and not (c.id = any (v_skip))
  order by c.callback_at asc, c.name asc
  for update of c skip locked
  limit 1;

  if v_id is null then
    select c.id into v_id
    from public.companies as c
    where c.settore_id = p_settore_id
      and c.status = 'da_richiamare'
      and c.callback_at is not null
      and c.callback_at >= v_day_start
      and c.callback_at < v_day_end
      and (v_admin or c.assigned_to = v_uid)
      and public.company_has_phone(c.phone, c.phone_e164)
      and not (c.id = any (v_skip))
    order by c.callback_at asc, c.name asc
    for update of c skip locked
    limit 1;
  end if;

  if v_id is null then
    select c.id into v_id
    from public.companies as c
    where c.settore_id = p_settore_id
      and c.status = 'non_risponde'
      and (c.assigned_to = v_uid or v_admin)
      and public.company_has_phone(c.phone, c.phone_e164)
      and not (c.id = any (v_skip))
      and (
        select count(*)::int
        from public.call_logs cl
        where cl.company_id = c.id and cl.outcome = 'non_risponde'
      ) < v_max_attempts
      and not exists (
        select 1
        from public.call_logs cl
        where cl.company_id = c.id
          and cl.outcome = 'non_risponde'
          and cl.created_at > now() - make_interval(hours => v_cooldown_h)
      )
    order by c.created_at asc, c.name asc
    for update of c skip locked
    limit 1;
  end if;

  if v_id is null then
    select c.id into v_id
    from public.companies as c
    where c.settore_id = p_settore_id
      and c.status = 'da_chiamare'
      and (
        (v_admin and c.assigned_to is null)
        or (not v_admin and c.assigned_to = v_uid)
      )
      and public.company_has_phone(c.phone, c.phone_e164)
      and not (c.id = any (v_skip))
    order by c.created_at asc, c.name asc
    for update of c skip locked
    limit 1;
  end if;

  if v_id is null then
    return null;
  end if;

  select * into v_company from public.companies where id = v_id;

  if v_company.assigned_to is null then
    if not v_admin then
      select count(*)::int into v_claimed from public.companies where assigned_to = v_uid;
      if v_claimed >= v_max_claimed then
        raise exception 'Hai raggiunto il limite di % aziende in carico', v_max_claimed;
      end if;
    end if;

    update public.companies
    set assigned_to = v_uid
    where id = v_id
      and assigned_to is null;
    get diagnostics v_claimed = row_count;
    if v_claimed = 0 then
      raise exception 'Già assegnata a un altro collaboratore';
    end if;
    select * into v_company from public.companies where id = v_id;
  elsif v_company.assigned_to is distinct from v_uid and not v_admin then
    raise exception 'Già assegnata a un altro collaboratore';
  end if;

  return v_company;
end;
$$;

revoke all on function public.next_company_for_call(uuid, uuid[]) from public, anon;
grant execute on function public.next_company_for_call(uuid, uuid[]) to authenticated;

drop function if exists public.company_geo_options(text, text);

create or replace function public.company_geo_options(
  p_settore_id uuid,
  p_region text default null,
  p_province text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_regions text[];
  v_provinces text[];
  v_cities text[];
begin
  perform public.require_active_user();
  if not public.utente_ha_settore(p_settore_id) then
    raise exception 'Settore non assegnato';
  end if;

  select coalesce(array_agg(x order by x), '{}')
  into v_regions
  from (
    select distinct nullif(btrim(region), '') as x
    from public.companies
    where settore_id = p_settore_id
      and public.company_has_phone(phone, phone_e164)
  ) s
  where x is not null;

  select coalesce(array_agg(x order by x), '{}')
  into v_provinces
  from (
    select distinct nullif(btrim(province), '') as x
    from public.companies
    where settore_id = p_settore_id
      and public.company_has_phone(phone, phone_e164)
      and (p_region is null or btrim(p_region) = '' or region = p_region)
  ) s
  where x is not null;

  select coalesce(array_agg(x order by x), '{}')
  into v_cities
  from (
    select distinct nullif(btrim(city), '') as x
    from public.companies
    where settore_id = p_settore_id
      and public.company_has_phone(phone, phone_e164)
      and (p_region is null or btrim(p_region) = '' or region = p_region)
      and (p_province is null or btrim(p_province) = '' or province = p_province)
  ) s
  where x is not null;

  return jsonb_build_object(
    'regions', to_jsonb(v_regions),
    'provinces', to_jsonb(v_provinces),
    'cities', to_jsonb(v_cities)
  );
end;
$$;

revoke all on function public.company_geo_options(uuid, text, text) from public, anon;
grant execute on function public.company_geo_options(uuid, text, text) to authenticated;
