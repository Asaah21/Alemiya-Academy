import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'

type Subject = { id: string; name: string }

// Subjects have just a name. Which classes take a subject is set in Set up, Classes.
export default function Subjects() {
  const [subjects, setSubjects] = useState<Subject[]>([])
  const [used, setUsed] = useState<Map<string, number>>(new Map()) // subject id -> number of classes
  const [name, setName] = useState('')
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const refresh = useCallback(async () => {
    const [s, cs] = await Promise.all([
      supabase!.from('subjects').select('id, name').order('name'),
      supabase!.from('class_subjects').select('subject_id'),
    ])
    setSubjects((s.data as Subject[]) ?? [])
    const m = new Map<string, number>()
    for (const r of (cs.data as { subject_id: string }[]) ?? []) m.set(r.subject_id, (m.get(r.subject_id) ?? 0) + 1)
    setUsed(m)
  }, [])
  useEffect(() => { refresh() }, [refresh])

  const clean = (t: string) => t.trim().replace(/\s+/g, ' ')

  async function add(e: FormEvent) {
    e.preventDefault()
    const n = clean(name)
    if (n.length < 2) return setMsg({ ok: false, text: 'Enter the subject name.' })
    if (n.length > 60) return setMsg({ ok: false, text: 'The subject name is too long.' })
    const { error } = await supabase!.from('subjects').insert({ name: n })
    if (error) return setMsg({ ok: false, text: error.code === '23505' ? 'This subject already exists.' : 'Could not save.' })
    setName('')
    setMsg({ ok: true, text: `${n} added. Tick it for the classes that take it (Set up, Classes).` })
    refresh()
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault()
    if (!editing) return
    const n = clean(editing.name)
    if (n.length < 2) return setMsg({ ok: false, text: 'Enter the subject name.' })
    if (n.length > 60) return setMsg({ ok: false, text: 'The subject name is too long.' })
    const { error } = await supabase!.from('subjects').update({ name: n }).eq('id', editing.id)
    if (error) return setMsg({ ok: false, text: error.code === '23505' ? 'Another subject already has this name.' : 'Could not save.' })
    setEditing(null)
    setMsg({ ok: true, text: 'Saved. Report cards show the new name.' })
    refresh()
  }

  async function remove(s: Subject) {
    // A subject with scores cannot be deleted: the scores would lose their subject. Take it off the classes instead.
    const sc = await supabase!.from('scores').select('id', { count: 'exact', head: true }).eq('subject_id', s.id)
    if (sc.error) return setMsg({ ok: false, text: 'Could not check the scores. Please try again.' })
    if ((sc.count ?? 0) > 0) return setMsg({ ok: false, text: `${s.name} has ${sc.count} score${sc.count === 1 ? '' : 's'} recorded, so it cannot be deleted. Untick it for its classes in Set up, Classes instead.` })
    const n = used.get(s.id) ?? 0
    if (!window.confirm(n > 0 ? `Delete ${s.name}? It will be removed from ${n} class${n === 1 ? '' : 'es'}.` : `Delete ${s.name}?`)) return
    const { error } = await supabase!.from('subjects').delete().eq('id', s.id)
    setMsg(error ? { ok: false, text: 'Could not delete this subject.' } : { ok: true, text: `${s.name} deleted.` })
    refresh()
  }

  const input = 'rounded-lg border border-slate-300 p-3 text-base'
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold tracking-tight text-slate-900">Subjects</h1>
      {msg && <p className={`rounded-xl p-4 text-sm ${msg.ok ? 'bg-green-100 text-green-900' : 'bg-red-100 text-red-800'}`}>{msg.text}</p>}
      <form onSubmit={add} className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="font-semibold">Add a subject</h2>
        <input placeholder="Mathematics" value={name} onChange={(e) => setName(e.target.value)} className={input} />
        <button className="rounded-lg bg-brand p-3 font-semibold text-white">Add subject</button>
      </form>
      <ul className="flex flex-col gap-2">
        {subjects.length === 0 && <li className="rounded-xl border border-slate-200 bg-white p-4 text-slate-600 shadow-sm">No subjects yet.</li>}
        {subjects.map((s) => (
          <li key={s.id} className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
            {editing?.id === s.id ? (
              <form onSubmit={saveEdit} className="flex flex-col gap-2">
                <input aria-label="Subject name" autoFocus value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className={input} />
                <div className="flex gap-2">
                  <button className="flex-1 rounded-lg bg-brand p-3 font-bold text-white">Save</button>
                  <button type="button" onClick={() => setEditing(null)} className="rounded-lg border border-slate-300 px-4">Cancel</button>
                </div>
              </form>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <p><span className="block font-medium">{s.name}</span><span className="text-sm text-slate-600">{used.get(s.id) ? `Taken by ${used.get(s.id)} class${used.get(s.id) === 1 ? '' : 'es'}` : 'Not used by any class yet'}</span></p>
                <span className="flex gap-2 text-sm">
                  <button onClick={() => { setEditing({ id: s.id, name: s.name }); setMsg(null) }} className="rounded-lg border border-slate-300 px-3 py-2">Edit</button>
                  <button onClick={() => remove(s)} className="rounded-lg border border-red-300 px-3 py-2 text-red-700">Delete</button>
                </span>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
