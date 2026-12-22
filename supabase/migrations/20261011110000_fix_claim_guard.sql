-- Il trigger collaboratore bloccava anche claim/release (cambio assigned_to).
-- Consenti: pool → me (claim) e me → pool (release).

create or replace function public.guard_company_collaborator_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;

  if new.assigned_to is distinct from old.assigned_to then
    if not (
      (old.assigned_to is null and new.assigned_to = auth.uid())
      or (old.assigned_to = auth.uid() and new.assigned_to is null)
    ) then
      raise exception 'Puoi aggiornare solo lo stato e la data del richiamo';
    end if;
  end if;

  if new.name is distinct from old.name
    or new.phone is distinct from old.phone
    or new.email is distinct from old.email
    or new.website is distinct from old.website
    or new.address is distinct from old.address
    or new.city is distinct from old.city
    or new.province is distinct from old.province
    or new.region is distinct from old.region
    or new.employees is distinct from old.employees
    or new.created_at is distinct from old.created_at
    or new.id is distinct from old.id
  then
    raise exception 'Puoi aggiornare solo lo stato e la data del richiamo';
  end if;

  return new;
end;
$$;
