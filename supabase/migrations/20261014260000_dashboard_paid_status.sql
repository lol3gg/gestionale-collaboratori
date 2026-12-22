-- La dashboard deve contare anche Pagato, altrimenti il totale aziende
-- è più alto della somma delle card per stato.
-- Segnare pagato non è una nuova chiamata.

create or replace function public.dashboard_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.require_active_user();
  v_admin boolean := public.is_admin();
  v_today date := (now() at time zone 'Europe/Rome')::date;
  v_day_start timestamptz := (v_today::timestamp at time zone 'Europe/Rome');
  v_day_end timestamptz := ((v_today + 1)::timestamp at time zone 'Europe/Rome');
  v_week_start date := v_today - ((extract(isodow from v_today)::int) - 1);
  v_week_start_ts timestamptz := (v_week_start::timestamp at time zone 'Europe/Rome');
  v_30d timestamptz := ((v_today - 30)::timestamp at time zone 'Europe/Rome');
  v_companies public.companies[];
  v_total int;
  v_assigned int;
  v_calls_today int;
  v_calls_week int;
  v_accepted_today int;
  v_rejected_today int;
  v_accepted_30 int;
  v_rejected_30 int;
  v_daily_goal int;
  v_claimed int;
  v_rate numeric;
begin
  if v_admin then
    v_companies := array(select c from public.companies as c);
  else
    v_companies := array(select c from public.companies as c where c.assigned_to = v_uid);
  end if;

  select count(*) into v_total from unnest(v_companies) as c;
  select count(*) into v_assigned from unnest(v_companies) as c where c.assigned_to is not null;

  select count(*) into v_calls_today
  from public.call_logs as l
  where l.created_at >= v_day_start
    and l.outcome <> 'pagato'
    and (v_admin or l.user_id = v_uid);

  select count(*) into v_calls_week
  from public.call_logs as l
  where l.created_at >= v_week_start_ts
    and l.outcome <> 'pagato'
    and (v_admin or l.user_id = v_uid);

  select count(*) into v_accepted_today
  from public.call_logs as l
  where l.created_at >= v_day_start
    and l.outcome = 'accettato'
    and l.user_id = v_uid;

  select count(*) into v_rejected_today
  from public.call_logs as l
  where l.created_at >= v_day_start
    and l.outcome = 'rifiutato'
    and l.user_id = v_uid;

  select count(*) into v_accepted_30
  from public.call_logs as l
  where l.created_at >= v_30d
    and l.outcome = 'accettato'
    and l.user_id = v_uid;

  select count(*) into v_rejected_30
  from public.call_logs as l
  where l.created_at >= v_30d
    and l.outcome = 'rifiutato'
    and l.user_id = v_uid;

  if (v_accepted_30 + v_rejected_30) = 0 then
    v_rate := null;
  else
    v_rate := round((v_accepted_30::numeric / (v_accepted_30 + v_rejected_30)::numeric) * 100);
  end if;

  select p.daily_goal into v_daily_goal from public.profiles as p where p.id = v_uid;
  v_daily_goal := coalesce(v_daily_goal, 30);

  select count(*)::int into v_claimed
  from public.companies
  where assigned_to = v_uid;

  return jsonb_build_object(
    'total', v_total,
    'assigned', v_assigned,
    'byStatus', (
      select coalesce(jsonb_agg(
        jsonb_build_object(
          'status', s.status,
          'count', (
            select count(*)::int
            from unnest(v_companies) as c
            where c.status = s.status
          )
        )
        order by s.ord
      ), '[]'::jsonb)
      from (
        values
          (1, 'da_chiamare'),
          (2, 'non_risponde'),
          (3, 'da_richiamare'),
          (4, 'accettato'),
          (5, 'pagato'),
          (6, 'rifiutato'),
          (7, 'numero_errato')
      ) as s(ord, status)
    ),
    'callsToday', v_calls_today,
    'callsThisWeek', v_calls_week,
    'acceptedToday', v_accepted_today,
    'rejectedToday', v_rejected_today,
    'acceptanceRate30d', v_rate,
    'dailyGoal', v_daily_goal,
    'claimedCount', v_claimed,
    'claimLimit', public.max_claimed_companies(),
    'ranking', case
      when not v_admin then '[]'::jsonb
      else (
        select coalesce(jsonb_agg(
          jsonb_build_object(
            'user_id', p.id,
            'full_name', p.full_name,
            'accepted', coalesce(a.accepted, 0)
          )
          order by coalesce(a.accepted, 0) desc, p.full_name
        ), '[]'::jsonb)
        from public.profiles as p
        left join (
          select user_id, count(*)::int as accepted
          from public.call_logs
          where outcome = 'accettato'
          group by user_id
        ) as a on a.user_id = p.id
        where p.role = 'collaboratore'
      )
    end,
    'callbacksOverdue', (
      select coalesce(jsonb_agg(
        jsonb_build_object(
          'id', c.id,
          'name', c.name,
          'callback_at', c.callback_at,
          'phone', c.phone
        )
        order by c.callback_at
      ), '[]'::jsonb)
      from unnest(v_companies) as c
      where c.status = 'da_richiamare'
        and c.callback_at is not null
        and c.callback_at < v_day_start
    ),
    'callbacksToday', (
      select coalesce(jsonb_agg(
        jsonb_build_object(
          'id', c.id,
          'name', c.name,
          'callback_at', c.callback_at,
          'phone', c.phone
        )
        order by c.callback_at
      ), '[]'::jsonb)
      from unnest(v_companies) as c
      where c.status = 'da_richiamare'
        and c.callback_at is not null
        and c.callback_at >= v_day_start
        and c.callback_at < v_day_end
    ),
    'callbacksDueCount', (
      select count(*)::int
      from unnest(v_companies) as c
      where c.status = 'da_richiamare'
        and c.callback_at is not null
        and c.callback_at < v_day_end
    )
  );
end;
$$;
