import { useEffect, useRef, useState } from 'react'
import { conditionsOf, groupColor, groupName, groupJoin, groupMonths, freshnessLabel, CRITERION_LABELS } from '../filters.js'
import { groupItems, labelFor, CAT_ORDER } from './ActiveFilters.jsx'

const MAX_VALUES = 3
const nCond = (n) => (n === 1 ? '1 condición' : `${n} condiciones`)

/**
 * The filters in force, after the result count: «Filtro A (3 condiciones) o Filtro B (1 condición) excepto
 * Filtro C (2 condiciones)». A filtro is one tab of the workspace (its colour is the tab's); its condiciones
 * are what it asks (Estado, CPV…, and how recently it was updated). A click opens the details: per filtro, one
 * line per condición; a line opens the workspace on that filtro and that tab.
 */
export default function FilterTally({ state, onEdit }) {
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

  const edit = (i, tab) => { setOpen(false); onEdit(i, tab) }

  return (
    <span className="tally" ref={rootRef}>
      <span className="tally-sep" aria-hidden="true">·</span>
      <button type="button" className="tally-btn" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(!open)}>
        {state.groups.map((g, i) => (
          <span key={i} style={{ '--g': groupColor(i, state.groups) }}>
            {groupJoin(g, i) && <span className="tally-or"> {groupJoin(g, i)} </span>}
            <span className="tally-dot" aria-hidden="true" /><b>{groupName(i)}</b> ({nCond(conditionsOf(g, state).length)})
          </span>
        ))}
      </button>

      {open && (
        <div className="tally-pop" role="dialog" aria-label="Filtros aplicados">
          {state.groups.map((g, i) => {
            const items = groupItems(g)
            const cats = CAT_ORDER.filter((c) => items[c]?.length)
            const months = groupMonths(g, state)
            return (
              <div key={i}>
                {groupJoin(g, i) && <div className="tp-or">{groupJoin(g, i)}</div>}
                <section className="tp-group" style={{ '--g': groupColor(i, state.groups) }}>
                  <button type="button" className="tp-gname" onClick={() => edit(i, cats[0] || 'cpv')}>
                    <span className="tally-dot" aria-hidden="true" />{groupName(i)}{g.negate && <span className="tp-neg"> excluye</span>}
                  </button>
                  {!cats.length && !months && <p className="tp-empty">Sin condiciones: todos los contratos.</p>}
                  {cats.map((c) => {
                    const vals = items[c].map(labelFor)
                    const pen = g.negate ? null : g.soft?.[c]
                    return (
                      <button key={c} type="button" className="tp-row" onClick={() => edit(i, c)}>
                        <span className="tp-k">{CRITERION_LABELS[c] || c}{pen != null && <span className="tp-soft"> ≈−{Math.round(pen * 100)}%</span>}</span>
                        <span className="tp-v">{vals.slice(0, MAX_VALUES).join(', ')}{vals.length > MAX_VALUES && <span className="tp-more"> +{vals.length - MAX_VALUES}</span>}</span>
                      </button>
                    )
                  })}
                  {months > 0 && (
                    <button type="button" className="tp-row" onClick={() => edit(i, 'updated')}>
                      <span className="tp-k">Actualizado</span>
                      <span className="tp-v">en los últimos {freshnessLabel(months)}</span>
                    </button>
                  )}
                </section>
              </div>
            )
          })}
        </div>
      )}
    </span>
  )
}
