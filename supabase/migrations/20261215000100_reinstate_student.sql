-- A student who was removed from the school list (withdrawn, transferred out or entered by mistake) can be restored.
-- The restoring is recorded in the student's history as "Restored", with a reason, and counts as a return in the
-- enrolment turnover (the same as a transfer in). Nothing is ever deleted: the withdrawal and the restoring both stay on record.

alter table public.student_movements drop constraint student_movements_movement_check;
alter table public.student_movements add constraint student_movements_movement_check
  check (movement in ('new', 'transfer_in', 'transfer_out', 'withdrawn', 'graduated', 'promoted', 'repeated', 'reinstated'));

create or replace function public.record_movement(
  p_student uuid, p_movement text, p_moved_on date, p_reason text
) returns void
language plpgsql security invoker as $$
declare
  v_status text;
  v_class uuid;
  v_term uuid;
  v_new_status text;
  v_rows integer;
begin
  select status, class_id into v_status, v_class from public.students where id = p_student;
  if not found then
    raise exception 'Student not found';
  end if;

  if p_movement in ('transfer_out', 'withdrawn', 'graduated') then
    if v_status <> 'active' then
      raise exception 'Only an active student can be moved out';
    end if;
    v_new_status := case p_movement
      when 'transfer_out' then 'transferred_out'
      when 'withdrawn' then 'withdrawn'
      else 'graduated' end;
  elsif p_movement in ('transfer_in', 'reinstated') then
    if v_status = 'active' then
      raise exception 'This student is already active';
    end if;
    v_new_status := 'active';
  else
    raise exception 'Unknown movement';
  end if;

  if p_moved_on is null or p_moved_on > current_date then
    raise exception 'The date cannot be in the future';
  end if;
  if p_movement <> 'graduated' and btrim(coalesce(p_reason, '')) = '' then
    raise exception 'Give a reason';
  end if;

  select id into v_term from public.terms where is_current limit 1;
  if v_term is null then
    raise exception 'Set the current term first';
  end if;

  update public.students set status = v_new_status where id = p_student;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    raise exception 'Only the Admin can change a student status';
  end if;

  insert into public.student_movements (student_id, term_id, movement, moved_on, reason, from_class_id, to_class_id)
  values (
    p_student, v_term, p_movement, p_moved_on, nullif(btrim(p_reason), ''),
    case when p_movement in ('transfer_in', 'reinstated') then null else v_class end,
    case when p_movement in ('transfer_in', 'reinstated') then v_class else null end
  );
end $$;

create or replace function public.enrolment_turnover(p_term uuid)
returns table (class_id uuid, gender text, opening bigint, new_admissions bigint, transfers_in bigint, transfers_out bigint,
               withdrawn bigint, graduated bigint, promoted_in bigint, promoted_out bigint, closing bigint)
language sql stable security invoker as $$
  with t as (
    select tm.start_date,
           (select min(t2.start_date) from public.terms t2 where t2.start_date > tm.start_date) as next_start
      from public.terms tm where tm.id = p_term
  ),
  ev as (
    select m.to_class_id as class_id, coalesce(s.gender, 'unstated') as gender, m.moved_on, m.movement, 1 as delta, true as is_in
      from public.student_movements m join public.students s on s.id = m.student_id
     where m.to_class_id is not null
    union all
    select m.from_class_id, coalesce(s.gender, 'unstated') as gender, m.moved_on, m.movement, -1, false
      from public.student_movements m join public.students s on s.id = m.student_id
     where m.from_class_id is not null
  ),
  sums as (
    select e.class_id, e.gender,
           coalesce(sum(e.delta) filter (where e.moved_on < t.start_date), 0) as opening,
           count(*) filter (where in_win and e.is_in and e.movement = 'new') as new_admissions,
           count(*) filter (where in_win and e.is_in and e.movement in ('transfer_in', 'reinstated')) as transfers_in,
           count(*) filter (where in_win and not e.is_in and e.movement = 'transfer_out') as transfers_out,
           count(*) filter (where in_win and not e.is_in and e.movement = 'withdrawn') as withdrawn,
           count(*) filter (where in_win and not e.is_in and e.movement = 'graduated') as graduated,
           count(*) filter (where in_win and e.is_in and e.movement = 'promoted') as promoted_in,
           count(*) filter (where in_win and not e.is_in and e.movement = 'promoted') as promoted_out,
           coalesce(sum(e.delta) filter (where t.next_start is null or e.moved_on < t.next_start), 0) as closing
      from ev e cross join t
      cross join lateral (select e.moved_on >= t.start_date and (t.next_start is null or e.moved_on < t.next_start) as in_win) w
     group by e.class_id, e.gender
  )
  select c.id, g.gender,
         coalesce(s.opening, 0), coalesce(s.new_admissions, 0), coalesce(s.transfers_in, 0), coalesce(s.transfers_out, 0),
         coalesce(s.withdrawn, 0), coalesce(s.graduated, 0), coalesce(s.promoted_in, 0), coalesce(s.promoted_out, 0), coalesce(s.closing, 0)
    from public.classes c
    cross join (values ('male'), ('female'), ('unstated')) as g (gender)
    left join sums s on s.class_id = c.id and s.gender = g.gender
   order by c.level_order, g.gender
$$;

create or replace function public.turnover_students(p_term uuid)
returns table (student_id uuid, full_name text, admission_no text, gender text, class_id uuid, movement text, moved_on date, reason text)
language sql stable security invoker as $$
  with t as (
    select tm.start_date,
           (select min(t2.start_date) from public.terms t2 where t2.start_date > tm.start_date) as next_start
      from public.terms tm where tm.id = p_term
  )
  select s.id, s.full_name, s.admission_no, s.gender, coalesce(m.to_class_id, m.from_class_id), m.movement, m.moved_on, m.reason
    from public.student_movements m
    join public.students s on s.id = m.student_id
    cross join t
   where m.movement in ('new', 'transfer_in', 'reinstated', 'transfer_out', 'withdrawn', 'graduated')
     and m.moved_on >= t.start_date and (t.next_start is null or m.moved_on < t.next_start)
   order by m.moved_on, s.full_name
$$;
