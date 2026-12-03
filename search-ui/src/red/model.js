// search-ui/src/red/model.js — what the explorer says about nodes and edges, how what is loaded is kept
// (up to CACHE_MAX entities), and the routes #/red[/<kind>/<id>]. Pure, so it is tested without a browser.
import { nodeInfo } from '../pilot/labels.js'

// The pilot's encoding: authorities blue and companies green, both circles; a contract a graphite
// diamond sized by its amount; a lot a small amber circle.
export const KIND = {
  authority: { es: 'Órgano de contratación', plural: 'Órganos de contratación', color: nodeInfo('Authority').color, shape: 'circle' },
  contract: { es: 'Contrato', plural: 'Contratos', color: nodeInfo('Tender').color, shape: 'diamond' },
  company: { es: 'Empresa', plural: 'Empresas', color: nodeInfo('Company').color, shape: 'circle' },
  lot: { es: 'Lote', plural: 'Lotes', color: nodeInfo('Lot').color, shape: 'circle' },
}

// A link is green when it is an award, grey otherwise; the panel says the rest in words.
const GREY = '#9ca3af'
export const OUTCOME = {
  won: { es: 'Adjudicataria', color: nodeInfo('Company').color, width: 2.2 },
  lost: { es: 'No adjudicataria', color: GREY, width: 1.2 },
  excluded: { es: 'Excluida', color: GREY, width: 1.2 },
  unknown: { es: 'Resultado desconocido', color: GREY, width: 1.2 },
}
export const LINK = { color: GREY, width: 1 }   // tendered, has-lot
export const linkStyle = (e) => (e.rel === 'PARTICIPATED' ? OUTCOME[e.outcome] || OUTCOME.unknown : LINK)

export const CACHE_MAX = 500

export const isRed = (hash = window.location.hash) => hash === '#/red' || hash.startsWith('#/red/') || hash.startsWith('#/red?')

