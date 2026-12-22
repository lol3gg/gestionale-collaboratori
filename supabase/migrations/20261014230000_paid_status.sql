-- Pagato chiude un'azienda già accettata: la call è andata bene e hanno pagato.
-- Accettato resta la call fissata. Il conteggio chiamate non include il passaggio a pagato.

alter table public.companies drop constraint if exists companies_status_check;
alter table public.companies add constraint companies_status_check check (
  status in (
    'da_chiamare',
    'non_risponde',
    'da_richiamare',
    'accettato',
    'pagato',
    'rifiutato',
    'numero_errato'
  )
);

alter table public.call_logs drop constraint if exists call_logs_outcome_check;
alter table public.call_logs add constraint call_logs_outcome_check check (
  outcome in (
    'da_chiamare',
    'non_risponde',
    'da_richiamare',
    'accettato',
    'pagato',
    'rifiutato',
    'numero_errato'
  )
);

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
          'callsTotal', (
            select count(*)::int from logs as l
            where l.user_id = p.id and l.outcome <> 'pagato'
          ),
          'callsToday', (
            select count(*)::int from logs as l
            where l.user_id = p.id
              and l.outcome <> 'pagato'
              and l.created_at >= (select day_start from span)
              and l.created_at < (select day_end from span)
          ),
          'callsWeek', (
            select count(*)::int from logs as l
            where l.user_id = p.id
              and l.outcome <> 'pagato'
              and l.created_at >= (select week_start from span)
          ),
          'calls30d', (
            select count(*)::int from logs as l
            where l.user_id = p.id
              and l.outcome <> 'pagato'
              and l.created_at >= (select start_30 from span)
          ),
          'accepted', (select count(*)::int from logs as l where l.user_id = p.id and l.outcome = 'accettato'),
          'paid', (select count(*)::int from logs as l where l.user_id = p.id and l.outcome = 'pagato'),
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
                  where l.user_id = p.id and l.day = gs.d::date and l.outcome <> 'pagato'
                ),
                'accepted', (
                  select count(*)::int from logs as l
                  where l.user_id = p.id and l.day = gs.d::date and l.outcome = 'accettato'
                ),
                'paid', (
                  select count(*)::int from logs as l
                  where l.user_id = p.id and l.day = gs.d::date and l.outcome = 'pagato'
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
