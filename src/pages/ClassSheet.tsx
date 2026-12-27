import writeXlsxFile from 'write-excel-file/browser'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ErrorNote, PageHeader } from '../components/ui'
import { STATUS_LABELS } from '../lib/students'
import { formatDate } from '../lib/terms'
import { useAuth } from '../features/auth/AuthProvider'
import { useSchool } from '../features/school/SchoolProvider'
import { fetchAll } from '../lib/backup'
import { ageYears, asShow, exportRows, formatDob, FEE_STATUS_NAMES, rowComparator, buildRemoval, buildRestore, countShows, groupByClass, matchesShow, matchesSheetSearch, parseCell, parsePasted, PASTE_FIELDS, REMOVE_KINDS, SHOW_KEYS, SHOW_LABELS, sheetTotals, type RemoveKind, type SortKey, type SortDir, type Show, type SheetField, type SheetRow } from '../lib/class-sheet'
import { friendlyError } from '../lib/errors'
import { checkStudentFee, formatMoney, parseAmount } from '../lib/fees'
import { supabase } from '../lib/supabase'

// A spreadsheet-style grid. Every editable cell is a real input with a visible border; the keyboard works like Excel:
// Enter / Down arrow = next row, Up arrow = previous row, Tab = next column. Cells copied from Excel can be pasted in.
const cellBox = 'h-9 w-full min-w-0 border-0 bg-transparent px-2 text-sm outline-none focus:bg-white focus:ring-2 focus:ring-inset focus:ring-brand disabled:text-slate-700'
const th = 'sticky top-0 z-20 whitespace-nowrap border border-slate-300 bg-slate-100 px-2 py-2 text-left text-xs font-bold uppercase tracking-wide text-slate-700'
const td = 'border border-slate-300 p-0'
const tdNum = 'whitespace-nowrap border border-slate-300 px-2 text-right text-sm tabular-nums'

