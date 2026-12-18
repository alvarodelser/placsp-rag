import { money } from '../format.js'
import cpvMap from '../codelists/cpv.json'
import nutsMap from '../codelists/nuts.json'
import { Bookmark, ExternalLink, Waypoints } from '../icons.js'
import { formatDate, licitacionHref, liveStatus } from './licitacion/facts.js'
import { redHref } from '../red/model.js'
import { profileHref } from './profile/route.js'
import { groupColor, CRITERION_LABELS } from '../filters.js'
import { flyToProfile } from '../flyToProfile.js'

const nif = (s) => (s ? s.replace(/[\s.-]/g, '').toUpperCase() : null)   // as the graph spells it (graph_ops.normalize_nif)

/** A name that opens its page (#/organo, #/empresa), or plain text when the graph cannot be reached for it. */
function NetName({ kind, id, name }) {
  if (!id) return name
  const what = kind === 'company' ? 'la empresa' : 'el órgano'
  return <a className={`netname k-${kind}`} href={profileHref(kind, id)} title={`Ver la ficha de ${what}: a quién adjudica, qué compra, quién compite`}>{name}</a>
}

const CPV_SHOWN = 3
const cpvLabel = (c) => (cpvMap[c] || '').replace(/\.$/, '')
const cpvTitle = (c) => (cpvLabel(c) ? `${c} · ${cpvLabel(c)}` : c)

/** The CPV codes on one line: the first few, their names cut to fit, then «+N» for the rest. */
function CpvChips({ codes }) {
  const shown = codes.slice(0, CPV_SHOWN)
  const rest = codes.slice(CPV_SHOWN)
  return (
    <div className="chips rc-cpv-chips">
      {shown.map((c) => (
        <span className="chip" key={c} title={cpvTitle(c)}>
          <span className="rc-cpv-code">{c}</span>
          {cpvLabel(c) && <span className="rc-cpv-label">{cpvLabel(c)}</span>}
        </span>
      ))}
      {rest.length > 0 && <span className="chip rc-cpv-more" title={rest.map(cpvTitle).join('\n')}>+{rest.length}</span>}
    </div>
  )
}

/** The filtros a result meets: from the API's list, else the one it was ranked by. */
const metGroups = (m) => (m?.groups ?? (m?.group != null ? [m.group] : []))

/** One thin band per filtro the result meets, in that filtro's colour, down the card's left edge. */
function GroupBands({ met, groups }) {
  if (!met.length) return null
  return (
    <div className="card-bands" aria-hidden="true">
      {met.map((gi) => <span key={gi} style={{ background: groupColor(gi, groups) }} />)}
    </div>
  )
}

/** Where a re-ranked result's score comes from: criterios it misses, per-term relevance. */
function MatchLine({ m }) {
  if (!m) return null
  const pen = m.penalized || []
  if (pen.length === 0 && (m.terms || []).length < 2) return null
  return (
    <div className="match">
      {pen.length > 0 && (
        <span className="match-pen" title="Criterios flexibles que no cumple: no lo excluyen, pero bajan su puntuación">
          No cumple {pen.map((k) => CRITERION_LABELS[k]).join(', ')} (×{m.multiplier.toFixed(2)})
        </span>
      )}
      {(m.terms || []).length > 1 && (
        <span className="match-terms" title="Relevancia para cada término (0–100%); la puntuación es su media">
          Términos: {m.terms.map((t) => `${Math.round(t * 100)}%`).join(' + ')}
        </span>
      )}
    </div>
  )
}

/**
 * How well a licitación matches what it was found from: every list of licitaciones (search, Similares, a
 * profile's) shows `_score` (0–1) the same way: rank, percentage, a bar and, when the score is absolute, in words.
 * `_score_basis` says what it measures:
 *   document  cosine between the two licitaciones' vectors (Similares). Texts of any two tenders rarely fall
 *             below ~60%, so the words are set on that scale.
 *   query     cosine between the searched text and the licitación. A short query sits lower against a whole
 *             document than two documents do; provisional thresholds, to be calibrated on real searches.
 *   keyword   relative to the best hit (a company or authority name, keyword mode): no words, only the order.
 * Orange when flexible criteria lowered it.
 */
const SCALES = {
  document: [[0.9, 'Casi idéntica'], [0.82, 'Muy parecida'], [0.74, 'Parecida'], [0, 'Algo parecida']],
  query: [[0.66, 'Muy relevante'], [0.58, 'Relevante'], [0.5, 'Algo relevante'], [0, 'Poco relevante']],
  keyword: [[0.75], [0.5], [0.25], [0]],
}
const TITLES = {
  document: 'Parecido por el objeto del contrato: similitud entre los textos de ambas licitaciones',
  query: 'Parecido por significado: similitud entre lo buscado y el texto de la licitación',
  keyword: 'Coincidencia con lo buscado, relativa al mejor resultado',
}

