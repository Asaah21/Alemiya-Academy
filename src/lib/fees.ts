// Fee items: what a class pays in a term (rules F1, F2). Amounts are in Ghana cedis.

export type FeeItem = { id: string; class_id: string; term_id: string; name: string; amount: number }

export const MAX_AMOUNT = 1_000_000

// Accepts "250", "1,200", "1200.5", "GH₵ 300". Returns null when it is not a usable amount.
export function parseAmount(text: string): number | null {
  const t = text.replace(/GH[₵C]|₵|,|\s/gi, '')
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null
  const n = Number(t)
  return n > MAX_AMOUNT ? null : n
}

// A fee typed for one student in the Students sheet. Blank means "go back to the normal fee".
export type StudentFeeCheck = { ok: true; amount: number | null } | { ok: false; error: string }
export function checkStudentFee(text: string): StudentFeeCheck {
  if (text.trim() === '') return { ok: true, amount: null }
  const n = parseAmount(text)
  if (n === null) return { ok: false, error: 'type the fee in cedis, for example 355 or 355.50 (not more than 1,000,000).' }
  return { ok: true, amount: n }
}

export function formatMoney(n: number): string {
  return `GH₵ ${n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export type FeeCheck = { ok: true; name: string; amount: number } | { ok: false; error: string }

export function validateFeeItem(name: string, amountText: string): FeeCheck {
  const n = name.trim().replace(/\s+/g, ' ')
  if (n.length < 2) return { ok: false, error: 'Enter the name of the fee, for example School fees.' }
  if (n.length > 60) return { ok: false, error: 'The fee name is too long.' }
  const amount = parseAmount(amountText)
  if (amount === null) return { ok: false, error: 'Enter the amount in cedis, for example 250 or 250.50.' }
  return { ok: true, name: n, amount }
}

export function totalFees(items: { amount: number }[]): number {
  return Math.round(items.reduce((s, i) => s + Number(i.amount), 0) * 100) / 100
}

// Items from another term that this class/term does not have yet (matched by name), for "copy from a previous term".
export function itemsToCopy(source: { name: string; amount: number }[], existing: { name: string }[]): { name: string; amount: number }[] {
  const have = new Set(existing.map((e) => e.name.trim().toLowerCase()))
  return source.filter((s) => !have.has(s.name.trim().toLowerCase()))
}

// ---------------------------------------------------------------------------
// Fee concessions: some pupils are scholars (pay nothing) and some pay half. Partial payments are always allowed.
// ---------------------------------------------------------------------------
export type FeeStatus = 'full' | 'half' | 'scholar'
export const FEE_STATUS_LABELS: Record<FeeStatus, string> = { full: 'Full fees', half: 'Partial scholar (half fees)', scholar: 'Scholar (no fees)' }

export const DEFAULT_PARTIAL_FEE = 205 // what a partial scholar pays for a term; the Admin can change it in School details

// What a pupil owes for a term: the class fees times the pupil's fee factor, to the pesewa. Same rule as the database.
export function owedFor(classFeesTotal: number, status: string | null | undefined, partialFee = DEFAULT_PARTIAL_FEE): number {
  const v = status === 'scholar' ? 0 : status === 'half' ? Math.min(classFeesTotal, partialFee) : classFeesTotal
  return Math.round(v * 100) / 100
}

export type ClassRef = { id: string; section: 'preschool' | 'primary' }
export type TermRef = { id: string; status: string }
export type ExistingFee = { id: string; class_id: string; term_id: string; name: string; amount: number }

// Setting the standard school fee for the whole school: one "School fees" line per class and term, at the amount
// for the class's section. Lines already there are changed (not added twice) and closed terms are left alone.
export function planStandardFees(
  classes: ClassRef[], terms: TermRef[], existing: ExistingFee[], amounts: Record<'preschool' | 'primary', number>, name = 'School fees',
): { inserts: { class_id: string; term_id: string; name: string; amount: number }[]; updates: { id: string; amount: number }[]; skippedClosed: number } {
  const inserts: { class_id: string; term_id: string; name: string; amount: number }[] = []
  const updates: { id: string; amount: number }[] = []
  let skippedClosed = 0
  for (const t of terms) {
    if (t.status === 'closed') { skippedClosed++; continue }
    for (const c of classes) {
      const amount = amounts[c.section]
      const have = existing.find((e) => e.class_id === c.id && e.term_id === t.id && e.name.trim().toLowerCase() === name.toLowerCase())
      if (!have) inserts.push({ class_id: c.id, term_id: t.id, name, amount })
      else if (Number(have.amount) !== amount) updates.push({ id: have.id, amount })
    }
  }
  return { inserts, updates, skippedClosed }
}
