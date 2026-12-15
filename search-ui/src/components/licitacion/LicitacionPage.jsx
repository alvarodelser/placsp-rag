// One licitación on its own page (#/licitacion/<id>): where a result's title, a saved licitación and
// the links in our emails lead. Everything stored about it, more than a result card: the key figures,
// the description, the award lot by lot (from the graph), the pliego criteria and documents (from the
// platform), the analysis of its documents when the pilot has read them, its status history, its facts,
// and the licitaciones closest to it in meaning.
import { useEffect, useState } from 'react'
import { getLicitacion, getSimilar } from '../../api.js'
import { useAuth } from '../../AuthContext.jsx'
import { money } from '../../format.js'
import cpvMap from '../../codelists/cpv.json'
import nutsMap from '../../codelists/nuts.json'
import { ArrowLeft, ArrowRight, Bookmark, ExternalLink, FileText, LoaderCircle, Network, Sparkles, Trophy } from '../../icons.js'
import { redHref } from '../../red/model.js'
import UserMenu from '../UserMenu.jsx'
import { goSearch } from '../account/route.js'
import { deadlineInfo, docName, formatDate, licitacionHref, statusLabel } from './facts.js'

const nif = (s) => (s ? s.replace(/[\s.-]/g, '').toUpperCase() : null)   // as the graph spells it
const DESC_CUT = 600

function Section({ title, aside, children }) {
  return (
    <section className="lic-sec">
      <div className="lic-sec-head"><h3>{title}</h3>{aside}</div>
      {children}
    </section>
  )
}

function Net({ kind, id, children }) {
  return id ? <a className={`netname k-${kind}`} href={redHref(kind, id)}>{children}</a> : children
}

function Figures({ doc, award }) {
  const dl = deadlineInfo(doc.submission_deadline)
  const awarded = doc.awarded_amount ?? award?.awarded
  const tiles = [
    ['Presupuesto', money(doc.budget_amount)],
    ['Valor estimado', money(doc.estimated_value)],
    ['Adjudicación', money(awarded)],
    ['Fin de plazo', doc.submission_deadline && formatDate(doc.submission_deadline), dl?.cls],
  ].filter(([, v]) => v)
  if (!tiles.length) return null
  return (
    <div className="lic-figures">
      {tiles.map(([l, v, cls]) => (
        <div className={`lic-fig${cls ? ` ${cls}` : ''}`} key={l}><span>{l}</span><b>{v}</b></div>
      ))}
    </div>
  )
}

function Description({ text }) {
  const [open, setOpen] = useState(false)
  if (!text) return null
  const long = text.length > DESC_CUT
  return (
    <Section title="Descripción">
      <p className="lic-desc">{long && !open ? `${text.slice(0, DESC_CUT).trimEnd()}…` : text}</p>
      {long && <button type="button" className="btn-link" onClick={() => setOpen(!open)}>{open ? 'Ver menos' : 'Ver todo'}</button>}
    </Section>
  )
}

