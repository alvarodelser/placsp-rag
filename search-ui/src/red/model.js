// search-ui/src/red/model.js — what the explorer says about nodes and edges, and the routes #/red[/<kind>/<id>].
// Pure, so it is tested without a browser.

export const KIND = {
  authority: { es: 'Órgano de contratación', plural: 'Órganos de contratación', color: '#1d4ed8', shape: 'square' },
  contract: { es: 'Contrato', plural: 'Contratos', color: '#374151', shape: 'diamond' },
  company: { es: 'Empresa', plural: 'Empresas', color: '#15803d', shape: 'circle' },
  lot: { es: 'Lote', plural: 'Lotes', color: '#b45309', shape: 'triangle' },
}

// Each outcome is told apart by its line, not only by its colour.
export const OUTCOME = {
  won: { es: 'Adjudicataria', color: '#15803d', dash: [], width: 2.4 },
  lost: { es: 'No adjudicataria', color: '#4b5563', dash: [7, 4], width: 1.6 },
  excluded: { es: 'Excluida', color: '#b91c1c', dash: [1.5, 3.5], width: 1.8 },
  unknown: { es: 'Resultado desconocido', color: '#6b7280', dash: [10, 3, 2, 3], width: 1.4 },
}
export const LINK = { color: '#9ca3af', dash: [], width: 1 }   // tendered, has-lot

export const isRed = (hash = window.location.hash) => hash === '#/red' || hash.startsWith('#/red/') || hash.startsWith('#/red?')

export function parseRed(hash) {
  const [path, qs] = hash.replace(/^#\/red/, '').split('?')
  const params = Object.fromEntries(new URLSearchParams(qs || ''))
  const [, kind, ...rest] = path.split('/')
  if (!KIND[kind] || kind === 'lot' || !rest.length) return { kind: null, id: null, params }
  return { kind, id: decodeURIComponent(rest.join('/')), params }
}

export const redHref = (kind, id) => `#/red/${kind}/${encodeURIComponent(id)}`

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
    return `${k} · ${took} participaciones aquí, ${won} adjudicadas`
  }
  if (n.kind === 'authority') return `${k} · ${ns.filter((x) => x.node.kind === 'contract').length} contratos aquí`
  if (n.kind === 'contract') {
    const bidders = ns.filter((x) => x.node.kind === 'company').length
    return `${k} · ${bidders} empresa${bidders === 1 ? '' : 's'}`
  }
  return k
}
