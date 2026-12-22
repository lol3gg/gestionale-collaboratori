-- Una provincia si chiude solo quando una ricerca su quella provincia è completata
-- e ogni azienda con telefono, non doppione, è ancora presente in companies.
-- Una ricerca in pausa, fallita o con risultati non ancora inseriti resta riapribile.

create table if not exists public.province_search_locks (
  province text primary key,
  region text not null default '',
  search_id uuid references public.searches (id) on delete set null,
  locked_at timestamptz not null default now()
);

alter table public.province_search_locks enable row level security;

drop policy if exists province_search_locks_admin_select on public.province_search_locks;
create policy province_search_locks_admin_select
  on public.province_search_locks
  for select
  to authenticated
  using (public.is_admin());

revoke all on table public.province_search_locks from public, anon;
grant select on table public.province_search_locks to authenticated;
grant all on table public.province_search_locks to service_role;

create or replace function public.sync_province_search_lock(p_search_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
  v_provinces text[];
  v_region text;
  v_pending int;
begin
  select s.status, s.provinces, s.region
  into v_status, v_provinces, v_region
  from public.searches s
  where s.id = p_search_id;

  if not found then
    return;
  end if;

  if v_status = 'completed' and coalesce(array_length(v_provinces, 1), 0) > 0 then
    select count(*)::int into v_pending
    from public.search_results r
    where r.search_id = p_search_id
      and r.discarded = false
      and r.is_duplicate_in_db = false
      and r.is_duplicate_in_search = false
      and btrim(coalesce(r.phone, '')) <> ''
      and (
        r.added_company_id is null
        or not exists (
          select 1 from public.companies c where c.id = r.added_company_id
        )
      );

    if v_pending = 0 then
      insert into public.province_search_locks (province, region, search_id)
      select distinct upper(btrim(p)), coalesce(v_region, ''), p_search_id
      from unnest(v_provinces) as p
      where btrim(p) <> ''
      on conflict (province) do nothing;
      return;
    end if;
  end if;

  delete from public.province_search_locks
  where search_id = p_search_id;
end;
$$;

revoke all on function public.sync_province_search_lock(uuid) from public, anon, authenticated;
grant execute on function public.sync_province_search_lock(uuid) to service_role;

create or replace function public.guard_province_search_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
begin
  if coalesce(array_length(new.provinces, 1), 0) = 0 then
    return new;
  end if;

  select l.province into v_code
  from unnest(new.provinces) as p
  join public.province_search_locks l on l.province = upper(btrim(p))
  limit 1;

  if v_code is not null then
    raise exception 'La provincia % è già stata cercata e le aziende sono nel pool', v_code;
  end if;

  return new;
end;
$$;

drop trigger if exists searches_guard_province_insert on public.searches;
create trigger searches_guard_province_insert
  before insert on public.searches
  for each row
  execute function public.guard_province_search_insert();

create or replace function public.searches_sync_province_lock()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status is distinct from old.status then
    perform public.sync_province_search_lock(new.id);
  end if;
  return new;
end;
$$;

drop trigger if exists searches_sync_province_lock on public.searches;
create trigger searches_sync_province_lock
  after update of status on public.searches
  for each row
  execute function public.searches_sync_province_lock();

create or replace function public.search_results_sync_province_lock()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and (
    new.added_company_id is distinct from old.added_company_id
    or new.discarded is distinct from old.discarded
    or new.is_duplicate_in_db is distinct from old.is_duplicate_in_db
  ) then
    perform public.sync_province_search_lock(new.search_id);
  end if;
  return new;
end;
$$;

drop trigger if exists search_results_sync_province_lock on public.search_results;
create trigger search_results_sync_province_lock
  after update of added_company_id, discarded, is_duplicate_in_db on public.search_results
  for each row
  execute function public.search_results_sync_province_lock();

create or replace function public.list_search_provinces()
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

revoke all on function public.list_search_provinces() from public, anon;
grant execute on function public.list_search_provinces() to authenticated, service_role;

revoke all on function public.guard_province_search_insert() from public, anon, authenticated;
revoke all on function public.searches_sync_province_lock() from public, anon, authenticated;
revoke all on function public.search_results_sync_province_lock() from public, anon, authenticated;
