-- Un collaboratore legge solo il proprio profilo (quindi solo la propria email).
-- I nomi degli altri arrivano da profile_names, senza email.

drop policy if exists profiles_select_active on public.profiles;
drop policy if exists profiles_select_authenticated on public.profiles;

create policy profiles_select_own
  on public.profiles
  for select
  to authenticated
  using (public.is_active_user() and id = auth.uid());

create or replace view public.profile_names
with (security_invoker = false) as
select id, full_name, role, active
from public.profiles;

comment on view public.profile_names is
  'Nomi visibili a chi è loggato. Nessuna email.';

revoke all on table public.profile_names from public, anon;
grant select on table public.profile_names to authenticated;

notify pgrst, 'reload schema';
