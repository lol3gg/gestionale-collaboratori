-- Separazione pool: il collaboratore vede solo le aziende già assegnate a lui.
-- L'admin continua a pescare dal pool (assigned_to is null) su da_chiamare.

create or replace function public.next_company_for_call(p_skip uuid[] default '{}')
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
  select coalesce((value #>> '{}')::int, 4) into v_cooldown_h
  from public.app_settings where key = 'call_retry_cooldown_hours';
  v_cooldown_h := greatest(coalesce(v_cooldown_h, 4), 0);

  select coalesce((value #>> '{}')::int, 5) into v_max_attempts
  from public.app_settings where key = 'call_max_no_answer_attempts';
  v_max_attempts := greatest(coalesce(v_max_attempts, 5), 1);

  -- 1) Richiami scaduti (assegnati a me)
  select c.id into v_id
  from public.companies as c
  where c.status = 'da_richiamare'
    and c.callback_at is not null
    and c.callback_at < v_day_start
    and (v_admin or c.assigned_to = v_uid)
    and public.company_has_phone(c.phone, c.phone_e164)
    and not (c.id = any (v_skip))
  order by c.callback_at asc, c.name asc
  for update of c skip locked
  limit 1;

  if v_id is null then
    -- 2) Richiami di oggi
    select c.id into v_id
    from public.companies as c
    where c.status = 'da_richiamare'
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
    -- 3) Non risponde: solo proprie (o tutte per admin); cooldown + max tentativi
    select c.id into v_id
    from public.companies as c
    where c.status = 'non_risponde'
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
    -- 4) da_chiamare: admin = solo pool; collaboratore = solo già assegnate
    select c.id into v_id
    from public.companies as c
    where c.status = 'da_chiamare'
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

  -- Assegna atomicamente se era nel pool (solo admin arriva qui con assigned_to null)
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

revoke all on function public.next_company_for_call(uuid[]) from public, anon;
grant execute on function public.next_company_for_call(uuid[]) to authenticated;
