// search-ui/src/red/RedApp.jsx — the contracting network: start from a contract, an authority or a company and
// see who it touches — the authority that tendered, the companies that won and those that bid and lost.
// Route: #/red/<contract|authority|company>/<id>. The graph is a picture; the panel beside it says the
// same in words and links, so the page works with a keyboard and a screen reader alone.
import { useEffect, useMemo, useState } from 'react'
import { useHash } from '../pilot/route.js'
import { money } from '../format.js'
import { ArrowLeft, Network, LoaderCircle, Plus, ArrowUpRight } from '../icons.js'
import OrgPicker from './OrgPicker.jsx'
import GraphCanvas from './GraphCanvas.jsx'
import { neighbourhood } from './redApi.js'
import { KIND, OUTCOME, LINK, edgeText, merge, neighbours, nodeSummary, parseRed, redHref } from './model.js'
import './red.css'

const LIMITS = [20, 40, 100, 200]

export default function RedApp() {
  const hash = useHash()
  const route = parseRed(hash)
  const [opts, setOpts] = useState({ bidders: true, limit: 40 })
  const [res, setRes] = useState({ status: 'idle' })
  const [graph, setGraph] = useState(null)
  const [selected, setSelected] = useState(null)
  const [trail, setTrail] = useState([])          // the centres visited, for the way back
  const [busy, setBusy] = useState(null)          // id being expanded

  useEffect(() => {
    if (!route.kind) { setRes({ status: 'idle' }); setGraph(null); return }
    const ctl = new AbortController()
    setRes({ status: 'loading' }); setSelected(null)
    neighbourhood({ kind: route.kind, id: route.id, ...opts }, ctl.signal)
      .then((d) => {
        setRes({ status: 'done', d }); setGraph(d)
        const c = d.nodes.find((n) => n.id === d.center)
        setTrail((t) => [...t.filter((x) => x.href !== hash), { href: hash, name: c?.name || route.id, kind: route.kind }].slice(-8))
      })
      .catch((e) => { if (e.name !== 'AbortError') setRes({ status: 'error', message: e.message, code: e.status }) })
    return () => ctl.abort()
  }, [route.kind, route.id, opts]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const c = graph?.nodes.find((n) => n.id === graph.center)
    document.title = c ? `${c.name} — Red de contratación · PLACSP` : 'Red de contratación · PLACSP'
  }, [graph])

  async function expand(n) {
    if (!['contract', 'authority', 'company'].includes(n.kind)) return
    setBusy(n.id)
    try {
      const d = await neighbourhood({ kind: n.kind, id: n.key, ...opts })
      setGraph((g) => merge(g, d))
    } catch (e) {
      setRes((r) => ({ ...r, note: `No se pudieron añadir los vecinos de ${n.name}: ${e.message}` }))
    } finally { setBusy(null) }
  }
  const open = (n) => { if (n.kind !== 'lot') window.location.hash = redHref(n.kind, n.key) }

  const counts = useMemo(() => {
    const c = {}
    for (const n of graph?.nodes || []) c[n.kind] = (c[n.kind] || 0) + 1
    return c
  }, [graph])
  const summary = graph ? Object.entries(KIND).filter(([k]) => counts[k])
    .map(([k, v]) => `${counts[k]} ${(counts[k] === 1 ? v.es : v.plural).toLowerCase()}`).join(', ') : ''

  return (
    <div className="red">
      <a className="skip" href="#red-panel" onClick={(e) => { e.preventDefault(); document.getElementById('red-panel')?.focus() }}>
        Saltar al listado
      </a>
      <header>
        <div className="red-wrap red-head">
          <div className="brand">
            <h1><Network size={18} aria-hidden="true" /> Red de contratación · PLACSP</h1>
            <div className="sub">Órganos, contratos y empresas: quién adjudica, quién gana y quién licita</div>
          </div>
          <a className="red-back" href="#/"><ArrowLeft size={15} aria-hidden="true" /> Búsqueda de licitaciones</a>
        </div>
        <div className="red-wrap red-searchrow">
          <OrgPicker label="Explorar desde una empresa u órgano de contratación"
            placeholder="Nombre o NIF: «limpiezas», «Ayuntamiento de Sevilla», B12345678…"
            onPick={(o) => { window.location.hash = redHref(o.kind, o.id) }} autoFocus={!route.kind} />
          <fieldset className="red-opts">
            <legend className="sr-only">Opciones de la red</legend>
            <label><input type="checkbox" checked={opts.bidders}
              onChange={(e) => setOpts((o) => ({ ...o, bidders: e.target.checked }))} /> Incluir licitadores no adjudicatarios</label>
            <label>Contratos como máximo{' '}
              <select value={opts.limit} onChange={(e) => setOpts((o) => ({ ...o, limit: Number(e.target.value) }))}>
                {LIMITS.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </label>
          </fieldset>
        </div>
        {trail.length > 1 && (
          <nav className="red-wrap red-trail" aria-label="Recorrido">
            <ol>{trail.map((t) => (
              <li key={t.href}>{t.href === hash ? <span aria-current="page">{t.name}</span>
                : <a href={t.href}><i className={`kind-mark k-${t.kind}`} aria-hidden="true" />{t.name}</a>}</li>
            ))}</ol>
          </nav>
        )}
      </header>

      <main className="red-wrap">
        <p className="sr-only" role="status" aria-live="polite">
          {res.status === 'loading' ? 'Cargando la red…' : res.status === 'done' && graph ? `Red cargada: ${summary}.` : ''}
        </p>
        {!route.kind && <Landing />}
        {res.status === 'error' && (
          <div className="err" role="alert">
            {res.code === 404 ? 'Este elemento todavía no está en el grafo (puede que su adjudicación no se haya cargado aún).'
              : res.code === 503 ? 'El grafo no está disponible en este servidor.' : `Error: ${res.message}`}
          </div>
        )}
        {res.status === 'loading' && !graph && <div className="red-loading"><LoaderCircle size={28} className="spinner" aria-hidden="true" /> Cargando la red…</div>}
        {route.kind && graph && (
          <div className="red-layout">
            <section className="red-graph" aria-label="Grafo">
              <Legend counts={counts} />
              {res.d?.truncated && (
                <p className="red-note">Se muestran los {res.d.shown} contratos más recientes de {res.d.total.toLocaleString('es-ES')}.
                  {opts.limit < 200 && <> <button type="button" className="linkish" onClick={() => setOpts((o) => ({ ...o, limit: LIMITS.find((l) => l > o.limit) }))}>Mostrar más</button></>}
                </p>
              )}
              {res.note && <p className="red-note" role="alert">{res.note}</p>}
              <GraphCanvas graph={graph} selected={selected} onSelect={setSelected} onOpen={open}
                height="calc(100vh - 290px)" label={`Grafo de ${summary}. Centro: ${graph.nodes.find((n) => n.id === graph.center)?.name}.`} />
            </section>
            <Panel graph={graph} selected={selected} onSelect={setSelected} onExpand={expand} busy={busy} />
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
        <li><b>Un órgano de contratación</b>: sus contratos más recientes y las empresas que los ganaron o licitaron.</li>
        <li><b>Una empresa</b>: dónde ha ganado, dónde ha perdido, con qué órganos trabaja y con quién compite.</li>
        <li><b>Un contrato</b>: ábrelo desde la red de su órgano o desde una empresa para ver sus lotes y todas las ofertas.</li>
      </ul>
      <p className="sub">Las ofertas no adjudicatarias proceden de las resoluciones de adjudicación y aún se están incorporando: no todos los contratos las tienen.</p>
    </section>
  )
}

function Legend({ counts }) {
  return (
    <div className="red-legend">
      <ul aria-label="Tipos de nodo">
        {Object.entries(KIND).filter(([k]) => counts[k]).map(([k, v]) => (
          <li key={k}><Glyph kind={k} />{v.plural} <span className="n">{counts[k]}</span></li>
        ))}
      </ul>
      <ul aria-label="Tipos de enlace">
        {Object.entries(OUTCOME).map(([k, v]) => <li key={k}><Line style={v} />{v.es}</li>)}
        <li><Line style={LINK} />Licita / lote</li>
      </ul>
    </div>
  )
}

export function Glyph({ kind }) {
  const { color, shape } = KIND[kind]
  return (
    <svg className="glyph" viewBox="0 0 16 16" aria-hidden="true">
      {shape === 'diamond' ? <path d="M8 2 14 8 8 14 2 8Z" fill={color} />
        : shape === 'square' ? <rect x="3" y="3" width="10" height="10" fill={color} />
        : shape === 'triangle' ? <path d="M8 2 14 13H2Z" fill={color} />
        : <circle cx="8" cy="8" r="6" fill={color} />}
    </svg>
  )
}

function Line({ style }) {
  return (
    <svg className="line" viewBox="0 0 28 8" aria-hidden="true">
      <line x1="1" y1="4" x2="27" y2="4" stroke={style.color} strokeWidth={style.width} strokeDasharray={style.dash.join(' ') || undefined} />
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

// The selected node (or the centre) in words: what it is, and each thing it is linked to.
function Panel({ graph, selected, onSelect, onExpand, busy }) {
  const byId = Object.fromEntries(graph.nodes.map((n) => [n.id, n]))
  const n = byId[selected] || byId[graph.center]
  const isCenter = n.id === graph.center
  const groups = {}
  for (const x of neighbours(graph, n.id)) (groups[x.node.kind] ||= []).push(x)
  for (const g of Object.values(groups)) {
    g.sort((a, b) => (a.edge.outcome === 'won' ? 0 : 1) - (b.edge.outcome === 'won' ? 0 : 1) || (a.node.name || '').localeCompare(b.node.name || ''))
  }
  return (
    <aside id="red-panel" className="red-panel" tabIndex={-1} aria-label="Detalle y vecinos">
      <div className="red-card">
        <div className="red-kind"><Glyph kind={n.kind} />{KIND[n.kind].es}{isCenter ? ' · centro de la red' : ''}</div>
        <h2>{n.name}</h2>
        <div className="red-facts">{facts(n).map((f) => <span key={f}>{f}</span>)}</div>
        <p className="sub">{nodeSummary(n, graph)}</p>
        <div className="red-actions">
          {!isCenter && n.kind !== 'lot' && <a className="btn" href={redHref(n.kind, n.key)}>Explorar desde aquí <ArrowUpRight size={14} aria-hidden="true" /></a>}
          {!isCenter && n.kind !== 'lot' && (
            <button type="button" className="btn ghost" onClick={() => onExpand(n)} disabled={busy === n.id}>
              {busy === n.id ? <LoaderCircle size={14} className="spinner" aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />} Añadir sus vecinos
            </button>
          )}
          {!isCenter && <button type="button" className="btn ghost" onClick={() => onSelect(null)}>Volver al centro</button>}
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
                  <span className={`red-item-edge o-${edge.outcome || 'link'}`}>
                    {edge.rel === 'PARTICIPATED' && <Line style={OUTCOME[edge.outcome] || OUTCOME.unknown} />}
                    {edgeText(edge, n.id)}
                    {edge.amount != null && ` · ${money(edge.amount)}`}
                    {edge.price != null && edge.outcome !== 'won' && ` · oferta ${money(edge.price)}`}
                  </span>
                </button>
                {node.kind !== 'lot' && <a className="red-go" href={redHref(node.kind, node.key)} aria-label={`Explorar desde ${node.name}`}><ArrowUpRight size={15} aria-hidden="true" /></a>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </aside>
  )
}
