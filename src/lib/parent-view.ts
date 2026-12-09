// Turns what the database gives a parent (parent_report) into a report card. No database calls here.
import type { GradeRow } from './grades'
import type { Section } from './curriculum'
import { buildClassCards, type CardData } from './report-card'
import type { ScoreRow } from './results'

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))

export type ParentReport = {
  school: { name: string | null; location: string | null; district: string | null; region: string | null; circuit: string | null; logo_url: string | null; next_term_opening_date: string | null; headteacher_name?: string | null }
  student: { id: string; full_name: string; admission_no: string }
  class_name: string
  section: Section
  term_name: string
  year_name: string
  term_end_date: string | null
  next_term_start: string | null
  scale: { min_score: number | string; max_score: number | string; grade: string; remark: string | null }[]
  subjects: { id: string; name: string }[]
  scores: { student_id: string; subject_id: string; class_score: number | string | null; exam_score: number | string | null; is_absent: boolean }[]
  remark: { teacher_remark: string | null; conduct?: string | null; interest?: string | null; attitude?: string | null; areas_to_strengthen?: string | null } | null
  attendance: { school_days: number | string; days_absent: number | string } | null
  class_totals: (number | string)[]
  class_size: number
  subject_positions: Record<string, number | string>
}

// Competition ranking (ties share a place: 1, 2, 2, 4), only when every student in the class has a total (rule G4, G7).
export function positionFrom(own: number, totals: number[]): number {
  return 1 + totals.filter((t) => t > own).length
}

export function cardFromParentReport(r: ParentReport): CardData {
  const scale: GradeRow[] = r.scale.map((g) => ({ ...g, min_score: Number(g.min_score), max_score: Number(g.max_score), remark: g.remark ?? '' })) as GradeRow[]
  const scores: ScoreRow[] = r.scores.map((s) => ({ ...s, class_score: num(s.class_score), exam_score: num(s.exam_score) }))
  const built = buildClassCards({
    school: {
      name: r.school.name ?? '', location: r.school.location ?? '', district: r.school.district ?? '', region: r.school.region ?? '', circuit: r.school.circuit ?? '',
      logoUrl: r.school.logo_url, headteacherName: r.school.headteacher_name ?? '',
    },
    className: r.class_name, section: r.section, termName: r.term_name, yearName: r.year_name,
    vacationDate: r.term_end_date, reopeningDate: r.next_term_start ?? r.school.next_term_opening_date,
    scale,
    students: [{ id: r.student.id, full_name: r.student.full_name, admission_no: r.student.admission_no }],
    subjects: r.subjects, scores,
    remarks: r.remark ? [{ student_id: r.student.id, ...r.remark }] : [],
    attendance: r.attendance ? [{ student_id: r.student.id, school_days: Number(r.attendance.school_days), days_absent: Number(r.attendance.days_absent) }] : [],
  })
  const card = built.cards[0]
  const totals = r.class_totals.map(Number)
  // One student alone cannot be ranked, so the class totals and subject positions come from the database.
  return {
    ...card,
    classSize: r.class_size,
    position: card.overall !== null && totals.length === r.class_size ? positionFrom(card.overall, totals) : null,
    subjects: card.subjects.map((s) => {
      const id = r.subjects.find((x) => x.name === s.name)?.id // subject names are unique
      const p = id ? r.subject_positions?.[id] : undefined
      return { ...s, position: p === undefined ? null : Number(p) }
    }),
  }
}
