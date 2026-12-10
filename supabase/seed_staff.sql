-- Adds the school's staff (from the handwritten staff list) and makes each one the form teacher of their class.
-- Run in the Supabase SQL Editor AFTER the migration 20261209000200_locality_hometown.sql. Safe to run again:
-- a person already on the list (same name) is not added twice.
-- The list was read from a photo of handwriting, so please check the names and numbers on the Staff screen.
-- Basic 2 had no teacher on the list. Nsoh Grace is placed in Basic 5 (the line next to her was unclear).
do $$
declare
  r record;
  v_class uuid;
  v_staff uuid;
begin
  for r in
    select * from (values
      ('Nyaaba Emmanuel',   '0541731009', 'Head teacher', null,        'Woligum'),
      ('Adongo Apukumah',   '0547205084', null,           'Nursery 2', 'Nayire'),
      ('Akabonga Felicia',  '0533332257', null,           'Basic 4',   'Nabango'),
      ('Akanpale Deborah',  '0551959728', null,           'KG 1',      'Nabango'),
      ('Awinto Gifty',      '0541996009', null,           'KG 2',      'Nabango'),
      ('Abosoka Portia',    '0248994536', null,           'Nursery 1', 'Nabango'),
      ('Akenvona Michael',  '0533860407', null,           'Basic 1',   'Nabango'),
      ('Alongo Mary',       '0557546932', null,           'Basic 3',   'Gumongo'),
      ('Nsoh Grace',        '0597815385', null,           'Basic 5',   'Nabango'),
      ('Ayigiire Paul',     '0557205945', null,           'Basic 6',   'Kandiga')
    ) as t(full_name, phone, subject_notes, class_name, hometown)
  loop
    select id into v_class from public.classes where name = r.class_name;
    select id into v_staff from public.staff where lower(full_name) = lower(r.full_name) limit 1;
    if v_staff is null then
      insert into public.staff (full_name, phone, subject_notes, class_id, hometown)
      values (r.full_name, r.phone, r.subject_notes, v_class, r.hometown)
      returning id into v_staff;
    end if;
    if v_class is not null then
      update public.classes set form_teacher_id = v_staff where id = v_class;
    end if;
  end loop;
end $$;

select s.full_name, s.phone, coalesce(c.name, s.subject_notes) as class_or_role, s.hometown
from public.staff s left join public.classes c on c.id = s.class_id order by c.level_order nulls first, s.full_name;
