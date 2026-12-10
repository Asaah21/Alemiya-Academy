import { describe, expect, it } from 'vitest'
import { countByFilter, filterOverview, type OverviewRow } from './fee-overview'

const row = (o: Partial<OverviewRow>): OverviewRow => ({ id: 'x', admission_no: 'A1', full_name: 'Ama Mensah', class_id: 'c1', guardian_name: 'Kofi', guardian_phone: '0241234567', fee_status: 'full', owed: 355, paid: 355, balance: 0, ...o })
const rows = [
  row({ id: '1', full_name: 'Ama Mensah', admission_no: 'A001' }),
  row({ id: '2', full_name: 'Kofi Boateng', admission_no: 'A002', paid: 100, balance: 255, class_id: 'c2' }),
  row({ id: '3', full_name: 'Esi Owusu', admission_no: 'A003', fee_status: 'half', owed: 177.5, paid: 100, balance: 77.5 }),
  row({ id: '4', full_name: 'Yaw Asante', admission_no: 'A004', fee_status: 'scholar', owed: 0, paid: 0, balance: 0 }),
]
const cls = (id: string | null) => (id === 'c1' ? 'Basic 1' : id === 'c2' ? 'Basic 2' : '')
const ids = (f: ReturnType<typeof filterOverview>) => f.map((r) => r.id)

describe('fee overview', () => {
  it('filters by owing, paid up, partial scholar and scholar (a partial scholar can also be owing)', () => {
    const f = (filter: 'all' | 'owing' | 'paid' | 'partial' | 'scholar') => ids(filterOverview(rows, { search: '', classId: '', filter }, cls))
    expect(f('owing')).toEqual(['2', '3'])
    expect(f('paid')).toEqual(['1'])
    expect(f('partial')).toEqual(['3'])
    expect(f('scholar')).toEqual(['4'])
    expect(f('all')).toHaveLength(4)
  })
  it('searches name, admission number, guardian, phone and class, and combines with the class and status filters', () => {
    const s = (search: string, classId = '', filter: 'all' | 'owing' = 'all') => ids(filterOverview(rows, { search, classId, filter }, cls))
    expect(s('boateng')).toEqual(['2'])
    expect(s('a003')).toEqual(['3'])
    expect(s('0241234567')).toHaveLength(4)
    expect(s('basic 2')).toEqual(['2'])
    expect(s('  ama   mensah ')).toEqual(['1'])
    expect(s('', 'c1', 'owing')).toEqual(['3'])
  })
  it('counts each group', () => {
    expect(countByFilter(rows)).toEqual({ all: 4, owing: 2, paid: 1, partial: 1, scholar: 1 })
  })
})

import { overviewTotals } from './fee-overview'
import { filterStudents } from './students'
describe('scholar search and totals', () => {
  it('finds scholars and partial scholars by typing the words', () => {
    const s = (q: string) => ids(filterOverview(rows, { search: q, classId: '', filter: 'all' }, cls))
    expect(s('scholar')).toEqual(['3', '4'])
    expect(s('partial')).toEqual(['3'])
    expect(s('owing')).toEqual(['2', '3'])
    const stu = [{ ...rows[0], status: 'active' }, { ...rows[2], status: 'active' }, { ...rows[3], status: 'active' }]
    expect(filterStudents(stu, { search: 'partial', classId: '', status: '' }).map((x) => x.id)).toEqual(['3'])
    expect(filterStudents(stu, { search: 'scholar', classId: '', status: '' }).map((x) => x.id)).toEqual(['3', '4'])
  })
  it('expected fees drop when a student becomes a scholar or partial scholar', () => {
    expect(overviewTotals(rows)).toEqual({ students: 4, expected: 355 + 355 + 177.5 + 0, collected: 355 + 100 + 100, outstanding: 255 + 77.5 })
    expect(overviewTotals([row({ fee_status: 'half', owed: 205, paid: 0, balance: 205 })]).expected).toBe(205)
  })
})
