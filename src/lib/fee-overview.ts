import { feeStatusWords } from './students'

// The "all students and their fees" list: who is a scholar or partial scholar, and who still owes this term.

export type OverviewRow = {
  id: string; admission_no: string; full_name: string; class_id: string | null
  guardian_name: string | null; guardian_phone: string | null; fee_status: string
  owed: number; paid: number; balance: number
}
export type FeeFilter = 'all' | 'owing' | 'paid' | 'partial' | 'scholar'

export const FEE_FILTER_LABELS: Record<FeeFilter, string> = {
  all: 'All', owing: 'Owing', paid: 'Paid up', partial: 'Partial scholars', scholar: 'Scholars',
}

// Owing is about the money; scholar and partial scholar are about the concession. A partial scholar can also be owing.
export const isOwing = (r: OverviewRow) => r.balance > 0.004
export const isPaidUp = (r: OverviewRow) => r.owed > 0 && r.balance <= 0.004

export function matchesFilter(r: OverviewRow, f: FeeFilter): boolean {
  switch (f) {
    case 'owing': return isOwing(r)
    case 'paid': return isPaidUp(r)
    case 'partial': return r.fee_status === 'half'
    case 'scholar': return r.fee_status === 'scholar'
    default: return true
  }
}

export function filterOverview(rows: OverviewRow[], o: { search: string; classId: string; filter: FeeFilter }, className: (id: string | null) => string): OverviewRow[] {
  const q = o.search.trim().toLowerCase().replace(/\s+/g, ' ')
  return rows.filter((r) =>
    (!o.classId || r.class_id === o.classId) &&
    matchesFilter(r, o.filter) &&
    (!q || [r.full_name, r.admission_no, r.guardian_name ?? '', r.guardian_phone ?? '', className(r.class_id), feeStatusWords(r.fee_status), isOwing(r) ? 'owing' : isPaidUp(r) ? 'paid up' : ''].some((v) => v.toLowerCase().includes(q))),
  )
}

export function countByFilter(rows: OverviewRow[]): Record<FeeFilter, number> {
  const c: Record<FeeFilter, number> = { all: rows.length, owing: 0, paid: 0, partial: 0, scholar: 0 }
  for (const r of rows) for (const f of ['owing', 'paid', 'partial', 'scholar'] as const) if (matchesFilter(r, f)) c[f]++
  return c
}

/** Expected, collected and still-owed for the students on screen. Expected already reflects scholars and partial scholars. */
export function overviewTotals(rows: OverviewRow[]) {
  const r2 = (n: number) => Math.round(n * 100) / 100
  return {
    students: rows.length,
    expected: r2(rows.reduce((a, r) => a + r.owed, 0)),
    collected: r2(rows.reduce((a, r) => a + r.paid, 0)),
    outstanding: r2(rows.reduce((a, r) => a + Math.max(r.balance, 0), 0)),
  }
}
