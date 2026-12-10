-- Marks every active student as having paid their school fees for the CURRENT TERM, in full.
-- Each student gets one cash payment equal to what they owe this term (half fees and scholars are respected:
-- a scholar owes nothing, so gets no payment). Students who have already paid something this term are left alone.
-- Afterwards, correct the exceptions on the Payments screen: void the receipt of a student who has not paid
-- (the reason is asked for) and record what they really paid, or change a student's Fees setting to Half or Scholar first.
-- Run in the Supabase SQL Editor after the students are imported. Run it only once.
do $$
declare
  v_term uuid;
  v_year text;
  v_next integer;
  r record;
  v_n integer := 0;
begin
  select id into v_term from public.terms where is_current limit 1;
  if v_term is null then raise exception 'There is no current term. Set it first (Set up > Academic year and terms).'; end if;
  v_year := to_char(current_date, 'YYYY');
  select coalesce(max(substring(p.receipt_no from '^R-' || v_year || '-(\d+)$')::integer), 0)
    into v_next from public.payments p where p.receipt_no ~ ('^R-' || v_year || '-\d+$');

  for r in
    select b.student_id, b.owed from public.fee_balances(v_term, null) b
    join public.students s on s.id = b.student_id
    where s.status = 'active' and b.owed > 0
      and not exists (select 1 from public.payments p where p.student_id = b.student_id and p.term_id = v_term and p.status = 'valid')
    order by b.class_id, b.full_name
  loop
    v_next := v_next + 1;
    insert into public.payments (student_id, term_id, amount, paid_on, receipt_no, note)
    values (r.student_id, v_term, r.owed, current_date, 'R-' || v_year || '-' || lpad(v_next::text, 4, '0'), 'Opening record: marked fully paid');
    v_n := v_n + 1;
  end loop;
  raise notice 'Marked % students as fully paid for the current term.', v_n;
end $$;

select c.name as class, count(*) as students, sum(b.owed) as owed, sum(b.paid) as paid, sum(b.balance) as balance
from public.fee_balances((select id from public.terms where is_current limit 1), null) b
join public.classes c on c.id = b.class_id group by c.name, c.level_order order by c.level_order;
