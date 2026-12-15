import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ErrorNote, PageHeader } from '../components/ui'
import { useAuth } from '../features/auth/AuthProvider'
import { useSchool } from '../features/school/SchoolProvider'
import { fetchAll } from '../lib/backup'
import { groupByClass, matchesSheetSearch, parseCell, sheetTotals, type SheetField, type SheetRow } from '../lib/class-sheet'
import { friendlyError } from '../lib/errors'
import { formatMoney } from '../lib/fees'
import { supabase } from '../lib/supabase'

const cell = 'w-full min-w-0 rounded border border-transparent bg-transparent px-2 py-1.5 text-sm hover:border-slate-300 focus:border-brand focus:bg-white focus:outline-none disabled:hover:border-transparent'
const bad = 'border-red-400 bg-red-50'
const th = 'whitespace-nowrap border-b border-slate-200 bg-slate-50 px-2 py-2 text-left text-xs font-bold uppercase tracking-wide text-slate-600'

/** A text or date cell: edit freely, it is checked and saved when you leave it or press Enter. */
function TextCell({ value, type = 'text', label, disabled, width, onCommit }: {
  value: string; type?: 'text' | 'date' | 'tel'; label: string; disabled: boolean; width: string; onCommit: (raw: string) => Promise<boolean>
}) {
  const [draft, setDraft] = useState(value)
  const [failed, setFailed] = useState(false)
  const last = useRef(value)
  useEffect(() => { setDraft(value); last.current = value }, [value])
  async function commit() {
    if (draft === last.current) return
    const ok = await onCommit(draft)
    setFailed(!ok)
    if (ok) last.current = draft
    else setDraft(last.current)
  }
  return (
    <input type={type} aria-label={label} value={draft} disabled={disabled} style={{ minWidth: width }}
      onChange={(e) => { setDraft(e.target.value); setFailed(false) }} onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
      className={`${cell} ${failed ? bad : ''}`} />
  )
}

