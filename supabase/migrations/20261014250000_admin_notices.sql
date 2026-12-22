-- Messaggi per l'amministratore: nuova richiesta, call fissata, collaboratore entrato.

create table public.admin_notices (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('signup', 'call', 'presence')),
  dedupe_key text not null unique,
  title text not null,
  body text not null,
  href text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.admin_notices enable row level security;

create policy admin_notices_select
  on public.admin_notices for select to authenticated
  using (public.is_admin());

revoke all on table public.admin_notices from public, anon;
grant select on table public.admin_notices to authenticated;

create index admin_notices_created_idx on public.admin_notices (created_at desc);

create or replace function public.queue_admin_notice(
  p_kind text,
  p_dedupe_key text,
  p_title text,
  p_body text,
  p_href text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.admin_notices (kind, dedupe_key, title, body, href)
  values (p_kind, p_dedupe_key, p_title, p_body, p_href)
  on conflict (dedupe_key) do nothing;
end;
$$;

revoke all on function public.queue_admin_notice(text, text, text, text, text) from public, anon, authenticated;

create or replace function public.notify_signup_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_role text;
begin
  if new.approval_status is distinct from 'pending' then
    return new;
  end if;
  v_name := coalesce(nullif(trim(new.full_name), ''), new.email, 'Qualcuno');
  v_role := case when new.role = 'admin' then 'amministratore' else 'collaboratore' end;
  perform public.queue_admin_notice(
    'signup',
    'signup:' || new.id::text,
    'Nuova richiesta',
    v_name || ' vuole entrare come ' || v_role || '.',
    '/collaboratori'
  );
  return new;
end;
$$;

drop trigger if exists profiles_notify_signup on public.profiles;
create trigger profiles_notify_signup
  after insert on public.profiles
  for each row
  execute function public.notify_signup_request();

create or replace function public.notify_booked_call()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_company text;
  v_when text;
  v_role text;
begin
  select p.role,
         coalesce(nullif(trim(p.full_name), ''), p.email, 'Un collaboratore')
    into v_role, v_name
  from public.profiles as p
  where p.id = new.user_id;

  if v_role = 'admin' then
    return new;
  end if;

  select coalesce(nullif(trim(c.name), ''), 'un''azienda')
    into v_company
  from public.companies as c
  where c.id = new.company_id;

  v_name := coalesce(v_name, 'Un collaboratore');
  v_company := coalesce(v_company, 'un''azienda');
  v_when := to_char(new.starts_at at time zone 'Europe/Rome', 'DD/MM/YYYY alle HH24:MI');

  perform public.queue_admin_notice(
    'call',
    'call:' || new.id::text,
    'Nuova call',
    v_name || ' ha fissato una call con ' || v_company || ' per il ' || v_when || '.',
    '/calendario'
  );
  return new;
end;
$$;

drop trigger if exists bookings_notify_call on public.explanation_bookings;
create trigger bookings_notify_call
  after insert on public.explanation_bookings
  for each row
  execute function public.notify_booked_call();

create or replace function public.announce_app_entry()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_name text;
  v_role text;
  v_active boolean;
  v_status text;
  v_bucket text;
begin
  if v_uid is null then
    return;
  end if;

  select p.role,
         p.active,
         p.approval_status,
         coalesce(nullif(trim(p.full_name), ''), p.email, 'Un collaboratore')
    into v_role, v_active, v_status, v_name
  from public.profiles as p
  where p.id = v_uid;

  if v_role is distinct from 'collaboratore' or v_active is not true or v_status is distinct from 'approved' then
    return;
  end if;

  v_bucket := floor(extract(epoch from now()) / 1800)::bigint::text;
  perform public.queue_admin_notice(
    'presence',
    'presence:' || v_uid::text || ':' || v_bucket,
    'Collaboratore entrato',
    v_name || ' è entrato nell''app.',
    '/collaboratori'
  );
end;
$$;

revoke all on function public.announce_app_entry() from public, anon;
grant execute on function public.announce_app_entry() to authenticated;

create or replace function public.mark_admin_notices_read(p_id uuid default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Operazione riservata agli amministratori';
  end if;
  update public.admin_notices
  set read_at = now()
  where read_at is null
    and (p_id is null or id = p_id);
end;
$$;

revoke all on function public.mark_admin_notices_read(uuid) from public, anon;
grant execute on function public.mark_admin_notices_read(uuid) to authenticated;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'admin_notices'
  ) then
    alter publication supabase_realtime add table public.admin_notices;
  end if;
end $$;

alter table public.admin_notices replica identity full;
