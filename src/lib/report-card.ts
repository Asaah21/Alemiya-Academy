// Builds report card data for a whole class (rules C1, G3, G4, G5, G7). No database calls here.
// The card follows the school's paper report cards: raw class and exam marks, 30% and 70% of them, total score,
// position in each subject, grade and remark, then attendance, conduct, interest, attitude and the teacher's remarks.
import type { GradeRow } from './grades'
import { sortSubjects, type Section } from './curriculum'
import { CLASS_WEIGHT, EXAM_WEIGHT, computeClassResults, gradeFor, isComplete, markOf, subjectTotal, type MissingItem, type ScoreRow } from './results'

export type SchoolInfo = {
  name: string; location: string; district: string; region: string; circuit: string
  logoUrl: string | null; headteacherName: string
}
export type CardSubject = {
  name: string
  classMark: number | null // out of 100, as the teacher marked it
  classPart: number | null // 30% of the class mark
  examMark: number | null // out of 100
  examPart: number | null // 70% of the exam mark
  absent: boolean
  total: number | null
  position: number | null
  grade: string
  remark: string
}
export type CardData = {
  school: SchoolInfo
  studentId: string
  studentName: string
  admissionNo: string
  className: string
  section: Section
  termName: string
  yearName: string
  vacationDate: string | null // when the term ends
  reopeningDate: string | null
  scale: GradeRow[] // printed at the bottom of the card; empty = no grades
  showGrades: boolean // false when no grading scale is set (rule G3)
  subjects: CardSubject[]
  overall: number | null
  average: number | null
  position: number | null
  classSize: number
  attendance: { present: number; schoolDays: number } | null
  teacherRemark: string
  conduct: string
  interest: string
  attitude: string
  areasToStrengthen: string
}

export type ClassCardsInput = {
  school: SchoolInfo
  className: string
  section: Section
  termName: string
  yearName: string
  vacationDate: string | null
  reopeningDate: string | null
  scale: GradeRow[]
  students: { id: string; full_name: string; admission_no: string }[]
  subjects: { id: string; name: string }[]
  scores: ScoreRow[]
  remarks: { student_id: string; teacher_remark: string | null; conduct?: string | null; interest?: string | null; attitude?: string | null; areas_to_strengthen?: string | null }[]
  attendance: { student_id: string; school_days: number; days_absent: number }[]
}

export type ClassCards = { cards: CardData[]; ready: boolean; missing: MissingItem[] }

// Rule G7: cards are produced only when every student has every subject.
export function buildClassCards(inp: ClassCardsInput): ClassCards {
  const subjectList = sortSubjects(inp.subjects, inp.section)
  const results = computeClassResults(inp.students, subjectList, inp.scores)
  const ready = results.complete
  const scoreBy = new Map(inp.scores.map((s) => [`${s.student_id}|${s.subject_id}`, s]))
  const remarkBy = new Map(inp.remarks.map((r) => [r.student_id, r]))
  const attBy = new Map(inp.attendance.map((a) => [a.student_id, a]))
  const resultBy = new Map(results.rows.map((r) => [r.studentId, r]))

  const cards: CardData[] = inp.students.map((st) => {
    const res = resultBy.get(st.id)!
    const subjects: CardSubject[] = subjectList.map((sub) => {
      const s = scoreBy.get(`${st.id}|${sub.id}`)
      const c = s?.class_score ?? null
      const x = s?.exam_score ?? null
      const absent = s?.is_absent ?? false
      const total = isComplete(c, x, absent) ? subjectTotal(c, x, absent) : null
      const g = inp.scale.length ? gradeFor(total, inp.scale) : null
      return {
        name: sub.name,
        classMark: c === null ? null : markOf(c, CLASS_WEIGHT), classPart: c,
        examMark: x === null ? null : markOf(x, EXAM_WEIGHT), examPart: x,
        absent, total, position: res.subjectPositions[sub.id] ?? null,
        grade: g?.grade ?? '', remark: g?.remark ?? '',
      }
    })
    const att = attBy.get(st.id)
    const r = remarkBy.get(st.id)
    return {
      school: inp.school,
      studentId: st.id,
      studentName: st.full_name,
      admissionNo: st.admission_no,
      className: inp.className,
      section: inp.section,
      termName: inp.termName,
      yearName: inp.yearName,
      vacationDate: inp.vacationDate,
      reopeningDate: inp.reopeningDate,
      scale: inp.scale,
      showGrades: inp.scale.length > 0,
      subjects,
      overall: res.overall,
      average: res.average,
      position: res.position,
      classSize: inp.students.length,
      attendance: att && att.school_days > 0 ? { present: att.school_days - att.days_absent, schoolDays: att.school_days } : null,
      teacherRemark: r?.teacher_remark ?? '',
      conduct: r?.conduct ?? '',
      interest: r?.interest ?? '',
      attitude: r?.attitude ?? '',
      areasToStrengthen: r?.areas_to_strengthen ?? '',
    }
  })
  return { cards, ready, missing: results.missing }
}

export function ordinal(n: number): string {
  const v = n % 100
  if (v >= 11 && v <= 13) return `${n}th`
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`
}
