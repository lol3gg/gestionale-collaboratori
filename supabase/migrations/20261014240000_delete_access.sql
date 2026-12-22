-- Cancellare un accesso non deve cancellare le aziende.
-- Lo storico (chiamate, note, lotti) resta, senza più il riferimento all'account.

alter table public.call_logs drop constraint if exists call_logs_user_id_fkey;
alter table public.call_logs alter column user_id drop not null;
alter table public.call_logs
  add constraint call_logs_user_id_fkey
  foreign key (user_id) references public.profiles (id) on delete set null;

alter table public.company_notes drop constraint if exists company_notes_author_id_fkey;
alter table public.company_notes alter column author_id drop not null;
alter table public.company_notes
  add constraint company_notes_author_id_fkey
  foreign key (author_id) references public.profiles (id) on delete set null;

alter table public.import_batches drop constraint if exists import_batches_created_by_fkey;
alter table public.import_batches alter column created_by drop not null;
alter table public.import_batches
  add constraint import_batches_created_by_fkey
  foreign key (created_by) references public.profiles (id) on delete set null;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'profiles'
  ) then
    alter publication supabase_realtime add table public.profiles;
  end if;
end $$;

alter table public.profiles replica identity full;
