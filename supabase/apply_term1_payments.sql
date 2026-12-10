-- Applies the first-term DEFAULTERS list (DEFAUTERS FOR FIRST TERM 2026/2027) to the CURRENT TERM.
-- Run AFTER set_fees.sql (Basic 345, Nursery/KG 355) and after mark_all_paid.sql. Everyone not on the list stays "paid in full".
--
-- For each student on the list it:
--   * sets the fee setting: SCHOLAR -> Scholar, PARTIAL SCHOLAR -> Partial scholar (the fixed partial amount applies);
--   * works out what they have paid = what they owe - the amount still to pay on the list (never below 0);
--   * voids the "Opening record: marked fully paid" receipt and records one payment for the real amount paid.
-- A student who already has any other payment this term (recorded by hand) is left alone and reported, so nothing you entered is lost.
-- Students not found by name and class are listed at the end; fix the name on the Students page and run the script again (it is safe to repeat).
-- Run in the Supabase SQL Editor.
do $$
declare
  v_term uuid;
  v_year text;
  v_next integer;
  r record;
  v_sid uuid;
  v_class uuid;
  v_total numeric;
  v_owed numeric;
  v_paid numeric;
  v_other integer;
  v_open integer;
  v_changed integer := 0;
  v_missing text := '';
  v_kept text := '';
