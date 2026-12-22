-- Per fissare una call serve il cellulare WhatsApp a cui mandare il link.

alter table public.explanation_bookings
  add column if not exists whatsapp_phone text;

create or replace function public.normalize_whatsapp(p_raw text)
returns text
language plpgsql
immutable
as $$
declare
  v text := regexp_replace(coalesce(p_raw, ''), '\D', '', 'g');
begin
  if v like '00%' then
    v := substring(v from 3);
  end if;
  if length(v) = 10 and v ~ '^3' then
    v := '39' || v;
  end if;
  if v ~ '^393[0-9]{9}$' then
    return '+' || v;
  end if;
  if v ~ '^39' then
    return null;
  end if;
  if v ~ '^[1-9][0-9]{7,14}$' then
    return '+' || v;
  end if;
  return null;
end;
$$;

drop function if exists public.book_explanation(uuid, timestamptz);

create or replace function public.book_explanation(
  p_company_id uuid,
  p_starts_at timestamptz,
  p_whatsapp text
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
  v_whatsapp text := public.normalize_whatsapp(p_whatsapp);
begin
  if v_whatsapp is null then
    raise exception 'Inserisci un cellulare WhatsApp. Un numero fisso non basta';
  end if;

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

  insert into public.explanation_bookings (company_id, user_id, starts_at, ends_at, whatsapp_phone)
  values (p_company_id, v_uid, p_starts_at, p_starts_at + interval '45 minutes', v_whatsapp)
  returning * into v_booking;

  return v_booking;
exception
  when exclusion_violation then
    raise exception 'Questo orario è già prenotato';
end;
$$;

revoke all on function public.normalize_whatsapp(text) from public, anon;
grant execute on function public.normalize_whatsapp(text) to authenticated;

revoke all on function public.book_explanation(uuid, timestamptz, text) from public, anon;
grant execute on function public.book_explanation(uuid, timestamptz, text) to authenticated;