export function ScoreBadge({ value, basis, rank, penalized = false }) {
  const pct = Math.round(value * 100)
  const scale = SCALES[basis] || SCALES.keyword
  const step = scale.findIndex(([min]) => value >= min)
  const words = scale[step][1]
  const title = (TITLES[basis] || TITLES.keyword) + (penalized ? '. Rebajada por criterios flexibles que no cumple' : '')
  return (
    <div className={`scorebadge l${4 - step}${penalized ? ' pen' : ''}`} title={title}>
      {rank != null && <span className="scorebadge-rank">#{rank}</span>}
      <span className="scorebadge-pct">{pct}%</span>
      <span className="scorebadge-bar" aria-hidden="true"><i style={{ width: `${Math.max(4, pct)}%` }} /></span>
      {words && <span className="scorebadge-words">{words}</span>}
    </div>
  )
}

export default function ResultCard({ r, saved = false, onToggleSave = () => {}, showGroup = false, groups, rank }) {
  const title = r.title || r.expediente || r.syndication_id || 'Sin título'
  const moneys = [
    ['Presupuesto', r.budget_amount],
    ['Valor estimado', r.estimated_value],
    ['Adjudicación', r.awarded_amount],
  ].map(([label, v]) => [label, money(v)]).filter(([, v]) => v)
  const nutsLabel = r.nuts_label || nutsMap[r.nuts] || r.city
  const loc = [nutsLabel, formatDate(r.publication_date)].filter(Boolean).join(' · ')

  return (
    <div className="card">
      {showGroup && <GroupBands met={metGroups(r._match)} groups={groups} />}
      <div className="card-main">
        {r._score != null && <ScoreBadge value={r._score} basis={r._score_basis} rank={rank}
          penalized={!!r._match?.penalized?.length} />}
        <div className="badges">
          {r.contract_type && <span className="badge">{r.contract_type}</span>}
          {r.status_label && <span className="badge estado">{liveStatus(r.status_label, r.submission_deadline)}</span>}
        </div>
        <MatchLine m={r._match} />
        <h2>
          {licitacionHref(r) ? <a href={licitacionHref(r)}>{title}</a> : title}
        </h2>
        {r.contracting_authority && (
          <div className="row"><b>Órgano:</b> <NetName kind="authority" id={r.contracting_authority_id} name={r.contracting_authority} />
            {r.org_top_level && r.org_top_level !== r.contracting_authority && ` · ${r.org_top_level}`}</div>
        )}
        {r.procedure && <div className="row"><b>Procedimiento:</b> {r.procedure}</div>}
        {moneys.length > 0 && (
          <div className="money">{moneys.map(([label, v]) => (
            <span key={label}><b>{label}:</b> {v}</span>))}</div>
        )}
        {r.adjudicatario && <div className="row"><b>Adjudicatario:</b> <NetName kind="company" id={nif(r.adjudicatario_nif)} name={r.adjudicatario} /></div>}
        {Array.isArray(r.cpv) && r.cpv.length > 0 && <CpvChips codes={r.cpv} />}
        {loc && <div className="row">{loc}</div>}
        {r.content && <div className="snippet">{r.content}</div>}
      </div>
      <div className="card-side">
        {r.source_url && (
          <a className="relgutter ext" href={r.source_url} target="_blank" rel="noopener noreferrer" title="Abrir el anuncio original en PLACSP">
            <ExternalLink size={20} />
            <span>Original</span>
          </a>
        )}
        {r.syndication_id && (
          <a className="relgutter red" aria-label="Ver en la red" href={redHref('contract', r.syndication_id)} title="Ver en la red: quién la adjudica, quién la gana y quién licita">
            <Waypoints size={20} />
            <span>Red</span>
          </a>
        )}
        <button
          type="button"
          className={`relgutter save${saved ? ' on' : ''}`}
          onClick={(e) => { if (!saved) flyToProfile(e.currentTarget, 'licitacion'); onToggleSave() }}
          aria-pressed={saved}
          title={saved ? 'En tus licitaciones guardadas: pulsa para quitarla' : 'Guardar en tus licitaciones guardadas'}
        >
          <Bookmark size={20} fill={saved ? 'currentColor' : 'none'} />
          <span>{saved ? 'Guardado' : 'Guardar'}</span>
        </button>
      </div>
    </div>
  )
}
