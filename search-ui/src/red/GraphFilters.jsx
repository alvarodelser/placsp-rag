// search-ui/src/red/GraphFilters.jsx — the network's filter panel: which contracts the network draws (dates,
// amount, type, procedure, subject, place, competition), the same criteria to list authorities, companies
// or contracts and add them to the network, and a box where the filter is written in words and a model
// turns it into these same criteria (search-api/nl_filter.py), or says why it cannot.
import { useState } from 'react'
import { money } from '../format.js'
import { Funnel, Sparkles, Plus, LoaderCircle, X } from '../icons.js'
import { find, nl } from './redApi.js'
import { KIND, contractTerms } from './model.js'
import contractTypes from '../codelists/contract_type.json'
import procedures from '../codelists/procedure.json'

const TYPES = ['1', '2', '3', '21', '22', '31', '32', '7', '8']
const PROCS = ['1', '9', '2', '3', '4', '6', '7', '13']
const REGIONS = [['ES61', 'Andalucía'], ['ES24', 'Aragón'], ['ES12', 'Asturias'], ['ES53', 'Baleares'], ['ES70', 'Canarias'],
  ['ES13', 'Cantabria'], ['ES41', 'Castilla y León'], ['ES42', 'Castilla-La Mancha'], ['ES51', 'Cataluña'], ['ES52', 'C. Valenciana'],
  ['ES43', 'Extremadura'], ['ES11', 'Galicia'], ['ES30', 'Madrid'], ['ES62', 'Murcia'], ['ES22', 'Navarra'], ['ES21', 'País Vasco'],
  ['ES23', 'La Rioja'], ['ES63', 'Ceuta'], ['ES64', 'Melilla']]
const ENTITY = { authority: 'Órganos', company: 'Empresas', contract: 'Contratos' }

const list = (s) => String(s || '').split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean)
const toggle = (arr = [], v) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v])

/**
 * `applied`: the contract terms the network is drawn with; `onApply(terms)` redraws it with others.
 * `onAdd([{kind, id, name}])` adds organizations or contracts to the network.
 */
export default function GraphFilters({ applied, onApply, onAdd, onClose }) {
  const [f, setF] = useState(() => ({ entity: 'authority', ...applied }))
  const [found, setFound] = useState({ status: 'idle' })
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))

  async function list_(spec = f) {
    setFound({ status: 'loading' })
    try { setFound({ status: 'done', ...(await find(spec, 50)) }) } catch (e) { setFound({ status: 'error', message: e.message }) }
  }

  return (
    <section className="rf" aria-labelledby="rf-title">
      <div className="rf-head">
        <h2 id="rf-title"><Funnel size={16} aria-hidden="true" /> Filtros de la red</h2>
        <button type="button" className="ss-x" aria-label="Cerrar los filtros" onClick={onClose}><X size={16} /></button>
      </div>

      <Words onUse={(spec) => { setF({ entity: 'authority', ...spec }); setFound({ status: 'idle' }) }} onAdd={onAdd} />

      <form className="rf-grid" onSubmit={(e) => { e.preventDefault(); onApply(contractTerms(f)) }}>
        <fieldset>
          <legend>Fecha de adjudicación</legend>
          <label>Desde <input type="date" value={f.date_from || ''} onChange={(e) => set('date_from', e.target.value)} /></label>
          <label>Hasta <input type="date" value={f.date_to || ''} onChange={(e) => set('date_to', e.target.value)} /></label>
        </fieldset>
        <fieldset>
          <legend>Importe del contrato (€)</legend>
          <label>Mínimo <input type="number" min="0" inputMode="numeric" value={f.amount_min ?? ''} onChange={(e) => set('amount_min', e.target.value === '' ? undefined : Number(e.target.value))} /></label>
          <label>Máximo <input type="number" min="0" inputMode="numeric" value={f.amount_max ?? ''} onChange={(e) => set('amount_max', e.target.value === '' ? undefined : Number(e.target.value))} /></label>
        </fieldset>
        <fieldset className="rf-checks">
          <legend>Tipo de contrato</legend>
          {TYPES.map((c) => <label key={c}><input type="checkbox" checked={!!f.contract_type?.includes(c)} onChange={() => set('contract_type', toggle(f.contract_type, c))} /> {contractTypes[c]}</label>)}
        </fieldset>
        <fieldset className="rf-checks">
          <legend>Procedimiento</legend>
          {PROCS.map((c) => <label key={c}><input type="checkbox" checked={!!f.procedure?.includes(c)} onChange={() => set('procedure', toggle(f.procedure, c))} /> {procedures[c]}</label>)}
        </fieldset>
        <fieldset>
          <legend>Dónde y qué</legend>
          <label>Comunidad autónoma
            <select value={f.nuts?.[0] || ''} onChange={(e) => set('nuts', e.target.value ? [e.target.value] : undefined)}>
              <option value="">Toda España</option>
              {REGIONS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
            </select>
          </label>
          <label>CPV
            <input type="text" inputMode="numeric" placeholder="prefijos: 9091, 45" aria-description="Prefijos CPV separados por comas" value={(f.cpv || []).join(', ')} onChange={(e) => set('cpv', list(e.target.value))} />
          </label>
        </fieldset>
        <fieldset>
          <legend>Competencia</legend>
          <label><input type="checkbox" checked={f.max_bids === 1} onChange={(e) => set('max_bids', e.target.checked ? 1 : undefined)} /> Solo con un único licitador</label>
          <label>Al menos <input type="number" min="1" className="rf-short" value={f.min_bids ?? ''} onChange={(e) => set('min_bids', e.target.value === '' ? undefined : Number(e.target.value))} /> ofertas</label>
        </fieldset>
        <div className="rf-actions">
          <button type="submit" className="btn">Aplicar a la red</button>
          <button type="button" className="btn ghost" onClick={() => { setF({ entity: f.entity }); onApply({}) }}>Quitar filtros</button>
        </div>

        <fieldset className="rf-list">
          <legend>Listar con estos criterios y añadir a la red</legend>
          <div className="rf-seg" role="radiogroup" aria-label="Qué listar">
            {Object.entries(ENTITY).map(([k, v]) => (
              <label key={k} className={f.entity === k ? 'on' : ''} style={{ '--k': KIND[k].color }}>
                <input type="radio" name="rf-entity" value={k} checked={f.entity === k} onChange={() => set('entity', k)} /> {v}
              </label>
            ))}
          </div>
          <label>Nombre contiene <input type="text" value={f.name || ''} onChange={(e) => set('name', e.target.value)} placeholder="p. ej. ayuntamiento" /></label>
          {f.entity !== 'contract' && (
            <label>Con al menos <input type="number" min="1" className="rf-short" value={f.min_contracts ?? ''} onChange={(e) => set('min_contracts', e.target.value === '' ? undefined : Number(e.target.value))} /> contratos</label>
          )}
          <button type="button" className="btn ghost" onClick={() => list_()}>Listar</button>
        </fieldset>
      </form>
      <Found found={found} onAdd={onAdd} />
    </section>
  )
}

