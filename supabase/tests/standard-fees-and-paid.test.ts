// Standard fees by section (automatic) and editing "Paid" on the Students sheet.
import { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, it } from 'vitest'
import { asUser, createTestDb } from './helpers'

let db: PGlite
const id: Record<string, string> = {}
const one = async (sql: string, p: unknown[] = []) => (await db.query<{ id: string }>(sql, p)).rows[0].id
const as = <T>(uid: string | null, sql: string, p: unknown[] = []) => asUser(db, uid, async () => (await db.query<T>(sql, p)).rows)
type B = { full_name: string; owed: string; paid: string; balance: string }
const row = async (term: string, name: string) => (await as<B>(id.admin, `select * from fee_balances($1)`, [term])).find((b) => b.full_name === name)!
const setPaid = (student: string, total: number, uid = id.admin) => as(uid, `select set_term_paid($1, $2, $3)`, [student, id.t2, total])
const validTotal = async (student: string) => Number((await db.query<{ n: string }>(`select coalesce(sum(amount),0) n from payments where student_id = $1 and term_id = $2 and status = 'valid'`, [student, id.t2])).rows[0].n)

beforeAll(async () => {
  db = await createTestDb()
  id.admin = await one(`insert into auth.users (email) values ('a@t') returning id`)
  id.staff = await one(`insert into auth.users (email) values ('s@t') returning id`)
  id.parent = await one(`insert into auth.users (email) values ('p@t') returning id`)
  await db.exec(`insert into profiles (auth_user_id, full_name, role) values ('${id.admin}','Head','admin'), ('${id.staff}','Teacher','staff')`)
  const y = await one(`insert into academic_years (name,start_date,end_date,is_current) values ('2026/2027','2026-01-01','2027-07-31',true) returning id`)
  id.t1 = await one(`insert into terms (academic_year_id,name,start_date,end_date) values ($1,'Term 1','2026-01-05','2026-04-02') returning id`, [y])
  id.t2 = await one(`insert into terms (academic_year_id,name,start_date,end_date,is_current) values ($1,'Term 2','2026-04-27','2026-07-31',true) returning id`, [y])
  id.nur = await one(`insert into classes (name, level_order, section) values ('Nursery 1', 1, 'preschool') returning id`)
  id.b3 = await one(`insert into classes (name, level_order) values ('Basic 3', 8) returning id`)
  id.own = await one(`insert into classes (name, level_order) values ('Basic 4', 9) returning id`)
  id.ama = await one(`insert into students (full_name, gender, class_id) values ('Ama','female',$1) returning id`, [id.nur])
  id.kofi = await one(`insert into students (full_name, gender, class_id) values ('Kofi','male',$1) returning id`, [id.b3])
  id.yaw = await one(`insert into students (full_name, gender, class_id) values ('Yaw','male',$1) returning id`, [id.own])
  await db.exec(`insert into fee_items (class_id, term_id, name, amount) values ('${id.own}','${id.t2}','School fees',400), ('${id.own}','${id.t2}','PTA',10)`)
  await db.exec(`insert into parent_access (student_id, code_hash, auth_user_id) values ('${id.ama}','h','${id.parent}')`)
})