export default function ClassSheet() {
  const { state } = useAuth()
  const { currentTerm } = useSchool()
  const isAdmin = state.status === 'ready' && state.profile.role === 'admin'
  const [params, setParams] = useSearchParams()
  const [rows, setRows] = useState<SheetRow[]>([])
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([])
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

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
      setRows((stu as Omit<SheetRow, 'owed' | 'paid' | 'balance'>[]).map((s) => {
        const b = by.get(s.id)
        return { ...s, fee_status: s.fee_status ?? 'full', owed: Number(b?.owed ?? 0), paid: Number(b?.paid ?? 0), balance: Number(b?.balance ?? 0) }
      }))
      setError(false)
    } catch { setError(true) } finally { setLoading(false) }
  }, [currentTerm])
  useEffect(() => { load() }, [load])

  const searching = search.trim() !== ''
  const matched = useMemo(() => rows.filter((r) => matchesSheetSearch(r, search)), [rows, search])
  const groups = useMemo(() => groupByClass(searching ? matched : rows, classes), [rows, matched, classes, searching])
  const allGroups = useMemo(() => groupByClass(rows, classes), [rows, classes])
  const wanted = params.get('class') ?? ''
  const selected = wanted === 'all' ? 'all' : allGroups.find((g) => g.id === wanted)?.id ?? allGroups.find((g) => g.rows.length > 0)?.id ?? 'all'
  const visible = searching || selected === 'all' ? groups.filter((g) => g.rows.length > 0 || (!searching && g.id !== '')) : groups.filter((g) => g.id === selected)
  const whole = useMemo(() => sheetTotals(rows), [rows])

  // Saves one cell. Returns true when it worked, so the cell knows whether to keep the typed value.
  async function save(r: SheetRow, field: SheetField, raw: string): Promise<boolean> {
    const c = parseCell(field, raw)
    if (!c.ok) { setMsg({ ok: false, text: `${r.full_name}: ${c.error}` }); return false }
    const { error: e } = await supabase!.from('students').update({ [field]: c.value }).eq('id', r.id)
    if (e) {
      setMsg({ ok: false, text: e.code === '23505' ? `${r.full_name}: another student already has this admission number.` : friendlyError(e, `${r.full_name} could not be saved.`) })
      return false
    }
    setRows((all) => all.map((x) => (x.id === r.id ? { ...x, [field]: c.value } : x)))
    setMsg({ ok: true, text: `${r.full_name} saved.` })
    if (field === 'fee_status' || field === 'class_id') load() // fees follow the fee status and the class
    return true
  }

  const sel = `${cell} bg-white`
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Class sheet" subtitle={isAdmin ? 'Every student, class by class. Click any cell to edit it; it saves when you leave the cell or press Enter.' : 'Every student, class by class. Only the Admin can edit this sheet.'} />
      <ErrorNote show={error} />
      {msg && <p className={`sticky top-2 z-20 rounded-xl p-3 text-sm shadow ${msg.ok ? 'bg-green-100 text-green-900' : 'bg-red-100 text-red-800'}`} role="status">{msg.text}</p>}
      <input type="search" placeholder="Search name, admission number, locality, guardian or phone (searches all classes)" value={search} onChange={(e) => setSearch(e.target.value)} className="rounded-lg border border-slate-300 p-3 text-base" aria-label="Search students" />
      <div className="flex flex-wrap gap-2">
        {allGroups.map((g) => (
          <button key={g.id || 'none'} onClick={() => setParams({ class: g.id || 'all' })} aria-pressed={!searching && selected === g.id}
            className={`rounded-full border px-3 py-1.5 text-sm font-bold ${!searching && selected === g.id ? 'border-brand bg-brand text-white' : 'border-slate-300 bg-white text-slate-700'}`}>{g.name} ({g.rows.length})</button>
        ))}
        <button onClick={() => setParams({ class: 'all' })} aria-pressed={!searching && selected === 'all'}
          className={`rounded-full border px-3 py-1.5 text-sm font-bold ${!searching && selected === 'all' ? 'border-brand bg-brand text-white' : 'border-slate-300 bg-white text-slate-700'}`}>All classes ({whole.students})</button>
      </div>
      <p className="text-sm text-slate-600">
        {loading ? 'Loading…' : `${whole.students} students: ${whole.boys} boys, ${whole.girls} girls${whole.noGender ? `, ${whole.noGender} gender not entered` : ''}${whole.noDob ? ` · ${whole.noDob} without a date of birth` : ''}.`}
        {searching && ` ${matched.length} match${matched.length === 1 ? '' : 'es'}.`}
      </p>

      {visible.map((g) => {
        const t = sheetTotals(g.rows)
        return (
          <section key={g.id || 'none'} className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-3">
              <h2 className="text-lg font-bold text-slate-900">{g.name}</h2>
              <p className="text-sm text-slate-600">{t.students} students · {t.boys} boys · {t.girls} girls{t.noGender ? ` · ${t.noGender} not entered` : ''}</p>
            </div>
            {g.rows.length === 0 ? <p className="p-4 text-sm text-slate-600">No students in this class yet.</p> : (
              <div className="mt-2 max-h-[70vh] overflow-auto">
                <table className="w-full border-collapse">
                  <thead className="sticky top-0 z-10">
                    <tr>
                      <th className={th}>#</th><th className={th}>Name</th><th className={th}>Gender</th><th className={th}>Date of birth</th><th className={th}>Locality</th>
                      <th className={th}>Guardian</th><th className={th}>Phone</th><th className={th}>Class</th><th className={th}>Fee status</th>
                      <th className={`${th} text-right`}>Term fees</th><th className={`${th} text-right`}>Paid</th><th className={`${th} text-right`}>Balance</th><th className={th}>Admission no.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {g.rows.map((r, i) => (
                      <tr key={r.id} className="border-b border-slate-100 odd:bg-white even:bg-slate-50/60">
                        <td className="px-2 py-1 text-xs text-slate-500">{i + 1}</td>
                        <td className="px-1 py-0.5"><TextCell label={`Name of ${r.full_name}`} value={r.full_name} disabled={!isAdmin} width="11rem" onCommit={(v) => save(r, 'full_name', v)} /></td>
                        <td className="px-1 py-0.5">
                          <select aria-label={`Gender of ${r.full_name}`} disabled={!isAdmin} value={r.gender ?? ''} onChange={(e) => save(r, 'gender', e.target.value)} className={`${sel} ${!r.gender ? 'border-amber-400 bg-amber-50' : ''}`}>
                            <option value="">–</option><option value="male">Male</option><option value="female">Female</option>
                          </select>
                        </td>
                        <td className="px-1 py-0.5"><TextCell type="date" label={`Date of birth of ${r.full_name}`} value={r.date_of_birth ?? ''} disabled={!isAdmin} width="8.5rem" onCommit={(v) => save(r, 'date_of_birth', v)} /></td>
                        <td className="px-1 py-0.5"><TextCell label={`Locality of ${r.full_name}`} value={r.locality ?? ''} disabled={!isAdmin} width="8rem" onCommit={(v) => save(r, 'locality', v)} /></td>
                        <td className="px-1 py-0.5"><TextCell label={`Guardian of ${r.full_name}`} value={r.guardian_name ?? ''} disabled={!isAdmin} width="9rem" onCommit={(v) => save(r, 'guardian_name', v)} /></td>
                        <td className="px-1 py-0.5"><TextCell type="tel" label={`Phone of ${r.full_name}`} value={r.guardian_phone ?? ''} disabled={!isAdmin} width="7.5rem" onCommit={(v) => save(r, 'guardian_phone', v)} /></td>
                        <td className="px-1 py-0.5">
                          <select aria-label={`Class of ${r.full_name}`} disabled={!isAdmin} value={r.class_id ?? ''} onChange={(e) => save(r, 'class_id', e.target.value)} className={sel}>
                            {!r.class_id && <option value="">No class</option>}
                            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                          </select>
                        </td>
                        <td className="px-1 py-0.5">
                          <select aria-label={`Fee status of ${r.full_name}`} disabled={!isAdmin} value={r.fee_status} onChange={(e) => save(r, 'fee_status', e.target.value)} className={sel}>
                            <option value="full">Full</option><option value="half">Partial scholar</option><option value="scholar">Scholar</option>
                          </select>
                        </td>
                        <td className="whitespace-nowrap px-2 py-1 text-right text-sm">{formatMoney(r.owed)}</td>
                        <td className="whitespace-nowrap px-2 py-1 text-right text-sm">{formatMoney(r.paid)}</td>
                        <td className={`whitespace-nowrap px-2 py-1 text-right text-sm font-bold ${r.balance > 0.004 ? 'text-red-700' : 'text-green-800'}`}>{formatMoney(r.balance)}</td>
                        <td className="px-1 py-0.5"><TextCell label={`Admission number of ${r.full_name}`} value={r.admission_no} disabled={!isAdmin} width="8rem" onCommit={(v) => save(r, 'admission_no', v)} /></td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-100 font-bold">
                      <td colSpan={9} className="px-2 py-2 text-sm">{g.name} total</td>
                      <td className="px-2 py-2 text-right text-sm">{formatMoney(t.owed)}</td><td className="px-2 py-2 text-right text-sm">{formatMoney(t.paid)}</td><td className="px-2 py-2 text-right text-sm">{formatMoney(t.balance)}</td><td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </section>
        )
      })}
      {!loading && visible.length === 0 && <p className="rounded-xl border border-slate-200 bg-white p-4 text-slate-600">{searching ? 'No student matches this search.' : 'No students yet.'}</p>}
      <p className="text-sm text-slate-600">To record a payment or see receipts use <Link to="/fees" className="font-bold underline">Fees</Link>. To add a student use <Link to="/students/new" className="font-bold underline">Add student</Link>.</p>
    </div>
  )
}
