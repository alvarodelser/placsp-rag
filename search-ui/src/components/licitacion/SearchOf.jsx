// search-ui/src/components/licitacion/SearchOf.jsx — an órgano's or an empresa's licitaciones with a small search of
// their own (search-api search_of): words searched within them, scored as in the buscador and Similares (the same
// ScoreBadge), and a few toggles. Two faces of one list:
//   TenderSearch      a profile's Licitaciones tab: the buscador's result cards, a page at a time
//   MiniTenderSearch  the Red popup of an órgano or empresa with many: compact rows and «Añadir a la red», which
//                     puts the ones listed on the map
import { useEffect, useRef, useState } from 'react'
import { searchOf } from '../../api.js'
import { useAuth } from '../../AuthContext.jsx'
import { Plus, Search, X, LoaderCircle } from '../../icons.js'
import ResultCard, { ScoreBadge } from '../ResultCard.jsx'
import Select from '../Select.jsx'
import { ErrorNote, Loading, Seg } from '../tender/ui.jsx'
import { formatDate, licitacionHref } from './facts.js'

export const STATUS_ITEMS = [['all', 'Todas'], ['open', 'Abiertas'], ['awarded', 'Adjudicadas']]
export const ROLE_ITEMS = [['any', 'Todas'], ['won', 'Ganadas'], ['lost', 'Sin ganar']]
export const SINCE_ITEMS = [['', 'Cualquier fecha'], ['1', 'Este año'], ['3', 'Últimos 3 años'], ['5', 'Últimos 5 años']]

const DEBOUNCE = 300

/** The list for `kind`/`id` with these params ({q, status, role, since}), a page of `k` at a time; words wait a moment. */
export function useSearchOf(kind, id, params, k = 15, enabled = true) {
  const [st, setSt] = useState({ items: [], loading: enabled, total: null })
  const [q, setQ] = useState(params.q || '')
  useEffect(() => {
    const t = setTimeout(() => setQ((params.q || '').trim()), params.q ? DEBOUNCE : 0)
    return () => clearTimeout(t)
  }, [params.q])
  const seq = useRef(0)
  const ctrl = useRef(null)
  const key = JSON.stringify([kind, id, q, params.status, params.role, params.since])
  const load = (offset) => {
    const n = ++seq.current
    ctrl.current?.abort()
    const c = ctrl.current = new AbortController()
    setSt((s) => ({ ...s, loading: true, reset: !offset, error: null }))
    searchOf(kind, id, { ...params, q, k, offset }, c.signal)
      .then((d) => n === seq.current && setSt((s) => ({
        items: offset ? [...s.items, ...(d.results || [])] : d.results || [], total: d.total, exact: d.total_exact, loading: false,
      })))
      .catch((e) => e.name !== 'AbortError' && n === seq.current && setSt((s) => ({ ...s, loading: false, error: e.message })))
  }
  useEffect(() => { if (enabled) load(0); return () => ctrl.current?.abort() }, [key, enabled]) // eslint-disable-line react-hooks/exhaustive-deps
  const more = st.total != null && st.items.length < st.total
  return { ...st, q, more, next: () => !st.loading && more && load(st.items.length) }
}

/** The words to search within, small, with a ✕ to clear them. */
export function WordsInput({ value, onChange, placeholder = 'Buscar en sus licitaciones', busy }) {
  return (
    <label className="of-words">
      {busy ? <LoaderCircle size={14} className="spinner" aria-hidden="true" /> : <Search size={14} aria-hidden="true" />}
      <input type="search" value={value} placeholder={placeholder} aria-label={placeholder}
        onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && value && (e.stopPropagation(), onChange(''))} />
      {value && <button type="button" className="of-clear" aria-label="Borrar" onClick={() => onChange('')}><X size={13} /></button>}
    </label>
  )
}

/** The toggles of one list: estado, an empresa's papel, how recent. */
function OfFilters({ kind, p, set, compact = false }) {
  return (
    <div className={`of-filters${compact ? ' compact' : ''}`}>
      {kind === 'company' && <Seg label="Papel" value={p.role} onChange={(role) => set({ role })} items={ROLE_ITEMS} />}
      <Seg label="Estado" value={p.status} onChange={(status) => set({ status })} items={STATUS_ITEMS} />
      <Select label="Fecha" size="sm" value={p.since ? String(p.since) : ''} options={SINCE_ITEMS}
        onChange={(v) => set({ since: v ? Number(v) : undefined })} />
    </div>
  )
}

