-- Simplified setup, report cards that match the school's paper cards, and fee concessions.
--
--  1. Subjects: the Core / Elective type is no longer used. The column stays (hidden) and defaults to 'core'.
--  2. Classes: every class is scored (no "remarks only" classes). Each class belongs to a section, 'preschool'
--     (Nursery and KG) or 'primary', which decides the report card layout and the standard subjects.
--     There is no Creche; one created by mistake is removed if nothing is recorded against it.
--  3. Students: fee_status = 'full', 'half' (pays half) or 'scholar' (pays nothing). Only the Admin can set it.
--     What a student owes is the class fee times this factor. Partial payments were already allowed.
--  4. Report cards: conduct, interest, attitude and (pre-school) areas that need strengthening, and the headteacher's name.
--  5. fee_balances, parent_fees, parent_report and save_remarks are replaced to use the new fields.

-- 1. Subjects --------------------------------------------------------------------------------------------------
alter table public.subjects alter column type set default 'core';

-- 2. Classes ---------------------------------------------------------------------------------------------------
alter table public.classes
  add column section text not null default 'primary' check (section in ('preschool', 'primary'));
update public.classes set section = 'preschool'
 where lower(btrim(name)) like 'nursery%' or lower(btrim(name)) like 'kg%' or lower(btrim(name)) like 'kindergarten%';
update public.classes set scored = true where not scored;

do $$
begin
  delete from public.fee_items where class_id in (select id from public.classes where lower(btrim(name)) = 'creche');
  delete from public.classes where lower(btrim(name)) = 'creche';
exception when others then
  raise notice 'A Creche class has students or records, so it was left in place. Move or remove them, then delete the class in Set up > Classes.';
end $$;

-- 3. Fee concessions -------------------------------------------------------------------------------------------
alter table public.students
  add column fee_status text not null default 'full' check (fee_status in ('full', 'half', 'scholar'));

-- 1 = pays the full fee, 0.5 = half, 0 = scholar
create function public.fee_factor(p_status text) returns numeric
language sql immutable as $$
  select case p_status when 'scholar' then 0::numeric when 'half' then 0.5::numeric else 1::numeric end
$$;
revoke execute on function public.fee_factor(text) from public, anon;
grant execute on function public.fee_factor(text) to authenticated;

-- Only the Admin may give or change a concession. Scripts run in the SQL Editor have no logged-in user and are allowed.
create function public.check_fee_status() returns trigger
language plpgsql as $$
begin
  if (tg_op = 'INSERT' and new.fee_status <> 'full') or (tg_op = 'UPDATE' and new.fee_status is distinct from old.fee_status) then
    if auth.uid() is not null and coalesce(public.app_role(), '') <> 'admin' then
      raise exception 'Only the Admin can change a student''s fee status';
    end if;
  end if;
  return new;
end $$;

revoke execute on function public.check_fee_status() from public, anon;

create trigger students_check_fee_status before insert or update on public.students
  for each row execute function public.check_fee_status();

-- What each active student owes, has paid and still owes for a term, plus arrears from earlier terms.
-- Same as before, but the fees are multiplied by the student's fee factor (half, scholar).
create or replace function public.fee_balances(p_term uuid, p_class uuid default null)
returns table (student_id uuid, admission_no text, full_name text, class_id uuid, owed numeric, paid numeric, balance numeric, arrears numeric)
language sql stable security invoker as $$
  with this_term as (select start_date from public.terms where id = p_term),
  fees as (select fi.class_id, fi.term_id, sum(fi.amount) as total from public.fee_items fi group by fi.class_id, fi.term_id),
  pay as (select py.student_id, py.term_id, sum(py.amount) as total from public.payments py where py.status = 'valid' group by py.student_id, py.term_id)
  select s.id, s.admission_no, s.full_name, s.class_id,
         round(coalesce(f.total, 0) * public.fee_factor(s.fee_status), 2),
         coalesce(p.total, 0),
         round(coalesce(f.total, 0) * public.fee_factor(s.fee_status), 2) - coalesce(p.total, 0),
         coalesce((
           select sum(
                    round(coalesce((select sum(fi.amount) from public.fee_items fi
                               where fi.term_id = t2.id and fi.class_id = public.student_class_on(s.id, t2.end_date)), 0)
                          * public.fee_factor(s.fee_status), 2)
                    - coalesce(p2.total, 0))
             from public.terms t2
             left join pay p2 on p2.student_id = s.id and p2.term_id = t2.id
            where t2.start_date < (select start_date from this_term)
         ), 0)
    from public.students s
    left join fees f on f.class_id = s.class_id and f.term_id = p_term
    left join pay p on p.student_id = s.id and p.term_id = p_term
   where s.status = 'active' and (p_class is null or s.class_id = p_class)
   order by s.full_name
