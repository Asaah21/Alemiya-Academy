import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Banknote, Bell, ChevronRight, ClipboardCheck, FileText, Landmark, MapPin, PiggyBank, Receipt, Target, UserCog, UserPlus, Users, Wallet, type LucideIcon } from 'lucide-react'
import { useAuth } from '../features/auth/AuthProvider'
import { balanceTotals, type BalanceRow, type BalanceTotals } from '../lib/balances'
import { fetchAll } from '../lib/backup'
import { formatMoney } from '../lib/fees'
import { cashTotal, classFees, genderSplit, staffPresent } from '../lib/home'
import { noticeDate } from '../lib/notices'
import { supabase } from '../lib/supabase'

type School = { school_name: string | null; location: string | null; district: string | null; region: string | null; circuit: string | null }
type ClassCount = { id: string; name: string; count: number; pct: number | null }
type HomeNotice = { id: string; title: string; body: string; audience: string; created_at: string; posted_by_name: string | null }
type Numbers = { notices: HomeNotice[]; students: number; boys: number; girls: number; staff: number | null; staffPresent: number | null; cash: number | null; fees: BalanceTotals | null; byClass: ClassCount[]; school: School | null }

function Stat({ icon: Icon, label, value, sub, to, className = '' }: { icon: LucideIcon; label: string; value: ReactNode; sub?: ReactNode; to?: string; className?: string }) {
  const body = (
    <div className="flex h-full items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:shadow-md md:gap-4 md:p-5">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand md:h-12 md:w-12"><Icon className="h-5 w-5 md:h-6 md:w-6" /></span>
      <div className="min-w-0">
        <p className="text-xl font-bold md:text-2xl tracking-tight text-slate-900">{value}</p>
        <p className="text-xs font-semibold leading-tight text-slate-500 md:text-sm">{label}</p>
        {sub && <p className="mt-0.5 text-xs font-medium text-slate-500">{sub}</p>}
      </div>
    </div>
  )
  return to ? <Link to={to} className={className}>{body}</Link> : <div className={className}>{body}</div>
}

