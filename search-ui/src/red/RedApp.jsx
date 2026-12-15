// search-ui/src/red/RedApp.jsx — the contracting network: authorities, contracts and companies, and who won
// or bid. The network grows as it is explored: clicking a node (or Enter on it) selects it and loads its
// neighbours, a page at a time (PAGE items, the latest first, winners only); what is left is a "+N" node on
// it that lets out the next items when opened, and a contract whose losing bidders were left out gets a
// "+N licitadores" one. A new search adds to what is there; what was loaded is remembered up to CACHE_MAX
// entities, the least recently seen forgotten first, never a node expanded. "Limpiar" starts again. The
// view draws contracts, or only organizations (one link per authority and company that dealt). The filter
// panel restricts which contracts are drawn and lists entities to add, also from a sentence
// (search-api/nl_filter.py). Each load remembers the node the reader came from, so the path explored stays
// drawn whole and the trail in the header retraces it.
// Route: #/red/<contract|authority|company>/<id> adds that node. The selected node opens a popup beside it on
// the map: a few facts, its actions (its neighbours, its pages and order, the licitación or the
// organization's licitaciones) and, on demand, its links in words, so the page works with a keyboard and a
// screen reader alone.
// Inside the buscador (App) the page has no header of its own: `host` gives the header's slots, where its
// tools (Filtros, Limpiar) and the trail of what was loaded go while it is `active`, `pickRef`, which the
// buscador's search bar calls with the company or authority picked, and `showTenders`, which shows an
// organization's tenders in the search. Without `host` it draws its own header.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useHash } from '../pilot/route.js'
import { shortOrg } from '../pilot/labels.js'
import { money } from '../format.js'
import { Network, LoaderCircle, Plus, Trash2, Funnel, X, Check, Search, ArrowRight, ChevronDown } from '../icons.js'
import SearchBar from '../components/SearchBar.jsx'
import Select from '../components/Select.jsx'
import GraphCanvas from './GraphCanvas.jsx'
import Legend, { Glyph, Line } from './Legend.jsx'
import { keyFacts, useDetails } from './Details.jsx'
import { licitacionHref } from '../components/licitacion/facts.js'
import GraphFilters, { EMPTY_GRAPH_FILTER, FoundList } from './GraphFilters.jsx'
import FilterTally from '../components/FilterTally.jsx'
import { criteriaOf, inapplicable, removeFromGroup } from '../filters.js'
import { find, neighbourhood } from './redApi.js'
import { CACHE_MAX, FLOWER, CHOOSE, KIND, OUTCOME, PAGE, afterPage, bloom, contractTerms, display, edgeText, explorable, explored, forget,
  filterToGraphFilter, graphFilterToGroup, hasTerms, isRed, itemKind, itemPart, neighbours, nf, nodeId, noun, pageItems, pairKey,
  parseRed, redHref, remaining, remember, shownOf, touch } from './model.js'
import './red.css'

export { Glyph }

const REPLAY = 12          // loads redone when the filter or the view changes, latest first
const SORTS = [['recent', 'Más recientes'], ['amount', 'Mayor importe'], ['count', 'Más frecuentes']]

