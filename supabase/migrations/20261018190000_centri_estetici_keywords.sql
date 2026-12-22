update public.settore_keywords as k
set keywords = array[
  'centro estetico',
  'istituto di bellezza',
  'centro benessere',
  'estetista',
  'centro di estetica'
]::text[],
    updated_at = now()
from public.settori as s
where k.settore_id = s.id
  and s.slug = 'centri-estetici'
  and cardinality(k.keywords) = 0;
