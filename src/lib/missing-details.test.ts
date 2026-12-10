import { describe, expect, it } from 'vitest'
import { countMissing, filterMissing, type DetailRow } from './missing-details'
import { studentStats } from './student-stats'

const r = (o: Partial<DetailRow>): DetailRow => ({ id: 'x', admission_no: 'A1', full_name: 'Ama', class_id: 'c1', gender: 'female', date_of_birth: '2015-03-01', ...o })
const rows = [r({ id: '1' }), r({ id: '2', gender: null, full_name: 'Kofi' }), r({ id: '3', date_of_birth: null }), r({ id: '4', gender: null, date_of_birth: null, class_id: 'c2' })]
const cls = (id: string | null) => (id === 'c2' ? 'Basic 2' : 'Basic 1')

describe('missing details', () => {
  it('counts and filters what is still to be filled in', () => {
    expect(countMissing(rows)).toEqual({ any: 3, gender: 2, dob: 2 })
    const f = (filter: 'any' | 'gender' | 'dob', search = '', classId = '') => filterMissing(rows, { search, classId, filter }, cls).map((x) => x.id)
    expect(f('gender')).toEqual(['2', '4'])
    expect(f('dob')).toEqual(['3', '4'])
    expect(f('any', 'kofi')).toEqual(['2'])
    expect(f('any', '', 'c2')).toEqual(['4'])
  })
})

describe('boys and girls add up to the total once "not entered" is counted', () => {
  it('counts students with no gender separately', () => {
    const s = studentStats([{ class_id: 'c1', gender: 'male' }, { class_id: 'c1', gender: 'female' }, { class_id: 'c1', gender: null }], [{ id: 'c1', name: 'Basic 1' }], [])
    expect([s.total, s.boys, s.girls, s.unstated]).toEqual([3, 1, 1, 1])
    expect(s.classes[0].unstated).toBe(1)
  })
})
