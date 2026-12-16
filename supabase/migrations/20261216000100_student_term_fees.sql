-- A fee set for one student for one term. Normally what a student owes comes from the class fees and the student's
-- fee status (full, partial scholar, scholar). When the Admin types an amount for a student in the Students sheet,
-- it is stored here and used instead, for that term only. Taking the amount away goes back to the normal fee.
-- Earlier terms keep what they had, so past balances never change when a new term's fee is edited.
create table public.student_term_fees (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id),
  term_id uuid not null references public.terms (id),
  amount numeric(10,2) not null check (amount >= 0 and amount <= 1000000),
  created_by uuid references auth.users default auth.uid(),
  created_at timestamptz not null default now(),
  unique (student_id, term_id)
);
create index student_term_fees_term_idx on public.student_term_fees (term_id);

alter table public.student_term_fees enable row level security;
create policy student_term_fees_read on public.student_term_fees for select to authenticated
  using (public.app_role() in ('admin', 'staff'));
create policy student_term_fees_admin_write on public.student_term_fees for all to authenticated
  using (public.app_role() = 'admin') with check (public.app_role() = 'admin');

-- Changes and removals are kept in the history, and a closed term cannot be changed.
create trigger student_term_fees_history after update on public.student_term_fees
  for each row execute function public.log_history();
create trigger student_term_fees_history_delete after delete on public.student_term_fees
  for each row execute function public.log_history();
create trigger student_term_fees_closed_term before insert or update or delete on public.student_term_fees
  for each row execute function public.block_closed_term();

-- What one student owes for one term: the amount set for them, or else the normal fee.
create function public.student_owed(p_student uuid, p_term uuid, p_class_total numeric, p_status text) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select f.amount from public.student_term_fees f where f.student_id = p_student and f.term_id = p_term),
    public.fee_owed(p_class_total, p_status))
$$;
revoke execute on function public.student_owed(uuid, uuid, numeric, text) from public, anon;
grant execute on function public.student_owed(uuid, uuid, numeric, text) to authenticated;

create or replace function public.fee_balances(p_term uuid, p_class uuid default null)
returns table (student_id uuid, admission_no text, full_name text, class_id uuid, owed numeric, paid numeric, balance numeric, arrears numeric)
language sql stable security invoker as $$
  with this_term as (select start_date from public.terms where id = p_term),
  fees as (select fi.class_id, fi.term_id, sum(fi.amount) as total from public.fee_items fi group by fi.class_id, fi.term_id),
  pay as (select py.student_id, py.term_id, sum(py.amount) as total from public.payments py where py.status = 'valid' group by py.student_id, py.term_id)
  select s.id, s.admission_no, s.full_name, s.class_id,
         public.student_owed(s.id, p_term, coalesce(f.total, 0), s.fee_status),
         coalesce(p.total, 0),
         public.student_owed(s.id, p_term, coalesce(f.total, 0), s.fee_status) - coalesce(p.total, 0),
         coalesce((
           select sum(
                    public.student_owed(s.id, t2.id, coalesce((select sum(fi.amount) from public.fee_items fi
                               where fi.term_id = t2.id and fi.class_id = public.student_class_on(s.id, t2.end_date)), 0), s.fee_status)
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
               'owed', public.student_owed(v_student.id, t.id, coalesce(f.total, 0), v_student.fee_status), 'paid', coalesce(p.total, 0),
               'balance', public.student_owed(v_student.id, t.id, coalesce(f.total, 0), v_student.fee_status) - coalesce(p.total, 0)) as j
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