describe('standard fees', () => {
  it('pre-school classes owe 355 and primary classes owe 345 with nothing set up', async () => {
    expect(Number((await row(id.t2, 'Ama')).owed)).toBe(355)
    expect(Number((await row(id.t2, 'Kofi')).owed)).toBe(345)
  })
  it('a class with its own fee lines uses them instead', async () => {
    expect(Number((await row(id.t2, 'Yaw')).owed)).toBe(410)
  })
  it('the amounts can be changed in the settings', async () => {
    await db.exec(`insert into settings (school_name) select 'A' where not exists (select 1 from settings)`)
    await db.exec(`update settings set fee_preschool = 360, fee_primary = 350`)
    expect(Number((await row(id.t2, 'Ama')).owed)).toBe(360)
    expect(Number((await row(id.t2, 'Kofi')).owed)).toBe(350)
    await db.exec(`update settings set fee_preschool = 355, fee_primary = 345`)
  })
  it('an earlier term counts too, so arrears follow, and a typed fee still wins', async () => {
    const b = (await as<{ arrears: string }>(id.admin, `select * from fee_balances($1) where full_name = 'Kofi'`, [id.t2]))[0]
    expect(Number(b.arrears)).toBe(345)
    await db.exec(`insert into student_term_fees (student_id, term_id, amount) values ('${id.kofi}','${id.t2}',100)`)
    expect(Number((await row(id.t2, 'Kofi')).owed)).toBe(100)
  })
  it('a closed term is not filled in with the standard fee', async () => {
    await db.exec(`update terms set status = 'closed' where id = '${id.t1}'`)
    const b = (await as<{ arrears: string }>(id.admin, `select * from fee_balances($1) where full_name = 'Ama'`, [id.t2]))[0]
    expect(Number(b.arrears)).toBe(0)
    await db.exec(`update terms set status = 'open' where id = '${id.t1}'`)
  })
  it('the parent sees the standard fee', async () => {
    const f = (await as<{ f: { terms: { term_name: string; owed: number }[] } }>(id.parent, `select parent_fees() as f`))[0].f
    expect(f.terms.find((t) => t.term_name === 'Term 2')!.owed).toBe(355)
  })
})

describe('set_term_paid (Paid on the Students sheet)', () => {
  it('more money is recorded as a new receipt and the balance follows', async () => {
    await setPaid(id.ama, 200)
    const r = await row(id.t2, 'Ama')
    expect([Number(r.paid), Number(r.balance)]).toEqual([200, 155])
    const p = (await db.query<{ receipt_no: string; note: string }>(`select receipt_no, note from payments where student_id = $1 and status = 'valid'`, [id.ama])).rows
    expect(p).toHaveLength(1)
    expect(p[0].note).toBe('Entered on the Students sheet')
  })
  it('typing the same amount changes nothing', async () => {
    await setPaid(id.ama, 200)
    expect((await db.query(`select 1 from payments where student_id = '${id.ama}'`)).rows).toHaveLength(1)
  })
  it('a higher total adds only the difference', async () => {
    await setPaid(id.ama, 300)
    expect(await validTotal(id.ama)).toBe(300)
    expect((await db.query(`select 1 from payments where student_id = '${id.ama}' and status = 'valid'`)).rows).toHaveLength(2)
  })
  it('a lower total voids or corrects the latest receipts and keeps the old ones on record', async () => {
    await setPaid(id.ama, 150) // 200 + 100 -> void the 100, correct the 200 to 150
    expect(await validTotal(id.ama)).toBe(150)
    const all = await db.query<{ status: string }>(`select status from payments where student_id = '${id.ama}'`)
    expect(all.rows.filter((x) => x.status === 'void').length).toBeGreaterThanOrEqual(2)
    expect((await row(id.t2, 'Ama')).balance).toBe('205.00')
  })
  it('can go back to zero', async () => {
    await setPaid(id.ama, 0)
    expect(await validTotal(id.ama)).toBe(0)
  })
  it('refuses Staff and bad amounts', async () => {
    await expect(setPaid(id.ama, 10, id.staff)).rejects.toThrow(/Only the Admin/)
    await expect(setPaid(id.ama, -1)).rejects.toThrow(/valid amount/)
    await expect(setPaid(id.ama, 12.345)).rejects.toThrow(/valid amount/)
    await expect(setPaid(id.ama, 2000000)).rejects.toThrow(/valid amount/)
  })
  it('does not change a closed term', async () => {
    await db.exec(`update terms set status = 'closed' where id = '${id.t2}'`)
    await expect(setPaid(id.ama, 50)).rejects.toThrow(/closed/)
  })
})
