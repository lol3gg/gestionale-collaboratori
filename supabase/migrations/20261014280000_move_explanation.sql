-- Spostare una call cambia solo l'orario: lo slot precedente torna libero.

create or replace function public.move_explanation(
  p_booking_id uuid,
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
  v_booking public.explanation_bookings%rowtype;
begin
  select * into v_booking from public.explanation_bookings where id = p_booking_id;
  if not found then
    raise exception 'Call non trovata';
  end if;

  if not v_admin and v_booking.user_id <> v_uid then
    raise exception 'Puoi spostare solo le call che hai fissato tu';
  end if;

  if v_booking.starts_at = p_starts_at then
    raise exception 'La call è già in questo orario';
  end if;

  if not public.explanation_slot_is_valid(p_starts_at) then
    raise exception 'Orario non disponibile';
  end if;

  update public.explanation_bookings
  set starts_at = p_starts_at,
      ends_at = p_starts_at + interval '45 minutes'
  where id = p_booking_id
  returning * into v_booking;

  return v_booking;
exception
  when exclusion_violation then
    raise exception 'Questo orario è già prenotato';
end;
$$;

revoke all on function public.move_explanation(uuid, timestamptz) from public, anon;
grant execute on function public.move_explanation(uuid, timestamptz) to authenticated;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'company_notes'
  ) then
    alter publication supabase_realtime add table public.company_notes;
  end if;
end $$;
