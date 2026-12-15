// Licitaciones guardadas: the licitaciones the user bookmarked from the results, with what was
// known of them when saved.
import { useEffect, useMemo, useState } from 'react'
import { listSaved, unsaveItem } from '../../api.js'
import { useAuth } from '../../AuthContext.jsx'
import { Bookmark, LoaderCircle, FileText, Trash2, Search } from '../../icons.js'
import { money } from '../../format.js'
import PliegosModal from '../PliegosModal.jsx'
import { formatDate } from './schedule.js'
import { goSearch } from './route.js'
import { deadlineInfo, licitacionHref } from '../licitacion/facts.js'
import SavedAlert from './SavedAlert.jsx'
import Select from '../Select.jsx'

const SORTS = [
  ['saved', 'Más recientes'],
  ['deadline', 'Plazo más próximo'],
  ['budget', 'Mayor presupuesto'],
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
  const [notice, setNotice] = useState(null)

  useEffect(() => { loadAll().then(setItems).catch((e) => setError(e.message)) }, [])

  const shown = useMemo(() => {
    if (!items) return []
    const q = query.trim().toLowerCase()
    const hit = (i) => !q || [i.title, i.syndication_id, i.snapshot?.contracting_authority, i.snapshot?.expediente]
      .some((v) => v && String(v).toLowerCase().includes(q))
    return sortItems(items.filter(hit), sort)
  }, [items, query, sort])

  async function remove(item) {
    setNotice(null)
    setItems((xs) => xs.filter((x) => x.item_id !== item.item_id))
    try {
      await unsaveItem(item.item_id)
      forgetSaved(item.item_id)
    } catch (e) {
      setItems((xs) => [item, ...xs])  // put it back
      setNotice(`No se pudo quitar: ${e.message}`)
    }
  }

  if (error) return <div className="err">{error}</div>
  if (!items) return <div className="acc-loading"><LoaderCircle size={26} className="spinner" /> Cargando…</div>

  return (
    <div className="acc-page">
      <div className="acc-page-head">
        <div>
          <h2>Licitaciones guardadas</h2>
          {items.length > 0 && <p className="muted">{items.length} guardada{items.length === 1 ? '' : 's'}</p>}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="acc-empty">
          <Bookmark size={40} strokeWidth={1.5} />
          <p>Aún no tienes licitaciones guardadas</p>
          <span className="muted">Pulsa «Guardar» en un resultado para tenerlo aquí.</span>
          <button type="button" onClick={goSearch}><Search size={15} /> Ir a la búsqueda</button>
        </div>
      ) : (
        <>
          <SavedAlert />
          {notice && <div className="err small" role="alert">{notice}</div>}
          <div className="saved-tools">
            <input type="search" placeholder="Filtrar" value={query}
              onChange={(e) => setQuery(e.target.value)} aria-label="Filtrar guardadas" />
            <Select label="Ordenar" value={sort} options={SORTS} onChange={setSort} align="right" />
          </div>
          {shown.length === 0 && <div className="empty">Ninguna guardada coincide con «{query}».</div>}
          {shown.map((item) => {
            const s = item.snapshot || {}
            const title = item.title || s.expediente || item.syndication_id || item.item_id
            const dl = deadlineInfo(s.submission_deadline)
            const amounts = [['Presupuesto', s.budget_amount], ['Valor estimado', s.estimated_value], ['Adjudicación', s.awarded_amount]]
              .map(([l, v]) => [l, money(v)]).filter(([, v]) => v)
            return (
              <article className="saved-card" key={item.item_id}>
                <div className="saved-card-main">
                  <div className="badges">
                    {s.contract_type && <span className="badge">{s.contract_type}</span>}
                    {/* past the deadline the chip beside says it; PLACSP's «En plazo» would contradict it */}
                    {s.status_label && !(dl?.cls === 'closed' && /PLAZO|PUBLICAD/i.test(s.status_label))
                      && <span className="badge estado">{s.status_label}</span>}
                    {dl && <span className={`deadline ${dl.cls}`}>{dl.text}</span>}
                  </div>
                  <h3><a href={licitacionHref(item)}>{title}</a></h3>
                  {s.contracting_authority && <div className="sub">{s.contracting_authority}</div>}
                  {amounts.length > 0 && (
                    <div className="money">{amounts.map(([l, v]) => <span key={l}>{l} <b>{v}</b></span>)}</div>
                  )}
                  {s.adjudicatario && <div className="sub">Adjudicada a {s.adjudicatario}</div>}
                  <div className="saved-card-meta">
                    {item.syndication_id && <span className="mono">{item.syndication_id}</span>}
                    {(s.nuts_label || s.city) && <span>{s.nuts_label || s.city}</span>}
                    {item.saved_at && <span>Guardada {formatDate(item.saved_at)}</span>}
                  </div>
                </div>
                <div className="saved-card-actions">
                  {item.syndication_id && (
                    <button type="button" className="btn-ghost sm" onClick={() => setPliego({ id: item.syndication_id, title })}>
                      <FileText size={14} /> Pliego
                    </button>
                  )}
                  <button type="button" className="icon-btn danger" onClick={() => remove(item)}
                    aria-label="Quitar de guardadas" title="Quitar de guardadas">
                    <Trash2 size={16} />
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
