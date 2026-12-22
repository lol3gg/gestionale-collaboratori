-- Isolamento collaboratori: niente update/log sul pool condiviso;
-- claim/release solo via RPC SECURITY DEFINER.
-- Realtime: gli altri vedono subito slot/aziende presi.

drop policy if exists companies_update_assigned_or_pool on public.companies;

create policy companies_update_assigned
  on public.companies
  for update
  to authenticated
  using (public.is_active_user() and assigned_to = auth.uid())
  with check (public.is_active_user() and assigned_to = auth.uid());

drop policy if exists call_logs_select_assigned_or_pool on public.call_logs;
drop policy if exists call_logs_insert_assigned_or_pool on public.call_logs;
drop policy if exists call_logs_select_own_companies on public.call_logs;
drop policy if exists call_logs_insert_own_companies on public.call_logs;

create policy call_logs_select_own_companies
  on public.call_logs
  for select
  to authenticated
  using (
    public.is_active_user()
    and exists (
      select 1
      from public.companies c
      where c.id = call_logs.company_id
        and c.assigned_to = auth.uid()
    )
  );

create policy call_logs_insert_own_companies
  on public.call_logs
  for insert
  to authenticated
  with check (
    public.is_active_user()
    and user_id = auth.uid()
    and exists (
      select 1
      from public.companies c
      where c.id = call_logs.company_id
        and c.assigned_to = auth.uid()
    )
  );

revoke execute on function public.claim_company(uuid) from anon, public;
revoke execute on function public.release_company(uuid) from anon, public;
revoke execute on function public.record_call_outcome(uuid, text, text, timestamptz) from anon, public;
revoke execute on function public.dashboard_stats() from anon, public;

grant execute on function public.claim_company(uuid) to authenticated;
grant execute on function public.release_company(uuid) to authenticated;
grant execute on function public.record_call_outcome(uuid, text, text, timestamptz) to authenticated;
grant execute on function public.dashboard_stats() to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'companies'
  ) then
    alter publication supabase_realtime add table public.companies;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'explanation_bookings'
  ) then
    alter publication supabase_realtime add table public.explanation_bookings;
  end if;

  if to_regclass('public.explanation_blocked_slots') is not null
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'explanation_blocked_slots'
     ) then
    alter publication supabase_realtime add table public.explanation_blocked_slots;
  end if;

  if to_regclass('public.explanation_extra_slots') is not null
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'explanation_extra_slots'
     ) then
    alter publication supabase_realtime add table public.explanation_extra_slots;
  end if;
end $$;
