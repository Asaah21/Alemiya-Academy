// Bulk entry of marks from a spreadsheet saved as CSV (or pasted from Excel, which is tab-separated).
// The file only fills the boxes on the Enter Scores screen; nothing is saved until the teacher presses Save.
export type ImportStudent = { id: string; full_name: string; admission_no: string }
export type ImportEntry = { c: string; x: string; absent: boolean }

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')
const csvCell = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)

/** A CSV the teacher can fill in: one line per student, with the two mark columns left empty. */
export function scoreTemplate(students: ImportStudent[], entries: Record<string, ImportEntry>): string {
  const lines = [['Admission no', 'Student name', 'Class mark (out of 100)', 'Exam mark (out of 100)', 'Absent (yes or blank)']]
  for (const s of students) {
    const e = entries[s.id]
    lines.push([s.admission_no, s.full_name, e?.c ?? '', e?.x ?? '', e?.absent ? 'yes' : ''])
  }
  return '﻿' + lines.map((l) => l.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

/** Splits CSV or tab/semicolon-separated text into rows, honouring "quoted, cells". */
export function parseTable(text: string): string[][] {
  const t = text.replace(/^﻿/, '')
  const first = t.split(/\r?\n/, 1)[0] ?? ''
  const delim = first.includes('\t') ? '\t' : (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ','
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]
    if (quoted) {
      if (ch === '"' && t[i + 1] === '"') { cell += '"'; i++ }
      else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === delim) { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++
      row.push(cell); cell = ''
      if (row.some((c) => c.trim() !== '')) rows.push(row)
      row = []
    } else cell += ch
  }
  row.push(cell)
  if (row.some((c) => c.trim() !== '')) rows.push(row)
  return rows
}

export type ImportResult = {
  entries: Record<string, ImportEntry>
  filled: number
  unmatched: string[]
  problems: string[]
}

const isYes = (s: string) => ['yes', 'y', 'true', '1', 'absent', 'x'].includes(norm(s))

/**
 * Matches each line to a student by admission number (first choice) or by full name, and returns the boxes to fill.
 * Students not in the file keep what they already have.
 */
export function importScores(text: string, students: ImportStudent[], current: Record<string, ImportEntry>): ImportResult {
  const rows = parseTable(text)
  const out: ImportResult = { entries: { ...current }, filled: 0, unmatched: [], problems: [] }
  if (rows.length === 0) { out.problems.push('The file is empty.'); return out }
  const head = rows[0].map(norm)
  const find = (...keys: string[]) => head.findIndex((h) => keys.some((k) => h.includes(k)))
  const iAdm = find('admission')
  const iName = find('name')
  const iC = find('class')
  const iX = find('exam')
  const iAbs = find('absent')
  if (iC < 0 || iX < 0 || (iAdm < 0 && iName < 0)) {
    out.problems.push('The first line must name the columns: Admission no (or Student name), Class mark and Exam mark. Use "Download sheet" to get one.')
    return out
  }
  const byAdm = new Map(students.filter((s) => s.admission_no).map((s) => [norm(s.admission_no), s]))
  const byName = new Map<string, ImportStudent[]>()
  for (const s of students) byName.set(norm(s.full_name), [...(byName.get(norm(s.full_name)) ?? []), s])
  const seen = new Set<string>()
  for (const r of rows.slice(1)) {
    const adm = iAdm >= 0 ? norm(r[iAdm] ?? '') : ''
    const nm = iName >= 0 ? norm(r[iName] ?? '') : ''
    let s = adm ? byAdm.get(adm) : undefined
    if (!s && nm) {
      const hits = byName.get(nm) ?? []
      if (hits.length === 1) s = hits[0]
      else if (hits.length > 1) { out.problems.push(`${r[iName].trim()}: two students share this name, so use the admission number.`); continue }
    }
    if (!s) { out.unmatched.push((r[iAdm] ?? r[iName] ?? '').trim() || '(blank line)'); continue }
    if (seen.has(s.id)) { out.problems.push(`${s.full_name} appears twice in the file. The first line was used.`); continue }
    seen.add(s.id)
    const absent = iAbs >= 0 && isYes(r[iAbs] ?? '')
    out.entries[s.id] = { c: absent ? '' : (r[iC] ?? '').trim(), x: absent ? '' : (r[iX] ?? '').trim(), absent }
    out.filled++
  }
  return out
}
