// Clear-all-data script, and half-fee / scholar handling in the balances.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { asUser, createTestDb } from './helpers'

const sql = (f: string) => readFileSync(join(__dirname, '..', f), 'utf8')
const count = async (db: PGlite, q: string) => Number((await db.query<{ n: string }>(q)).rows[0].n)

describe('reset_for_pilot.sql', () => {
  it('refuses to run as shipped and leaves the data alone', async () => {
    const db = await createTestDb()
    await db.exec(sql('sample_data.sql'))
    const before = await count(db, 'select count(*) n from students')
    expect(before).toBeGreaterThan(0)
    await expect(db.exec(sql('reset_for_pilot.sql'))).rejects.toThrow()
    expect(await count(db, 'select count(*) n from students')).toBe(before)
  })

  it('wipes everything and seeds the standard setup once confirmed', async () => {
    const db = await createTestDb()
    await db.exec(sql('sample_data.sql'))
    await db.exec(sql('reset_for_pilot.sql').replace("confirmed text := 'NO'", "confirmed text := 'YES'"))
    for (const t of ['students', 'payments', 'scores', 'report_remarks']) expect(await count(db, `select count(*) n from ${t}`)).toBe(0)
    expect(await count(db, 'select count(*) n from classes')).toBe(13)
    expect(await count(db, "select count(*) n from classes where section = 'preschool'")).toBe(4)
    expect(await count(db, 'select count(*) n from terms')).toBe(3)
    expect(await count(db, 'select count(*) n from fee_items')).toBe(39)
    expect(await count(db, "select count(*) n from fee_items f join classes c on c.id = f.class_id where c.section='preschool' and f.amount = 355")).toBe(12)
    expect(await count(db, "select count(*) n from fee_items f join classes c on c.id = f.class_id where c.section='primary' and f.amount = 345")).toBe(27)
  })
})

describe('half fees and scholars', () => {
  const id: Record<string, string> = {}
  const one = async (db: PGlite, q: string, p: unknown[] = []) => (await db.query<{ id: string }>(q, p)).rows[0].id
  let db: PGlite
  beforeAll(async () => {
    db = await createTestDb()
    id.admin = await one(db, `insert into auth.users (email) values ('a@t') returning id`)
    id.staff = await one(db, `insert into auth.users (email) values ('s@t') returning id`)
    await db.exec(`insert into profiles (auth_user_id, full_name, role) values ('${id.admin}','H','admin'), ('${id.staff}','T','staff')`)
    const y = await one(db, `insert into academic_years (name,start_date,end_date,is_current) values ('2026/2027','2026-09-01','2027-07-31',true) returning id`)
    id.t = await one(db, `insert into terms (academic_year_id,name,start_date,end_date,is_current) values ($1,'Term 1','2026-09-07','2026-12-17',true) returning id`, [y])
    id.c = await one(db, `insert into classes (name, level_order) values ('Basic 3', 7) returning id`)
    await db.exec(`insert into fee_items (class_id, term_id, name, amount) values ('${id.c}','${id.t}','School fees',355)`)
    for (const [k, n, f] of [['full', 'Full', 'full'], ['half', 'Half', 'half'], ['schol', 'Scholar', 'scholar']])
      id[k] = await one(db, `insert into students (full_name, gender, class_id, fee_status) values ($1,'male',$2,$3) returning id`, [n, id.c, f])
    await db.exec(`insert into payments (student_id, term_id, amount, receipt_no) values ('${id.half}','${id.t}',100,'R1')`)
  })

  it('owed is full, half or nothing, and part payments reduce it', async () => {
    const r = await asUser(db, id.staff, async () => (await db.query<{ full_name: string; owed: string; balance: string }>(`select * from fee_balances($1, $2)`, [id.t, id.c])).rows)
    const by = Object.fromEntries(r.map((x) => [x.full_name, [Number(x.owed), Number(x.balance)]]))
    expect(by.Full).toEqual([355, 355])
    expect(by.Half).toEqual([205, 105])
    expect(by.Scholar).toEqual([0, 0])
  })

  it('only an Admin can change a fee status', async () => {
    // staff are stopped (by the trigger or by row security) - either way the status must not change
    await asUser(db, id.staff, () => db.query(`update students set fee_status = 'scholar' where id = $1`, [id.full])).catch(() => null)
    expect(await count(db, `select count(*) n from students where id = '${id.full}' and fee_status = 'full'`)).toBe(1)
    await asUser(db, id.admin, () => db.query(`update students set fee_status = 'half' where id = $1`, [id.full]))
    expect(await count(db, `select count(*) n from students where id = '${id.full}' and fee_status = 'half'`)).toBe(1)
  })
})

