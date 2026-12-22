-- Keyword strette: solo imprese edili (niente "costruzioni"/"edilizia" generici)
insert into public.app_settings (key, value)
values (
  'places_search_keywords',
  '["impresa edile","ditta edile","impresa di costruzioni","impresa di ristrutturazioni","lavori edili"]'::jsonb
)
on conflict (key) do update
set value = excluded.value,
    updated_at = now();
