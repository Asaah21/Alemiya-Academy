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
    expect(await count(db, "select count(*) n from fee_items f join classes c on c.id = f.class_id where c.section='preschool' and f.amount = 345")).toBe(12)
    expect(await count(db, "select count(*) n from fee_items f join classes c on c.id = f.class_id where c.section='primary' and f.amount = 355")).toBe(27)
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
    expect(by.Half).toEqual([177.5, 77.5])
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
