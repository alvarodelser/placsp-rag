// search-ui/src/red/RedApp.jsx — the contracting network: authorities, contracts and companies, and who won
// or bid. The network grows as it is explored: clicking a node (or Enter on it) selects it and loads its
// neighbours, a page at a time (PAGE items, the latest first, winners only); what is left is a "+N" node on
// it that lets out the next items when opened, and a contract whose losing bidders were left out gets a
// "+N licitadores" one. A new search adds to what is there; what was loaded is remembered up to CACHE_MAX
// entities, the least recently seen forgotten first, never a node expanded. "Limpiar" starts again. The
// view draws contracts, or only organizations (one link per authority and company that dealt). The filter
// panel restricts which contracts are drawn and lists entities to add, also from a sentence
// (search-api/nl_filter.py). Each load remembers the node the reader came from, so the path explored stays
// drawn whole, its names stay on the map, and the history (a button beside Filtros, a sidebar beside the map)
// retraces it.
// Route: #/red/<contract|authority|company>/<id> adds that node. The selected node opens a popup beside it on
// the map, kept small: a few facts, «Acceder» (its ficha or licitación), the first few of what it loaded with their
// order and «+N más», and its links in words, so the page works with a keyboard and a
// screen reader alone.
// Inside the buscador (App) the page has no header of its own: `host` gives the header's slots, where its
// tools (Filtros, Historial) go while it is `active`, `pickRef`, which the
// buscador's search bar calls with the company or authority picked. Without `host` it draws its own header.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import useHash from '../hooks/useHash.js'
import { shortContract, shortOrg } from '../names.js'
import { money } from '../format.js'
import { Waypoints, LoaderCircle, Plus, SlidersHorizontal, History, X, ArrowRight } from '../icons.js'
import SearchBar from '../components/SearchBar.jsx'
import Select from '../components/Select.jsx'
import GraphCanvas from './GraphCanvas.jsx'
import Legend, { Glyph, Line } from './Legend.jsx'
import { keyFacts, registerLine, useDetails } from './Details.jsx'
import { licitacionHref, lotNumber } from '../components/licitacion/facts.js'
import { MiniTenderSearch } from '../components/licitacion/SearchOf.jsx'
import { profileHref } from '../components/profile/route.js'
import GraphFilters, { EMPTY_GRAPH_FILTER, FoundList } from './GraphFilters.jsx'
import FilterTally from '../components/FilterTally.jsx'
import { criteriaOf, inapplicable, removeFromGroup } from '../filters.js'
import { neighbourhood } from './redApi.js'
import { CACHE_MAX, linkStyle, FLOWER, KIND, PAGE, afterPage, aliasLoads, bloom, contractTerms, display, explorable, explored, forget, mergePublic,
  filterToGraphFilter, graphFilterToGroup, hasTerms, isRed, itemKind, itemPart, neighbours, nf, nodeId, noun, pageItems, pairKey,
  parseRed, remaining, remember, shownOf, touch } from './model.js'
import './red.css'

export { Glyph }

// The other half of a public body drawn at a load's centre: the empresa the órgano also is, or its órgano.
// A unit of a NIF that is not its main órgano has none: the NIF's wins hang from the main one.
export function twinOf(d) {
  const c = (d?.nodes || []).find((x) => x.id === d.center)
  if (c?.unit_of) return null
  const e = (d?.edges || []).find((x) => x.rel === 'SAME_ENTITY_AS' && (x.src === d.center || x.dst === d.center)
    && (c?.kind !== 'company' || !d.nodes.find((n) => n.id === x.dst)?.unit_of))
  if (!e) return null
  const id = e.src === d.center ? e.dst : e.src, n = d.nodes.find((x) => x.id === id)
  return n && { id, kind: n.kind, key: n.key, name: n.name }
}

const REPLAY = 12          // loads redone when the filter or the view changes, latest first
const SORTS = [['recent', 'Más recientes'], ['amount', 'Mayor importe'], ['count', 'Más frecuentes']]

