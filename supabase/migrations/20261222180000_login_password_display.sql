-- Password di accesso memorizzata per consultazione in Impostazioni (solo il proprio account).

create table if not exists public.user_login_passwords (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  password text not null,
  updated_at timestamptz not null default now(),
  constraint user_login_passwords_length check (char_length(password) between 6 and 72)
);

alter table public.user_login_passwords enable row level security;

drop policy if exists user_login_passwords_select_own on public.user_login_passwords;
create policy user_login_passwords_select_own
  on public.user_login_passwords
  for select
  to authenticated
  using (public.is_active_user() and user_id = auth.uid());

revoke all on table public.user_login_passwords from anon, public;
grant select on table public.user_login_passwords to authenticated;
grant all on table public.user_login_passwords to service_role;

create or replace function public.save_login_password(p_user_id uuid, p_password text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_user_id is null then
    raise exception 'Utente non valido';
  end if;
  if p_password is null or char_length(p_password) < 6 or char_length(p_password) > 72 then
    raise exception 'Password non valida';
  end if;
  insert into public.user_login_passwords (user_id, password, updated_at)
  values (p_user_id, p_password, now())
  on conflict (user_id) do update
  set password = excluded.password,
      updated_at = now();
end;
$$;

revoke all on function public.save_login_password(uuid, text) from public, anon, authenticated;
grant execute on function public.save_login_password(uuid, text) to service_role;

create or replace function public.save_my_login_password(p_password text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if not public.is_active_user() then
    raise exception 'Sessione non valida';
  end if;
  perform public.save_login_password(v_uid, p_password);
end;
$$;

revoke all on function public.save_my_login_password(text) from public, anon;
grant execute on function public.save_my_login_password(text) to authenticated;

create or replace function public.my_login_password()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select u.password
  from public.user_login_passwords as u
  where u.user_id = auth.uid()
    and public.is_active_user();
$$;

revoke all on function public.my_login_password() from public, anon;
grant execute on function public.my_login_password() to authenticated;