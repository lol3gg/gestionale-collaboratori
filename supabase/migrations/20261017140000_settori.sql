-- Settori: edilizia (dati attuali) e centri-estetici.
-- Lo schema di disponibilità e il vincolo anti-sovrapposizione del calendario
-- restano comuni a tutti i settori. explanation_bookings_no_overlap non viene ricreato.

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'explanation_bookings_no_overlap'
      and conrelid = 'public.explanation_bookings'::regclass
  ) then
    raise exception 'Manca il vincolo explanation_bookings_no_overlap';
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Anagrafica settori
-- -----------------------------------------------------------------------------

create table public.settori (
  id uuid primary key default gen_random_uuid(),
  slug text not null,
  nome text not null,
  colore text not null,
  attivo boolean not null default true,
  ordine integer not null default 0,
  created_at timestamptz not null default now(),
  constraint settori_slug_key unique (slug),
  constraint settori_slug_check check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  constraint settori_colore_check check (colore ~ '^#[0-9A-Fa-f]{6}$')
);

insert into public.settori (slug, nome, colore, ordine)
values
  ('edilizia', 'Edilizia', '#2A52D6', 0),
  ('centri-estetici', 'Centri estetici', '#FF4FA3', 1);

create table public.collaboratore_settori (
  user_id uuid not null references public.profiles (id) on delete cascade,
  settore_id uuid not null references public.settori (id) on delete restrict,
  primary key (user_id, settore_id)
);

create index collaboratore_settori_settore_idx
  on public.collaboratore_settori (settore_id);

-- Admin: nessuna riga, vede tutto tramite is_admin().
insert into public.collaboratore_settori (user_id, settore_id)
select p.id, s.id
from public.profiles as p
cross join public.settori as s
where p.role = 'collaboratore'
  and s.slug = 'edilizia';