export default function RedApp({ host }) {
  const hash = useHash()
  const [scope, setScope] = useState('all')        // the bar's scope, when the page draws its own
  const route = parseRed(hash)
  const [graph, setGraph] = useState(null)
  const [selected, setSelected] = useState(null)
  const [loads, setLoads] = useState([])          // what was loaded, in order (model.js: a load)
  const [busy, setBusy] = useState(null)
  const [msg, setMsg] = useState(null)            // {type: 'error'|'note', text}
  const [view, setView] = useState('contracts')   // contracts | orgs
  const [hidden, setHidden] = useState(() => new Set())   // kinds the reader hid
  const [hint, setHint] = useState(null)          // a node the trail points at
  const [linksOpen, setLinksOpen] = useState(false)   // the popup's list of links, open or not (kept across nodes)
  // The filter is the search's (filters.js), shared through `host` so both views read the same one: `draft`
  // while the filter screen is open, `applied` what the network is drawn with (the host's when there is one);
  // `extra` holds terms from a sentence the screen has no tab for, and stays here.
  const [draft, setDraft] = useState(EMPTY_GRAPH_FILTER)
  const [own, setOwn] = useState(EMPTY_GRAPH_FILTER)
  const applied = host?.filter ?? own
  const setApplied = host?.setFilter ?? setOwn
  const [extra, setExtra] = useState({})
  const [listing, setListing] = useState({})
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
  const shown = useMemo(() => display(graph, loads, { hidden, selected }), [graph, loads, hidden, selected])
  const shownRef = useRef(shown)
  shownRef.current = shown
  const path = useMemo(() => explored(graph, loads), [graph, loads])
  // The dial the canvas lays out: the latest load of the node now at the centre, its items in the server's order.
  const lead = useMemo(() => [...loads].reverse().find((l) => l.center === graph?.center), [loads, graph?.center])
  const layout = useMemo(() => lead && { center: lead.center, items: lead.items || [] }, [lead])

  // One page of a load's neighbours, as the view draws them (a contract, or a pair, always as contracts).
  const ask = useCallback((l, { offset = 0, limit = PAGE, sort = l.sort } = {}) => neighbourhood({
    kind: l.kind, id: l.key, limit, offset, sort: sort || 'recent', bidders: l.bidders || 'winners',
    view: l.kind === 'contract' || l.pair ? 'contracts' : view,
    filter: l.pair ? { ...filter, company_nifs: [l.pair] } : filter,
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
  // The next CHOOSE items, to add one by one.
  const choose = (l) => ask(l, { offset: l.next || 0, limit: CHOOSE })
  const addOne = (l, d, id, pick) => grow(l, d, { offset: l.next || 0, pick, only: id })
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
  useEffect(() => {
    if (route.kind) load({ kind: route.kind, key: route.id })
  }, [route.kind, route.id]) // eslint-disable-line react-hooks/exhaustive-deps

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
    if (!loads.length) return
    return redraw(loads.slice(-REPLAY))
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
  async function list(spec, more = {}) {
    setFound({ status: 'loading' })
    try { setFound({ status: 'done', ...(await find(spec, 50)), ...more }) } catch (e) { setFound({ status: 'error', message: e.message }) }
  }
  // The filter screen's button: the network is drawn with the filter; listing also lists what it describes.
  function apply(target) {
    setApplied(draft); setShowFilters(null)
    if (target !== 'red') {
      const spec = { ...filterToGraphFilter(draft), ...extra, entity: target, name: listing.name, min_contracts: listing.min_contracts }
      list(Object.fromEntries(Object.entries(spec).filter(([, v]) => v !== undefined && v !== '')))
    }
  }
  // A sentence the model read: its criteria go to the filter (and draw the network), what it found is listed.
  function words(r) {
    const { group, listing: l, extra: x } = graphFilterToGroup(r.filter)
    const next = { ...EMPTY_GRAPH_FILTER, groups: [{ ...EMPTY_GRAPH_FILTER.groups[0], ...group }] }
    setDraft(next); setApplied(next); setExtra(x); setListing({ entity: l.entity, name: l.name, min_contracts: l.min_contracts })
    setShowFilters(null)
    setFound({ status: r.error ? 'error' : 'done', results: r.results || [], description: r.description, message: r.error, fromWords: true })
  }
  const openFilters = (tab = 'cpv', gi = 0) => { setDraft(applied); setGroupIndex(gi); setShowFilters(tab) }

  const counts = useMemo(() => {
    const c = {}
    for (const n of graph?.nodes || []) c[n.kind] = (c[n.kind] || 0) + 1
    return c
  }, [graph])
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
        <Funnel size={18} aria-hidden="true" /> Filtros{nFilters ? <span className="filtros-badge" aria-label={`${nFilters} activos`}>{nFilters}</span> : null}
      </button>
      <button type="button" className="filtros-btn" onClick={clear} disabled={!graph && !loads.length}>
        <Trash2 size={18} aria-hidden="true" /> Limpiar
      </button>
    </>
  )
  // The trail: each step of the path, in order; pointing at one shows it on the map, choosing it goes there.
  const current = loads.some((l) => l.center === selected) ? selected : loads[loads.length - 1]?.center
  const trailRef = useRef(null)
  useEffect(() => { trailRef.current?.querySelector('.on')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }) }, [current, loads.length])
  // No scrollbar: an end fades out when there is more past it, and the wheel scrolls the trail sideways.
  useEffect(() => {
    const ol = trailRef.current
    if (!ol) return undefined
    const edges = () => {
      ol.classList.toggle('more-l', ol.scrollLeft > 2)
      ol.classList.toggle('more-r', ol.scrollLeft + ol.clientWidth < ol.scrollWidth - 2)
    }
    const wheel = (e) => {
      if (ol.scrollWidth <= ol.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
      e.preventDefault(); ol.scrollLeft += e.deltaY
    }
    edges()
    ol.addEventListener('scroll', edges, { passive: true })
    ol.addEventListener('wheel', wheel, { passive: false })
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(edges) : null
    ro?.observe(ol)
    return () => { ol.removeEventListener('scroll', edges); ol.removeEventListener('wheel', wheel); ro?.disconnect() }
  }, [loads.length > 0, host?.trailEl]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const ol = trailRef.current; if (ol) { ol.classList.toggle('more-l', ol.scrollLeft > 2); ol.classList.toggle('more-r', ol.scrollLeft + ol.clientWidth < ol.scrollWidth - 2) } }, [loads])
  const trail = loads.length > 0 && (
    <nav className={`red-trail ${host ? '' : 'red-wrap'}`} aria-label="Lo cargado en la red"
      title={`${graph?.nodes.length || 0} de ${CACHE_MAX} entidades en memoria`}>
      <ol ref={trailRef}>{loads.map((t) => (
        <li key={t.id}>
          <button type="button" className={t.center === current ? 'on' : ''} aria-current={t.center === current ? 'step' : undefined}
            aria-label={`${t.pair ? 'Contratos entre' : KIND[t.kind].es}: ${t.name}`} title={t.name}
            onMouseEnter={() => setHint(t.center)} onMouseLeave={() => setHint(null)} onFocus={() => setHint(t.center)} onBlur={() => setHint(null)}
            onClick={() => { setSelected(t.center); canvasApi.current?.focus(t.center) }}>
            <i className={`kind-mark k-${t.kind}`} aria-hidden="true" />{stepName(t, graph)}
          </button>
        </li>
      ))}</ol>
    </nav>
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
          {host.trailEl && trail && createPortal(trail, host.trailEl)}
        </>
      ) : (
        <header>
          <div className="red-wrap red-head">
            <div className="brand">
              <h1><Network size={18} aria-hidden="true" /> Red de contratación</h1>
              <div className="sub">Quién adjudica, quién gana y quién licita</div>
            </div>
            <SearchBar scope={scope} onScope={(k) => k !== 'contract' && setScope(k)} onPick={pick} autoFocus={!route.kind}>
              {tools}
            </SearchBar>
          </div>
          {trail}
        </header>
      )}

      <main className="red-wrap">
        <p className="sr-only" role="status" aria-live="polite">
          {busy ? 'Cargando…' : graph ? `Red: ${summary}.` : ''}
        </p>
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
          <GraphFilters state={draft} setState={setDraft} listing={listing} setListing={setListing} initialTab={showFilters} groupIndex={groupIndex} setGroupIndex={setGroupIndex}
            onApply={apply} onWords={words} onClose={() => setShowFilters(null)} onClear={() => { setDraft(EMPTY_GRAPH_FILTER); setExtra({}) }} />
        )}
        <FoundList found={found} onAdd={addMany} onClose={() => setFound(null)} />
        {msg && <div className={msg.type === 'error' ? 'err' : 'red-note'} role={msg.type === 'error' ? 'alert' : 'status'}>{msg.text}</div>}
        {!graph && busy && <div className="red-loading"><LoaderCircle size={28} className="spinner" aria-hidden="true" /> Cargando la red…</div>}
        {graph && (
          <section className="red-graph" aria-label="Grafo">
            <GraphCanvas graph={shown} layout={layout} selected={selected} busy={busy} onSelect={setSelected} onOpen={open}
              onEdge={(l) => setSelected(`edge:${l.key}`)} path={path} hint={hint} api={canvasApi}
              height="calc(100vh - 250px)" label={`Grafo de ${summary}. Pulsa un nodo para cargar sus vecinos.`}
              popup={selected && (
                <Popup key={selected} graph={graph} shown={shown} selected={selected} loads={loads} loaded={loaded} busy={busy} hidden={hidden} host={host}
                  linksOpen={linksOpen} setLinksOpen={setLinksOpen}
                  act={{ select: setSelected, close: () => { setSelected(null); canvasApi.current?.focusCanvas?.() },
                    load: (n) => load({ kind: n.kind, key: n.key, name: n.name }), open, more, choose, addOne, resort, pair,
                    bidders: (c) => load({ kind: 'contract', key: c.key, name: c.name }, { force: true, bidders: 'all' }), toggle: toggleKind }} />
              )}>
              <Legend hidden={hidden} onToggle={toggleKind} view={view} onView={setView} counts={counts} />
            </GraphCanvas>
            <p className="red-status">{summary}{hiddenNote && ` · ocultos: ${hiddenNote}`}</p>
          </section>
        )}
      </main>
    </div>
  )
}

