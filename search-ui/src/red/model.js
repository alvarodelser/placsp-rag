// search-ui/src/red/model.js — what the explorer says about nodes and edges, how what is loaded is kept
// (up to CACHE_MAX entities), and the routes #/red[/<kind>/<id>]. Pure, so it is tested without a browser.
import { nodeInfo } from '../graphNodes.js'

// The pilot's encoding: authorities blue and companies green, both circles; a contract a graphite
// diamond sized by its amount; a lot a small light-grey diamond (a piece of its contract).
export const KIND = {
  authority: { es: 'Órgano de contratación', plural: 'Órganos de contratación', color: nodeInfo('Authority').color, shape: 'circle' },
  contract: { es: 'Contrato', plural: 'Contratos', color: nodeInfo('Tender').color, shape: 'diamond' },
  company: { es: 'Empresa', plural: 'Empresas', color: nodeInfo('Company').color, shape: 'circle' },
  lot: { es: 'Lote', plural: 'Lotes', color: '#c3cad5', shape: 'diamond' },
}

// Links are one light grey line, the same weight, whatever they join; each leaves an organization in that
// organization's colour and turns grey within a few pixels (`rootOf`): blue where it tendered, green where it
// won (on a public body, from the green arc on its rim). Only a bid (one that lost, was excluded or has no
// known outcome; in the organizations view a pair that never won a contract) is dashed. What a link is, the
// pointer tells (relLabel). The organizations view's DEALT link is thicker the more contracts the pair shares;
// «depende de» is a blue drop, wide at the dependent and thin at its superior. A "+N" cluster hangs from its
// node by a dotted line.
const LIGHT = '#cbd5e1', W = 1.4
const DASH = [5, 4]
export const OUTCOME = {
  won: { es: 'Adjudicataria', color: LIGHT, width: W },
  lost: { es: 'No adjudicataria', color: LIGHT, width: W, dash: DASH },
  excluded: { es: 'Excluida', color: LIGHT, width: W, dash: DASH },
  unknown: { es: 'Resultado desconocido', color: LIGHT, width: W, dash: DASH },
}
// A public body is blue whatever it does: when it also wins, a green arc on its rim (GraphCanvas) says so.
export const nodeColor = (n) => KIND[n?.kind]?.color
// Names in the colour of what they name: organizations as their dot, contracts graphite, lots a lot grey dark
// enough to read.
export const LOT_TEXT = '#8792a5'
export const labelColor = (n) => (n?.kind === 'lot' ? LOT_TEXT : KIND[n?.kind]?.color || '#0f172a')
// «Depende de»: the blue drop (GraphCanvas `drop`), in every view.
export const DROP = { es: 'Depende de', color: KIND.authority.color, width: W, drop: true }

export const LINK = { color: LIGHT, width: W }   // tendered, has-lot, and the registers' links
// The public registers' links, in the «Todo» view: drawn as any other link (ORG_LINKS for the others).
export const STRUCTURE = {
  PART_OF: DROP,
  SAME_ENTITY_AS: { es: 'Es la misma entidad', color: LIGHT, width: W },
  SAME_NIF_AS: { es: 'Mismo NIF, escrito de otra forma', color: LIGHT, width: W },
}
export const dealtWidth = (contracts) => Math.min(7, W + 0.8 * Math.log2(1 + (contracts || 1)))

// The organizations' view («Organizaciones», which also draws the registers' structure) has its own vocabulary: what two
// organizations did together is the light grey line, thicker the more contracts (dashed: they only bid);
// what ties them in the registers: «depende de» the blue drop, «mismo NIF» a slate double dotted line; rivals
// in the same lots, dashed as any bid. An órgano and the empresa it also is are one dot (mergePublic).
const SLATE = '#64748b'
export const ORG_LINKS = {
  DEALT: { es: 'Contrataron (grosor: nº contratos)', color: LIGHT, width: W + 1.2 },
  BID: { es: 'Solo licitó, sin ganar', color: LIGHT, width: W, dash: DASH },
  PART_OF: { ...DROP, es: 'Depende de (se estrecha hacia el superior)' },
  SAME_NIF_AS: { es: 'Mismo NIF, escrito de otra forma', color: SLATE, width: 1.1, double: true, dash: [2, 2] },
}
// Which links each view's legend lists, in order.
const ORG_ALL = ['DEALT', 'BID', 'PART_OF', 'SAME_NIF_AS']
export const VIEW_LINKS = { orgs: ORG_ALL, structure: ORG_ALL }

