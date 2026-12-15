import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { conditionsOf, criteriaOf, inapplicable, notApplicable, applyNote, naShort, groupColor, groupName, groupJoin, groupMonths,
  freshnessLabel, CRITERION_LABELS } from '../filters.js'
import { groupItems, labelFor, CAT_ORDER } from './ActiveFilters.jsx'
import { X } from '../icons.js'

const MAX_VALUES = 3
const nCond = (n) => (n === 1 ? '1 condición' : `${n} condiciones`)
const POP_W = 380

/**
 * The filters in force, as one line: «Filtro A (3 condiciones) o Filtro B (1 condición) excepto Filtro C
 * (2 condiciones)». A filtro is one tab of the workspace (its colour is the tab's); its condiciones are what
 * it asks (Estado, CPV…, and how recently it was updated). Each filtro is its own button: hovering it shows that
 * filtro's details under it, one line per condición; a line opens the workspace on that filtro and that tab.
 *
 * mode 'graph' (the network): only what applies there is counted; what does not is listed greyed with its
 * reason. onRemove(gi, field, values), when given, adds a «Quitar» to each line. The popover hangs from the
 * nearest positioned ancestor (`.meta`, `.red-active`) and is placed under the filtro clicked.
 */
export default function FilterTally({ state, onEdit, onRemove, mode = 'search', lead }) {
  const view = mode === 'graph' ? 'graph' : 'search'
  const [open, setOpen] = useState(null)        // the index of the filtro shown, or null
  const [pos, setPos] = useState(null)
  const rootRef = useRef(null)
  const btnRefs = useRef([])
  // Hover shows a filtro's details; leaving it (or the popover) hides them after a beat, so the pointer can
  // cross the gap into the popover. A click or focus shows them too, for touch and the keyboard.
  const timer = useRef(null)
  const show = (i) => { clearTimeout(timer.current); setOpen(i) }
  const hideSoon = () => { clearTimeout(timer.current); timer.current = setTimeout(() => setOpen(null), 180) }
  useEffect(() => () => clearTimeout(timer.current), [])
  useEffect(() => {
    if (open == null) return
    const onDown = (e) => { if (!rootRef.current?.contains(e.target)) setOpen(null) }
    const onKey = (e) => { if (e.key === 'Escape') setOpen(null) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])
  useLayoutEffect(() => {
    const btn = btnRefs.current[open]
    const parent = rootRef.current?.offsetParent
    if (!btn || !parent) { setPos(null); return }
    const b = btn.getBoundingClientRect()
    const p = parent.getBoundingClientRect()
    const w = Math.min(POP_W, window.innerWidth - 28)
    setPos({ top: b.bottom - p.top + 6, left: Math.max(0, Math.min(b.left - p.left, p.width - w)) })
  }, [open])

  const edit = (i, tab) => { clearTimeout(timer.current); setOpen(null); onEdit(i, tab) }
  const count = (g) => (view === 'graph' ? criteriaOf(g).length - inapplicable('graph', g).length : conditionsOf(g, state).length)

  const g = open != null ? state.groups[open] : null  // gone when its filtro was removed
  let body = null
  if (g) {
    const items = groupItems(g)
    const cats = CAT_ORDER.filter((c) => items[c]?.length)
    const months = groupMonths(g, state)
    body = (
      <div className="tally-pop" role="dialog" aria-label={`${groupName(open)}: condiciones`} style={pos || undefined}
        onMouseEnter={() => show(open)} onMouseLeave={hideSoon}>
        <section className="tp-group" style={{ '--g': groupColor(open, state.groups) }}>
          <button type="button" className="tp-gname" onClick={() => edit(open, cats[0] || 'cpv')}>
            <span className="tally-dot" aria-hidden="true" />{groupName(open)}{g.negate && <span className="tp-neg"> excluye</span>}
          </button>
          {!cats.length && (!months || view === 'graph') && <p className="tp-empty">Sin condiciones: todos los contratos.</p>}
          {cats.map((c) => {
            const vals = items[c].map(labelFor)
            const na = notApplicable(view, c, g)
            const note = applyNote(view, c, g)
            const pen = g.negate || view === 'graph' ? null : g.soft?.[c]
            return (
              <div key={c} className={`tp-line${na ? ' na' : ''}`} title={na || note || undefined}>
                <button type="button" className="tp-row" onClick={() => edit(open, c)}>
                  <span className="tp-k">{CRITERION_LABELS[c] || c}
                    {pen != null && <span className="tp-soft"> ≈−{Math.round(pen * 100)}%</span>}
                    {na && <span className="tp-na">{naShort(view, c, g)}</span>}
                  </span>
                  <span className="tp-v">{vals.slice(0, MAX_VALUES).join(', ')}{vals.length > MAX_VALUES && <span className="tp-more"> +{vals.length - MAX_VALUES}</span>}</span>
                </button>
                {onRemove && (
                  <button type="button" className="tp-del" aria-label={`Quitar ${CRITERION_LABELS[c] || c}`}
                    onClick={() => onRemove(open, c, items[c].map((e) => e.value))}><X size={12} /></button>
                )}
              </div>
            )
          })}
          {months > 0 && view !== 'graph' && (
            <div className="tp-line">
              <button type="button" className="tp-row" onClick={() => edit(open, 'updated')}>
                <span className="tp-k">Actualizado</span>
                <span className="tp-v">en los últimos {freshnessLabel(months)}</span>
              </button>
            </div>
          )}
        </section>
      </div>
    )
  }

  return (
    <span className="tally" ref={rootRef} onBlur={(e) => { if (!rootRef.current?.contains(e.relatedTarget)) setOpen(null) }}>
      {lead ?? <span className="tally-sep" aria-hidden="true">·</span>}
      {state.groups.map((gr, i) => (
        <span key={i} style={{ '--g': groupColor(i, state.groups) }}>
          {groupJoin(gr, i) && <span className="tally-or"> {groupJoin(gr, i)} </span>}
          <button type="button" className="tally-btn" ref={(el) => { btnRefs.current[i] = el }}
            aria-expanded={open === i} aria-haspopup="dialog" onMouseEnter={() => show(i)} onMouseLeave={hideSoon} onFocus={() => show(i)} onClick={() => show(i)}>
            <span className="tally-dot" aria-hidden="true" /><b>{groupName(i)}</b> ({nCond(count(gr))})
          </button>
        </span>
      ))}
      {body}
    </span>
  )
}