export function parseRed(hash) {
  const [path, qs] = hash.replace(/^#\/red/, '').split('?')
  const params = Object.fromEntries(new URLSearchParams(qs || ''))
  const [, kind, ...rest] = path.split('/')
  if (!KIND[kind] || kind === 'lot' || !rest.length) return { kind: null, id: null, params }
  return { kind, id: decodeURIComponent(rest.join('/')), params }
}

export const redHref = (kind, id) => `#/red/${kind}/${encodeURIComponent(id)}`
export const nodeId = (kind, key) => `${kind}:${key}`
export const explorable = (n) => n && ['contract', 'authority', 'company'].includes(n.kind)

// Merge a neighbourhood into what is drawn: nodes and edges once each, later facts filling gaps.
export function merge(a, b) {
  if (!a) return b
  const nodes = new Map(a.nodes.map((n) => [n.id, n]))
  for (const n of b.nodes) nodes.set(n.id, { ...n, ...nodes.get(n.id) })
  const key = (e) => `${e.src}|${e.dst}|${e.rel}`
  const edges = new Map(a.edges.map((e) => [key(e), e]))
  for (const e of b.edges) if (!edges.has(key(e))) edges.set(key(e), e)
  return { ...a, nodes: [...nodes.values()], edges: [...edges.values()] }
}

/**
 * What is kept after loading `b` into `a`: the merge, each node stamped with when it was last loaded or
 * touched (`seen`, a growing number), and, past `max` nodes, the least recently seen dropped (with their
 * edges) — never those of `b`, which are what the reader just asked for. `keep` names others to spare.
 */
export function remember(a, b, { tick, max = CACHE_MAX, keep = [] } = {}) {
  const fresh = new Set(b.nodes.map((n) => n.id))
  const m = merge(a, b)
  m.nodes = m.nodes.map((n) => (fresh.has(n.id) ? { ...n, seen: tick } : n))
  m.center = b.center
  return trim(m, max, new Set([...fresh, ...keep]))
}

export function trim(g, max = CACHE_MAX, spare = new Set()) {
  if (g.nodes.length <= max) return g
  const order = [...g.nodes].filter((n) => !spare.has(n.id)).sort((x, y) => (x.seen ?? 0) - (y.seen ?? 0))
  const drop = new Set(order.slice(0, g.nodes.length - max).map((n) => n.id))
  return { ...g, nodes: g.nodes.filter((n) => !drop.has(n.id)), edges: g.edges.filter((e) => !drop.has(e.src) && !drop.has(e.dst)) }
}

// Mark nodes as just seen (the reader selected one): they are the last to be forgotten.
export function touch(g, ids, tick) {
  if (!g) return g
  const s = new Set(ids)
  return { ...g, nodes: g.nodes.map((n) => (s.has(n.id) ? { ...n, seen: tick } : n)) }
}

// The edges of one node, each with the node at its other end, for the panel's lists.
export function neighbours(graph, id) {
  if (!graph) return []
  const byId = Object.fromEntries(graph.nodes.map((n) => [n.id, n]))
  return graph.edges.filter((e) => e.src === id || e.dst === id)
    .map((e) => ({ edge: e, node: byId[e.src === id ? e.dst : e.src] }))
    .filter((x) => x.node)
}

// How an edge reads from the side of node `from`: "Adjudicataria · 2 de 3 lotes", "Contrato que licitó".
export function edgeText(e, from) {
  if (e.rel === 'TENDERED') return from === e.src ? 'Contrato que licitó' : 'Órgano que lo licitó'
  if (e.rel === 'HAS_LOT') return from === e.src ? 'Lote del contrato' : 'Contrato del lote'
  const o = OUTCOME[e.outcome] || OUTCOME.unknown
  const lots = e.lots > 1 ? ` · ${e.lots_won || 0} de ${e.lots} lotes` : ''
  const rank = e.rank ? ` · puesto ${e.rank}` : ''
  return `${o.es}${lots}${rank}`
}

// One line about a node: what it is and what makes it worth a look.
export function nodeSummary(n, graph) {
  const k = KIND[n.kind]?.es || n.kind
  if (!graph) return k
  const ns = neighbours(graph, n.id)
  if (n.kind === 'company') {
    const won = ns.filter((x) => x.edge.outcome === 'won').length
    const took = ns.filter((x) => x.edge.rel === 'PARTICIPATED').length
    return `${k} · ${took} participaciones en la red, ${won} adjudicadas`
  }
  if (n.kind === 'authority') return `${k} · ${ns.filter((x) => x.node.kind === 'contract').length} contratos en la red`
  if (n.kind === 'contract') {
    const bidders = ns.filter((x) => x.node.kind === 'company').length
    return `${k} · ${bidders} empresa${bidders === 1 ? '' : 's'}`
  }
  return k
}

// The graph filter (search-api/graph_filter.py) without what only a listing uses: what restricts the
// contracts a neighbourhood draws.
const LIST_ONLY = new Set(['entity', 'name', 'is_ute', 'include_bids', 'min_contracts', 'sort'])
export const contractTerms = (f) => Object.fromEntries(Object.entries(f || {}).filter(([k, v]) => !LIST_ONLY.has(k) && v !== '' && v != null && !(Array.isArray(v) && !v.length)))
export const hasTerms = (f) => Object.keys(contractTerms(f)).length > 0

// ── The network's filter is the search's filter (filters.js, one group, mode "graph") ──
// group fields → graph_filter keys (search-api/graph_filter.py), and back for a sentence the model read.
const B_LO = 1000, B_HI = 100000000           // the budget slider's ends: there, no limit
const nonEmpty = (v) => v !== '' && v != null && !(Array.isArray(v) && !v.length)

export function groupToGraphFilter(g = {}) {
  const num = (v) => (nonEmpty(v) ? Number(v) : undefined)
  const lo = num(g.budget_min), hi = num(g.budget_max)
  const f = {
    cpv: g.cpv, nuts: g.nuts, contract_type: g.contract_type, procedure: g.procedure,
    authority_ids: g.authority, company_nifs: g.company,
    role: g.company?.length ? g.company_role || 'any' : undefined,
    date_from: g.pub_from, date_to: g.pub_to,
    amount_min: lo > B_LO ? lo : undefined, amount_max: hi != null && hi < B_HI ? hi : undefined,
    cypher: (g.cypher || []).filter((c) => c.where?.trim()).map(({ label, where }) => ({ label, where })),
  }
  return Object.fromEntries(Object.entries(f).filter(([, v]) => nonEmpty(v)))
}

// A filter from the model → {group fields, listing: what to list, extra: terms the panel has no place for}.
const LISTING = ['entity', 'name', 'min_contracts', 'sort', 'include_bids', 'is_ute']
const EXTRA = ['authority_name', 'company_name']
export function graphFilterToGroup(f = {}) {
  const s = (v) => (v == null ? '' : String(v))
  const group = {
    cpv: f.cpv || [], nuts: f.nuts || [], contract_type: f.contract_type || [], procedure: f.procedure || [],
    authority: f.authority_ids || [], company: f.company_nifs || [], company_role: f.role || 'any',
    pub_from: s(f.date_from), pub_to: s(f.date_to), budget_min: s(f.amount_min), budget_max: s(f.amount_max),
    cypher: f.cypher || [],
  }
  const pick = (keys) => Object.fromEntries(keys.filter((k) => nonEmpty(f[k])).map((k) => [k, f[k]]))
  return { group, listing: pick(LISTING), extra: pick(EXTRA) }
}
