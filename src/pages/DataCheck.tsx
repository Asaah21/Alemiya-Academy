import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ErrorNote, PageHeader } from '../components/ui'
import { useSchool } from '../features/school/SchoolProvider'
import { fetchAll } from '../lib/backup'
import { runChecks, totalFindings, type CheckRow, type Finding } from '../lib/data-check'
import { supabase } from '../lib/supabase'

const STORE = 'alemiya.dataCheck.checked'
const readChecked = (): Set<string> => { try { return new Set(JSON.parse(localStorage.getItem(STORE) ?? '[]')) } catch { return new Set() } }

export default function DataCheck() {
  const { currentTerm } = useSchool()
  const [rows, setRows] = useState<CheckRow[]>([])
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [checked, setChecked] = useState<Set<string>>(readChecked)
  const [showChecked, setShowChecked] = useState(false)

  const load = useCallback(async () => {
    try {
      const [stu, cls, bal] = await Promise.all([
        fetchAll((from, to) => supabase!.from('students').select('id, admission_no, full_name, class_id, gender, date_of_birth, locality, guardian_name, guardian_phone, fee_status').eq('status', 'active').order('full_name').range(from, to)),
        supabase!.from('classes').select('id, name').order('level_order'),
        currentTerm ? supabase!.rpc('fee_balances', { p_term: currentTerm.id, p_class: null }) : Promise.resolve({ data: [], error: null }),
      ])
      if (cls.error || bal.error) throw new Error('load')
      const by = new Map(((bal.data ?? []) as Record<string, unknown>[]).map((b) => [String(b.student_id), b]))
      setClasses(cls.data ?? [])
      setRows((stu as Omit<CheckRow, 'owed' | 'paid' | 'balance'>[]).map((s) => {
        const b = by.get(s.id)
        return { ...s, fee_status: s.fee_status ?? 'full', owed: Number(b?.owed ?? 0), paid: Number(b?.paid ?? 0), balance: Number(b?.balance ?? 0) }
      }))
      setError(false)
    } catch { setError(true) } finally { setLoading(false) }
  }, [currentTerm])
  useEffect(() => { load() }, [load])

  const names = useMemo(() => new Map(classes.map((c) => [c.id, c.name])), [classes])
  const byId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows])
  const sections = useMemo(() => runChecks(rows, (id) => (id ? names.get(id) ?? '' : '')), [rows, names])

  function mark(key: string, on: boolean) {
    const next = new Set(checked)
    if (on) next.add(key); else next.delete(key)
    setChecked(next)
    try { localStorage.setItem(STORE, JSON.stringify([...next])) } catch { /* private browsing: the tick lasts until the page is closed */ }
  }
  const open = (s: { kind: string }, f: Finding) => s.kind === 'review' && checked.has(f.key) === showChecked
  const left = sections.reduce((n, s) => n + (s.kind === 'review' ? s.items.filter((f) => !checked.has(f.key)).length : s.items.length), 0)
  const doneCount = sections.reduce((n, s) => n + (s.kind === 'review' ? s.items.filter((f) => checked.has(f.key)).length : 0), 0)

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Data check" subtitle="Everything about the students that needs a second look: missing details, the same name twice, ages that do not fit, and fee settings. Fix things in the Students sheet, then come back here." />
      <ErrorNote show={error} />
      <div className={`rounded-xl p-4 ${loading ? 'bg-slate-100' : left === 0 ? 'bg-green-100 text-green-900' : 'bg-amber-50 text-amber-900'}`} role="status">
        {loading ? 'Checking…' : left === 0 ? `All clear: ${rows.length} students checked, nothing left to look at.${doneCount ? ` (${doneCount} marked as checked.)` : ''}` : `${left} thing${left === 1 ? '' : 's'} to look at across ${rows.length} students.`}
      </div>
      {doneCount > 0 && (
        <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
          <input type="checkbox" className="h-4 w-4" checked={showChecked} onChange={(e) => setShowChecked(e.target.checked)} />
          Show the {doneCount} I have marked as checked (to undo)
        </label>
      )}
      {sections.map((s) => {
        const items = s.kind === 'fix' ? s.items : s.items.filter((f) => open(s, f))
        if (items.length === 0) return null
        return (
          <details key={s.key} open={s.items.length <= 8} className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 p-4">
              <span><span className="font-bold text-slate-900">{s.title}</span> <span className={`ml-1 rounded-full px-2 py-0.5 text-xs font-bold ${s.kind === 'fix' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-900'}`}>{items.length}</span></span>
              {s.sheetLink && <Link to={s.sheetLink} onClick={(e) => e.stopPropagation()} className="rounded-lg bg-brand px-3 py-1.5 text-sm font-bold text-white">Fix in the sheet</Link>}
            </summary>
            <p className="px-4 pb-2 text-sm text-slate-600">{s.hint}</p>
            <ul className="max-h-96 divide-y divide-slate-100 overflow-auto border-t border-slate-100">
              {items.map((f) => (
                <li key={f.key} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
                  <span>{f.text}</span>
                  <span className="flex gap-2">
                    {f.ids.map((id) => byId.get(id) && <Link key={id} to={`/students?q=${encodeURIComponent(byId.get(id)!.full_name)}&class=all`} className="rounded border border-slate-300 px-2 py-1 text-xs font-bold hover:bg-slate-50">{f.ids.length > 1 ? byId.get(id)!.full_name.split(' ')[0] : 'Find in sheet'}</Link>)}
                    {s.kind === 'review' && <button onClick={() => mark(f.key, !checked.has(f.key))} className="rounded border border-slate-300 px-2 py-1 text-xs font-bold hover:bg-slate-50">{checked.has(f.key) ? 'Undo' : 'Checked, fine'}</button>}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )
      })}
      {!loading && totalFindings(sections) > 0 && <p className="text-xs text-slate-500">“Checked, fine” is remembered on this device only. It hides that item here and changes no student data.</p>}
    </div>
  )
}
