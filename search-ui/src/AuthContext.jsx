import { createContext, useContext, useState, useEffect, useCallback } from 'react'
import {
  authMe, authLogin, authRegister, authLogout, authRefresh,
  getSavedIds, saveItem as apiSave, unsaveItem as apiUnsave,
} from './api.js'

const AuthContext = createContext(null)

// What a saved licitación keeps of the result it was saved from, for the "Licitaciones guardadas"
// page (the saved list has no search index behind it).
const SNAPSHOT_FIELDS = [
  'expediente', 'contracting_authority', 'org_top_level', 'contract_type', 'procedure', 'status_label',
  'result_label', 'budget_amount', 'estimated_value', 'awarded_amount', 'cpv', 'adjudicatario',
  'nuts_label', 'city', 'publication_date', 'submission_deadline', 'source_url',
]
export function snapshotOf(item) {
  const out = {}
  for (const k of SNAPSHOT_FIELDS) if (item[k] != null && item[k] !== '') out[k] = item[k]
  return out
}

export function AuthProvider({ children }) {
  // undefined = still checking cookie; null = not logged in; object = logged in
  const [user, setUser] = useState(undefined)
  const [savedIds, setSavedIds] = useState(new Set())

  // A session that could not be renewed (authFetch.js), or an email taken off the list: sign in again.
  useEffect(() => {
    const expired = () => { setUser(null); setSavedIds(new Set()) }
    window.addEventListener('auth:expired', expired)
    return () => window.removeEventListener('auth:expired', expired)
  }, [])

  // On mount: check if already logged in via cookie.
  useEffect(() => {
    authMe()
      .then((u) => {
        setUser(u)
        return getSavedIds()
      })
      .then((data) => setSavedIds(new Set(data.ids || [])))
      .catch(() => {
        // Try refreshing the access token
        authRefresh()
          .then((ok) => {
            if (!ok) { setUser(null); return }
            return authMe()
              .then((u) => { setUser(u); return getSavedIds() })
              .then((data) => setSavedIds(new Set(data.ids || [])))
          })
          .catch(() => setUser(null))
      })
  }, [])

  const login = useCallback(async (email, password) => {
    const u = await authLogin(email, password)
    setUser(u)
    try {
      const data = await getSavedIds()
      setSavedIds(new Set(data.ids || []))
    } catch { /* fresh user, no saves */ }
    return u
  }, [])

  const register = useCallback(async ({ email, password, display_name, code }) => {
    const u = await authRegister({ email, password, display_name, code })
    setUser(u)
    setSavedIds(new Set())
    return u
  }, [])

  const logout = useCallback(async () => {
    try { await authLogout() } catch { /* best-effort */ }
    setUser(null)
    setSavedIds(new Set())
  }, [])

  // Re-read the profile (after an edit on Mi perfil).
  const reloadUser = useCallback(async () => {
    const u = await authMe()
    setUser(u)
    return u
  }, [])

  // A licitación removed from the "Licitaciones guardadas" page.
  const forgetSaved = useCallback((id) => {
    setSavedIds((prev) => { const next = new Set(prev); next.delete(id); return next })
  }, [])

  const toggleSave = useCallback(async (item) => {
    const id = item._id || item.syndication_id
    if (!id) return
    const wasSaved = savedIds.has(id)

    // Optimistic UI update
    setSavedIds((prev) => {
      const next = new Set(prev)
      wasSaved ? next.delete(id) : next.add(id)
      return next
    })

    try {
      if (wasSaved) {
        await apiUnsave(id)
      } else {
        await apiSave({
          item_id: id,
          syndication_id: item.syndication_id || null,
          title: item.title || null,
          snapshot: snapshotOf(item),
        })
      }
    } catch {
      // Revert on error
      setSavedIds((prev) => {
        const next = new Set(prev)
        wasSaved ? next.add(id) : next.delete(id)
        return next
      })
    }
  }, [savedIds])

  return (
    <AuthContext.Provider value={{ user, setUser, reloadUser, savedIds, forgetSaved, login, register, logout, toggleSave }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (ctx === null) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
