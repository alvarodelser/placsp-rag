// Licitaciones guardadas: the licitaciones the user bookmarked from the results, with what was
// known of them when saved. The AI analysis of a licitación will hang from each card (próximamente).
import { useEffect, useMemo, useState } from 'react'
import { listSaved, unsaveItem } from '../../api.js'
import { useAuth } from '../../AuthContext.jsx'
import { Bookmark, LoaderCircle, FileText, Sparkles, ExternalLink, Trash2, Search } from '../../icons.js'
import { money } from '../../format.js'
import PliegosModal from '../PliegosModal.jsx'
import { formatDate } from './schedule.js'
import { goSearch } from './route.js'

const SORTS = [
  ['saved', 'Guardadas recientemente'],
  ['deadline', 'Plazo de presentación'],
  ['budget', 'Presupuesto (mayor primero)'],
]
const PAGE = 100

async function loadAll() {
  const items = []
  for (let offset = 0; ; offset += PAGE) {
    const d = await listSaved({ offset, limit: PAGE })
    items.push(...(d.items || []))
    if (items.length >= (d.total || 0) || !(d.items || []).length) return items
  }
}

function deadlineInfo(iso) {
  if (!iso) return null
  const days = Math.ceil((new Date(iso) - new Date()) / 86400000)
  if (days < 0) return { text: `Plazo cerrado (${formatDate(iso)})`, cls: 'closed' }
  if (days === 0) return { text: 'Cierra hoy', cls: 'soon' }
  return { text: `Cierra en ${days} día${days === 1 ? '' : 's'} · ${formatDate(iso)}`, cls: days <= 7 ? 'soon' : '' }
}

function sortItems(items, sort) {
  const xs = [...items]
  if (sort === 'deadline') {
    const key = (i) => i.snapshot?.submission_deadline || '9999'
    xs.sort((a, b) => key(a).localeCompare(key(b)))
  } else if (sort === 'budget') {
    xs.sort((a, b) => (Number(b.snapshot?.budget_amount) || 0) - (Number(a.snapshot?.budget_amount) || 0))
  }
  return xs
}

export default function SavedPage() {
  const { forgetSaved } = useAuth()
  const [items, setItems] = useState(null)
  const [error, setError] = useState(null)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('saved')
  const [pliego, setPliego] = useState(null)

  useEffect(() => { loadAll().then(setItems).catch((e) => setError(e.message)) }, [])

  const shown = useMemo(() => {
    if (!items) return []
    const q = query.trim().toLowerCase()
    const hit = (i) => !q || [i.title, i.syndication_id, i.snapshot?.contracting_authority, i.snapshot?.expediente]
      .some((v) => v && String(v).toLowerCase().includes(q))
    return sortItems(items.filter(hit), sort)
  }, [items, query, sort])

  async function remove(item) {
    setItems((xs) => xs.filter((x) => x.item_id !== item.item_id))
    try {
      await unsaveItem(item.item_id)
      forgetSaved(item.item_id)
    } catch (e) {
      setItems((xs) => [item, ...xs])  // put it back
      setError(null)
      window.alert(`No se pudo quitar: ${e.message}`)
    }
  }

  if (error) return <div className="err">{error}</div>
  if (!items) return <div className="acc-loading"><LoaderCircle size={26} className="spinner" /> Cargando…</div>

  return (
    <div className="acc-page">
      <div className="acc-page-head">
        <div>
          <h2>Licitaciones guardadas</h2>
          <p className="muted">{items.length} guardada{items.length === 1 ? '' : 's'}. Pulsa «Guardar» en cualquier resultado de la búsqueda para añadirla.</p>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="acc-empty">
          <Bookmark size={40} strokeWidth={1.5} />
          <p>No tienes licitaciones guardadas aún</p>
          <span className="muted">Pulsa «Guardar» en cualquier resultado para tenerla aquí.</span>
          <button type="button" onClick={goSearch}><Search size={15} /> Ir a la búsqueda</button>
        </div>
      ) : (
        <>
          <div className="saved-tools">
            <input type="search" placeholder="Filtrar por título, órgano o expediente" value={query}
              onChange={(e) => setQuery(e.target.value)} aria-label="Filtrar guardadas" />
            <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Ordenar">
              {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
          {shown.length === 0 && <div className="empty">Ninguna guardada coincide con «{query}».</div>}
          {shown.map((item) => {
            const s = item.snapshot || {}
            const url = s.source_url
            const title = item.title || s.expediente || item.syndication_id || item.item_id
            const dl = deadlineInfo(s.submission_deadline)
            const amounts = [['Presupuesto', s.budget_amount], ['Valor estimado', s.estimated_value], ['Adjudicación', s.awarded_amount]]
              .map(([l, v]) => [l, money(v)]).filter(([, v]) => v)
            return (
              <article className="saved-card" key={item.item_id}>
                <div className="saved-card-main">
                  <div className="badges">
                    {s.contract_type && <span className="badge">{s.contract_type}</span>}
                    {s.status_label && <span className="badge estado">{s.status_label}</span>}
                    {dl && <span className={`deadline ${dl.cls}`}>{dl.text}</span>}
                  </div>
                  <h3>{url ? <a href={url} target="_blank" rel="noopener noreferrer">{title}</a> : title}</h3>
                  {s.contracting_authority && <div className="row"><b>Órgano:</b> {s.contracting_authority}</div>}
                  {amounts.length > 0 && (
                    <div className="money">{amounts.map(([l, v]) => <span key={l}><b>{l}:</b> {v}</span>)}</div>
                  )}
                  {s.adjudicatario && <div className="row"><b>Adjudicatario:</b> {s.adjudicatario}</div>}
                  <div className="saved-card-meta">
                    {item.syndication_id && <span className="mono">{item.syndication_id}</span>}
                    {(s.nuts_label || s.city) && <span>{s.nuts_label || s.city}</span>}
                    {item.saved_at && <span>Guardada el {formatDate(item.saved_at)}</span>}
                  </div>
                </div>
                <div className="saved-card-actions">
                  {item.syndication_id && (
                    <button type="button" className="btn-ghost sm" onClick={() => setPliego({ id: item.syndication_id, title })}>
                      <FileText size={14} /> Pliego
                    </button>
                  )}
                  {url && <a className="btn-ghost sm as-btn" href={url} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} /> PLACSP</a>}
                  <button type="button" className="btn-ghost sm ai" disabled title="El análisis con IA de la licitación llegará pronto">
                    <Sparkles size={14} /> Análisis IA <span className="soon-tag">Pronto</span>
                  </button>
                  <button type="button" className="btn-ghost sm danger" onClick={() => remove(item)} title="Quitar de guardadas">
                    <Trash2 size={14} /> Quitar
                  </button>
                </div>
              </article>
            )
          })}
        </>
      )}
      {pliego && <PliegosModal syndicationId={pliego.id} title={pliego.title} onClose={() => setPliego(null)} />}
    </div>
  )
}
