// A fee typed for one student for one term (Students sheet): used instead of the normal fee, for that term only.
import { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, it } from 'vitest'
import { asUser, createTestDb } from './helpers'

let db: PGlite
const id: Record<string, string> = {}
const one = async (sql: string, p: unknown[] = []) => (await db.query<{ id: string }>(sql, p)).rows[0].id
const as = <T>(uid: string | null, sql: string, p: unknown[] = []) => asUser(db, uid, async () => (await db.query<T>(sql, p)).rows)
type B = { full_name: string; owed: string; paid: string; balance: string; arrears: string }
const balances = (term: string) => as<B>(id.staff, `select * from fee_balances($1, $2)`, [term, id.cls])
const owedOf = async (term: string, name: string) => Number((await balances(term)).find((b) => b.full_name === name)!.owed)

beforeAll(async () => {
  db = await createTestDb()
  id.admin = await one(`insert into auth.users (email) values ('a@t') returning id`)
  id.staff = await one(`insert into auth.users (email) values ('s@t') returning id`)
  id.parent = await one(`insert into auth.users (email) values ('p@t') returning id`)
  await db.exec(`insert into profiles (auth_user_id, full_name, role) values ('${id.admin}','Head','admin'), ('${id.staff}','Teacher','staff')`)
  const y = await one(`insert into academic_years (name,start_date,end_date,is_current) values ('2026/2027','2026-01-01','2027-07-31',true) returning id`)
  id.t1 = await one(`insert into terms (academic_year_id,name,start_date,end_date) values ($1,'Term 1','2026-01-05','2026-04-02') returning id`, [y])
  id.t2 = await one(`insert into terms (academic_year_id,name,start_date,end_date,is_current) values ($1,'Term 2','2026-04-27','2026-07-31',true) returning id`, [y])
  id.cls = await one(`insert into classes (name, level_order) values ('Basic 3', 8) returning id`)
  id.ama = await one(`insert into students (full_name, gender, class_id) values ('Ama','female',$1) returning id`, [id.cls])
  id.kofi = await one(`insert into students (full_name, gender, class_id, fee_status) values ('Kofi','male',$1,'half') returning id`, [id.cls])
  await db.exec(`insert into parent_access (student_id, code_hash, auth_user_id) values ('${id.ama}','h','${id.parent}')`)
  for (const t of [id.t1, id.t2]) await db.exec(`insert into fee_items (class_id, term_id, name, amount) values ('${id.cls}','${t}','School fees',355)`)
})

describe('student_term_fees', () => {
  it('uses the normal fee until a fee is set for the student', async () => {
    expect(await owedOf(id.t2, 'Ama')).toBe(355)
    expect(await owedOf(id.t2, 'Kofi')).toBe(205) // partial scholar
  })

  it('the Admin can set a fee; it replaces the class fee and the fee status, for that term only', async () => {
    await as(id.admin, `insert into student_term_fees (student_id, term_id, amount) values ($1, $2, 300), ($3, $2, 100)`, [id.ama, id.t2, id.kofi])
    expect(await owedOf(id.t2, 'Ama')).toBe(300)
    expect(await owedOf(id.t2, 'Kofi')).toBe(100)
    expect(await owedOf(id.t1, 'Ama')).toBe(355) // the earlier term is untouched
  })

  it('balance, arrears and the parent view follow the new fee', async () => {
    await db.exec(`insert into payments (student_id, term_id, amount, receipt_no) values ('${id.ama}','${id.t2}',120,'R-9')`)
    const ama = (await balances(id.t2)).find((b) => b.full_name === 'Ama')!
    expect([Number(ama.owed), Number(ama.paid), Number(ama.balance), Number(ama.arrears)]).toEqual([300, 120, 180, 355])
    const f = (await as<{ f: { terms: { term_name: string; owed: number; balance: number }[] } }>(id.parent, `select parent_fees() as f`))[0].f
    expect(f.terms.find((t) => t.term_name === 'Term 2')).toMatchObject({ owed: 300, balance: 180 })
  })

  it('a fee of zero is allowed, and a negative or huge amount is refused', async () => {
    await as(id.admin, `update student_term_fees set amount = 0 where student_id = $1 and term_id = $2`, [id.kofi, id.t2])
    expect(await owedOf(id.t2, 'Kofi')).toBe(0)
    await expect(as(id.admin, `update student_term_fees set amount = -5 where student_id = $1`, [id.kofi])).rejects.toThrow()
    await expect(as(id.admin, `update student_term_fees set amount = 2000000 where student_id = $1`, [id.kofi])).rejects.toThrow()
  })

  it('taking the fee away goes back to the normal fee, and the old value stays in the history', async () => {
    await as(id.admin, `delete from student_term_fees where student_id = $1 and term_id = $2`, [id.ama, id.t2])
    expect(await owedOf(id.t2, 'Ama')).toBe(355)
    const h = await db.query(`select old_values from history where table_name = 'student_term_fees'`)
    expect(h.rows.length).toBeGreaterThanOrEqual(2)
  })

  it('Staff can see the balances but cannot set or change a fee', async () => {
    await expect(as(id.staff, `insert into student_term_fees (student_id, term_id, amount) values ($1, $2, 10)`, [id.ama, id.t2])).rejects.toThrow(/row-level security/)
    const rows = await as(id.staff, `update student_term_fees set amount = 1 where student_id = $1 returning id`, [id.kofi])
    expect(rows).toEqual([])
    expect(await as(id.staff, `select id from student_term_fees`)).toHaveLength(1)
  })

  it('logged-out visitors and parents cannot read the fees table', async () => {
    expect(await as(null, `select * from student_term_fees`)).toEqual([])
    expect(await as(id.parent, `select * from student_term_fees`)).toEqual([])
  })

  it('a closed term cannot be changed', async () => {
    await db.exec(`update terms set status = 'closed' where id = '${id.t1}'`)
    await expect(as(id.admin, `insert into student_term_fees (student_id, term_id, amount) values ($1, $2, 50)`, [id.ama, id.t1])).rejects.toThrow(/closed/)
  })
})
