import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ErrorNote, PageHeader } from '../components/ui'
import { useAuth } from '../features/auth/AuthProvider'
import { useSchool } from '../features/school/SchoolProvider'
import { fetchAll } from '../lib/backup'
import { friendlyError } from '../lib/errors'
import { countByFilter, FEE_FILTER_LABELS, filterOverview, isOwing, overviewTotals, type FeeFilter, type OverviewRow } from '../lib/fee-overview'
import { FEE_STATUS_LABELS as STATUS_OPTIONS, formatMoney, type FeeStatus } from '../lib/fees'
import { supabase } from '../lib/supabase'

const input = 'rounded-lg border border-slate-300 p-3 text-base'

export default function StudentFees() {
  const { state } = useAuth()
  const { currentTerm } = useSchool()
  const isAdmin = state.status === 'ready' && state.profile.role === 'admin'
  const [rows, setRows] = useState<OverviewRow[]>([])
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([])
  const [search, setSearch] = useState('')
  const [classId, setClassId] = useState('')
  const [filter, setFilter] = useState<FeeFilter>('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(async () => {
    if (!currentTerm) return setLoading(false)
    try {
      const [stu, cls, bal] = await Promise.all([
        fetchAll((from, to) => supabase!.from('students').select('id, admission_no, full_name, class_id, guardian_name, guardian_phone, fee_status').eq('status', 'active').order('full_name').range(from, to)),
        supabase!.from('classes').select('id, name').order('level_order'),
        supabase!.rpc('fee_balances', { p_term: currentTerm.id, p_class: null }),
      ])
      if (cls.error || bal.error) throw new Error('load')
      const by = new Map(((bal.data ?? []) as Record<string, unknown>[]).map((b) => [String(b.student_id), b]))
      setClasses(cls.data ?? [])
      setRows((stu as Omit<OverviewRow, 'owed' | 'paid' | 'balance'>[]).map((s) => {
        const b = by.get(s.id)
        return { ...s, fee_status: s.fee_status ?? 'full', owed: Number(b?.owed ?? 0), paid: Number(b?.paid ?? 0), balance: Number(b?.balance ?? 0) }
      }))
      setError(false)
    } catch { setError(true) } finally { setLoading(false) }
  }, [currentTerm])
  useEffect(() => { load() }, [load])

  const className = useCallback((id: string | null) => classes.find((c) => c.id === id)?.name ?? '', [classes])
  const shown = useMemo(() => filterOverview(rows, { search, classId, filter }, className), [rows, search, classId, filter, className])
  const counts = useMemo(() => countByFilter(rows), [rows])
  const totals = useMemo(() => overviewTotals(shown), [shown])

  async function setStatus(r: OverviewRow, status: FeeStatus) {
    const { error: e } = await supabase!.from('students').update({ fee_status: status }).eq('id', r.id)
    setMsg(e ? { ok: false, text: friendlyError(e, 'The fee status could not be saved.') } : { ok: true, text: `${r.full_name} is now ${STATUS_OPTIONS[status].toLowerCase()}.` })
    load()
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="All students and fees" subtitle={currentTerm ? `Fee position for ${currentTerm.name}. Search, filter and correct a student's fee status.` : 'No current term is set.'} />
      <ErrorNote show={error} />
      {msg && <p className={`rounded-xl p-4 text-sm ${msg.ok ? 'bg-green-100 text-green-900' : 'bg-red-100 text-red-800'}`} role="status">{msg.text}</p>}
      <input type="search" placeholder="Search name, admission no., guardian, phone, class, or type scholar / partial / owing" value={search} onChange={(e) => setSearch(e.target.value)} className={input} aria-label="Search students" />
      <div className="flex flex-wrap gap-2">
        {(Object.keys(FEE_FILTER_LABELS) as FeeFilter[]).map((f) => (
          <button key={f} onClick={() => setFilter(f)} aria-pressed={filter === f}
            className={`rounded-full border px-4 py-2 text-sm font-bold ${filter === f ? 'border-brand bg-brand text-white' : 'border-slate-300 bg-white text-slate-700'}`}>
            {FEE_FILTER_LABELS[f]} ({counts[f]})
          </button>
        ))}
        <select value={classId} onChange={(e) => setClassId(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" aria-label="Class">
          <option value="">All classes</option>
          {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm"><p className="text-xs text-slate-600">Expected</p><p className="font-bold">{formatMoney(totals.expected)}</p></div>
        <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm"><p className="text-xs text-slate-600">Collected</p><p className="font-bold">{formatMoney(totals.collected)}</p></div>
        <div className="rounded-xl bg-amber-100 p-3 shadow-sm"><p className="text-xs text-slate-600">Still owed</p><p className="font-bold">{formatMoney(totals.outstanding)}</p></div>
      </div>
      <p className="text-sm font-bold text-slate-500">{loading ? 'Loading…' : `${shown.length} of ${rows.length} students shown`}{!isAdmin && ' · only the Admin can change a fee status'}</p>
      <ul className="flex flex-col gap-2">
        {shown.map((r) => (
          <li key={r.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <Link to={`/students/${r.id}`} className="font-bold text-slate-900 underline-offset-2 hover:underline">{r.full_name}</Link>
                <p className="text-sm text-slate-600">{className(r.class_id) || 'No class'} · {r.admission_no}{r.guardian_name ? ` · ${r.guardian_name}` : ''}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                {r.fee_status === 'scholar' && <span className="rounded-full bg-purple-100 px-3 py-1 text-purple-800">Scholar</span>}
                {r.fee_status === 'half' && <span className="rounded-full bg-indigo-100 px-3 py-1 text-indigo-800">Partial scholar</span>}
                {isOwing(r) ? <span className="rounded-full bg-red-100 px-3 py-1 text-red-800">Owing {formatMoney(r.balance)}</span>
                  : r.owed > 0 ? <span className="rounded-full bg-green-100 px-3 py-1 text-green-800">Paid up</span> : null}
              </div>
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-slate-600">Term fees {formatMoney(r.owed)} · Paid {formatMoney(r.paid)} · <Link to={`/fees?student=${r.id}`} className="font-bold underline">Open in Fees</Link></span>
              <label className="flex items-center gap-2 text-slate-600">Fee status
                <select value={r.fee_status} disabled={!isAdmin} onChange={(e) => setStatus(r, e.target.value as FeeStatus)} className="rounded-lg border border-slate-300 px-2 py-2 text-sm disabled:bg-slate-100" aria-label={`Fee status for ${r.full_name}`}>
                  {(Object.keys(STATUS_OPTIONS) as FeeStatus[]).map((s) => <option key={s} value={s}>{STATUS_OPTIONS[s]}</option>)}
                </select>
              </label>
            </div>
          </li>
        ))}
      </ul>
      {!loading && shown.length === 0 && <p className="rounded-xl border border-slate-200 bg-white p-4 text-slate-600">No students match.</p>}
    </div>
  )
}
