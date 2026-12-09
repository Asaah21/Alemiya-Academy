import { describe, expect, it } from 'vitest'
import { defaultYear, validateTerm, validateYear, validateYearAndTerms } from './terms'

const year = { start_date: '2026-09-01', end_date: '2027-07-31' }

describe('validateYear', () => {
  it('accepts 2026/2027', () => {
    expect(validateYear({ name: '2026/2027', ...year }).ok).toBe(true)
  })
  it('rejects bad names and dates', () => {
    expect(validateYear({ name: '2026', ...year }).ok).toBe(false)
    expect(validateYear({ name: '2026/2028', ...year }).ok).toBe(false)
    expect(validateYear({ name: '2026/2027', start_date: '2027-01-01', end_date: '2026-01-01' }).ok).toBe(false)
    expect(validateYear({ name: '2026/2027', start_date: '', end_date: '2027-01-01' }).ok).toBe(false)
  })
})

describe('validateTerm', () => {
  const t1 = { id: 'a', name: 'Term 1', start_date: '2026-09-01', end_date: '2026-12-15' }
  it('accepts a term inside the year', () => {
    expect(validateTerm({ name: 'Term 2', start_date: '2027-01-10', end_date: '2027-04-10' }, year, [t1]).ok).toBe(true)
  })
  it('rejects a term outside the year, overlapping, or repeated', () => {
    expect(validateTerm({ name: 'Term 2', start_date: '2026-08-01', end_date: '2026-10-01' }, year, []).ok).toBe(false)
    expect(validateTerm({ name: 'Term 2', start_date: '2026-12-01', end_date: '2027-03-01' }, year, [t1]).ok).toBe(false)
    expect(validateTerm({ name: 'Term 1', start_date: '2027-01-10', end_date: '2027-03-01' }, year, [t1]).ok).toBe(false)
  })
  it('lets a term be edited without clashing with itself', () => {
    expect(validateTerm({ ...t1, end_date: '2026-12-20' }, year, [t1]).ok).toBe(true)
  })
})

describe('validateYearAndTerms (year and terms saved together)', () => {
  const y = { name: '2026/2027', start_date: '2026-09-01', end_date: '2027-08-31' }
  const t = (name: string, start_date: string, end_date: string) => ({ name, start_date, end_date })
  const good = [t('Term 1', '2026-09-07', '2026-12-17'), t('Term 2', '2027-01-11', '2027-04-02'), t('Term 3', '2027-04-26', '2027-07-30')]

  it('accepts the usual year', () => expect(validateYearAndTerms(y, good).ok).toBe(true))

  it('lets the whole year move forward in one save (no edit-order deadlock)', () => {
    const next = { name: '2027/2028', start_date: '2027-09-01', end_date: '2028-08-31' }
    const moved = [t('Term 1', '2027-09-06', '2027-12-16'), t('Term 2', '2028-01-10', '2028-04-07'), t('Term 3', '2028-05-01', '2028-07-28')]
    expect(validateYearAndTerms(next, moved).ok).toBe(true)
    // ...while checking the terms alone against the old year is what used to be blocked
    expect(validateTerm(moved[0], y, []).ok).toBe(false)
  })

  it('still blocks a term outside the year', () => {
    const r = validateYearAndTerms(y, [good[0], good[1], t('Term 3', '2027-04-26', '2027-09-30')])
    expect(r.ok).toBe(false)
  })
  it('blocks overlapping terms', () => {
    expect(validateYearAndTerms(y, [good[0], t('Term 2', '2026-12-01', '2027-04-02'), good[2]]).ok).toBe(false)
  })
  it('blocks terms in the wrong order', () => {
    const r = validateYearAndTerms(y, [t('Term 1', '2027-01-11', '2027-04-02'), t('Term 2', '2026-09-07', '2026-12-17'), good[2]])
    expect(r.ok).toBe(false)
  })
  it('blocks a bad year name before looking at terms', () => {
    expect(validateYearAndTerms({ ...y, name: '2026' }, good).ok).toBe(false)
  })
})

describe('defaultYear', () => {
  it('gives a valid year whose Term 1 ends on 17 December', () => {
    const d = defaultYear(2026)
    expect(d.name).toBe('2026/2027')
    expect(d.terms.map((x) => x.name)).toEqual(['Term 1', 'Term 2', 'Term 3'])
    expect(d.terms[0].end_date).toBe('2026-12-17')
    expect(validateYearAndTerms(d, d.terms).ok).toBe(true)
  })
})

import { planNextYear } from './terms'
describe('planNextYear', () => {
  it('moves the year and its three terms one year on, in term order', () => {
    const p = planNextYear(
      { name: '2026/2027', start_date: '2026-09-01', end_date: '2027-08-31' },
      [
        { name: 'Term 3', start_date: '2027-04-26', end_date: '2027-07-30' },
        { name: 'Term 1', start_date: '2026-09-07', end_date: '2026-12-17' },
        { name: 'Term 2', start_date: '2027-01-11', end_date: '2027-04-02' },
      ],
    )
    expect(p.name).toBe('2027/2028')
    expect([p.start_date, p.end_date]).toEqual(['2027-09-01', '2028-08-31'])
    expect(p.terms.map((t) => [t.name, t.start_date, t.end_date])).toEqual([
      ['Term 1', '2027-09-07', '2027-12-17'], ['Term 2', '2028-01-11', '2028-04-02'], ['Term 3', '2028-04-26', '2028-07-30'],
    ])
    expect(validateYearAndTerms(p, p.terms).ok).toBe(true)
  })
  it('uses the usual dates when the latest year has no complete set of terms, and handles 29 Feb', () => {
    const p = planNextYear({ name: '2027/2028', start_date: '2027-09-01', end_date: '2028-02-29' }, [])
    expect(p.name).toBe('2028/2029')
    expect(p.end_date).toBe('2029-02-28')
    expect(p.terms).toHaveLength(3)
  })
})
