-- Accenti UI: rosa centri estetici, arancione edilizia (base neutra in app).
update public.settori
set colore = '#D97B3D'
where slug = 'edilizia';

update public.settori
set colore = '#D4729A'
where slug = 'centri-estetici';