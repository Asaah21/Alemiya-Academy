import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { supabase } from '../../lib/supabase'

export type CurrentTerm = { id: string; name: string; start_date: string; end_date: string; year_id: string; year_name: string }

type SchoolContextValue = {
  schoolName: string
  logoUrl: string | null
  currentTerm: CurrentTerm | null
  partialScholarFee: number
  loaded: boolean
  reload: () => Promise<void>
}

const SchoolContext = createContext<SchoolContextValue>({
  schoolName: '',
  logoUrl: null,
  currentTerm: null,
  partialScholarFee: 205,
  loaded: false,
  reload: async () => {},
})

// Loads the school name and the current term once after login, so every screen can show them.
export function SchoolProvider({ children }: { children: ReactNode }) {
  const { state } = useAuth()
  const ready = state.status === 'ready'
  const [schoolName, setSchoolName] = useState('')
  const [logoUrl, setLogoUrl] = useState<string | null>(null)
  const [currentTerm, setCurrentTerm] = useState<CurrentTerm | null>(null)
  const [partialScholarFee, setPartialScholarFee] = useState(205)
  const [loaded, setLoaded] = useState(false)

  const reload = useCallback(async () => {
    if (!supabase) return
    const [s, t] = await Promise.all([
      supabase.from('settings').select('school_name, logo_url, partial_scholar_fee').maybeSingle(),
      supabase
        .from('terms')
        .select('id, name, start_date, end_date, academic_year_id, academic_years(name)')
        .eq('is_current', true)
        .maybeSingle(),
    ])
    setSchoolName(s.data?.school_name ?? '')
    setLogoUrl(s.data?.logo_url ?? null)
    setPartialScholarFee(Number(s.data?.partial_scholar_fee ?? 205))
    const row = t.data as { id: string; name: string; start_date: string; end_date: string; academic_year_id: string; academic_years: { name: string } | { name: string }[] | null } | null
    if (row) {
      const y = Array.isArray(row.academic_years) ? row.academic_years[0] : row.academic_years
      setCurrentTerm({ id: row.id, name: row.name, start_date: row.start_date, end_date: row.end_date, year_id: row.academic_year_id, year_name: y?.name ?? '' })
    } else {
      setCurrentTerm(null)
    }
    setLoaded(true)
  }, [])

  useEffect(() => {
    if (ready) reload()
    else {
      setSchoolName('')
      setLogoUrl(null)
      setCurrentTerm(null)
      setLoaded(false)
    }
  }, [ready, reload])

  const value = useMemo(() => ({ schoolName, logoUrl, currentTerm, partialScholarFee, loaded, reload }), [schoolName, logoUrl, currentTerm, partialScholarFee, loaded, reload])
  return <SchoolContext.Provider value={value}>{children}</SchoolContext.Provider>
}

export function useSchool(): SchoolContextValue {
  return useContext(SchoolContext)
}