begin
  select id into v_term from public.terms where is_current limit 1;
  if v_term is null then raise exception 'There is no current term. Set it first (Set up > Academic year and terms).'; end if;

  if coalesce((select max(f.amount) from public.fee_items f join public.classes c on c.id = f.class_id where f.term_id = v_term and c.name = 'Basic 1'), 0) <> 345
     or coalesce((select max(f.amount) from public.fee_items f join public.classes c on c.id = f.class_id where f.term_id = v_term and c.name = 'Nursery 1'), 0) <> 355 then
    raise exception 'The fees are not set yet (Basic 345, Nursery and KG 355). Run set_fees.sql first.';
  end if;

  v_year := to_char(current_date, 'YYYY');
  select coalesce(max(substring(p.receipt_no from '^R-' || v_year || '-(\d+)$')::integer), 0)
    into v_next from public.payments p where p.receipt_no ~ ('^R-' || v_year || '-\d+$');

  for r in
    select * from (values
    ('Nursery 1', 'Adaah Nma Mirabel Milody', 155, 'full'),
    ('Nursery 1', 'Adia-Enya Lovia', 150, 'full'),
    ('Nursery 1', 'Adoliba Bertilla', 55, 'full'),
    ('Nursery 1', 'Adongo Jonathan', 355, 'full'),
    ('Nursery 1', 'Alagntana Madson', 355, 'full'),
    ('Nursery 1', 'Anamyiilo Blessing', 205, 'full'),
    ('Nursery 1', 'Apeligiya Romanus', 355, 'full'),
    ('Nursery 1', 'Asa-Ema Melissa', 55, 'full'),
    ('Nursery 1', 'Asosiya Techla', 205, 'full'),
    ('Nursery 1', 'Atanga Agathar', 100, 'full'),
    ('Nursery 1', 'Awaya Soter', 155, 'full'),
    ('Nursery 1', 'Ayidaana Nyaaba Junior', 355, 'full'),
    ('Nursery 1', 'Azuntaaba Maxmilla', 100, 'full'),
    ('Nursery 2', 'A-Engisonga Hurbert', 355, 'full'),
    ('Nursery 2', 'Aba-Erigo Fredric', 5, 'full'),
    ('Nursery 2', 'Aba-Erigo Fredrica', 5, 'full'),
    ('Nursery 2', 'Aberinga Ezekiel', 155, 'full'),
    ('Nursery 2', 'Afooya Jeremiah', 355, 'full'),
    ('Nursery 2', 'Agudabisa Bright', 5, 'full'),
    ('Nursery 2', 'Ajesiba Shadrack', 5, 'full'),
    ('Nursery 2', 'Akanzoe Atolenega Linus', 355, 'full'),
    ('Nursery 2', 'Akolgo Judah', 55, 'full'),
    ('Nursery 2', 'Akongsungre Blessing', 155, 'full'),
    ('Nursery 2', 'Akuntugya Mikel', 55, 'full'),
    ('Nursery 2', 'Alemiya Melody', 55, 'full'),
    ('Nursery 2', 'Alemyere Joseph', 105, 'full'),
    ('Nursery 2', 'Asekiyire Anah', 55, 'full'),
    ('Nursery 2', 'Asekiyire Anna', 155, 'full'),
    ('Nursery 2', 'Atachor Ezekiel', 55, 'full'),
    ('Nursery 2', 'Atasosa Brightness', 55, 'full'),
    ('Nursery 2', 'Atasosa Haruna', 55, 'full'),
    ('Nursery 2', 'Atugba Dorinda', 355, 'full'),
    ('Nursery 2', 'Atule Monica', 205, 'full'),
    ('Nursery 2', 'Ayeliya Jordan', 155, 'full'),
    ('Nursery 2', 'Azoeya Blessing', 55, 'full'),
    ('Nursery 2', 'Azubuga Issabella', 105, 'full'),
    ('KG 1', 'Aberinga Zion', 355, 'scholar'),
    ('KG 1', 'Abizina Elvin', 355, 'full'),
    ('KG 1', 'Abowine Nathan', 105, 'full'),
    ('KG 1', 'Adebuno Emily', 155, 'full'),
    ('KG 1', 'Adongo Charlyn', 177, 'half'),
    ('KG 1', 'Adongo Kelvin', 155, 'full'),
    ('KG 1', 'Akan-Utum Arianna', 155, 'full'),
    ('KG 1', 'Akan-Utum Brianna', 145, 'full'),
    ('KG 1', 'Akanboe Joesaiah', 155, 'full'),
    ('KG 1', 'Akanonge Wisdom', 155, 'full'),
    ('KG 1', 'Akuninga Irene', 105, 'full'),
    ('KG 1', 'Alobase Faith', 155, 'full'),
    ('KG 1', 'Amungya Oliver', 150, 'half'),
    ('KG 1', 'Apo-Eba Emmanuel', 55, 'full'),
    ('KG 1', 'Asumbono Messiah', 355, 'scholar'),
    ('KG 1', 'Atafory Davida', 105, 'full'),
    ('KG 1', 'Atingabuno Edina', 355, 'full'),
    ('KG 1', 'Ayangba Raphael', 105, 'full'),
    ('KG 1', 'Nsoh Kingsley', 150, 'full'),
    ('KG 1', 'Tijani Mubarakatu', 155, 'full'),
    ('KG 2', 'Aben-Enge Deonna', 355, 'scholar'),
    ('KG 2', 'Abere-Enga Eugenia', 155, 'full'),
    ('KG 2', 'Abotizore Emmanuel', 105, 'full'),
    ('KG 2', 'Amiwine Jabin', 100, 'full'),
    ('KG 2', 'Amoah Kendrick', 155, 'half'),
    ('KG 2', 'Atasosa Collins', 55, 'full'),
    ('KG 2', 'Ayelmiire Lareen Abisiwine', 355, 'scholar'),
    ('KG 2', 'Ayidaana Kerzia', 10, 'full'),
    ('KG 2', 'Azagsiya Austin', 155, 'full'),
    ('KG 2', 'Azigiya Ruth', 150, 'full'),
    ('KG 2', 'Azuah Blessing', 55, 'full'),
    ('KG 2', 'Ibrahim Fakila', 155, 'full'),
    ('KG 2', 'Nyaaba Percis', 205, 'full'),
    ('Basic 1', 'Abagna Nathan', 105, 'full'),
    ('Basic 1', 'Adagwine Survival', 45, 'full'),
    ('Basic 1', 'Adoliba Ezra', 170, 'full'),
    ('Basic 1', 'Adongo Precious', 345, 'full'),
    ('Basic 1', 'Akanku Pamela', 95, 'full'),
    ('Basic 1', 'Akwara Emmanuel', 345, 'full'),
    ('Basic 1', 'Alemiya Malvyn', 45, 'full'),
    ('Basic 1', 'Anonti Hayford', 345, 'full'),
    ('Basic 1', 'Asakiyaaba Wilfred', 345, 'full'),
    ('Basic 1', 'Asogro Kelvin', 145, 'full'),
    ('Basic 1', 'Atoguluga Andy', 345, 'full'),
    ('Basic 1', 'Awine Elisah', 45, 'full'),
    ('Basic 1', 'Awolingo Valatine', 345, 'scholar'),
    ('Basic 1', 'Azuntaaba Joel', 145, 'full'),
    ('Basic 1', 'Nyaaba Caswell', 70, 'full'),
    ('Basic 2', 'Abowine Cephas', 145, 'full'),
    ('Basic 2', 'Adaah Miracle', 145, 'full'),
    ('Basic 2', 'Adamboe Samuel', 45, 'full'),
    ('Basic 2', 'Adebuno Aaron', 145, 'full'),
    ('Basic 2', 'Adongo Zita', 145, 'full'),
    ('Basic 2', 'Akanloke Jethro', 145, 'full'),
    ('Basic 2', 'Akannah Rosina', 345, 'scholar'),
    ('Basic 2', 'Akanzoe Nastanly', 345, 'full'),
    ('Basic 2', 'Akolgo Bright', 345, 'full'),
    ('Basic 2', 'Akumbisa Mandy', 345, 'full'),
    ('Basic 2', 'Aleeya Pascalina', 45, 'full'),
    ('Basic 2', 'Anongu Oscar', 345, 'full'),
    ('Basic 2', 'Asaah Rexmond', 45, 'full'),
    ('Basic 2', 'Atuguba Jaydan', 45, 'full'),
    ('Basic 2', 'Atule Josebert', 45, 'full'),
    ('Basic 2', 'Avoyire Edwina', 345, 'full'),
    ('Basic 2', 'Azigya Sandra', 45, 'full'),
    ('Basic 2', 'Nyaaba Valatina', 45, 'full'),
    ('Basic 3', 'A-Eyuure Denicia', 345, 'full'),
    ('Basic 3', 'Adaah Mcaderson', 140, 'full'),
    ('Basic 3', 'Adiburo Jerome', 165, 'full'),
    ('Basic 3', 'Adongo Leo-Degreat', 45, 'full'),
    ('Basic 3', 'Akanzoe Sylvester', 2, 'full'),
    ('Basic 3', 'Alagntana Jesse', 40, 'full'),
    ('Basic 3', 'Alobase Kinford', 145, 'full'),
    ('Basic 3', 'Amoah Tyraphina', 145, 'full'),
    ('Basic 3', 'Atafory Splindy', 95, 'full'),
    ('Basic 3', 'Atanga Gospel', 45, 'full'),
    ('Basic 3', 'Atule Evelyn', 25, 'full'),
    ('Basic 3', 'Awozare Krissy', 45, 'full'),
    ('Basic 3', 'Badu Gilbert', 100, 'full'),
    ('Basic 3', 'Ibrahim Hamida', 95, 'full'),
    ('Basic 3', 'Nyaaba Cyril', 345, 'scholar'),
    ('Basic 4', 'Abagibire Mathilda', 45, 'full'),
    ('Basic 4', 'Akane Gloria', 45, 'full'),
    ('Basic 4', 'Akanyim Francisca', 145, 'full'),
    ('Basic 4', 'Akuniga Wilfred', 95, 'full'),
    ('Basic 4', 'Asumakae Andrems', 145, 'full'),
    ('Basic 4', 'Asumakea Emily', 145, 'full'),
    ('Basic 5', 'Aneriba Faustina', 45, 'full'),
    ('Basic 5', 'Atongo Promise', 45, 'full'),
    ('Basic 5', 'Atuguba Christus', 60, 'full'),
    ('Basic 6', 'Ananoore Catherine', 45, 'full'),
    ('Basic 6', 'Awine Daniela', 45, 'full'),
    ('Basic 6', 'Awinebugra Victor', 145, 'full'),
    ('Basic 6', 'Nyaaba Manasseh', 45, 'full')
    ) as t(class_name, student_name, remaining, fee_status)
  loop
    select s.id, s.class_id into v_sid, v_class
      from public.students s join public.classes c on c.id = s.class_id
     where s.status = 'active' and c.name = r.class_name and lower(btrim(s.full_name)) = lower(btrim(r.student_name))
     limit 1;
    if v_sid is null then
      v_missing := v_missing || r.student_name || ' (' || r.class_name || '); ';
      continue;
    end if;

    select coalesce(sum(f.amount), 0) into v_total from public.fee_items f where f.class_id = v_class and f.term_id = v_term;
    update public.students set fee_status = r.fee_status where id = v_sid and fee_status is distinct from r.fee_status;
    v_owed := public.fee_owed(v_total, r.fee_status);
    v_paid := greatest(v_owed - r.remaining, 0);

    select count(*) filter (where note is distinct from 'Opening record: marked fully paid' and note is distinct from 'From the first-term defaulters list'),
           count(*)
      into v_other, v_open
      from public.payments where student_id = v_sid and term_id = v_term and status = 'valid';
    if v_other > 0 then
      v_kept := v_kept || r.student_name || ' (' || r.class_name || '); ';
      continue;
    end if;

    update public.payments
       set status = 'void', void_reason = 'Corrected from the first-term defaulters list', voided_at = now()
     where student_id = v_sid and term_id = v_term and status = 'valid'
       and note in ('Opening record: marked fully paid', 'From the first-term defaulters list');
    if v_paid > 0 then
      v_next := v_next + 1;
      insert into public.payments (student_id, term_id, amount, paid_on, receipt_no, note)
      values (v_sid, v_term, v_paid, current_date, 'R-' || v_year || '-' || lpad(v_next::text, 4, '0'), 'From the first-term defaulters list');
    end if;
    v_changed := v_changed + 1;
  end loop;

  raise notice 'Updated % students from the defaulters list.', v_changed;
  if v_missing <> '' then raise notice 'NOT FOUND (check the spelling and class on the Students page): %', v_missing; end if;
  if v_kept <> '' then raise notice 'LEFT ALONE (they already have a real payment recorded): %', v_kept; end if;
end $$;

select c.name as class, count(*) as students, sum(b.owed) as term_fees, sum(b.paid) as paid, sum(b.balance) as balance
from public.fee_balances((select id from public.terms where is_current limit 1), null) b
join public.classes c on c.id = b.class_id group by c.name, c.level_order order by c.level_order;
