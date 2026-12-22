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
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'code', t.code,
          'region', t.region,
          'comuni', t.comuni,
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
        exists (
          select 1
          from public.province_search_locks l
          where l.province = c.province
            and l.settore_id = p_settore_id
        ) as covered
      from public.comuni c
      where c.country = 'IT'
        and c.bbox_sw_lat is not null
        and btrim(c.province) <> ''
      group by c.province, c.region
    ) t
  );
end;
$$;

revoke all on function public.list_search_provinces(uuid) from public, anon;
grant execute on function public.list_search_provinces(uuid) to authenticated, service_role;