export function linkStyle(e, view) {
  if (view === 'orgs' || view === 'structure') {
    if (e.rel === 'DEALT') return e.won > 0 ? { color: LIGHT, width: dealtWidth(e.contracts) } : { color: LIGHT, width: dealtWidth(e.contracts), dash: DASH }
    if (ORG_LINKS[e.rel]) return ORG_LINKS[e.rel]
    if (e.rel === 'RIVAL') return ORG_LINKS.BID
  }
  if (e.rel === 'PARTICIPATED') return OUTCOME[e.outcome] || OUTCOME.unknown
  if (e.rel === 'DEALT') return e.won > 0 ? { color: LIGHT, width: dealtWidth(e.contracts) } : { color: LIGHT, width: dealtWidth(e.contracts), dash: DASH }
  if (e.rel === 'MORE') return { color: LIGHT, width: W, dash: [1.5, 3] }
  if (STRUCTURE[e.rel]) return STRUCTURE[e.rel]
  if (e.rel === 'RIVAL') return { color: LIGHT, width: W, dash: [3, 3] }   // profile pages' mini-network: competed in the same lots
  return LINK
}

// Which end of a link leaves its node in colour: [{end: 'src'|'dst', color, arc}] — an órgano where it
// tendered or dealt (blue), a company where it bid, won or dealt (green); a public body's wins (`win`, from
// mergePublic) leave its green arc. Lots, the registers' links and "+N" have none.
const BLUE = KIND.authority.color, GREEN = KIND.company.color
export function rootOf(e, kindOf) {
  const out = []
  const side = (end) => {
    const k = kindOf(end === 'src' ? e.src : e.dst)
    if (e.win && end === e.winEnd) return out.push({ end, color: GREEN, arc: true })
    if (k === 'authority' && ['TENDERED', 'DEALT', 'BID'].includes(e.rel)) return out.push({ end, color: BLUE })
    if (k === 'company' && ['PARTICIPATED', 'DEALT', 'BID', 'RIVAL'].includes(e.rel)) return out.push({ end, color: GREEN })
    return null
  }
  side('src'); side('dst')
  return out
}

// A contract from the feed of encargos a medios propios (Contract.category): an ordinary contract on the map,
// told only in words.
export const ENCARGO = 'propios'

// One dot per public body: an órgano and the empresa it also is (SAME_ENTITY_AS, empresa → órgano) are drawn as
// the órgano. The empresa's links move to it, marked `win` with `winEnd` (they come in at its green arc); the
// pair's own link goes. An empresa that is the same entity as several órganos (one NIF, several units) goes
// into its main órgano (`main`, from the API: graph_shape.add_twins); without one, the one at the centre, else
// the one with most links. Its other units stay apart, joined to the main one by the plain link.
// Returns {graph, alias: empresa id → órgano id}.
export function mergePublic(graph) {
  const alias = new Map()
  if (!graph) return { graph, alias }
  const pairs = graph.edges.filter((e) => e.rel === 'SAME_ENTITY_AS')
  if (!pairs.length) return { graph, alias }
  const deg = new Map()
  for (const e of graph.edges) { deg.set(e.src, (deg.get(e.src) || 0) + 1); deg.set(e.dst, (deg.get(e.dst) || 0) + 1) }
  const isMain = new Set(graph.nodes.filter((n) => n.main).map((n) => n.id))
  const best = (a, b) => (isMain.has(a) ? a : isMain.has(b) ? b : a === graph.center ? a : b === graph.center ? b
    : (deg.get(b) || 0) > (deg.get(a) || 0) ? b : a)
  for (const e of pairs) alias.set(e.src, alias.has(e.src) ? best(alias.get(e.src), e.dst) : e.dst)
  const empresa = new Map([...alias].map(([co, au]) => [au, co]))
  const byId = new Map(graph.nodes.map((n) => [n.id, n]))
  const nodes = graph.nodes.filter((n) => !alias.has(n.id)).map((n) => (empresa.has(n.id)
    ? { ...n, public: true, empresa: byId.get(empresa.get(n.id))?.key ?? empresa.get(n.id).split(':').slice(1).join(':') } : n))
  const edges = []
  for (const e of graph.edges) {
    if (e.rel === 'SAME_ENTITY_AS' && alias.get(e.src) === e.dst) continue
    const src = alias.get(e.src) ?? e.src, dst = alias.get(e.dst) ?? e.dst
    if (src === dst) continue
    if (src === e.src && dst === e.dst) { edges.push(e); continue }
    if (e.rel === 'SAME_ENTITY_AS') { edges.push({ ...e, src, dst, unit: true }); continue }   // its other units
    edges.push({ ...e, src, dst, win: true, winEnd: alias.has(e.src) ? 'src' : 'dst' })
  }
  return { graph: { ...graph, nodes, edges, center: alias.get(graph.center) ?? graph.center }, alias }
}
export const aliasLoads = (loads, alias) => (alias?.size
  ? loads.map((l) => (alias.has(l.center) || alias.has(l.from) ? { ...l, center: alias.get(l.center) ?? l.center, from: alias.get(l.from) ?? l.from } : l))
  : loads)

