// search-ui/src/red/RedApp.jsx — the contracting network: authorities, contracts and companies, and who won
// or bid. The network grows as it is explored: clicking a node (or Enter on it) selects it and loads its
// neighbours, and a new search adds to what is there; what was loaded is remembered up to CACHE_MAX
// entities, the least recently seen forgotten first. "Limpiar" starts again. The filter panel restricts
// which contracts are drawn and lists entities to add, also from a sentence (search-api/nl_filter.py).
// Route: #/red/<contract|authority|company>/<id> adds that node. The panel beside the graph says the same
// as the picture in words and links, so the page works with a keyboard and a screen reader alone.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useHash } from '../pilot/route.js'
import { money } from '../format.js'
import { Network, LoaderCircle, Plus, Trash2, Funnel } from '../icons.js'
import OrgSearch from './OrgSearch.jsx'
import GraphCanvas from './GraphCanvas.jsx'
import GraphFilters from './GraphFilters.jsx'
import { neighbourhood } from './redApi.js'
import { CACHE_MAX, KIND, OUTCOME, LINK, edgeText, explorable, hasTerms, isRed, neighbours, nodeId, nodeSummary, parseRed, redHref, remember, touch } from './model.js'
import './red.css'

const LIMITS = [20, 40, 100, 200]
const REPLAY = 12          // loads redone when the filter changes, latest first