$$;

create or replace function public.parent_fees()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_student public.students%rowtype;
  v_terms jsonb;
  v_pay jsonb;
begin
  select * into v_student from public.students where id = public.parent_child_id();
  if not found then
    raise exception 'Not available';
  end if;
  select coalesce(jsonb_agg(q.j order by q.start_date desc), '[]'::jsonb) into v_terms
    from (
      select t.start_date, jsonb_build_object('term_id', t.id, 'term_name', t.name, 'year_name', y.name,
               'owed', round(coalesce(f.total, 0) * public.fee_factor(v_student.fee_status), 2), 'paid', coalesce(p.total, 0),
               'balance', round(coalesce(f.total, 0) * public.fee_factor(v_student.fee_status), 2) - coalesce(p.total, 0)) as j
        from public.terms t
        join public.academic_years y on y.id = t.academic_year_id
        left join lateral (
          select sum(fi.amount) as total from public.fee_items fi
           where fi.term_id = t.id and fi.class_id = public.student_class_on(v_student.id, least(t.end_date, current_date))
        ) f on true
        left join (select term_id, sum(amount) as total from public.payments where student_id = v_student.id and status = 'valid' group by term_id) p on p.term_id = t.id
       where t.start_date <= current_date and (f.total is not null or p.total is not null)
    ) q;
  select coalesce(jsonb_agg(jsonb_build_object('receipt_no', py.receipt_no, 'amount', py.amount, 'paid_on', py.paid_on, 'term_name', t.name) order by py.paid_on desc, py.receipt_no desc), '[]'::jsonb) into v_pay
    from public.payments py join public.terms t on t.id = py.term_id
   where py.student_id = v_student.id and py.status = 'valid';
  return jsonb_build_object('terms', v_terms, 'payments', v_pay);
end $$;

-- 4. Report card fields ----------------------------------------------------------------------------------------
alter table public.report_remarks
  add column conduct text,
  add column interest text,
  add column attitude text,
  add column areas_to_strengthen text;       -- pre-school cards only

alter table public.settings add column headteacher_name text;

-- Save a class's remarks and report card comments for one term in one step (rule G9).
-- p_rows: [{"student_id": "...", "teacher_remark": "...", "conduct": "...", "interest": "...", "attitude": "...",
--           "areas_to_strengthen": "..."}]. The old "head_remark" key is still accepted; when it is left out,
-- the saved head remark is kept. Only rows that really changed are touched, so history keeps real corrections.
create or replace function public.save_remarks(p_class uuid, p_term uuid, p_rows jsonb)
returns integer
language plpgsql security invoker as $$
declare
  v_status text;
  v_row jsonb;
  v_student uuid;
  v_teacher text;
  v_head text;
  v_has_head boolean;
  v_conduct text;
  v_interest text;
  v_attitude text;
  v_areas text;
  v_count integer := 0;
