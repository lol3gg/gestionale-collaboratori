-- =============================================================================
-- RPC: conteggio comuni per regione (verifica seed Italia, Marche ~225)
-- =============================================================================

create or replace function public.comuni_count_by_region()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_rows jsonb;
  v_total int;
begin
  if not public.is_admin() then
    raise exception 'Solo admin';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object('region', t.region, 'comuni', t.comuni)
      order by t.region
    ),
    '[]'::jsonb
  )
  into v_rows
  from (
    select region, count(*)::int as comuni
    from public.comuni
    where country = 'IT'
      and bbox_sw_lat is not null
    group by region
  ) t;

  select count(*)::int into v_total
  from public.comuni
  where country = 'IT'
    and bbox_sw_lat is not null;

  return jsonb_build_object(
    'total', v_total,
    'by_region', v_rows
  );
end;
$$;

revoke all on function public.comuni_count_by_region() from public, anon;
grant execute on function public.comuni_count_by_region() to authenticated;