export default function RedApp() {
  const hash = useHash()
  const route = parseRed(hash)
  const [graph, setGraph] = useState(null)
  const [selected, setSelected] = useState(null)
  const [loads, setLoads] = useState([])          // what was loaded, in order: [{id, kind, key, name, total, shown, limit}]
  const [busy, setBusy] = useState(null)
  const [msg, setMsg] = useState(null)            // {type: 'error'|'note', text}
  const [limit, setLimit] = useState(40)
  const [filter, setFilter] = useState({})
  const [showFilters, setShowFilters] = useState(false)
  const tick = useRef(0)
  const graphRef = useRef(null)
  graphRef.current = graph
  const loaded = useMemo(() => new Set(loads.map((l) => l.id)), [loads])

  const load = useCallback(async ({ kind, key, name }, opts = {}) => {
    const id = nodeId(kind, key)
    setSelected(id)
    if (!explorable({ kind })) return
    if (!opts.force && loaded.has(id) && graphRef.current?.nodes.some((n) => n.id === id)) {
      setGraph((g) => touch(g, [id, ...neighbours(g, id).map((x) => x.node.id)], ++tick.current))
      return
    }
    setBusy(id); setMsg(null)
    try {
      const lim = opts.limit || limit
      const d = await neighbourhood({ kind, id: key, limit: lim, filter })
      setGraph((g) => remember(g, d, { tick: ++tick.current, max: CACHE_MAX, keep: [id] }))
      const c = d.nodes.find((n) => n.id === d.center)
      setLoads((ls) => [...ls.filter((l) => l.id !== id), { id, kind, key, name: c?.name || name || key, total: d.total, shown: d.shown, limit: lim }])
    } catch (e) {
      setMsg({ type: 'error', text: e.status === 404 ? `${name || key}: todavía no está en el grafo (puede que su adjudicación no se haya cargado aún).`
        : e.status === 503 ? 'El grafo no está disponible en este servidor.' : `No se pudieron cargar los vecinos de ${name || key}: ${e.message}` })
    } finally { setBusy(null) }
  }, [loaded, limit, filter])

  // The route adds its node (a search, a link from a result card, the browser's back button).
  useEffect(() => { if (route.kind) load({ kind: route.kind, key: route.id }) }, [route.kind, route.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // A new filter redraws what was loaded, with it.
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    const again = loads.slice(-REPLAY)
    if (!again.length) return
    let live = true
    ;(async () => {
      setBusy('all'); setMsg(null)
      let g = null
      for (const l of again) {
        try {
          const d = await neighbourhood({ kind: l.kind, id: l.key, limit: l.limit, filter })
          g = remember(g, d, { tick: ++tick.current })
        } catch { /* one that fails is left out; the others are drawn */ }
      }
      if (!live) return
      setGraph(g); setLoads(again); setBusy(null)
      setMsg(hasTerms(filter) ? { type: 'note', text: 'Red redibujada con los filtros.' } : null)
    })()
    return () => { live = false }
  }, [filter]) // eslint-disable-line react-hooks/exhaustive-deps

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

  const counts = useMemo(() => {
    const c = {}
    for (const n of graph?.nodes || []) c[n.kind] = (c[n.kind] || 0) + 1
    return c
  }, [graph])
  const summary = graph ? Object.entries(KIND).filter(([k]) => counts[k])
    .map(([k, v]) => `${counts[k]} ${(counts[k] === 1 ? v.es : v.plural).toLowerCase()}`).join(', ') : ''
  const last = loads[loads.length - 1]
  const nFilters = Object.keys(filter).length

  return (
    <div className="red">
      <a className="skip" href="#red-panel" onClick={(e) => { e.preventDefault(); document.getElementById('red-panel')?.focus() }}>
        Saltar al listado
      </a>
      <header>
        <div className="red-wrap red-head">
          <div className="brand">
            <h1><Network size={18} aria-hidden="true" /> Red de contratación</h1>
            <div className="sub">Quién adjudica, quién gana y quién licita</div>
          </div>
          <OrgSearch onPick={(o) => load({ kind: o.kind, key: o.id, name: o.name })} autoFocus={!route.kind}>
            <button type="button" className={`btn ghost red-tool ${nFilters ? 'on' : ''}`} aria-expanded={showFilters} aria-controls="red-filters"
              onClick={() => setShowFilters((v) => !v)}>
              <Funnel size={15} aria-hidden="true" /> Filtros{nFilters ? <span className="red-badge" aria-label={`${nFilters} activos`}>{nFilters}</span> : null}
            </button>
            <button type="button" className="btn ghost red-tool" onClick={clear} disabled={!graph && !loads.length}>
              <Trash2 size={15} aria-hidden="true" /> Limpiar
            </button>
          </OrgSearch>
        </div>
        {loads.length > 0 && (
          <nav className="red-wrap red-trail" aria-label="Lo cargado en la red">
            <ol>{loads.slice(-10).map((t) => (
              <li key={t.id}>
                <button type="button" className={t.id === selected ? 'on' : ''} aria-current={t.id === selected ? 'true' : undefined}
                  onClick={() => setSelected(t.id)}><i className={`kind-mark k-${t.kind}`} aria-hidden="true" />{t.name}</button>
              </li>
            ))}</ol>
            <span className="red-mem">{graph?.nodes.length || 0} de {CACHE_MAX} entidades en memoria</span>
          </nav>
        )}
      </header>

      <main className="red-wrap">
        <p className="sr-only" role="status" aria-live="polite">
          {busy ? 'Cargando…' : graph ? `Red: ${summary}.` : ''}
        </p>
        {showFilters && (
          <div id="red-filters">
            <GraphFilters applied={filter} onApply={(t) => setFilter(t)} onAdd={addMany} onClose={() => setShowFilters(false)} />
          </div>
        )}
        {msg && <div className={msg.type === 'error' ? 'err' : 'red-note'} role={msg.type === 'error' ? 'alert' : 'status'}>{msg.text}</div>}
        {!graph && !busy && <Landing />}
        {!graph && busy && <div className="red-loading"><LoaderCircle size={28} className="spinner" aria-hidden="true" /> Cargando la red…</div>}
        {graph && (
          <div className="red-layout">
            <section className="red-graph" aria-label="Grafo">
              <Legend counts={counts}>
                <label className="red-limit">Contratos por nodo{' '}
                  <select value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
                    {LIMITS.map((l) => <option key={l} value={l}>{l}</option>)}
                  </select>
                </label>
              </Legend>
              {last && last.total > last.shown && (
                <p className="red-note">{last.name}: se muestran sus {last.shown} contratos más recientes de {last.total.toLocaleString('es-ES')}.
                  {last.limit < 200 && <> <button type="button" className="linkish"
                    onClick={() => load(last, { force: true, limit: LIMITS.find((l) => l > last.limit) })}>Mostrar más</button></>}
                </p>
              )}
              <GraphCanvas graph={graph} selected={selected} busy={busy} onSelect={setSelected}
                onOpen={(n) => load({ kind: n.kind, key: n.key, name: n.name })}
                height="calc(100vh - 300px)" label={`Grafo de ${summary}. Pulsa un nodo para cargar sus vecinos.`} />
            </section>
            <Panel graph={graph} selected={selected} loaded={loaded} busy={busy} onSelect={setSelected}
              onLoad={(n) => load({ kind: n.kind, key: n.key, name: n.name })} />
          </div>
        )}
      </main>
    </div>
  )
}

function Landing() {
  return (
    <section className="red-landing">
      <h2>Explora la red de una empresa, un órgano o un contrato</h2>
      <ul>
        <li>Busca una <b>empresa</b> o un <b>órgano de contratación</b> arriba: se añade a la red con sus contratos.</li>
        <li><b>Pulsa un nodo</b> para cargar sus vecinos. La red crece y recuerda hasta {CACHE_MAX} entidades; cada búsqueda nueva se suma a lo que hay y <b>Limpiar</b> empieza de cero.</li>
        <li>En <b>Filtros</b> puedes restringir los contratos (fechas, importe, tipo, procedimiento, CPV, comunidad, competencia), listar órganos, empresas o contratos que los cumplan, o escribir el filtro con palabras.</li>
      </ul>
      <p className="sub">Las ofertas no adjudicatarias proceden de las resoluciones de adjudicación y aún se están incorporando: no todos los contratos las tienen.</p>
    </section>
  )
}

