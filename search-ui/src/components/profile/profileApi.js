// search-ui/src/components/profile/profileApi.js — what the profile pages ask the API: the profile itself
// (graph sums), its place in the public registers, a company's competitors (graph) and its competitors by
// similar contracts (stored vectors).
import { buildQuery } from '../../api.js'

const BASE = (import.meta.env.VITE_API_BASE || '/placsprag').replace(/\/$/, '')

async function get(path, params = {}, signal) {
  const qs = buildQuery(params)
  const r = await fetch(`${BASE}${path}${qs ? `?${qs}` : ''}`, { signal, credentials: 'include' })
  const data = await r.json().catch(() => ({}))
  if (!r.ok) {
    const e = new Error(typeof data.detail === 'string' ? data.detail : r.statusText || 'request failed')
    e.status = r.status
    throw e
  }
  return data
}

// search-api/profile_shape.py authority_profile / company_profile; scope 'tree': an órgano with those that
// depend on it
export const getProfile = (kind, id, signal, scope = 'self') => get('/api/graph/profile', { kind, id, ...(scope === 'tree' ? { scope } : {}) }, signal)
// search-api/structure_shape.py: what the public registers (DIR3, INVENTE) say and whom they tie it to
export const getStructure = (kind, id, signal) => get('/api/graph/structure', { kind, id }, signal)
// {by, rivals: [...]}: by 'bids' (same lots) or 'cpv' (same CPV codes)
export const getRivals = (id, by, signal) => get('/api/graph/profile/rivals', { id, by }, signal)
// {rivals: [{id, name, contracts, similarity, example, example_id}], from}
export const getSimilarRivals = (nif, signal) => get(`/api/profile/company/${encodeURIComponent(nif)}/similar`, {}, signal)
