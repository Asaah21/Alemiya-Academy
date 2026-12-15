import { checkBirthDate, checkName, checkOptionalPhone, type Checked } from './validation'

// The class-by-class student sheet: one row per pupil, every detail editable in place.

export type SheetRow = {
  id: string; admission_no: string; full_name: string; class_id: string | null
  gender: string | null; date_of_birth: string | null; locality: string | null
  guardian_name: string | null; guardian_phone: string | null; fee_status: string
  owed: number; paid: number; balance: number
}
export type SheetField = 'full_name' | 'gender' | 'date_of_birth' | 'locality' | 'guardian_name' | 'guardian_phone' | 'admission_no' | 'class_id' | 'fee_status'

const tidy = (raw: string) => raw.trim().replace(/\s+/g, ' ')
const optionalText = (raw: string, what: string, max = 80): Checked<string | null> => {
  const v = tidy(raw)
  if (!v) return { ok: true, value: null }
  return v.length > max ? { ok: false, error: `The ${what} is too long.` } : { ok: true, value: v }
}

/** Turns what was typed into a cell into the value to save (or a plain-words error). Blank optional cells become null. */
export function parseCell(field: SheetField, raw: string, today?: string): Checked<string | null> {
  switch (field) {
    case 'full_name': return checkName(raw, 'student’s name')
    case 'date_of_birth': return checkBirthDate(raw, today)
    case 'guardian_phone': return checkOptionalPhone(raw, 'guardian’s phone number')
    case 'guardian_name': return optionalText(raw, 'guardian’s name')
    case 'locality': return optionalText(raw, 'locality')
    case 'admission_no': {
      const v = tidy(raw).toUpperCase()
      if (!v) return { ok: false, error: 'The admission number cannot be blank.' }
      return v.length > 30 ? { ok: false, error: 'The admission number is too long.' } : { ok: true, value: v }
    }
    case 'gender': return raw === 'male' || raw === 'female' ? { ok: true, value: raw } : raw === '' ? { ok: true, value: null } : { ok: false, error: 'Choose Male or Female.' }
    case 'fee_status': return ['full', 'half', 'scholar'].includes(raw) ? { ok: true, value: raw } : { ok: false, error: 'Choose a fee status.' }
    case 'class_id': return raw ? { ok: true, value: raw } : { ok: false, error: 'Choose a class.' }
  }
}

/** Groups pupils by class in class order, names A to Z, and numbers them. Pupils with no class go last. */
export function groupByClass<T extends { class_id: string | null; full_name: string }>(rows: T[], classes: { id: string; name: string }[]): { id: string; name: string; rows: T[] }[] {
  const byName = (a: T, b: T) => a.full_name.localeCompare(b.full_name)
  const groups = classes.map((c) => ({ id: c.id, name: c.name, rows: rows.filter((r) => r.class_id === c.id).sort(byName) }))
  const known = new Set(classes.map((c) => c.id))
  const loose = rows.filter((r) => !r.class_id || !known.has(r.class_id)).sort(byName)
  return loose.length ? [...groups, { id: '', name: 'No class', rows: loose }] : groups
}

export function sheetTotals(rows: SheetRow[]) {
  return rows.reduce(
    (t, r) => ({
      students: t.students + 1,
      boys: t.boys + (r.gender === 'male' ? 1 : 0),
      girls: t.girls + (r.gender === 'female' ? 1 : 0),
      noGender: t.noGender + (r.gender === 'male' || r.gender === 'female' ? 0 : 1),
      noDob: t.noDob + (r.date_of_birth ? 0 : 1),
      owed: t.owed + r.owed, paid: t.paid + r.paid, balance: t.balance + r.balance,
    }),
    { students: 0, boys: 0, girls: 0, noGender: 0, noDob: 0, owed: 0, paid: 0, balance: 0 },
  )
}

/** Search across the whole sheet: name, admission number, locality, guardian, phone. */
export function matchesSheetSearch(r: SheetRow, q: string): boolean {
  const s = q.trim().toLowerCase()
  if (!s) return true
  return [r.full_name, r.admission_no, r.locality, r.guardian_name, r.guardian_phone].some((v) => (v ?? '').toLowerCase().includes(s))
}
