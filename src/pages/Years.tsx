import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useSchool } from '../features/school/SchoolProvider'
import { defaultYear, formatDate, planNextYear, validateYearAndTerms } from '../lib/terms'
import { friendlyError } from '../lib/errors'
import { supabase } from '../lib/supabase'

type Year = { id: string; name: string; start_date: string; end_date: string; is_current: boolean }
type Term = { id: string; academic_year_id: string; name: string; start_date: string; end_date: string; status: string; is_current: boolean }
type Draft = { year: { name: string; start_date: string; end_date: string }; terms: Record<string, { start_date: string; end_date: string }> }

const input = 'rounded-lg border border-slate-300 p-3 text-base disabled:bg-slate-100'
const btn = 'rounded-lg border-2 border-slate-300 px-3 py-2 text-sm font-bold'

// The school has one academic year at a time with three terms. There is no "add a year" or "add a term": the Admin
// edits the year and its terms (including the term dates). The year and all its terms are saved together, so the whole
// set of dates can be moved in one step and the "term must fall inside the year" rule is checked on the finished result.
export default function Years() {
  const { reload } = useSchool()
  const [years, setYears] = useState<Year[]>([])
  const [terms, setTerms] = useState<Term[]>([])
  const [loaded, setLoaded] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async () => {
    const [y, t] = await Promise.all([
      supabase!.from('academic_years').select('*').order('start_date', { ascending: false }),
      supabase!.from('terms').select('*').order('start_date'),
    ])
    setYears((y.data as Year[]) ?? [])
    setTerms((t.data as Term[]) ?? [])
    setLoaded(true)
    reload()
  }, [reload])
  useEffect(() => { refresh() }, [refresh])

  const fail = (text: string) => setMsg({ ok: false, text })
  const termsOf = (y: Year) => terms.filter((t) => t.academic_year_id === y.id).sort((a, b) => a.name.localeCompare(b.name))

  function startEdit(y: Year) {
    setMsg(null)
    setDrafts({ ...drafts, [y.id]: { year: { name: y.name, start_date: y.start_date, end_date: y.end_date }, terms: Object.fromEntries(termsOf(y).map((t) => [t.id, { start_date: t.start_date, end_date: t.end_date }])) } })
  }
  const cancel = (y: Year) => { const d = { ...drafts }; delete d[y.id]; setDrafts(d) }

  async function save(e: FormEvent, y: Year) {
    e.preventDefault()
    const d = drafts[y.id]
    const mine = termsOf(y)
    const v = validateYearAndTerms(d.year, mine.map((t) => ({ id: t.id, name: t.name, ...d.terms[t.id] })))
    if (!v.ok) return fail(v.error)
    setBusy(true)
    // Nothing in the database ties a term to the year's dates, so the order of these saves does not matter.
    const yr = await supabase!.from('academic_years').update({ name: d.year.name.trim(), start_date: d.year.start_date, end_date: d.year.end_date }).eq('id', y.id)
    if (yr.error) { setBusy(false); return fail(yr.error.code === '23505' ? 'Another academic year already has this name.' : friendlyError(yr.error, 'Could not save the year.')) }
    for (const t of mine) {
      const nd = d.terms[t.id]
      if (t.status === 'closed' || (nd.start_date === t.start_date && nd.end_date === t.end_date)) continue
      const { error } = await supabase!.from('terms').update({ start_date: nd.start_date, end_date: nd.end_date }).eq('id', t.id)
      if (error) { setBusy(false); await refresh(); return fail(friendlyError(error, `Could not save ${t.name}.`)) }
    }
    setBusy(false)
    cancel(y)
    setMsg({ ok: true, text: 'Saved. The year and its terms are up to date.' })
    refresh()
  }

  async function makeCurrent(t: Term) {
    const { error } = await supabase!.rpc('set_current_term', { p_term_id: t.id })
    if (error) return fail(friendlyError(error, 'Could not change the current term.'))
    setMsg({ ok: true, text: `${t.name} is now the current term.` })
    refresh()
  }

  // Only when nothing exists yet (a brand new system): create the year and its three terms with the usual dates, to edit.
  async function createFirst() {
    const m = new Date().getMonth() // from August, the new school year has started
    const startYear = new Date().getFullYear() - (m >= 7 ? 0 : 1)
    const dy = defaultYear(startYear)
    setBusy(true)
    const yr = await supabase!.from('academic_years').insert({ name: dy.name, start_date: dy.start_date, end_date: dy.end_date, is_current: true }).select('id').single()
    if (yr.error || !yr.data) { setBusy(false); return fail(friendlyError(yr.error, 'Could not create the year.')) }
    const tr = await supabase!.from('terms').insert(dy.terms.map((t, i) => ({ ...t, academic_year_id: yr.data.id, is_current: i === 0 })))
    setBusy(false)
    if (tr.error) return fail(friendlyError(tr.error, 'The year was created but its terms were not. Press the button again after removing the year in Supabase.'))
    setMsg({ ok: true, text: `${dy.name} created with Term 1, Term 2 and Term 3. Check the dates and edit them if needed.` })
    refresh()
  }

  // "Start new year": the next academic year with its three terms (the latest year's dates moved on by one year) and the
  // same fees copied to every new term, ready to edit. It does not change the current term or move any student.
  const latest = years[0]
  const plan = latest ? planNextYear(latest, termsOf(latest)) : null
  const planExists = !!plan && years.some((y) => y.name === plan.name)
  async function startNewYear() {
    if (!latest || !plan) return
    if (!window.confirm(`Create ${plan.name} with Term 1, 2 and 3, and copy the current fees into it? Nothing else changes.`)) return
    setBusy(true)
    const v = validateYearAndTerms(plan, plan.terms)
    if (!v.ok) { setBusy(false); return fail(v.error) }
    const yr = await supabase!.from('academic_years').insert({ name: plan.name, start_date: plan.start_date, end_date: plan.end_date, is_current: false }).select('id').single()
    if (yr.error || !yr.data) { setBusy(false); return fail(yr.error?.code === '23505' ? `${plan.name} already exists.` : friendlyError(yr.error, 'Could not create the new year.')) }
    const tr = await supabase!.from('terms').insert(plan.terms.map((t) => ({ ...t, academic_year_id: yr.data.id }))).select('id')
    if (tr.error || !tr.data) { setBusy(false); await refresh(); return fail(friendlyError(tr.error, `${plan.name} was created but its terms were not. Use "This year has no terms" on it to add them.`)) }
    // fees: copy the last term that has fee lines (the newest term of the latest year first)
    const lastTerms = termsOf(latest).reverse()
    let copied = 0
    for (const lt of lastTerms) {
      const fi = await supabase!.from('fee_items').select('class_id, name, amount').eq('term_id', lt.id)
      if (fi.data && fi.data.length) {
        const rows = tr.data.flatMap((t) => fi.data!.map((f) => ({ class_id: f.class_id, name: f.name, amount: f.amount, term_id: t.id })))
        const ins = await supabase!.from('fee_items').insert(rows)
        if (ins.error) { setBusy(false); await refresh(); return fail(`${plan.name} was created, but the fees could not be copied: ${friendlyError(ins.error, 'please set them on the Fees screen.')}`) }
        copied = fi.data.length
        break
      }
    }
    setBusy(false)
    setMsg({ ok: true, text: `${plan.name} is ready with Term 1, 2 and 3${copied ? ` and ${copied} fee line${copied === 1 ? '' : 's'} per term copied` : ' (no fees were found to copy, set them on the Fees screen)'}. Check the dates below. When the new year begins: make Term 1 the current term, then run Year-end promotion.` })
    refresh()
  }

  // A year that somehow has no terms (for example after a failed setup): create the usual three, to edit.
  async function createTerms(y: Year) {
    setBusy(true)
    const dy = defaultYear(Number(y.start_date.slice(0, 4)))
    const { error } = await supabase!.from('terms').insert(dy.terms.map((t) => ({ ...t, academic_year_id: y.id })))
    setBusy(false)
    if (error) return fail(friendlyError(error, 'Could not create the terms.'))
    setMsg({ ok: true, text: 'Term 1, Term 2 and Term 3 created. Check the dates and edit them if needed.' })
    refresh()
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Academic year and terms</h1>
        <p className="mt-1 text-sm text-slate-600">Edit the year and the dates of each term. A term's end date is its vacation date, and the next term's start date is the reopening date printed on report cards.</p>
      </div>
      {msg && <p className={`rounded-xl p-4 text-sm ${msg.ok ? 'bg-green-100 text-green-900' : 'bg-red-100 text-red-800'}`}>{msg.text}</p>}

      {plan && !planExists && (
        <div className="flex flex-col gap-2 rounded-xl border border-brand bg-white p-4 shadow-sm">
          <p className="font-bold text-slate-900">Starting a new school year?</p>
          <p className="text-sm text-slate-600">One step creates {plan.name} with its three terms (dates moved one year on from {latest!.name}) and copies the fees. You can edit every date afterwards. Students are moved up separately in <Link to="/setup/promotion" className="underline">Year-end promotion</Link>.</p>
          <button onClick={startNewYear} disabled={busy} className="rounded-lg bg-brand p-3 font-semibold text-white disabled:opacity-60">Start {plan.name}</button>
        </div>
      )}

      {loaded && years.length === 0 && (
        <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-slate-700">There is no academic year yet.</p>
          <button onClick={createFirst} disabled={busy} className="rounded-lg bg-brand p-3 font-semibold text-white disabled:opacity-60">Create this year with Term 1, 2 and 3</button>
        </div>
      )}

      {years.map((y) => {
        const d = drafts[y.id]
        const mine = termsOf(y)
        return (
          <section key={y.id} className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">
                {y.name} <span className="font-normal text-slate-600">({formatDate(y.start_date)} to {formatDate(y.end_date)})</span>
                {y.is_current && <span className="ml-2 rounded-full bg-green-100 px-2 py-0.5 text-xs text-green-800">Current year</span>}
              </h2>
              {!d && <button onClick={() => startEdit(y)} className={btn}>Edit year and terms</button>}
            </div>

            {d ? (
              <form onSubmit={(e) => save(e, y)} className="flex flex-col gap-4">
                <div className="flex flex-col gap-2 rounded-lg bg-slate-50 p-3">
                  <p className="text-sm font-bold">Academic year</p>
                  <input aria-label="Year name" placeholder="2026/2027" value={d.year.name} onChange={(e) => setDrafts({ ...drafts, [y.id]: { ...d, year: { ...d.year, name: e.target.value } } })} className={input} />
                  <div className="grid grid-cols-2 gap-2">
                    <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">Year starts<input type="date" value={d.year.start_date} onChange={(e) => setDrafts({ ...drafts, [y.id]: { ...d, year: { ...d.year, start_date: e.target.value } } })} className={input} /></label>
                    <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">Year ends<input type="date" value={d.year.end_date} onChange={(e) => setDrafts({ ...drafts, [y.id]: { ...d, year: { ...d.year, end_date: e.target.value } } })} className={input} /></label>
                  </div>
                </div>
                {mine.map((t) => (
                  <div key={t.id} className="flex flex-col gap-2 rounded-lg bg-slate-50 p-3">
                    <p className="text-sm font-bold">{t.name} {t.status === 'closed' && <span className="ml-1 rounded-full bg-slate-300 px-2 py-0.5 text-xs font-normal">Closed, dates locked</span>}</p>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">Term starts<input type="date" disabled={t.status === 'closed'} value={d.terms[t.id].start_date} onChange={(e) => setDrafts({ ...drafts, [y.id]: { ...d, terms: { ...d.terms, [t.id]: { ...d.terms[t.id], start_date: e.target.value } } } })} className={input} /></label>
                      <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">Vacation date (term ends)<input type="date" disabled={t.status === 'closed'} value={d.terms[t.id].end_date} onChange={(e) => setDrafts({ ...drafts, [y.id]: { ...d, terms: { ...d.terms, [t.id]: { ...d.terms[t.id], end_date: e.target.value } } } })} className={input} /></label>
                    </div>
                  </div>
                ))}
                <div className="flex gap-2">
                  <button disabled={busy} className="flex-1 rounded-lg bg-brand p-3 font-bold text-white disabled:opacity-60">{busy ? 'Saving…' : 'Save year and terms'}</button>
                  <button type="button" onClick={() => cancel(y)} className="rounded-lg border border-slate-300 px-4 font-medium">Cancel</button>
                </div>
              </form>
            ) : (
              <ul className="flex flex-col gap-2">
                {mine.map((t, i) => {
                  const reopens = mine[i + 1]?.start_date
                  return (
                    <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-3">
                      <div>
                        <p className="font-bold">{t.name} {t.is_current && <span className="ml-1 rounded-full bg-brand px-2 py-0.5 text-xs text-white">Current term</span>} {t.status === 'closed' && <span className="ml-1 rounded-full bg-slate-300 px-2 py-0.5 text-xs">Closed</span>}</p>
                        <p className="text-sm text-slate-600">{formatDate(t.start_date)} to {formatDate(t.end_date)}{reopens ? ` · reopens ${formatDate(reopens)}` : ''}</p>
                      </div>
                      {!t.is_current && <button onClick={() => makeCurrent(t)} className={btn}>Make current</button>}
                    </li>
                  )
                })}
                {mine.length === 0 && <li><button onClick={() => createTerms(y)} disabled={busy} className={btn}>This year has no terms. Create Term 1, 2 and 3</button></li>}
              </ul>
            )}
          </section>
        )
      })}
    </div>
  )
}
