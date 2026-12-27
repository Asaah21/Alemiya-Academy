import { describe, expect, it } from 'vitest'
import { cashTotal, classesMissingAttendance, classFees, genderSplit, staffPresent } from './home'

describe('home helpers', () => {
  it('lists classes with no attendance this week', () => {
    const cs = [{ id: 'a', name: 'Basic 1' }, { id: 'b', name: 'Basic 2' }]
    expect(classesMissingAttendance(cs, ['a'])).toEqual([{ id: 'b', name: 'Basic 2' }])
    expect(classesMissingAttendance(cs, ['a', 'b'])).toEqual([])
  })
  it('adds only valid payments', () => {
    expect(cashTotal([{ amount: '10.10', status: 'valid' }, { amount: 20.2, status: 'valid' }, { amount: 99, status: 'void' }])).toBe(30.3)
  })
})

describe('dashboard figures', () => {
  it('counts boys and girls and ignores blanks', () => {
    expect(genderSplit([{ gender: 'male' }, { gender: 'female' }, { gender: 'female' }, { gender: null }, { gender: '' }])).toEqual({ boys: 1, girls: 2 })
  })

  it('staff present is empty until attendance is marked, and counts late as present', () => {
    expect(staffPresent([])).toBeNull()
    expect(staffPresent([{ status: 'present' }, { status: 'late' }, { status: 'absent' }, { status: 'permission' }])).toBe(2)
  })

  it('works out fees expected, collected and the percentage for each class', () => {
    const m = classFees([
      { class_id: 'a', owed: 355, paid: 355 },
      { class_id: 'a', owed: 355, paid: 0 },
      { class_id: 'b', owed: 0, paid: 0 },
      { class_id: null, owed: 345, paid: 345 },
    ])
    expect(m.get('a')).toEqual({ owed: 710, paid: 355, pct: 50 })
    expect(m.get('b')?.pct).toBeNull()
    expect(m.size).toBe(2)
  })

  it('never shows more than 100% when a class has paid more than it owes', () => {
    expect(classFees([{ class_id: 'a', owed: 345, paid: 400 }]).get('a')?.pct).toBe(100)
  })
})
