-- Calendario call: edilizia (45 min, 17:30–19:30 lun–ven) vs centri estetici (40 min, 05:30–08:10 lun/mer/ven).

create or replace function public.explanation_booking_duration(p_settore_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select case
    when s.slug = 'centri-estetici' then 40
    else 45
  end
  from public.settori as s
  where s.id = p_settore_id;
$$;

revoke all on function public.explanation_booking_duration(uuid) from public, anon;
grant execute on function public.explanation_booking_duration(uuid) to authenticated, service_role;

alter table public.explanation_bookings
  drop constraint if exists explanation_bookings_duration;

alter table public.explanation_bookings
  add constraint explanation_bookings_duration check (
    ends_at = starts_at
      + (public.explanation_booking_duration(settore_id) * interval '1 minute')
  );

alter table public.explanation_bookings
  drop constraint if exists explanation_bookings_window;

alter table public.explanation_bookings
  add constraint explanation_bookings_window check (
    (extract(hour from starts_at at time zone 'Europe/Rome') * 60
      + extract(minute from starts_at at time zone 'Europe/Rome')) >= (5 * 60 + 30)
    and (extract(hour from ends_at at time zone 'Europe/Rome') * 60
      + extract(minute from ends_at at time zone 'Europe/Rome')) <= (21 * 60)
  );

alter table public.explanation_extra_slots
  drop constraint if exists explanation_extra_slots_start_min;

alter table public.explanation_extra_slots
  add constraint explanation_extra_slots_start_min check (
    start_min >= (5 * 60 + 30)
    and start_min % 15 = 0
    and start_min + 45 <= (21 * 60)
  );

alter table public.explanation_blocked_slots
  drop constraint if exists explanation_blocked_slots_start_min;

alter table public.explanation_blocked_slots
  add constraint explanation_blocked_slots_start_min check (
    start_min >= (5 * 60 + 30)
    and start_min % 15 = 0
    and start_min + 45 <= (21 * 60)
  );

drop function if exists public.explanation_slot_is_valid(timestamptz);

create or replace function public.explanation_slot_is_valid(
  p_starts timestamptz,
  p_settore_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_local timestamp;
  v_day date;
  v_dow integer;
  v_start_min integer;
  v_duration integer;
  v_slug text;
  v_day_start integer;
  v_day_end integer;
begin
  if p_starts is null or p_settore_id is null then
    return false;
  end if;
  if p_starts <= now() then
    return false;
  end if;

  select slug into v_slug from public.settori where id = p_settore_id;
  if v_slug is null then
    return false;
  end if;

  v_duration := public.explanation_booking_duration(p_settore_id);

  if v_slug = 'centri-estetici' then
    v_day_start := 5 * 60 + 30;
    v_day_end := 8 * 60 + 10;
  else
    v_day_start := 17 * 60 + 30;
    v_day_end := 19 * 60 + 30;
  end if;

  v_local := p_starts at time zone 'Europe/Rome';
  v_day := v_local::date;
  v_dow := extract(isodow from v_local)::int;

  if v_slug = 'centri-estetici' then
    if v_dow not in (1, 3, 5) then
      return false;
    end if;
  elsif v_dow >= 6 then
    return false;
  end if;

  v_start_min := extract(hour from v_local)::int * 60 + extract(minute from v_local)::int;

  if exists (
    select 1
    from public.explanation_blocked_slots as b
    where b.day = v_day
      and b.start_min = v_start_min
  ) then
    return false;
  end if;

  if v_start_min >= v_day_start
     and v_start_min + v_duration <= v_day_end
     and (v_start_min - v_day_start) % v_duration = 0 then
    return true;
  end if;

  return exists (
    select 1
    from public.explanation_extra_slots as s
    where s.day = v_day
      and s.start_min = v_start_min
  );
end;
$$;

revoke all on function public.explanation_slot_is_valid(timestamptz, uuid) from public, anon;
grant execute on function public.explanation_slot_is_valid(timestamptz, uuid) to authenticated, service_role;

create or replace function public.book_explanation(
  p_company_id uuid,
  p_starts_at timestamptz,
  p_whatsapp text
)
returns public.explanation_bookings
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.require_active_user();
  v_admin boolean := public.is_admin();
  v_company public.companies%rowtype;
  v_booking public.explanation_bookings%rowtype;
  v_whatsapp text := public.normalize_whatsapp(p_whatsapp);
  v_minutes integer;
begin
  if v_whatsapp is null then
    raise exception 'Inserisci un cellulare WhatsApp. Un numero fisso non basta';
  end if;

  select * into v_company from public.companies where id = p_company_id;
  if not found then
    raise exception 'Azienda non trovata';
  end if;

  if not v_admin and v_company.assigned_to <> v_uid then
    raise exception 'Puoi prenotare solo per le aziende assegnate a te';
  end if;

  v_minutes := public.explanation_booking_duration(v_company.settore_id);

  if not public.explanation_slot_is_valid(p_starts_at, v_company.settore_id) then
    raise exception 'Orario non disponibile';
  end if;

  insert into public.explanation_bookings (company_id, user_id, starts_at, ends_at, whatsapp_phone)
  values (
    p_company_id,
    v_uid,
    p_starts_at,
    p_starts_at + (v_minutes * interval '1 minute'),
    v_whatsapp
  )
  returning * into v_booking;

  return v_booking;
exception
  when exclusion_violation then
    raise exception 'Questo orario è già prenotato';
end;
$$;

create or replace function public.move_explanation(
  p_booking_id uuid,
  p_starts_at timestamptz
)
returns public.explanation_bookings
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.require_active_user();
  v_admin boolean := public.is_admin();
  v_booking public.explanation_bookings%rowtype;
  v_old timestamptz;
  v_name text;
  v_company text;
  v_from text;
  v_to text;
  v_minutes integer;
begin
  select * into v_booking from public.explanation_bookings where id = p_booking_id;
  if not found then
    raise exception 'Call non trovata';
  end if;

  if not v_admin and v_booking.user_id <> v_uid then
    raise exception 'Puoi spostare solo le call che hai fissato tu';
  end if;

  if v_booking.starts_at = p_starts_at then
    raise exception 'La call è già in questo orario';
  end if;

  v_minutes := public.explanation_booking_duration(v_booking.settore_id);

  if not public.explanation_slot_is_valid(p_starts_at, v_booking.settore_id) then
    raise exception 'Orario non disponibile';
  end if;

  v_old := v_booking.starts_at;

  update public.explanation_bookings
  set starts_at = p_starts_at,
      ends_at = p_starts_at + (v_minutes * interval '1 minute')
  where id = p_booking_id
  returning * into v_booking;

  if not v_admin then
    select coalesce(nullif(trim(p.full_name), ''), p.email, 'Un collaboratore')
      into v_name
    from public.profiles as p
    where p.id = v_booking.user_id;

    select coalesce(nullif(trim(c.name), ''), 'un''azienda')
      into v_company
    from public.companies as c
    where c.id = v_booking.company_id;

    v_from := to_char(v_old at time zone 'Europe/Rome', 'DD/MM/YYYY alle HH24:MI');
    v_to := to_char(v_booking.starts_at at time zone 'Europe/Rome', 'DD/MM/YYYY alle HH24:MI');

    perform public.queue_admin_notice(
      'move',
      'move:' || v_booking.id::text || ':' || to_char(v_booking.starts_at at time zone 'UTC', 'YYYYMMDDHH24MISS'),
      'Call spostata',
      coalesce(v_name, 'Un collaboratore') || ' ha spostato la call con ' || coalesce(v_company, 'un''azienda')
        || ' dal ' || v_from || ' al ' || v_to || '.',
      '/calendario'
    );
  end if;

  return v_booking;
exception
  when exclusion_violation then
    raise exception 'Questo orario è già prenotato';
end;
$$;