/** The award: lot by lot from the graph (winners, offers, how many bid), else what the document says. */
function Award({ doc, award }) {
  const lots = (award?.lots || []).filter((l) => (l.winners || []).length || l.n_bids)
  if (!lots.length && !doc.adjudicatario) return null
  const many = lots.length > 1
  const took = award?.n_bidders || doc.n_bids
  return (
    <Section title="Adjudicación" aside={took ? <span className="muted">{took} empresa{took === 1 ? '' : 's'} participaron</span> : null}>
      {lots.length ? (
        <div className="lic-lots">
          {lots.map((l, i) => (
            <div className="lic-lot" key={l.key || i}>
              {many && <div className="lic-lot-name">{l.name || `Lote ${i + 1}`}{l.amount ? <span className="muted"> · {money(l.amount)}</span> : null}</div>}
              {(l.winners || []).map((w) => (
                <div className="lic-winner" key={w.nif || w.name}>
                  <Trophy size={14} />
                  <Net kind="company" id={nif(w.nif)}>{w.name}</Net>
                  {w.amount ? <b>{money(w.amount)}</b> : null}
                </div>
              ))}
              <div className="lic-lot-meta">
                {[l.n_bids && `${l.n_bids} oferta${l.n_bids === 1 ? '' : 's'}`,
                  l.lower_tender_amount && l.higher_tender_amount && l.lower_tender_amount !== l.higher_tender_amount
                    && `ofertas de ${money(l.lower_tender_amount)} a ${money(l.higher_tender_amount)}`,
                  l.sme_awarded && 'ganada por una pyme',
                  l.award_date && formatDate(l.award_date)].filter(Boolean).join(' · ')}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="lic-winner"><Trophy size={14} />
          <Net kind="company" id={nif(doc.adjudicatario_nif)}>{doc.adjudicatario}</Net>
          {doc.awarded_amount ? <b>{money(doc.awarded_amount)}</b> : null}
        </div>
      )}
    </Section>
  )
}

/** The lots as the document lists them, when the award above does not already show them. */
function Lots({ doc, award }) {
  const lots = doc.lots || []
  if (lots.length < 2 || (award?.lots || []).length > 1) return null
  return (
    <Section title={`Lotes (${lots.length})`}>
      <div className="lic-table">
        {lots.map((l, i) => (
          <div className="lic-tr" key={l.lot_id || i}>
            <span className="muted">{l.lot_id || i + 1}</span>
            <span>{l.name || '—'}</span>
            <b>{money(l.amount) || ''}</b>
          </div>
        ))}
      </div>
    </Section>
  )
}

/** The pliego as the platform publishes it: award criteria with their weights, guarantees, solvency, execution. */
function Pliego({ c }) {
  if (!c) return null
  const crit = c.criterios_adjudicacion || []
  const max = Math.max(...crit.map((x) => Number(x.ponderacion) || 0), 0)
  const guarantees = [['Provisional', c.garantia_provisional_pct], ['Definitiva', c.garantia_definitiva_pct],
    ['Complementaria', c.garantia_complementaria_pct]].filter(([, v]) => v != null && v !== '')
  const solvency = [...(c.clasificacion_empresarial || []).map((x) => `Clasificación: ${x}`),
    ...[...(c.solvencia_economica || []), ...(c.solvencia_tecnica || [])].map((x) => [x.tipo, x.descripcion, money(x.umbral)].filter(Boolean).join(' — ')),
    c.num_empleados_min && `Plantilla mínima: ${c.num_empleados_min}`, c.anos_experiencia_min && `Años de actividad mínimos: ${c.anos_experiencia_min}`].filter(Boolean)
  const execution = [c.plazo_ejecucion && `Plazo: ${c.plazo_ejecucion}`, c.subcontratacion && `Subcontratación: ${c.subcontratacion}`,
    ...(c.condiciones_especiales || [])].filter(Boolean)
  if (!crit.length && !guarantees.length && !solvency.length && !execution.length) return null
  return (
    <Section title="Pliego" aside={<span className="muted">Datos de la plataforma</span>}>
      {crit.length > 0 && (
        <div className="lic-block">
          <h4>Criterios de adjudicación</h4>
          <ul className="lic-crit">
            {crit.map((x, i) => (
              <li key={i}>
                <div className="lic-crit-row">
                  <span>{x.nombre}</span>
                  {x.ponderacion != null && <b>{x.ponderacion} pts</b>}
                </div>
                {max > 0 && x.ponderacion != null && <div className="lic-bar"><span style={{ width: `${(Number(x.ponderacion) / max) * 100}%` }} /></div>}
                {(x.tipo || x.subtipo || x.lote || x.nota) && (
                  <div className="muted small">{[x.tipo, x.subtipo, x.lote && `lote ${x.lote}`, x.nota].filter(Boolean).join(' · ')}</div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {guarantees.length > 0 && (
        <div className="lic-block"><h4>Garantías</h4>
          <p>{guarantees.map(([l, v]) => `${l} ${v}%`).join(' · ')}</p></div>
      )}
      {solvency.length > 0 && (
        <div className="lic-block"><h4>Solvencia</h4><ul>{solvency.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
      )}
      {execution.length > 0 && (
        <div className="lic-block"><h4>Ejecución</h4><ul>{execution.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
      )}
    </Section>
  )
}

/** The documents: the pliego's, then the document's own links, once each; and the pilot's analysis when there is one. */
function Documents({ doc, pliego, pilot }) {
  const seen = new Set()
  const docs = [...(pliego?.pdf_links || []).map((d) => ({ url: d.url, name: d.nombre })),
    ...(doc.document_urls || []).map((url) => ({ url, name: null }))]
    .filter((d) => d.url && !seen.has(d.url) && seen.add(d.url))
  if (!docs.length && !pilot) return null
  return (
    <Section title="Documentos">
      {pilot && (
        <a className="lic-pilot" href={`#/pilot/t/${encodeURIComponent(pilot.id)}`}>
          <Sparkles size={16} />
          <span><b>Análisis de los documentos</b>
            <small>{pilot.documents ? `${pilot.documents} documentos leídos: requisitos, criterios y riesgos` : 'Requisitos, criterios y riesgos'}</small></span>
          <ArrowRight size={15} />
        </a>
      )}
      {docs.length > 0 && (
        <ul className="lic-docs">
          {docs.map((d, i) => (
            <li key={d.url}>
              <a href={d.url} target="_blank" rel="noopener noreferrer"><FileText size={14} /> {d.name || docName(d.url) || `Documento ${i + 1}`}</a>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

function Historyline({ items }) {
  const xs = (items || []).filter((x) => x.code).sort((a, b) => String(a.date).localeCompare(String(b.date)))
  if (xs.length < 2) return null
  return (
    <Section title="Historial">
      <ol className="lic-hist">
        {xs.map((x, i) => <li key={i}><span>{statusLabel(x.code)}</span><span className="muted">{formatDate(x.date)}</span></li>)}
      </ol>
    </Section>
  )
}

/** The licitaciones closest in meaning (the stored vectors), optionally only those still open. */
function Similar({ id }) {
  const [open, setOpen] = useState(false)
  const [limit, setLimit] = useState(6)
  const [state, setState] = useState({ loading: true })
  useEffect(() => {
    let alive = true
    setState((s) => ({ ...s, loading: true }))
    getSimilar(id, { open, limit }).then((d) => alive && setState({ items: d.results }))
      .catch((e) => alive && setState({ error: e.message }))
    return () => { alive = false }
  }, [id, open, limit])
  const items = state.items || []
  return (
    <Section title="Licitaciones similares" aside={
      <div className="sched-freq" role="radiogroup" aria-label="Similares">
        {[[false, 'Todas'], [true, 'En plazo']].map(([v, l]) => (
          <button type="button" key={l} role="radio" aria-checked={open === v} className={`seg${open === v ? ' on' : ''}`}
            onClick={() => { setOpen(v); setLimit(6) }}>{l}</button>
        ))}
      </div>}>
      {state.error && <div className="err small">{state.error}</div>}
      {!state.error && !items.length && !state.loading && <p className="muted">Ninguna {open ? 'en plazo ' : ''}por ahora.</p>}
      <div className={`lic-similar${state.loading ? ' stale' : ''}`}>
        {items.map((h) => (
          <a className="lic-sim" key={h._id} href={licitacionHref(h)}>
            <b>{h.title || h.expediente}</b>
            <span>{[h.contracting_authority, money(h.budget_amount), h.status_label && statusLabel(null, h.status_label)].filter(Boolean).join(' · ')}</span>
          </a>
        ))}
      </div>
      {items.length >= limit && limit < 30 && (
        <button type="button" className="btn-link" onClick={() => setLimit(limit + 6)}>Mostrar más</button>
      )}
    </Section>
  )
}

function Facts({ doc }) {
  const place = [doc.nuts_label || nutsMap[doc.nuts], doc.city !== doc.nuts_label && doc.city].filter(Boolean).join(' · ')
  const rows = [
    ['Expediente', doc.expediente],
    ['Tipo', doc.contract_type],
    ['Procedimiento', doc.procedure],
    ['Anuncio', doc.notice_type],
    ['Estado', doc.status_label && statusLabel(null, doc.status_label)],
    ['Resultado', doc.result_label],
    ['Publicación', formatDate(doc.publication_date)],
    ['Adjudicación', formatDate(doc.award_date)],
    ['Actualizada', formatDate(doc.updated)],
    ['Lugar', place],
    ['Financiación', doc.funding_program],
  ].filter(([, v]) => v)
  const cpv = Array.isArray(doc.cpv) ? doc.cpv : []
  return (
    <aside className="lic-aside">
      <dl className="lic-facts">
        {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
      {cpv.length > 0 && (
        <div className="lic-cpv">
          <h4>CPV</h4>
          {cpv.map((c) => <div key={c}><span className="mono">{c}</span> {cpvMap[c] || ''}</div>)}
        </div>
      )}
      {doc.buyer_profile_url && (
        <a className="lic-source" href={doc.buyer_profile_url} target="_blank" rel="noopener noreferrer">Perfil del contratante <ExternalLink size={12} /></a>
      )}
    </aside>
  )
}

export default function LicitacionPage({ id }) {
  const { savedIds, toggleSave } = useAuth()
  const [state, setState] = useState({ loading: true })

  useEffect(() => {
    setState({ loading: true })
    window.scrollTo(0, 0)
    getLicitacion(id).then((d) => setState({ data: d })).catch((e) => setState({ error: e.message }))
  }, [id])

  const { doc, pliego, award, pilot } = state.data || {}
  const saved = doc && savedIds.has(doc._id)
  const dl = doc && deadlineInfo(doc.submission_deadline)
  const back = () => (window.history.length > 1 ? window.history.back() : goSearch())

  return (
    <>
      <header>
        <div className="wrap">
          <div className="header-top">
            <div className="brand">
              <h1>Búsqueda de licitaciones · PLACSP</h1>
              <div className="sub">Licitación</div>
            </div>
            <UserMenu />
          </div>
        </div>
      </header>
      <main>
        <div className="wrap lic-page">
          <button type="button" className="acc-back" onClick={back}><ArrowLeft size={16} /> Volver</button>
          {state.loading && <div className="acc-loading"><LoaderCircle size={26} className="spinner" /> Cargando…</div>}
          {state.error && <div className="acc-empty"><p>No encontramos esta licitación</p><span className="muted">{state.error}</span></div>}
          {doc && (
            <>
              <div className="lic-hero">
                <div className="badges">
                  {doc.contract_type && <span className="badge">{doc.contract_type}</span>}
                  {doc.status_label && <span className="badge estado">{doc.status_label}</span>}
                  {dl && <span className={`deadline ${dl.cls}`}>{dl.text}</span>}
                </div>
                <h2>{doc.title || doc.expediente || 'Sin título'}</h2>
                {doc.contracting_authority && (
                  <div className="lic-authority">
                    <Net kind="authority" id={doc.contracting_authority_id}>{doc.contracting_authority}</Net>
                    {doc.org_top_level && doc.org_top_level !== doc.contracting_authority && <span className="muted"> · {doc.org_top_level}</span>}
                  </div>
                )}
                <div className="lic-actions">
                  <button type="button" className={saved ? 'btn-ghost on' : ''} aria-pressed={!!saved} onClick={() => toggleSave(doc)}>
                    <Bookmark size={15} fill={saved ? 'currentColor' : 'none'} /> {saved ? 'Guardada' : 'Guardar'}
                  </button>
                  {doc.syndication_id && (
                    <a className="btn-ghost as-btn" href={redHref('contract', doc.syndication_id)}><Network size={15} /> Ver en la red</a>
                  )}
                  {doc.source_url && (
                    <a className="btn-ghost as-btn" href={doc.source_url} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} /> PLACSP</a>
                  )}
                </div>
              </div>

              <Figures doc={doc} award={award} />

              <div className="lic-grid">
                <div className="lic-main">
                  <Description text={doc.content} />
                  <Award doc={doc} award={award} />
                  <Lots doc={doc} award={award} />
                  <Pliego c={pliego} />
                  <Documents doc={doc} pliego={pliego} pilot={pilot} />
                  <Historyline items={doc.status_history} />
                </div>
                <Facts doc={doc} />
              </div>

              <Similar id={doc._id} />
            </>
          )}
        </div>
      </main>
    </>
  )
}
