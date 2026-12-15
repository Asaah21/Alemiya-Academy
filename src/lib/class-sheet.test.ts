import { describe, expect, it } from 'vitest'
import { groupByClass, matchesSheetSearch, parseCell, sheetTotals, type SheetRow } from './class-sheet'

const row = (o: Partial<SheetRow>): SheetRow => ({ id: 'x', admission_no: 'A1', full_name: 'Ama', class_id: 'c1', gender: null, date_of_birth: null, locality: null, guardian_name: null, guardian_phone: null, fee_status: 'full', owed: 0, paid: 0, balance: 0, ...o })

describe('parseCell', () => {
  it('cleans names and refuses bad ones', () => {
    expect(parseCell('full_name', '  Ama   Mensah ')).toEqual({ ok: true, value: 'Ama Mensah' })
    expect(parseCell('full_name', '12').ok).toBe(false)
  })
  it('allows blank optional cells as null', () => {
    for (const f of ['locality', 'guardian_name', 'guardian_phone', 'date_of_birth', 'gender'] as const) expect(parseCell(f, '')).toEqual({ ok: true, value: null })
  })
  it('checks phone, date of birth, gender and status', () => {
    expect(parseCell('guardian_phone', '+233 24 123 4567')).toEqual({ ok: true, value: '0241234567' })
    expect(parseCell('guardian_phone', '024').ok).toBe(false)
    expect(parseCell('date_of_birth', '2999-01-01', '2026-12-15').ok).toBe(false)
    expect(parseCell('date_of_birth', '2018-05-04', '2026-12-15')).toEqual({ ok: true, value: '2018-05-04' })
    expect(parseCell('gender', 'female')).toEqual({ ok: true, value: 'female' })
    expect(parseCell('gender', 'x').ok).toBe(false)
    expect(parseCell('fee_status', 'half')).toEqual({ ok: true, value: 'half' })
    expect(parseCell('fee_status', 'bogus').ok).toBe(false)
  })
  it('does not allow a blank admission number or class', () => {
    expect(parseCell('admission_no', ' alm-2026-001 ')).toEqual({ ok: true, value: 'ALM-2026-001' })
    expect(parseCell('admission_no', '').ok).toBe(false)
    expect(parseCell('class_id', '').ok).toBe(false)
  })
})

describe('groupByClass and totals', () => {
  const classes = [{ id: 'c1', name: 'Nursery 1' }, { id: 'c2', name: 'Nursery 2' }]
  it('keeps class order, sorts names, puts unplaced pupils last, and keeps empty classes', () => {
    const g = groupByClass([row({ id: '1', full_name: 'Zed' }), row({ id: '2', full_name: 'Abi' }), row({ id: '3', full_name: 'Lost', class_id: null })], classes)
    expect(g.map((x) => [x.name, x.rows.map((r) => r.full_name)])).toEqual([['Nursery 1', ['Abi', 'Zed']], ['Nursery 2', []], ['No class', ['Lost']]])
  })
  it('counts boys, girls, missing gender and date of birth, and money', () => {
    const t = sheetTotals([row({ gender: 'male', date_of_birth: '2019-01-01', owed: 355, paid: 300, balance: 55 }), row({ gender: 'female' }), row({})])
    expect(t).toEqual({ students: 3, boys: 1, girls: 1, noGender: 1, noDob: 2, owed: 355, paid: 300, balance: 55 })
  })
})

describe('matchesSheetSearch', () => {
  it('searches name, locality, guardian and phone', () => {
    const r = row({ full_name: 'Ama Mensah', locality: 'Nabango', guardian_name: 'Kofi', guardian_phone: '0241234567' })
    for (const q of ['mensah', 'nabango', 'kofi', '0241', '']) expect(matchesSheetSearch(r, q)).toBe(true)
    expect(matchesSheetSearch(r, 'zzz')).toBe(false)
  })
})
