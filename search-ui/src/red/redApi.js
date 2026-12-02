// search-ui/src/red/redApi.js — client for the contracting graph (/api/graph): find an organization, draw a neighbourhood.
import { buildQuery } from '../api.js'

const BASE = (import.meta.env.VITE_API_BASE || '/placsprag').replace(/\/$/, '') + '/api/graph'

async function get(path, params = {}, signal) {
  const qs = buildQuery(params)
  const r = await fetch(`${BASE}${path}${qs ? `?${qs}` : ''}`, { signal, credentials: 'include' })
  const data = await r.json().catch(() => ({}))
  if (!r.ok) {
    const e = new Error(data.detail || r.statusText || 'request failed')
    e.status = r.status
    throw e
  }
  return data
}

// {results: [{kind: company|authority, id, name, contracts, lots_won, bids, ...}]}
export const lookup = (q, kind = 'all', signal) => get('/lookup', { q, kind, limit: 10 }, signal)
// {center, nodes: [{id, kind, key, name, ...}], edges: [{src, dst, rel, outcome?, ...}], total, shown, truncated}
export const neighbourhood = ({ kind, id, limit = 40, bidders = true }, signal) =>
  get('/neighbourhood', { kind, id, limit, bidders }, signal)
