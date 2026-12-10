-- Who took the money: a payment can name the staff member who collected it (a teacher or the bursar), chosen from the
-- Staff list. This is separate from the logged-in user who typed the receipt, which is still kept in received_by.
alter table public.payments add column collected_by_staff uuid references public.staff (id);

drop function public.record_payment(uuid, uuid, numeric, date, text);
create function public.record_payment(p_student uuid, p_term uuid, p_amount numeric, p_paid_on date, p_note text, p_collected_by uuid default null)
returns table (payment_id uuid, receipt_no text)
language plpgsql security invoker as $$
declare
  v_year text;
  v_next integer;
  v_no text;
  v_id uuid;
begin
  if p_amount is null or p_amount <= 0 then
    raise exception 'The amount must be more than zero';
  end if;
  if p_amount > 1000000 or scale(p_amount) > 2 then
    raise exception 'Enter a valid amount in cedis, with at most 2 decimals';
  end if;
  if p_paid_on is null or p_paid_on > current_date then
    raise exception 'The payment date cannot be in the future';
  end if;
  if p_paid_on < current_date - 366 then
    raise exception 'The payment date is too far in the past';
  end if;
  if not exists (select 1 from public.terms where id = p_term) then
    raise exception 'Term not found';
  end if;
  if not exists (select 1 from public.students where id = p_student and status = 'active') then
    raise exception 'Student not found, or not an active student';
  end if;
  if p_collected_by is not null and not exists (select 1 from public.staff where id = p_collected_by) then
    raise exception 'The staff member who received the money was not found';
  end if;
  if length(coalesce(p_note, '')) > 200 then
    raise exception 'The note can have at most 200 characters';
  end if;

  v_year := to_char(p_paid_on, 'YYYY');
  perform pg_advisory_xact_lock(hashtext('receipt_no_' || v_year));
  select coalesce(max(substring(p.receipt_no from '^R-' || v_year || '-(\d+)$')::integer), 0) + 1
    into v_next
    from public.payments p
   where p.receipt_no ~ ('^R-' || v_year || '-\d+$');
  v_no := 'R-' || v_year || '-' || lpad(v_next::text, 4, '0');

  insert into public.payments (student_id, term_id, amount, paid_on, receipt_no, received_by, note, collected_by_staff)
  values (p_student, p_term, p_amount, p_paid_on, v_no, auth.uid(), nullif(btrim(coalesce(p_note, '')), ''), p_collected_by)
  returning id into v_id;

  return query select v_id, v_no;
end $$;

grant execute on function public.record_payment(uuid, uuid, numeric, date, text, uuid) to authenticated;

-- Correcting an amount that was entered wrongly. Payments are never edited (rule F6): the old receipt is voided with the
-- reason "Corrected" and a new receipt is made with the right amount, in one step. Admin only, like voiding.
create function public.correct_payment(p_payment uuid, p_amount numeric, p_paid_on date, p_collected_by uuid default null)
returns table (payment_id uuid, receipt_no text)
language plpgsql security invoker as $$
declare
  v public.payments%rowtype;
begin
  if public.app_role() is distinct from 'admin' then
    raise exception 'Only the Admin can correct a payment';
  end if;
  select * into v from public.payments where id = p_payment;
  if v.id is null then raise exception 'Payment not found'; end if;
  if v.status = 'void' then raise exception 'This payment is already voided'; end if;
  perform public.void_payment(p_payment, 'Corrected: ' || to_char(v.amount, 'FM999999990.00') || ' changed to ' || to_char(p_amount, 'FM999999990.00'));
  return query select * from public.record_payment(v.student_id, v.term_id, p_amount, coalesce(p_paid_on, v.paid_on),
    nullif('Replaces ' || v.receipt_no || coalesce('. ' || v.note, ''), ''), coalesce(p_collected_by, v.collected_by_staff));
end $$;
grant execute on function public.correct_payment(uuid, numeric, date, uuid) to authenticated;
revoke execute on function public.record_payment(uuid, uuid, numeric, date, text, uuid) from public, anon;
revoke execute on function public.correct_payment(uuid, numeric, date, uuid) from public, anon;
