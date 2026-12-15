import { money } from '../format.js'
import cpvMap from '../codelists/cpv.json'
import nutsMap from '../codelists/nuts.json'
import { Bookmark } from '../icons.js'
import NetworkLinks from '../red/NetworkLinks.jsx'
import { groupColor, groupName, CRITERION_LABELS } from '../filters.js'

/** Why this result is here and where its score comes from (re-ranked searches, several condiciones). */
function MatchLine({ m, showGroup }) {
  if (!m) return null
  const pen = m.penalized || []
  if ((!showGroup || m.group == null) && pen.length === 0 && (m.terms || []).length < 2) return null
  return (
    <div className="match" style={{ '--g': groupColor(m.group) }}>
      {showGroup && m.group != null && <span className="match-group"><span className="ws-dot" /> Cumple el {groupName(m.group)}</span>}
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

export default function ResultCard({ r, saved = false, onToggleSave = () => {}, showGroup = false }) {
  const title = r.title || r.expediente || r.syndication_id || 'Sin título'
  const moneys = [
    ['Presupuesto', r.budget_amount],
    ['Valor estimado', r.estimated_value],
    ['Adjudicación', r.awarded_amount],
  ].map(([label, v]) => [label, money(v)]).filter(([, v]) => v)
  const nutsLabel = r.nuts_label || nutsMap[r.nuts] || r.city
  const loc = [nutsLabel, r.publication_date].filter(Boolean).join(' · ')

  return (
    <div className="card">
      <div className="card-main">
        {r._score != null && (r._match
          ? <span className="score" title="Puntuación combinada">{Math.round(r._score * 100)}%</span>
          : <span className="score">{Number(r._score).toFixed(3)}</span>)}
        <div className="badges">
          {r.category && <span className="badge">{r.category}</span>}
          {r.contract_type && <span className="badge">{r.contract_type}</span>}
          {r.status_label && <span className="badge estado">{r.status_label}</span>}
        </div>
        <MatchLine m={r._match} showGroup={showGroup} />
        <h2>{r.source_url
          ? <a href={r.source_url} target="_blank" rel="noopener noreferrer">{title}</a>
          : title}</h2>
        {r.contracting_authority && (
          <div className="row"><b>Órgano:</b> {r.contracting_authority}
            {r.org_top_level && r.org_top_level !== r.contracting_authority && ` · ${r.org_top_level}`}</div>
        )}
        {r.procedure && <div className="row"><b>Procedimiento:</b> {r.procedure}</div>}
        {moneys.length > 0 && (
          <div className="money">{moneys.map(([label, v]) => (
            <span key={label}><b>{label}:</b> {v}</span>))}</div>
        )}
        {Array.isArray(r.cpv) && r.cpv.length > 0 && (
          <div className="chips">{r.cpv.slice(0, 8).map((c) => (
            <span className="chip" key={c} title={cpvMap[c] || ''}>
              {c}{cpvMap[c] ? ` · ${cpvMap[c]}` : ''}</span>))}</div>
        )}
        {r.adjudicatario && <div className="row"><b>Adjudicatario:</b> {r.adjudicatario}</div>}
        {loc && <div className="row">{loc}</div>}
        <NetworkLinks r={r} />
        {r.content && <div className="snippet">{r.content}</div>}
      </div>
      <button
        type="button"
        className={`relgutter${saved ? ' on' : ''}`}
        onClick={onToggleSave}
        aria-pressed={saved}
        title={saved ? 'En tus licitaciones guardadas: pulsa para quitarla' : 'Guardar en tus licitaciones guardadas'}
      >
        <Bookmark size={20} fill={saved ? 'currentColor' : 'none'} />
        <span>{saved ? 'Guardado' : 'Guardar'}</span>
      </button>
    </div>
  )
}
