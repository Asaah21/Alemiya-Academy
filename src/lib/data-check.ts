import { feeStatusWords } from './students'

// The "Data check": everything about the students that deserves a second look, compiled in one place.

export type CheckRow = {
  id: string; full_name: string; admission_no: string; class_id: string | null
  gender: string | null; date_of_birth: string | null; locality: string | null
  guardian_name: string | null; guardian_phone: string | null; fee_status: string
  owed: number; paid: number; balance: number
}
export type Finding = { key: string; ids: string[]; text: string }
export type Section = {
  key: string; title: string; hint: string
  kind: 'fix' | 'review'        // fix = information missing; review = might be right, might be a mistake (can be marked as checked)
  sheetLink?: string            // where to go to fix every item at once
  items: Finding[]
}

const nameKey = (s: string) => s.toLowerCase().replace(/[^\p{L}\s]/gu, ' ').split(/\s+/).filter(Boolean).sort().join(' ')

/** 0 to 1: how alike two strings are (1 = identical), by edit distance. */
export function similarity(a: string, b: string): number {
  if (a === b) return 1
  const m = a.length, n = b.length
  if (!m || !n || Math.abs(m - n) > Math.max(m, n) * 0.2) return 0
  let prev = Array.from({ length: n + 1 }, (_, j) => j)
  for (let i = 1; i <= m; i++) {
    const cur = [i]
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = cur
  }
  return 1 - prev[n] / Math.max(m, n)
}

export function ageOn(dob: string, today: string): number {
  let a = Number(today.slice(0, 4)) - Number(dob.slice(0, 4))
  if (today.slice(5) < dob.slice(5)) a--
  return a
}
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2 }

export function runChecks(rows: CheckRow[], className: (id: string | null) => string, today = new Date().toISOString().slice(0, 10)): Section[] {
  const cls = (r: CheckRow) => className(r.class_id) || 'no class'
  const label = (r: CheckRow) => `${r.full_name} (${cls(r)})`
  const sections: Section[] = []
  const add = (s: Section) => { if (s.items.length) sections.push(s) }

  // 1. Same name (exact, any order of the words) or nearly the same name
  const groups = new Map<string, CheckRow[]>()
  for (const r of rows) { const k = nameKey(r.full_name); groups.set(k, [...(groups.get(k) ?? []), r]) }
  const same: Finding[] = []
  const inSame = new Set<string>()
  for (const g of groups.values()) {
    if (g.length < 2) continue
    g.forEach((r) => inSame.add(r.id))
    const sameClass = new Set(g.map((r) => r.class_id)).size < g.length
    same.push({ key: `same:${g.map((r) => r.id).sort().join('+')}`, ids: g.map((r) => r.id), text: `${g.map(label).join(' and ')}${sameClass ? ': two in the same class, probably entered twice' : ': the same name in different classes, check they are different children'}` })
  }
  add({ key: 'same', title: 'Same name more than once', hint: 'Twins and children with common names are fine. A child entered twice must be removed (withdraw one) so fees and results are not split.', kind: 'review', items: same })
  const near: Finding[] = []
  const keys = [...groups.keys()]
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
    if (similarity(keys[i], keys[j]) < 0.88) continue
    const a = groups.get(keys[i])![0], b = groups.get(keys[j])![0]
    near.push({ key: `near:${[a.id, b.id].sort().join('+')}`, ids: [a.id, b.id], text: `${label(a)} and ${label(b)}: spelled almost the same` })
  }
  add({ key: 'near', title: 'Names spelled almost the same', hint: 'Could be one child spelled two ways, or two different children (for example brothers and sisters).', kind: 'review', items: near })

  // 2. Missing information
  const missing = (key: string, title: string, test: (r: CheckRow) => boolean, show: string, hint: string) =>
    add({ key, title, hint, kind: 'fix', sheetLink: `/students?show=${show}`, items: rows.filter(test).map((r) => ({ key: `${key}:${r.id}`, ids: [r.id], text: label(r) })) })
  missing('nogender', 'Gender not entered', (r) => r.gender !== 'male' && r.gender !== 'female', 'nogender', 'Needed for the boys and girls counts and the report card.')
  missing('nodob', 'Date of birth not entered', (r) => !r.date_of_birth, 'nodob', 'Needed for ages and the report card. It can be added later.')
  missing('noclass', 'Not in a class', (r) => !r.class_id, 'all', 'A student without a class has no fees, scores or attendance.')
  missing('nophone', 'No guardian phone number', (r) => !r.guardian_phone, 'nophone', 'Needed to reach the family about fees and results.')
  missing('noguardian', 'No guardian name', (r) => !r.guardian_name, 'noguardian', 'Shown on the student record and the parent slip.')
  missing('nolocality', 'No locality', (r) => !r.locality, 'nolocality', 'The village or area the family lives in.')

  // 3. Ages that do not fit
  const byClass = new Map<string, number[]>()
  for (const r of rows) if (r.class_id && r.date_of_birth) byClass.set(r.class_id, [...(byClass.get(r.class_id) ?? []), ageOn(r.date_of_birth, today)])
  const ages: Finding[] = []
  for (const r of rows) {
    if (!r.date_of_birth) continue
    const a = ageOn(r.date_of_birth, today)
    const peers = r.class_id ? byClass.get(r.class_id) ?? [] : []
    const med = peers.length >= 5 ? median(peers) : null
    if (a < 2 || a > 18) ages.push({ key: `age:${r.id}`, ids: [r.id], text: `${label(r)} is ${a} years old: check the date of birth` })
    else if (med !== null && Math.abs(a - med) >= 4) ages.push({ key: `age:${r.id}`, ids: [r.id], text: `${label(r)} is ${a}, but the class is mostly around ${Math.round(med)}: wrong date of birth or wrong class?` })
  }
  add({ key: 'age', title: 'Ages that do not fit the class', hint: 'Usually a typing mistake in the year of birth, or a child in the wrong class.', kind: 'review', items: ages })

  // 4. Fees
  add({ key: 'concession', title: 'Scholars and partial scholars', hint: 'These pay nothing or a reduced fee. Confirm each one is right.', kind: 'review', items: rows.filter((r) => r.fee_status !== 'full').map((r) => ({ key: `concession:${r.id}:${r.fee_status}`, ids: [r.id], text: `${label(r)} is a ${feeStatusWords(r.fee_status)}` })) })
  add({ key: 'nofee', title: 'No school fees set for the class', hint: 'These students owe nothing because their class has no fee amount. Set it under Set up > Fees.', kind: 'fix', items: rows.filter((r) => r.fee_status === 'full' && r.owed === 0).map((r) => ({ key: `nofee:${r.id}`, ids: [r.id], text: label(r) })) })
  add({ key: 'ahead', title: 'Paid more than they owe', hint: 'A payment may have been typed wrongly, or the fee status changed after paying.', kind: 'review', items: rows.filter((r) => r.balance < -0.004).map((r) => ({ key: `ahead:${r.id}`, ids: [r.id], text: `${label(r)} is ahead by GH₵ ${(-r.balance).toFixed(2)}` })) })
  return sections
}

export const totalFindings = (sections: Section[]) => sections.reduce((n, s) => n + s.items.length, 0)
