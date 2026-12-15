import { useEffect, useRef, useState } from 'react'
import { criteriaOf, groupColor, groupName, freshnessLabel, CRITERION_LABELS } from '../filters.js'
import { groupItems, labelFor, CAT_ORDER } from './ActiveFilters.jsx'

const MAX_NAMES = 3
const MAX_VALUES = 3

/** «Estado, CPV y Órgano», or «Estado, CPV +2» past three; a flexible criterion carries ≈. */
function names(group) {
  const items = criteriaOf(group).map((f) => ({ f, label: CRITERION_LABELS[f] || f, soft: group.soft?.[f] != null }))
  const shown = items.slice(0, items.length > MAX_NAMES ? MAX_NAMES - 1 : MAX_NAMES)
  const rest = items.length - shown.length
  return shown.map((it, i) => (
    <span key={it.f}>
      {i > 0 && (i === shown.length - 1 && !rest ? ' y ' : ', ')}
      {it.label}{it.soft && <span className="tally-soft">≈</span>}
    </span>
  )).concat(rest ? [<span key="rest"> +{rest}</span>] : [])
}

// «o» between filtros; an exclusion filtro (negate) takes away what it matches: «excepto».
const joinWord = (g, k) => (g.negate ? (k === 0 ? 'Excepto' : 'excepto') : 'o')

const freshText = (m) => (m ? `actualizados en ${m === 1 ? 'el último mes' : `los últimos ${freshnessLabel(m)}`}`
  : 'cualquier fecha de actualización')

/** One filtro in the popover: each criterio with its values, flexible ones with their penalty. */
function GroupDetail({ group, i, multi, onEdit }) {
  const items = groupItems(group)
  const cats = CAT_ORDER.filter((c) => items[c]?.length)
  return (
    <section className="tp-group" style={{ '--g': groupColor(i) }}>
      <div className="tp-ghead">
        <span className="tp-gname">{multi && <span className="tally-dot" aria-hidden="true" />}{multi ? groupName(i) : 'Criterios'}{group.negate && ' (excluye)'}</span>
        <button type="button" className="tp-link" onClick={() => onEdit(i, cats[0] || 'cpv')}>Editar</button>
      </div>
      {!cats.length && <p className="tp-empty">Sin criterios: incluye todos los contratos.</p>}
      <dl className="tp-list">
        {cats.map((c) => {
          const vals = items[c].map(labelFor)
          const pen = group.soft?.[c]
          return (
            <div key={c} className="tp-row">
              <dt>
                <button type="button" className="tp-crit" onClick={() => onEdit(i, c)}>{CRITERION_LABELS[c] || c}</button>
                {pen != null && !group.negate && <span className="tp-soft" title="Flexible: no excluye, solo baja en la lista">≈ −{Math.round(pen * 100)}%</span>}
              </dt>
              <dd>{vals.slice(0, MAX_VALUES).join(', ')}{vals.length > MAX_VALUES && <span className="tp-more"> +{vals.length - MAX_VALUES}</span>}</dd>
            </div>
          )
        })}
      </dl>
    </section>
  )
}

/**
 * The filters in force, in one quiet line after the count; a click opens the details in a popover.
 * A filtro is one tab of the workspace (its colour is the tab's); its criterios are what it asks
 * (Estado, CPV…). Results match all the criterios of any filtro.
 *   «· Filtrado por Estado, CPV y Órgano · actualizados en los últimos 4 meses»
 *   «· ● Filtro 1: Estado y CPV  o  ● Filtro 2: Presupuesto · …»
 */
export default function FilterTally({ state, onEdit, onFreshness }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e) => { if (!rootRef.current?.contains(e.target)) setOpen(false) }
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])

  const groups = state.groups.map((g, i) => ({ g, i })).filter(({ g }) => criteriaOf(g).length)
  const multi = state.groups.length > 1
  const m = state.updated_months
  const edit = (i, tab) => { setOpen(false); onEdit(i, tab) }

  return (
    <span className="tally" ref={rootRef}>
      <span className="tally-sep" aria-hidden="true">·</span>
      <button type="button" className="tally-btn" aria-expanded={open} aria-haspopup="dialog"
        onClick={() => setOpen(!open)}>
        {!groups.length && 'Sin filtros'}
        {groups.length > 0 && !multi && <>Filtrado por {names(groups[0].g)}</>}
        {multi && groups.map(({ g, i }, k) => (
          <span key={i} style={{ '--g': groupColor(i) }}>
            {(k > 0 || g.negate) && <span className="tally-or"> {joinWord(g, k)} </span>}
            <span className="tally-dot" aria-hidden="true" /><b>{groupName(i)}</b>: {names(g)}
          </span>
        ))}
        <span className="tally-sep" aria-hidden="true">·</span>
        {freshText(m)}
      </button>

      {open && (
        <div className="tally-pop" role="dialog" aria-label="Filtros aplicados">
          <div className="tp-head">
            <span>Filtros aplicados</span>
            {multi && <span className="tp-rule">Un contrato aparece si cumple todos los criterios de algún filtro.</span>}
          </div>
          {state.groups.map((g, i) => (
            <div key={i}>
              {(i > 0 || g.negate) && <div className="tp-or">{joinWord(g, i)}</div>}
              <GroupDetail group={g} i={i} multi={multi} onEdit={edit} />
            </div>
          ))}
          <div className="tp-fresh">
            <span>Para todos: {freshText(m)}</span>
            <button type="button" className="tp-link" onClick={() => { setOpen(false); onFreshness() }}>Cambiar</button>
          </div>
        </div>
      )}
    </span>
  )
}
