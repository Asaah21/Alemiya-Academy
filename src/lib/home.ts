// Home screen helpers (T28): small to-do and number summaries.
export type HomeClass = { id: string; name: string }

/** Classes that have no attendance recorded yet for the week. */
export function classesMissingAttendance(classes: HomeClass[], recordedClassIds: string[]): HomeClass[] {
  const done = new Set(recordedClassIds)
  return classes.filter((c) => !done.has(c.id))
}

/** Total of valid payments, rounded to pesewas. */
export function cashTotal(payments: { amount: number | string; status: string }[]): number {
  const t = payments.filter((p) => p.status === 'valid').reduce((s, p) => s + Number(p.amount), 0)
  return Math.round(t * 100) / 100
}

/** Boys and girls among the students (blank genders are left out of both). */
export function genderSplit(rows: { gender: string | null }[]): { boys: number; girls: number } {
  return { boys: rows.filter((r) => r.gender === 'male').length, girls: rows.filter((r) => r.gender === 'female').length }
}

/** Staff present today (present or late), or null while today's attendance has not been marked. */
export function staffPresent(marks: { status: string }[]): number | null {
  if (marks.length === 0) return null
  return marks.filter((m) => m.status === 'present' || m.status === 'late').length
}

/** Fees expected and collected per class this term, with the percentage collected (null when nothing is expected). */
export function classFees(rows: { class_id: string | null; owed: number; paid: number }[]): Map<string, { owed: number; paid: number; pct: number | null }> {
  const m = new Map<string, { owed: number; paid: number; pct: number | null }>()
  for (const r of rows) {
    if (!r.class_id) continue
    const c = m.get(r.class_id) ?? { owed: 0, paid: 0, pct: null }
    c.owed += Number(r.owed); c.paid += Number(r.paid)
    m.set(r.class_id, c)
  }
  for (const c of m.values()) c.pct = c.owed > 0 ? Math.round((Math.min(c.paid, c.owed) / c.owed) * 100) : null
  return m
}
