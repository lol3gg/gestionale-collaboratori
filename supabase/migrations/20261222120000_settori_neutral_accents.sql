-- Accenti UI: rosa centri estetici, arancione edilizia (base neutra in app).
update public.settori
set colore = '#FF7A12'
where slug = 'edilizia';

update public.settori
set colore = '#FF4DA6'
where slug = 'centri-estetici';