// A step of the trail in few words: an organization's short name, a contract's expediente.
function stepName(t, graph) {
  if (t.pair) return t.name
  if (t.kind !== 'contract') return shortOrg(t.name, 34)
  const n = graph?.nodes.find((x) => x.id === t.center)
  return n?.expediente || (t.name?.length > 32 ? `${t.name.slice(0, 31)}…` : t.name)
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

// The selected node, edge or "+N", beside it on the map: a few facts and what can be done from it. Its links
// in words are one click away.
function Popup({ graph, shown, selected, loads, loaded, busy, hidden, host, linksOpen, setLinksOpen, act }) {
  const byId = Object.fromEntries(graph.nodes.map((n) => [n.id, n]))
  if (selected?.startsWith('edge:')) {
    const e = graph.edges.find((x) => `edge:${pairKey(x.src, x.dst)}` === selected)
    if (e) return <EdgeCard e={e} byId={byId} busy={busy} act={act} />
  }
  const cl = selected?.startsWith('more:') ? shown.nodes.find((x) => x.id === selected) : null
  if (cl) {
    const l = loads.find((x) => x.id === cl.load), parent = byId[cl.parent]
    return (
      <Pop label="Por mostrar" kind="Por mostrar" glyph={<Glyph kind="more" />} close={act.close}>
        <h2>{cl.name}</h2>
        <p className="sub">{cl.bidders ? `Empresas que licitaron sin ganar en «${shortOrg(parent?.name, 60)}».` : `De ${shortOrg(parent?.name, 60)}.`}</p>
        {l && <Pages l={l} graph={graph} busy={busy} act={act} />}
        <div className="red-actions">
          <button type="button" className="btn" onClick={() => act.open(cl)} disabled={!!busy}>
            {busy === cl.id ? <LoaderCircle size={14} className="spinner" aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}
            {cl.bidders ? ' Mostrar los licitadores' : ` Desplegar ${Math.min(FLOWER, cl.count)} más`}
          </button>
          {parent && <button type="button" className="btn ghost" onClick={() => act.select(parent.id)}>Volver a {shortOrg(parent.name, 24)}</button>}
        </div>
      </Pop>
    )
  }
  const n = byId[selected]
  return n ? <NodeCard n={n} graph={graph} loads={loads} loaded={loaded} busy={busy} hidden={hidden} host={host}
    linksOpen={linksOpen} setLinksOpen={setLinksOpen} act={act} /> : null
}

function NodeCard({ n, graph, loads, loaded, busy, hidden, host, linksOpen, setLinksOpen, act }) {
  const st = useDetails(explorable(n) ? n : null)
  const d = st?.status === 'done' ? st.d : null
  const groups = {}
  for (const x of neighbours(graph, n.id)) (groups[x.node.kind] ||= []).push(x)
  // In the order its pages came in (the order chosen), as round the dial; then winners first, by name.
  const rank = new Map([...loads].reverse().find((l) => l.center === n.id)?.items?.map((id, i) => [id, i]) || [])
  for (const g of Object.values(groups)) {
    g.sort((a, b) => (rank.get(a.node.id) ?? 1e9) - (rank.get(b.node.id) ?? 1e9)
      || (a.edge.outcome === 'won' || a.edge.won ? 0 : 1) - (b.edge.outcome === 'won' || b.edge.won ? 0 : 1) || (a.node.name || '').localeCompare(b.node.name || ''))
  }
  const nLinks = Object.values(groups).reduce((a, g) => a + g.length, 0)
  const isLoaded = loaded.has(n.id)
  const l = loads.find((x) => x.id === n.id)
  const hiddenBidders = n.kind === 'contract' && n.n_hidden_bidders > 0 && !loads.some((x) => x.id === n.id && x.bidders === 'all')
  const lic = n.kind === 'contract' && licitacionHref({ syndication_id: d?.id || n.key })
  const org = n.kind === 'authority' || n.kind === 'company'
  return (
    <Pop label={`${KIND[n.kind].es}: ${n.name}`} kind={KIND[n.kind].es} glyph={<Glyph kind={n.kind} />} close={act.close}>
      <h2 title={n.name}>{n.name}</h2>
      <div className="red-facts">{keyFacts(n, d).map((f) => <span key={f}>{f}</span>)}</div>
      {l && l.kind !== 'contract' && <Pages l={l} graph={graph} busy={busy} act={act} />}
      {hiddenBidders && (
        <p className="red-count">{nf(n.n_hidden_bidders)} {noun('bidder', n.n_hidden_bidders)} más sin dibujar.{' '}
          <button type="button" className="linkish" onClick={() => act.bidders(n)} disabled={!!busy}>Mostrar todos</button></p>
      )}
      <div className="red-actions">
        {lic && <a className="btn" href={lic}>Ver la licitación <ArrowRight size={14} aria-hidden="true" /></a>}
        {org && host?.showTenders && (
          <button type="button" className="btn" onClick={() => host.showTenders({ kind: n.kind, id: n.key, name: n.name })}>
            <Search size={14} aria-hidden="true" /> Ver sus licitaciones
          </button>
        )}
        {explorable(n) && !isLoaded && (
          <button type="button" className="btn ghost" onClick={() => act.load(n)} disabled={busy === n.id}>
            {busy === n.id ? <LoaderCircle size={14} className="spinner" aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />} Cargar sus vecinos
          </button>
        )}
      </div>
      <div className="red-pop-foot">
        {nLinks > 0 && (
          <button type="button" className="red-more" aria-expanded={linksOpen} onClick={() => setLinksOpen(!linksOpen)}>
            <ChevronDown size={14} aria-hidden="true" /> {nLinks} {nLinks === 1 ? 'vínculo' : 'vínculos'} en la red
          </button>
        )}
        {explorable(n) && <a className="red-perma" href={redHref(n.kind, n.key)}>Enlace</a>}
      </div>
      {linksOpen && <div className="red-links">
        {['authority', 'contract', 'lot', 'company'].filter((k) => groups[k]).map((k) => (
          <section key={k} className="red-group" aria-labelledby={`g-${k}`}>
            <h3 id={`g-${k}`}><Glyph kind={k} />{KIND[k].plural} <span className="n">{groups[k].length}</span></h3>
            {hidden.has(k) ? (
              <p className="red-hidden">Ocultos en el grafo.{' '}
                <button type="button" className="linkish" onClick={() => act.toggle(k)}>Mostrar {KIND[k].plural.toLowerCase()}</button></p>
            ) : (
              <ul>
                {groups[k].map(({ node, edge }) => (
                  <li key={node.id}>
                    <button type="button" className="red-item" onClick={() => act.select(node.id)} aria-label={`${node.name}. ${edgeText(edge, n.id)}. Seleccionar`}>
                      <span className="red-item-name">{node.name}</span>
                      <span className={`red-item-edge o-${edge.outcome === 'won' || edge.won ? 'won' : 'other'}`}>
                        {(edge.rel === 'PARTICIPATED' || edge.rel === 'DEALT') && <Line style={edge.rel === 'DEALT' ? { color: edge.won ? '#16a34a' : '#9ca3af', width: 2 } : OUTCOME[edge.outcome] || OUTCOME.unknown} />}
                        {edgeText(edge, n.id)}
                        {edge.amount != null && ` · ${money(edge.amount)}`}
                        {edge.price != null && edge.outcome !== 'won' && ` · oferta ${money(edge.price)}`}
                      </span>
                    </button>
                    {edge.rel === 'DEALT' && (
                      <button type="button" className="red-go red-go-text" onClick={() => act.select(`edge:${pairKey(edge.src, edge.dst)}`)}
                        aria-label={`La relación entre ${n.name} y ${node.name}`}>Relación</button>
                    )}
                    {explorable(node) && !loaded.has(node.id) && (
                      <button type="button" className="red-go" onClick={() => act.load(node)} aria-label={`Cargar los vecinos de ${node.name}`}>
                        <Plus size={15} aria-hidden="true" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>}
    </Pop>
  )
}

// A load's pages: how many of how many, in which order, the next page, or the next ones to choose from.
function Pages({ l, graph, busy, act }) {
  const [choice, setChoice] = useState(null)     // {status, d, offset} | null
  useEffect(() => { setChoice(null) }, [l.id, l.sort, l.next])
  const left = remaining(l), total = l.total || 0
  const has = new Set(graph.nodes.map((n) => n.id))
  async function toggle() {
    if (choice) return setChoice(null)
    setChoice({ status: 'loading' })
    try { setChoice({ status: 'done', d: await act.choose(l), offset: l.next || 0 }) } catch (e) { setChoice({ status: 'error', message: e.message }) }
  }
  const items = choice?.d ? pageItems(choice.d, l.of) : []
  const meta = (it) => {
    if (it.kind === 'contract') return [it.date && String(it.date).slice(0, 10), it.amount != null && money(it.amount)].filter(Boolean).join(' · ')
    const e = choice.d.edges.find((x) => x.rel === 'DEALT' && (x.src === it.id || x.dst === it.id))
    return e ? edgeText(e) : ''
  }
  return (
    <div className="red-pages">
      <div className="red-pages-row">
        <span className="red-count"><strong>{nf(shownOf(l))}</strong> de {nf(total)} {noun(l.of, total)}</span>
        <span className="red-sort">Orden
          <Select label="Orden" size="sm" align="right" value={l.sort || 'recent'} disabled={!!busy}
            options={SORTS.filter(([k]) => k !== 'count' || l.of !== 'contract').map(([k, es]) => [k, es])}
            onChange={(v) => act.resort(l, v)} />
        </span>
      </div>
      {left > 0 && (
        <div className="red-actions">
          <button type="button" className="btn ghost sm" onClick={() => act.more(l, PAGE)} disabled={!!busy}>+{Math.min(PAGE, left)} más</button>
          <button type="button" className="btn ghost sm" aria-expanded={!!choice} onClick={toggle}>Elegir…</button>
        </div>
      )}
      {choice?.status === 'loading' && <p className="red-count"><LoaderCircle size={13} className="spinner" aria-hidden="true" /> Cargando…</p>}
      {choice?.status === 'error' && <p className="red-count" role="alert">No se pudieron listar: {choice.message}</p>}
      {choice?.status === 'done' && (
        <ol className="red-choose" aria-label={`Siguientes ${noun(l.of, 2)}`}>
          {items.map((it, i) => {
            const added = has.has(it.id)
            return (
              <li key={it.id}>
                <span className="red-choose-text"><span className="red-item-name">{it.kind === 'contract' ? it.name : shortOrg(it.name, 60)}</span>
                  <span className="rf-meta">{meta(it)}</span></span>
                <button type="button" className="red-go" disabled={added} onClick={() => act.addOne(l, choice.d, it.id, choice.offset + i)}
                  aria-label={added ? `${it.name}: ya en la red` : `Añadir ${it.name} a la red`}>
                  {added ? <Check size={15} aria-hidden="true" /> : <Plus size={15} aria-hidden="true" />}
                </button>
              </li>
            )
          })}
          {!items.length && <li className="red-count">No hay más.</li>}
        </ol>
      )}
    </div>
  )
}

// A DEALT link: an authority and a company, what they did together, and the contracts between them.
function EdgeCard({ e, byId, busy, act }) {
  const a = byId[e.src], co = byId[e.dst]
  return (
    <Pop label="Detalle de la relación" kind="Relación" glyph={<Line style={{ color: e.won ? '#16a34a' : '#9ca3af', width: 3 }} />} close={act.close}>
      <h2>{a?.name} y {co?.name}</h2>
      <div className="red-facts">
        <span>{nf(e.contracts)} {noun('contract', e.contracts)}</span>
        <span>{e.won ? `${nf(e.won)} adjudicado${e.won === 1 ? '' : 's'}` : 'ninguno adjudicado'}</span>
        {e.amount != null && <span>{money(e.amount)}</span>}
        {e.last && <span>último {String(e.last).slice(0, 10)}</span>}
      </div>
      <div className="red-actions">
        <button type="button" className="btn" onClick={() => act.pair(e)} disabled={!!busy}>
          {busy === e.src ? <LoaderCircle size={14} className="spinner" aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />} Ver los contratos entre ambos
        </button>
      </div>
      <div className="red-pop-foot">
        {a && <button type="button" className="linkish" onClick={() => act.select(a.id)}>{shortOrg(a.name, 26)}</button>}
        {co && <button type="button" className="linkish" onClick={() => act.select(co.id)}>{shortOrg(co.name, 26)}</button>}
      </div>
    </Pop>
  )
}
