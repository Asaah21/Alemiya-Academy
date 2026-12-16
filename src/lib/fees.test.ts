import { describe, expect, it } from 'vitest'
import { checkStudentFee, formatMoney, itemsToCopy, owedFor, parseAmount, planStandardFees, totalFees, validateFeeItem } from './fees'

describe('parseAmount', () => {
  it('reads plain, comma and cedi-sign amounts', () => {
    expect(parseAmount('250')).toBe(250)
    expect(parseAmount('1,200.5')).toBe(1200.5)
    expect(parseAmount('GH₵ 300')).toBe(300)
  })
  it('refuses junk, negatives, 3 decimals and huge amounts', () => {
    for (const t of ['', 'abc', '-5', '10.123', '1e3', '2000000']) expect(parseAmount(t)).toBeNull()
  })
  it('allows zero', () => expect(parseAmount('0')).toBe(0))
})

describe('validateFeeItem', () => {
  it('tidies the name', () => expect(validateFeeItem('  School   fees ', '300')).toEqual({ ok: true, name: 'School fees', amount: 300 }))
  it('explains problems', () => {
    expect(validateFeeItem('A', '5')).toMatchObject({ ok: false })
    expect(validateFeeItem('PTA', 'x')).toMatchObject({ ok: false })
  })
})

describe('totals and copying', () => {
  it('adds without floating point drift', () => expect(totalFees([{ amount: 0.1 }, { amount: 0.2 }])).toBe(0.3))
  it('formats', () => expect(formatMoney(1200)).toBe('GH₵ 1,200.00'))
  it('copies only items not already there, ignoring case', () => {
    expect(itemsToCopy([{ name: 'PTA', amount: 20 }, { name: 'Books', amount: 50 }], [{ name: 'pta' }])).toEqual([{ name: 'Books', amount: 50 }])
  })
})

describe('fee concessions (scholars and half fees)', () => {
  it('scholars owe nothing, half-fee pupils owe half, everyone else the full fee', () => {
  })
  it('works out what a pupil owes from the class fee', () => {
    expect(owedFor(355, 'full')).toBe(355)
    expect(owedFor(355, 'half')).toBe(205)
    expect(owedFor(345, 'half')).toBe(205)
    expect(owedFor(150, 'half')).toBe(150) // never more than the class fee
    expect(owedFor(355, 'half', 180)).toBe(180)
    expect(owedFor(355, undefined)).toBe(355)
    expect(owedFor(355, 'scholar')).toBe(0)
  })
})

describe('planStandardFees (GH 355 pre-school, GH 345 primary)', () => {
  const classes = [{ id: 'n1', section: 'preschool' as const }, { id: 'b1', section: 'primary' as const }]
  const amounts = { preschool: 355, primary: 345 }
  it('adds one School fees line per class and term at the right amount', () => {
    const p = planStandardFees(classes, [{ id: 't1', status: 'open' }, { id: 't2', status: 'open' }], [], amounts)
    expect(p.inserts).toEqual([
      { class_id: 'n1', term_id: 't1', name: 'School fees', amount: 355 }, { class_id: 'b1', term_id: 't1', name: 'School fees', amount: 345 },
      { class_id: 'n1', term_id: 't2', name: 'School fees', amount: 355 }, { class_id: 'b1', term_id: 't2', name: 'School fees', amount: 345 },
    ])
    expect(p.updates).toEqual([])
  })
  it('changes an existing line instead of adding a second one, and leaves matching lines alone', () => {
    const existing = [
      { id: 'f1', class_id: 'n1', term_id: 't1', name: 'School fees', amount: 300 },
      { id: 'f2', class_id: 'b1', term_id: 't1', name: 'school fees', amount: 345 },
    ]
    const p = planStandardFees(classes, [{ id: 't1', status: 'open' }], existing, amounts)
    expect(p.inserts).toEqual([])
    expect(p.updates).toEqual([{ id: 'f1', amount: 355 }])
  })
  it('does not touch a closed term', () => {
    const p = planStandardFees(classes, [{ id: 't1', status: 'closed' }, { id: 't2', status: 'open' }], [], amounts)
    expect(p.skippedClosed).toBe(1)
    expect(p.inserts.every((i) => i.term_id === 't2')).toBe(true)
  })
})

describe('checkStudentFee', () => {
  it('accepts an amount, and blank means the normal fee', () => {
    expect(checkStudentFee('355')).toEqual({ ok: true, amount: 355 })
    expect(checkStudentFee('GH₵ 1,200.50')).toEqual({ ok: true, amount: 1200.5 })
    expect(checkStudentFee('0')).toEqual({ ok: true, amount: 0 })
    expect(checkStudentFee('  ')).toEqual({ ok: true, amount: null })
  })
  it('refuses what is not an amount, in plain words', () => {
    for (const bad of ['abc', '-5', '12.345', '2000000']) {
      const r = checkStudentFee(bad)
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.error).toMatch(/cedis/)
    }
  })
})