// What each mark is, in the pilot's words and colours.
function Legend({ counts, children }) {
  return (
    <div className="red-legend">
      <ul aria-label="Tipos de nodo">
        {Object.entries(KIND).filter(([k]) => counts[k]).map(([k, v]) => (
          <li key={k}><Glyph kind={k} />{v.plural} <span className="n">{counts[k]}</span></li>
        ))}
      </ul>
      <ul aria-label="Tipos de enlace">
        <li><Line style={OUTCOME.won} />Adjudicación</li>
        <li><Line style={LINK} />Oferta no adjudicada, licitación o lote</li>
      </ul>
      <span className="red-legend-tools">{children}</span>
    </div>
  )
}

export function Glyph({ kind }) {
  const { color, shape } = KIND[kind]
  return (
    <svg className="glyph" viewBox="0 0 16 16" aria-hidden="true">
      {shape === 'diamond' ? <path d="M8 3 13 8 8 13 3 8Z" fill={color} /> : <circle cx="8" cy="8" r={kind === 'lot' ? 4 : 6} fill={color} />}
    </svg>
  )
}

function Line({ style }) {
  return (
    <svg className="line" viewBox="0 0 28 8" aria-hidden="true">
      <line x1="1" y1="4" x2="27" y2="4" stroke={style.color} strokeWidth={style.width} />
    </svg>
  )
}

function facts(n) {
  return [
    n.kind !== 'contract' && n.key,
    n.expediente && `Exp. ${n.expediente}`,
    n.amount != null && money(n.amount),
    n.date && String(n.date).slice(0, 10),
    n.is_ute && 'UTE',
    n.org_top_level,
  ].filter(Boolean)
}

// The selected node in words: what it is, and each thing it is linked to.
function Panel({ graph, selected, loaded, busy, onSelect, onLoad }) {
  const byId = Object.fromEntries(graph.nodes.map((n) => [n.id, n]))
  const n = byId[selected]
  if (!n) {
    return (
      <aside id="red-panel" className="red-panel" tabIndex={-1} aria-label="Detalle">
        <div className="red-card"><p className="sub">Pulsa un nodo del grafo, o uno de lo cargado arriba, para ver aquí sus vínculos.</p></div>
      </aside>
    )
  }
  const groups = {}
  for (const x of neighbours(graph, n.id)) (groups[x.node.kind] ||= []).push(x)
  for (const g of Object.values(groups)) {
    g.sort((a, b) => (a.edge.outcome === 'won' ? 0 : 1) - (b.edge.outcome === 'won' ? 0 : 1) || (a.node.name || '').localeCompare(b.node.name || ''))
  }
  const isLoaded = loaded.has(n.id)
  return (
    <aside id="red-panel" className="red-panel" tabIndex={-1} aria-label="Detalle y vecinos">
      <div className="red-card">
        <div className="red-kind"><Glyph kind={n.kind} />{KIND[n.kind].es}</div>
        <h2>{n.name}</h2>
        <div className="red-facts">{facts(n).map((f) => <span key={f}>{f}</span>)}</div>
        <p className="sub">{nodeSummary(n, graph)}</p>
        <div className="red-actions">
          {explorable(n) && !isLoaded && (
            <button type="button" className="btn" onClick={() => onLoad(n)} disabled={busy === n.id}>
              {busy === n.id ? <LoaderCircle size={14} className="spinner" aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />} Cargar sus vecinos
            </button>
          )}
          {isLoaded && <span className="red-done">Vecinos cargados</span>}
          {explorable(n) && <a className="btn ghost" href={redHref(n.kind, n.key)}>Enlace a este nodo</a>}
        </div>
      </div>
      {['authority', 'contract', 'lot', 'company'].filter((k) => groups[k]).map((k) => (
        <section key={k} className="red-group" aria-labelledby={`g-${k}`}>
          <h3 id={`g-${k}`}><Glyph kind={k} />{KIND[k].plural} <span className="n">{groups[k].length}</span></h3>
          <ul>
            {groups[k].map(({ node, edge }) => (
              <li key={node.id}>
                <button type="button" className="red-item" onClick={() => onSelect(node.id)} aria-label={`${node.name}. ${edgeText(edge, n.id)}. Seleccionar`}>
                  <span className="red-item-name">{node.name}</span>
                  <span className={`red-item-edge o-${edge.outcome === 'won' ? 'won' : 'other'}`}>
                    {edge.rel === 'PARTICIPATED' && <Line style={OUTCOME[edge.outcome] || OUTCOME.unknown} />}
                    {edgeText(edge, n.id)}
                    {edge.amount != null && ` · ${money(edge.amount)}`}
                    {edge.price != null && edge.outcome !== 'won' && ` · oferta ${money(edge.price)}`}
                  </span>
                </button>
                {explorable(node) && !loaded.has(node.id) && (
                  <button type="button" className="red-go" onClick={() => onLoad(node)} aria-label={`Cargar los vecinos de ${node.name}`}>
                    <Plus size={15} aria-hidden="true" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </aside>
  )
}