const countLine = (r, noun = 'licitación', nouns = 'licitaciones') => r.total == null ? ''
  : `${r.exact === false ? 'Más de ' : ''}${r.total.toLocaleString('es-ES')} ${r.total === 1 ? noun : nouns}${r.q ? ', de más a menos parecidas' : ''}`

/** A profile's Licitaciones tab. `initial`: the toggles it opens with; `extra`: what goes at the end of the head. */
export function TenderSearch({ kind, id, initial = {}, extra }) {
  const { savedIds, toggleSave } = useAuth()
  const [p, setP] = useState({ q: '', status: 'all', role: 'any', ...initial })
  const set = (patch) => setP((x) => ({ ...x, ...patch }))
  const r = useSearchOf(kind, id, p)
  return (
    <div className="lv">
      <div className="pf-listhead of-head">
        <WordsInput value={p.q} onChange={(q) => set({ q })} busy={r.loading && r.reset && !!p.q} />
        <OfFilters kind={kind} p={p} set={set} />
        {extra}
      </div>
      {r.error && <ErrorNote>{r.error}</ErrorNote>}
      {!r.error && <p className="muted small of-count">{countLine(r)}</p>}
      {!r.items.length && (r.loading ? <Loading /> : <p className="empty">{r.q ? 'Ninguna con esas palabras.' : 'Ninguna con estos filtros.'}</p>)}
      {r.items.length > 0 && (
        <div className={`results${r.loading && r.reset ? ' stale' : ''}`}>
          {r.items.map((h, i) => <ResultCard key={h._id} r={h} rank={r.q ? i + 1 : undefined} saved={savedIds.has(h._id)} onToggleSave={() => toggleSave(h)} />)}
          {r.more && <button type="button" className="more" disabled={r.loading} onClick={r.next}>Mostrar más</button>}
        </div>
      )}
    </div>
  )
}

export const ADD_MAX = 50   // what «Añadir a la red» puts on the map at once (the graph filter's list limit)

/**
 * The Red popup's search within a node: the words box and toggles, then (once something is typed or picked, so the
 * popup stays small until then) compact rows, «Mostrar más», and «Añadir N a la red» → onAdd(syndication_ids).
 */
const MINI_START = { q: '', status: 'all', role: 'any' }
export function MiniTenderSearch({ kind, id, onAdd, busy = false }) {
  const [p, setP] = useState(MINI_START)
  const set = (patch) => setP((x) => ({ ...x, ...patch }))
  const asked = !!p.q.trim() || p.status !== 'all' || p.role !== 'any' || !!p.since
  const r = useSearchOf(kind, id, p, 10, asked)
  const ids = r.items.map((h) => h.syndication_id).filter(Boolean).slice(0, ADD_MAX)
  return (
    <div className="of-mini">
      <WordsInput value={p.q} onChange={(q) => set({ q })} busy={r.loading && r.reset && !!p.q} placeholder="Buscar entre ellas" />
      <OfFilters kind={kind} p={p} set={set} compact />
      {asked && <>
      {r.error && <p className="of-err">{r.error}</p>}
      {!r.error && <p className="of-count">{countLine(r)}</p>}
      <ol className={`of-rows${r.loading && r.reset ? ' stale' : ''}`} aria-label="Licitaciones encontradas">
        {r.items.map((h, i) => (
          <li key={h._id}>
            {h._score != null && <ScoreBadge value={h._score} basis={h._score_basis} rank={i + 1} />}
            <a href={licitacionHref(h)} title={h.title}>{h.title || h.expediente || h.syndication_id}</a>
            <span className="of-date">{formatDate(h.publication_date)}</span>
          </li>
        ))}
        {!r.items.length && !r.loading && <li className="of-none">Ninguna.</li>}
      </ol>
      <div className="of-foot">
        {r.more && <button type="button" className="linkish small" disabled={r.loading} onClick={r.next}>Mostrar más</button>}
        <button type="button" className="btn" disabled={!ids.length || busy || r.loading} onClick={() => onAdd(ids)}
          title={ids.length ? `Poner en el mapa las ${ids.length} listadas` : undefined}>
          {busy ? <LoaderCircle size={14} className="spinner" aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}
          {' '}Añadir {ids.length || ''} a la red
        </button>
      </div>
      </>}
    </div>
  )
}
