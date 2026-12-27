import { isOwing, isPaidUp } from './fee-overview'
import { checkBirthDate, checkName, checkOptionalPhone, type Checked } from './validation'

// The class-by-class student sheet: one row per pupil, every detail editable in place.

export type SheetRow = {
  id: string; admission_no: string; full_name: string; class_id: string | null
  gender: string | null; date_of_birth: string | null; locality: string | null
  guardian_name: string | null; guardian_phone: string | null; fee_status: string
  owed: number; paid: number; balance: number
  custom?: boolean // a fee typed for this student for this term, instead of the normal fee
}
export type SheetField = 'full_name' | 'gender' | 'date_of_birth' | 'locality' | 'guardian_name' | 'guardian_phone' | 'admission_no' | 'class_id' | 'fee_status'

const tidy = (raw: string) => raw.trim().replace(/\s+/g, ' ')
const optionalText = (raw: string, what: string, max = 80): Checked<string | null> => {
  const v = tidy(raw)
  if (!v) return { ok: true, value: null }
  return v.length > max ? { ok: false, error: `The ${what} is too long.` } : { ok: true, value: v }
}

/** A date typed like Excel: 25/03/2018, 25-3-2018, 25.03.2018 or 2018-03-25. Always a 4-digit year. Blank is allowed. */
export function parseDateInput(raw: string): Checked<string | null> {
  const v = raw.trim()
  if (!v) return { ok: true, value: null }
  let y: string, m: string, d: string
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v)
  const dmy = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/.exec(v)
  if (iso) [, y, m, d] = iso
  else if (dmy) [, d, m, y] = dmy
  else return { ok: false, error: 'Type the date like 25/03/2018 (day/month/year, 4-digit year).' }
  const dt = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)))
  if (dt.getUTCFullYear() !== Number(y) || dt.getUTCMonth() !== Number(m) - 1 || dt.getUTCDate() !== Number(d)) return { ok: false, error: `${v} is not a real date.` }
  return { ok: true, value: `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` }
}

/** 2018-03-25 shown the way it is written in Ghana: 25/03/2018. */
export const formatDob = (iso: string | null): string => (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '')

/** Turns what was typed into a cell into the value to save (or a plain-words error). Blank optional cells become null. */
export function parseCell(field: SheetField, raw: string, today?: string): Checked<string | null> {
  switch (field) {
    case 'full_name': return checkName(raw, 'student’s name')
    case 'date_of_birth': {
      const d = parseDateInput(raw)
      return d.ok ? checkBirthDate(d.value ?? '', today) : d
    }
    case 'guardian_phone': return checkOptionalPhone(raw, 'guardian’s phone number')
    case 'guardian_name': return optionalText(raw, 'guardian’s name')
    case 'locality': return optionalText(raw, 'locality')
    case 'admission_no': {
      const v = tidy(raw).toUpperCase()
      if (!v) return { ok: false, error: 'The admission number cannot be blank.' }
      return v.length > 30 ? { ok: false, error: 'The admission number is too long.' } : { ok: true, value: v }
    }
    case 'gender': {
      const g = raw.trim().toLowerCase()
      if (g === '') return { ok: true, value: null }
      if (g === 'male' || g === 'm' || g === 'boy') return { ok: true, value: 'male' }
      if (g === 'female' || g === 'f' || g === 'girl') return { ok: true, value: 'female' }
      return { ok: false, error: 'Gender must be Male or Female (M or F).' }
    }
    case 'fee_status': return ['full', 'half', 'scholar'].includes(raw) ? { ok: true, value: raw } : { ok: false, error: 'Choose a fee status.' }
    case 'class_id': return raw ? { ok: true, value: raw } : { ok: false, error: 'Choose a class.' }
  }
}

