// Checks for academic years and terms (used by the Setup screens).
export type Check = { ok: true } | { ok: false; error: string }
const fail = (error: string): Check => ({ ok: false, error })

export function validateYear(y: { name: string; start_date: string; end_date: string }): Check {
  if (!/^\d{4}\/\d{4}$/.test(y.name.trim())) return fail('Write the year like 2026/2027.')
  const [a, b] = y.name.trim().split('/').map(Number)
  if (b !== a + 1) return fail('The second year must follow the first, for example 2026/2027.')
  if (!y.start_date || !y.end_date) return fail('Choose the start and end dates.')
  if (y.end_date <= y.start_date) return fail('The end date must be after the start date.')
  return { ok: true }
}

export type TermLike = { id?: string; name: string; start_date: string; end_date: string }

// A term must sit inside its academic year and not overlap another term in that year.
export function validateTerm(
  t: TermLike,
  year: { start_date: string; end_date: string },
  others: TermLike[],
): Check {
  if (!['Term 1', 'Term 2', 'Term 3'].includes(t.name)) return fail('Choose Term 1, Term 2 or Term 3.')
  if (!t.start_date || !t.end_date) return fail('Choose the start and end dates.')
  if (t.end_date <= t.start_date) return fail('The end date must be after the start date.')
  if (t.start_date < year.start_date || t.end_date > year.end_date) {
    return fail('The term must fall inside the academic year dates.')
  }
  for (const o of others) {
    if (o.id && o.id === t.id) continue
    if (o.name === t.name) return fail(`${t.name} already exists in this year.`)
    if (t.start_date <= o.end_date && o.start_date <= t.end_date) {
      return fail(`These dates overlap ${o.name}.`)
    }
  }
  return { ok: true }
}

const TERM_NAMES = ['Term 1', 'Term 2', 'Term 3']

// Checks the academic year and its terms as one set, so the whole thing can be moved or changed in one save.
// (Checking one at a time deadlocks: the year cannot shrink past a term, and a term cannot grow past the year.)
// The terms must follow each other in order, one after the other, all inside the year.
export function validateYearAndTerms(
  year: { name: string; start_date: string; end_date: string },
  terms: TermLike[],
): Check {
  const y = validateYear(year)
  if (!y.ok) return y
  const sorted = [...terms].sort((a, b) => TERM_NAMES.indexOf(a.name) - TERM_NAMES.indexOf(b.name))
  for (const t of sorted) {
    const v = validateTerm(t, year, sorted.filter((o) => o !== t))
    if (!v.ok) return v
  }
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].start_date <= sorted[i - 1].end_date) {
      return fail(`${sorted[i].name} must start after ${sorted[i - 1].name} ends.`)
    }
  }
  return { ok: true }
}

// Usual Ghana school dates for the year that starts in September of startYear. Only a starting point: every date
// can be changed afterwards.
export function defaultYear(startYear: number): { name: string; start_date: string; end_date: string; terms: { name: string; start_date: string; end_date: string }[] } {
  const next = startYear + 1
  return {
    name: `${startYear}/${next}`,
    start_date: `${startYear}-09-01`,
    end_date: `${next}-08-31`,
    terms: [
      { name: 'Term 1', start_date: `${startYear}-09-07`, end_date: `${startYear}-12-17` },
      { name: 'Term 2', start_date: `${next}-01-11`, end_date: `${next}-04-02` },
      { name: 'Term 3', start_date: `${next}-04-26`, end_date: `${next}-07-30` },
    ],
  }
}

export function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  })
}

const shiftYear = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  const day = m === 2 && d === 29 ? 28 : d // 29 Feb has no equivalent next year
  return `${y + 1}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

// "Start new year": the next academic year, with the same three terms moved one year on (the Admin edits any date
// afterwards). Using the latest year's own dates keeps a school's habits instead of falling back to the usual dates.
export function planNextYear(
  latest: { name: string; start_date: string; end_date: string },
  terms: { name: string; start_date: string; end_date: string }[],
): { name: string; start_date: string; end_date: string; terms: { name: string; start_date: string; end_date: string }[] } {
  const a = Number(latest.name.split('/')[0]) || Number(latest.start_date.slice(0, 4))
  const base = terms.length === 3 ? terms : defaultYear(a).terms
  const sorted = [...base].sort((x, y) => TERM_NAMES.indexOf(x.name) - TERM_NAMES.indexOf(y.name))
  return {
    name: `${a + 1}/${a + 2}`,
    start_date: shiftYear(latest.start_date),
    end_date: shiftYear(latest.end_date),
    terms: sorted.map((t) => ({ name: t.name, start_date: shiftYear(t.start_date), end_date: shiftYear(t.end_date) })),
  }
}
