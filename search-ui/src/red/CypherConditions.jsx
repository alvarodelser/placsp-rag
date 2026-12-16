// search-ui/src/red/CypherConditions.jsx — the network filter's Avanzado tab: conditions in Cypher for what
// no other tab can say ("only authorities that had contracts last year", "a single bidder", "won by a UTE").
// Each is a boolean expression on the contract `ct`; a contract is drawn when it meets all of them. The server
// checks them (search-api/graph_filter.check_cypher: read only, one expression) and compiles them on demand
// (/api/graph/check). The sentence box fills this tab too, when a sentence asks for something like that.
import { useState } from 'react'
import { Plus, Trash2, Check, LoaderCircle } from '../icons.js'
import { check } from './redApi.js'

export const MAX_CONDITIONS = 5   // graph_filter.MAX_CYPHER

const when = (v) => `coalesce(${v}.award_date, ${v}.publication_date)`
function templates(year = new Date().getFullYear()) {
  const ly = year - 1
  return [
    ['Su órgano tuvo contratos en ' + ly,
      `EXISTS { MATCH (a:Authority)-[:TENDERED]->(ct) WHERE EXISTS { MATCH (a)-[:TENDERED]->(c2:Contract) WHERE ${when('c2')} >= '${ly}-01-01' AND ${when('c2')} < '${year}-01-01' } }`],
    ['Un solo licitador', 'EXISTS { MATCH (ct)-[:HAS_LOT]->(l:Lot) WHERE l.n_bids = 1 }'],
    ['Lo ganó una UTE', 'EXISTS { MATCH (co:Company)-[:WON]->(:Lot)<-[:HAS_LOT]-(ct) WHERE co.is_ute }'],
    ['Más de 5 lotes', 'COUNT { (ct)-[:HAS_LOT]->(:Lot) } > 5'],
    // From the public registers (DIR3, INVENTE): the kind of órgano, where it hangs, public-sector winners
    ['Su órgano es de la Administración Local', "EXISTS { MATCH (a:Authority)-[:TENDERED]->(ct) WHERE a.level = 'Administración Local' }"],
    ['Su órgano está dentro de la Junta de Andalucía', "EXISTS { MATCH (a:Authority)-[:TENDERED]->(ct) WHERE toLower(a.root_name) CONTAINS 'junta de andaluc' }"],
    ['Lo ganó una entidad del sector público', 'EXISTS { MATCH (co:Company)-[:WON]->(:Lot)<-[:HAS_LOT]-(ct) WHERE co.invente IS NOT NULL }'],
    ['Lo ganó una entidad de su misma administración',
      'EXISTS { MATCH (a:Authority)-[:TENDERED]->(ct) MATCH (co:Company)-[:WON]->(:Lot)<-[:HAS_LOT]-(ct) MATCH (co)-[:SAME_ENTITY_AS]->(x:Authority) WHERE x.root_dir3 = a.root_dir3 }'],
  ]
}

/** value: [{label, where}]; onChange(next). */
export default function CypherConditions({ value, onChange }) {
  const [checks, setChecks] = useState({})       // where → {status: 'loading'|'ok'|'error', message}
  const list = value || []
  const set = (i, p) => onChange(list.map((c, j) => (j === i ? { ...c, ...p } : c)))
  const add = (c = { label: '', where: '' }) => list.length < MAX_CONDITIONS && onChange([...list, c])
  async function test(where) {
    setChecks((s) => ({ ...s, [where]: { status: 'loading' } }))
    try {
      const r = await check(where)
      setChecks((s) => ({ ...s, [where]: r.ok ? { status: 'ok' } : { status: 'error', message: r.message } }))
    } catch (e) {
      setChecks((s) => ({ ...s, [where]: { status: 'error', message: e.message } }))
    }
  }
  return (
    <div className="cy-tab">
      <p className="ws-help">
        Para lo que no cabe en las otras pestañas: condiciones en <b>Cypher</b> sobre el contrato <code>ct</code>.
        Un contrato entra en la red si cumple todas. Para llegar a su órgano, sus lotes o sus empresas,
        usa <code>EXISTS {'{ MATCH … }'}</code> o <code>COUNT {'{ … }'}</code> desde <code>ct</code>. Solo se puede leer,
        con funciones de texto, números y fechas (<code>toLower</code>, <code>substring</code>, <code>date</code>, <code>any</code>…);
        sin <code>reduce</code>, <code>range</code>, <code>replace</code> ni listas por comprensión.
      </p>
      {list.map((c, i) => {
        const st = checks[c.where]
        return (
          <fieldset key={i} className="cy-cond">
            <legend className="sr-only">Condición {i + 1}</legend>
            <div className="cy-row">
              <input type="text" className="cy-label" value={c.label || ''} placeholder="Qué pide, en pocas palabras"
                aria-label={`Nombre de la condición ${i + 1}`} maxLength={120} onChange={(e) => set(i, { label: e.target.value })} />
              <button type="button" className="btn ghost sm" onClick={() => test(c.where)} disabled={!c.where?.trim() || st?.status === 'loading'}>
                {st?.status === 'loading' ? <LoaderCircle size={13} className="spinner" aria-hidden="true" /> : <Check size={13} aria-hidden="true" />} Comprobar
              </button>
              <button type="button" className="btn ghost sm" aria-label={`Quitar la condición ${i + 1}`}
                onClick={() => onChange(list.filter((_, j) => j !== i))}><Trash2 size={13} aria-hidden="true" /></button>
            </div>
            <textarea className="cy-where" rows={3} spellCheck={false} value={c.where || ''} maxLength={1500}
              aria-label={`Cypher de la condición ${i + 1}`}
              placeholder="EXISTS { MATCH (ct)-[:HAS_LOT]->(l:Lot) WHERE l.n_bids = 1 }"
              onChange={(e) => set(i, { where: e.target.value })} />
            <div role="status" aria-live="polite">
              {st?.status === 'ok' && <p className="rws-msg ok">Condición válida.</p>}
              {st?.status === 'error' && <p className="rws-msg err">{st.message}</p>}
            </div>
          </fieldset>
        )
      })}
      <div className="cy-add">
        <button type="button" className="btn" onClick={() => add()} disabled={list.length >= MAX_CONDITIONS}>
          <Plus size={14} aria-hidden="true" /> Añadir condición
        </button>
        <span className="cy-examples">Ejemplos:</span>
        {templates().map(([label, where]) => (
          <button key={label} type="button" className="ss-chip term cy-example" disabled={list.length >= MAX_CONDITIONS || list.some((c) => c.where === where)}
            onClick={() => add({ label, where })}>{label}</button>
        ))}
      </div>
    </div>
  )
}
