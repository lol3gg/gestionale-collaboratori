-- Riepilogo del mattino alle 7:30 (ora di Roma) e avviso quando un collaboratore sposta una call.

do $$
declare
  r record;
begin
  for r in
    select con.conname
    from pg_constraint as con
    where con.conrelid = 'public.admin_notices'::regclass
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%kind%'
  loop
    execute format('alter table public.admin_notices drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.admin_notices
  add constraint admin_notices_kind_check
  check (kind in ('signup', 'call', 'presence', 'digest', 'move'));

create or replace function public.send_morning_call_digest()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_local timestamp := now() at time zone 'Europe/Rome';
  v_today date := v_local::date;
  v_week_end date := v_today + (7 - extract(isodow from v_today)::int);
  v_today_lines text;
  v_week_lines text;
  v_body text;
begin
  if auth.uid() is not null and not public.is_admin() then
    return;
  end if;

  if v_local::time < time '07:30' then
    return;
  end if;

  select coalesce(
    string_agg(
      '• ' || to_char(b.starts_at at time zone 'Europe/Rome', 'HH24:MI')
        || ' ' || coalesce(nullif(trim(c.name), ''), 'Azienda')
        || ' · ' || coalesce(nullif(trim(p.full_name), ''), 'Collaboratore'),
      E'\n'
      order by b.starts_at
    ),
    'Nessuna call oggi.'
  )
  into v_today_lines
  from public.explanation_bookings as b
  join public.companies as c on c.id = b.company_id
  left join public.profiles as p on p.id = b.user_id
  where (b.starts_at at time zone 'Europe/Rome')::date = v_today;

  select coalesce(
    string_agg(
      '• ' || to_char(b.starts_at at time zone 'Europe/Rome', 'DD/MM HH24:MI')
        || ' ' || coalesce(nullif(trim(c.name), ''), 'Azienda')
        || ' · ' || coalesce(nullif(trim(p.full_name), ''), 'Collaboratore'),
      E'\n'
      order by b.starts_at
    ),
    'Nessun''altra call in settimana.'
  )
  into v_week_lines
  from public.explanation_bookings as b
  join public.companies as c on c.id = b.company_id
  left join public.profiles as p on p.id = b.user_id
  where (b.starts_at at time zone 'Europe/Rome')::date > v_today
    and (b.starts_at at time zone 'Europe/Rome')::date <= v_week_end;

  v_body := 'Oggi' || E'\n' || v_today_lines || E'\n\n' || 'In settimana' || E'\n' || v_week_lines;

  perform public.queue_admin_notice(
    'digest',
    'digest:' || to_char(v_today, 'YYYY-MM-DD'),
    'Call di oggi',
    v_body,
    '/calendario'
  );
end;
$$;

revoke all on function public.send_morning_call_digest() from public, anon;
grant execute on function public.send_morning_call_digest() to authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'morning-call-digest') then
    perform cron.unschedule('morning-call-digest');
  end if;
end $$;

select cron.schedule(
  'morning-call-digest',
  '30 5,6 * * *',
  $$select public.send_morning_call_digest()$$
);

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

  if not public.explanation_slot_is_valid(p_starts_at) then
    raise exception 'Orario non disponibile';
  end if;

  v_old := v_booking.starts_at;

  update public.explanation_bookings
  set starts_at = p_starts_at,
      ends_at = p_starts_at + interval '45 minutes'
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

revoke all on function public.move_explanation(uuid, timestamptz) from public, anon;
grant execute on function public.move_explanation(uuid, timestamptz) to authenticated;