begin
  select status into v_status from public.terms where id = p_term;
  if v_status is null then
    raise exception 'Term not found';
  end if;
  if v_status = 'closed' then
    raise exception 'This term is closed';
  end if;
  if exists (select 1 from public.results_publish where class_id = p_class and term_id = p_term) then
    raise exception 'Results for this class are already published. Ask the Admin before changing remarks';
  end if;

  for v_row in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    v_student := (v_row ->> 'student_id')::uuid;
    v_teacher := nullif(btrim(coalesce(v_row ->> 'teacher_remark', '')), '');
    v_has_head := v_row ? 'head_remark';
    v_head := nullif(btrim(coalesce(v_row ->> 'head_remark', '')), '');
    v_conduct := nullif(btrim(coalesce(v_row ->> 'conduct', '')), '');
    v_interest := nullif(btrim(coalesce(v_row ->> 'interest', '')), '');
    v_attitude := nullif(btrim(coalesce(v_row ->> 'attitude', '')), '');
    v_areas := nullif(btrim(coalesce(v_row ->> 'areas_to_strengthen', '')), '');
    if length(coalesce(v_teacher, '')) > 300 or length(coalesce(v_head, '')) > 300 or length(coalesce(v_areas, '')) > 300 then
      raise exception 'A remark can have at most 300 characters';
    end if;
    if length(coalesce(v_conduct, '')) > 60 or length(coalesce(v_interest, '')) > 60 or length(coalesce(v_attitude, '')) > 60 then
      raise exception 'Conduct, interest and attitude can have at most 60 characters';
    end if;
    if not exists (select 1 from public.students where id = v_student and class_id = p_class) then
      raise exception 'A student in the list is not in this class';
    end if;
    if v_teacher is null and v_head is null and v_conduct is null and v_interest is null and v_attitude is null and v_areas is null
       and not exists (select 1 from public.report_remarks where student_id = v_student and term_id = p_term) then
      continue;
    end if;
    insert into public.report_remarks (student_id, term_id, teacher_remark, head_remark, conduct, interest, attitude, areas_to_strengthen)
    values (v_student, p_term, v_teacher, v_head, v_conduct, v_interest, v_attitude, v_areas)
    on conflict (student_id, term_id) do update
      set teacher_remark = excluded.teacher_remark,
          head_remark = case when v_has_head then excluded.head_remark else public.report_remarks.head_remark end,
          conduct = excluded.conduct, interest = excluded.interest, attitude = excluded.attitude,
          areas_to_strengthen = excluded.areas_to_strengthen
      where (public.report_remarks.teacher_remark, public.report_remarks.head_remark, public.report_remarks.conduct,
             public.report_remarks.interest, public.report_remarks.attitude, public.report_remarks.areas_to_strengthen)
            is distinct from
            (excluded.teacher_remark, case when v_has_head then excluded.head_remark else public.report_remarks.head_remark end,
             excluded.conduct, excluded.interest, excluded.attitude, excluded.areas_to_strengthen);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

