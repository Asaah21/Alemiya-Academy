import { describe, expect, it } from 'vitest'
import { ageYears, asShow, buildRemoval, exportRows, rowComparator, buildRestore, countShows, formatDob, matchesShow, groupByClass, matchesSheetSearch, parseCell, parseDateInput, parsePasted, sheetTotals, type SheetRow } from './class-sheet'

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

describe('dates, gender and paste', () => {
  it('reads dates the way they are typed in Excel', () => {
    for (const v of ['25/03/2018', '25-3-2018', '25.03.2018', '2018-03-25']) expect(parseDateInput(v)).toEqual({ ok: true, value: '2018-03-25' })
    expect(parseDateInput('')).toEqual({ ok: true, value: null })
    expect(parseDateInput('31/02/2018').ok).toBe(false)
    expect(parseDateInput('25/03/18').ok).toBe(false)
    expect(parseCell('date_of_birth', '25/03/2018', '2026-12-15')).toEqual({ ok: true, value: '2018-03-25' })
    expect(parseCell('date_of_birth', '25/03/2030', '2026-12-15').ok).toBe(false)
    expect(formatDob('2018-03-25')).toBe('25/03/2018')
    expect(formatDob(null)).toBe('')
  })
  it('accepts M, F, boy, girl for gender', () => {
    expect(parseCell('gender', 'M')).toEqual({ ok: true, value: 'male' })
    expect(parseCell('gender', ' Female ')).toEqual({ ok: true, value: 'female' })
    expect(parseCell('gender', 'x').ok).toBe(false)
  })
  it('splits pasted Excel cells and leaves a single value alone', () => {
    expect(parsePasted('Ama\tF\n\nKofi\tM\n')).toEqual([['Ama', 'F'], [''], ['Kofi', 'M']])
    expect(parsePasted('Nabango')).toBeNull()
    expect(parsePasted('a\nb')).toEqual([['a'], ['b']])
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

describe('show filters', () => {
  it('filters by fee and by missing details, and reads the web address safely', () => {
    const rows = [row({ gender: 'male', balance: 50 }), row({ fee_status: 'half', owed: 205, balance: 0, paid: 205, guardian_phone: '0241234567', guardian_name: 'K', locality: 'N', date_of_birth: '2019-01-01' }), row({ fee_status: 'scholar' })]
    const c = countShows(rows)
    expect(c).toMatchObject({ all: 3, owing: 1, paid: 1, partial: 1, scholar: 1, nogender: 2, nodob: 2, nophone: 2 })
    expect(matchesShow(rows[0], 'owing')).toBe(true)
    expect(asShow('owing')).toBe('owing')
    expect(asShow('rubbish')).toBe('all')
    expect(asShow(null)).toBe('all')
  })
})

describe('removing and restoring', () => {
  it('needs a sensible date but no reason, and records mistakes clearly', () => {
    expect(buildRemoval('left', '2026-12-01', ' ', '2026-12-15')).toEqual({ ok: true, value: { movement: 'withdrawn', reason: '', moved_on: '2026-12-01' } })
    expect(buildRemoval('mistake', '2026-12-01', '', '2026-12-15')).toMatchObject({ ok: true, value: { reason: 'Entered in error' } })
    expect(buildRemoval('left', '', 'Family moved', '2026-12-15').ok).toBe(false)
    expect(buildRemoval('left', '2027-01-01', 'Family moved', '2026-12-15').ok).toBe(false)
    expect(buildRemoval('left', '2026-12-01', 'Family   moved', '2026-12-15')).toEqual({ ok: true, value: { movement: 'withdrawn', reason: 'Family moved', moved_on: '2026-12-01' } })
    expect(buildRemoval('transfer', '2026-12-01', 'Moved to Bolga', '2026-12-15')).toMatchObject({ ok: true, value: { movement: 'transfer_out' } })
    expect(buildRemoval('mistake', '2026-12-01', 'entered twice', '2026-12-15')).toMatchObject({ ok: true, value: { movement: 'withdrawn', reason: 'Entered in error: entered twice' } })
  })
  it('restoring needs a date but no reason either', () => {
    expect(buildRestore('2026-12-01', '', '2026-12-15')).toEqual({ ok: true, value: { reason: '', moved_on: '2026-12-01' } })
    expect(buildRestore('', '', '2026-12-15').ok).toBe(false)
    expect(buildRestore('2026-12-01', 'Removed by mistake', '2026-12-15')).toEqual({ ok: true, value: { reason: 'Removed by mistake', moved_on: '2026-12-01' } })
  })
})

describe('sorting, age and the Excel list (T44)', () => {
  it('works out completed years', () => {
    expect(ageYears('2018-03-25', '2026-12-27')).toBe(8)
    expect(ageYears('2018-12-28', '2026-12-27')).toBe(7)
    expect(ageYears('2018-12-27', '2026-12-27')).toBe(8)
    expect(ageYears(null)).toBeNull()
    expect(ageYears('2030-01-01', '2026-12-27')).toBeNull()
  })

  it('sorts by balance biggest first and puts blanks last either way', () => {
    const rows = [row({ full_name: 'B', balance: 10 }), row({ full_name: 'A', balance: 300 }), row({ full_name: 'C', balance: 10 })]
    expect(rows.sort(rowComparator('balance', 'desc')).map((r) => r.full_name)).toEqual(['A', 'B', 'C'])
    const dobs = [row({ full_name: 'N', date_of_birth: null }), row({ full_name: 'Old', date_of_birth: '2015-01-01' }), row({ full_name: 'Young', date_of_birth: '2021-01-01' })]
    expect([...dobs].sort(rowComparator('dob', 'asc')).map((r) => r.full_name)).toEqual(['Old', 'Young', 'N'])
    expect([...dobs].sort(rowComparator('dob', 'desc')).map((r) => r.full_name)).toEqual(['Young', 'Old', 'N'])
  })

  it('keeps the chosen order inside each class', () => {
    const rows = [row({ id: '1', full_name: 'Zed', class_id: 'a', balance: 5 }), row({ id: '2', full_name: 'Amy', class_id: 'a', balance: 50 })]
    const g = groupByClass(rows, [{ id: 'a', name: 'KG 1' }], rowComparator('balance', 'desc'))
    expect(g[0].rows.map((r) => r.full_name)).toEqual(['Amy', 'Zed'])
  })

  it('builds the Excel list with a header, class names, numbers and plain-word values', () => {
    const t = exportRows([{ name: 'KG 1', rows: [row({ full_name: 'Ama', gender: 'female', date_of_birth: '2020-05-01', guardian_phone: '0240000000', fee_status: 'half', owed: 205, paid: 100, balance: 105 })] }], '2026-12-27')
    expect(t[0][2]).toBe('Full name')
    expect(t[1]).toEqual(['KG 1', 1, 'Ama', 'Female', '01/05/2020', 6, '', '', '0240000000', 'Partial scholar', 205, 100, 105, 'A1'])
  })
})
