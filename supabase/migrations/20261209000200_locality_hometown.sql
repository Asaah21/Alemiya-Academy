-- A student's locality (the village or area the family comes from) and a staff member's hometown.
-- Plain text, optional. Students are imported with a "Locality" column.
alter table public.students add column locality text;
alter table public.staff add column hometown text;
