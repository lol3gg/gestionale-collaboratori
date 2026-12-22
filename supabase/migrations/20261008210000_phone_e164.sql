-- =============================================================================
-- Telefono unificato E.164 + dedupe SQL (place_id → phone_e164 → nome+indirizzo)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- normalize_phone → sempre E.164 (+39… IT, altrimenti +prefisso estero)
-- -----------------------------------------------------------------------------

create or replace function public.normalize_phone(raw text)
returns text
language plpgsql
immutable
as $$
declare
  trimmed text := trim(coalesce(raw, ''));
  digits text;
  national text;
begin
  if trimmed = '' then
    return null;
  end if;

  digits := regexp_replace(trimmed, '\D', '', 'g');
  if digits = '' then
    return null;
  end if;

  -- Prefisso internazionale 00…
  if left(digits, 2) = '00' then
    digits := substr(digits, 3);
    if digits = '' then
      return null;
    end if;
    if left(digits, 2) = '39' then
      national := substr(digits, 3);
      if national = '' then
        return null;
      end if;
      return '+39' || national;
    end if;
    return '+' || digits;
  end if;

  -- Valore già con +
  if left(trimmed, 1) = '+' then
    if left(digits, 2) = '39' then
      national := substr(digits, 3);
      if national = '' then
        return null;
      end if;
      return '+39' || national;
    end if;
    return '+' || digits;
  end if;

  -- 39… senza +
  if left(digits, 2) = '39' and length(digits) >= 10 then
    national := substr(digits, 3);
    if national <> '' and left(national, 1) in ('0', '3') then
      return '+39' || national;
    end if;
  end if;

  -- Nazionale italiano (fisso 0… / mobile 3…)
  if left(digits, 1) in ('0', '3') and length(digits) between 6 and 12 then
    return '+39' || digits;
  end if;

  -- Fallback: assume Italia
  return '+39' || digits;
end;
$$;

comment on function public.normalize_phone(text) is
  'Restituisce E.164 (+39… per IT, +prefisso per esteri). NULL se input vuoto.';

revoke all on function public.normalize_phone(text) from public, anon;
grant execute on function public.normalize_phone(text) to authenticated, service_role;

-- phones_match basato su E.164
create or replace function public.phones_match(a text, b text)
returns boolean
language sql
immutable
as $$
  select
    public.normalize_phone(a) is not null
    and public.normalize_phone(a) = public.normalize_phone(b);
$$;

-- Testo normalizzato per nome/indirizzo
create or replace function public.normalize_company_text(t text)
returns text
language sql
immutable
as $$
  select lower(trim(both from regexp_replace(coalesce(t, ''), '\s+', ' ', 'g')));
$$;

revoke all on function public.normalize_company_text(text) from public, anon;
grant execute on function public.normalize_company_text(text) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Colonna phone_e164 + backfill + indici
-- -----------------------------------------------------------------------------

alter table public.companies
  add column if not exists phone_e164 text;

comment on column public.companies.phone_e164 is 'Telefono canonico E.164 (normalize_phone)';

update public.companies
set phone_e164 = public.normalize_phone(phone)
where coalesce(phone, '') <> '';

-- Se più aziende collidono sullo stesso E.164, tieni la più vecchia
with ranked as (
  select
    id,
    row_number() over (partition by phone_e164 order by created_at asc, id asc) as rn
  from public.companies
  where phone_e164 is not null
)
update public.companies c
set phone_e164 = null
from ranked r
where c.id = r.id
  and r.rn > 1;

-- Unicità telefono sposta su E.164
drop index if exists public.companies_phone_unique_idx;

create unique index if not exists companies_phone_e164_uidx
  on public.companies (phone_e164)
  where phone_e164 is not null;

