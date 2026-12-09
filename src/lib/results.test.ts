import { describe, expect, it } from 'vitest'
import { STARTER_SCALE } from './grades'
import { checkScore, gradeFor, isComplete, markOf, parseScore, partOf, subjectTotal } from './results'

describe('parseScore', () => {
  it('reads marks, blanks and commas', () => {
    expect(parseScore('64')).toEqual({ value: 64 })
    expect(parseScore(' 64,5 ')).toEqual({ value: 64.5 })
    expect(parseScore('')).toEqual({ value: null })
  })
  it('rejects letters, negatives and more than 1 decimal', () => {
    expect('error' in parseScore('abc')).toBe(true)
    expect('error' in parseScore('-3')).toBe(true)
    expect('error' in parseScore('1.25')).toBe(true)
  })
})

describe('70/30: marks out of 100, 30% class and 70% exam (rules G2, G6)', () => {
  const e = (classText: string, examText: string, absent = false) => ({ classText, examText, absent })
  it('takes 30% of the class mark and 70% of the exam mark', () => {
    expect(checkScore(e('80', '90'))).toEqual({ classMark: 80, examMark: 90, classScore: 24, examScore: 63, error: null })
    expect(checkScore(e('64.5', '71.5'))).toMatchObject({ classScore: 19.35, examScore: 50.05, error: null })
  })
  it('gives a full mark of 100 and 100 a total of 100', () => {
    const c = checkScore(e('100', '100'))
    expect(subjectTotal(c.classScore, c.examScore, false)).toBe(100)
  })
  it('blocks marks above 100', () => {
    expect(checkScore(e('101', '10')).error).toMatch(/Class mark cannot be more than 100/)
    expect(checkScore(e('10', '100.5')).error).toMatch(/Exam mark cannot be more than 100/)
  })
  it('keeps a half-entered row (the other mark stays blank)', () => {
    expect(checkScore(e('50', ''))).toMatchObject({ classScore: 15, examScore: null, error: null })
  })
  it('ignores whatever was typed for an absent student', () => {
    expect(checkScore(e('99', 'xx', true))).toEqual({ classMark: null, examMark: null, classScore: null, examScore: null, error: null })
  })
  it('turns saved parts back into the marks that were typed', () => {
    expect(markOf(partOf(64.5, 30), 30)).toBe(64.5)
    expect(markOf(partOf(71.5, 70), 70)).toBe(71.5)
    expect(markOf(partOf(77, 30), 30)).toBe(77)
  })
})

describe('subjectTotal (rule G2)', () => {
  it('adds the two scores', () => expect(subjectTotal(24, 51.5, false)).toBe(75.5))
  it('is blank until something is entered', () => expect(subjectTotal(null, null, false)).toBeNull())
  it('counts absent as 0', () => expect(subjectTotal(null, null, true)).toBe(0))
  it('does not drift on decimals', () => expect(subjectTotal(0.1, 0.2, false)).toBe(0.3))
})

describe('isComplete', () => {
  it('needs both scores, or an Absent mark', () => {
    expect(isComplete(10, 20, false)).toBe(true)
    expect(isComplete(10, null, false)).toBe(false)
    expect(isComplete(null, null, true)).toBe(true)
  })
})

describe('gradeFor (rule G3)', () => {
  it('finds the band', () => {
    expect(gradeFor(80, STARTER_SCALE)?.grade).toBe('2')
    expect(gradeFor(79, STARTER_SCALE)?.grade).toBe('3')
    expect(gradeFor(0, STARTER_SCALE)?.grade).toBe('9')
    expect(gradeFor(100, STARTER_SCALE)?.grade).toBe('1')
  })
  it('puts a decimal total such as 79.5 in the band below, not in a gap', () => {
    expect(gradeFor(79.5, STARTER_SCALE)?.grade).toBe('3')
  })
  it('gives nothing when there is no total or no scale', () => {
    expect(gradeFor(null, STARTER_SCALE)).toBeNull()
    expect(gradeFor(50, [])).toBeNull()
  })
})

import { computeClassResults, rankWithTies, type ScoreRow } from './results'

describe('rankWithTies (rule G5)', () => {
  it('shares positions and skips the next: 1, 2, 2, 4', () => {
    expect(rankWithTies([90, 80, 80, 70])).toEqual([1, 2, 2, 4])
  })
  it('works whatever the order of the input', () => {
    expect(rankWithTies([70, 80, 90, 80])).toEqual([4, 2, 1, 2])
  })
  it('puts everyone first when all are equal', () => {
    expect(rankWithTies([50, 50, 50])).toEqual([1, 1, 1])
  })
  it('treats totals that differ only by rounding noise as equal', () => {
    expect(rankWithTies([0.1 + 0.2, 0.3])).toEqual([1, 1])
  })
})

