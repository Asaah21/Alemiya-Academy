import { describe, expect, it } from 'vitest'
import { importScores, parseTable, scoreTemplate } from './score-import'
import { changedIds, entrySig } from './score-draft'

const students = [
  { id: 'a', full_name: 'Ama Mensah', admission_no: 'A001' },
  { id: 'b', full_name: 'Kofi, Jr', admission_no: 'A002' },
  { id: 'c', full_name: 'Yaw Boateng', admission_no: 'A003' },
]
const blank = Object.fromEntries(students.map((s) => [s.id, { c: '', x: '', absent: false }]))

describe('parseTable', () => {
  it('reads quoted cells, CRLF, a BOM and semicolon or tab separators', () => {
    expect(parseTable('﻿a,"b,c"\r\n1,2\r\n')).toEqual([['a', 'b,c'], ['1', '2']])
    expect(parseTable('a;b\n1;2')).toEqual([['a', 'b'], ['1', '2']])
    expect(parseTable('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']])
  })
})

describe('scoreTemplate and importScores', () => {
  it('a downloaded sheet, filled in, comes back in', () => {
    const sheet = scoreTemplate(students, blank)
    expect(sheet).toContain('"Kofi, Jr"')
    const filled = sheet.replace('A001,Ama Mensah,,,', 'A001,Ama Mensah,64,80.5,').replace('A003,Yaw Boateng,,,', 'A003,Yaw Boateng,,,yes')
    const r = importScores(filled, students, blank)
    expect(r.filled).toBe(3)
    expect(r.entries.a).toEqual({ c: '64', x: '80.5', absent: false })
    expect(r.entries.c).toEqual({ c: '', x: '', absent: true })
    expect(r.entries.b).toEqual({ c: '', x: '', absent: false })
  })

  it('matches by admission number first, then by a unique name, and reports the rest', () => {
    const csv = 'Student name,Class mark,Exam mark\nama  mensah,50,60\nNobody,1,2\n'
    const r = importScores(csv, students, blank)
    expect(r.entries.a).toEqual({ c: '50', x: '60', absent: false })
    expect(r.unmatched).toEqual(['Nobody'])
    const r2 = importScores('Admission no,Class mark,Exam mark\na002,70,71\nA002,1,1', students, blank)
    expect(r2.entries.b).toEqual({ c: '70', x: '71', absent: false })
    expect(r2.problems[0]).toMatch(/twice/)
  })

  it('keeps students not in the file as they were, and explains a file without the right columns', () => {
    const cur = { ...blank, c: { c: '10', x: '20', absent: false } }
    expect(importScores('Admission no,Class mark,Exam mark\nA001,1,2', students, cur).entries.c).toEqual({ c: '10', x: '20', absent: false })
    expect(importScores('hello\nworld', students, blank).problems[0]).toMatch(/first line/)
    expect(importScores('', students, blank).problems[0]).toMatch(/empty/)
  })
})

describe('draft helpers', () => {
  it('finds only what differs from the saved copy', () => {
    const saved = { a: entrySig({ c: '1', x: '2', absent: false }), b: entrySig(undefined) }
    const entries = { a: { c: '1', x: '2', absent: false }, b: { c: '5', x: '', absent: false }, c: { c: '', x: '', absent: false } }
    expect(changedIds(entries, saved)).toEqual(['b'])
  })
})
