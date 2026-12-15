import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ErrorNote, PageHeader } from '../components/ui'
import { STATUS_LABELS } from '../lib/students'
import { useAuth } from '../features/auth/AuthProvider'
import { useSchool } from '../features/school/SchoolProvider'
import { fetchAll } from '../lib/backup'
import { asShow, countShows, formatDob, groupByClass, matchesShow, matchesSheetSearch, parseCell, parsePasted, PASTE_FIELDS, SHOW_KEYS, SHOW_LABELS, sheetTotals, type Show, type SheetField, type SheetRow } from '../lib/class-sheet'
import { friendlyError } from '../lib/errors'
import { formatMoney } from '../lib/fees'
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

export default function ClassSheet() {
  const { state } = useAuth()
  const { currentTerm } = useSchool()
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
  const grid = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    try {
      const [stu, cls, bal] = await Promise.all([
        fetchAll((from, to) => supabase!.from('students').select('id, admission_no, full_name, class_id, gender, date_of_birth, locality, guardian_name, guardian_phone, fee_status').match(status === 'all' ? {} : { status }).order('full_name').range(from, to)),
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
  }, [currentTerm, status])
  useEffect(() => { load() }, [load])

  const show: Show = asShow(params.get('show'))
  const filtering = show !== 'all'
  const shows = useMemo(() => countShows(rows), [rows])
  const searching = search.trim() !== '' || filtering // a search or a filter looks across every class
  const allGroups = useMemo(() => groupByClass(rows, classes), [rows, classes])
  const wanted = params.get('class') ?? ''
  const selected = wanted === 'all' ? 'all' : allGroups.find((g) => g.id === wanted)?.id ?? allGroups.find((g) => g.rows.length > 0)?.id ?? 'all'
  const groups = useMemo(() => {
    const g = groupByClass(searching ? rows.filter((r) => matchesShow(r, show) && matchesSheetSearch(r, search)) : rows, classes)
    if (searching) return g.filter((x) => x.rows.length > 0)
    return selected === 'all' ? g.filter((x) => x.rows.length > 0) : g.filter((x) => x.id === selected)
  }, [rows, classes, search, searching, selected, show])
  const flat = useMemo(() => groups.flatMap((g) => g.rows), [groups]) // the rows in the order they appear, for the keyboard and paste
  const index = useMemo(() => new Map(flat.map((r, i) => [r.id, i])), [flat])
  const whole = useMemo(() => sheetTotals(rows), [rows])
  const shownTotals = useMemo(() => sheetTotals(flat), [flat])

  // Saves one cell. Returns an error in plain words, or null when it worked.
  async function saveQuiet(r: SheetRow, field: SheetField, raw: string): Promise<string | null> {
    const c = parseCell(field, raw)
    if (!c.ok) return c.error
    const { error: e } = await supabase!.from('students').update({ [field]: c.value }).eq('id', r.id)
    if (e) return e.code === '23505' ? 'another student already has this admission number.' : friendlyError(e, 'could not be saved.')
    setRows((all) => all.map((x) => (x.id === r.id ? { ...x, [field]: c.value } : x)))
    return null
  }
  async function save(r: SheetRow, field: SheetField, raw: string): Promise<boolean> {
    const err = await saveQuiet(r, field, raw)
    setMsg(err ? { ok: false, text: `${r.full_name}: ${err}` } : { ok: true, text: `${r.full_name} saved.` })
    if (!err && (field === 'fee_status' || field === 'class_id')) load() // fees follow the fee status and the class
    return !err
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
    setMsg(problems.length ? { ok: false, text: `${done} cells pasted, ${problems.length} refused. First problem: ${problems[0]}` } : { ok: true, text: `${done} cells pasted and saved.` })
  }

  const move = (r: number, c: number) => (dr: number, dc: number) => { focusCell(grid.current, r + dr, c + dc) }
  const pick = (id: string) => setParams({ class: id })
  const setShow = (k: Show) => setParams(k === 'all' ? { class: 'all' } : { class: 'all', show: k })
  const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-sm font-bold ${on ? 'border-brand bg-brand text-white' : 'border-slate-300 bg-white text-slate-700'}`

  return (
    <div className="flex flex-col gap-3">
      <PageHeader title="Students" subtitle={isAdmin ? 'Like Excel: click a cell and type. Enter or the arrows move between rows, Tab moves across. You can paste cells copied from Excel. Everything saves as you go.' : 'Every student, class by class. Only the Admin can edit this sheet.'} />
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
              <th className={`${th} left-10 z-30 min-w-[13rem]`}>Full name</th>
              <th className={`${th} min-w-[6rem]`}>Gender</th>
              <th className={`${th} min-w-[7.5rem]`}>Date of birth</th>
              <th className={`${th} min-w-[9rem]`}>Locality</th>
              <th className={`${th} min-w-[10rem]`}>Guardian</th>
              <th className={`${th} min-w-[8rem]`}>Phone</th>
              <th className={`${th} min-w-[7rem]`}>Class</th>
              <th className={`${th} min-w-[9rem]`}>Fee status</th>
              <th className={`${th} text-right`}>Term fees</th>
              <th className={`${th} text-right`}>Paid</th>
              <th className={`${th} text-right`}>Balance</th>
              <th className={`${th} min-w-[8rem]`}>Admission no.</th>
              <th className={th}>Record</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => {
              const t = sheetTotals(g.rows)
              return [
                <tr key={`h-${g.id || 'none'}`} className="bg-sky-50">
                  <td colSpan={9} className="sticky left-0 border border-slate-300 px-3 py-1.5 font-bold text-slate-900">
                    {g.name} <span className="font-normal text-slate-600">· {t.students} students · {t.boys} boys · {t.girls} girls{t.noGender ? ` · ${t.noGender} not entered` : ''}</span>
                  </td>
                  <td className={`${tdNum} font-bold`}>{formatMoney(t.owed)}</td><td className={`${tdNum} font-bold`}>{formatMoney(t.paid)}</td><td className={`${tdNum} font-bold`}>{formatMoney(t.balance)}</td>
                  <td className="border border-slate-300" colSpan={2}>{g.id && isAdmin && <Link to="/setup/classes" className="px-2 text-xs font-bold text-brand hover:underline">Class settings</Link>}</td>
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
                      <td className={td}><TextCell r={ri} c={2} label={`Date of birth of ${r.full_name}`} value={formatDob(r.date_of_birth)} disabled={!isAdmin} onCommit={(v) => save(r, 'date_of_birth', v)} onPaste={(e) => paste(e, ri, 2)} onMove={move(ri, 2)} /></td>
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
                      <td className={tdNum}>{formatMoney(r.owed)}</td>
                      <td className={tdNum}>{formatMoney(r.paid)}</td>
                      <td className={`${tdNum} font-bold`}>
                        <Link to={`/fees?student=${r.id}`} title="Open this student's fees and receipts" className={`block py-2 hover:underline ${r.balance > 0.004 ? 'text-red-700' : 'text-green-800'}`}>{formatMoney(r.balance)}</Link>
                      </td>
                      <td className={td}><TextCell r={ri} c={8} label={`Admission number of ${r.full_name}`} value={r.admission_no} disabled={!isAdmin} onCommit={(v) => save(r, 'admission_no', v)} onPaste={(e) => paste(e, ri, 8)} onMove={move(ri, 8)} /></td>
                      <td className="whitespace-nowrap border border-slate-300 px-2 text-center"><Link to={`/students/${r.id}`} className="text-xs font-bold text-brand hover:underline">Open</Link></td>
                    </tr>
                  )
                }),
              ]
            })}
          </tbody>
          {flat.length > 0 && (
            <tfoot>
              <tr className="bg-slate-100 font-bold">
                <td colSpan={9} className="sticky left-0 border border-slate-300 px-3 py-2">Total shown ({shownTotals.students} students)</td>
                <td className={tdNum}>{formatMoney(shownTotals.owed)}</td><td className={tdNum}>{formatMoney(shownTotals.paid)}</td><td className={tdNum}>{formatMoney(shownTotals.balance)}</td>
                <td colSpan={2} className="border border-slate-300" />
              </tr>
            </tfoot>
          )}
        </table>
        {!loading && flat.length === 0 && <p className="p-4 text-slate-600">{searching ? 'No student matches this search.' : 'No students yet.'}</p>}
      </div>
      <p className="text-sm text-slate-600">
        <strong>Balance</strong> opens that student's fees and receipts, <strong>Open</strong> opens the full student record. To add a student use <Link to="/students/new" className="font-bold underline">Add student</Link>.
        Amber gender cells are not entered yet. Dates are typed day/month/year, for example 25/03/2018.
      </p>
    </div>
  )
}