export default function RedApp({ host }) {
  const hash = useHash()
  const [scope, setScope] = useState('company')        // the bar's scope, when the page draws its own
  const route = parseRed(hash)
  const [graph, setGraph] = useState(null)
  const [selected, setSelected] = useState(null)
  const [loads, setLoads] = useState([])          // what was loaded, in order (model.js: a load)
  const [busy, setBusy] = useState(null)
  const [msg, setMsg] = useState(null)            // {type: 'error'|'note', text}
  const [view, setView] = useState(() => routeView(route) || 'contracts')   // contracts | orgs | structure (the registers' links)
  const [hidden, setHidden] = useState(() => new Set())   // kinds the reader hid
  const [hint, setHint] = useState(null)          // a node the history points at
  const [histOpen, setHistOpen] = useState(false)   // the history sidebar: closed until asked for
  // The network's own filter (the search keeps another: people look for different things in each), in the
  // search's shape (filters.js) so the filter screen is the same: `draft` while the screen is open, `applied`
  // what the network is drawn with; `extra` holds terms from a sentence the screen has no tab for.
  const [draft, setDraft] = useState(EMPTY_GRAPH_FILTER)
  const [applied, setApplied] = useState(EMPTY_GRAPH_FILTER)
  const [extra, setExtra] = useState({})
  const [found, setFound] = useState(null)
  const [showFilters, setShowFilters] = useState(null)        // the tab it opens on, or null
  const [groupIndex, setGroupIndex] = useState(0)             // the filtro it opens on
  const filterKey = JSON.stringify(contractTerms({ ...filterToGraphFilter(applied), ...extra }))
  const filter = useMemo(() => JSON.parse(filterKey), [filterKey])
  const tick = useRef(0)
  const graphRef = useRef(null)
  graphRef.current = graph
  const loadsRef = useRef(loads)
  loadsRef.current = loads
  const selectedRef = useRef(selected)
  selectedRef.current = selected
  const canvasApi = useRef(null)
  const loaded = useMemo(() => new Set(loads.map((l) => l.id)), [loads])
  // A public body is one dot: its órgano and its empresa merged (model.js mergePublic); loads, selection and
  // the path are read through the same alias.
  const pub = useMemo(() => mergePublic(graph), [graph])
  const aLoads = useMemo(() => aliasLoads(loads, pub.alias), [loads, pub])
  const dotOf = (id) => pub.alias.get(id) ?? id
  const shown = useMemo(() => display(pub.graph, aLoads, { hidden, selected: dotOf(selected) }), [pub, aLoads, hidden, selected]) // eslint-disable-line react-hooks/exhaustive-deps
  const shownRef = useRef(shown)
  shownRef.current = shown
  const path = useMemo(() => explored(pub.graph, aLoads), [pub, aLoads])
  // The dial the canvas lays out: the loads of the dot now at the centre (a public body's órgano and empresa
  // both), their items in the server's order.
  const lead = useMemo(() => aLoads.filter((l) => l.center === pub.graph?.center), [aLoads, pub])
  const layout = useMemo(() => lead.length > 0 && { center: lead[0].center, items: [...new Set(lead.flatMap((l) => (l.items || []).map(dotOf)))] }, [lead]) // eslint-disable-line react-hooks/exhaustive-deps

  // One page of a load's neighbours, as the view draws them (a contract, or a pair, always as contracts).
  const ask = useCallback((l, { offset = 0, limit = PAGE, sort = l.sort } = {}) => neighbourhood({
    kind: l.kind, id: l.key, limit: view === 'structure' && l.kind !== 'contract' && !l.pair ? 200 : limit, offset, sort: sort || 'recent', bidders: l.bidders || 'winners',
    view: l.kind === 'contract' || l.pair ? 'contracts' : view,
    filter: { ...filter, ...(l.pair ? { company_nifs: [l.pair] } : {}), ...(l.found ? { syndication_ids: l.found } : {}) },
  }), [filter, view])
  // A load as its first page leaves it.
  const record = useCallback((l, d) => {
    const c = d.nodes.find((n) => n.id === d.center)
    const of = itemKind(l.kind, l.pair ? 'contracts' : view)
    const base = { sort: 'recent', bidders: 'winners', ...l, id: l.id || nodeId(l.kind, l.key), center: d.center, of,
      name: l.pair ? l.name : c?.name || l.name || l.key, next: 0, picked: [], items: [] }
    return afterPage(base, d, { offset: 0, items: pageItems(d, of).map((n) => n.id) })
  }, [view])
  // Nodes memory must not forget: every node expanded.
  const keepIds = () => loadsRef.current.map((l) => l.center)
  // Where the reader came from: the node selected before (a "+N" stands for its node), else the last load.
  function origin(id) {
    const sel = selectedRef.current
    const ls = loadsRef.current
    const from = sel?.startsWith('more:') ? shownRef.current?.nodes.find((n) => n.id === sel)?.parent
      : sel?.startsWith('edge:') ? null : sel
    const f = from || ls[ls.length - 1]?.center || null
    return f === id ? ls.find((l) => l.id === id)?.from ?? null : f
  }
  function fail(e, name) {
    setMsg({ type: 'error', text: e.status === 404 ? `${name}: todavía no está en el grafo (puede que su adjudicación no se haya cargado aún).`
      : e.status === 503 ? 'El grafo no está disponible en este servidor.' : `No se pudieron cargar los vecinos de ${name}: ${e.message}` })
  }

  const load = useCallback(async ({ kind, key, name }, opts = {}) => {
    const id = nodeId(kind, key)
    const from = origin(id)
    setSelected(id)
    if (!explorable({ kind })) return
    if (!opts.force && loaded.has(id) && graphRef.current?.nodes.some((n) => n.id === id)) {
      setGraph((g) => touch(g, [id, ...neighbours(g, id).map((x) => x.node.id)], ++tick.current))
      return
    }
    setBusy(id); setMsg(null)
    try {
      const l = { id, kind, key, name, from, sort: opts.sort || 'recent', bidders: opts.bidders || 'winners' }
      const d = await ask(l)
      setGraph((g) => ({ ...remember(g, d, { tick: ++tick.current, max: CACHE_MAX, keep: [id, ...keepIds()] }), grow: null }))
      setLoads((ls) => [...ls.filter((x) => x.id !== id), record(l, d)])
      // A public body is one dot: what its other half (the empresa it also is, or its órgano) did comes with
      // it, so its wins are on the map when it opens.
      const tw = twinOf(d)
      if (tw && view !== 'structure' && !(opts.force ? false : loadsRef.current.some((x) => x.id === tw.id))) {
        const lt = { id: tw.id, kind: tw.kind, key: tw.key, name: tw.name, from: id, sort: l.sort, bidders: l.bidders }
        const d2 = await ask(lt)
        setGraph((g) => ({ ...remember(g, { ...d2, center: d.center }, { tick: ++tick.current, max: CACHE_MAX, keep: [id, tw.id, ...keepIds()] }), grow: null }))
        setLoads((ls) => [...ls.filter((x) => x.id !== tw.id), record(lt, d2)])
      }
    } catch (e) { fail(e, name || key) } finally { setBusy(null) }
  }, [loaded, ask, record]) // eslint-disable-line react-hooks/exhaustive-deps

  // A page (or the one item `only`, of rank `pick`) comes into the graph: its new items as petals of the
  // load's "+N", which the canvas lays out fanning out of it.
  function grow(l, d, { offset, pick, only }) {
    const part = only ? itemPart(d, only) : d
    const items = only ? [only] : pageItems(d, l.of).map((n) => n.id)
    const cluster = `more:${l.id}`
    setGraph((g) => ({ ...bloom(g, remember(g, part, { tick: ++tick.current, max: CACHE_MAX, keep: keepIds() }), items, cluster),
      grow: { cluster, parent: l.center, ids: items } }))
    setLoads((ls) => ls.map((x) => (x.id === l.id ? afterPage(x, d, { offset, pick, items }) : x)))
  }
  async function more(l, limit = FLOWER) {
    const cluster = `more:${l.id}`
    setBusy(selectedRef.current === cluster ? cluster : l.center); setMsg(null)
    try {
      const offset = l.next || 0
      grow(l, await ask(l, { offset, limit }), { offset })
    } catch (e) { fail(e, l.name) } finally { setBusy(null) }
  }
  // Licitaciones the popup's search found among a node's (MiniTenderSearch): onto the map as petals of its "+N",
  // as the network's filter lets them through; the load's pages are left as they were.
  async function addFound(l, ids) {
    const cluster = `more:${l.id}`
    setBusy(`found:${l.id}`); setMsg(null)
    try {
      const d = await ask({ ...l, found: ids }, { offset: 0, limit: ids.length })
      const items = pageItems(d, l.of).map((n) => n.id)
      setGraph((g) => ({ ...bloom(g, remember(g, d, { tick: ++tick.current, max: CACHE_MAX, keep: keepIds() }), items, cluster),
        grow: { cluster, parent: l.center, ids: items } }))
      setLoads((ls) => ls.map((x) => (x.id === l.id ? { ...x, items: [...new Set([...(x.items || []), ...items])] } : x)))
      const out = ids.length - items.length
      setMsg({ type: 'info', text: `${nf(items.length)} ${noun('contract', items.length)} en la red`
        + (out > 0 ? ` · ${nf(out)} no ${out === 1 ? 'cumple' : 'cumplen'} el filtro de la red` : '') })
    } catch (e) { fail(e, l.name) } finally { setBusy(null) }
  }
  // Another order: the load's first page again in it, what its old pages brought (and nothing else holds) forgotten.
  async function resort(l, sort) {
    setBusy(l.center); setMsg(null)
    try {
      const d = await ask(l, { sort })
      const nl = record({ ...l, sort }, d)
      const others = loadsRef.current.filter((x) => x.id !== l.id)
      const keep = new Set([...nl.items, ...others.flatMap((x) => x.items || []), ...keepIds(), ...path.nodes])
      setGraph((g) => ({ ...remember(forget(g, (l.items || []).filter((id) => !nl.items.includes(id)), keep), d,
        { tick: ++tick.current, max: CACHE_MAX, keep: keepIds() }), grow: null }))
      setLoads((ls) => ls.map((x) => (x.id === l.id ? nl : x)))
    } catch (e) { fail(e, l.name) } finally { setBusy(null) }
  }
  // An authority's contracts with one company (a DEALT link), drawn as contracts.
  async function pair(e) {
    const g = graphRef.current
    const a = g.nodes.find((n) => n.id === e.src), co = g.nodes.find((n) => n.id === e.dst)
    if (!a || !co) return
    const l = { id: `pair:${a.key}|${co.key}`, kind: 'authority', key: a.key, pair: co.key, from: co.id,
      name: `${shortOrg(a.name, 22)} × ${shortOrg(co.name, 22)}`, sort: 'recent', bidders: 'winners' }
    setBusy(a.id); setMsg(null)
    try {
      const d = await ask(l)
      setGraph((g0) => ({ ...remember(g0, d, { tick: ++tick.current, max: CACHE_MAX, keep: [a.id, co.id, ...keepIds()] }), grow: null }))
      setLoads((ls) => [...ls.filter((x) => x.id !== l.id), record(l, d)])
    } catch (err) { fail(err, l.name) } finally { setBusy(null) }
  }
  // A node opened on the map or in the panel: its neighbours, or what a "+N" holds.
  // A double click goes to the node's own page: an órgano's or empresa's ficha, a contract's licitación.
  function visit(n) {
    const href = n.kind === 'contract' ? licitacionHref({ syndication_id: n.key })
      : n.kind === 'authority' || n.kind === 'company' ? profileHref(n.kind, n.key) : null
    if (href) window.location.hash = href
  }
  function open(n) {
    if (n.kind !== 'more') return load({ kind: n.kind, key: n.key, name: n.name })
    setSelected(n.id)
    if (n.bidders) {
      const c = graphRef.current?.nodes.find((x) => x.id === n.bidders)
      return c && load({ kind: 'contract', key: c.key, name: c.name }, { force: true, bidders: 'all' })
    }
    const l = loadsRef.current.find((x) => x.id === n.load)
    return l && more(l)
  }
  const toggleKind = (k) => setHidden((h) => { const s = new Set(h); if (s.has(k)) s.delete(k); else s.add(k); return s })

  // The route adds its node (a search, a link from a result card, the browser's back button). The filter is
  // the one shared with the search, so it is kept; a node it leaves empty says so (see `load`'s note).
  // A route that names a view (?view=structure, from a profile page's «Abrir en la red») switches to it first:
  // what is loaded is redrawn in it, then the node comes in that view (the view effect below loads it).
  const pendingRoute = useRef(null)
  useEffect(() => {
    if (!route.kind) return
    const v = routeView(route)
    if (v && v !== view) { pendingRoute.current = { kind: route.kind, key: route.id }; setView(v); return }
    load({ kind: route.kind, key: route.id })
  }, [route.kind, route.id, route.params.view]) // eslint-disable-line react-hooks/exhaustive-deps

  // Redraw the latest loads (`again`) from scratch, each with as many items as it had; then `after(done)`.
  function redraw(again, after) {
    let live = true
    ;(async () => {
      setBusy('all'); setMsg(null)
      let g = null
      const done = []
      for (const l of again) {
        try {
          const d = await ask(l, { limit: Math.min(200, Math.max(PAGE, l.next || PAGE)) })
          g = remember(g, d, { tick: ++tick.current })
          done.push(record(l, d))
        } catch { /* one that fails is left out; the others are drawn */ }
      }
      if (!live) return
      setGraph(g && { ...g, grow: null }); setLoads(done); setBusy(null)
      after?.(done)
    })()
    return () => { live = false }
  }

  // A new filter redraws what was loaded, with it.
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    const again = loads.slice(-REPLAY)
    if (!again.length) return
    return redraw(again, () => setMsg(hasTerms(filter) ? { type: 'note', text: 'Red redibujada con los filtros.' } : null))
  }, [filterKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // Another view redraws what was loaded, in it.
  const firstView = useRef(true)
  useEffect(() => {
    if (firstView.current) { firstView.current = false; return }
    const next = pendingRoute.current
    pendingRoute.current = null
    const add = () => next && load(next, { force: true })
    if (!loads.length) { add(); return }
    return redraw(loads.slice(-REPLAY), add)
  }, [view]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!isRed()) return                      // kept mounted behind the search page: its title is not ours
    const s = graph?.nodes.find((n) => n.id === selected)
    document.title = s ? `${s.name} — Red de contratación · PLACSP` : 'Red de contratación · PLACSP'
  }, [graph, selected, hash])

  function clear() {
    setGraph(null); setLoads([]); setSelected(null); setMsg(null)
    if (window.location.hash !== '#/red') window.location.hash = '#/red'
  }
  async function addMany(rows) {
    for (const r of rows) await load({ kind: r.kind, key: r.id, name: r.name })
  }
  // The filter screen's button: the network is drawn with the filter.
  function apply() {
    setApplied(draft); setShowFilters(null)
  }
  // A sentence the model read: its criteria go to the filter (and draw the network), what it found is listed.
  function words(r) {
    const { group, extra: x } = graphFilterToGroup(r.filter)
    const next = { ...EMPTY_GRAPH_FILTER, groups: [{ ...EMPTY_GRAPH_FILTER.groups[0], ...group }] }
    setDraft(next); setApplied(next); setExtra(x)
    setShowFilters(null)
    setFound({ status: r.error ? 'error' : 'done', results: r.results || [], description: r.description, message: r.error, fromWords: true })
  }
  const openFilters = (tab = 'cpv', gi = 0) => { setDraft(applied); setGroupIndex(gi); setShowFilters(tab) }

  const counts = useMemo(() => {
    const c = {}
    for (const n of pub.graph?.nodes || []) c[n.kind] = (c[n.kind] || 0) + 1
    c.public = (pub.graph?.nodes || []).filter((n) => n.empresa).length   // public bodies that also win (the green arc)
    return c
  }, [graph, pub])
  const summary = graph ? Object.entries(KIND).filter(([k]) => counts[k])
    .map(([k, v]) => `${counts[k]} ${(counts[k] === 1 ? v.es : v.plural).toLowerCase()}`).join(', ') : ''
  const hiddenNote = [...hidden].filter((k) => counts[k]).map((k) => KIND[k].plural.toLowerCase()).join(', ')
  const nFilters = applied.groups.reduce((n, g) => n + criteriaOf(g).length - inapplicable('graph', g).length, 0) + Object.keys(extra).length
  const anyCriteria = nFilters > 0 || applied.groups.some((g) => criteriaOf(g).length)
  const extraChips = Object.entries(extra).map(([k, v]) => [k, `${k === 'authority_name' ? 'Órgano' : 'Empresa'} «${v}»`])
  const pick = (o) => load({ kind: o.kind, key: o.id, name: o.name })
  if (host?.pickRef) host.pickRef.current = pick

  const tools = (
    <>
      <button type="button" className="filtros-btn" aria-haspopup="dialog" onClick={() => openFilters()}>
        <SlidersHorizontal size={18} aria-hidden="true" /> Filtros{nFilters ? <span className="filtros-badge" aria-label={`${nFilters} activos`}>{nFilters}</span> : null}
      </button>
      {loads.length > 0 && (
        <button type="button" className={`filtros-btn red-hist-btn ${histOpen ? 'on' : ''}`} aria-expanded={histOpen} aria-controls="red-hist"
          title={histOpen ? 'Ocultar el historial' : 'Lo recorrido en la red'} onClick={() => setHistOpen((o) => !o)}>
          <History size={17} aria-hidden="true" /> Historial<span className="filtros-badge" aria-label={`${loads.length} pasos`}>{loads.length}</span>
        </button>
      )}
    </>
  )
  // The history: each step of the path, in order, in a sidebar beside the map; pointing at one shows it on the
  // map, choosing it goes there. The step now at the centre is marked and kept in view.
  const current = loads.some((l) => l.center === selected) ? selected : loads[loads.length - 1]?.center
  const histRef = useRef(null)
  useEffect(() => { if (histOpen) histRef.current?.querySelector('.on')?.scrollIntoView?.({ block: 'nearest' }) }, [current, loads.length, histOpen])
  const history = loads.length > 0 && (
    <aside id="red-hist" className={`red-hist ${histOpen ? 'open' : ''}`} aria-label="Historial"
      {...(histOpen ? {} : { inert: '', 'aria-hidden': true })}>
      <div className="red-hist-head">
        <h2>Historial <span className="n">{loads.length}</span></h2>
        <button type="button" className="red-x" onClick={() => setHistOpen(false)} aria-label="Cerrar el historial"><X size={15} aria-hidden="true" /></button>
      </div>
      <ol ref={histRef}>{loads.map((t, i) => {
        const { name, sub } = stepNames(t, graph)
        const on = t.center === current
        return (
          <li key={t.id} className={on ? 'on' : ''} style={{ '--i': i }}>
            <button type="button" aria-current={on ? 'step' : undefined}
              aria-label={`${t.pair ? 'Contratos entre' : KIND[t.kind].es}: ${t.name}`} title={t.name}
              onMouseEnter={() => setHint(t.center)} onMouseLeave={() => setHint(null)} onFocus={() => setHint(t.center)} onBlur={() => setHint(null)}
              onClick={() => { setSelected(t.center); canvasApi.current?.focus(t.center) }}>
              <i className={`kind-mark k-${t.kind}`} aria-hidden="true" />
              <span className="red-hist-name">{name}</span>
              {sub && <span className="red-hist-sub">{sub}</span>}
            </button>
          </li>
        )
      })}</ol>
      <p className="red-hist-foot">{graph?.nodes.length || 0} de {CACHE_MAX} entidades en memoria</p>
    </aside>
  )

  return (
    <div className="red">
      {selected && (
        <a className="skip" href="#red-panel" onClick={(e) => { e.preventDefault(); document.getElementById('red-panel')?.focus() }}>
          Saltar al detalle
        </a>
      )}
      {host ? (
        host.active && <>
          {host.toolsEl && createPortal(tools, host.toolsEl)}
        </>
      ) : (
        <header>
          <div className="red-wrap red-head">
            <div className="brand">
              <h1><Waypoints size={18} aria-hidden="true" /> Red de contratación</h1>
              <div className="sub">Quién adjudica, quién gana y quién licita</div>
            </div>
            <SearchBar scope={scope} onScope={(k) => k !== 'contract' && setScope(k)} onPick={pick} autoFocus={!route.kind}>
              {tools}
            </SearchBar>
          </div>
        </header>
      )}

      <main>
        <p className="sr-only" role="status" aria-live="polite">
          {busy ? 'Cargando…' : graph ? `Red: ${summary}.` : ''}
        </p>
        <div className="red-wrap red-above">
          {anyCriteria && (
            <div className="red-active">
              <FilterTally mode="graph" state={applied} lead={<span className="red-active-lead">Red filtrada por </span>}
                onEdit={(i, tab) => openFilters(tab, i)}
                onRemove={(gi, field, values) => setApplied((st) => ({ ...st, groups: st.groups.map((g, i) => (i === gi ? values.reduce((acc, v) => removeFromGroup(acc, field, v), g) : g)) }))} />
              {extraChips.map(([k, label]) => (
                <span key={k} className="af-chip">{label}
                  <button type="button" aria-label={`Quitar ${label}`} onClick={() => setExtra(({ [k]: _, ...rest }) => rest)}><X size={12} /></button>
                </span>
              ))}
            </div>
          )}
          {showFilters && (
            <GraphFilters state={draft} setState={setDraft} initialTab={showFilters} groupIndex={groupIndex} setGroupIndex={setGroupIndex}
              onApply={apply} onWords={words} onClose={() => setShowFilters(null)} onClear={() => { setDraft(EMPTY_GRAPH_FILTER); setExtra({}) }} />
          )}
          <FoundList found={found} onAdd={addMany} onClose={() => setFound(null)} />
          {msg && <div className={msg.type === 'error' ? 'err' : 'red-note'} role={msg.type === 'error' ? 'alert' : 'status'}>{msg.text}</div>}
          {!graph && busy && <div className="red-loading"><LoaderCircle size={28} className="spinner" aria-hidden="true" /> Cargando la red…</div>}
        </div>
        {graph && (
          <section className={`red-graph ${histOpen && loads.length ? 'with-hist' : ''}`} aria-label="Grafo">
            <div className="red-body">
            {history}
            <div className="red-map">
            <GraphCanvas graph={shown} layout={layout} selected={dotOf(selected)} busy={busy && dotOf(busy)} onSelect={setSelected} onOpen={open} onVisit={visit}
              onEdge={(l) => setSelected(`edge:${l.key}`)} onClear={clear} view={view} path={path} hint={hint && dotOf(hint)} api={canvasApi}
              height="calc(100vh - 250px)" label={`Grafo de ${summary}. Pulsa un nodo para cargar sus vecinos.`}
              popup={selected && !selected.startsWith('more:') && (
                <Popup key={selected} graph={graph} shown={shown} selected={selected} loads={loads} loaded={loaded} busy={busy}
                  act={{ select: setSelected, close: () => { setSelected(null); canvasApi.current?.focusCanvas?.() },
                    load: (n) => load({ kind: n.kind, key: n.key, name: n.name }), open, more, resort, pair, found: addFound,
                    bidders: (c) => load({ kind: 'contract', key: c.key, name: c.name }, { force: true, bidders: 'all' }) }} />
              )}>
              <Legend hidden={hidden} onToggle={toggleKind} view={view} onView={setView} counts={counts} />
            </GraphCanvas>
            </div>
            </div>
            <p className="red-status">{summary}{hiddenNote && ` · ocultos: ${hiddenNote}`}</p>
          </section>
        )}
      </main>
    </div>
  )
}

