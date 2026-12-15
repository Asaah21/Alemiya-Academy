import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { SECTION_LABELS, STANDARD_CLASSES, STANDARD_SUBJECTS, sectionFromName, type Section } from '../lib/curriculum'
import { fetchAll } from '../lib/backup'
import { friendlyError } from '../lib/errors'
import { supabase } from '../lib/supabase'

type Cls = { id: string; name: string; level_order: number; section: Section }
type Subject = { id: string; name: string }
type Pupil = { id: string; full_name: string; class_id: string | null; gender: string | null; admission_no: string }

const input = 'rounded-lg border border-slate-300 p-3 text-base'
const clean = (t: string) => t.trim().replace(/\s+/g, ' ')

export default function Classes() {
  const [classes, setClasses] = useState<Cls[]>([])
  const [subjects, setSubjects] = useState<Subject[]>([])
  const [links, setLinks] = useState<Set<string>>(new Set()) // "classId|subjectId"
  const [open, setOpen] = useState<string | null>(null)
  const [pupils, setPupils] = useState<Pupil[]>([])
  const [showPupils, setShowPupils] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ id: string; name: string; section: Section } | null>(null)
  const [add, setAdd] = useState<{ name: string; section: Section }>({ name: '', section: 'primary' })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const refresh = useCallback(async () => {
    const [c, s, l, p] = await Promise.all([
      supabase!.from('classes').select('id, name, level_order, section').order('level_order'),
      supabase!.from('subjects').select('id, name').order('name'),
      supabase!.from('class_subjects').select('class_id, subject_id'),
      fetchAll((from, to) => supabase!.from('students').select('id, full_name, class_id, gender, admission_no').eq('status', 'active').order('full_name').range(from, to)).catch(() => []),
    ])
    setPupils(p as Pupil[])
    setClasses((c.data as Cls[]) ?? [])
    setSubjects((s.data as Subject[]) ?? [])
    setLinks(new Set(((l.data as { class_id: string; subject_id: string }[]) ?? []).map((x) => `${x.class_id}|${x.subject_id}`)))
  }, [])
  useEffect(() => { refresh() }, [refresh])

  const fail = (text: string) => setMsg({ ok: false, text })

  // Makes sure each named subject exists (adding the missing ones) and returns their ids.
  async function ensureSubjects(names: string[]): Promise<Map<string, string> | null> {
    const have = await supabase!.from('subjects').select('id, name')
    if (have.error) return null
    const byName = new Map((have.data as Subject[]).map((s) => [s.name.toLowerCase(), s.id]))
    const missing = names.filter((n) => !byName.has(n.toLowerCase()))
    if (missing.length) {
      const ins = await supabase!.from('subjects').insert(missing.map((name) => ({ name }))).select('id, name')
      if (ins.error) return null
      for (const s of ins.data as Subject[]) byName.set(s.name.toLowerCase(), s.id)
    }
    return byName
  }

  // Gives a class the standard subjects of its section (the ones the paper report card lists). Existing ticks stay.
  async function useStandardSubjects(classIds: { id: string; section: Section }[]): Promise<boolean> {
    const all = [...new Set(classIds.flatMap((c) => STANDARD_SUBJECTS[c.section]))]
    const ids = await ensureSubjects(all)
    if (!ids) return false
    const have = await supabase!.from('class_subjects').select('class_id, subject_id')
    if (have.error) return false
    const exists = new Set((have.data as { class_id: string; subject_id: string }[]).map((x) => `${x.class_id}|${x.subject_id}`))
    const rows = classIds.flatMap((c) => STANDARD_SUBJECTS[c.section].map((n) => ({ class_id: c.id, subject_id: ids.get(n.toLowerCase())! })))
      .filter((r) => !exists.has(`${r.class_id}|${r.subject_id}`))
    if (rows.length === 0) return true
    return !(await supabase!.from('class_subjects').insert(rows)).error
  }

  async function createStandard() {
    setBusy(true)
    const have = new Set(classes.map((c) => c.name.toLowerCase()))
    const start = classes.reduce((m, c) => Math.max(m, c.level_order), 0)
    const rows = STANDARD_CLASSES.filter((c) => !have.has(c.name.toLowerCase())).map((c, i) => ({ name: c.name, section: c.section, level_order: start + i + 1 }))
    if (rows.length === 0) { setBusy(false); return setMsg({ ok: true, text: 'All the standard classes already exist.' }) }
    const ins = await supabase!.from('classes').insert(rows).select('id, section')
    if (ins.error) { setBusy(false); return fail(friendlyError(ins.error, 'Could not create the classes.')) }
    const ok = await useStandardSubjects(ins.data as { id: string; section: Section }[])
    setBusy(false)
    setMsg(ok ? { ok: true, text: `${rows.length} classes created, each with its standard subjects.` } : { ok: false, text: `${rows.length} classes were created, but their subjects could not be set. Open each class and press "Use the standard subjects".` })
    refresh()
  }

  async function addClass(e: FormEvent) {
    e.preventDefault()
    const name = clean(add.name)
    if (name.length < 2) return fail('Enter the class name, for example Basic 7.')
    if (name.length > 40) return fail('The class name is too long.')
    if (classes.some((c) => c.name.toLowerCase() === name.toLowerCase())) return fail('This class already exists.')
    setBusy(true)
    const level = classes.reduce((m, c) => Math.max(m, c.level_order), 0) + 1
    const ins = await supabase!.from('classes').insert({ name, section: add.section, level_order: level }).select('id, section').single()
    if (ins.error || !ins.data) { setBusy(false); return fail(friendlyError(ins.error, 'Could not add the class.')) }
    await useStandardSubjects([ins.data as { id: string; section: Section }])
    setBusy(false)
    setAdd({ name: '', section: add.section })
    setMsg({ ok: true, text: `${name} added with the standard ${SECTION_LABELS[add.section].toLowerCase()} subjects. Change them with the Subjects button.` })
    refresh()
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault()
    if (!editing) return
    const name = clean(editing.name)
    if (name.length < 2) return fail('Enter the class name.')
    if (name.length > 40) return fail('The class name is too long.')
    if (classes.some((c) => c.id !== editing.id && c.name.toLowerCase() === name.toLowerCase())) return fail('Another class already has this name.')
    const { error } = await supabase!.from('classes').update({ name, section: editing.section }).eq('id', editing.id)
    if (error) return fail(error.code === '23505' ? 'Another class already has this name.' : friendlyError(error, 'Could not save.'))
    setEditing(null)
    setMsg({ ok: true, text: 'Saved. Students, fees and results stay with the class under its new name.' })
    refresh()
  }

  async function remove(c: Cls) {
    const count = (table: string, col = 'class_id') => supabase!.from(table).select('id', { count: 'exact', head: true }).eq(col, c.id)
    const [st, wk, pub] = await Promise.all([count('students'), count('attendance_weeks'), count('results_publish')])
    const mv = await supabase!.from('student_movements').select('id', { count: 'exact', head: true }).or(`from_class_id.eq.${c.id},to_class_id.eq.${c.id}`)
    if (st.error || wk.error || pub.error || mv.error) return fail('Could not check the class. Please try again.')
    if ((st.count ?? 0) > 0) return fail(`${c.name} has ${st.count} student${st.count === 1 ? '' : 's'} (including past students). Move them to another class first, then delete it.`)
    if ((wk.count ?? 0) + (pub.count ?? 0) + (mv.count ?? 0) > 0) return fail(`${c.name} has attendance, results or student history recorded against it, so it cannot be deleted. Rename it instead.`)
    if (!window.confirm(`Delete ${c.name}? Its fees and subject list are removed with it.`)) return
    // fees set for an unused class are removed first (the database keeps them in its history)
    const fees = await supabase!.from('fee_items').delete().eq('class_id', c.id)
    if (fees.error) return fail(friendlyError(fees.error, 'Could not remove the fees of this class (is a term closed?).'))
    const { error } = await supabase!.from('classes').delete().eq('id', c.id)
    if (error) return fail(friendlyError(error, 'Could not delete the class.'))
    setMsg({ ok: true, text: `${c.name} deleted.` })
    if (open === c.id) setOpen(null)
    refresh()
  }

  async function toggleSubject(c: Cls, s: Subject) {
    const key = `${c.id}|${s.id}`
    const q = links.has(key)
      ? supabase!.from('class_subjects').delete().eq('class_id', c.id).eq('subject_id', s.id)
      : supabase!.from('class_subjects').insert({ class_id: c.id, subject_id: s.id })
    const { error } = await q
    if (error) fail('Could not save.')
    refresh()
  }

  async function standardFor(c: Cls) {
    const ok = await useStandardSubjects([c])
    setMsg(ok ? { ok: true, text: `${c.name} now has all the standard ${SECTION_LABELS[c.section].toLowerCase()} subjects.` } : { ok: false, text: 'Could not set the subjects.' })
    refresh()
  }

  const count = (c: Cls) => subjects.filter((s) => links.has(`${c.id}|${s.id}`)).length

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold tracking-tight text-slate-900">Classes</h1>
      <p className="text-sm text-slate-600">Every class has subjects, scores and a report card. Pre-school classes (Nursery, KG) use the pre-school card and subjects; the rest use the primary card.</p>
      {msg && <p className={`rounded-xl p-4 text-sm ${msg.ok ? 'bg-green-100 text-green-900' : 'bg-red-100 text-red-800'}`}>{msg.text}</p>}
      {classes.length === 0 && (
        <button onClick={createStandard} disabled={busy} className="rounded-lg bg-brand p-3 font-semibold text-white disabled:opacity-60">
          Create the {STANDARD_CLASSES.length} classes (Nursery 1 to JHS 3) with their subjects
        </button>
      )}
      <ul className="flex flex-col gap-2">
        {classes.map((c) => (
          <li key={c.id} className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
            {editing?.id === c.id ? (
              <form onSubmit={saveEdit} className="flex flex-col gap-2">
                <input aria-label="Class name" autoFocus value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className={input} />
                <select aria-label="Report card layout" value={editing.section} onChange={(e) => setEditing({ ...editing, section: e.target.value as Section })} className={input}>
                  <option value="preschool">Pre-school report card</option>
                  <option value="primary">Primary report card</option>
                </select>
                <div className="flex gap-2">
                  <button className="flex-1 rounded-lg bg-brand p-3 font-bold text-white">Save</button>
                  <button type="button" onClick={() => setEditing(null)} className="rounded-lg border border-slate-300 px-4">Cancel</button>
                </div>
              </form>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-medium">{c.name}</p>
                  <p className="text-sm text-slate-600">{SECTION_LABELS[c.section]} · {count(c)} subjects · {pupils.filter((x) => x.class_id === c.id).length} students</p>
                </div>
                <div className="flex gap-2 text-sm">
                  <button onClick={() => { setEditing({ id: c.id, name: c.name, section: c.section }); setMsg(null) }} className="rounded-lg border border-slate-300 px-3 py-2">Edit</button>
                  <button onClick={() => setShowPupils(showPupils === c.id ? null : c.id)} aria-expanded={showPupils === c.id} className="rounded-lg border border-slate-300 px-3 py-2">{showPupils === c.id ? 'Hide students' : 'Students'}</button>
                  <button onClick={() => setOpen(open === c.id ? null : c.id)} className="rounded-lg border border-slate-300 px-3 py-2">{open === c.id ? 'Close' : 'Subjects'}</button>
                  <button onClick={() => remove(c)} className="rounded-lg border border-red-300 px-3 py-2 text-red-700">Delete</button>
                </div>
              </div>
            )}
            {showPupils === c.id && (
              <div className="mt-3 border-t border-slate-200 pt-3">
                {pupils.filter((x) => x.class_id === c.id).length === 0 ? <p className="text-sm text-slate-600">No students in this class yet.</p> : (
                  <ol className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                    {pupils.filter((x) => x.class_id === c.id).map((x, i) => (
                      <li key={x.id} className="flex items-baseline gap-2">
                        <span className="w-6 shrink-0 text-right text-xs text-slate-500">{i + 1}</span>
                        <Link to={`/students/${x.id}`} className="font-medium text-slate-900 hover:underline">{x.full_name}</Link>
                        <span className="text-xs text-slate-500">{x.gender === 'male' ? 'M' : x.gender === 'female' ? 'F' : ''}</span>
                      </li>
                    ))}
                  </ol>
                )}
                <Link to={`/students/sheet?class=${c.id}`} className="mt-3 inline-block rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium">Open in the class sheet (edit details)</Link>
              </div>
            )}
            {open === c.id && (
              <div className="mt-3 flex flex-col gap-2 border-t border-slate-200 pt-3">
                <button onClick={() => standardFor(c)} className="self-start rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium">Use the standard {SECTION_LABELS[c.section].toLowerCase()} subjects</button>
                {subjects.length === 0 && <p className="text-sm text-slate-600">Add subjects first (Set up, Subjects).</p>}
                <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                  {subjects.map((s) => (
                    <label key={s.id} className="flex items-center gap-3 rounded-lg p-2 text-base">
                      <input type="checkbox" className="h-5 w-5" checked={links.has(`${c.id}|${s.id}`)} onChange={() => toggleSubject(c, s)} />
                      {s.name}
                    </label>
                  ))}
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>

      <form onSubmit={addClass} className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="font-semibold">Add a class</h2>
        <input placeholder="Basic 7" value={add.name} onChange={(e) => setAdd({ name: e.target.value, section: sectionFromName(e.target.value) })} className={input} aria-label="Class name" />
        <select value={add.section} onChange={(e) => setAdd({ ...add, section: e.target.value as Section })} className={input} aria-label="Report card layout">
          <option value="preschool">Pre-school report card</option>
          <option value="primary">Primary report card</option>
        </select>
        <button disabled={busy} className="rounded-lg bg-brand p-3 font-semibold text-white disabled:opacity-60">Add class</button>
      </form>
    </div>
  )
}
