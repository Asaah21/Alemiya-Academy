import { Link } from 'react-router-dom'
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react'
import { useSchool } from '../features/school/SchoolProvider'
import { sortSubjects, type Section } from '../lib/curriculum'
import type { GradeRow } from '../lib/grades'
import { CLASS_WEIGHT, EXAM_WEIGHT, checkScore, gradeFor, isComplete, markOf, subjectTotal } from '../lib/results'
import { supabase } from '../lib/supabase'
import { friendlyError } from '../lib/errors'
import { importScores, scoreTemplate } from '../lib/score-import'
import { changedIds, draftKey, entrySig, readDraft, writeDraft } from '../lib/score-draft'

type Student = { id: string; full_name: string; admission_no: string }
type Entry = { c: string; x: string; absent: boolean }
const input = 'rounded-lg border border-slate-300 p-3 text-base'
const show = (n: number | null) => (n === null ? '' : String(n))

export default function EnterScores() {
  const { currentTerm } = useSchool()
  const [classes, setClasses] = useState<{ id: string; name: string; section: Section }[]>([])
  const [scale, setScale] = useState<GradeRow[]>([])
  const [classId, setClassId] = useState('')
  const [subjects, setSubjects] = useState<{ id: string; name: string }[]>([])
  const [subjectId, setSubjectId] = useState('')
  const [doneBy, setDoneBy] = useState<Record<string, Set<string>>>({})
  const [showAll, setShowAll] = useState(false)
  const [students, setStudents] = useState<Student[]>([])
  const [entries, setEntries] = useState<Record<string, Entry>>({})
  const [bad, setBad] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [auto, setAuto] = useState('')
  const savedRef = useRef<Record<string, string>>({}) // what the database already holds, per student
  const activeKey = useRef('')

  useEffect(() => {
    Promise.all([
      supabase!.from('classes').select('id, name, section').order('level_order'),
      supabase!.from('grade_scale').select('min_score, max_score, grade, remark'),
    ]).then(([c, g]) => {
      setClasses(c.data ?? [])
      setScale(((g.data ?? []) as GradeRow[]).map((r) => ({ ...r, min_score: Number(r.min_score), max_score: Number(r.max_score), remark: r.remark ?? '' })))
    })
  }, [])
  const termId = currentTerm?.id ?? ''

  useEffect(() => {
    setSubjectId('')
    setSubjects([])
    if (!classId) return
    supabase!.from('class_subjects').select('subjects(id, name)').eq('class_id', classId).then(({ data }) => {
      const list = ((data ?? []) as unknown as { subjects: { id: string; name: string } | { id: string; name: string }[] }[])
        .map((r) => (Array.isArray(r.subjects) ? r.subjects[0] : r.subjects))
        .filter(Boolean)
      setSubjects(sortSubjects(list, classes.find((c) => c.id === classId)?.section ?? 'primary'))
    })
  }, [classId, classes])

  const load = useCallback(async () => {
    if (!classId || !subjectId || !termId) return setStudents([])
    setLoading(true)
    setBad({})
    activeKey.current = ''
    setAuto('')
    const { data: st } = await supabase!.from('students').select('id, full_name, admission_no').eq('class_id', classId).eq('status', 'active').order('full_name')
    const list = (st as Student[]) ?? []
    const ids = list.map((x) => x.id)
    const { data: sc } = ids.length
      ? await supabase!.from('scores').select('student_id, subject_id, class_score, exam_score, is_absent').eq('term_id', termId).in('student_id', ids)
      : { data: [] as { student_id: string; subject_id: string; class_score: unknown; exam_score: unknown; is_absent: boolean }[] }
    const done: Record<string, Set<string>> = {}
    const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))
    // a student is finished in a subject only when both scores are in (or marked absent)
    for (const r of sc ?? []) if (isComplete(num(r.class_score), num(r.exam_score), r.is_absent)) (done[r.subject_id as string] ??= new Set()).add(r.student_id as string)
    const e: Record<string, Entry> = {}
    for (const x of list) {
      const r = (sc ?? []).find((y) => y.student_id === x.id && y.subject_id === subjectId)
      const cs = num(r?.class_score)
      const es = num(r?.exam_score)
      e[x.id] = { c: show(cs === null ? null : markOf(cs, CLASS_WEIGHT)), x: show(es === null ? null : markOf(es, EXAM_WEIGHT)), absent: r?.is_absent ?? false }
    }
    // what is typed but not yet saved (a refresh or a dropped signal) comes back from this browser's copy
    const key = draftKey(termId, classId, subjectId)
    const draft = readDraft(key)
    const saved: Record<string, string> = Object.fromEntries(list.map((x) => [x.id, entrySig(e[x.id])]))
    let restored = 0
    for (const x of list) if (draft[x.id] && entrySig(draft[x.id]) !== saved[x.id]) { e[x.id] = draft[x.id]; restored++ }
    savedRef.current = saved
    activeKey.current = key
    setStudents(list)
    setDoneBy(done)
    setEntries(e)
    if (restored) setAuto(`${restored} unsaved mark${restored === 1 ? '' : 's'} from earlier ${restored === 1 ? 'was' : 'were'} brought back and will be saved now.`)
    setLoading(false)
  }, [classId, subjectId, termId])
  useEffect(() => { setShowAll(false); load() }, [load])

  const cls = classes.find((c) => c.id === classId)
  const doneHere = doneBy[subjectId] ?? new Set<string>()
  const pending = students.filter((x) => !doneHere.has(x.id))
  const visible = showAll ? students : pending
  const pendingFor = (sid: string) => students.filter((x) => !(doneBy[sid]?.has(x.id))).length
  const checks = useMemo(() => Object.fromEntries(students.map((s) => { const en = entries[s.id] ?? { c: '', x: '', absent: false }; return [s.id, checkScore({ classText: en.c, examText: en.x, absent: en.absent })] })), [students, entries])

  // Autosave: keep a copy in this browser at once, and send every changed, valid line to the database a moment after typing stops.
  useEffect(() => {
    const key = draftKey(termId, classId, subjectId)
    if (activeKey.current !== key) return
    const dirty = changedIds(entries, savedRef.current)
    writeDraft(key, Object.fromEntries(dirty.map((id) => [id, entries[id]])))
    const ready = dirty.filter((id) => !checks[id]?.error && (checks[id].classScore !== null || checks[id].examScore !== null || entries[id].absent))
    const waiting = dirty.length - ready.length
    if (ready.length === 0) { if (waiting) setAuto(`${waiting} line${waiting === 1 ? '' : 's'} not saved yet. Check the marks in red or press Save.`); return }
    const t = setTimeout(async () => {
      const rows = ready.map((id) => ({ student_id: id, class_score: checks[id].classScore, exam_score: checks[id].examScore, is_absent: entries[id].absent }))
      setAuto('Saving…')
      const { error } = await supabase!.rpc('save_scores', { p_class: classId, p_subject: subjectId, p_term: termId, p_rows: rows })
      if (activeKey.current !== key) return
      if (error) return setAuto('Not saved yet (no connection?). Your marks are kept on this phone, and saving will retry when you type again or press Save.')
      for (const id of ready) savedRef.current[id] = entrySig(entries[id])
      const left = changedIds(entries, savedRef.current)
      writeDraft(key, Object.fromEntries(left.map((id) => [id, entries[id]])))
      setAuto(`All saved automatically at ${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}.${waiting ? ` ${waiting} line${waiting === 1 ? '' : 's'} still need checking.` : ''}`)
    }, 1500)
    return () => clearTimeout(t)
  }, [entries, checks, classId, subjectId, termId])

  const set = (id: string, patch: Partial<Entry>) => setEntries({ ...entries, [id]: { ...entries[id], ...patch } })

  async function save() {
    const errs: Record<string, string> = {}
    for (const x of visible) if (checks[x.id]?.error) errs[x.id] = checks[x.id].error!
    setBad(errs)
    if (Object.keys(errs).length) return setMsg({ ok: false, text: `Please fix the ${Object.keys(errs).length} student${Object.keys(errs).length === 1 ? '' : 's'} marked in red. Nothing was saved.` })
    const entered = visible.filter((x) => checks[x.id].classScore !== null || checks[x.id].examScore !== null || entries[x.id].absent)
    if (entered.length === 0) return setMsg({ ok: false, text: 'You have not typed any score yet.' })
    const rows = entered.map((x) => ({ student_id: x.id, class_score: checks[x.id].classScore, exam_score: checks[x.id].examScore, is_absent: entries[x.id].absent }))
    const { error } = await supabase!.rpc('save_scores', { p_class: classId, p_subject: subjectId, p_term: termId, p_rows: rows })
    if (error) return setMsg({ ok: false, text: friendlyError(error, 'The scores could not be saved. Please try again.') })
    for (const x of entered) savedRef.current[x.id] = entrySig(entries[x.id])
    // Move on: if this subject is finished, go to the next subject that still has students waiting.
    const left = pending.length - entered.filter((x) => !doneHere.has(x.id)).length
    const idx = subjects.findIndex((x) => x.id === subjectId)
    const order = [...subjects.slice(idx + 1), ...subjects.slice(0, idx)]
    if (left <= 0 && !showAll) {
      const next = order.find((x) => pendingFor(x.id) > 0)
      if (next) { setSubjectId(next.id); setMsg({ ok: true, text: `Saved. ${subjects[idx]?.name} is finished. Now enter ${next.name}.` }); window.scrollTo({ top: 0, behavior: 'smooth' }); return }
      setMsg({ ok: true, text: `Saved. All subjects for ${cls?.name} are finished.` })
    } else {
      setMsg({ ok: true, text: `Saved ${entered.length} score${entered.length === 1 ? '' : 's'}.` })
    }
    await load()
  }

  function downloadSheet() {
    const blob = new Blob([scoreTemplate(students, entries)], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${cls?.name ?? 'class'} - ${subjects.find((x) => x.id === subjectId)?.name ?? 'subject'} scores.csv`.replace(/[^\w .-]/g, '')
    a.click()
    URL.revokeObjectURL(a.href)
  }

  async function uploadSheet(ev: ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0]
    ev.target.value = ''
    if (!file) return
    const r = importScores(await file.text(), students, entries)
    if (r.filled === 0) return setMsg({ ok: false, text: r.problems[0] ?? `No student in the file matched this class. Check the admission numbers.${r.unmatched.length ? ` Not found: ${r.unmatched.slice(0, 5).join(', ')}.` : ''}` })
    setEntries(r.entries)
    setShowAll(true)
    const notes = [...(r.unmatched.length ? [`Not found in this class: ${r.unmatched.slice(0, 5).join(', ')}${r.unmatched.length > 5 ? ` and ${r.unmatched.length - 5} more` : ''}.`] : []), ...r.problems.slice(0, 3)]
    setMsg({ ok: r.unmatched.length === 0 && r.problems.length === 0, text: `Filled in ${r.filled} student${r.filled === 1 ? '' : 's'} from the file. Check the marks, they are saved automatically.${notes.length ? ' ' + notes.join(' ') : ''}` })
  }

  // Pressing Enter in a score box jumps to the next student's box.
  function nextBox(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return
    e.preventDefault()
    const boxes = Array.from(document.querySelectorAll<HTMLInputElement>('input[data-score]:not(:disabled)'))
    const i = boxes.indexOf(e.currentTarget)
    boxes[i + 1]?.focus()
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Enter Scores</h1>
        <Link to="/scores/results" className="text-sm underline">Class results</Link>
      </div>
      <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700 shadow-sm">
        Type each student's class mark and exam mark, both out of 100, as on the paper report card. The system takes 30% of the class mark and 70% of the exam mark, adds them for the total, and works out the grade. Tick Absent if the student missed the subject.
      </p>

      {currentTerm
        ? <p className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-slate-800 shadow-sm">Term: {currentTerm.name}, {currentTerm.year_name}</p>
        : <p className="rounded-xl bg-amber-100 p-4 text-sm font-semibold text-amber-900">No current term is set yet. Ask the Admin to set it first (Set up, then Current term).</p>}
      <select value={classId} onChange={(e) => { setClassId(e.target.value); setMsg(null) }} className={input} aria-label="Class">
        <option value="">Choose the class</option>
        {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      {classId && (
        <select value={subjectId} onChange={(e) => { setSubjectId(e.target.value); setMsg(null) }} className={input} aria-label="Subject">
          <option value="">{subjects.length ? 'Choose the subject' : 'No subjects set for this class'}</option>
          {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}{doneBy[s.id] ? ` (${pendingFor(s.id)} waiting)` : ''}</option>)}
        </select>
      )}

      {classId && subjectId && termId && (loading ? <p className="text-slate-600">Loading…</p> : students.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-4 text-slate-600 shadow-sm">There are no active students in this class.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-bold text-slate-600">{showAll ? `All ${students.length} students` : `${pending.length} of ${students.length} students still waiting for scores`}</p>
            <button onClick={() => setShowAll(!showAll)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-700">{showAll ? 'Show only students waiting' : 'Show all students (to correct a score)'}</button>
          </div>
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3 text-sm shadow-sm">
            <span className="font-bold text-slate-700">Have the marks in Excel?</span>
            <button onClick={downloadSheet} className="rounded-lg border border-slate-300 px-3 py-2 font-bold text-slate-700">Download sheet</button>
            <label className="cursor-pointer rounded-lg border border-slate-300 px-3 py-2 font-bold text-slate-700">Upload filled sheet (CSV)
              <input type="file" accept=".csv,.txt,text/csv" onChange={uploadSheet} className="hidden" />
            </label>
            <span className="w-full text-slate-600">Download the sheet, type the marks in Excel, save it as CSV, then upload it here.</span>
          </div>
          {auto && <p className="text-sm font-semibold text-slate-600" role="status">{auto}</p>}
          {visible.length === 0 && <p className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm font-bold text-green-900">Every student in this class has both scores for this subject. Choose another subject, or show all students to correct a score.</p>}
          <ul className="flex flex-col gap-2">
            {visible.map((s) => {
              const en = entries[s.id]
              const ck = checks[s.id]
              const total = ck.error ? null : subjectTotal(ck.classScore, ck.examScore, en.absent)
              const g = scale.length ? gradeFor(total, scale) : null
              return (
                <li key={s.id} className={`flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-sm ${bad[s.id] || ck.error ? 'ring-2 ring-red-500' : ''}`}>
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="font-medium">{s.full_name}</p>
                      <p className="text-sm text-slate-600">{s.admission_no}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-lg font-bold">{total === null ? '–' : total}</p>
                      {scale.length > 0 && <p className="text-sm text-slate-600">{g ? `${g.grade} ${g.remark}` : ''}</p>}
                    </div>
                  </div>
                  <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-3">
                    <label className="flex flex-col text-sm font-bold text-slate-700">Class mark /100
                      <input data-score onKeyDown={nextBox} enterKeyHint="next" inputMode="decimal" disabled={en.absent} value={en.c} onChange={(e) => set(s.id, { c: e.target.value })} className={`${input} text-lg font-bold disabled:bg-slate-100`} />
                    </label>
                    <label className="flex flex-col text-sm font-bold text-slate-700">Exam mark /100
                      <input data-score onKeyDown={nextBox} enterKeyHint="next" inputMode="decimal" disabled={en.absent} value={en.x} onChange={(e) => set(s.id, { x: e.target.value })} className={`${input} text-lg font-bold disabled:bg-slate-100`} />
                    </label>
                    <label className="flex flex-col items-center text-sm font-bold text-slate-700">Absent
                      <input type="checkbox" checked={en.absent} onChange={(e) => set(s.id, { absent: e.target.checked })} className="mt-3 h-7 w-7" />
                    </label>
                  </div>
                  {!ck.error && !en.absent && (ck.classScore !== null || ck.examScore !== null) && (
                    <p className="text-sm text-slate-600">30% of class mark: <b>{ck.classScore ?? '–'}</b> · 70% of exam mark: <b>{ck.examScore ?? '–'}</b></p>
                  )}
                  {(ck.error || bad[s.id]) && <p className="text-sm text-red-700">{ck.error ?? bad[s.id]}</p>}
                </li>
              )
            })}
          </ul>
          {msg && <p className={`rounded-xl p-4 text-sm font-semibold ${msg.ok ? 'bg-green-100 text-green-900' : 'bg-red-100 text-red-800'}`}>{msg.text}</p>}
          <button onClick={save} disabled={visible.length === 0} className="sticky bottom-3 rounded-lg bg-brand p-4 disabled:opacity-50 text-base font-semibold text-white shadow-lg">Save scores</button>
        </>
      ))}
      {msg && !msg.ok && students.length === 0 && <p className="rounded-xl bg-red-100 p-4 text-sm text-red-800">{msg.text}</p>}
    </div>
  )
}