describe('pilot data scripts', () => {
  it('seed_staff.sql adds the staff once and sets the form teachers; mark_all_paid.sql pays everyone once', async () => {
    const db = await createTestDb()
    await db.exec(sql('sample_data.sql'))
    await db.exec(sql('reset_for_pilot.sql').replace("confirmed text := 'NO'", "confirmed text := 'YES'"))
    await db.exec(sql('seed_staff.sql'))
    await db.exec(sql('seed_staff.sql'))
    expect(await count(db, 'select count(*) n from staff')).toBe(10)
    expect(await count(db, 'select count(*) n from classes where form_teacher_id is not null')).toBe(9)
    expect(await count(db, "select count(*) n from staff where subject_notes = 'Head teacher' and class_id is null")).toBe(1)
    const c = (await db.query<{ id: string }>(`select id from classes where name = 'Nursery 1'`)).rows[0].id
    const b = (await db.query<{ id: string }>(`select id from classes where name = 'Basic 6'`)).rows[0].id
    await db.exec(`insert into students (full_name, gender, class_id, locality) values ('A','male','${c}','Nabango'), ('B','female','${b}',null), ('C','male','${b}',null)`)
    await db.exec(`update students set fee_status = 'half' where full_name = 'C'`)
    await db.exec(sql('mark_all_paid.sql'))
    await db.exec(sql('mark_all_paid.sql'))
    expect(await count(db, 'select count(*) n from payments')).toBe(3)
    expect(await count(db, "select count(distinct receipt_no) n from payments where receipt_no ~ ('^R-' || to_char(current_date,'YYYY') || '-000[123]$')")).toBe(3)
    expect(await count(db, 'select coalesce(sum(amount),0) n from payments')).toBe(355 + 345 + 205)
    expect(await count(db, "select count(*) n from students where locality = 'Nabango'")).toBe(1)
  })
})

describe('partial scholar fee is a fixed amount from School details', () => {
  it('uses 205 by default, follows the setting, never exceeds the class fee, and reaches the balances', async () => {
    const db = await createTestDb()
    await db.exec(sql('sample_data.sql'))
    await db.exec(sql('reset_for_pilot.sql').replace("confirmed text := 'NO'", "confirmed text := 'YES'"))
    const owed = async (total: number, st: string) => Number((await db.query<{ v: string }>(`select fee_owed(${total}, '${st}') v`)).rows[0].v)
    expect([await owed(355, 'half'), await owed(345, 'half'), await owed(150, 'half'), await owed(355, 'full'), await owed(355, 'scholar')]).toEqual([205, 205, 150, 355, 0])
    await db.exec(`update settings set partial_scholar_fee = 180`)
    expect(await owed(355, 'half')).toBe(180)
    const c = (await db.query<{ id: string }>(`select id from classes where name = 'Basic 6'`)).rows[0].id
    await db.exec(`insert into students (full_name, gender, class_id, fee_status) values ('P', null, '${c}', 'half')`)
    const t = (await db.query<{ id: string }>(`select id from terms where is_current`)).rows[0].id
    const b = (await db.query<{ owed: string; arrears: string }>(`select owed, arrears from fee_balances($1, $2)`, [t, c])).rows[0]
    expect([Number(b.owed), Number(b.arrears)]).toEqual([180, 0])
  })
})

describe('apply_term1_payments.sql', () => {
  it('turns "paid in full" into the real part payments and fee settings from the defaulters list, and can be repeated', async () => {
    const db = await createTestDb()
    await db.exec(sql('reset_for_pilot.sql').replace("confirmed text := 'NO'", "confirmed text := 'YES'"))
    const cls = async (n: string) => (await db.query<{ id: string }>(`select id from classes where name = $1`, [n])).rows[0].id
    const b1 = await cls('Basic 1')
    const n2 = await cls('Nursery 2')
    const kg2 = await cls('KG 2')
    const add = (name: string, c: string) => db.query(`insert into students (full_name, class_id) values ($1, $2)`, [name, c])
    await add('Adagwine Survival', b1) // owes 45 of 345 -> paid 300
    await add('Awolingo Valatine', b1) // scholar
    await add('Akolgo Judah', n2) // owes 55 of 355 -> paid 300
    await add('Amoah Kendrick', kg2) // partial scholar, owes 155 of 205 -> paid 50
    await add('Not On List', b1) // stays fully paid
    await db.exec(sql('mark_all_paid.sql'))
    await db.exec(sql('apply_term1_payments.sql'))
    await db.exec(sql('apply_term1_payments.sql'))
    const bal = async () =>
      Object.fromEntries(
        (await db.query<{ full_name: string; owed: string; paid: string; balance: string }>(`select * from fee_balances((select id from terms where is_current), null)`)).rows.map((x) => [x.full_name, [Number(x.owed), Number(x.paid), Number(x.balance)]]),
      )
    const by = await bal()
    expect(by['Adagwine Survival']).toEqual([345, 300, 45])
    expect(by['Awolingo Valatine']).toEqual([0, 0, 0])
    expect(by['Akolgo Judah']).toEqual([355, 300, 55])
    expect(by['Amoah Kendrick']).toEqual([205, 50, 155])
    expect(by['Not On List']).toEqual([345, 345, 0])
    expect(await count(db, "select count(*) n from students where fee_status = 'scholar'")).toBe(1)
    expect(await count(db, "select count(*) n from students where fee_status = 'half'")).toBe(1)
  })
})
