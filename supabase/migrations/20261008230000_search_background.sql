-- =============================================================================
-- Ricerca in background: report copertura + cron tick (se estensioni disponibili)
-- =============================================================================

create or replace function public.get_region_search_report(p_search_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_job_id uuid;
  v_search public.searches%rowtype;
  v_cost numeric;
  v_comuni_done int;
  v_comuni_total int;
  v_dense int;
  v_new int;
  v_dupes int;
  v_errors jsonb;
  v_dense_list jsonb;
begin
  if auth.role() <> 'service_role' and not public.is_admin() then
    raise exception 'Solo admin';
  end if;

  select * into v_search from public.searches where id = p_search_id;
  if not found then
    return jsonb_build_object('error', 'Ricerca non trovata');
  end if;

  select id into v_job_id from public.search_jobs where search_id = p_search_id;

  select coalesce((value #>> '{}')::numeric, 0.032) into v_cost
  from public.app_settings where key = 'places_cost_per_request_eur';
  v_cost := coalesce(v_cost, 0.032);

  select count(distinct comune_id)::int into v_comuni_total
  from public.search_cells where job_id = v_job_id and level = 0;

  select count(*)::int into v_comuni_done
  from (
    select comune_id
    from public.search_cells
    where job_id = v_job_id
    group by comune_id
    having sum(case when status = 'da_fare' then 1 else 0 end) = 0
  ) d;

  select count(*)::int into v_dense
  from public.search_cells
  where job_id = v_job_id and status = 'cella_densa';

  select
    count(*) filter (where not is_duplicate_in_db and added_company_id is not null)::int,
    count(*) filter (where is_duplicate_in_db)::int
  into v_new, v_dupes
  from public.search_results
  where search_id = p_search_id;

  -- Se auto-ingest: conta aziende create dal lotto
  if v_search.import_batch_id is not null then
    select count(*)::int into v_new
    from public.companies
    where import_batch_id = v_search.import_batch_id;
  end if;

  select coalesce(jsonb_agg(row_json order by ord), '[]'::jsonb)
  into v_errors
  from (
    select jsonb_build_object(
      'comune', co.name,
      'province', co.province,
      'error', sc.error_message,
      'level', sc.level
    ) as row_json,
    row_number() over (order by sc.processed_at desc nulls last) as ord
    from public.search_cells sc
    left join public.comuni co on co.id = sc.comune_id
    where sc.job_id = v_job_id and sc.status = 'errore'
    limit 50
  ) e;

  select coalesce(jsonb_agg(jsonb_build_object(
    'comune', co.name,
    'province', co.province,
    'n_risultati', sc.n_risultati,
    'note', sc.error_message
  ) order by sc.n_risultati desc), '[]'::jsonb)
  into v_dense_list
  from public.search_cells sc
  left join public.comuni co on co.id = sc.comune_id
  where sc.job_id = v_job_id and sc.status = 'cella_densa';

  return jsonb_build_object(
    'search_id', p_search_id,
    'regions', to_jsonb(coalesce(v_search.regions, '{}'::text[])),
    'status', v_search.status,
    'comuni_completati', coalesce(v_comuni_done, 0),
    'comuni_totali', coalesce(v_comuni_total, 0),
    'celle_dense', coalesce(v_dense, 0),
    'celle_dense_dettaglio', coalesce(v_dense_list, '[]'::jsonb),
    'aziende_nuove', coalesce(v_new, 0),
    'doppioni_scartati', coalesce(v_dupes, 0),
    'richieste_google', coalesce(v_search.actual_requests, 0),
    'costo_stimato_eur', round(coalesce(v_search.actual_requests, 0) * v_cost, 4),
    'costo_unitario_eur', v_cost,
    'errori_celle', coalesce(v_errors, '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_region_search_report(uuid) from public, anon;
grant execute on function public.get_region_search_report(uuid) to authenticated, service_role;

-- Ricerca attiva per le stesse regioni (anti-duplicato)
create or replace function public.find_active_region_search(
  p_regions text[],
  p_provinces text[] default null
)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_regions text[];
  v_provinces text[];
begin
  if auth.role() <> 'service_role' and not public.is_admin() then
    raise exception 'Solo admin';
  end if;

  v_regions := (
    select coalesce(array_agg(x order by x), '{}')
    from (select distinct btrim(unnest(p_regions)) as x) s
    where x <> ''
  );
  v_provinces := (
    select coalesce(array_agg(x order by x), '{}')
    from (
      select distinct upper(btrim(unnest(coalesce(p_provinces, '{}')))) as x
    ) s
    where x <> ''
  );

  select s.id into v_id
  from public.searches s
  where s.status in ('queued', 'running', 'paused', 'paused_limit')
    and (
      select coalesce(array_agg(r order by r), '{}')
      from (select distinct btrim(x) as r from unnest(coalesce(s.regions, '{}')) as x) t
      where r <> ''
    ) = v_regions
    and (
      select coalesce(array_agg(p order by p), '{}')
      from (
        select distinct upper(btrim(x)) as p from unnest(coalesce(s.provinces, '{}')) as x
      ) t
      where p <> ''
    ) = v_provinces
  order by s.created_at desc
  limit 1;

  return v_id;
end;
$$;

revoke all on function public.find_active_region_search(text[], text[]) from public, anon;
grant execute on function public.find_active_region_search(text[], text[]) to authenticated, service_role;

-- Cron: tick ogni minuto se pg_cron + pg_net sono disponibili.
-- URL e secret vanno in app_settings (impostati dal deploy).
insert into public.app_settings (key, value)
values
  ('search_cron_url', '""'::jsonb),
  ('search_cron_secret', '""'::jsonb)
on conflict (key) do nothing;

do $cron$
begin
  create extension if not exists pg_net with schema extensions;
exception
  when others then
    raise notice 'pg_net non disponibile: %', sqlerrm;
end;
$cron$;

do $cron$
begin
  create extension if not exists pg_cron with schema pg_catalog;
exception
  when others then
    raise notice 'pg_cron non disponibile: %', sqlerrm;
end;
$cron$;

create or replace function public.invoke_search_companies_tick()
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_url text;
  v_secret text;
begin
  select nullif(btrim(value #>> '{}'), '') into v_url
  from public.app_settings where key = 'search_cron_url';
  select nullif(btrim(value #>> '{}'), '') into v_secret
  from public.app_settings where key = 'search_cron_secret';

  if v_url is null or v_secret is null then
    return;
  end if;

  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', v_secret
    ),
    body := jsonb_build_object('action', 'tick')
  );
exception
  when undefined_function then
    raise notice 'net.http_post non disponibile';
  when others then
    raise notice 'invoke_search_companies_tick: %', sqlerrm;
end;
$$;

revoke all on function public.invoke_search_companies_tick() from public, anon, authenticated;
grant execute on function public.invoke_search_companies_tick() to service_role;

do $sched$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'search-companies-tick') then
      perform cron.unschedule('search-companies-tick');
    end if;
    perform cron.schedule(
      'search-companies-tick',
      '* * * * *',
      $job$ select public.invoke_search_companies_tick(); $job$
    );
  end if;
exception
  when others then
    raise notice 'Schedulazione cron saltata: %', sqlerrm;
end;
$sched$;