export const CACHE_MAX = 500

export const isRed = (hash = window.location.hash) => hash === '#/red' || hash.startsWith('#/red/') || hash.startsWith('#/red?')

export function parseRed(hash) {
  const [path, qs] = hash.replace(/^#\/red/, '').split('?')
  const params = Object.fromEntries(new URLSearchParams(qs || ''))
  const [, kind, ...rest] = path.split('/')
  if (!KIND[kind] || kind === 'lot' || !rest.length) return { kind: null, id: null, params }
  return { kind, id: decodeURIComponent(rest.join('/')), params }
}

export const redHref = (kind, id, view) => `#/red/${kind}/${encodeURIComponent(id)}${view ? `?view=${view}` : ''}`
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
  if (e.rel === 'PART_OF') return from === e.src ? 'Depende de este órgano' : 'Órgano que depende de él'
  if (e.rel === 'SAME_ENTITY_AS') return from === e.src ? 'También compra como este órgano' : 'También gana contratos como esta empresa'
  if (e.rel === 'SAME_NIF_AS') return 'El mismo NIF, escrito de otra forma'
  if (e.rel === 'DEALT') {
    const c = e.contracts || 0
    return [`${nf(c)} contrato${c === 1 ? '' : 's'}`, e.won ? `${nf(e.won)} adjudicado${e.won === 1 ? '' : 's'}` : 'ninguno adjudicado',
      e.last && `último ${String(e.last).slice(0, 10)}`].filter(Boolean).join(' · ')
  }
  const o = OUTCOME[e.outcome] || OUTCOME.unknown
  const lots = e.lots > 1 ? ` · ${e.lots_won || 0} de ${e.lots} lotes` : ''
  const rank = e.rank ? ` · puesto ${e.rank}` : ''
  return `${o.es}${lots}${rank}`
}

// What a link is, for the pointer: its kind, then what edgeText says of it from its source.
const REL = { TENDERED: 'Licitó', HAS_LOT: 'Lote', PARTICIPATED: 'Licitación', DEALT: 'Contratos entre ambos',
  PART_OF: 'Depende de', SAME_ENTITY_AS: 'Es la misma entidad', SAME_NIF_AS: 'Mismo NIF', RIVAL: 'Compitieron en los mismos lotes' }
export function relLabel(e) {
  if (!e || e.rel === 'MORE') return null
  if (e.rel === 'PARTICIPATED') return edgeText(e, e.src)
  if (e.rel === 'DEALT') return `${REL.DEALT} · ${edgeText(e, e.src)}`
  if (e.rel === 'SAME_ENTITY_AS') return e.unit ? 'Misma entidad: otra unidad con el mismo NIF' : 'Es la misma entidad: compra como órgano y gana como empresa'
  if (e.rel === 'PART_OF') return 'Depende de (se estrecha hacia el superior)'
  return REL[e.rel] || e.rel
}

