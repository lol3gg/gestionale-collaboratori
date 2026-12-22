-- Call di spiegazione solo lunedì–venerdì (Europe/Rome).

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
