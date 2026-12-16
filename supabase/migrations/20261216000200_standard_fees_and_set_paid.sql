-- 1. Standard fees are applied automatically. A class that has no fee lines for a term owes the standard fee for its
--    section: GH₵355 for pre-school (Nursery and KG), GH₵345 for primary (Basic and JHS). Both amounts can be changed in
--    School details. A class with its own fee lines (Fees page) uses those instead. Closed terms are never filled in.
alter table public.settings
  add column fee_preschool numeric(10,2) not null default 355 check (fee_preschool >= 0 and fee_preschool <= 1000000),
  add column fee_primary numeric(10,2) not null default 345 check (fee_primary >= 0 and fee_primary <= 1000000);

create function public.class_term_fee(p_class uuid, p_term uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select case
    when p_class is null or p_term is null then 0::numeric
    when exists (select 1 from public.fee_items fi where fi.class_id = p_class and fi.term_id = p_term)
      then (select sum(fi.amount) from public.fee_items fi where fi.class_id = p_class and fi.term_id = p_term)
    when exists (select 1 from public.terms t where t.id = p_term and t.status = 'closed') then 0::numeric
    else coalesce((select case c.section when 'preschool' then coalesce((select fee_preschool from public.settings limit 1), 355)
                                         else coalesce((select fee_primary from public.settings limit 1), 345) end
                     from public.classes c where c.id = p_class), 0)
  end
$$;
revoke execute on function public.class_term_fee(uuid, uuid) from public, anon;
grant execute on function public.class_term_fee(uuid, uuid) to authenticated;

create or replace function public.fee_balances(p_term uuid, p_class uuid default null)
returns table (student_id uuid, admission_no text, full_name text, class_id uuid, owed numeric, paid numeric, balance numeric, arrears numeric)
language sql stable security invoker as $$
  with this_term as (select start_date from public.terms where id = p_term),
  pay as (select py.student_id, py.term_id, sum(py.amount) as total from public.payments py where py.status = 'valid' group by py.student_id, py.term_id)
  select s.id, s.admission_no, s.full_name, s.class_id,
         public.student_owed(s.id, p_term, public.class_term_fee(s.class_id, p_term), s.fee_status),
         coalesce(p.total, 0),
         public.student_owed(s.id, p_term, public.class_term_fee(s.class_id, p_term), s.fee_status) - coalesce(p.total, 0),
         coalesce((
           select sum(
                    public.student_owed(s.id, t2.id, public.class_term_fee(public.student_class_on(s.id, t2.end_date), t2.id), s.fee_status)
                    - coalesce(p2.total, 0))
             from public.terms t2
             left join pay p2 on p2.student_id = s.id and p2.term_id = t2.id
            where t2.start_date < (select start_date from this_term)
         ), 0)
    from public.students s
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
               'owed', public.student_owed(v_student.id, t.id, f.total, v_student.fee_status), 'paid', coalesce(p.total, 0),
               'balance', public.student_owed(v_student.id, t.id, f.total, v_student.fee_status) - coalesce(p.total, 0)) as j
        from public.terms t
        join public.academic_years y on y.id = t.academic_year_id
        cross join lateral (select public.class_term_fee(public.student_class_on(v_student.id, least(t.end_date, current_date)), t.id) as total) f
        left join (select term_id, sum(amount) as total from public.payments where student_id = v_student.id and status = 'valid' group by term_id) p on p.term_id = t.id
       where t.start_date <= current_date
         and (f.total > 0 or p.total is not null or exists (select 1 from public.student_term_fees x where x.student_id = v_student.id and x.term_id = t.id))
    ) q;
  select coalesce(jsonb_agg(jsonb_build_object('receipt_no', py.receipt_no, 'amount', py.amount, 'paid_on', py.paid_on, 'term_name', t.name) order by py.paid_on desc, py.receipt_no desc), '[]'::jsonb) into v_pay
    from public.payments py join public.terms t on t.id = py.term_id
   where py.student_id = v_student.id and py.status = 'valid';
  return jsonb_build_object('terms', v_terms, 'payments', v_pay);
end $$;

-- 2. Editing "Paid" on the Students sheet. The Admin types the total paid for the term. The difference is recorded the
--    normal way, so every cedi still has a receipt and a history: more money is a new receipt; less money voids or
--    corrects the latest receipts (old values stay in the history). Admin only.
create function public.set_term_paid(p_student uuid, p_term uuid, p_total numeric)
returns numeric
language plpgsql security invoker as $$
declare
  v_cur numeric;
  v_diff numeric;
  v_need numeric;
  v public.payments%rowtype;
begin
  if public.app_role() is distinct from 'admin' then
    raise exception 'Only the Admin can change the amount paid';
  end if;
  if p_total is null or p_total < 0 or p_total > 1000000 or scale(p_total) > 2 then
    raise exception 'Enter a valid amount in cedis, with at most 2 decimals';
  end if;
  select coalesce(sum(amount), 0) into v_cur from public.payments where student_id = p_student and term_id = p_term and status = 'valid';
  v_diff := round(p_total - v_cur, 2);
  if v_diff > 0 then
    perform public.record_payment(p_student, p_term, v_diff, current_date, 'Entered on the Students sheet', null);
  elsif v_diff < 0 then
    v_need := -v_diff;
    for v in select * from public.payments where student_id = p_student and term_id = p_term and status = 'valid' order by paid_on desc, created_at desc loop
      exit when v_need <= 0;
      if v.amount <= v_need then
        perform public.void_payment(v.id, 'Total changed on the Students sheet');
        v_need := v_need - v.amount;
      else
        perform public.correct_payment(v.id, v.amount - v_need, null);
        v_need := 0;
      end if;
    end loop;
  end if;
  return p_total;
end $$;
revoke execute on function public.set_term_paid(uuid, uuid, numeric) from public, anon;
grant execute on function public.set_term_paid(uuid, uuid, numeric) to authenticated;
