// The school's standard classes, subjects, fees and grading, taken from its paper report cards.
// Everything here is only a starting point: the Admin can rename, add and remove classes and subjects in Set up.

export type Section = 'preschool' | 'primary'

export const SECTION_LABELS: Record<Section, string> = { preschool: 'Pre-school', primary: 'Primary' }

// Subjects in the order they are printed on the paper cards.
export const PRESCHOOL_SUBJECTS = [
  'Literacy Skills', 'Numeracy Skills', 'Creative Art', 'Our World and Our People', 'Natural Science',
  'Writing Skills', 'Environmental Studies', 'Colouring', 'Practical Life', 'Phonics',
]
export const PRIMARY_SUBJECTS = [
  'English Language', 'Mathematics', 'Integrated Science', 'Creative Art', 'Religious and Moral Education',
  'History', 'Information and Communication Technology', 'Our World and Our People',
]
export const STANDARD_SUBJECTS: Record<Section, string[]> = { preschool: PRESCHOOL_SUBJECTS, primary: PRIMARY_SUBJECTS }

// There is no Creche. Nursery and KG are pre-school; everything else uses the primary card.
export const STANDARD_CLASSES: { name: string; section: Section }[] = [
  { name: 'Nursery 1', section: 'preschool' },
  { name: 'Nursery 2', section: 'preschool' },
  { name: 'KG 1', section: 'preschool' },
  { name: 'KG 2', section: 'preschool' },
  { name: 'Basic 1', section: 'primary' },
  { name: 'Basic 2', section: 'primary' },
  { name: 'Basic 3', section: 'primary' },
  { name: 'Basic 4', section: 'primary' },
  { name: 'Basic 5', section: 'primary' },
  { name: 'Basic 6', section: 'primary' },
  { name: 'JHS 1', section: 'primary' },
  { name: 'JHS 2', section: 'primary' },
  { name: 'JHS 3', section: 'primary' },
]

// School fees for one term, in cedis.
export const STANDARD_FEES: Record<Section, number> = { preschool: 345, primary: 355 }
export const FEE_NAME = 'School fees'

// Guesses a class's section from its name, for a class the Admin adds by hand.
export function sectionFromName(name: string): Section {
  return /^\s*(nursery|kg|kindergarten|pre)/i.test(name) ? 'preschool' : 'primary'
}

// Lists subjects the way the paper card does: the standard order first, any extra subject after, by name.
export function sortSubjects<T extends { name: string }>(subjects: T[], section: Section): T[] {
  const order = new Map(STANDARD_SUBJECTS[section].map((n, i) => [n.toLowerCase(), i]))
  const rank = (s: T) => order.get(s.name.trim().toLowerCase()) ?? 1000
  return [...subjects].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
}

// "Nursery 2" -> the KG and Nursery blanks of the pre-school card; any other name is printed as it is.
export function preschoolBlanks(className: string): { kg: string; nursery: string; other: string } {
  const m = /^\s*(kg|nursery)\s*(\d+)\s*$/i.exec(className)
  if (!m) return { kg: '', nursery: '', other: className }
  return m[1].toLowerCase() === 'kg' ? { kg: m[2], nursery: '', other: '' } : { kg: '', nursery: m[2], other: '' }
}

// The school's grading scale (WASSCE style), as printed at the bottom of every report card.
export const WASSCE_SCALE: { min_score: number; max_score: number; grade: string; remark: string }[] = [
  { min_score: 90, max_score: 100, grade: '1', remark: 'Excellent' },
  { min_score: 80, max_score: 89, grade: '2', remark: 'V. Good' },
  { min_score: 70, max_score: 79, grade: '3', remark: 'Good' },
  { min_score: 60, max_score: 69, grade: '4', remark: 'Good' },
  { min_score: 55, max_score: 59, grade: '5', remark: 'Credit' },
  { min_score: 50, max_score: 54, grade: '6', remark: 'Credit' },
  { min_score: 40, max_score: 49, grade: '7', remark: 'Pass' },
  { min_score: 35, max_score: 39, grade: '8', remark: 'Fail' },
  { min_score: 0, max_score: 34, grade: '9', remark: 'Fail' },
]
