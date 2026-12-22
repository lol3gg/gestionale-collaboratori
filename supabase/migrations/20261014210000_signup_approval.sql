-- Registrazione pubblica: l'account nasce in attesa.
-- Entra solo dopo che un amministratore attivo lo accetta.

alter table public.profiles
  add column if not exists approval_status text not null default 'approved';

alter table public.profiles
  drop constraint if exists profiles_approval_status_check;

alter table public.profiles
  add constraint profiles_approval_status_check
  check (approval_status in ('pending', 'approved', 'rejected'));

comment on column public.profiles.approval_status is
  'pending = registrato e in attesa; approved = può entrare se active; rejected = rifiutato';

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := coalesce(new.raw_user_meta_data ->> 'role', 'collaboratore');
begin
  if v_role not in ('admin', 'collaboratore') then
    v_role := 'collaboratore';
  end if;

  insert into public.profiles (id, full_name, email, role, active, approval_status)
  values (
    new.id,
    coalesce(
      nullif(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      'Utente'
    ),
    coalesce(new.email, ''),
    v_role,
    false,
    'pending'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create or replace function public.my_account_status()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p.id is null then 'missing'
    when p.approval_status = 'pending' then 'pending'
    when p.approval_status = 'rejected' then 'rejected'
    when p.active is not true then 'disabled'
    else 'active'
  end
  from (select auth.uid() as uid) as me
  left join public.profiles as p on p.id = me.uid;
$$;

revoke all on function public.my_account_status() from public, anon;
grant execute on function public.my_account_status() to authenticated;

create or replace function public.guard_profile_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if public.is_admin() then
    return new;
  end if;
  if new.id is distinct from old.id
     or new.role is distinct from old.role
     or new.active is distinct from old.active
     or new.email is distinct from old.email
     or new.created_at is distinct from old.created_at
     or new.daily_goal is distinct from old.daily_goal
     or new.approval_status is distinct from old.approval_status then
    raise exception 'Operazione non consentita';
  end if;
  return new;
end;
$$;

-- Un solo amministratore attivo: l'account indicato da Nicola.
update public.profiles
set
  role = 'admin',
  active = true,
  approval_status = 'approved',
  full_name = 'Nicola Carletti'
where lower(email) = 'nicolacarletti6@gmail.com';

update public.profiles
set active = false
where lower(email) in (
  'nicolacarlettiwork@gmail.com',
  'admin@gestione.local',
  'collaboratore@gestione.local',
  'preview.bypass.ee103ae4@gmail.com'
);
