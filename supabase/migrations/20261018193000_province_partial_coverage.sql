-- Un comune è coperto nel settore se ha celle già elaborate e nessuna cella ancora da fare.
create or replace function public.comuni_coperti(p_settore_id uuid)
returns table (comune_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  select sc.comune_id
  from public.search_cells as sc
  join public.searches as s on s.id = sc.search_id
  where s.settore_id = p_settore_id
  group by sc.comune_id
  having bool_or(sc.status in ('fatto', 'saturo', 'cella_densa'))
     and not bool_or(sc.status = 'da_fare');
$$;

revoke all on function public.comuni_coperti(uuid) from public, anon;
grant execute on function public.comuni_coperti(uuid) to authenticated, service_role;

create or replace function public.list_search_provinces(p_settore_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Solo admin';
  end if;
  if p_settore_id is null then
    raise exception 'Settore non valido';
  end if;

  return (
    with coperti as (
      select comune_id from public.comuni_coperti(p_settore_id)
    )
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'code', t.code,
          'region', t.region,
          'comuni', t.comuni,
          'comuni_fatti', t.comuni_fatti,
          'covered', t.covered
        )
        order by t.region, t.code
      ),
      '[]'::jsonb
    )
    from (
      select
        c.province as code,
        c.region,
        count(*)::int as comuni,
        count(*) filter (where coperti.comune_id is not null)::int as comuni_fatti,
        (
          exists (
            select 1
            from public.province_search_locks as l
            where l.province = c.province
              and l.settore_id = p_settore_id
          )
          or (
            count(*) filter (where coperti.comune_id is not null) = count(*)
            and count(*) > 0
          )
        ) as covered
      from public.comuni as c
      left join coperti on coperti.comune_id = c.id
      where c.country = 'IT'
        and c.bbox_sw_lat is not null
        and btrim(c.province) <> ''
      group by c.province, c.region
    ) t
  );
end;
$$;

create or replace function public.estimate_places_search_regions(
  p_regions text[],
  p_keywords text[],
  p_provinces text[],
  p_settore_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_comuni int;
  v_keywords int;
  v_queries int;
  v_cost numeric;
  v_cost_each numeric;
  v_preview jsonb;
begin
  if not public.is_admin() then
    raise exception 'Solo admin';
  end if;

  select count(*)::int into v_comuni
  from public.comuni as c
  where c.bbox_sw_lat is not null
    and (
      p_regions is null
      or array_length(p_regions, 1) is null
      or c.region = any (p_regions)
    )
    and (
      p_provinces is null
      or array_length(p_provinces, 1) is null
      or c.province = any (p_provinces)
    )
    and (
      p_settore_id is null
      or not exists (
        select 1
        from public.comuni_coperti(p_settore_id) as coperti
        where coperti.comune_id = c.id
      )
    );

  select coalesce(
    jsonb_agg(
      jsonb_build_object('name', c.name, 'province', c.province, 'population', c.population)
      order by coalesce(c.population, 999999999), c.name
    ),
    '[]'::jsonb
  )
  into v_preview
  from (
    select name, province, population
    from public.comuni as c
    where c.bbox_sw_lat is not null
      and (
        p_regions is null
        or array_length(p_regions, 1) is null
        or c.region = any (p_regions)
      )
      and (
        p_provinces is null
        or array_length(p_provinces, 1) is null
        or c.province = any (p_provinces)
      )
      and (
        p_settore_id is null
        or not exists (
          select 1
          from public.comuni_coperti(p_settore_id) as coperti
          where coperti.comune_id = c.id
        )
      )
    order by coalesce(c.population, 999999999), c.name
    limit 80
  ) c;

  v_keywords := greatest(coalesce(array_length(p_keywords, 1), 0), 0);
  v_queries := v_comuni * v_keywords;

  select coalesce((value #>> '{}')::numeric, 0.032) into v_cost_each
  from public.app_settings
  where key = 'places_cost_per_request_eur';

  if v_cost_each is null then
    v_cost_each := 0.032;
  end if;

  v_cost := round(v_queries * v_cost_each, 4);

  return jsonb_build_object(
    'comuni', v_comuni,
    'keywords', v_keywords,
    'queries', v_queries,
    'estimated_cost_eur', v_cost,
    'cost_per_request_eur', v_cost_each,
    'comuni_preview', v_preview
  );
end;
$$;

revoke all on function public.estimate_places_search_regions(text[], text[], text[], uuid) from public, anon;
grant execute on function public.estimate_places_search_regions(text[], text[], text[], uuid) to authenticated, service_role;
