// Score checks, subject totals and grades (rules G1 to G3, G6). Positions and overall totals come in T13.
//
// How scores work: teachers mark class work and the exam out of 100, as on the paper report card. The system keeps
// 30% of the class mark and 70% of the exam mark (class_score and exam_score in the database), and the subject total
// is the sum of the two, out of 100. Because only the weighted parts are stored, totals, positions, publishing and
// the parent view all keep working on "class_score + exam_score".
import type { GradeRow } from './grades'

export const CLASS_WEIGHT = 30
export const EXAM_WEIGHT = 70

const round1 = (n: number) => Math.round(n * 10) / 10
const round2 = (n: number) => Math.round(n * 100) / 100

// The part of a mark that counts: 30% of a class mark or 70% of an exam mark.
export const partOf = (mark: number, weight: number): number => round2((mark * weight) / 100)
// The mark a stored part came from (one decimal, which is all a mark can have).
export const markOf = (part: number, weight: number): number => round1((part * 100) / weight)

// Reads what staff typed: blank = not entered, otherwise a mark with at most 1 decimal.
export function parseScore(text: string): { value: number | null } | { error: string } {
  const t = text.trim().replace(',', '.')
  if (t === '') return { value: null }
  if (!/^\d+(\.\d)?$/.test(t)) return { error: 'Enter a mark such as 64 or 64.5.' }
  return { value: Number(t) }
}

export type ScoreEntry = { classText: string; examText: string; absent: boolean }
export type ScoreCheck = {
  classMark: number | null; examMark: number | null // as typed, out of 100
  classScore: number | null; examScore: number | null // 30% of the class mark and 70% of the exam mark: what is saved
  error: string | null
}

const none: ScoreCheck = { classMark: null, examMark: null, classScore: null, examScore: null, error: null }

// Rule G6: a mark cannot be negative or above 100. An absent student has no scores.
export function checkScore(e: ScoreEntry): ScoreCheck {
  if (e.absent) return none
  const c = parseScore(e.classText)
  const x = parseScore(e.examText)
  if ('error' in c) return { ...none, error: `Class mark: ${c.error}` }
  if ('error' in x) return { ...none, error: `Exam mark: ${x.error}` }
  const out = {
    classMark: c.value, examMark: x.value,
    classScore: c.value === null ? null : partOf(c.value, CLASS_WEIGHT),
    examScore: x.value === null ? null : partOf(x.value, EXAM_WEIGHT),
    error: null as string | null,
  }
  if (c.value !== null && c.value > 100) return { ...out, error: 'Class mark cannot be more than 100.' }
  if (x.value !== null && x.value > 100) return { ...out, error: 'Exam mark cannot be more than 100.' }
  return out
}

// Rule G2: subject total = 30% of the class mark + 70% of the exam mark (the two saved parts added). Not shown until at
// least one score is entered. An absent student counts as 0 (rule G6). A missing half counts as 0 in the running total,
// but the subject is "incomplete" until both are entered (rule G7, used in T13).
export function subjectTotal(classScore: number | null, examScore: number | null, absent: boolean): number | null {
  if (absent) return 0
  if (classScore === null && examScore === null) return null
  return Math.round(((classScore ?? 0) + (examScore ?? 0)) * 100) / 100
}

export function isComplete(classScore: number | null, examScore: number | null, absent: boolean): boolean {
  return absent || (classScore !== null && examScore !== null)
}

// Rule G3: the grade is the band with the highest lowest-score that is not above the total, so a total
// such as 79.5 falls in the 70 to 79 band instead of in a gap.
export function gradeFor(total: number | null, scale: GradeRow[]): { grade: string; remark: string } | null {
  if (total === null || total < 0 || total > 100) return null
  const band = [...scale].filter((b) => b.min_score <= total).sort((a, b) => b.min_score - a.min_score)[0]
  return band ? { grade: band.grade, remark: band.remark } : null
}

// ---------------------------------------------------------------------------
// T13: overall total, average, position (rules G4, G5, G7)
// ---------------------------------------------------------------------------
export type ScoreRow = { student_id: string; subject_id: string; class_score: number | null; exam_score: number | null; is_absent: boolean }

export type ResultRow = {
  studentId: string
  name: string
  subjectTotals: Record<string, number | null> // null = not complete yet
  overall: number // sum of the subject totals that are complete
  average: number | null // overall / number of subjects, only when every subject is complete
  position: number | null // only when the whole class is complete
  subjectPositions: Record<string, number | null> // position in each subject, only when the whole class is complete
}
export type MissingItem = { studentId: string; name: string; subject: string; what: 'class score' | 'exam score' | 'both scores' }
export type ClassResults = { rows: ResultRow[]; missing: MissingItem[]; complete: boolean }

// Rule G5: students with the same overall total share a position, and the next position skips (1, 2, 2, 4).
export function rankWithTies(totals: number[]): number[] {
  const keys = totals.map(round2)
  return keys.map((t) => 1 + keys.filter((o) => o > t).length)
}

export function computeClassResults(
  students: { id: string; full_name: string }[],
  subjects: { id: string; name: string }[],
  scores: ScoreRow[],
): ClassResults {
  const by = new Map(scores.map((s) => [`${s.student_id}|${s.subject_id}`, s]))
  const missing: MissingItem[] = []
  const rows: ResultRow[] = students.map((st) => {
    const subjectTotals: Record<string, number | null> = {}
    let overall = 0
    let allDone = true
    for (const sub of subjects) {
      const s = by.get(`${st.id}|${sub.id}`)
      const c = s?.class_score ?? null
      const x = s?.exam_score ?? null
      const absent = s?.is_absent ?? false
      if (isComplete(c, x, absent)) {
        const t = subjectTotal(c, x, absent) ?? 0
        subjectTotals[sub.id] = t
        overall += t
      } else {
        subjectTotals[sub.id] = null
        allDone = false
        missing.push({ studentId: st.id, name: st.full_name, subject: sub.name, what: c === null && x === null ? 'both scores' : c === null ? 'class score' : 'exam score' })
      }
    }
    overall = round2(overall)
    return {
      studentId: st.id,
      name: st.full_name,
      subjectTotals,
      overall,
      average: allDone && subjects.length > 0 ? round2(overall / subjects.length) : null,
      position: null,
      subjectPositions: {},
    }
  })
  // Rule G7: positions only when every student has every subject.
  const complete = missing.length === 0 && students.length > 0 && subjects.length > 0
  if (complete) {
    const ranks = rankWithTies(rows.map((r) => r.overall))
    rows.forEach((r, i) => { r.position = ranks[i] })
    // The paper card also shows the position in each subject (same rule: ties share a place).
    for (const sub of subjects) {
      const subRanks = rankWithTies(rows.map((r) => r.subjectTotals[sub.id] ?? 0))
      rows.forEach((r, i) => { r.subjectPositions[sub.id] = subRanks[i] })
    }
  }
  return { rows, missing, complete }
}