function focusCell(root: HTMLElement | null, r: number, c: number) {
  const el = root?.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-cell="${r},${c}"]`)
  if (!el) return false
  el.focus()
  if (el instanceof HTMLInputElement) el.select()
  return true
}

function TextCell({ r, c, value, label, disabled, type = 'text', onCommit, onPaste, onMove }: {
  r: number; c: number; value: string; label: string; disabled: boolean; type?: 'text' | 'tel'
  onCommit: (raw: string) => Promise<boolean>; onPaste: (e: React.ClipboardEvent<HTMLInputElement>) => void; onMove: (dr: number, dc: number) => void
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
    <input data-cell={`${r},${c}`} type={type} aria-label={label} value={draft} disabled={disabled} autoComplete="off"
      onChange={(e) => { setDraft(e.target.value); setFailed(false) }} onBlur={commit} onPaste={onPaste} onFocus={(e) => e.target.select()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); onMove(e.shiftKey ? -1 : 1, 0) }
        else if (e.key === 'ArrowDown') { e.preventDefault(); onMove(1, 0) }
        else if (e.key === 'ArrowUp') { e.preventDefault(); onMove(-1, 0) }
        else if (e.key === 'Escape') { setDraft(last.current); setFailed(false) }
      }}
      className={`${cellBox} ${failed ? 'bg-red-100' : ''}`} />
  )
}

// Date of birth: a real date picker (a calendar on phones and computers), saved as soon as a full date is chosen.
// Dates copied from Excel can still be pasted in. Clearing the date leaves it blank.
function DateCell({ r, c, value, label, disabled, onCommit, onPaste, onMove }: {
  r: number; c: number; value: string; label: string; disabled: boolean
  onCommit: (iso: string) => Promise<boolean>; onPaste: (e: React.ClipboardEvent<HTMLInputElement>) => void; onMove: (dr: number, dc: number) => void
}) {
  const [draft, setDraft] = useState(value)
  const [failed, setFailed] = useState(false)
  const last = useRef(value)
  useEffect(() => { setDraft(value); last.current = value }, [value])
  async function change(v: string) {
    setDraft(v)
    if (v === last.current) return
    const ok = await onCommit(v)
    setFailed(!ok)
    if (ok) last.current = v
    else setDraft(last.current)
  }
  const today = new Date().toISOString().slice(0, 10)
  return (
    <input data-cell={`${r},${c}`} type="date" aria-label={label} value={draft} disabled={disabled} min="1990-01-01" max={today}
      onChange={(e) => change(e.target.value)} onPaste={onPaste}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onMove(e.shiftKey ? -1 : 1, 0) } }}
      className={`${cellBox} ${failed ? 'bg-red-100' : ''} ${!draft ? 'bg-amber-50' : ''}`} />
  )
}

// Asks why a student is being removed from (or put back on) the school list. Nothing is deleted: the reason goes into the student's history.
function ChangeDialog({ row, removing, className, onCancel, onConfirm }: {
  row: SheetRow; removing: boolean; className: string; onCancel: () => void; onConfirm: (f: { kind: RemoveKind; date: string; reason: string }) => Promise<string | null>
}) {
  const [f, setF] = useState<{ kind: RemoveKind; date: string; reason: string }>({ kind: 'left', date: new Date().toISOString().slice(0, 10), reason: '' })
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const field = 'rounded-lg border border-slate-300 p-3 text-base'
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label={removing ? 'Remove student' : 'Restore student'}>
      <form className="flex w-full max-w-md flex-col gap-3 rounded-2xl bg-white p-5 shadow-xl" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setErr(await onConfirm(f)); setBusy(false) }}>
        <h2 className="text-lg font-bold text-slate-900">{removing ? 'Remove from the school list' : 'Restore to the school list'}</h2>
        <p className="text-sm text-slate-700"><strong>{row.full_name}</strong>{className ? `, ${className}` : ''}.{' '}
          {removing
            ? `They disappear from the class lists, counts, attendance and fee totals${row.balance > 0.004 ? ` (they owe GH₵ ${row.balance.toFixed(2)}, which stays on record)` : ''}. Nothing is deleted, and you can restore them any time.`
            : 'They come back into their class, and into the counts and fee totals. The withdrawal stays in their history.'}</p>
        {removing && (
          <label className="flex flex-col gap-1 text-sm font-semibold text-slate-700">What happened?
            <select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as RemoveKind })} className={field}>
              {(Object.keys(REMOVE_KINDS) as RemoveKind[]).map((k) => <option key={k} value={k}>{REMOVE_KINDS[k].label}</option>)}
            </select>
          </label>
        )}
        <label className="flex flex-col gap-1 text-sm font-semibold text-slate-700">Date
          <input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} className={field} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold text-slate-700">Reason (required)
          <input autoFocus value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder={removing ? REMOVE_KINDS[f.kind].hint : 'For example: removed by mistake'} className={field} />
        </label>
        {err && <p className="rounded-lg bg-red-100 p-3 text-sm text-red-800" role="alert">{err}</p>}
        <div className="flex gap-2">
          <button disabled={busy} className={`flex-1 rounded-lg p-3 font-bold text-white disabled:opacity-60 ${removing ? 'bg-red-700' : 'bg-green-700'}`}>{removing ? 'Remove student' : 'Restore student'}</button>
          <button type="button" onClick={onCancel} className="rounded-lg border border-slate-300 px-4 font-medium">Cancel</button>
        </div>
      </form>
    </div>
  )
}

export default function ClassSheet() {
  const { state } = useAuth()
  const { currentTerm, schoolName } = useSchool()
  const isAdmin = state.status === 'ready' && state.profile.role === 'admin'
  const [params, setParams] = useSearchParams()
  const [rows, setRows] = useState<SheetRow[]>([])
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([])
  const [search, setSearch] = useState(params.get('q') ?? '')
  const [status, setStatus] = useState('active')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [active, setActive] = useState(-1)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [leaving, setLeaving] = useState<Map<string, { moved_on: string; reason: string | null; movement: string }>>(new Map())
  const [dialog, setDialog] = useState<SheetRow | null>(null)
  const [sortKey, setSortKey] = useState<SortKey>('name')
  const [sortDir, setSortDir] = useState<SortDir>('asc')
  const [grouped, setGrouped] = useState(true)
  const [printKind, setPrintKind] = useState<'list' | 'fees'>('list')
  const grid = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    try {
      const [stu, cls, bal, own] = await Promise.all([
        fetchAll((from, to) => supabase!.from('students').select('id, admission_no, full_name, class_id, gender, date_of_birth, locality, guardian_name, guardian_phone, fee_status').match(status === 'all' ? {} : { status }).order('full_name').range(from, to)),
        supabase!.from('classes').select('id, name').order('level_order'),
        currentTerm ? supabase!.rpc('fee_balances', { p_term: currentTerm.id, p_class: null }) : Promise.resolve({ data: [], error: null }),
        currentTerm ? supabase!.from('student_term_fees').select('student_id').eq('term_id', currentTerm.id) : Promise.resolve({ data: [], error: null }),
      ])
      if (cls.error || bal.error || own.error) throw new Error('load')
      const custom = new Set(((own.data ?? []) as { student_id: string }[]).map((x) => x.student_id))
      const by = new Map(((bal.data ?? []) as Record<string, unknown>[]).map((b) => [String(b.student_id), b]))
      setClasses(cls.data ?? [])
      setRows((stu as Omit<SheetRow, 'owed' | 'paid' | 'balance'>[]).map((s) => {
        const b = by.get(s.id)
        return { ...s, fee_status: s.fee_status ?? 'full', owed: Number(b?.owed ?? 0), paid: Number(b?.paid ?? 0), balance: Number(b?.balance ?? 0), custom: custom.has(s.id) }
      }))
      if (status !== 'active') {
        const mv = await supabase!.from('student_movements').select('student_id, movement, moved_on, reason').in('movement', ['withdrawn', 'transfer_out', 'graduated']).order('created_at')
        const m = new Map<string, { moved_on: string; reason: string | null; movement: string }>()
        for (const x of (mv.data ?? []) as { student_id: string; movement: string; moved_on: string; reason: string | null }[]) m.set(x.student_id, x) // the latest one wins
        setLeaving(m)
      }
      setError(false)
    } catch { setError(true) } finally { setLoading(false) }
  }, [currentTerm, status])
  useEffect(() => { load() }, [load])

  const show: Show = asShow(params.get('show'))
  const filtering = show !== 'all'
  const shows = useMemo(() => countShows(rows), [rows])
  const searching = search.trim() !== '' || filtering // a search or a filter looks across every class
  const allGroups = useMemo(() => groupByClass(rows, classes), [rows, classes])
  const wanted = params.get('class') ?? ''
  const selected = wanted === 'all' ? 'all' : allGroups.find((g) => g.id === wanted)?.id ?? allGroups.find((g) => g.rows.length > 0)?.id ?? 'all'
  const cmp = useMemo(() => rowComparator(sortKey, sortDir), [sortKey, sortDir])
  const groups = useMemo(() => {
    let g = groupByClass(searching ? rows.filter((r) => matchesShow(r, show) && matchesSheetSearch(r, search)) : rows, classes, cmp)
    if (searching) g = g.filter((x) => x.rows.length > 0)
    else g = selected === 'all' ? g.filter((x) => x.rows.length > 0) : g.filter((x) => x.id === selected)
    if (!grouped) { // one list across the classes, in the chosen order
      const all = g.flatMap((x) => x.rows).sort(cmp)
      return all.length ? [{ id: '', name: 'All students', rows: all }] : []
    }
    return g
  }, [rows, classes, search, searching, selected, show, cmp, grouped])
  const flat = useMemo(() => groups.flatMap((g) => g.rows), [groups]) // the rows in the order they appear, for the keyboard and paste
  const index = useMemo(() => new Map(flat.map((r, i) => [r.id, i])), [flat])
  const whole = useMemo(() => sheetTotals(rows), [rows])
  const shownTotals = useMemo(() => sheetTotals(flat), [flat])

  // Saves one cell. Returns an error in plain words, or null when it worked.
  async function saveQuiet(r: SheetRow, field: SheetField, raw: string): Promise<string | null> {
    const c = parseCell(field, raw)
    if (!c.ok) return c.error
    const { error: e } = field === 'class_id'
      ? await supabase!.rpc('change_class', { p_student: r.id, p_class: c.value })
      : await supabase!.from('students').update({ [field]: c.value }).eq('id', r.id)
    if (e) return e.code === '23505' ? 'another student already has this admission number.' : friendlyError(e, 'could not be saved.')
    setRows((all) => all.map((x) => (x.id === r.id ? { ...x, [field]: c.value } : x)))
    return null
  }
  async function save(r: SheetRow, field: SheetField, raw: string): Promise<boolean> {
    const err = await saveQuiet(r, field, raw)
    setMsg(err ? { ok: false, text: `${r.full_name}: ${err}` } : null)
    if (!err && (field === 'fee_status' || field === 'class_id')) load() // fees follow the fee status and the class
    return !err
  }

  // Saves the fee typed for one student for the current term. Blank goes back to the normal class fee.
  async function saveFee(r: SheetRow, raw: string): Promise<boolean> {
    if (!currentTerm) { setMsg({ ok: false, text: 'There is no current term, so a term fee cannot be set. Set the term first (Set up).' }); return false }
    const c = checkStudentFee(raw)
    if (!c.ok) { setMsg({ ok: false, text: `${r.full_name}: ${c.error}` }); return false }
    const { error: e } = c.amount === null
      ? await supabase!.from('student_term_fees').delete().eq('student_id', r.id).eq('term_id', currentTerm.id)
      : await supabase!.from('student_term_fees').upsert({ student_id: r.id, term_id: currentTerm.id, amount: c.amount }, { onConflict: 'student_id,term_id' })
    if (e) { setMsg({ ok: false, text: `${r.full_name}: ${friendlyError(e, 'the fee could not be saved.')}` }); return false }
    setMsg(null)
    await load()
    return true
  }

  // The Admin types the total paid for this term. The difference becomes a normal receipt, or older receipts are
  // corrected, so there is always a record. Staff cannot change it.
  async function savePaid(r: SheetRow, raw: string): Promise<boolean> {
    if (!currentTerm) { setMsg({ ok: false, text: 'There is no current term, so a payment cannot be changed. Set the term first (Set up).' }); return false }
    const text = raw.trim() === '' ? '0' : raw
    const n = parseAmount(text)
    if (n === null) { setMsg({ ok: false, text: `${r.full_name}: type the amount paid in cedis, for example 150 or 150.50.` }); return false }
    if (n < r.paid - 0.004 && !window.confirm(`${r.full_name}: this lowers the amount paid from ${formatMoney(r.paid)} to ${formatMoney(n)}. The latest receipts are voided or corrected and the old amounts stay in the history. Continue?`)) return false
    if (n > r.owed + 0.004 && !window.confirm(`${formatMoney(n)} is more than the term fees of ${formatMoney(r.owed)}. Save it anyway?`)) return false
    const { error: e } = await supabase!.rpc('set_term_paid', { p_student: r.id, p_term: currentTerm.id, p_total: n })
    if (e) { setMsg({ ok: false, text: `${r.full_name}: ${friendlyError(e, 'the payment could not be saved.')}` }); return false }
    setMsg(null)
    await load()
    return true
  }

  // Cells copied from Excel (one or many rows and columns) fill the sheet from the clicked cell, going down and to the right.
  async function paste(e: React.ClipboardEvent<HTMLInputElement>, r: number, c: number) {
    const cells = parsePasted(e.clipboardData.getData('text'))
    if (!cells) return
    e.preventDefault()
    const jobs: { row: SheetRow; field: SheetField; value: string }[] = []
    cells.forEach((line, i) => line.forEach((value, j) => {
      const row = flat[r + i]; const field = PASTE_FIELDS[c + j]
      if (row && field) jobs.push({ row, field, value })
    }))
    if (jobs.length === 0) return
    if (jobs.length > 1 && !window.confirm(`Paste ${jobs.length} cells into the sheet, starting at ${flat[r].full_name}?`)) return
    let done = 0; const problems: string[] = []
    for (const j of jobs) {
      const err = await saveQuiet(j.row, j.field, j.value)
      if (err) problems.push(`${j.row.full_name}: ${err}`)
      else done++
    }
    setMsg(problems.length ? { ok: false, text: `${done} cells pasted, ${problems.length} refused. First problem: ${problems[0]}` } : null)
  }

  const isActive = status === 'active'
  const tail = 3 + (isActive ? 0 : 2)
  async function confirmChange(r: SheetRow, f: { kind: RemoveKind; date: string; reason: string }) {
    const c = isActive ? buildRemoval(f.kind, f.date, f.reason) : buildRestore(f.date, f.reason)
    if (!c.ok) return c.error
    const movement = 'movement' in c.value ? c.value.movement : 'reinstated'
    const { error: e } = await supabase!.rpc('record_movement', { p_student: r.id, p_movement: movement, p_moved_on: c.value.moved_on, p_reason: c.value.reason })
    if (e) return friendlyError(e, 'Could not save.')
    setDialog(null)
    setMsg({ ok: true, text: isActive ? `${r.full_name} removed from the school list. Choose "${STATUS_LABELS[movement === 'transfer_out' ? 'transferred_out' : 'withdrawn']}" in the picker above to see them, and restore them if needed.` : `${r.full_name} restored to the school list.` })
    await load()
    return null
  }

  const names = useMemo(() => new Map(classes.map((c) => [c.id, c.name])), [classes])
  const today = new Date().toISOString().slice(0, 10)
  const sortBy = (k: SortKey) => { if (k === sortKey) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc')); else { setSortKey(k); setSortDir(k === 'owed' || k === 'paid' || k === 'balance' ? 'desc' : 'asc') } }
  const SortTh = ({ k, label, cls }: { k: SortKey; label: string; cls: string }) => (
    <th className={cls} aria-sort={sortKey === k ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => sortBy(k)} title={`Sort by ${label.toLowerCase()}`} className="inline-flex items-center gap-1 font-bold uppercase tracking-wide hover:text-brand">
        {label}<span aria-hidden className={sortKey === k ? 'text-brand' : 'text-slate-400'}>{sortKey === k ? (sortDir === 'asc' ? '▲' : '▼') : '↕'}</span>
      </button>
    </th>
  )
  const filterLabel = [selected === 'all' || searching ? 'All classes' : names.get(selected) ?? '', show !== 'all' ? SHOW_LABELS[show] : '', search.trim() ? `search “${search.trim()}”` : ''].filter(Boolean).join(' · ')
  function print(kind: 'list' | 'fees') {
    setPrintKind(kind)
    setTimeout(() => window.print(), 60) // let the printed list draw first
  }
  async function downloadExcel() {
    const table = exportRows(groups, today)
    const sheet = table.map((r, i) => r.map((v) => (i === 0 ? { value: v, fontWeight: 'bold' as const } : { value: v })))
    await writeXlsxFile(sheet as never, { sheet: 'Students', columns: [{ width: 12 }, { width: 5 }, { width: 28 }, { width: 8 }, { width: 13 }, { width: 6 }, { width: 16 }, { width: 22 }, { width: 14 }, { width: 15 }, { width: 14 }, { width: 11 }, { width: 13 }, { width: 18 }] } as never).toFile(`Alemiya-Academy-students-${today}.xlsx`)
  }
  const move = (r: number, c: number) => (dr: number, dc: number) => { focusCell(grid.current, r + dr, c + dc) }
  const pick = (id: string) => setParams({ class: id })
  const setShow = (k: Show) => setParams(k === 'all' ? { class: 'all' } : { class: 'all', show: k })
  const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-sm font-bold ${on ? 'border-brand bg-brand text-white' : 'border-slate-300 bg-white text-slate-700'}`

  return (
    <>
    <div className="flex flex-col gap-3 print:hidden">
      <PageHeader title="Students" subtitle={isAdmin ? 'Like Excel: click a cell and type (dates of birth open a calendar). Enter or the arrows move between rows, Tab moves across. You can paste cells copied from Excel. Everything saves as you go.' : 'Every student, class by class. Only the Admin can edit this sheet.'} />
      <ErrorNote show={error} />
      {msg && <p className={`sticky top-2 z-30 rounded-xl p-3 text-sm shadow ${msg.ok ? 'bg-green-100 text-green-900' : 'bg-red-100 text-red-800'}`} role="status">{msg.text}</p>}
      <div className="flex flex-wrap gap-2">
        <Link to="/students/new" className="rounded-lg bg-brand px-4 py-2.5 text-sm font-bold text-white">Add student</Link>
        {isAdmin && <Link to="/students/import" className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold">Import from Excel</Link>}
        {isAdmin && <Link to="/students/check" className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold">Data check</Link>}
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" aria-label="Which students">
          <option value="active">Current students</option>
          {Object.entries(STATUS_LABELS).filter(([k]) => k !== 'active').map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          <option value="all">Everyone ever enrolled</option>
        </select>
        <button type="button" onClick={() => print('list')} className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold">Print class list</button>
        <button type="button" onClick={() => print('fees')} className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold">Print fees list</button>
        <button type="button" onClick={() => downloadExcel()} className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold">Download Excel</button>
        <label className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700"><input type="checkbox" checked={grouped} onChange={(e) => setGrouped(e.target.checked)} className="h-4 w-4" /> Group by class</label>
      </div>
      <input type="search" placeholder="Search name, admission number, locality, guardian or phone (all classes)" value={search} onChange={(e) => setSearch(e.target.value)} className="rounded-lg border border-slate-300 p-3 text-base" aria-label="Search students" />
      <div className="flex flex-wrap gap-2">
        {allGroups.map((g) => <button key={g.id || 'none'} onClick={() => pick(g.id || 'all')} aria-pressed={!searching && selected === g.id} className={chip(!searching && selected === g.id)}>{g.name} ({g.rows.length})</button>)}
        <button onClick={() => pick('all')} aria-pressed={!searching && selected === 'all'} className={chip(!searching && selected === 'all')}>All classes ({whole.students})</button>
      </div>
      <div className="flex flex-wrap gap-2" aria-label="Show only">
        <span className="self-center text-xs font-bold uppercase tracking-wide text-slate-500">Show</span>
        {SHOW_KEYS.filter((k) => k === 'all' || k === show || shows[k] > 0).map((k) => (
          <button key={k} onClick={() => setShow(k)} aria-pressed={show === k} className={`rounded-full border px-3 py-1 text-xs font-bold ${show === k ? 'border-sky-700 bg-sky-700 text-white' : 'border-slate-300 bg-white text-slate-700'}`}>{SHOW_LABELS[k]}{k === 'all' ? '' : ` (${shows[k]})`}</button>
        ))}
      </div>
      <p className="text-sm text-slate-600">
        {loading ? 'Loading…' : `${shownTotals.students} shown · ${shownTotals.boys} boys, ${shownTotals.girls} girls${shownTotals.noGender ? `, ${shownTotals.noGender} gender not entered` : ''}${shownTotals.noDob ? ` · ${shownTotals.noDob} without a date of birth` : ''}`}
      </p>

      <div ref={grid} className="max-h-[75vh] overflow-auto rounded-lg border border-slate-300 bg-white shadow-sm">
        <table className="w-full border-collapse text-sm" aria-label="Students by class">
          <thead>
            <tr>
              <th className={`${th} left-0 z-30 w-10`}>#</th>
              <SortTh k="name" label="Full name" cls={`${th} left-10 z-30 min-w-[13rem]`} />
              <SortTh k="gender" label="Gender" cls={`${th} min-w-[6rem]`} />
              <SortTh k="dob" label="Date of birth" cls={`${th} min-w-[10rem]`} />
              <th className={`${th} w-14`} title="Age in years, worked out from the date of birth">Age</th>
              <SortTh k="locality" label="Locality" cls={`${th} min-w-[9rem]`} />
              <SortTh k="guardian" label="Guardian" cls={`${th} min-w-[10rem]`} />
              <th className={`${th} min-w-[8rem]`}>Phone</th>
              <th className={`${th} min-w-[7rem]`}>Class</th>
              <SortTh k="fee_status" label="Fee status" cls={`${th} min-w-[9rem]`} />
              <SortTh k="owed" label="Term fees" cls={`${th} min-w-[7.5rem] text-right`} />
              <SortTh k="paid" label="Paid" cls={`${th} min-w-[7.5rem] text-right`} />
              <SortTh k="balance" label="Balance" cls={`${th} text-right`} />
              <SortTh k="admission_no" label="Admission no." cls={`${th} min-w-[8rem]`} />
              {!isActive && <th className={`${th} min-w-[7rem]`}>Left on</th>}
              {!isActive && <th className={`${th} min-w-[14rem]`}>Reason</th>}
              <th className={th}>Record</th>
              {isAdmin && <th className={th}>{isActive ? 'Remove' : 'Restore'}</th>}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => {
              const t = sheetTotals(g.rows)
              return [
                <tr key={`h-${g.id || 'none'}`} className="bg-sky-50">
                  <td colSpan={10} className="sticky left-0 border border-slate-300 px-3 py-1.5 font-bold text-slate-900">
                    {g.name} <span className="font-normal text-slate-600">· {t.students} students · {t.boys} boys · {t.girls} girls{t.noGender ? ` · ${t.noGender} not entered` : ''}</span>
                  </td>
                  <td className={`${tdNum} font-bold`}>{formatMoney(t.owed)}</td><td className={`${tdNum} font-bold`}>{formatMoney(t.paid)}</td><td className={`${tdNum} font-bold`}>{formatMoney(t.balance)}</td>
                  <td className="border border-slate-300" colSpan={tail - (isAdmin ? 0 : 1) - 1}>{g.id && isAdmin && <Link to="/setup/classes" className="px-2 text-xs font-bold text-brand hover:underline">Class settings</Link>}</td>
                </tr>,
                ...g.rows.map((r, n) => {
                  const ri = index.get(r.id) ?? 0
                  const on = active === ri
                  const bg = on ? 'bg-amber-50' : 'bg-white'
                  return (
                    <tr key={r.id} onFocusCapture={() => setActive(ri)} className={on ? 'bg-amber-50' : ''}>
                      <td className={`sticky left-0 z-10 w-10 border border-slate-300 px-1 text-center text-xs text-slate-500 ${on ? 'bg-amber-100 font-bold' : 'bg-slate-50'}`}>{n + 1}</td>
                      <td className={`${td} sticky left-10 z-10 ${bg}`}><TextCell r={ri} c={0} label={`Full name of ${r.full_name}`} value={r.full_name} disabled={!isAdmin} onCommit={(v) => save(r, 'full_name', v)} onPaste={(e) => paste(e, ri, 0)} onMove={move(ri, 0)} /></td>
                      <td className={td}>
                        <select data-cell={`${ri},1`} aria-label={`Gender of ${r.full_name}`} disabled={!isAdmin} value={r.gender ?? ''} onChange={(e) => save(r, 'gender', e.target.value)} className={`${cellBox} ${!r.gender ? 'bg-amber-100' : ''}`}>
                          <option value="">–</option><option value="male">Male</option><option value="female">Female</option>
                        </select>
                      </td>
                      <td className={td}><DateCell r={ri} c={2} label={`Date of birth of ${r.full_name}`} value={r.date_of_birth ?? ''} disabled={!isAdmin} onCommit={(v) => save(r, 'date_of_birth', v)} onPaste={(e) => paste(e, ri, 2)} onMove={move(ri, 2)} /></td>
                      <td className="border border-slate-300 px-2 text-center text-sm tabular-nums text-slate-700">{ageYears(r.date_of_birth, today) ?? ''}</td>
                      <td className={td}><TextCell r={ri} c={3} label={`Locality of ${r.full_name}`} value={r.locality ?? ''} disabled={!isAdmin} onCommit={(v) => save(r, 'locality', v)} onPaste={(e) => paste(e, ri, 3)} onMove={move(ri, 3)} /></td>
                      <td className={td}><TextCell r={ri} c={4} label={`Guardian of ${r.full_name}`} value={r.guardian_name ?? ''} disabled={!isAdmin} onCommit={(v) => save(r, 'guardian_name', v)} onPaste={(e) => paste(e, ri, 4)} onMove={move(ri, 4)} /></td>
                      <td className={td}><TextCell r={ri} c={5} type="tel" label={`Phone of ${r.full_name}`} value={r.guardian_phone ?? ''} disabled={!isAdmin} onCommit={(v) => save(r, 'guardian_phone', v)} onPaste={(e) => paste(e, ri, 5)} onMove={move(ri, 5)} /></td>
                      <td className={td}>
                        <select data-cell={`${ri},6`} aria-label={`Class of ${r.full_name}`} disabled={!isAdmin} value={r.class_id ?? ''} onChange={(e) => save(r, 'class_id', e.target.value)} className={cellBox}>
                          {!r.class_id && <option value="">No class</option>}
                          {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                      </td>
                      <td className={td}>
                        <select data-cell={`${ri},7`} aria-label={`Fee status of ${r.full_name}`} disabled={!isAdmin} value={r.fee_status} onChange={(e) => save(r, 'fee_status', e.target.value)} className={`${cellBox} ${r.fee_status !== 'full' ? 'font-bold text-sky-900' : ''}`}>
                          <option value="full">Full</option><option value="half">Partial scholar</option><option value="scholar">Scholar</option>
                        </select>
                      </td>
                      <td className={`${td} ${r.custom ? 'bg-sky-50' : ''}`} title={r.custom ? 'A fee set for this student for this term. Clear the box to go back to the normal fee.' : 'The normal fee for this class and fee status. Type an amount to change it for this student, this term only.'}>
                        <TextCell r={ri} c={9} label={`Term fees of ${r.full_name}`} value={r.owed.toFixed(2)} disabled={!isAdmin || !currentTerm} onCommit={(v) => saveFee(r, v)} onPaste={() => {}} onMove={move(ri, 9)} />
                      </td>
                      <td className={td}>
                        <TextCell r={ri} c={10} label={`Paid by ${r.full_name}`} value={r.paid.toFixed(2)} disabled={!isAdmin || !currentTerm} onCommit={(v) => savePaid(r, v)} onPaste={() => {}} onMove={move(ri, 10)} />
                      </td>
                      <td className={`${tdNum} font-bold`}>
                        <Link to={`/fees?student=${r.id}`} title="Open this student's fees and receipts" className={`block py-2 hover:underline ${r.balance > 0.004 ? 'text-red-700' : 'text-green-800'}`}>{formatMoney(r.balance)}</Link>
                      </td>
                      <td className={td}><TextCell r={ri} c={8} label={`Admission number of ${r.full_name}`} value={r.admission_no} disabled={!isAdmin} onCommit={(v) => save(r, 'admission_no', v)} onPaste={(e) => paste(e, ri, 8)} onMove={move(ri, 8)} /></td>
                      <td className="whitespace-nowrap border border-slate-300 px-2 text-center"><Link to={`/students/${r.id}`} className="text-xs font-bold text-brand hover:underline">Open</Link></td>
                      {!isActive && <td className="whitespace-nowrap border border-slate-300 px-2 text-sm">{leaving.get(r.id) ? formatDate(leaving.get(r.id)!.moved_on) : ''}</td>}
                      {!isActive && <td className="border border-slate-300 px-2 text-sm">{leaving.get(r.id)?.reason ?? ''}</td>}
                      {isAdmin && <td className="border border-slate-300 px-2 text-center"><button onClick={() => setDialog(r)} className={`rounded border px-2 py-1 text-xs font-bold ${isActive ? 'border-red-300 text-red-700 hover:bg-red-50' : 'border-green-600 text-green-800 hover:bg-green-50'}`}>{isActive ? 'Remove' : 'Restore'}</button></td>}
                    </tr>
                  )
                }),
              ]
            })}
          </tbody>
          {flat.length > 0 && (
            <tfoot>
              <tr className="bg-slate-100 font-bold">
                <td colSpan={10} className="sticky left-0 border border-slate-300 px-3 py-2">Total shown ({shownTotals.students} students)</td>
                <td className={tdNum}>{formatMoney(shownTotals.owed)}</td><td className={tdNum}>{formatMoney(shownTotals.paid)}</td><td className={tdNum}>{formatMoney(shownTotals.balance)}</td>
                <td colSpan={tail - (isAdmin ? 0 : 1) - 1} className="border border-slate-300" />
              </tr>
            </tfoot>
          )}
        </table>
        {!loading && flat.length === 0 && <p className="p-4 text-slate-600">{searching ? 'No student matches this search.' : 'No students yet.'}</p>}
      </div>
      {dialog && <ChangeDialog row={dialog} removing={isActive} className={names.get(dialog.class_id ?? '') ?? ''} onCancel={() => setDialog(null)} onConfirm={(f) => confirmChange(dialog, f)} />}
      <p className="text-sm text-slate-600">
        <strong>Balance</strong> opens that student's fees and receipts, <strong>Open</strong> opens the full student record. To add a student use <Link to="/students/new" className="font-bold underline">Add student</Link>.
        <strong>Term fees</strong> are set automatically by class (pre-school and primary amounts are in School details). You can type a different amount for one student, or clear the box to go back to the normal fee (blue cells have a changed fee). <strong>Paid</strong> is editable too: type the total paid this term and the balance updates; the change is recorded as a receipt. Amber gender and date-of-birth cells are not entered yet. Click a date of birth to pick it from the calendar.
      </p>
    </div>

    <section className="hidden p-[12mm] text-[10pt] text-black print:block" aria-hidden>
      <h1 className="text-lg font-bold">{schoolName || 'Alemiya Academy'}</h1>
      <p className="font-bold">{printKind === 'list' ? 'Class list' : 'Fees list'}{currentTerm ? ` · ${currentTerm.name}, ${currentTerm.year_name}` : ''}</p>
      <p className="mb-3 text-[9pt]">{filterLabel} · {shownTotals.students} students · printed {formatDate(today)}</p>
      {groups.map((g, gi) => {
        const t = sheetTotals(g.rows)
        const cell = 'border border-black px-1.5 py-1'
        return (
          <div key={g.id || 'all'} className={gi > 0 ? 'break-before-page' : ''}>
            <h2 className="mb-1 mt-2 text-base font-bold">{g.name} <span className="text-[9pt] font-normal">· {t.students} students · {t.boys} boys · {t.girls} girls</span></h2>
            <table className="w-full border-collapse text-[9pt]">
              <thead>
                <tr className="bg-gray-200 text-left">
                  <th className={`${cell} w-8`}>No.</th><th className={cell}>Full name</th>
                  {printKind === 'list' ? <>
                    <th className={cell}>Gender</th><th className={cell}>Date of birth</th><th className={cell}>Age</th><th className={cell}>Guardian</th><th className={cell}>Phone</th><th className={cell}>Locality</th>
                  </> : <>
                    {!grouped || g.id === '' ? <th className={cell}>Class</th> : null}
                    <th className={cell}>Fee status</th><th className={`${cell} text-right`}>Term fees</th><th className={`${cell} text-right`}>Paid</th><th className={`${cell} text-right`}>Balance</th>
                  </>}
                </tr>
              </thead>
              <tbody>
                {g.rows.map((r, i) => (
                  <tr key={r.id} className="break-inside-avoid">
                    <td className={cell}>{i + 1}</td><td className={`${cell} font-semibold`}>{r.full_name}</td>
                    {printKind === 'list' ? <>
                      <td className={cell}>{r.gender === 'male' ? 'Male' : r.gender === 'female' ? 'Female' : ''}</td><td className={`${cell} whitespace-nowrap`}>{formatDob(r.date_of_birth)}</td><td className={cell}>{ageYears(r.date_of_birth, today) ?? ''}</td>
                      <td className={cell}>{r.guardian_name ?? ''}</td><td className={`${cell} whitespace-nowrap`}>{r.guardian_phone ?? ''}</td><td className={cell}>{r.locality ?? ''}</td>
                    </> : <>
                      {!grouped || g.id === '' ? <td className={cell}>{names.get(r.class_id ?? '') ?? ''}</td> : null}
                      <td className={cell}>{FEE_STATUS_NAMES[r.fee_status] ?? r.fee_status}</td><td className={`${cell} text-right`}>{formatMoney(r.owed)}</td><td className={`${cell} text-right`}>{formatMoney(r.paid)}</td><td className={`${cell} text-right font-bold`}>{formatMoney(r.balance)}</td>
                    </>}
                  </tr>
                ))}
                {printKind === 'fees' && (
                  <tr className="bg-gray-100 font-bold">
                    <td className={cell} colSpan={(!grouped || g.id === '') ? 4 : 3}>Total</td><td className={`${cell} text-right`}>{formatMoney(t.owed)}</td><td className={`${cell} text-right`}>{formatMoney(t.paid)}</td><td className={`${cell} text-right`}>{formatMoney(t.balance)}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )
      })}
    </section>
    </>
  )
}