// The view a route asks for (#/red/<kind>/<id>?view=orgs|structure), or null.
// «Estructura» is part of «Organizaciones» now: an old link to it opens that.
const routeView = (route) => (route.params?.view === 'structure' ? 'orgs' : ['contracts', 'orgs'].includes(route.params?.view) ? route.params.view : null)


// A step of the history in few words (names.js), and a second line that tells it apart: a contract's
// expediente and amount, an organization's kind and how many items it has.
function stepNames(t, graph) {
  const n = graph?.nodes.find((x) => x.id === t.center)
  if (t.pair) return { name: t.name, sub: 'Contratos entre los dos' }
  if (t.kind === 'contract') {
    return { name: shortContract(t.name, 64), sub: [n?.expediente, n?.amount ? money(n.amount) : null].filter(Boolean).join(' · ') }
  }
  const of = t.total ? `${nf(t.total)} ${noun(t.of, t.total)}` : ''
  return { name: shortOrg(t.name, 60), sub: [KIND[t.kind].es, of].filter(Boolean).join(' · ') }
}

// The popup's frame: what it is (a glyph and a word), a way to close it, then what it says. Escape closes it.
function Pop({ label, kind, glyph, close, children }) {
  return (
    <div id="red-panel" className="red-pop" role="dialog" aria-label={label} tabIndex={-1}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close() } }}>
      <div className="red-pop-head">
        <span className="red-kind">{glyph}{kind}</span>
        <button type="button" className="red-x" onClick={close} aria-label="Cerrar"><X size={15} aria-hidden="true" /></button>
      </div>
      {children}
    </div>
  )
}