// One line about a node: what it is and what makes it worth a look.
export function nodeSummary(n, graph) {
  const k = KIND[n.kind]?.es || n.kind
  if (!graph) return k
  const ns = neighbours(graph, n.id)
  const dealt = ns.filter((x) => x.edge.rel === 'DEALT')
  if (dealt.length) return `${k} · ${dealt.length} ${n.kind === 'company' ? 'órganos' : 'empresas'} en la red`
  if (n.kind === 'company') {
    const won = ns.filter((x) => x.edge.outcome === 'won').length
    const took = ns.filter((x) => x.edge.rel === 'PARTICIPATED').length
    return `${k} · ${took} participaciones en la red, ${won} adjudicadas`
  }
  if (n.kind === 'authority') {
    const extra = n.units > 0 ? ` · ${nf(n.units)} unidad${n.units === 1 ? '' : 'es'} más con su NIF`
      : n.unit_of ? ` · unidad de ${graph.nodes.find((x) => x.id === n.unit_of)?.name || 'otra entidad'} (mismo NIF)` : ''
    return `${k} · ${ns.filter((x) => x.node.kind === 'contract').length} contratos en la red${extra}`
  }
  if (n.kind === 'contract') {
    const enc = n.channel === ENCARGO ? ' · encargo a medio propio' : ''
    const lots = ns.filter((x) => x.node.kind === 'lot').map((x) => x.node.id)
    const bidders = new Set([...ns, ...lots.flatMap((id) => neighbours(graph, id))].filter((x) => x.node.kind === 'company').map((x) => x.node.id)).size
    return `${k} · ${bidders} empresa${bidders === 1 ? '' : 's'}${enc}`
  }
  return k
}

// ── Pages, "+N" clusters and the path explored ──
// A load is a node whose neighbours were asked for: {id, kind, key, name, center, of, total, next, picked,
// items, sort, bidders, from, pair?}. Its pages list `of` (its contracts, or in the organizations view the
// organizations it dealt with), best first by `sort`; `next` is the offset of the next page, `picked` the
// ranks of items added one by one past it, `items` what its pages brought, `from` the node the reader came
// from. A `pair` load is an authority's contracts with one company (the filter's company_nifs).
export const PAGE = 20, FLOWER = 12, CHOOSE = 50
export const nf = (n) => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')   // 1.194, grouped from 4 digits
const NOUN = { contract: ['contrato', 'contratos'], company: ['empresa', 'empresas'], authority: ['órgano', 'órganos'], bidder: ['licitador', 'licitadores'], org: ['organización', 'organizaciones'] }
export const noun = (kind, n) => NOUN[kind]?.[n === 1 ? 0 : 1] || kind
export const metaOf = (d) => d?.meta || d || {}
// The structure view lists organizations of both kinds ('org'): the órganos above and below, the empresa it also is.
export const itemKind = (kind, view) => (kind === 'contract' ? 'contract' : view === 'structure' ? 'org'
  : view === 'orgs' ? (kind === 'authority' ? 'company' : 'authority') : 'contract')

// What a page lists, in the server's order.
export function pageItems(d, of) {
  if (of === 'org' && d?.items) { const byId = Object.fromEntries((d.nodes || []).map((n) => [n.id, n])); return d.items.map((id) => byId[id]).filter(Boolean) }
  return (d?.nodes || []).filter((n) => n.id !== d.center && !n.twin_only && (of === 'org' ? n.kind === 'authority' || n.kind === 'company' : n.kind === of))
}
// One item of a page with what hangs from it: its links and the nodes at their other ends.
export function itemPart(d, id) {
  const edges = d.edges.filter((e) => e.src === id || e.dst === id)
  const ids = new Set([d.center, id, ...edges.flatMap((e) => [e.src, e.dst])])
  return { ...d, nodes: d.nodes.filter((n) => ids.has(n.id)), edges }
}
// A load after a page at `offset` came in (or, with `pick`, the one item of that rank).
export function afterPage(l, d, { offset = 0, pick, items = [] } = {}) {
  const m = metaOf(d)
  const all = [...new Set([...(l.items || []), ...items])]
  if (pick != null) return { ...l, total: m.total ?? l.total, picked: [...(l.picked || []), pick], items: all }
  const next = offset <= (l.next || 0) ? Math.max(l.next || 0, offset + (m.shown ?? items.length)) : l.next
  return { ...l, total: m.total ?? l.total, next, items: all }
}
export const remaining = (l) => Math.max(0, (l.total || 0) - (l.next || 0) - (l.picked || []).filter((i) => i >= (l.next || 0)).length)
export const shownOf = (l) => (l.total || 0) - remaining(l)

