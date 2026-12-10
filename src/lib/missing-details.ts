// Students whose record is still incomplete (gender or date of birth not entered yet).
export type DetailRow = {
  id: string; admission_no: string; full_name: string; class_id: string | null
  gender: string | null; date_of_birth: string | null
}
export type MissingFilter = 'any' | 'gender' | 'dob'

export const missingGender = (r: DetailRow) => r.gender !== 'male' && r.gender !== 'female'
export const missingDob = (r: DetailRow) => !r.date_of_birth

export function filterMissing(rows: DetailRow[], o: { search: string; classId: string; filter: MissingFilter }, className: (id: string | null) => string): DetailRow[] {
  const q = o.search.trim().toLowerCase().replace(/\s+/g, ' ')
  return rows.filter((r) =>
    (!o.classId || r.class_id === o.classId) &&
    (o.filter === 'gender' ? missingGender(r) : o.filter === 'dob' ? missingDob(r) : missingGender(r) || missingDob(r)) &&
    (!q || [r.full_name, r.admission_no, className(r.class_id)].some((v) => v.toLowerCase().includes(q))),
  )
}

export const countMissing = (rows: DetailRow[]) => ({
  any: rows.filter((r) => missingGender(r) || missingDob(r)).length,
  gender: rows.filter(missingGender).length,
  dob: rows.filter(missingDob).length,
})
