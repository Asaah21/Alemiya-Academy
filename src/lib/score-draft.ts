// Autosave helpers for the Enter Scores screen: a copy of what is typed is kept in this browser (so a refresh, a flat
// battery or a dropped signal loses nothing), and only the changed, valid lines are sent to the database.
import type { ImportEntry } from './score-import'

export const draftKey = (termId: string, classId: string, subjectId: string) => `scores-draft:${termId}:${classId}:${subjectId}`

export function readDraft(key: string): Record<string, ImportEntry> {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '{}')
    return v && typeof v === 'object' ? v : {}
  } catch { return {} }
}
export function writeDraft(key: string, draft: Record<string, ImportEntry>) {
  try {
    if (Object.keys(draft).length === 0) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(draft))
  } catch { /* storage full or blocked: autosave to the database still works */ }
}

export const entrySig = (e: ImportEntry | undefined) => (e ? `${e.c.trim()}|${e.x.trim()}|${e.absent ? 1 : 0}` : '||0')

/** Student ids whose boxes differ from what is already saved. */
export function changedIds(entries: Record<string, ImportEntry>, saved: Record<string, string>): string[] {
  return Object.keys(entries).filter((id) => entrySig(entries[id]) !== (saved[id] ?? '||0'))
}