// The "+N" nodes: one per load with pages left, hung on its centre; one for the losing bidders left out of
// the contract selected (`selected`: only that one, so the map is not strewn with them; the panel says it
// for any contract). Built afresh from what is loaded, never stored, so they follow pages,
// filters, views and what memory forgets; they are not entities and are never counted as such.
export function clusters(graph, loads, { hidden, selected } = {}) {
  const nodes = [], edges = []
  if (!graph) return { nodes, edges }
  const has = new Set(graph.nodes.map((n) => n.id))
  const all = new Set(loads.filter((l) => l.bidders === 'all').map((l) => l.id))
  const add = (n, parent) => { nodes.push({ kind: 'more', parent, ...n }); edges.push({ src: parent, dst: n.id, rel: 'MORE', of: n.of }) }
  for (const l of loads) {
    const left = remaining(l)
    if (left && has.has(l.center) && !hidden?.has(l.of)) add({ id: `more:${l.id}`, of: l.of, load: l.id, count: left, name: `+${nf(left)} ${noun(l.of, left)}` }, l.center)
  }
  if (!hidden?.has('company')) {
    for (const n of graph.nodes) {
      const left = n.kind === 'contract' && (n.id === selected || selected === `more:${n.id}:bidders`) && !all.has(n.id) ? n.n_hidden_bidders || 0 : 0
      if (left) add({ id: `more:${n.id}:bidders`, of: 'company', bidders: n.id, count: left, name: `+${nf(left)} ${noun('bidder', left)}` }, n.id)
    }
  }
  return { nodes, edges }
}

// What the canvas draws: the loaded graph without the kinds the reader hid, and the clusters.
export function display(graph, loads, opts = {}) {
  if (!graph) return graph
  const hidden = opts.hidden || new Set()
  const nodes = graph.nodes.filter((n) => !hidden.has(n.kind))
  const ids = new Set(nodes.map((n) => n.id))
  const c = clusters(graph, loads, opts)
  const on = c.nodes.filter((n) => ids.has(n.parent))                         // a hidden node's cluster hides with it
  const edges = onLots(graph.edges.filter((e) => ids.has(e.src) && ids.has(e.dst)))
  return { ...graph, nodes: [...nodes, ...on], edges: [...edges, ...c.edges.filter((e) => ids.has(e.src))] }
}

// Once a contract's lots are drawn, a company that took part in one of them hangs from that lot, not from
// the contract too (an earlier page, which had no lots, joined it to the contract).
export function onLots(edges) {
  const lotOf = new Map(edges.filter((e) => e.rel === 'HAS_LOT').map((e) => [e.dst, e.src]))
  if (!lotOf.size) return edges
  const viaLot = new Set(edges.filter((e) => e.rel === 'PARTICIPATED' && lotOf.has(e.dst)).map((e) => `${e.src}|${lotOf.get(e.dst)}`))
  return edges.filter((e) => !(e.rel === 'PARTICIPATED' && viaLot.has(`${e.src}|${e.dst}`)))
}

// The items a cluster let out that are new to the graph remember it: the canvas lays them out as its petals.
export function bloom(before, g, ids, cluster) {
  const had = new Set((before?.nodes || []).map((n) => n.id))
  const s = new Set(ids.filter((id) => !had.has(id)))
  return { ...g, nodes: g.nodes.map((n) => (s.has(n.id) ? { ...n, bloom: cluster } : n)) }
}

// Forget `ids` (a load's old pages) and what is then left without a link, except `keep`.
export function forget(g, ids, keep = new Set()) {
  const drop = new Set(ids.filter((id) => !keep.has(id)))
  const edges = g.edges.filter((e) => !drop.has(e.src) && !drop.has(e.dst))
  const linked = new Set(edges.flatMap((e) => [e.src, e.dst]))
  return { ...g, nodes: g.nodes.filter((n) => !drop.has(n.id) && (linked.has(n.id) || keep.has(n.id))), edges }
}

