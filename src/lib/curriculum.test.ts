import { describe, expect, it } from 'vitest'
import { PRESCHOOL_SUBJECTS, PRIMARY_SUBJECTS, STANDARD_CLASSES, STANDARD_FEES, WASSCE_SCALE, preschoolBlanks, sectionFromName, sortSubjects } from './curriculum'
import { gaps } from './grades'

describe('the standard classes', () => {
  it('has 13 classes, Nursery 1 to JHS 3, and no Creche', () => {
    expect(STANDARD_CLASSES).toHaveLength(13)
    expect(STANDARD_CLASSES.some((c) => /creche/i.test(c.name))).toBe(false)
    expect(STANDARD_CLASSES[0].name).toBe('Nursery 1')
    expect(STANDARD_CLASSES[12].name).toBe('JHS 3')
  })
  it('puts Nursery and KG on the pre-school card and the rest on the primary card', () => {
    expect(STANDARD_CLASSES.filter((c) => c.section === 'preschool').map((c) => c.name)).toEqual(['Nursery 1', 'Nursery 2', 'KG 1', 'KG 2'])
  })
  it('guesses the section from a class name', () => {
    expect(sectionFromName('Nursery 3')).toBe('preschool')
    expect(sectionFromName('KG 2')).toBe('preschool')
    expect(sectionFromName('Basic 7')).toBe('primary')
  })
})

describe('subjects and fees from the paper cards', () => {
  it('lists the 10 pre-school and 8 primary subjects', () => {
    expect(PRESCHOOL_SUBJECTS).toHaveLength(10)
    expect(PRIMARY_SUBJECTS).toHaveLength(8)
  })
  it('fees are 355 for pre-school and 345 for primary', () => {
    expect(STANDARD_FEES).toEqual({ preschool: 355, primary: 345 })
  })
  it('sorts subjects in card order, extra subjects last', () => {
    const names = ['History', 'Computing', 'English Language', 'Mathematics'].map((name) => ({ name }))
    expect(sortSubjects(names, 'primary').map((s) => s.name)).toEqual(['English Language', 'Mathematics', 'History', 'Computing'])
  })
  it('fills the KG and Nursery blanks of the pre-school card', () => {
    expect(preschoolBlanks('Nursery 2')).toEqual({ kg: '', nursery: '2', other: '' })
    expect(preschoolBlanks('KG 1')).toEqual({ kg: '1', nursery: '', other: '' })
    expect(preschoolBlanks('Reception').other).toBe('Reception')
  })
})

describe('the WASSCE grading scale', () => {
  it('has the nine bands of the report card with no gaps', () => {
    expect(WASSCE_SCALE.map((b) => `${b.min_score}-${b.max_score}:${b.grade}:${b.remark}`)).toEqual([
      '90-100:1:Excellent', '80-89:2:V. Good', '70-79:3:Good', '60-69:4:Good', '55-59:5:Credit', '50-54:6:Credit', '40-49:7:Pass', '35-39:8:Fail', '0-34:9:Fail',
    ])
    expect(gaps(WASSCE_SCALE)).toEqual([])
  })
})
