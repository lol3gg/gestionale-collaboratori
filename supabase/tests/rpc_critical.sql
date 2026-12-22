-- Eseguire in SQL Editor dopo le migration.
-- Verifica normalize_phone + presenza delle RPC critiche.

do $$
begin
  assert public.normalize_phone('') is null;
  assert public.normalize_phone('   ') is null;
  assert public.normalize_phone('3331234567') = '+393331234567';
  assert public.normalize_phone('03331234567') = '+393331234567';
  assert public.normalize_phone('+39 333 123 4567') = '+393331234567';
  assert public.normalize_phone('00393331234567') = '+393331234567';
  assert public.normalize_phone('+41791234567') = '+41791234567';
  raise notice 'normalize_phone OK';
end $$;

do $$
begin
  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'claim_company'
  ) then
    raise exception 'claim_company mancante';
  end if;
  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'next_company_for_call'
  ) then
    raise exception 'next_company_for_call mancante';
  end if;
  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'record_call_outcome'
  ) then
    raise exception 'record_call_outcome mancante';
  end if;
  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'normalize_phone'
  ) then
    raise exception 'normalize_phone mancante';
  end if;
  raise notice 'RPC critiche presenti OK';
end $$;

-- Un collaboratore non cambia lo stato con un update diretto.
-- record_call_outcome, con il flag di transazione, sì.
-- I dati di prova vengono cancellati nello stesso blocco.
do $$
declare
  v_collab uuid;
  v_company uuid;
  v_blocked boolean := false;
  v_status text;
begin
  select id into v_collab
  from public.profiles
  where role = 'collaboratore'
    and active
  order by created_at
  limit 1;

  if v_collab is null then
    raise exception 'Serve un collaboratore attivo per il test sullo stato';
  end if;

  insert into public.companies (name, phone, status, assigned_to)
  values ('__audit_status_lock__', '', 'da_chiamare', v_collab)
  returning id into v_company;

  perform set_config('request.jwt.claim.sub', v_collab::text, true);
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_collab, 'role', 'authenticated')::text,
    true
  );

  begin
    update public.companies
    set status = 'pagato'
    where id = v_company;
  exception
    when others then
      v_blocked := true;
  end;

  if not v_blocked then
    raise exception 'Un collaboratore ha cambiato lo stato senza RPC';
  end if;

  perform public.record_call_outcome(v_company, 'non_risponde', null, null);

  select status into v_status from public.companies where id = v_company;
  if v_status is distinct from 'non_risponde' then
    raise exception 'record_call_outcome non ha aggiornato lo stato';
  end if;

  delete from public.call_logs where company_id = v_company;
  delete from public.companies where id = v_company;

  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);

  raise notice 'lock status via rpc OK';
end $$;

-- Un collaboratore vede solo la propria email.
-- I nomi degli altri sono su profile_names, senza colonna email.
do $$
declare
  v_collab uuid;
  v_other_emails int;
  v_own int;
  v_names int;
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profile_names'
      and column_name = 'email'
  ) then
    raise exception 'profile_names non deve contenere email';
  end if;

  select id into v_collab
  from public.profiles
  where role = 'collaboratore'
    and active
  order by created_at
  limit 1;

  if v_collab is null then
    raise exception 'Serve un collaboratore attivo per il test sulle email';
  end if;

  perform set_config('request.jwt.claim.sub', v_collab::text, true);
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_collab, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';

  select count(*) into v_other_emails
  from public.profiles
  where id <> v_collab;

  select count(*) into v_own
  from public.profiles
  where id = v_collab;

  select count(*) into v_names
  from public.profile_names;

  execute 'reset role';
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);

  if v_other_emails <> 0 then
    raise exception 'Un collaboratore legge ancora i profili degli altri';
  end if;
  if v_own <> 1 then
    raise exception 'Un collaboratore non legge il proprio profilo';
  end if;
  if v_names < 1 then
    raise exception 'profile_names è vuota';
  end if;

  raise notice 'email profili nascoste OK';
end $$;
