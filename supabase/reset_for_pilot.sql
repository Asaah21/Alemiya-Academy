-- CLEAR ALL DATA AND SET THE SCHOOL UP FRESH.  Run in the Supabase SQL Editor.   *** THIS CANNOT BE UNDONE ***
--
-- Before you run it: Set up > Backup and export, download the Excel export and the full backup.
-- To run it: change 'NO' to 'YES' on the line marked <<<, then press Run.
--
-- DELETES: all students, parent access slips and parent logins, scores, remarks, attendance, staff list and staff
--          attendance, fee lines, payments and receipts (receipt numbers start again at R-YYYY-0001), notices,
--          timetable, term snapshots, the history of corrections, classes, subjects, grading scale, years and terms.
-- KEEPS:   the login accounts of the Admin and Staff (Set up > Users) and the school details and logo
--          (blank school details are filled in: Alemiya Academy, Nabango, Kasena-Nankana, Upper East).
-- THEN SETS UP:
--   * the 2026/2027 academic year with Term 1, Term 2 and Term 3 (Term 1 is the current term). Change the dates in
--     Set up > Academic year and terms
--   * the 13 classes, Nursery 1 to JHS 3 (no Creche), Nursery and KG on the pre-school report card, the rest on the primary card
--   * the subjects printed on the paper report cards, given to each class
--   * the grading scale 1 to 9 (WASSCE), as printed on the report cards
--   * school fees for every term: GH 355 for pre-school classes and GH 345 for the other classes.
--     Scholars and half-fee pupils are marked on the student's page; part payments are always allowed.

do $$
declare
  confirmed text := 'NO';   -- <<< change NO to YES to run this script
begin
  if confirmed <> 'YES' then
    raise exception 'Nothing was deleted. Read the top of this script, download a backup, then change NO to YES and run it again.';
  end if;
end $$;

begin;
-- Deleting is normally blocked by the system. This switches that protection off for this one run only.
set local session_replication_role = replica;

-- Parent logins (their profile goes with them). Admin and Staff logins are not touched.
delete from auth.users where id in (select auth_user_id from public.profiles where role = 'parent');

truncate table
  public.payments, public.scores, public.report_remarks, public.results_publish,
  public.attendance_entries, public.attendance_weeks, public.non_school_days, public.staff_attendance,
  public.student_movements, public.parent_access, public.students, public.staff,
  public.fee_items, public.class_subjects, public.grade_scale, public.subjects, public.classes,
  public.terms, public.academic_years, public.term_snapshots, public.history, public.notices, public.timetables
  restart identity cascade;

-- School details: keep what is there, fill in what is blank.
insert into public.settings (singleton, school_name, location, district, region, circuit)
values (true, 'Alemiya Academy', 'Nabango', 'Kasena-Nankana', 'Upper East', 'Nabango')
on conflict (singleton) do update set
  school_name = coalesce(nullif(btrim(public.settings.school_name), ''), excluded.school_name),
  location    = coalesce(nullif(btrim(public.settings.location), ''), excluded.location),
  district    = coalesce(nullif(btrim(public.settings.district), ''), excluded.district),
  region      = coalesce(nullif(btrim(public.settings.region), ''), excluded.region),
  circuit     = coalesce(nullif(btrim(public.settings.circuit), ''), excluded.circuit);

-- Academic year and terms (edit the dates in Set up > Academic year and terms)
insert into public.academic_years (name, start_date, end_date, is_current)
values ('2026/2027', date '2026-09-01', date '2027-08-31', true);

insert into public.terms (academic_year_id, name, start_date, end_date, is_current)
select y.id, t.name, t.start_date, t.end_date, t.is_current
  from public.academic_years y,
       (values ('Term 1', date '2026-09-07', date '2026-12-17', true),
               ('Term 2', date '2027-01-11', date '2027-04-02', false),
               ('Term 3', date '2027-04-26', date '2027-07-30', false)) as t(name, start_date, end_date, is_current)
 where y.name = '2026/2027';

-- Classes
insert into public.classes (name, level_order, section, scored) values
  ('Nursery 1', 1, 'preschool', true), ('Nursery 2', 2, 'preschool', true), ('KG 1', 3, 'preschool', true), ('KG 2', 4, 'preschool', true),
  ('Basic 1', 5, 'primary', true), ('Basic 2', 6, 'primary', true), ('Basic 3', 7, 'primary', true),
  ('Basic 4', 8, 'primary', true), ('Basic 5', 9, 'primary', true), ('Basic 6', 10, 'primary', true),
  ('JHS 1', 11, 'primary', true), ('JHS 2', 12, 'primary', true), ('JHS 3', 13, 'primary', true);

-- Subjects (as on the paper report cards) and which class takes them
insert into public.subjects (name) values
  ('Literacy Skills'), ('Numeracy Skills'), ('Creative Art'), ('Our World and Our People'), ('Natural Science'),
  ('Writing Skills'), ('Environmental Studies'), ('Colouring'), ('Practical Life'), ('Phonics'),
  ('English Language'), ('Mathematics'), ('Integrated Science'), ('Religious and Moral Education'),
  ('History'), ('Information and Communication Technology');

insert into public.class_subjects (class_id, subject_id)
select c.id, s.id
  from public.classes c
  join public.subjects s on s.name in (
    'Literacy Skills', 'Numeracy Skills', 'Creative Art', 'Our World and Our People', 'Natural Science',
    'Writing Skills', 'Environmental Studies', 'Colouring', 'Practical Life', 'Phonics')
 where c.section = 'preschool'
union all
select c.id, s.id
  from public.classes c
  join public.subjects s on s.name in (
    'English Language', 'Mathematics', 'Integrated Science', 'Creative Art', 'Religious and Moral Education',
    'History', 'Information and Communication Technology', 'Our World and Our People')
 where c.section = 'primary';

-- Grading scale (WASSCE 1 to 9)
insert into public.grade_scale (min_score, max_score, grade, remark) values
  (90, 100, '1', 'Excellent'), (80, 89, '2', 'V. Good'), (70, 79, '3', 'Good'), (60, 69, '4', 'Good'),
  (55, 59, '5', 'Credit'), (50, 54, '6', 'Credit'), (40, 49, '7', 'Pass'), (35, 39, '8', 'Fail'), (0, 34, '9', 'Fail');

-- School fees for every term of the year
insert into public.fee_items (class_id, term_id, name, amount)
select c.id, t.id, 'School fees', case when c.section = 'preschool' then 355 else 345 end
  from public.classes c cross join public.terms t;

commit;

-- Check the result
select (select count(*) from public.classes) as classes,
       (select count(*) from public.subjects) as subjects,
       (select count(*) from public.terms) as terms,
       (select count(*) from public.fee_items) as fee_lines,
       (select count(*) from public.students) as students,
       (select count(*) from public.profiles) as logins_kept;