describe('computeClassResults (rules G4, G5, G7)', () => {
  const students = [{ id: 's1', full_name: 'Ama' }, { id: 's2', full_name: 'Kofi' }, { id: 's3', full_name: 'Esi' }, { id: 's4', full_name: 'Yaw' }]
  const subjects = [{ id: 'm', name: 'Maths' }, { id: 'e', name: 'English' }]
  const sc = (student_id: string, subject_id: string, class_score: number | null, exam_score: number | null, is_absent = false): ScoreRow =>
    ({ student_id, subject_id, class_score, exam_score, is_absent })

  // totals: Ama 90+90=180 (1st), Kofi 80+70=150, Esi 75+75=150, Yaw 60+50=110
  const full: ScoreRow[] = [
    sc('s1', 'm', 30, 60), sc('s1', 'e', 30, 60),
    sc('s2', 'm', 25, 55), sc('s2', 'e', 20, 50),
    sc('s3', 'm', 25, 50), sc('s3', 'e', 25, 50),
    sc('s4', 'm', 20, 40), sc('s4', 'e', 10, 40),
  ]

  it('gives overall total, average and tied positions 1, 2, 2, 4', () => {
    const r = computeClassResults(students, subjects, full)
    expect(r.complete).toBe(true)
    expect(r.rows.map((x) => x.overall)).toEqual([180, 150, 150, 110])
    expect(r.rows.map((x) => x.average)).toEqual([90, 75, 75, 55])
    expect(r.rows.map((x) => x.position)).toEqual([1, 2, 2, 4])
  })

  it('counts an Absent subject as 0 and still completes the class', () => {
    const rows = full.map((s) => (s.student_id === 's4' && s.subject_id === 'e' ? sc('s4', 'e', null, null, true) : s))
    const r = computeClassResults(students, subjects, rows)
    expect(r.complete).toBe(true)
    expect(r.rows[3].overall).toBe(60)
    expect(r.rows[3].subjectTotals.e).toBe(0)
  })

  it('gives no positions while a score is missing, and lists exactly what is missing', () => {
    const rows = full.filter((s) => !(s.student_id === 's2' && s.subject_id === 'm')).map((s) => (s.student_id === 's3' && s.subject_id === 'e' ? sc('s3', 'e', 25, null) : s))
    const r = computeClassResults(students, subjects, rows)
    expect(r.complete).toBe(false)
    expect(r.rows.every((x) => x.position === null)).toBe(true)
    expect(r.missing).toEqual([
      { studentId: 's2', name: 'Kofi', subject: 'Maths', what: 'both scores' },
      { studentId: 's3', name: 'Esi', subject: 'English', what: 'exam score' },
    ])
    expect(r.rows[1].average).toBeNull() // Kofi has an incomplete subject
    expect(r.rows[0].average).toBe(90)
  })

  it('is not complete for an empty class or a class with no subjects', () => {
    expect(computeClassResults([], subjects, []).complete).toBe(false)
    expect(computeClassResults(students, [], []).complete).toBe(false)
  })
})

describe('subject total and completeness', () => {
  it('works out the total out of 100 and is finished only when both are in', () => {
    expect(subjectTotal(25, 60, false)).toBe(85)
    expect(isComplete(25, null, false)).toBe(false)
    expect(isComplete(25, 60, false)).toBe(true)
  })
})

describe('position in each subject', () => {
  const sts = [{ id: 'a', full_name: 'Ama', admission_no: '1' }, { id: 'b', full_name: 'Kofi', admission_no: '2' }, { id: 'c', full_name: 'Esi', admission_no: '3' }]
  const subs = [{ id: 'm', name: 'Maths' }, { id: 'e', name: 'English' }]
  const sc = (student_id: string, subject_id: string, c: number, x: number) => ({ student_id, subject_id, class_score: c, exam_score: x, is_absent: false })
  it('ranks each subject separately, ties share a place', () => {
    const r = computeClassResults(sts, subs, [
      sc('a', 'm', 20, 60), sc('a', 'e', 10, 30),
      sc('b', 'm', 25, 65), sc('b', 'e', 10, 30),
      sc('c', 'm', 5, 20), sc('c', 'e', 28, 60),
    ])
    expect(r.rows.map((x) => x.subjectPositions.m)).toEqual([2, 1, 3])
    expect(r.rows.map((x) => x.subjectPositions.e)).toEqual([2, 2, 1])
  })
  it('gives no subject positions while the class is incomplete', () => {
    const r = computeClassResults(sts, subs, [sc('a', 'm', 20, 60)])
    expect(r.rows[0].subjectPositions).toEqual({})
  })
})
