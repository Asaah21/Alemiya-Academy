import { describe, expect, it } from 'vitest'
import { feeFactor, formatMoney, itemsToCopy, owedFor, parseAmount, planStandardFees, totalFees, validateFeeItem } from './fees'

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
    expect(feeFactor('scholar')).toBe(0)
    expect(feeFactor('half')).toBe(0.5)
    expect(feeFactor('full')).toBe(1)
    expect(feeFactor(undefined)).toBe(1)
  })
  it('works out what a pupil owes from the class fee', () => {
    expect(owedFor(355, 'full')).toBe(355)
    expect(owedFor(355, 'half')).toBe(177.5)
    expect(owedFor(345, 'half')).toBe(172.5)
    expect(owedFor(355, 'scholar')).toBe(0)
  })
})

describe('planStandardFees (GH 345 pre-school, GH 355 primary)', () => {
  const classes = [{ id: 'n1', section: 'preschool' as const }, { id: 'b1', section: 'primary' as const }]
  const amounts = { preschool: 345, primary: 355 }
  it('adds one School fees line per class and term at the right amount', () => {
    const p = planStandardFees(classes, [{ id: 't1', status: 'open' }, { id: 't2', status: 'open' }], [], amounts)
    expect(p.inserts).toEqual([
      { class_id: 'n1', term_id: 't1', name: 'School fees', amount: 345 }, { class_id: 'b1', term_id: 't1', name: 'School fees', amount: 355 },
      { class_id: 'n1', term_id: 't2', name: 'School fees', amount: 345 }, { class_id: 'b1', term_id: 't2', name: 'School fees', amount: 355 },
    ])
    expect(p.updates).toEqual([])
  })
  it('changes an existing line instead of adding a second one, and leaves matching lines alone', () => {
    const existing = [
      { id: 'f1', class_id: 'n1', term_id: 't1', name: 'School fees', amount: 300 },
      { id: 'f2', class_id: 'b1', term_id: 't1', name: 'school fees', amount: 355 },
    ]
    const p = planStandardFees(classes, [{ id: 't1', status: 'open' }], existing, amounts)
    expect(p.inserts).toEqual([])
    expect(p.updates).toEqual([{ id: 'f1', amount: 345 }])
  })
  it('does not touch a closed term', () => {
    const p = planStandardFees(classes, [{ id: 't1', status: 'closed' }, { id: 't2', status: 'open' }], [], amounts)
    expect(p.skippedClosed).toBe(1)
    expect(p.inserts.every((i) => i.term_id === 't2')).toBe(true)
  })
})
