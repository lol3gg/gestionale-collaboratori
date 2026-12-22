-- Statistiche per persona: l'admin vede amministratori e collaboratori,
-- il collaboratore solo le proprie chiamate.

create or replace function public.team_call_stats()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with viewer as (
    select public.require_active_user() as uid, public.is_admin() as is_admin
  ),
  bounds as (
    select (now() at time zone 'Europe/Rome')::date as today
  ),
  span as (
    select
      today,
      today - 13 as from_day,
      (today::timestamp at time zone 'Europe/Rome') as day_start,
      ((today + 1)::timestamp at time zone 'Europe/Rome') as day_end,
      ((today - ((extract(isodow from today)::int) - 1))::timestamp at time zone 'Europe/Rome') as week_start,
      (((today - 29)::timestamp) at time zone 'Europe/Rome') as start_30
    from bounds
  ),
  people as (
    select
      p.id,
      p.full_name,
      p.role,
      p.active,
      coalesce(p.daily_goal, 30) as daily_goal
    from public.profiles as p
    cross join viewer as v
    where p.role in ('admin', 'collaboratore')
      and p.active
      and p.email not ilike 'preview.%'
      and (v.is_admin or p.id = v.uid)
  ),
  logs as (
    select
      l.user_id,
      l.outcome,
      l.created_at,
      (l.created_at at time zone 'Europe/Rome')::date as day
    from public.call_logs as l
    join people as p on p.id = l.user_id
  )
  select jsonb_build_object(
    'fromDay', (select from_day from span),
    'toDay', (select today from span),
    'people', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'userId', p.id,
          'fullName', p.full_name,
          'role', p.role,
          'active', p.active,
          'dailyGoal', p.daily_goal,
          'callsTotal', (select count(*)::int from logs as l where l.user_id = p.id),
          'callsToday', (
            select count(*)::int from logs as l
            where l.user_id = p.id
              and l.created_at >= (select day_start from span)
              and l.created_at < (select day_end from span)
          ),
          'callsWeek', (
            select count(*)::int from logs as l
            where l.user_id = p.id and l.created_at >= (select week_start from span)
          ),
          'calls30d', (
            select count(*)::int from logs as l
            where l.user_id = p.id and l.created_at >= (select start_30 from span)
          ),
          'accepted', (select count(*)::int from logs as l where l.user_id = p.id and l.outcome = 'accettato'),
          'rejected', (select count(*)::int from logs as l where l.user_id = p.id and l.outcome = 'rifiutato'),
          'noAnswer', (select count(*)::int from logs as l where l.user_id = p.id and l.outcome = 'non_risponde'),
          'callback', (select count(*)::int from logs as l where l.user_id = p.id and l.outcome = 'da_richiamare'),
          'wrongNumber', (select count(*)::int from logs as l where l.user_id = p.id and l.outcome = 'numero_errato'),
          'assigned', (select count(*)::int from public.companies as c where c.assigned_to = p.id),
          'days', (
            select coalesce(jsonb_agg(
              jsonb_build_object(
                'day', to_char(gs.d::date, 'YYYY-MM-DD'),
                'calls', (
                  select count(*)::int from logs as l
                  where l.user_id = p.id and l.day = gs.d::date
                ),
                'accepted', (
                  select count(*)::int from logs as l
                  where l.user_id = p.id and l.day = gs.d::date and l.outcome = 'accettato'
                )
              )
              order by gs.d
            ), '[]'::jsonb)
            from generate_series(
              (select from_day from span)::timestamp,
              (select today from span)::timestamp,
              interval '1 day'
            ) as gs(d)
          )
        )
        order by case when p.role = 'admin' then 0 else 1 end, p.full_name
      )
      from people as p
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.team_call_stats() from public, anon;
grant execute on function public.team_call_stats() to authenticated;
