import { describe, expect, it } from 'vitest'
import { ageOn, runChecks, similarity, totalFindings, type CheckRow } from './data-check'

const cn = (id: string | null) => ({ a: 'Basic 1', b: 'Basic 2' } as Record<string, string>)[id ?? ''] ?? ''
const row = (o: Partial<CheckRow>): CheckRow => ({ id: Math.random().toString(36).slice(2), full_name: 'Ama Mensah', admission_no: 'x', class_id: 'a', gender: 'female', date_of_birth: '2018-05-01', locality: 'Nabango', guardian_name: 'Kofi', guardian_phone: '0241234567', fee_status: 'full', owed: 345, paid: 345, balance: 0, ...o })
const find = (s: ReturnType<typeof runChecks>, k: string) => s.find((x) => x.key === k)

describe('runChecks', () => {
  it('is quiet when everything is complete', () => {
    expect(totalFindings(runChecks([row({ full_name: 'Ama Mensah' }), row({ full_name: 'Kofi Boateng' })], cn, '2026-12-15'))).toBe(0)
  })
  it('finds the same name in different classes and in the same class, in any word order', () => {
    const s = runChecks([row({ full_name: 'Ama Mensah', class_id: 'a' }), row({ full_name: 'mensah ama', class_id: 'b' }), row({ full_name: 'Kofi Asare' }), row({ full_name: 'Kofi Asare' })], cn)
    const items = find(s, 'same')!.items
    expect(items).toHaveLength(2)
    expect(items.some((i) => i.text.includes('different classes'))).toBe(true)
    expect(items.some((i) => i.text.includes('same class'))).toBe(true)
  })
  it('finds names spelled almost the same but not unrelated names', () => {
    const s = runChecks([row({ full_name: 'Adagwine Survival' }), row({ full_name: 'Adagwine Suvival' }), row({ full_name: 'Kofi Boateng' })], cn)
    expect(find(s, 'near')!.items).toHaveLength(1)
  })
  it('lists missing details with a link to fix them in the sheet', () => {
    const s = runChecks([row({ gender: null, date_of_birth: null, guardian_phone: null, class_id: null })], cn)
    expect(find(s, 'nogender')!.sheetLink).toBe('/students?show=nogender')
    for (const k of ['nodob', 'noclass', 'nophone']) expect(find(s, k)!.items).toHaveLength(1)
    expect(find(s, 'noguardian')).toBeUndefined()
  })
  it('flags impossible ages and a child far older than the class', () => {
    const kids = Array.from({ length: 6 }, (_, i) => row({ full_name: `Child Number${'x'.repeat(i)}`, date_of_birth: '2019-03-03' }))
    const s = runChecks([...kids, row({ full_name: 'Old Boy', date_of_birth: '2012-01-01' }), row({ full_name: 'Baby Born', date_of_birth: '2026-01-01' })], cn, '2026-12-15')
    expect(find(s, 'age')!.items.map((i) => i.text).join('|')).toMatch(/Old Boy.*14|Old Boy.*mostly/)
    expect(find(s, 'age')!.items.some((i) => i.text.includes('Baby Born'))).toBe(true)
  })
  it('lists concessions, classes with no fees and overpayments', () => {
    const s = runChecks([row({ fee_status: 'half', owed: 205 }), row({ full_name: 'No Fees', owed: 0, paid: 0 }), row({ full_name: 'Ahead One', balance: -50 })], cn)
    expect(find(s, 'concession')!.items[0].text).toContain('partial scholar')
    expect(find(s, 'nofee')!.items).toHaveLength(1)
    expect(find(s, 'ahead')!.items[0].text).toContain('50.00')
  })
})
describe('helpers', () => {
  it('similarity and age', () => {
    expect(similarity('abc', 'abc')).toBe(1)
    expect(similarity('adagwine survival', 'adagwine suvival')).toBeGreaterThan(0.9)
    expect(similarity('abc', 'xyz')).toBeLessThan(0.5)
    expect(ageOn('2018-12-16', '2026-12-15')).toBe(7)
    expect(ageOn('2018-12-15', '2026-12-15')).toBe(8)
  })
})
