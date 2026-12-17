-- T41: move a student to a different class (for example when they were entered in the wrong class).
-- The move is written to the student's history, so fees, attendance and reports follow the new class.
-- It counts from the start of the current term, so this term's fees and balances use the new class straight away.
-- Only the Admin can do it. Past terms that are already closed are not touched.

alter table public.student_movements drop constraint student_movements_movement_check;
alter table public.student_movements add constraint student_movements_movement_check
  check (movement in ('new', 'transfer_in', 'transfer_out', 'withdrawn', 'graduated', 'promoted', 'repeated', 'reinstated', 'class_changed'));

create function public.change_class(p_student uuid, p_class uuid, p_reason text default null)
returns void
language plpgsql security invoker as $$
declare
  v_status text;
  v_old uuid;
  v_term uuid;
  v_start date;
  v_last date;
  v_rows integer;
begin
  select status, class_id into v_status, v_old from public.students where id = p_student;
  if not found then
    raise exception 'Student not found';
  end if;
  if v_status <> 'active' then
    raise exception 'Only a student who is in the school can be moved to another class';
  end if;
  if p_class is null or not exists (select 1 from public.classes where id = p_class) then
    raise exception 'Choose the class to move the student to';
  end if;
  if v_old = p_class then
    raise exception 'This student is already in that class';
  end if;

  select id, start_date into v_term, v_start from public.terms where is_current limit 1;
  if v_term is null then
    raise exception 'Set the current term first';
  end if;

  update public.students set class_id = p_class where id = p_student;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    raise exception 'Only the Admin can move a student to another class';
  end if;

  -- Dated so that it is the student's latest move, and no later than today.
  select max(moved_on) into v_last from public.student_movements where student_id = p_student;
  insert into public.student_movements (student_id, term_id, movement, moved_on, reason, from_class_id, to_class_id)
  values (p_student, v_term, 'class_changed',
          least(current_date, greatest(coalesce(v_last, v_start), v_start)),
          coalesce(nullif(btrim(p_reason), ''), 'Moved to the correct class'), v_old, p_class);
end $$;

revoke execute on function public.change_class(uuid, uuid, text) from public, anon;
grant execute on function public.change_class(uuid, uuid, text) to authenticated;