export default function Home() {
  const { state } = useAuth()
  const [n, setN] = useState<Numbers | null>(null)
  const isAdmin = state.status === 'ready' && state.profile.role === 'admin'

  useEffect(() => {
    if (state.status !== 'ready') return
    const today = new Date().toISOString().slice(0, 10)
    ;(async () => {
      const [stu, classes, term, school, notices] = await Promise.all([
        fetchAll((from, to) => supabase!.from('students').select('class_id, gender').eq('status', 'active').range(from, to)),
        supabase!.from('classes').select('id, name').order('level_order'),
        supabase!.from('terms').select('id').eq('is_current', true).maybeSingle(),
        supabase!.from('settings').select('school_name, location, district, region, circuit').maybeSingle(),
        supabase!.from('notices').select('id, title, body, audience, created_at, posted_by_name').eq('archived', false).order('created_at', { ascending: false }).limit(1),
      ])
      const counts = new Map<string, number>()
      for (const s of stu) counts.set(s.class_id as string, (counts.get(s.class_id as string) ?? 0) + 1)
      const cls = (classes.data ?? []) as { id: string; name: string }[]
      let staff: number | null = null
      let present: number | null = null
      let cash: number | null = null
      let fees: BalanceTotals | null = null
      let perClass = new Map<string, { pct: number | null }>()
      if (isAdmin) {
        const [st, pay, marks] = await Promise.all([
          supabase!.from('staff').select('id', { count: 'exact', head: true }).eq('status', 'active'),
          supabase!.from('payments').select('amount, status').eq('paid_on', today),
          supabase!.from('staff_attendance').select('status').eq('attendance_date', today),
        ])
        staff = st.count ?? 0
        present = staffPresent((marks.data ?? []) as { status: string }[])
        cash = cashTotal((pay.data ?? []) as { amount: number; status: string }[])
        if (term.data) {
          const bal = await supabase!.rpc('fee_balances', { p_term: (term.data as { id: string }).id })
          const rows = ((bal.data ?? []) as BalanceRow[]).map((r) => ({ ...r, owed: Number(r.owed), paid: Number(r.paid), balance: Number(r.balance), arrears: Number(r.arrears) }))
          fees = balanceTotals(rows)
          perClass = classFees(rows)
        }
      }
      const g = genderSplit(stu as { gender: string | null }[])
      setN({ notices: (notices.data ?? []) as HomeNotice[], students: stu.length, boys: g.boys, girls: g.girls, staff, staffPresent: present, cash, fees,
        byClass: cls.map((c) => ({ ...c, count: counts.get(c.id) ?? 0, pct: perClass.get(c.id)?.pct ?? null })), school: (school.data as School | null) ?? null })
    })()
  }, [state.status, isAdmin])

  if (state.status !== 'ready') return null

  const actions: { to: string; label: string; hint: string; icon: LucideIcon; admin?: boolean }[] = [
    { to: '/fees', label: 'Record a payment', hint: 'Cash received and receipt', icon: Receipt },
    { to: '/students/new', label: 'Add a student', hint: 'New admission', icon: UserPlus },
    { to: '/scores', label: 'Enter scores', hint: 'Class score and exam score', icon: ClipboardCheck },
    { to: '/fees/balances', label: 'Fee balances', hint: 'Who owes what', icon: Wallet },
    { to: '/report-cards', label: 'Report cards', hint: 'View, print, download', icon: FileText },
  ]
  const shown = actions.filter((a) => !a.admin || isAdmin)
  const max = Math.max(1, ...(n?.byClass.map((c) => c.count) ?? [1]))
  const pctPaid = n?.fees?.collectionRate ?? null
  const place = [n?.school?.location, n?.school?.district && `${n.school.district}`, n?.school?.region && `${n.school.region} Region`, n?.school?.circuit && `${n.school.circuit} Circuit`].filter(Boolean)

  return (
    <div className="flex flex-col gap-6">
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-ink via-brand to-teal-700 px-6 py-5 text-white shadow-sm md:px-8">
        <div className="absolute -right-10 -top-10 h-48 w-48 rounded-full bg-white/5" />
        <div className="absolute -bottom-16 right-24 h-40 w-40 rounded-full bg-white/5" />
        <div className="relative flex items-start gap-4">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-white/10 ring-1 ring-white/20"><Landmark className="h-6 w-6 text-accent" /></span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{n?.school?.school_name || 'Alemiya Academy'}</h1>
            {place.length > 0 && <p className="mt-1 flex items-center gap-1.5 text-sm font-medium text-teal-100"><MapPin className="h-4 w-4 shrink-0" /> {place.join(' · ')}</p>}
          </div>
        </div>
      </section>

      {isAdmin && (
        <section className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
          <Stat icon={Target} label="Expected this term" value={n?.fees ? formatMoney(n.fees.owed) : '–'} sub={n?.fees ? `${n.fees.students} students` : undefined} to="/fees/balances" />
          <div className="col-span-1">
            <Link to="/fees/balances" className="block h-full">
              <div className="flex h-full items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:shadow-md md:gap-4 md:p-5">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-green-100 text-green-700 md:h-12 md:w-12"><PiggyBank className="h-5 w-5 md:h-6 md:w-6" /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-xl font-bold tracking-tight text-slate-900 md:text-2xl">{n?.fees ? formatMoney(n.fees.paid) : '–'}</p>
                  <p className="text-xs font-semibold leading-tight text-slate-500 md:text-sm">Collected so far{pctPaid !== null ? ` · ${Math.round(pctPaid)}%` : ''}</p>
                  {pctPaid !== null && <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-green-600" style={{ width: `${Math.min(100, pctPaid)}%` }} /></div>}
                </div>
              </div>
            </Link>
          </div>
          <Stat icon={Wallet} label="Still owed" value={n?.fees ? formatMoney(n.fees.due) : '–'} sub={n?.fees ? `${n.fees.owing} students owe` : undefined} to="/fees/balances" />
          <Stat icon={Banknote} label="Cash received today" value={n?.cash == null ? '–' : formatMoney(n.cash)} to="/fees/cash" />
        </section>
      )}

      <section className="grid grid-cols-2 gap-3 md:gap-4">
        <Stat icon={Users} label="Students in school" value={n ? n.students : '–'} sub={n && n.boys + n.girls > 0 ? `${n.boys} boys · ${n.girls} girls` : undefined} to="/students" className={isAdmin ? '' : 'col-span-2'} />
        {isAdmin && <Stat icon={UserCog} label="Staff" value={n?.staff ?? '–'} sub={n?.staffPresent != null ? `${n.staffPresent} present today` : 'Attendance not marked today'} to="/hub/staff" />}
      </section>

      <section className="rounded-xl border border-amber-200 bg-amber-50 shadow-sm">
        <div className="flex items-center justify-between border-b border-amber-100 px-5 py-4">
          <h2 className="flex items-center gap-2 text-base font-bold text-amber-950"><Bell className="h-4 w-4" /> Latest notice</h2>
          <Link to="/notices" className="text-sm font-bold text-brand hover:underline">View all</Link>
        </div>
        {!n ? <p className="p-5 text-sm font-medium text-slate-500">Loading…</p> : n.notices.length === 0 ? (
          <p className="flex items-center gap-3 p-5 text-sm font-medium text-slate-500"><Bell className="h-5 w-5 text-slate-300" /> No notices yet. <Link to="/notices" className="font-bold text-brand hover:underline">Post one</Link></p>
        ) : (
          <ul className="divide-y divide-amber-100">
            {n.notices.map((x) => (
              <li key={x.id} className="px-5 py-3.5">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="font-bold text-slate-900">{x.title}</p>
                  <p className="shrink-0 text-xs font-semibold text-slate-500">{noticeDate(x.created_at)}</p>
                </div>
                <p className="mt-0.5 line-clamp-2 text-sm font-medium text-amber-900/80">{x.body}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-5">
        <section className="rounded-xl border border-slate-200 bg-white shadow-sm lg:col-span-2">
          <h2 className="border-b border-slate-100 px-5 py-4 text-base font-bold text-slate-900">Quick actions</h2>
          <ul className="divide-y divide-slate-100">
            {shown.map((a) => (
              <li key={a.to}>
                <Link to={a.to} className="group flex items-center gap-4 px-5 py-3.5 transition hover:bg-slate-50">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-brand/10 text-brand"><a.icon className="h-5 w-5" /></span>
                  <span className="min-w-0 flex-1 leading-snug">
                    <span className="block text-[15px] font-bold text-slate-900">{a.label}</span>
                    <span className="block text-sm font-medium text-slate-500">{a.hint}</span>
                  </span>
                  <ChevronRight className="h-5 w-5 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-brand" />
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white shadow-sm lg:col-span-3">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <h2 className="text-base font-bold text-slate-900">Classes at a glance</h2>
            <Link to="/students" className="text-sm font-bold text-brand hover:underline">View all</Link>
          </div>
          {!n ? <p className="p-5 text-sm font-medium text-slate-500">Loading…</p> : n.byClass.length === 0 ? <p className="p-5 text-sm font-medium text-slate-500">No classes yet. Add them under Set up.</p> : (
            <ul className="flex flex-col gap-3.5 p-5">
              {n.byClass.map((c) => (
                <li key={c.id}>
                  <div className="mb-1.5 flex items-baseline justify-between text-sm">
                    <span className="font-bold text-slate-800">{c.name}</span>
                    <span className="font-bold tabular-nums text-slate-900">{c.count} students{isAdmin && c.pct !== null ? <span className="ml-2 font-semibold text-green-700">{c.pct}% paid</span> : null}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                    {isAdmin && c.pct !== null
                      ? <div className="h-full rounded-full bg-green-600" style={{ width: `${c.pct}%` }} />
                      : <div className="h-full rounded-full bg-brand" style={{ width: `${(c.count / max) * 100}%` }} />}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
