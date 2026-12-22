-- =============================================================================
-- Ricerca Places v2: cella_densa, keyword settings, quota atomica
-- =============================================================================

-- Status cella densa (satura sotto ~300 m)
alter table public.search_cells drop constraint if exists search_cells_status_check;
alter table public.search_cells
  add constraint search_cells_status_check check (
    status in (
      'da_fare',
      'fatto',
      'saturo',
      'cella_densa',
      'errore',
      'da_verificare_manualmente'
    )
  );

-- Impostazioni ricerca
insert into public.app_settings (key, value)
values
  (
    'places_search_keywords',
    '["impresa edile","ditta edile","impresa di costruzioni","costruzioni","ristrutturazioni","edilizia","impresa di ristrutturazioni","lavori edili"]'::jsonb
  ),
  ('places_cost_per_request_eur', '0.032'::jsonb),
  ('places_daily_request_limit', '500'::jsonb)
on conflict (key) do nothing;

-- Quota giornaliera atomica (check + bump in una sola transazione)
create or replace function public.consume_places_quota(p_needed integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_limit int;
  v_day date := (timezone('Europe/Rome', now()))::date;
  v_used int;
  v_raw text;
begin
  if p_needed is null or p_needed < 1 then
    return jsonb_build_object('ok', true, 'used', 0, 'limit', 0, 'needed', 0);
  end if;

  select coalesce((value #>> '{}'), '500') into v_raw
  from public.app_settings
  where key = 'places_daily_request_limit';
  v_limit := greatest(coalesce(v_raw::int, 500), 1);

  insert into public.places_usage_daily (day, request_count)
  values (v_day, 0)
  on conflict (day) do nothing;

  select request_count into v_used
  from public.places_usage_daily
  where day = v_day
  for update;

  v_used := coalesce(v_used, 0);

  if v_used + p_needed > v_limit then
    return jsonb_build_object(
      'ok', false,
      'used', v_used,
      'limit', v_limit,
      'needed', p_needed,
      'error', format('Limite giornaliero richieste raggiunto (%s/%s).', v_used, v_limit)
    );
  end if;

  update public.places_usage_daily
  set request_count = v_used + p_needed,
      updated_at = now()
  where day = v_day;

  return jsonb_build_object(
    'ok', true,
    'used', v_used + p_needed,
    'limit', v_limit,
    'needed', p_needed
  );
end;
$$;

revoke all on function public.consume_places_quota(integer) from public, anon, authenticated;
grant execute on function public.consume_places_quota(integer) to service_role;

-- Helper lettura keyword settings
create or replace function public.get_places_search_keywords()
returns text[]
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_val jsonb;
  v_out text[];
begin
  if auth.role() = 'authenticated' and not public.is_admin() then
    raise exception 'Solo admin';
  end if;

  select value into v_val
  from public.app_settings
  where key = 'places_search_keywords';

  if v_val is null or jsonb_typeof(v_val) <> 'array' then
    return array[
      'impresa edile',
      'ditta edile',
      'impresa di costruzioni',
      'costruzioni',
      'ristrutturazioni',
      'edilizia',
      'impresa di ristrutturazioni',
      'lavori edili'
    ];
  end if;

  select coalesce(array_agg(x order by ord), '{}')
  into v_out
  from (
    select btrim(elem) as x, ordinality as ord
    from jsonb_array_elements_text(v_val) with ordinality as t(elem, ordinality)
    where btrim(elem) <> ''
  ) s;

  return coalesce(v_out, '{}');
end;
$$;

revoke all on function public.get_places_search_keywords() from public, anon;
grant execute on function public.get_places_search_keywords() to authenticated, service_role;

create or replace function public.set_places_search_keywords(p_keywords text[])
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean text[];
begin
  perform public.require_active_user();
  if not public.is_admin() then
    raise exception 'Solo admin';
  end if;

  select coalesce(array_agg(distinct btrim(k)), '{}')
  into v_clean
  from unnest(coalesce(p_keywords, '{}')) as k
  where btrim(k) <> '';

  if v_clean is null or array_length(v_clean, 1) is null then
    raise exception 'Inserisci almeno una parola chiave';
  end if;

  insert into public.app_settings (key, value)
  values ('places_search_keywords', to_jsonb(v_clean))
  on conflict (key) do update set value = excluded.value, updated_at = now();

  return v_clean;
end;
$$;

revoke all on function public.set_places_search_keywords(text[]) from public, anon;
grant execute on function public.set_places_search_keywords(text[]) to authenticated;

-- Coverage: include cella_densa
create or replace function public.get_search_coverage(p_search_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_job_id uuid;
  v_comuni_total int;
  v_comuni_done int;
  v_cells_total int;
  v_cells_done int;
  v_cells_pending int;
  v_cells_saturo int;
  v_cells_dense int;
  v_cells_manual int;
  v_cells_error int;
  v_uncovered jsonb;
begin
  if auth.role() <> 'service_role' and not public.is_admin() then
    raise exception 'Solo admin';
  end if;

  select id into v_job_id from public.search_jobs where search_id = p_search_id;
  if v_job_id is null then
    return jsonb_build_object('error', 'Job non trovato');
  end if;

  select count(distinct comune_id)::int into v_comuni_total
  from public.search_cells where job_id = v_job_id and level = 0;

  select count(*)::int into v_comuni_done
  from (
    select comune_id
    from public.search_cells
    where job_id = v_job_id
    group by comune_id
    having sum(case when status = 'da_fare' then 1 else 0 end) = 0
  ) done_comuni;

  select
    count(*)::int,
    count(*) filter (where status in ('fatto', 'saturo', 'cella_densa', 'da_verificare_manualmente'))::int,
    count(*) filter (where status = 'da_fare')::int,
    count(*) filter (where status = 'saturo')::int,
    count(*) filter (where status = 'cella_densa')::int,
    count(*) filter (where status = 'da_verificare_manualmente')::int,
    count(*) filter (where status = 'errore')::int
  into v_cells_total, v_cells_done, v_cells_pending, v_cells_saturo, v_cells_dense, v_cells_manual, v_cells_error
  from public.search_cells
  where job_id = v_job_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'comune_id', co.id,
    'name', co.name,
    'province', co.province,
    'population', co.population,
    'pending_cells', pending.cnt
  ) order by coalesce(co.population, 999999999), co.name), '[]'::jsonb)
  into v_uncovered
  from public.comuni co
  join (
    select comune_id, count(*)::int as cnt
    from public.search_cells
    where job_id = v_job_id and status = 'da_fare'
    group by comune_id
  ) pending on pending.comune_id = co.id;

  return jsonb_build_object(
    'comuni_total', v_comuni_total,
    'comuni_done', v_comuni_done,
    'cells_total', v_cells_total,
    'cells_done', v_cells_done,
    'cells_pending', v_cells_pending,
    'cells_saturo', v_cells_saturo,
    'cells_dense', v_cells_dense,
    'cells_manual_review', v_cells_manual,
    'cells_error', v_cells_error,
    'uncovered_comuni', v_uncovered
  );
end;
$$;

revoke all on function public.get_search_coverage(uuid) from public, anon;
grant execute on function public.get_search_coverage(uuid) to authenticated, service_role;
