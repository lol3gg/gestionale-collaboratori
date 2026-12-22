-- Solo parole chiave legate all'edilizia / imprese di costruzioni
insert into public.app_settings (key, value)
values (
  'places_search_keywords',
  '["impresa edile","ditta edile","impresa di costruzioni","costruzioni","ristrutturazioni","edilizia","impresa di ristrutturazioni","lavori edili"]'::jsonb
)
on conflict (key) do update
set value = excluded.value,
    updated_at = now();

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