// The filter written in words: the model's reading of it, what it found, and the criteria to reuse.
function Words({ onUse, onAdd }) {
  const [text, setText] = useState('')
  const [st, setSt] = useState({ status: 'idle' })
  async function go(e) {
    e.preventDefault()
    if (text.trim().length < 3) return
    setSt({ status: 'loading' })
    try { setSt({ status: 'done', ...(await nl(text.trim())) }) } catch (err) {
      setSt({ status: 'error', message: err.status === 503 ? 'El filtro en lenguaje natural no está disponible en este servidor.' : err.message })
    }
  }
  return (
    <div className="rf-words">
      <form className="ss-bar" role="search" onSubmit={go}>
        <Sparkles size={16} className="ss-icon" aria-hidden="true" />
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} maxLength={400}
          aria-label="Describe con palabras lo que quieres ver"
          placeholder="Escríbelo con palabras: «órganos que tuvieron contratos el año pasado», «empresas que ganaron obras en Andalucía»…" />
        <button type="submit" className="ss-go" disabled={st.status === 'loading'}>
          {st.status === 'loading' ? <LoaderCircle size={15} className="spinner" aria-hidden="true" /> : <Sparkles size={15} aria-hidden="true" />} Interpretar
        </button>
      </form>
      <div role="status" aria-live="polite">
        {st.status === 'loading' && <p className="rf-msg">Interpretando…</p>}
        {st.status === 'error' && <p className="rf-msg err">{st.message}</p>}
        {st.status === 'done' && st.kind === 'reject' && <p className="rf-msg warn"><b>No es un filtro:</b> {st.message}</p>}
        {st.status === 'done' && st.kind === 'filter' && (
          <div className="rf-understood">
            <p className="rf-msg"><b>Entendido:</b> {st.description.map((d) => <span key={d} className="ss-chip term">{d}</span>)}</p>
            <div className="rf-row">
              <button type="button" className="btn ghost" onClick={() => onUse(st.filter)}>Usar estos criterios en el panel</button>
              <details><summary>Ver la consulta Cypher</summary><pre>{st.cypher}</pre></details>
            </div>
            {st.error && <p className="rf-msg err">{st.error}</p>}
            {st.results && <Found found={{ status: 'done', results: st.results, filter: st.filter }} onAdd={onAdd} />}
          </div>
        )}
      </div>
    </div>
  )
}

function Found({ found, onAdd }) {
  if (found.status === 'idle') return null
  if (found.status === 'loading') return <p className="rf-msg"><LoaderCircle size={14} className="spinner" aria-hidden="true" /> Buscando…</p>
  if (found.status === 'error') return <p className="rf-msg err">No se pudo listar: {found.message}</p>
  const rows = found.results || []
  if (!rows.length) return <p className="rf-msg">Ninguna coincidencia.</p>
  const kind = rows[0].kind
  const top = rows.slice(0, 10)
  return (
    <div className="rf-found">
      <div className="rf-row">
        <h3>{rows.length}{rows.length === 50 ? '+' : ''} {(rows.length === 1 ? KIND[kind].es : KIND[kind].plural).toLowerCase()}</h3>
        <button type="button" className="btn" onClick={() => onAdd(top)}><Plus size={14} aria-hidden="true" /> Añadir {top.length === rows.length ? 'todos' : `los ${top.length} primeros`} a la red</button>
      </div>
      <ol>
        {rows.map((r) => (
          <li key={r.id}>
            <i className={`kind-mark k-${r.kind}`} aria-hidden="true" />
            <span className="rf-name">{r.name || r.id}</span>
            <span className="rf-meta">{r.kind !== 'contract' && `${r.contracts} contrato${r.contracts === 1 ? '' : 's'} · `}{r.amount ? money(r.amount) : ''}{r.last ? ` · ${String(r.last).slice(0, 10)}` : ''}</span>
            <button type="button" className="btn ghost sm" onClick={() => onAdd([r])} aria-label={`Añadir ${r.name || r.id} a la red`}><Plus size={13} aria-hidden="true" /></button>
          </li>
        ))}
      </ol>
    </div>
  )
}