-- What a parent sees on the report card (rules C3, C5). Same privacy rules as before: no classmates' names or scores.
-- New: every class is scored; the card layout (section), the vacation and reopening dates, conduct, interest,
-- attitude, areas to strengthen, the headteacher's name, and the child's position in each subject.
create or replace function public.parent_report(p_term uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_student public.students%rowtype;
  v_class public.classes%rowtype;
  v_term public.terms%rowtype;
  v_year text;
  v_settings public.settings%rowtype;
  v_subjects jsonb;
  v_scores jsonb;
  v_remark jsonb;
  v_att jsonb;
  v_totals jsonb;
  v_subject_pos jsonb;
  v_next_start date;
  v_size integer;
begin
  select * into v_student from public.students where id = public.parent_child_id();
  if not found then
    raise exception 'Not available';
  end if;
  if not exists (select 1 from public.results_publish where class_id = v_student.class_id and term_id = p_term) then
    raise exception 'These results have not been published yet';
  end if;
  select * into v_class from public.classes where id = v_student.class_id;
  select * into v_term from public.terms where id = p_term;
  select name into v_year from public.academic_years where id = v_term.academic_year_id;
  select * into v_settings from public.settings limit 1;
  select min(t.start_date) into v_next_start from public.terms t where t.start_date > v_term.end_date;

  select coalesce(jsonb_agg(jsonb_build_object('id', sb.id, 'name', sb.name) order by sb.name), '[]'::jsonb) into v_subjects
    from public.class_subjects cs join public.subjects sb on sb.id = cs.subject_id
   where cs.class_id = v_student.class_id;

  select coalesce(jsonb_agg(jsonb_build_object('student_id', sc.student_id, 'subject_id', sc.subject_id, 'class_score', sc.class_score, 'exam_score', sc.exam_score, 'is_absent', sc.is_absent)), '[]'::jsonb) into v_scores
    from public.scores sc where sc.student_id = v_student.id and sc.term_id = p_term;

  select jsonb_build_object('student_id', r.student_id, 'teacher_remark', r.teacher_remark, 'head_remark', r.head_remark,
           'conduct', r.conduct, 'interest', r.interest, 'attitude', r.attitude, 'areas_to_strengthen', r.areas_to_strengthen) into v_remark
    from public.report_remarks r where r.student_id = v_student.id and r.term_id = p_term;

  select jsonb_build_object('student_id', v_student.id, 'school_days', sum(w.school_days), 'days_absent', sum(e.days_absent)) into v_att
    from public.attendance_entries e join public.attendance_weeks w on w.id = e.week_id
   where e.student_id = v_student.id and w.term_id = p_term
  having count(*) > 0;

  select count(*) into v_size from public.students where class_id = v_student.class_id and status = 'active';

  -- anonymous overall totals of every active student in the class (class + exam, absent counts 0), for the position
  select coalesce(jsonb_agg(t.total), '[]'::jsonb) into v_totals
    from (
      select coalesce(sum(coalesce(sc.class_score, 0) + coalesce(sc.exam_score, 0)), 0) as total
        from public.students st
        left join public.scores sc on sc.student_id = st.id and sc.term_id = p_term
       where st.class_id = v_student.class_id and st.status = 'active'
       group by st.id
    ) t;

  -- the child's own position in each subject (1 + the number of classmates with a higher subject total)
  select coalesce(jsonb_object_agg(q.subject_id, q.pos), '{}'::jsonb) into v_subject_pos
    from (
      select sc.subject_id,
             1 + (select count(*) from public.scores o
                    join public.students os on os.id = o.student_id
                   where o.subject_id = sc.subject_id and o.term_id = p_term
                     and os.class_id = v_student.class_id and os.status = 'active'
                     and coalesce(o.class_score, 0) + coalesce(o.exam_score, 0) > coalesce(sc.class_score, 0) + coalesce(sc.exam_score, 0)) as pos
        from public.scores sc
       where sc.student_id = v_student.id and sc.term_id = p_term
    ) q;

  return jsonb_build_object(
    'school', jsonb_build_object('name', v_settings.school_name, 'location', v_settings.location, 'district', v_settings.district,
      'region', v_settings.region, 'circuit', v_settings.circuit, 'logo_url', v_settings.logo_url,
      'next_term_opening_date', v_settings.next_term_opening_date, 'headteacher_name', v_settings.headteacher_name),
    'student', jsonb_build_object('id', v_student.id, 'full_name', v_student.full_name, 'admission_no', v_student.admission_no),
    'class_name', v_class.name, 'section', v_class.section, 'term_name', v_term.name, 'year_name', v_year,
    'term_end_date', v_term.end_date, 'next_term_start', v_next_start,
    'scale', (select coalesce(jsonb_agg(jsonb_build_object('min_score', g.min_score, 'max_score', g.max_score, 'grade', g.grade, 'remark', g.remark)), '[]'::jsonb) from public.grade_scale g),
    'subjects', v_subjects, 'scores', v_scores, 'remark', v_remark, 'attendance', v_att,
    'class_totals', v_totals, 'class_size', v_size, 'subject_positions', v_subject_pos
  );
end $$;
