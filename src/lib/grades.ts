// Grading scale checks (used by the Setup screens).
import { WASSCE_SCALE } from './curriculum'
export type GradeRow = { id?: string; min_score: number; max_score: number; grade: string; remark: string }
export type Check = { ok: true } | { ok: false; error: string }
const fail = (error: string): Check => ({ ok: false, error })

// Score ranges include both ends (70 to 79 covers 70 and 79), so 70-79 and 79-85 overlap.
export function validateGrade(g: GradeRow, others: GradeRow[]): Check {
  if (!g.grade.trim()) return fail('Enter the grade, for example A.')
  if (!Number.isFinite(g.min_score) || !Number.isFinite(g.max_score)) return fail('Enter the lowest and highest score.')
  if (g.min_score < 0 || g.max_score > 100) return fail('Scores must be between 0 and 100.')
  if (g.max_score < g.min_score) return fail('The highest score cannot be lower than the lowest score.')
  for (const o of others) {
    if (o.id && o.id === g.id) continue
    if (g.min_score <= o.max_score && o.min_score <= g.max_score) {
      return fail(`This range overlaps grade ${o.grade} (${o.min_score} to ${o.max_score}).`)
    }
  }
  return { ok: true }
}

// Scores not covered by any range (so a student could get no grade). Whole-number scores only.
export function gaps(rows: GradeRow[]): string[] {
  const sorted = [...rows].sort((a, b) => a.min_score - b.min_score)
  const out: string[] = []
  let next = 0
  for (const r of sorted) {
    if (r.min_score > next) out.push(r.min_score - 1 > next ? `${next} to ${r.min_score - 1}` : `${next}`)
    next = Math.max(next, Math.floor(r.max_score) + 1)
  }
  if (next <= 100) out.push(next < 100 ? `${next} to 100` : '100')
  return out
}

// The school's grading scale (1 to 9, as printed on its report cards). The Admin can edit it in Set up, Grades.
export const STARTER_SCALE: GradeRow[] = WASSCE_SCALE.map((r) => ({ ...r }))