// The path explored: every node expanded, and the links joining each to the node the reader came from —
// directly, or through the node between them (a company, its contract, then that contract's authority).
export const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`)
export function explored(graph, loads) {
  const nodes = new Set(), edges = new Set(), expanded = new Set()
  if (!graph) return { nodes, edges, expanded }
  const has = new Set(graph.nodes.map((n) => n.id)), adj = {}
  for (const e of graph.edges) { (adj[e.src] ||= new Set()).add(e.dst); (adj[e.dst] ||= new Set()).add(e.src) }
  for (const l of loads) {
    const c = l.center || l.id, f = l.from
    if (!has.has(c)) continue
    nodes.add(c); expanded.add(c)
    if (!f || f === c || !has.has(f)) continue
    if (adj[c]?.has(f)) { edges.add(pairKey(f, c)); continue }
    const via = [...(adj[c] || [])].find((m) => adj[f]?.has(m))
    if (via) { nodes.add(via); edges.add(pairKey(f, via)); edges.add(pairKey(via, c)) }
  }
  return { nodes, edges, expanded }
}

// The graph filter (search-api/graph_filter.py) without what only a listing uses: what restricts the
// contracts a neighbourhood draws.
const LIST_ONLY = new Set(['entity', 'name', 'is_ute', 'include_bids', 'min_contracts', 'sort'])
export const contractTerms = (f) => Object.fromEntries(Object.entries(f || {}).filter(([k, v]) => !LIST_ONLY.has(k) && v !== '' && v != null && !(Array.isArray(v) && !v.length)))
export const hasTerms = (f) => Object.keys(contractTerms(f)).length > 0

// ── The network's filter is the search's filter (filters.js; one state for both views) ──
// group fields → graph_filter keys, and back for a sentence the model read. What does not apply in the
// network (filters.notApplicable: estado, resultado, plazo) is left out; a flexible criterion is strict here.
import { notApplicable } from '../filters.js'

const B_LO = 1000, B_HI = 100000000           // the budget slider's ends: there, no limit
const nonEmpty = (v) => v !== '' && v != null && !(Array.isArray(v) && !v.length)

export function groupToGraphFilter(g = {}) {
  const num = (v) => (nonEmpty(v) ? Number(v) : undefined)
  const lo = num(g.budget_min), hi = num(g.budget_max)
  const f = {
    cpv: g.cpv, nuts: g.nuts, contract_type: g.contract_type, procedure: g.procedure,
    authority_ids: g.authority, company_nifs: g.company,
    role: g.company?.length ? g.company_role || 'any' : undefined,
    pub_from: g.pub_from, pub_to: g.pub_to, award_from: g.award_from, award_to: g.award_to,
    amount_min: lo > B_LO ? lo : undefined, amount_max: hi != null && hi < B_HI ? hi : undefined,
    cypher: (g.cypher || []).filter((c) => c.where?.trim()).map(({ label, where }) => ({ label, where })),
  }
  return Object.fromEntries(Object.entries(f).filter(([, v]) => nonEmpty(v)))
}

/**
 * The whole filter (filters.js state: an OR of filtros, some of them exclusions) as a graph_filter. One
 * filtro that includes: its keys, flat (as before). Several, or an exclusion: {groups: [{…keys, negate}]},
 * which graph_filter compiles to (F1 OR F2 …) AND NOT X…, as the search does. The freshness limit and the
 * search-only criteria are not sent (filters.notApplicable).
 */
export function filterToGraphFilter(state) {
  const groups = (state?.groups || []).map((g) => {
    const only = Object.fromEntries(Object.entries(g).filter(([k]) => !['status', 'result', 'deadline_from', 'deadline_to'].includes(k)))
    return { f: groupToGraphFilter(only), negate: !!g.negate }
  }).filter(({ f, negate }) => !negate || Object.keys(f).length)        // an empty exclusion excludes nothing
  if (!groups.length) return {}
  if (groups.length === 1 && !groups[0].negate) return groups[0].f
  return { groups: groups.map(({ f, negate }) => (negate ? { ...f, negate: true } : f)) }
}

// Fields filterToGraphFilter leaves out, in the order a reader would look for them (for a note).
export const graphIgnored = (state) => [...new Set((state?.groups || []).flatMap((g) =>
  ['status', 'result', 'deadline'].filter((k) => notApplicable('graph', k, g) && (k === 'deadline' ? g.deadline_from || g.deadline_to : g[k]?.length))))]

// A filter from the model → {group fields, listing: what to list, extra: terms the panel has no place for}.
// date_from/date_to (the model's, and old filters') are the award range.
const LISTING = ['entity', 'name', 'min_contracts', 'sort', 'include_bids', 'is_ute']
const EXTRA = ['authority_name', 'company_name']
export function graphFilterToGroup(f = {}) {
  const s = (v) => (v == null ? '' : String(v))
  const group = {
    cpv: f.cpv || [], nuts: f.nuts || [], contract_type: f.contract_type || [], procedure: f.procedure || [],
    authority: f.authority_ids || [], company: f.company_nifs || [], company_role: f.role || 'any',
    pub_from: s(f.pub_from), pub_to: s(f.pub_to),
    award_from: s(f.award_from || f.date_from), award_to: s(f.award_to || f.date_to),
    budget_min: s(f.amount_min), budget_max: s(f.amount_max),
    cypher: f.cypher || [],
  }
  const pick = (keys) => Object.fromEntries(keys.filter((k) => nonEmpty(f[k])).map((k) => [k, f[k]]))
  return { group, listing: pick(LISTING), extra: pick(EXTRA) }
}