// The selected node or edge, docked beside the map: a few facts and what can be done from it. A "+N" has none: a click opens it, and its pages are told on its node's card.
function Popup({ graph, shown, selected, loads, loaded, busy, act }) {
  const byId = Object.fromEntries(graph.nodes.map((n) => [n.id, n]))
  if (selected?.startsWith('edge:')) {
    const e = graph.edges.find((x) => `edge:${pairKey(x.src, x.dst)}` === selected)
    if (e) return <EdgeCard e={e} byId={byId} busy={busy} act={act} />
  }
  const n = byId[selected]
  return n ? <NodeCard n={n} graph={graph} loads={loads} loaded={loaded} busy={busy}
    act={act} /> : null
}

function NodeCard({ n, graph, loads, loaded, busy, act }) {
  const st = useDetails(explorable(n) ? n : null)
  const d = st?.status === 'done' ? st.d : null
  const isLoaded = loaded.has(n.id)
  const hiddenBidders = n.kind === 'contract' && n.n_hidden_bidders > 0 && !loads.some((x) => x.id === n.id && x.bidders === 'all')
  // Where «Acceder» goes: the organization's ficha, the contract's licitación, a lot's licitación on its Lotes tab.
  const org = n.kind === 'authority' || n.kind === 'company'
  const lotOf = n.kind === 'lot' && graph.edges.find((e) => e.rel === 'HAS_LOT' && e.dst === n.id)
  const lotContract = lotOf && graph.nodes.find((x) => x.id === lotOf.src)
  const href = org ? profileHref(n.kind, n.key)
    : n.kind === 'contract' ? licitacionHref({ syndication_id: d?.id || n.key })
    : lotContract ? licitacionHref({ syndication_id: lotContract.key }, { lote: lotNumber(n.key ?? n.id) }) : null
  const page = loads.find((l) => l.id === n.id && l.total)        // its own load: how many shown, in which order
  // An órgano or empresa with more contracts than the map shows: a search among them, its own section of the popup,
  // to put on the map the ones found.
  const searchable = page && !page.pair && page.of === 'contract' && org && remaining(page) > 0
  const facts = keyFacts(n, d)
  return (
    <Pop label={`${KIND[n.kind].es}: ${n.name}`} kind={KIND[n.kind].es} glyph={<Glyph kind={n.kind} />} close={act.close}>
      <h2 title={n.name}>{n.name}</h2>
      {facts && <p className="red-line">{facts}</p>}
      {registerLine(n, d) && <p className="red-line red-register">{registerLine(n, d)}</p>}
      {page && <Pages l={page} busy={busy} act={act} />}
      <div className="red-actions">
        {href && <a className="btn" href={href}>Acceder <ArrowRight size={14} aria-hidden="true" /></a>}
        {explorable(n) && !isLoaded && (
          <button type="button" className="btn ghost" onClick={() => act.load(n)} disabled={busy === n.id}>
            {busy === n.id ? <LoaderCircle size={14} className="spinner" aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />} Vecinos
          </button>
        )}
        {hiddenBidders && (
          <button type="button" className="btn ghost" onClick={() => act.bidders(n)} disabled={!!busy}>
            <Plus size={14} aria-hidden="true" /> {nf(n.n_hidden_bidders)} {noun('bidder', n.n_hidden_bidders)}
          </button>
        )}
      </div>
      {searchable && (
        <section className="red-find" aria-label={`Buscar entre sus ${nf(page.total)} ${noun(page.of, page.total)}`}>
          <h3>Buscar entre sus {nf(page.total)} {noun(page.of, page.total)}</h3>
          <MiniTenderSearch kind={n.kind} id={n.key} busy={busy === `found:${page.id}`} onAdd={(ids) => act.found(page, ids)} />
        </section>
      )}
    </Pop>
  )
}