-- Lookup nome+indirizzo normalizzati (doppione sicuro #3)
create index if not exists companies_name_address_norm_idx
  on public.companies (
    (public.normalize_company_text(name)),
    (public.normalize_company_text(coalesce(address, '')))
  )
  where coalesce(address, '') <> '';

-- google_place_id già unico (companies_google_place_id_uidx)

-- Trigger: mantiene phone_e164 allineato a phone
create or replace function public.sync_company_phone_e164()
returns trigger
language plpgsql
as $$
begin
  new.phone_e164 := public.normalize_phone(new.phone);
  return new;
end;
$$;

drop trigger if exists sync_company_phone_e164 on public.companies;
create trigger sync_company_phone_e164
  before insert or update of phone on public.companies
  for each row execute function public.sync_company_phone_e164();

revoke all on function public.sync_company_phone_e164() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- import_companies: match su phone_e164 / nome+indirizzo
-- -----------------------------------------------------------------------------

create or replace function public.import_companies(
  p_rows jsonb,
  p_policy text default 'skip'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.require_active_user();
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
  if not public.is_admin() then
    raise exception 'Solo l’admin può importare aziende';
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

      -- 1) telefono E.164
      if v_phone_e164 is not null then
        select * into v_existing
        from public.companies
        where phone_e164 = v_phone_e164
        limit 1;
        v_hit := found;
      end if;

      -- 2) nome + indirizzo normalizzati (se entrambi valorizzati)
      if not v_hit
         and v_address is not null
         and public.normalize_company_text(v_address) <> '' then
        select * into v_existing
        from public.companies
        where public.normalize_company_text(name) = public.normalize_company_text(v_name)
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
          where id = v_existing.id;
          v_updated := v_updated + 1;
        end if;
      else
        insert into public.companies (
          name, phone, email, website, address, city, province, region, country, employees
        ) values (
          v_name, v_phone, v_email, v_website, v_address, v_city, v_province, v_region, v_country, v_employees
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

-- -----------------------------------------------------------------------------
-- ingest ricerca: dedupe place_id → phone_e164 → nome+indirizzo
-- -----------------------------------------------------------------------------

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
  v_uid uuid;
  v_inserted int := 0;
  v_duplicates int := 0;
  v_doubtful int := 0;
  v_skipped int := 0;
  v_no_phone int := 0;
  r record;
  v_company_id uuid;
  v_similar uuid;
  v_phone_e164 text;
  v_is_service boolean := (auth.role() = 'service_role');
begin
  if not v_is_service then
    v_uid := public.require_active_user();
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
    select *
    from public.search_results
    where id = any (p_ids)
      and discarded = false
      and added_company_id is null
    for update
  loop
    if r.is_duplicate_in_db then
      v_duplicates := v_duplicates + 1;
      continue;
    end if;

    v_phone_e164 := coalesce(nullif(r.phone_normalized, ''), public.normalize_phone(r.phone));

    -- 1) google_place_id
    if r.google_place_id is not null and exists (
      select 1 from public.companies c where c.google_place_id = r.google_place_id
    ) then
      v_duplicates := v_duplicates + 1;
      update public.search_results set is_duplicate_in_db = true where id = r.id;
      continue;
    end if;

    -- 2) phone_e164
    if v_phone_e164 is not null and exists (
      select 1 from public.companies c where c.phone_e164 = v_phone_e164
    ) then
      v_duplicates := v_duplicates + 1;
      update public.search_results
      set is_duplicate_in_db = true,
          phone_normalized = v_phone_e164
      where id = r.id;
      continue;
    end if;

    -- 3) nome + indirizzo normalizzati
    if coalesce(r.address, '') <> ''
       and exists (
         select 1
         from public.companies c
         where public.normalize_company_text(c.name) = public.normalize_company_text(r.name)
           and public.normalize_company_text(coalesce(c.address, '')) = public.normalize_company_text(r.address)
       ) then
      v_duplicates := v_duplicates + 1;
      update public.search_results set is_duplicate_in_db = true where id = r.id;
      continue;
    end if;

    v_similar := public.find_similar_company(r.name, r.city, r.address, null);

    begin
      insert into public.companies (
        name, phone, email, website, address, city, province, region, country,
        employees, status, assigned_to, google_place_id, source, fetched_at,
        import_batch_id, possible_duplicate, similar_company_id, duplicate_note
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
        case when v_similar is not null then 'Possibile doppione: nome simile nello stesso comune/indirizzo' else null end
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
    update public.import_batches b
    set
      inserted_count = coalesce((
        select count(*)::int from public.companies c where c.import_batch_id = b.id
      ), 0),
      duplicates_doubtful = coalesce((
        select count(*)::int from public.companies c
        where c.import_batch_id = b.id and c.possible_duplicate
      ), 0),
      without_phone = coalesce((
        select count(*)::int from public.companies c
        where c.import_batch_id = b.id and c.phone = ''
      ), 0)
    where b.id = p_batch_id;
  end if;

  update public.searches s
  set added_count = coalesce((
    select count(*)::int from public.search_results sr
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

-- -----------------------------------------------------------------------------
-- Inserimento risultati Places con dedupe SQL (niente load tabella companies)
-- -----------------------------------------------------------------------------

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
  v_is_service boolean := (auth.role() = 'service_role');
begin
  if not v_is_service then
    perform public.require_active_user();
    if not public.is_admin() then
      raise exception 'Solo admin';
    end if;
  end if;

  if not exists (select 1 from public.searches where id = p_search_id) then
    raise exception 'Ricerca non trovata';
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

    -- Duplicato nella stessa ricerca (place_id)
    if v_place_id is not null and exists (
      select 1 from public.search_results sr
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

    -- 1) google_place_id
    if v_place_id is not null and exists (
      select 1 from public.companies c where c.google_place_id = v_place_id
    ) then
      v_dup_db := true;
    end if;

    -- 2) phone_e164
    if not v_dup_db and v_phone_e164 is not null and exists (
      select 1 from public.companies c where c.phone_e164 = v_phone_e164
    ) then
      v_dup_db := true;
    end if;

    -- 3) nome + indirizzo
    if not v_dup_db
       and v_address is not null
       and public.normalize_company_text(v_address) <> ''
       and exists (
         select 1 from public.companies c
         where public.normalize_company_text(c.name) = public.normalize_company_text(v_name)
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

revoke all on function public.insert_search_places(uuid, jsonb) from public, anon;
grant execute on function public.insert_search_places(uuid, jsonb) to authenticated, service_role;
