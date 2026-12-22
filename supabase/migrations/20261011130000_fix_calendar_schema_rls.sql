-- Allinea schema calendario al frontend e ripristina RLS + RPC.
-- Tabelle live vuote e con colonne diverse (collaborator_id / starts_at su extras).

drop table if exists public.explanation_bookings cascade;
drop table if exists public.explanation_extra_slots cascade;

create table public.explanation_bookings (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint explanation_bookings_duration check (ends_at = starts_at + interval '45 minutes'),
  constraint explanation_bookings_window check (
    (extract(hour from starts_at at time zone 'Europe/Rome') * 60
      + extract(minute from starts_at at time zone 'Europe/Rome')) >= (8 * 60)
    and (extract(hour from ends_at at time zone 'Europe/Rome') * 60
      + extract(minute from ends_at at time zone 'Europe/Rome')) <= (21 * 60)
  ),
  constraint explanation_bookings_no_overlap
    exclude using gist (tstzrange(starts_at, ends_at, '[)') with &&)
);

create index explanation_bookings_starts_at_idx on public.explanation_bookings (starts_at);

create table public.explanation_extra_slots (
  id uuid primary key default gen_random_uuid(),
  day date not null,
  start_min integer not null,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null,
  constraint explanation_extra_slots_start_min check (
    start_min >= (8 * 60)
    and start_min + 45 <= (21 * 60)
    and start_min % 15 = 0
  ),
  constraint explanation_extra_slots_unique unique (day, start_min)
);

create index explanation_extra_slots_day_idx on public.explanation_extra_slots (day);

create or replace function public.explanation_slot_is_valid(p_starts timestamptz)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_local timestamp;
  v_day date;
  v_start_min integer;
  v_default_start integer := 17 * 60 + 30;
  v_default_end integer := 19 * 60 + 30;
begin
  if p_starts is null then
    return false;
  end if;
  if p_starts <= now() then
    return false;
  end if;

  v_local := p_starts at time zone 'Europe/Rome';
  v_day := v_local::date;
  v_start_min := extract(hour from v_local)::int * 60 + extract(minute from v_local)::int;

  if v_start_min >= v_default_start
     and v_start_min + 45 <= v_default_end
     and (v_start_min - v_default_start) % 45 = 0 then
    return true;
  end if;

  return exists (
    select 1
    from public.explanation_extra_slots as s
    where s.day = v_day
      and s.start_min = v_start_min
  );
end;
$$;

create or replace function public.book_explanation(
  p_company_id uuid,
  p_starts_at timestamptz
)
returns public.explanation_bookings
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.require_active_user();
  v_admin boolean := public.is_admin();
  v_company public.companies%rowtype;
  v_booking public.explanation_bookings%rowtype;
begin
  select * into v_company from public.companies where id = p_company_id;
  if not found then
    raise exception 'Azienda non trovata';
  end if;

  if not v_admin and v_company.assigned_to <> v_uid then
    raise exception 'Puoi prenotare solo per le aziende assegnate a te';
  end if;

  if not public.explanation_slot_is_valid(p_starts_at) then
    raise exception 'Orario non disponibile';
  end if;

  insert into public.explanation_bookings (company_id, user_id, starts_at, ends_at)
  values (p_company_id, v_uid, p_starts_at, p_starts_at + interval '45 minutes')
  returning * into v_booking;

  return v_booking;
exception
  when exclusion_violation then
    raise exception 'Questo orario è già prenotato';
end;
$$;

alter table public.explanation_bookings enable row level security;
alter table public.explanation_extra_slots enable row level security;

drop policy if exists explanation_bookings_admin_all on public.explanation_bookings;
drop policy if exists explanation_bookings_select_authenticated on public.explanation_bookings;
drop policy if exists explanation_bookings_insert_own on public.explanation_bookings;
drop policy if exists explanation_bookings_delete_own on public.explanation_bookings;
drop policy if exists explanation_extra_slots_select on public.explanation_extra_slots;
drop policy if exists explanation_extra_slots_admin_write on public.explanation_extra_slots;

create policy explanation_bookings_admin_all
  on public.explanation_bookings for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy explanation_bookings_select_authenticated
  on public.explanation_bookings for select to authenticated
  using (public.is_active_user());

create policy explanation_bookings_insert_own
  on public.explanation_bookings for insert to authenticated
  with check (
    public.is_active_user()
    and user_id = auth.uid()
    and exists (
      select 1 from public.companies as c
      where c.id = explanation_bookings.company_id
        and c.assigned_to = auth.uid()
    )
  );

create policy explanation_bookings_delete_own
  on public.explanation_bookings for delete to authenticated
  using (public.is_active_user() and user_id = auth.uid());

create policy explanation_extra_slots_select
  on public.explanation_extra_slots for select to authenticated
  using (public.is_active_user());

create policy explanation_extra_slots_admin_write
  on public.explanation_extra_slots for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

revoke all on function public.explanation_slot_is_valid(timestamptz) from public, anon;
revoke all on function public.book_explanation(uuid, timestamptz) from public, anon;
grant execute on function public.explanation_slot_is_valid(timestamptz) to authenticated;
grant execute on function public.book_explanation(uuid, timestamptz) to authenticated;

revoke all on table public.explanation_bookings from anon, public;
revoke all on table public.explanation_extra_slots from anon, public;
grant select, insert, delete on public.explanation_bookings to authenticated;
grant select on public.explanation_extra_slots to authenticated;
grant insert, update, delete on public.explanation_extra_slots to authenticated;
grant all on table public.explanation_bookings to service_role;
grant all on table public.explanation_extra_slots to service_role;
