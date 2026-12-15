// search-ui/src/red/redApi.js — client for the contracting graph (/api/graph): find an organization, draw a
// neighbourhood, list what a filter describes, turn a sentence into a filter.
import { buildQuery } from '../api.js'

const BASE = (import.meta.env.VITE_API_BASE || '/placsprag').replace(/\/$/, '') + '/api/graph'

async function req(path, { params = {}, body, signal } = {}) {
  const qs = buildQuery(params)
  const r = await fetch(`${BASE}${path}${qs ? `?${qs}` : ''}`, {
    signal, credentials: 'include',
    ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  })
  const data = await r.json().catch(() => ({}))
  if (!r.ok) {
    const e = new Error(typeof data.detail === 'string' ? data.detail : r.statusText || 'request failed')
    e.status = r.status
    throw e
  }
  return data
}

// {results: [{kind: company|authority, id, name, contracts, lots_won, bids, ...}]}
export const lookup = (q, kind = 'all', signal) => req('/lookup', { params: { q, kind, limit: 10 }, signal })
// {center, nodes: [{id, kind, key, name, ...}], edges: [{src, dst, rel, outcome?, ...}], total, shown, offset, sort,
// view, bidders, truncated}. A page of a node's neighbours: `limit` items from `offset`, by `sort` (recent |
// amount | count); `bidders` winners or all; `view` contracts, or orgs (an authority's companies or a
// company's authorities, one DEALT link each). `filter`: the contract terms of a graph filter, or nothing.
export const neighbourhood = ({ kind, id, limit = 20, offset = 0, sort = 'recent', bidders = 'winners', view = 'contracts', filter }, signal) =>
  req('/neighbourhood', { params: { kind, id, limit, offset, sort, bidders, view, ...(filter && Object.keys(filter).length ? { filter: JSON.stringify(filter) } : {}) }, signal })
// {filter, description, cypher, results: [{kind, id, name, contracts, amount, last}]}
export const find = (filter, limit = 50, signal) => req('/find', { body: { filter, limit }, signal })
// {kind: 'filter', filter, description, message, cypher, results} | {kind: 'reject', message}
// Whether a Cypher condition can go in a filter: {ok: true, where} | {ok: false, message}
export const check = (where, signal) => req('/check', { body: { where }, signal })
export const nl = (text, signal) => req('/nl', { body: { text, run: true, limit: 50 }, signal })
// What the side panel says about one node (contract | authority | company), whatever is drawn of it:
// search-api/graph_api.py `details`.
export const details = (kind, id, signal) => req('/details', { params: { kind, id }, signal })
