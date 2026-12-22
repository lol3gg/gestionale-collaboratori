-- Una nuova ricerca non deve mai cancellare aziende di altri lotti.
-- Allinea added_count al conteggio reale e ricalcola dopo delete.

create or replace function public.sync_batch_company_counts(p_batch_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
  v_search uuid;
begin
  if p_batch_id is null then
    return;
  end if;

  select count(*)::int into v_count
  from public.companies
  where import_batch_id = p_batch_id;

  update public.import_batches
  set inserted_count = coalesce(v_count, 0)
  where id = p_batch_id;

  select search_id into v_search
  from public.import_batches
  where id = p_batch_id;

  if v_search is not null then
    update public.searches
    set added_count = coalesce(v_count, 0)
    where id = v_search;
  end if;
end;
$$;

revoke all on function public.sync_batch_company_counts(uuid) from public, anon;
grant execute on function public.sync_batch_company_counts(uuid) to authenticated, service_role;

create or replace function public.tg_companies_sync_batch_counts()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    perform public.sync_batch_company_counts(old.import_batch_id);
    return old;
  end if;

  if tg_op = 'INSERT' then
    perform public.sync_batch_company_counts(new.import_batch_id);
    return new;
  end if;

  if tg_op = 'UPDATE' and old.import_batch_id is distinct from new.import_batch_id then
    perform public.sync_batch_company_counts(old.import_batch_id);
    perform public.sync_batch_company_counts(new.import_batch_id);
  end if;
  return new;
end;
$$;

drop trigger if exists companies_sync_batch_counts on public.companies;
create trigger companies_sync_batch_counts
  after insert or update of import_batch_id or delete
  on public.companies
  for each row
  execute function public.tg_companies_sync_batch_counts();

-- Ricalcola i conteggi già inconsistenti (es. Fermignano 48 vs 13 reali)
do $$
declare
  r record;
begin
  for r in select id from public.import_batches loop
    perform public.sync_batch_company_counts(r.id);
  end loop;
end $$;

-- cancel_import_batch: solo il lotto indicato; aggiorna i conteggi dopo
create or replace function public.cancel_import_batch(p_batch_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted int := 0;
  v_kept int := 0;
  v_kept_assigned int := 0;
  v_kept_called int := 0;
  r record;
  v_has_logs boolean;
begin
  if not public.is_admin() then
    raise exception 'Solo admin';
  end if;

  if not exists (select 1 from public.import_batches where id = p_batch_id) then
    raise exception 'Lotto non trovato';
  end if;

  for r in
    select c.id, c.assigned_to
    from public.companies c
    where c.import_batch_id = p_batch_id
    for update
  loop
    select exists (
      select 1 from public.call_logs cl where cl.company_id = r.id
    ) into v_has_logs;

    if r.assigned_to is not null then
      v_kept := v_kept + 1;
      v_kept_assigned := v_kept_assigned + 1;
    elsif v_has_logs then
      v_kept := v_kept + 1;
      v_kept_called := v_kept_called + 1;
    else
      delete from public.companies where id = r.id;
      v_deleted := v_deleted + 1;
    end if;
  end loop;

  update public.import_batches
  set
    status = case when v_kept > 0 then 'partial_cancel' else 'cancelled' end,
    cancelled_at = now(),
    cancel_deleted = v_deleted,
    cancel_kept = v_kept,
    cancel_summary = jsonb_build_object(
      'deleted', v_deleted,
      'kept', v_kept,
      'kept_assigned', v_kept_assigned,
      'kept_called', v_kept_called
    )
  where id = p_batch_id;

  perform public.sync_batch_company_counts(p_batch_id);

  return jsonb_build_object(
    'deleted', v_deleted,
    'kept', v_kept,
    'kept_assigned', v_kept_assigned,
    'kept_called', v_kept_called
  );
end;
$$;

revoke all on function public.cancel_import_batch(uuid) from public, anon;
grant execute on function public.cancel_import_batch(uuid) to authenticated;