/** Groups pupils by class in class order, names A to Z, and numbers them. Pupils with no class go last. */
export function groupByClass<T extends { class_id: string | null; full_name: string }>(rows: T[], classes: { id: string; name: string }[], compare?: (a: T, b: T) => number): { id: string; name: string; rows: T[] }[] {
  const byName = compare ?? ((a: T, b: T) => a.full_name.localeCompare(b.full_name))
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

/** The columns that can be pasted into, left to right, exactly as they appear on the sheet. */
export const PASTE_FIELDS: SheetField[] = ['full_name', 'gender', 'date_of_birth', 'locality', 'guardian_name', 'guardian_phone']

/** Splits text copied from Excel into rows and cells. Returns null for a single plain value (let the cell paste normally). */
export function parsePasted(text: string): string[][] | null {
  const t = text.replace(/\r\n/g, '\n').replace(/\n$/, '')
  if (!t.includes('\n') && !t.includes('\t')) return null
  return t.split('\n').map((line) => line.split('\t').map((c) => c.trim()))
}

// "Show only…" filters on the sheet. The web address carries the choice (/students?show=owing) so other pages can link to it.
export type Show = 'all' | 'owing' | 'paid' | 'partial' | 'scholar' | 'nogender' | 'nodob' | 'nophone' | 'noguardian' | 'nolocality'
export const SHOW_LABELS: Record<Show, string> = {
  all: 'Everyone', owing: 'Owing', paid: 'Paid up', partial: 'Partial scholars', scholar: 'Scholars',
  nogender: 'No gender', nodob: 'No date of birth', nophone: 'No phone', noguardian: 'No guardian', nolocality: 'No locality',
}
export const SHOW_KEYS = Object.keys(SHOW_LABELS) as Show[]
export const asShow = (v: string | null): Show => (SHOW_KEYS.includes(v as Show) ? (v as Show) : 'all')

export function matchesShow(r: SheetRow, f: Show): boolean {
  switch (f) {
    case 'owing': return isOwing(r)
    case 'paid': return isPaidUp(r)
    case 'partial': return r.fee_status === 'half'
    case 'scholar': return r.fee_status === 'scholar'
    case 'nogender': return r.gender !== 'male' && r.gender !== 'female'
    case 'nodob': return !r.date_of_birth
    case 'nophone': return !r.guardian_phone
    case 'noguardian': return !r.guardian_name
    case 'nolocality': return !r.locality
    default: return true
  }
}
export const countShows = (rows: SheetRow[]): Record<Show, number> =>
  Object.fromEntries(SHOW_KEYS.map((k) => [k, rows.filter((r) => matchesShow(r, k)).length])) as Record<Show, number>
// Removing a student from the school list never deletes anything: it records a withdrawal (or transfer) with a reason,
// and the student can be restored later. These are the choices offered on the sheet.
export type RemoveKind = 'left' | 'transfer' | 'mistake'
export const REMOVE_KINDS: Record<RemoveKind, { label: string; hint: string }> = {
  left: { label: 'Left the school (withdrawn)', hint: 'For example: family moved, stopped coming, cannot pay.' },
  transfer: { label: 'Transferred to another school', hint: 'Name the new school if you know it.' },
  mistake: { label: 'Entered by mistake or duplicate', hint: 'For example: the same child entered twice, or not a pupil here.' },
}

export function buildRemoval(kind: RemoveKind, movedOn: string, text: string, today = new Date().toISOString().slice(0, 10)): Checked<{ movement: 'withdrawn' | 'transfer_out'; reason: string; moved_on: string }> {
  const why = tidy(text)
  if (why.length < 3) return { ok: false, error: 'Please give a reason (at least a few words).' }
  if (why.length > 200) return { ok: false, error: 'The reason is too long.' }
  if (!movedOn) return { ok: false, error: 'Choose the date.' }
  if (movedOn > today) return { ok: false, error: 'The date cannot be in the future.' }
  return { ok: true, value: { movement: kind === 'transfer' ? 'transfer_out' : 'withdrawn', reason: kind === 'mistake' ? `Entered in error: ${why}` : why, moved_on: movedOn } }
}

export function buildRestore(movedOn: string, text: string, today = new Date().toISOString().slice(0, 10)): Checked<{ reason: string; moved_on: string }> {
  const why = tidy(text)
  if (why.length < 3) return { ok: false, error: 'Please give a reason for restoring this student.' }
  if (why.length > 200) return { ok: false, error: 'The reason is too long.' }
  if (!movedOn) return { ok: false, error: 'Choose the date.' }
  if (movedOn > today) return { ok: false, error: 'The date cannot be in the future.' }
  return { ok: true, value: { reason: why, moved_on: movedOn } }
}

// ---- Sorting, age and the printed / Excel lists (T44) ----

export type SortKey = 'name' | 'gender' | 'dob' | 'locality' | 'guardian' | 'fee_status' | 'owed' | 'paid' | 'balance' | 'admission_no'
export type SortDir = 'asc' | 'desc'

/** Completed years on the given day (YYYY-MM-DD), or null when there is no usable date of birth. */
export function ageYears(dob: string | null, today: string = new Date().toISOString().slice(0, 10)): number | null {
  if (!dob || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null
  let a = Number(today.slice(0, 4)) - Number(dob.slice(0, 4))
  if (today.slice(5) < dob.slice(5)) a--
  return a < 0 ? null : a
}

/** Orders two rows by a column. Blanks always go last, whichever way it is sorted; ties fall back to name. */
export function rowComparator(key: SortKey, dir: SortDir): (a: SheetRow, b: SheetRow) => number {
  const value = (r: SheetRow): string | number | null => {
    switch (key) {
      case 'gender': return r.gender || null
      case 'dob': return r.date_of_birth || null
      case 'locality': return r.locality?.trim() || null
      case 'guardian': return r.guardian_name?.trim() || null
      case 'fee_status': return r.fee_status
      case 'owed': return r.owed
      case 'paid': return r.paid
      case 'balance': return r.balance
      case 'admission_no': return r.admission_no
      default: return r.full_name
    }
  }
  const sign = dir === 'asc' ? 1 : -1
  return (a, b) => {
    const x = value(a); const y = value(b)
    if (x === null && y !== null) return 1
    if (y === null && x !== null) return -1
    if (x !== null && y !== null && x !== y) {
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })
      if (c !== 0) return c * sign
    }
    return a.full_name.localeCompare(b.full_name)
  }
}

export const FEE_STATUS_NAMES: Record<string, string> = { full: 'Full', half: 'Partial scholar', scholar: 'Scholar' }

/** The Excel list: a header row, then one row per student, in the order shown on the sheet. Money is a number so Excel can add it up. */
export function exportRows(groups: { name: string; rows: SheetRow[] }[], today?: string): (string | number)[][] {
  const head = ['Class', 'No.', 'Full name', 'Gender', 'Date of birth', 'Age', 'Locality', 'Guardian', 'Phone', 'Fee status', 'Term fees (GH₵)', 'Paid (GH₵)', 'Balance (GH₵)', 'Admission no.']
  const body = groups.flatMap((g) => g.rows.map((r, i): (string | number)[] => [
    g.name, i + 1, r.full_name, r.gender === 'male' ? 'Male' : r.gender === 'female' ? 'Female' : '', formatDob(r.date_of_birth), ageYears(r.date_of_birth, today) ?? '',
    r.locality ?? '', r.guardian_name ?? '', r.guardian_phone ?? '', FEE_STATUS_NAMES[r.fee_status] ?? r.fee_status, r.owed, r.paid, r.balance, r.admission_no,
  ]))
  return [head, ...body]
}
