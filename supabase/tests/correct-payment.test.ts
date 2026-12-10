// Recording who collected the money, and correcting an amount (void + new receipt in one step).
import { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, it } from 'vitest'
import { asUser, createTestDb } from './helpers'

let db: PGlite
const id: Record<string, string> = {}
const one = async (sql: string, p: unknown[] = []) => (await db.query<{ id: string }>(sql, p)).rows[0].id
const today = new Date().toISOString().slice(0, 10)

beforeAll(async () => {
  db = await createTestDb()
  id.staff = await one(`insert into auth.users (email) values ('s@t') returning id`)
  id.admin = await one(`insert into auth.users (email) values ('a@t') returning id`)
  await db.exec(`insert into profiles (auth_user_id, full_name, role) values ('${id.staff}','Teacher','staff'), ('${id.admin}','Head','admin')`)
  const y = await one(`insert into academic_years (name,start_date,end_date,is_current) values ('2026/2027','2026-09-01','2027-07-31',true) returning id`)
  id.term = await one(`insert into terms (academic_year_id,name,start_date,end_date,is_current) values ($1,'Term 1','2026-09-07','2026-12-18',true) returning id`, [y])
  id.cls = await one(`insert into classes (name, level_order) values ('Basic 3', 8) returning id`)
  id.a = await one(`insert into students (full_name, gender, class_id) values ('Ama','female',$1) returning id`, [id.cls])
  id.t1 = await one(`insert into staff (full_name) values ('Mr Bursar') returning id`)
  id.t2 = await one(`insert into staff (full_name) values ('Madam Cash') returning id`)
})

const record = (uid: string, amount: number, by: string | null) =>
  asUser(db, uid, async () => (await db.query<{ payment_id: string; receipt_no: string }>(`select * from record_payment($1,$2,$3,$4,null,$5)`, [id.a, id.term, amount, today, by])).rows[0])

describe('collected by', () => {
  it('stores the staff member who took the money, and refuses an unknown one', async () => {
    const r = await record(id.staff, 100, id.t1)
    expect((await db.query<{ collected_by_staff: string }>(`select collected_by_staff from payments where id = $1`, [r.payment_id])).rows[0].collected_by_staff).toBe(id.t1)
    await expect(record(id.staff, 10, '00000000-0000-0000-0000-000000000000')).rejects.toThrow(/not found/)
  })
})

describe('correct_payment', () => {
  it('voids the old receipt and makes a new one with the right amount, keeping the collector unless changed', async () => {
    const old = await record(id.admin, 355, id.t1)
    const fix = await asUser(db, id.admin, async () => (await db.query<{ payment_id: string; receipt_no: string }>(`select * from correct_payment($1, 205, null, $2)`, [old.payment_id, id.t2])).rows[0])
    expect(fix.receipt_no).not.toBe(old.receipt_no)
    const o = (await db.query<{ status: string; void_reason: string }>(`select status, void_reason from payments where id = $1`, [old.payment_id])).rows[0]
    expect(o.status).toBe('void')
    expect(o.void_reason).toMatch(/Corrected: 355\.00 changed to 205\.00/)
    const n = (await db.query<{ amount: string; status: string; collected_by_staff: string; note: string }>(`select amount, status, collected_by_staff, note from payments where id = $1`, [fix.payment_id])).rows[0]
    expect([Number(n.amount), n.status, n.collected_by_staff]).toEqual([205, 'valid', id.t2])
    expect(n.note).toContain(old.receipt_no)
    // keeping the same collector when none is given
    const again = await asUser(db, id.admin, async () => (await db.query<{ payment_id: string }>(`select * from correct_payment($1, 200, null, null)`, [fix.payment_id])).rows[0])
    expect((await db.query<{ collected_by_staff: string }>(`select collected_by_staff from payments where id = $1`, [again.payment_id])).rows[0].collected_by_staff).toBe(id.t2)
  })
  it('is for the Admin only and refuses a voided payment', async () => {
    const p = await record(id.staff, 50, null)
    await expect(asUser(db, id.staff, () => db.query(`select * from correct_payment($1, 40, null, null)`, [p.payment_id]))).rejects.toThrow(/Only the Admin/)
    await asUser(db, id.admin, () => db.query(`select * from correct_payment($1, 40, null, null)`, [p.payment_id]))
    await expect(asUser(db, id.admin, () => db.query(`select * from correct_payment($1, 30, null, null)`, [p.payment_id]))).rejects.toThrow(/already voided/)
  })
})
