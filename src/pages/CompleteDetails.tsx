import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ErrorNote, PageHeader } from '../components/ui'
import { fetchAll } from '../lib/backup'
import { friendlyError } from '../lib/errors'
import { countMissing, filterMissing, missingDob, missingGender, type DetailRow, type MissingFilter } from '../lib/missing-details'
import { supabase } from '../lib/supabase'
import { checkBirthDate } from '../lib/validation'

const input = 'rounded-lg border border-slate-300 p-3 text-base'
const LABELS: Record<MissingFilter, string> = { any: 'Anything missing', gender: 'No gender', dob: 'No date of birth' }

export default function CompleteDetails() {
  const [rows, setRows] = useState<DetailRow[]>([])
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([])
  const [search, setSearch] = useState('')
  const [classId, setClassId] = useState('')
  const [filter, setFilter] = useState<MissingFilter>('any')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [drafts, setDrafts] = useState<Record<string, string>>({}) // a date being typed, before it is saved

  const load = useCallback(async () => {
    try {
      const [stu, cls] = await Promise.all([
        fetchAll((from, to) => supabase!.from('students').select('id, admission_no, full_name, class_id, gender, date_of_birth').eq('status', 'active').order('full_name').range(from, to)),
        supabase!.from('classes').select('id, name').order('level_order'),
      ])
      if (cls.error) throw new Error('load')
      setRows(stu as DetailRow[])
      setClasses(cls.data ?? [])
      setError(false)
    } catch { setError(true) } finally { setLoading(false) }
  }, [])
  useEffect(() => { load() }, [load])

  const className = useCallback((id: string | null) => classes.find((c) => c.id === id)?.name ?? '', [classes])
  const counts = useMemo(() => countMissing(rows), [rows])
  const shown = useMemo(() => filterMissing(rows, { search, classId, filter }, className), [rows, search, classId, filter, className])

  async function save(r: DetailRow, patch: { gender?: string | null; date_of_birth?: string | null }) {
    const { error: e } = await supabase!.from('students').update(patch).eq('id', r.id)
    if (e) return setMsg({ ok: false, text: friendlyError(e, `${r.full_name} could not be saved.`) })
    // keep the line on screen until the next refresh so it does not jump away while the Admin is typing
    setRows((all) => all.map((x) => (x.id === r.id ? { ...x, ...patch } : x)))
    setDrafts((d) => { const n = { ...d }; delete n[r.id]; return n })
    setMsg({ ok: true, text: `${r.full_name} saved.` })
  }
  function saveDob(r: DetailRow, raw: string) {
    const c = checkBirthDate(raw)
    if (!c.ok) return setMsg({ ok: false, text: `${r.full_name}: ${c.error}` })
    save(r, { date_of_birth: c.value })
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Complete student details" subtitle="Fill in a missing gender or date of birth. Each change is saved as soon as you choose it." />
      <ErrorNote show={error} />
      {msg && <p className={`rounded-xl p-4 text-sm ${msg.ok ? 'bg-green-100 text-green-900' : 'bg-red-100 text-red-800'}`} role="status">{msg.text}</p>}
      <input type="search" placeholder="Search name, admission number or class" value={search} onChange={(e) => setSearch(e.target.value)} className={input} aria-label="Search students" />
      <div className="flex flex-wrap gap-2">
        {(Object.keys(LABELS) as MissingFilter[]).map((f) => (
          <button key={f} onClick={() => setFilter(f)} aria-pressed={filter === f}
            className={`rounded-full border px-4 py-2 text-sm font-bold ${filter === f ? 'border-brand bg-brand text-white' : 'border-slate-300 bg-white text-slate-700'}`}>{LABELS[f]} ({counts[f]})</button>
        ))}
        <select value={classId} onChange={(e) => setClassId(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" aria-label="Class">
          <option value="">All classes</option>
          {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      <p className="text-sm font-bold text-slate-500">{loading ? 'Loading…' : `${shown.length} students shown`}</p>
      <ul className="flex flex-col gap-2">
        {shown.map((r) => (
          <li key={r.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <Link to={`/students/${r.id}`} className="font-bold text-slate-900 hover:underline">{r.full_name}</Link>
            <p className="text-sm text-slate-600">{className(r.class_id) || 'No class'} · {r.admission_no}</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-sm font-semibold text-slate-700">Gender
                <select value={missingGender(r) ? '' : r.gender ?? ''} onChange={(e) => save(r, { gender: e.target.value || null })} className={`${input} ${missingGender(r) ? 'border-amber-400 bg-amber-50' : ''}`}>
                  <option value="">Not known yet</option><option value="male">Male</option><option value="female">Female</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm font-semibold text-slate-700">Date of birth
                <input type="date" value={drafts[r.id] ?? r.date_of_birth ?? ''} onChange={(e) => setDrafts({ ...drafts, [r.id]: e.target.value })}
                  onBlur={(e) => { if (e.target.value !== (r.date_of_birth ?? '')) saveDob(r, e.target.value) }}
                  className={`${input} ${missingDob(r) ? 'border-amber-400 bg-amber-50' : ''}`} />
              </label>
            </div>
          </li>
        ))}
      </ul>
      {!loading && shown.length === 0 && <p className="rounded-xl border border-slate-200 bg-white p-4 text-slate-600">Nothing missing here.</p>}
    </div>
  )
}