create or replace function public.utente_ha_settore(p_settore_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin()
    or exists (
      select 1
      from public.collaboratore_settori as cs
      where cs.user_id = auth.uid()
        and cs.settore_id = p_settore_id
    );
$$;

revoke all on function public.utente_ha_settore(uuid) from public, anon;
grant execute on function public.utente_ha_settore(uuid) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Colonna settore
-- -----------------------------------------------------------------------------

alter table public.companies add column settore_id uuid references public.settori (id);
alter table public.company_notes add column settore_id uuid references public.settori (id);
alter table public.call_logs add column settore_id uuid references public.settori (id);
alter table public.searches add column settore_id uuid references public.settori (id);
alter table public.search_jobs add column settore_id uuid references public.settori (id);
alter table public.search_cells add column settore_id uuid references public.settori (id);
alter table public.search_results add column settore_id uuid references public.settori (id);
alter table public.import_batches add column settore_id uuid references public.settori (id);
alter table public.province_search_locks add column settore_id uuid references public.settori (id);
alter table public.explanation_bookings add column settore_id uuid references public.settori (id);

update public.companies
set settore_id = (select id from public.settori where slug = 'edilizia')
where settore_id is null;

update public.searches
set settore_id = (select id from public.settori where slug = 'edilizia')
where settore_id is null;

update public.company_notes as n
set settore_id = c.settore_id
from public.companies as c
where n.company_id = c.id
  and n.settore_id is null;

update public.call_logs as l
set settore_id = c.settore_id
from public.companies as c
where l.company_id = c.id
  and l.settore_id is null;

update public.explanation_bookings as b
set settore_id = c.settore_id
from public.companies as c
where b.company_id = c.id
  and b.settore_id is null;

update public.search_jobs as j
set settore_id = s.settore_id
from public.searches as s
where j.search_id = s.id
  and j.settore_id is null;

update public.search_cells as c
set settore_id = s.settore_id
from public.searches as s
where c.search_id = s.id
  and c.settore_id is null;

update public.search_results as r
set settore_id = s.settore_id
from public.searches as s
where r.search_id = s.id
  and r.settore_id is null;

update public.import_batches as b
set settore_id = s.settore_id
from public.searches as s
where b.search_id = s.id
  and b.settore_id is null;

update public.import_batches
set settore_id = (select id from public.settori where slug = 'edilizia')
where settore_id is null;

update public.province_search_locks as l
set settore_id = s.settore_id
from public.searches as s
where l.search_id = s.id
  and l.settore_id is null;

update public.province_search_locks
set settore_id = (select id from public.settori where slug = 'edilizia')
where settore_id is null;

update public.company_notes
set settore_id = (select id from public.settori where slug = 'edilizia')
where settore_id is null;

update public.call_logs
set settore_id = (select id from public.settori where slug = 'edilizia')
where settore_id is null;

update public.explanation_bookings
set settore_id = (select id from public.settori where slug = 'edilizia')
where settore_id is null;

alter table public.companies alter column settore_id set not null;
alter table public.company_notes alter column settore_id set not null;
alter table public.call_logs alter column settore_id set not null;
alter table public.searches alter column settore_id set not null;
alter table public.search_jobs alter column settore_id set not null;
alter table public.search_cells alter column settore_id set not null;
alter table public.search_results alter column settore_id set not null;
alter table public.import_batches alter column settore_id set not null;
alter table public.province_search_locks alter column settore_id set not null;
alter table public.explanation_bookings alter column settore_id set not null;

create index companies_settore_idx on public.companies (settore_id);
create index company_notes_settore_idx on public.company_notes (settore_id);
create index call_logs_settore_idx on public.call_logs (settore_id);
create index searches_settore_idx on public.searches (settore_id);
create index search_jobs_settore_idx on public.search_jobs (settore_id);
create index search_cells_settore_idx on public.search_cells (settore_id);
create index search_results_settore_idx on public.search_results (settore_id);
create index import_batches_settore_idx on public.import_batches (settore_id);
create index explanation_bookings_settore_idx on public.explanation_bookings (settore_id);

-- Unicità per settore (niente partita IVA).
drop index if exists public.companies_google_place_id_uidx;
create unique index companies_google_place_id_uidx
  on public.companies (google_place_id, settore_id)
  where google_place_id is not null;

drop index if exists public.companies_phone_e164_uidx;
create unique index companies_phone_e164_uidx
  on public.companies (phone_e164, settore_id)
  where phone_e164 is not null;

-- Lock provincia per settore: la stessa provincia può essere cercata in parallelo.
alter table public.province_search_locks drop constraint province_search_locks_pkey;
alter table public.province_search_locks
  add constraint province_search_locks_pkey primary key (province, settore_id);

-- -----------------------------------------------------------------------------
-- Coerenza settore / azienda / ricerca
-- -----------------------------------------------------------------------------

create or replace function public.guard_settore_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE'
     and new.settore_id is distinct from old.settore_id
     and not public.is_admin() then
    raise exception 'Non puoi cambiare settore';
  end if;
  return new;
end;
$$;

create or replace function public.assign_settore_from_company()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_settore uuid;
begin
  select c.settore_id into v_settore
  from public.companies as c
  where c.id = new.company_id;

  if v_settore is null then
    raise exception 'Azienda senza settore';
  end if;

  if new.settore_id is not null and new.settore_id is distinct from v_settore then
    raise exception 'Il settore non coincide con quello dell''azienda';
  end if;

  new.settore_id := v_settore;
  return new;
end;
$$;

create or replace function public.assign_settore_from_search()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_settore uuid;
begin
  if new.search_id is null then
    if new.settore_id is null then
      raise exception 'Settore obbligatorio';
    end if;
    return new;
  end if;

  select s.settore_id into v_settore
  from public.searches as s
  where s.id = new.search_id;

  if v_settore is null then
    raise exception 'Ricerca senza settore';
  end if;

  if new.settore_id is not null and new.settore_id is distinct from v_settore then
    raise exception 'Il settore non coincide con quello della ricerca';
  end if;

  new.settore_id := v_settore;
  return new;
end;
$$;

revoke all on function public.guard_settore_change() from public, anon, authenticated;
revoke all on function public.assign_settore_from_company() from public, anon, authenticated;
revoke all on function public.assign_settore_from_search() from public, anon, authenticated;

create trigger a_assign_settore_company
  before insert or update of company_id, settore_id on public.company_notes
  for each row execute function public.assign_settore_from_company();
create trigger b_guard_settore_change
  before update of settore_id on public.company_notes
  for each row execute function public.guard_settore_change();

create trigger a_assign_settore_company
  before insert or update of company_id, settore_id on public.call_logs
  for each row execute function public.assign_settore_from_company();
create trigger b_guard_settore_change
  before update of settore_id on public.call_logs
  for each row execute function public.guard_settore_change();

create trigger a_assign_settore_company
  before insert or update of company_id, settore_id on public.explanation_bookings
  for each row execute function public.assign_settore_from_company();
create trigger b_guard_settore_change
  before update of settore_id on public.explanation_bookings
  for each row execute function public.guard_settore_change();

create trigger b_guard_settore_change
  before update of settore_id on public.companies
  for each row execute function public.guard_settore_change();

create trigger b_guard_settore_change
  before update of settore_id on public.searches
  for each row execute function public.guard_settore_change();

create trigger a_assign_settore_search
  before insert or update of search_id, settore_id on public.search_jobs
  for each row execute function public.assign_settore_from_search();
create trigger b_guard_settore_change
  before update of settore_id on public.search_jobs
  for each row execute function public.guard_settore_change();

create trigger a_assign_settore_search
  before insert or update of search_id, settore_id on public.search_cells
  for each row execute function public.assign_settore_from_search();
create trigger b_guard_settore_change
  before update of settore_id on public.search_cells
  for each row execute function public.guard_settore_change();

create trigger a_assign_settore_search
  before insert or update of search_id, settore_id on public.search_results
  for each row execute function public.assign_settore_from_search();
create trigger b_guard_settore_change
  before update of settore_id on public.search_results
  for each row execute function public.guard_settore_change();

create trigger a_assign_settore_search
  before insert or update of search_id, settore_id on public.import_batches
  for each row execute function public.assign_settore_from_search();
create trigger b_guard_settore_change
  before update of settore_id on public.import_batches
  for each row execute function public.guard_settore_change();

-- -----------------------------------------------------------------------------
-- Keyword Google per settore
-- -----------------------------------------------------------------------------

create table public.settore_keywords (
  settore_id uuid primary key references public.settori (id) on delete cascade,
  keywords text[] not null default '{}',
  updated_at timestamptz not null default now()
);

insert into public.settore_keywords (settore_id, keywords)
select s.id,
  coalesce((
    select array_agg(btrim(elem) order by ord)
    from public.app_settings as a
    cross join lateral jsonb_array_elements_text(a.value) with ordinality as t(elem, ord)
    where a.key = 'places_search_keywords'
      and jsonb_typeof(a.value) = 'array'
      and btrim(elem) <> ''
  ), '{}'::text[])
from public.settori as s
where s.slug = 'edilizia';

insert into public.settore_keywords (settore_id, keywords)
select s.id, '{}'::text[]
from public.settori as s
where s.slug = 'centri-estetici';

drop function if exists public.get_places_search_keywords();
drop function if exists public.set_places_search_keywords(text[]);

create or replace function public.get_places_search_keywords(p_settore_id uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_out text[];
begin
  if auth.role() = 'authenticated' then
    perform public.require_active_user();
    if not public.utente_ha_settore(p_settore_id) then
      raise exception 'Settore non assegnato';
    end if;
  end if;

  select k.keywords into v_out
  from public.settore_keywords as k
  where k.settore_id = p_settore_id;

  return coalesce(v_out, '{}'::text[]);
end;
$$;

create or replace function public.set_places_search_keywords(
  p_settore_id uuid,
  p_keywords text[]
)
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean text[];
begin
  perform public.require_active_user();
  if not public.is_admin() then
    raise exception 'Solo admin';
  end if;
  if not public.utente_ha_settore(p_settore_id) then
    raise exception 'Settore non assegnato';
  end if;

  select coalesce(array_agg(btrim(k) order by ord), '{}')
  into v_clean
  from unnest(coalesce(p_keywords, '{}'::text[])) with ordinality as t(k, ord)
  where btrim(k) <> '';

  insert into public.settore_keywords (settore_id, keywords)
  values (p_settore_id, coalesce(v_clean, '{}'::text[]))
  on conflict (settore_id) do update
  set keywords = excluded.keywords,
      updated_at = now();

  return coalesce(v_clean, '{}'::text[]);
end;
$$;

revoke all on function public.get_places_search_keywords(uuid) from public, anon;
grant execute on function public.get_places_search_keywords(uuid) to authenticated, service_role;
revoke all on function public.set_places_search_keywords(uuid, text[]) from public, anon;
grant execute on function public.set_places_search_keywords(uuid, text[]) to authenticated;

-- -----------------------------------------------------------------------------
-- Dedupe e import limitati al settore
-- -----------------------------------------------------------------------------

drop function if exists public.find_similar_company(text, text, text, uuid);

create or replace function public.find_similar_company(
  p_name text,
  p_city text,
  p_address text,
  p_exclude_id uuid default null,
  p_settore_id uuid default null
)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  select c.id into v_id
  from public.companies as c
  where (p_exclude_id is null or c.id <> p_exclude_id)
    and (p_settore_id is null or c.settore_id = p_settore_id)
    and similarity(lower(trim(c.name)), lower(trim(p_name))) >= 0.55
    and (
      (
        coalesce(trim(p_city), '') <> ''
        and lower(trim(c.city)) = lower(trim(p_city))
      )
      or (
        coalesce(trim(p_address), '') <> ''
        and coalesce(trim(c.address), '') <> ''
        and similarity(lower(c.address), lower(p_address)) >= 0.5
      )
    )
  order by similarity(lower(trim(c.name)), lower(trim(p_name))) desc
  limit 1;

  return v_id;
end;
$$;

revoke all on function public.find_similar_company(text, text, text, uuid, uuid) from public, anon;
grant execute on function public.find_similar_company(text, text, text, uuid, uuid) to authenticated, service_role;

drop function if exists public.import_companies(jsonb, text);

create or replace function public.import_companies(
  p_rows jsonb,
  p_policy text default 'skip',
  p_settore_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row jsonb;
  v_line int;
  v_name text;
  v_phone_raw text;
  v_phone text;
  v_phone_e164 text;
  v_email text;
  v_website text;
  v_address text;
  v_city text;
  v_province text;
  v_region text;
  v_country text;
  v_employees int;
  v_existing public.companies%rowtype;
  v_hit boolean;
  v_imported int := 0;
  v_updated int := 0;
  v_skipped int := 0;
  v_errors jsonb := '[]'::jsonb;
begin
  perform public.require_active_user();
  if not public.is_admin() then
    raise exception 'Solo l’admin può importare aziende';
  end if;
  if p_settore_id is null or not public.utente_ha_settore(p_settore_id) then
    raise exception 'Settore non assegnato';
  end if;
  if not exists (select 1 from public.settori where id = p_settore_id and attivo) then
    raise exception 'Settore non attivo';
  end if;
  if p_policy not in ('skip', 'update') then
    raise exception 'Policy non valida (skip|update)';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'rows deve essere un array JSON';
  end if;

  for v_row in select * from jsonb_array_elements(p_rows)
  loop
    begin
      v_line := coalesce((v_row ->> 'line')::int, 0);
      v_name := btrim(coalesce(v_row ->> 'name', ''));
      v_phone_raw := coalesce(v_row ->> 'phone', '');
      v_phone := btrim(v_phone_raw);
      v_phone_e164 := public.normalize_phone(v_phone_raw);
      v_email := nullif(lower(btrim(coalesce(v_row ->> 'email', ''))), '');
      v_website := btrim(coalesce(v_row ->> 'website', ''));
      v_address := nullif(btrim(coalesce(v_row ->> 'address', '')), '');
      v_city := btrim(coalesce(v_row ->> 'city', ''));
      v_province := upper(btrim(coalesce(v_row ->> 'province', '')));
      v_region := btrim(coalesce(v_row ->> 'region', ''));
      v_country := coalesce(nullif(upper(btrim(coalesce(v_row ->> 'country', ''))), ''), 'IT');
      v_employees := null;

      if v_row ? 'employees' and nullif(v_row ->> 'employees', '') is not null then
        v_employees := (v_row ->> 'employees')::int;
      end if;

      if v_name = '' then
        raise exception 'Nome obbligatorio';
      end if;

      v_hit := false;

      if v_phone_e164 is not null then
        select * into v_existing
        from public.companies
        where phone_e164 = v_phone_e164
          and settore_id = p_settore_id
        limit 1;
        v_hit := found;
      end if;

      if not v_hit
         and v_address is not null
         and public.normalize_company_text(v_address) <> '' then
        select * into v_existing
        from public.companies
        where settore_id = p_settore_id
          and public.normalize_company_text(name) = public.normalize_company_text(v_name)
          and public.normalize_company_text(coalesce(address, '')) = public.normalize_company_text(v_address)
        limit 1;
        v_hit := found;
      end if;

      if v_hit then
        if p_policy = 'skip' then
          v_skipped := v_skipped + 1;
        else
          update public.companies
          set name = v_name,
              phone = v_phone,
              email = v_email,
              website = v_website,
              address = v_address,
              city = v_city,
              province = v_province,
              region = v_region,
              country = v_country,
              employees = v_employees
          where id = v_existing.id
            and settore_id = p_settore_id;
          v_updated := v_updated + 1;
        end if;
      else
        insert into public.companies (
          name, phone, email, website, address, city, province, region, country,
          employees, settore_id
        ) values (
          v_name, v_phone, v_email, v_website, v_address, v_city, v_province, v_region, v_country,
          v_employees, p_settore_id
        );
        v_imported := v_imported + 1;
      end if;
    exception
      when unique_violation then
        v_skipped := v_skipped + 1;
      when others then
        v_errors := v_errors || jsonb_build_array(
          jsonb_build_object('line', v_line, 'message', SQLERRM)
        );
    end;
  end loop;

  return jsonb_build_object(
    'imported', v_imported,
    'updated', v_updated,
    'skipped', v_skipped,
    'errors', v_errors
  );
end;
$$;

revoke all on function public.import_companies(jsonb, text, uuid) from public, anon;
grant execute on function public.import_companies(jsonb, text, uuid) to authenticated;

create or replace function public.ingest_search_results_to_companies(
  p_ids uuid[],
  p_batch_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inserted int := 0;
  v_duplicates int := 0;
  v_doubtful int := 0;
  v_skipped int := 0;
  v_no_phone int := 0;
  r record;
  v_company_id uuid;
  v_similar uuid;
  v_phone_e164 text;
  v_settore uuid;
  v_is_service boolean := (auth.role() = 'service_role');
begin
  if not v_is_service then
    perform public.require_active_user();
    if not public.is_admin() then
      raise exception 'Solo gli amministratori possono aggiungere aziende dalla ricerca';
    end if;
  end if;

  if p_ids is null or array_length(p_ids, 1) is null then
    return jsonb_build_object(
      'inserted', 0, 'duplicates', 0, 'doubtful', 0, 'skipped', 0, 'without_phone', 0
    );
  end if;

  for r in
    select sr.*, s.settore_id as search_settore_id
    from public.search_results as sr
    join public.searches as s on s.id = sr.search_id
    where sr.id = any (p_ids)
      and sr.discarded = false
      and sr.added_company_id is null
    for update of sr
  loop
    v_settore := r.search_settore_id;
    if not v_is_service and not public.utente_ha_settore(v_settore) then
      raise exception 'Settore non assegnato';
    end if;

    if r.is_duplicate_in_db then
      v_duplicates := v_duplicates + 1;
      continue;
    end if;

    v_phone_e164 := coalesce(nullif(r.phone_normalized, ''), public.normalize_phone(r.phone));

    if r.google_place_id is not null and exists (
      select 1 from public.companies as c
      where c.google_place_id = r.google_place_id
        and c.settore_id = v_settore
    ) then
      v_duplicates := v_duplicates + 1;
      update public.search_results set is_duplicate_in_db = true where id = r.id;
      continue;
    end if;

    if v_phone_e164 is not null and exists (
      select 1 from public.companies as c
      where c.phone_e164 = v_phone_e164
        and c.settore_id = v_settore
    ) then
      v_duplicates := v_duplicates + 1;
      update public.search_results
      set is_duplicate_in_db = true,
          phone_normalized = v_phone_e164
      where id = r.id;
      continue;
    end if;

    if coalesce(r.address, '') <> ''
       and exists (
         select 1
         from public.companies as c
         where c.settore_id = v_settore
           and public.normalize_company_text(c.name) = public.normalize_company_text(r.name)
           and public.normalize_company_text(coalesce(c.address, '')) = public.normalize_company_text(r.address)
       ) then
      v_duplicates := v_duplicates + 1;
      update public.search_results set is_duplicate_in_db = true where id = r.id;
      continue;
    end if;

    v_similar := public.find_similar_company(r.name, r.city, r.address, null, v_settore);

    begin
      insert into public.companies (
        name, phone, email, website, address, city, province, region, country,
        employees, status, assigned_to, google_place_id, source, fetched_at,
        import_batch_id, possible_duplicate, similar_company_id, duplicate_note,
        settore_id
      ) values (
        r.name,
        coalesce(nullif(r.phone, ''), ''),
        null,
        coalesce(r.website, ''),
        r.address,
        coalesce(r.city, ''),
        coalesce(r.province, ''),
        coalesce(r.region, ''),
        coalesce(r.country, 'IT'),
        null,
        'da_chiamare',
        null,
        r.google_place_id,
        'google_places',
        r.fetched_at,
        p_batch_id,
        v_similar is not null,
        v_similar,
        case when v_similar is not null then 'Possibile doppione: nome simile nello stesso comune/indirizzo' else null end,
        v_settore
      )
      returning id into v_company_id;
    exception
      when unique_violation then
        v_duplicates := v_duplicates + 1;
        update public.search_results set is_duplicate_in_db = true where id = r.id;
        continue;
    end;

    update public.search_results
    set
      added_company_id = v_company_id,
      possible_duplicate = (v_similar is not null),
      similar_company_id = v_similar,
      phone_normalized = coalesce(v_phone_e164, phone_normalized),
      auto_added = coalesce(
        (select auto_add from public.import_batches where id = p_batch_id),
        false
      )
    where id = r.id;

    v_inserted := v_inserted + 1;
    if v_similar is not null then
      v_doubtful := v_doubtful + 1;
    end if;
    if coalesce(nullif(r.phone, ''), '') = '' then
      v_no_phone := v_no_phone + 1;
    end if;
  end loop;

  if p_batch_id is not null then
    update public.import_batches as b
    set
      inserted_count = coalesce((
        select count(*)::int from public.companies as c where c.import_batch_id = b.id
      ), 0),
      duplicates_doubtful = coalesce((
        select count(*)::int from public.companies as c
        where c.import_batch_id = b.id and c.possible_duplicate
      ), 0),
      without_phone = coalesce((
        select count(*)::int from public.companies as c
        where c.import_batch_id = b.id and c.phone = ''
      ), 0)
    where b.id = p_batch_id;
  end if;

  update public.searches as s
  set added_count = coalesce((
    select count(*)::int from public.search_results as sr
    where sr.search_id = s.id and sr.added_company_id is not null
  ), 0)
  where s.id in (
    select distinct search_id from public.search_results where id = any (p_ids)
  );

  return jsonb_build_object(
    'inserted', v_inserted,
    'duplicates', v_duplicates,
    'doubtful', v_doubtful,
    'skipped', v_skipped,
    'without_phone', v_no_phone
  );
end;
$$;

create or replace function public.insert_search_places(
  p_search_id uuid,
  p_places jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_place jsonb;
  v_place_id text;
  v_name text;
  v_phone_raw text;
  v_phone text;
  v_phone_e164 text;
  v_website text;
  v_address text;
  v_city text;
  v_province text;
  v_region text;
  v_country text;
  v_status text;
  v_dup_db boolean;
  v_inserted int := 0;
  v_new_unique int := 0;
  v_safe_dupes int := 0;
  v_result_ids uuid[] := '{}';
  v_id uuid;
  v_now timestamptz := now();
  v_settore uuid;
  v_is_service boolean := (auth.role() = 'service_role');
begin
  if not v_is_service then
    perform public.require_active_user();
    if not public.is_admin() then
      raise exception 'Solo admin';
    end if;
  end if;

  select s.settore_id into v_settore
  from public.searches as s
  where s.id = p_search_id;

  if v_settore is null then
    raise exception 'Ricerca non trovata';
  end if;

  if not v_is_service and not public.utente_ha_settore(v_settore) then
    raise exception 'Settore non assegnato';
  end if;

  if p_places is null or jsonb_typeof(p_places) <> 'array' then
    return jsonb_build_object(
      'inserted', 0, 'new_unique', 0, 'safe_dupes', 0, 'result_ids', '[]'::jsonb
    );
  end if;

  for v_place in select * from jsonb_array_elements(p_places)
  loop
    v_place_id := nullif(btrim(coalesce(v_place ->> 'google_place_id', '')), '');
    v_name := btrim(coalesce(v_place ->> 'name', ''));
    if v_name = '' then
      continue;
    end if;

    if v_place_id is not null and exists (
      select 1 from public.search_results as sr
      where sr.search_id = p_search_id
        and sr.google_place_id = v_place_id
    ) then
      continue;
    end if;

    v_phone_raw := coalesce(v_place ->> 'phone', '');
    v_phone := btrim(v_phone_raw);
    v_phone_e164 := public.normalize_phone(v_phone_raw);
    v_website := btrim(coalesce(v_place ->> 'website', ''));
    v_address := nullif(btrim(coalesce(v_place ->> 'address', '')), '');
    v_city := btrim(coalesce(v_place ->> 'city', ''));
    v_province := upper(btrim(coalesce(v_place ->> 'province', '')));
    v_region := btrim(coalesce(v_place ->> 'region', ''));
    v_country := coalesce(nullif(upper(btrim(coalesce(v_place ->> 'country', ''))), ''), 'IT');
    v_status := coalesce(nullif(btrim(coalesce(v_place ->> 'business_status', '')), ''), 'OPERATIONAL');

    v_dup_db := false;

    if v_place_id is not null and exists (
      select 1 from public.companies as c
      where c.google_place_id = v_place_id
        and c.settore_id = v_settore
    ) then
      v_dup_db := true;
    end if;

    if not v_dup_db and v_phone_e164 is not null and exists (
      select 1 from public.companies as c
      where c.phone_e164 = v_phone_e164
        and c.settore_id = v_settore
    ) then
      v_dup_db := true;
    end if;

    if not v_dup_db
       and v_address is not null
       and public.normalize_company_text(v_address) <> ''
       and exists (
         select 1 from public.companies as c
         where c.settore_id = v_settore
           and public.normalize_company_text(c.name) = public.normalize_company_text(v_name)
           and public.normalize_company_text(coalesce(c.address, '')) = public.normalize_company_text(v_address)
       ) then
      v_dup_db := true;
    end if;

    if v_place_id is not null then
      v_new_unique := v_new_unique + 1;
    end if;
    if v_dup_db then
      v_safe_dupes := v_safe_dupes + 1;
    end if;

    insert into public.search_results (
      search_id, google_place_id, name, phone, phone_normalized, website,
      address, city, province, region, country, business_status,
      is_duplicate_in_db, is_duplicate_in_search, fetched_at
    ) values (
      p_search_id,
      v_place_id,
      v_name,
      v_phone,
      coalesce(v_phone_e164, ''),
      v_website,
      v_address,
      v_city,
      v_province,
      v_region,
      v_country,
      v_status,
      v_dup_db,
      false,
      v_now
    )
    returning id into v_id;

    v_inserted := v_inserted + 1;
    if not v_dup_db then
      v_result_ids := v_result_ids || v_id;
    end if;
  end loop;

  return jsonb_build_object(
    'inserted', v_inserted,
    'new_unique', v_new_unique,
    'safe_dupes', v_safe_dupes,
    'result_ids', to_jsonb(v_result_ids)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Lock provincia per settore
-- -----------------------------------------------------------------------------

create or replace function public.sync_province_search_lock(p_search_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
  v_provinces text[];
  v_region text;
  v_settore uuid;
  v_pending int;
begin
  select s.status, s.provinces, s.region, s.settore_id
  into v_status, v_provinces, v_region, v_settore
  from public.searches as s
  where s.id = p_search_id;

  if not found then
    return;
  end if;

  if v_status = 'completed' and coalesce(array_length(v_provinces, 1), 0) > 0 then
    select count(*)::int into v_pending
    from public.search_results as r
    where r.search_id = p_search_id
      and r.discarded = false
      and r.is_duplicate_in_db = false
      and r.is_duplicate_in_search = false
      and btrim(coalesce(r.phone, '')) <> ''
      and (
        r.added_company_id is null
        or not exists (
          select 1 from public.companies as c where c.id = r.added_company_id
        )
      );

    if v_pending = 0 then
      insert into public.province_search_locks (province, region, search_id, settore_id)
      select distinct upper(btrim(p)), coalesce(v_region, ''), p_search_id, v_settore
      from unnest(v_provinces) as p
      where btrim(p) <> ''
      on conflict (province, settore_id) do nothing;
      return;
    end if;
  end if;

  delete from public.province_search_locks
  where search_id = p_search_id;
end;
$$;

create or replace function public.guard_province_search_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
begin
  if coalesce(array_length(new.provinces, 1), 0) = 0 or new.settore_id is null then
    return new;
  end if;

  select l.province into v_code
  from unnest(new.provinces) as p
  join public.province_search_locks as l
    on l.province = upper(btrim(p))
   and l.settore_id = new.settore_id
  limit 1;

  if v_code is not null then
    raise exception 'La provincia % è già stata cercata e le aziende sono nel pool', v_code;
  end if;

  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Calendario: dettagli solo nel proprio settore, intervalli per gli altri
-- Il vincolo explanation_bookings_no_overlap resta quello già presente.
-- -----------------------------------------------------------------------------

create or replace function public.slot_occupati(
  p_from timestamptz,
  p_to timestamptz
)
returns table (starts_at timestamptz, ends_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select b.starts_at, b.ends_at
  from public.explanation_bookings as b
  where public.is_active_user()
    and b.starts_at < p_to
    and b.ends_at > p_from
    and not public.utente_ha_settore(b.settore_id);
$$;

revoke all on function public.slot_occupati(timestamptz, timestamptz) from public, anon;
grant execute on function public.slot_occupati(timestamptz, timestamptz) to authenticated;

-- -----------------------------------------------------------------------------
-- RLS: il controllo di settore si aggiunge alle regole già presenti
-- -----------------------------------------------------------------------------

alter table public.settori enable row level security;
alter table public.collaboratore_settori enable row level security;
alter table public.settore_keywords enable row level security;

drop policy if exists settori_select on public.settori;
create policy settori_select
  on public.settori
  for select
  to authenticated
  using (
    public.is_active_user()
    and (
      public.is_admin()
      or exists (
        select 1
        from public.collaboratore_settori as cs
        where cs.user_id = auth.uid()
          and cs.settore_id = settori.id
      )
    )
  );

drop policy if exists settori_admin_all on public.settori;
create policy settori_admin_all
  on public.settori
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists collaboratore_settori_select on public.collaboratore_settori;
create policy collaboratore_settori_select
  on public.collaboratore_settori
  for select
  to authenticated
  using (
    public.is_active_user()
    and (public.is_admin() or user_id = auth.uid())
  );

drop policy if exists collaboratore_settori_admin_write on public.collaboratore_settori;
create policy collaboratore_settori_admin_write
  on public.collaboratore_settori
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists settore_keywords_admin_all on public.settore_keywords;
create policy settore_keywords_admin_all
  on public.settore_keywords
  for all
  to authenticated
  using (public.is_admin() and public.utente_ha_settore(settore_id))
  with check (public.is_admin() and public.utente_ha_settore(settore_id));

revoke all on table public.settori from public, anon;
revoke all on table public.collaboratore_settori from public, anon;
revoke all on table public.settore_keywords from public, anon;
grant select on table public.settori to authenticated;
grant all on table public.settori to service_role;
grant select on table public.collaboratore_settori to authenticated;
grant all on table public.collaboratore_settori to service_role;
grant select on table public.settore_keywords to authenticated;
grant all on table public.settore_keywords to service_role;

drop policy if exists companies_select_assigned_or_pool on public.companies;
create policy companies_select_assigned_or_pool
  on public.companies
  for select
  to authenticated
  using (
    public.is_active_user()
    and public.utente_ha_settore(settore_id)
    and (assigned_to = auth.uid() or assigned_to is null)
  );

drop policy if exists companies_update_assigned on public.companies;
create policy companies_update_assigned
  on public.companies
  for update
  to authenticated
  using (
    public.is_active_user()
    and public.utente_ha_settore(settore_id)
    and assigned_to = auth.uid()
  )
  with check (
    public.is_active_user()
    and public.utente_ha_settore(settore_id)
    and assigned_to = auth.uid()
  );

drop policy if exists companies_delete_assigned on public.companies;
create policy companies_delete_assigned
  on public.companies
  for delete
  to authenticated
  using (
    public.is_active_user()
    and public.utente_ha_settore(settore_id)
    and assigned_to = auth.uid()
  );

drop policy if exists companies_admin_all on public.companies;
create policy companies_admin_all
  on public.companies
  for all
  to authenticated
  using (public.is_admin() and public.utente_ha_settore(settore_id))
  with check (public.is_admin() and public.utente_ha_settore(settore_id));

drop policy if exists call_logs_select_own_companies on public.call_logs;
create policy call_logs_select_own_companies
  on public.call_logs
  for select
  to authenticated
  using (
    public.is_active_user()
    and public.utente_ha_settore(settore_id)
    and exists (
      select 1
      from public.companies as c
      where c.id = call_logs.company_id
        and c.assigned_to = auth.uid()
    )
  );

drop policy if exists call_logs_insert_own_companies on public.call_logs;
create policy call_logs_insert_own_companies
  on public.call_logs
  for insert
  to authenticated
  with check (
    public.is_active_user()
    and public.utente_ha_settore(settore_id)
    and user_id = auth.uid()
    and exists (
      select 1
      from public.companies as c
      where c.id = call_logs.company_id
        and c.assigned_to = auth.uid()
    )
  );

drop policy if exists call_logs_admin_all on public.call_logs;
create policy call_logs_admin_all
  on public.call_logs
  for all
  to authenticated
  using (public.is_admin() and public.utente_ha_settore(settore_id))
  with check (public.is_admin() and public.utente_ha_settore(settore_id));

drop policy if exists company_notes_select_visible on public.company_notes;
create policy company_notes_select_visible
  on public.company_notes
  for select
  to authenticated
  using (
    public.is_active_user()
    and public.utente_ha_settore(settore_id)
    and exists (
      select 1
      from public.companies as c
      where c.id = company_notes.company_id
        and (c.assigned_to = auth.uid() or c.assigned_to is null)
    )
  );

drop policy if exists company_notes_insert_own on public.company_notes;
create policy company_notes_insert_own
  on public.company_notes
  for insert
  to authenticated
  with check (
    public.is_active_user()
    and public.utente_ha_settore(settore_id)
    and author_id = auth.uid()
    and exists (
      select 1
      from public.companies as c
      where c.id = company_notes.company_id
        and (c.assigned_to = auth.uid() or c.assigned_to is null)
    )
  );

drop policy if exists company_notes_admin_all on public.company_notes;
create policy company_notes_admin_all
  on public.company_notes
  for all
  to authenticated
  using (public.is_admin() and public.utente_ha_settore(settore_id))
  with check (public.is_admin() and public.utente_ha_settore(settore_id));

drop policy if exists searches_select_own on public.searches;
create policy searches_select_own
  on public.searches
  for select
  to authenticated
  using (
    public.is_active_user()
    and public.utente_ha_settore(settore_id)
    and user_id = auth.uid()
  );

drop policy if exists searches_insert_own on public.searches;
create policy searches_insert_own
  on public.searches
  for insert
  to authenticated
  with check (
    public.is_active_user()
    and public.utente_ha_settore(settore_id)
    and user_id = auth.uid()
  );

drop policy if exists searches_update_own on public.searches;
create policy searches_update_own
  on public.searches
  for update
  to authenticated
  using (
    public.is_active_user()
    and public.utente_ha_settore(settore_id)
    and user_id = auth.uid()
  )
  with check (
    public.is_active_user()
    and public.utente_ha_settore(settore_id)
    and user_id = auth.uid()
  );

drop policy if exists searches_delete_own on public.searches;
create policy searches_delete_own
  on public.searches
  for delete
  to authenticated
  using (
    public.is_active_user()
    and public.utente_ha_settore(settore_id)
    and user_id = auth.uid()
  );

drop policy if exists searches_admin_all on public.searches;
create policy searches_admin_all
  on public.searches
  for all
  to authenticated
  using (public.is_admin() and public.utente_ha_settore(settore_id))
  with check (public.is_admin() and public.utente_ha_settore(settore_id));

drop policy if exists search_jobs_admin_all on public.search_jobs;
create policy search_jobs_admin_all
  on public.search_jobs
  for all
  to authenticated
  using (public.is_admin() and public.utente_ha_settore(settore_id))
  with check (public.is_admin() and public.utente_ha_settore(settore_id));

drop policy if exists search_cells_admin_all on public.search_cells;
create policy search_cells_admin_all
  on public.search_cells
  for all
  to authenticated
  using (public.is_admin() and public.utente_ha_settore(settore_id))
  with check (public.is_admin() and public.utente_ha_settore(settore_id));

drop policy if exists search_results_admin_all on public.search_results;
create policy search_results_admin_all
  on public.search_results
  for all
  to authenticated
  using (public.is_admin() and public.utente_ha_settore(settore_id))
  with check (public.is_admin() and public.utente_ha_settore(settore_id));

drop policy if exists import_batches_admin_all on public.import_batches;
create policy import_batches_admin_all
  on public.import_batches
  for all
  to authenticated
  using (public.is_admin() and public.utente_ha_settore(settore_id))
  with check (public.is_admin() and public.utente_ha_settore(settore_id));

drop policy if exists province_search_locks_admin_select on public.province_search_locks;
create policy province_search_locks_admin_select
  on public.province_search_locks
  for select
  to authenticated
  using (public.is_admin() and public.utente_ha_settore(settore_id));

drop policy if exists explanation_bookings_select_authenticated on public.explanation_bookings;
drop policy if exists explanation_bookings_select_own_sector on public.explanation_bookings;
create policy explanation_bookings_select_own_sector
  on public.explanation_bookings
  for select
  to authenticated
  using (
    public.is_active_user()
    and public.utente_ha_settore(settore_id)
  );

drop policy if exists explanation_bookings_insert_own on public.explanation_bookings;
create policy explanation_bookings_insert_own
  on public.explanation_bookings
  for insert
  to authenticated
  with check (
    public.is_active_user()
    and public.utente_ha_settore(settore_id)
    and user_id = auth.uid()
    and exists (
      select 1
      from public.companies as c
      where c.id = explanation_bookings.company_id
        and c.assigned_to = auth.uid()
    )
  );

drop policy if exists explanation_bookings_delete_own on public.explanation_bookings;
create policy explanation_bookings_delete_own
  on public.explanation_bookings
  for delete
  to authenticated
  using (
    public.is_active_user()
    and public.utente_ha_settore(settore_id)
    and user_id = auth.uid()
  );

drop policy if exists explanation_bookings_admin_all on public.explanation_bookings;
create policy explanation_bookings_admin_all
  on public.explanation_bookings
  for all
  to authenticated
  using (public.is_admin() and public.utente_ha_settore(settore_id))
  with check (public.is_admin() and public.utente_ha_settore(settore_id));

-- -----------------------------------------------------------------------------
-- Statistiche filtrate sul settore attivo
-- -----------------------------------------------------------------------------

drop function if exists public.dashboard_stats();

create or replace function public.dashboard_stats(p_settore_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.require_active_user();
  v_admin boolean := public.is_admin();
  v_today date := (now() at time zone 'Europe/Rome')::date;
  v_day_start timestamptz := (v_today::timestamp at time zone 'Europe/Rome');
  v_day_end timestamptz := ((v_today + 1)::timestamp at time zone 'Europe/Rome');
  v_week_start date := v_today - ((extract(isodow from v_today)::int) - 1);
  v_week_start_ts timestamptz := (v_week_start::timestamp at time zone 'Europe/Rome');
  v_30d timestamptz := ((v_today - 30)::timestamp at time zone 'Europe/Rome');
  v_companies public.companies[];
  v_total int;
  v_assigned int;
  v_calls_today int;
  v_calls_week int;
  v_accepted_today int;
  v_rejected_today int;
  v_accepted_30 int;
  v_rejected_30 int;
  v_daily_goal int;
  v_claimed int;
  v_rate numeric;
begin
  if not public.utente_ha_settore(p_settore_id) then
    raise exception 'Settore non assegnato';
  end if;

  if v_admin then
    v_companies := array(
      select c from public.companies as c where c.settore_id = p_settore_id
    );
  else
    v_companies := array(
      select c from public.companies as c
      where c.assigned_to = v_uid
        and c.settore_id = p_settore_id
    );
  end if;

  select count(*) into v_total from unnest(v_companies) as c;
  select count(*) into v_assigned from unnest(v_companies) as c where c.assigned_to is not null;

  select count(*) into v_calls_today
  from public.call_logs as l
  where l.settore_id = p_settore_id
    and l.created_at >= v_day_start
    and l.outcome <> 'pagato'
    and (v_admin or l.user_id = v_uid);

  select count(*) into v_calls_week
  from public.call_logs as l
  where l.settore_id = p_settore_id
    and l.created_at >= v_week_start_ts
    and l.outcome <> 'pagato'
    and (v_admin or l.user_id = v_uid);

  select count(*) into v_accepted_today
  from public.call_logs as l
  where l.settore_id = p_settore_id
    and l.created_at >= v_day_start
    and l.outcome = 'accettato'
    and l.user_id = v_uid;

  select count(*) into v_rejected_today
  from public.call_logs as l
  where l.settore_id = p_settore_id
    and l.created_at >= v_day_start
    and l.outcome = 'rifiutato'
    and l.user_id = v_uid;

  select count(*) into v_accepted_30
  from public.call_logs as l
  where l.settore_id = p_settore_id
    and l.created_at >= v_30d
    and l.outcome = 'accettato'
    and l.user_id = v_uid;

  select count(*) into v_rejected_30
  from public.call_logs as l
  where l.settore_id = p_settore_id
    and l.created_at >= v_30d
    and l.outcome = 'rifiutato'
    and l.user_id = v_uid;

  if (v_accepted_30 + v_rejected_30) = 0 then
    v_rate := null;
  else
    v_rate := round((v_accepted_30::numeric / (v_accepted_30 + v_rejected_30)::numeric) * 100);
  end if;

  select p.daily_goal into v_daily_goal from public.profiles as p where p.id = v_uid;
  v_daily_goal := coalesce(v_daily_goal, 30);

  select count(*)::int into v_claimed
  from public.companies
  where assigned_to = v_uid
    and settore_id = p_settore_id;

  return jsonb_build_object(
    'total', v_total,
    'assigned', v_assigned,
    'byStatus', (
      select coalesce(jsonb_agg(
        jsonb_build_object(
          'status', s.status,
          'count', (
            select count(*)::int
            from unnest(v_companies) as c
            where c.status = s.status
          )
        )
        order by s.ord
      ), '[]'::jsonb)
      from (
        values
          (1, 'da_chiamare'),
          (2, 'non_risponde'),
          (3, 'da_richiamare'),
          (4, 'accettato'),
          (5, 'pagato'),
          (6, 'rifiutato'),
          (7, 'numero_errato')
      ) as s(ord, status)
    ),
    'callsToday', v_calls_today,
    'callsThisWeek', v_calls_week,
    'acceptedToday', v_accepted_today,
    'rejectedToday', v_rejected_today,
    'acceptanceRate30d', v_rate,
    'dailyGoal', v_daily_goal,
    'claimedCount', v_claimed,
    'claimLimit', public.max_claimed_companies(),
    'ranking', case
      when not v_admin then '[]'::jsonb
      else (
        select coalesce(jsonb_agg(
          jsonb_build_object(
            'user_id', p.id,
            'full_name', p.full_name,
            'accepted', coalesce(a.accepted, 0)
          )
          order by coalesce(a.accepted, 0) desc, p.full_name
        ), '[]'::jsonb)
        from public.profiles as p
        left join (
          select user_id, count(*)::int as accepted
          from public.call_logs
          where outcome = 'accettato'
            and settore_id = p_settore_id
          group by user_id
        ) as a on a.user_id = p.id
        where p.role = 'collaboratore'
      )
    end,
    'callbacksOverdue', (
      select coalesce(jsonb_agg(
        jsonb_build_object(
          'id', c.id,
          'name', c.name,
          'callback_at', c.callback_at,
          'phone', c.phone
        )
        order by c.callback_at
      ), '[]'::jsonb)
      from unnest(v_companies) as c
      where c.status = 'da_richiamare'
        and c.callback_at is not null
        and c.callback_at < v_day_start
    ),
    'callbacksToday', (
      select coalesce(jsonb_agg(
        jsonb_build_object(
          'id', c.id,
          'name', c.name,
          'callback_at', c.callback_at,
          'phone', c.phone
        )
        order by c.callback_at
      ), '[]'::jsonb)
      from unnest(v_companies) as c
      where c.status = 'da_richiamare'
        and c.callback_at is not null
        and c.callback_at >= v_day_start
        and c.callback_at < v_day_end
    ),
    'callbacksDueCount', (
      select count(*)::int
      from unnest(v_companies) as c
      where c.status = 'da_richiamare'
        and c.callback_at is not null
        and c.callback_at < v_day_end
    )
  );
end;
$$;

revoke all on function public.dashboard_stats(uuid) from public, anon;
grant execute on function public.dashboard_stats(uuid) to authenticated;

drop function if exists public.team_call_stats();

create or replace function public.team_call_stats(p_settore_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  perform public.require_active_user();
  if not public.utente_ha_settore(p_settore_id) then
    raise exception 'Settore non assegnato';
  end if;

  with viewer as (
    select public.require_active_user() as uid, public.is_admin() as is_admin
  ),
  bounds as (
    select (now() at time zone 'Europe/Rome')::date as today
  ),
  span as (
    select
      today,
      today - 13 as from_day,
      (today::timestamp at time zone 'Europe/Rome') as day_start,
      ((today + 1)::timestamp at time zone 'Europe/Rome') as day_end,
      ((today - ((extract(isodow from today)::int) - 1))::timestamp at time zone 'Europe/Rome') as week_start,
      (((today - 29)::timestamp) at time zone 'Europe/Rome') as start_30
    from bounds
  ),
  people as (
    select
      p.id,
      p.full_name,
      p.role,
      p.active,
      coalesce(p.daily_goal, 30) as daily_goal
    from public.profiles as p
    cross join viewer as v
    where p.role in ('admin', 'collaboratore')
      and p.active
      and p.email not ilike 'preview.%'
      and (v.is_admin or p.id = v.uid)
  ),
  logs as (
    select
      l.user_id,
      l.outcome,
      l.created_at,
      (l.created_at at time zone 'Europe/Rome')::date as day
    from public.call_logs as l
    join people as p on p.id = l.user_id
    where l.settore_id = p_settore_id
  )
  select jsonb_build_object(
    'fromDay', (select from_day from span),
    'toDay', (select today from span),
    'people', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'userId', p.id,
          'fullName', p.full_name,
          'role', p.role,
          'active', p.active,
          'dailyGoal', p.daily_goal,
          'callsTotal', (
            select count(*)::int from logs as l
            where l.user_id = p.id and l.outcome <> 'pagato'
          ),
          'callsToday', (
            select count(*)::int from logs as l
            where l.user_id = p.id
              and l.outcome <> 'pagato'
              and l.created_at >= (select day_start from span)
              and l.created_at < (select day_end from span)
          ),
          'callsWeek', (
            select count(*)::int from logs as l
            where l.user_id = p.id
              and l.outcome <> 'pagato'
              and l.created_at >= (select week_start from span)
          ),
          'calls30d', (
            select count(*)::int from logs as l
            where l.user_id = p.id
              and l.outcome <> 'pagato'
              and l.created_at >= (select start_30 from span)
          ),
          'accepted', (select count(*)::int from logs as l where l.user_id = p.id and l.outcome = 'accettato'),
          'paid', (select count(*)::int from logs as l where l.user_id = p.id and l.outcome = 'pagato'),
          'rejected', (select count(*)::int from logs as l where l.user_id = p.id and l.outcome = 'rifiutato'),
          'noAnswer', (select count(*)::int from logs as l where l.user_id = p.id and l.outcome = 'non_risponde'),
          'callback', (select count(*)::int from logs as l where l.user_id = p.id and l.outcome = 'da_richiamare'),
          'wrongNumber', (select count(*)::int from logs as l where l.user_id = p.id and l.outcome = 'numero_errato'),
          'assigned', (
            select count(*)::int from public.companies as c
            where c.assigned_to = p.id
              and c.settore_id = p_settore_id
          ),
          'days', (
            select coalesce(jsonb_agg(
              jsonb_build_object(
                'day', to_char(gs.d::date, 'YYYY-MM-DD'),
                'calls', (
                  select count(*)::int from logs as l
                  where l.user_id = p.id and l.day = gs.d::date and l.outcome <> 'pagato'
                ),
                'accepted', (
                  select count(*)::int from logs as l
                  where l.user_id = p.id and l.day = gs.d::date and l.outcome = 'accettato'
                ),
                'paid', (
                  select count(*)::int from logs as l
                  where l.user_id = p.id and l.day = gs.d::date and l.outcome = 'pagato'
                )
              )
              order by gs.d
            ), '[]'::jsonb)
            from generate_series(
              (select from_day from span)::timestamp,
              (select today from span)::timestamp,
              interval '1 day'
            ) as gs(d)
          )
        )
        order by case when p.role = 'admin' then 0 else 1 end, p.full_name
      )
      from people as p
    ), '[]'::jsonb)
  )
  into v_result;

  return v_result;
end;
$$;

revoke all on function public.team_call_stats(uuid) from public, anon;
grant execute on function public.team_call_stats(uuid) to authenticated;
