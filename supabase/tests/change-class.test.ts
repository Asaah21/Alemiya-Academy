// T41: moving a student to another class is recorded, fees follow it, and only the Admin can do it.
import { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, it } from 'vitest'
import { asUser, createTestDb } from './helpers'

let db: PGlite
const id: Record<string, string> = {}
const one = async (sql: string, p: unknown[] = []) => (await db.query<{ id: string }>(sql, p)).rows[0].id
const change = (uid: string, student: string, cls: string, reason: string | null = null) =>
  asUser(db, uid, () => db.query(`select change_class($1, $2, $3)`, [student, cls, reason]))
const classOf = async (s: string) => (await db.query<{ class_id: string }>(`select class_id from students where id = $1`, [s])).rows[0].class_id

beforeAll(async () => {
  db = await createTestDb()
  id.admin = await one(`insert into auth.users (email) values ('a@t') returning id`)
  id.staff = await one(`insert into auth.users (email) values ('s@t') returning id`)
  await db.exec(`insert into profiles (auth_user_id, full_name, role) values ('${id.admin}','Head','admin'), ('${id.staff}','Teacher','staff')`)
  const y = await one(`insert into academic_years (name,start_date,end_date,is_current) values ('2026/2027','2026-09-01','2027-07-31',true) returning id`)
  id.term = await one(`insert into terms (academic_year_id,name,start_date,end_date,is_current) values ($1,'Term 1','2026-09-01','2026-12-15',true) returning id`, [y])
  id.nur = await one(`insert into classes (name, level_order, section) values ('Nursery 1', 1, 'preschool') returning id`)
  id.b1 = await one(`insert into classes (name, level_order, section) values ('Basic 1', 5, 'primary') returning id`)
  id.a = await one(`insert into students (full_name, gender, class_id, admitted_on) values ('Ama', 'female', $1, '2026-09-10') returning id`, [id.nur])
  id.w = await one(`insert into students (full_name, gender, class_id, status) values ('Kofi', 'male', $1, 'withdrawn') returning id`, [id.nur])
})

describe('change_class', () => {
  it('Staff cannot move a student', async () => {
    await expect(change(id.staff, id.a, id.b1)).rejects.toThrow()
    expect(await classOf(id.a)).toBe(id.nur)
  })

  it('Admin moves the student; the history records it and later than the admission', async () => {
    await change(id.admin, id.a, id.b1, 'Entered in the wrong class')
    expect(await classOf(id.a)).toBe(id.b1)
    const m = (await db.query<{ movement: string; reason: string; from_class_id: string; to_class_id: string }>(
      `select movement, reason, from_class_id, to_class_id from student_movements where student_id = $1 and movement = 'class_changed'`, [id.a])).rows[0]
    expect(m).toEqual({ movement: 'class_changed', reason: 'Entered in the wrong class', from_class_id: id.nur, to_class_id: id.b1 })
  })

  it('the school records and this term\'s fees follow the new class, even after the term end date', async () => {
    const c = await db.query<{ c: string }>(`select student_class_on($1, '2026-12-15') as c`, [id.a])
    expect(c.rows[0].c).toBe(id.b1)
    const owed = await db.query<{ owed: string }>(`select owed from fee_balances($1) where student_id = $2`, [id.term, id.a])
    expect(Number(owed.rows[0].owed)).toBe(345) // the primary standard fee
  })

  it('does not change the enrolment turnover figures for new admissions', async () => {
    const t = await db.query<{ new_admissions: string }>(`select sum(new_admissions) as new_admissions from enrolment_turnover($1)`, [id.term])
    expect(Number(t.rows[0].new_admissions)).toBe(2) // Ama and Kofi were admitted; the class move adds none
  })

  it('refuses the same class, a missing class, and a student who has left', async () => {
    await expect(change(id.admin, id.a, id.b1)).rejects.toThrow(/already in that class/i)
    await expect(asUser(db, id.admin, () => db.query(`select change_class($1, null)`, [id.a]))).rejects.toThrow(/Choose the class/i)
    await expect(change(id.admin, id.w, id.b1)).rejects.toThrow(/in the school/i)
  })

  it('can be undone by moving back', async () => {
    await change(id.admin, id.a, id.nur)
    expect(await classOf(id.a)).toBe(id.nur)
    const c = await db.query<{ c: string }>(`select student_class_on($1, '2026-12-15') as c`, [id.a])
    expect(c.rows[0].c).toBe(id.nur)
  })
})
