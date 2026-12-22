-- Admin può annullare/nascondere slot vuoti (anche i predefiniti) così i collaboratori non li vedono.

create table if not exists public.explanation_blocked_slots (
  id uuid primary key default gen_random_uuid(),
  day date not null,
  start_min integer not null,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null,
  constraint explanation_blocked_slots_start_min check (
    start_min >= (8 * 60)
    and start_min + 45 <= (21 * 60)
    and start_min % 15 = 0
  ),
  constraint explanation_blocked_slots_unique unique (day, start_min)
);

create index if not exists explanation_blocked_slots_day_idx
  on public.explanation_blocked_slots (day);

alter table public.explanation_blocked_slots enable row level security;

drop policy if exists explanation_blocked_slots_select on public.explanation_blocked_slots;
drop policy if exists explanation_blocked_slots_admin_write on public.explanation_blocked_slots;

create policy explanation_blocked_slots_select
  on public.explanation_blocked_slots for select to authenticated
  using (public.is_active_user());

create policy explanation_blocked_slots_admin_write
  on public.explanation_blocked_slots for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

revoke all on table public.explanation_blocked_slots from anon, public;
grant select on public.explanation_blocked_slots to authenticated;
grant insert, update, delete on public.explanation_blocked_slots to authenticated;
grant all on table public.explanation_blocked_slots to service_role;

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
  v_dow integer;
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
  -- ISO: 1 = lunedì … 7 = domenica
  v_dow := extract(isodow from v_local)::int;
  if v_dow >= 6 then
    return false;
  end if;

  v_start_min := extract(hour from v_local)::int * 60 + extract(minute from v_local)::int;

  if exists (
    select 1
    from public.explanation_blocked_slots as b
    where b.day = v_day
      and b.start_min = v_start_min
  ) then
    return false;
  end if;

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