// A load in the popup, on one line: how many of how many, «+» for the next page, and their order.
function Pages({ l, busy, act }) {
  const left = remaining(l), total = l.total || 0, next = Math.min(PAGE, left)
  return (
    <div className="red-pages">
      <span className="red-count"><strong>{nf(shownOf(l))}</strong> de {nf(total)} {noun(l.of, total)}</span>
      {left > 0 && (
        <button type="button" className="red-plus" onClick={() => act.more(l, PAGE)} disabled={!!busy}
          aria-label={`${nf(next)} más`} title={`Añadir ${nf(next)} ${noun(l.of, next)} más`}>
          <Plus size={14} aria-hidden="true" />{nf(next)}
        </button>
      )}
      <Select label="Orden" size="sm" align="right" value={l.sort || 'recent'} disabled={!!busy} className="red-order"
        options={SORTS.filter(([k]) => k !== 'count' || l.of !== 'contract')} onChange={(v) => act.resort(l, v)} />
    </div>
  )
}

// A DEALT link: an authority and a company, what they did together, and the contracts between them.
function EdgeCard({ e, byId, busy, act }) {
  const a = byId[e.src], co = byId[e.dst]
  return (
    <Pop label="Detalle de la relación" kind="Relación" glyph={<Line style={linkStyle(e)} />} close={act.close}>
      <h2>{a?.name} y {co?.name}</h2>
      <p className="red-line">{[`${nf(e.contracts)} ${noun('contract', e.contracts)}`, e.won ? `${nf(e.won)} adjudicado${e.won === 1 ? '' : 's'}` : 'ninguno adjudicado',
        e.amount != null && money(e.amount)].filter(Boolean).join(' · ')}</p>
      <div className="red-actions">
        <button type="button" className="btn" onClick={() => act.pair(e)} disabled={!!busy}>
          {busy === e.src ? <LoaderCircle size={14} className="spinner" aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />} Contratos entre ambos
        </button>
      </div>
    </Pop>
  )
}
