// search-ui/src/red/GraphFilters.jsx — the network's filters, on the tender search's own filter screen
// (components/FilterWorkspace, mode "graph") and on the same filter: one state for both views (filters.js),
// so the tabs, their order and their names are the search's. What only the search understands (Estado,
// Resultado, Presentación, Última actualización) shows greyed with the reason; Avanzado (Cypher) and the
// company's role are the network's own. On top, the filter written in words (components/NlWords, the model
// of search-api/nl_filter.py, target "graph"). At the bottom, what the filter is for: the network (which
// contracts it draws) or a list of authorities, companies or contracts to add to it.
import { useState } from 'react'
import FilterWorkspace from '../components/FilterWorkspace.jsx'
import NlWords from '../components/NlWords.jsx'
import { EMPTY } from '../filters.js'
import { money } from '../format.js'
import { Plus, LoaderCircle, X, Network } from '../icons.js'
import { nl } from './redApi.js'
import { KIND } from './model.js'

// The empty filter is the search's: switching view keeps one filter, and clearing it clears it for both.
export const EMPTY_GRAPH_FILTER = EMPTY

export const TARGETS = [['red', 'La red', null], ['authority', 'Órganos', 'authority'], ['company', 'Empresas', 'company'], ['contract', 'Contratos', 'contract']]

/**
 * state/setState: the filter being edited (filters.js: an OR of filtros). listing: {entity, name, min_contracts}.
 * onApply(target): 'red' redraws the network with the filter, an entity lists it. onWords(result): a sentence
 * the model read as a filter ({kind: 'filter', filter, description, results}). groupIndex/setGroupIndex (the
 * filtro being edited) and onClear are optional: without them the screen keeps the index and clears to EMPTY.
 */
export default function GraphFilters({ state, setState, listing, setListing, onApply, onWords, onClose, initialTab, groupIndex, setGroupIndex, onClear }) {
  const [gi, setGi] = useState(0)
  const target = listing.entity || 'red'
  const set = (k, v) => setListing((l) => ({ ...l, [k]: v }))
  const clear = onClear || (() => setState(EMPTY_GRAPH_FILTER))
  return (
    <FilterWorkspace mode="graph" title="Filtros de la red" initialTab={initialTab || 'cpv'}
      state={state} setState={setState} groupIndex={groupIndex ?? gi} setGroupIndex={setGroupIndex || setGi}
      onClose={onClose} onClear={clear}
      intro={<NlWords ask={(text) => nl(text)} onResult={onWords}
        placeholder="O escríbelo con palabras: «órganos con contratos el año pasado», «empresas que ganaron obras en Andalucía»…" />}
      footer={(
        <div className="ws-foot rws-foot">
          <div className="rws-target" role="radiogroup" aria-label="Para qué es el filtro">
            {TARGETS.map(([k, l, kind]) => (
              <label key={k} className={target === k ? 'on' : ''} style={kind ? { '--k': KIND[kind].color } : undefined}>
                <input type="radio" name="rws-target" value={k} checked={target === k} onChange={() => set('entity', k === 'red' ? undefined : k)} />
                {kind ? <i className={`kind-mark k-${kind}`} aria-hidden="true" /> : <Network size={14} aria-hidden="true" />} {l}
              </label>
            ))}
          </div>
          {target !== 'red' && (
            <div className="rws-listing">
              <label>Nombre contiene <input type="text" value={listing.name || ''} onChange={(e) => set('name', e.target.value || undefined)}
                placeholder={target === 'authority' ? 'ayuntamiento' : target === 'company' ? 'limpiezas' : 'mantenimiento'} /></label>
              {target !== 'contract' && (
                <label>con al menos <input type="number" min={1} className="rws-short" value={listing.min_contracts || ''}
                  onChange={(e) => set('min_contracts', e.target.value ? Number(e.target.value) : undefined)} /> contratos</label>
              )}
            </div>
          )}
          <div className="rws-buttons">
            <button type="button" className="ws-clear" onClick={clear}>Limpiar</button>
            <button type="button" className="ws-apply" onClick={() => onApply(target)}>
              {target === 'red' ? 'Aplicar a la red' : `Listar ${TARGETS.find(([k]) => k === target)[1].toLowerCase()}`}
            </button>
          </div>
        </div>
      )}
    />
  )
}

// What a filter listed, to add to the network: above the graph, until closed.
export function FoundList({ found, onAdd, onClose }) {
  if (!found || found.status === 'idle') return null
  return (
    <section className="rf-found" aria-label="Resultado del filtro">
      <div className="rf-row">
        {found.status === 'loading' && <p className="rws-msg"><LoaderCircle size={14} className="spinner" aria-hidden="true" /> Buscando…</p>}
        {found.status === 'error' && <p className="rws-msg err">No se pudo listar: {found.message}</p>}
        {found.status === 'done' && <Head found={found} onAdd={onAdd} />}
        <button type="button" className="ss-x rf-close" aria-label="Cerrar el resultado" onClick={onClose}><X size={16} /></button>
      </div>
      {found.description?.length > 0 && (
        <p className="rws-msg"><b>{found.fromWords ? 'Entendido:' : 'Filtro:'}</b> {found.description.map((d) => <span key={d} className="ss-chip term">{d}</span>)}</p>
      )}
      {found.status === 'done' && found.results.length > 0 && (
        <ol>
          {found.results.map((r) => (
            <li key={r.id}>
              <i className={`kind-mark k-${r.kind}`} aria-hidden="true" />
              <span className="rf-name">{r.name || r.id}</span>
              <span className="rf-meta">{r.kind !== 'contract' && `${r.contracts} contrato${r.contracts === 1 ? '' : 's'} · `}{r.amount ? money(r.amount) : ''}{r.last ? ` · ${String(r.last).slice(0, 10)}` : ''}</span>
              <button type="button" className="btn ghost sm" onClick={() => onAdd([r])} aria-label={`Añadir ${r.name || r.id} a la red`}><Plus size={13} aria-hidden="true" /></button>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

function Head({ found, onAdd }) {
  const rows = found.results
  if (!rows.length) return <h3>Ninguna coincidencia</h3>
  const k = KIND[rows[0].kind]
  const top = rows.slice(0, 10)
  return (
    <>
      <h3>{rows.length}{rows.length === 50 ? '+' : ''} {(rows.length === 1 ? k.es : k.plural).toLowerCase()}</h3>
      <button type="button" className="btn" onClick={() => onAdd(top)}><Plus size={14} aria-hidden="true" /> Añadir {top.length === rows.length ? 'todos' : `los ${top.length} primeros`} a la red</button>
    </>
  )
}
