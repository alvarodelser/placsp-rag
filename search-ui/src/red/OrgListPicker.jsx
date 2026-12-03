// search-ui/src/red/OrgListPicker.jsx — pick several companies or authorities from a list that stays open.
// A search bar, the matches in a panel right below it (each with an add button; adding keeps the search and the
// list where they are), and the chosen ones in their own scrollable panel underneath.
//   <OrgListPicker value={[{kind, id, name}]} onChange={…} kind="authority" />
// ↑/↓ move through the matches from the search bar, Enter adds or removes the highlighted one, Esc clears the text.
import { useId, useRef } from 'react'
import useOrgLookup, { orgFacts } from './useOrgLookup.js'
import { X, Plus, Check, LoaderCircle, Search } from '../icons.js'
import './red.css'

export default function OrgListPicker({ kind = 'authority', value = [], onChange, label, placeholder, chosenLabel = 'Seleccionados' }) {
  const uid = useId()
  const input = useRef(null)
  const lk = useOrgLookup({ kind })
  const keyOf = (o) => `${o.kind}:${o.id}`
  const chosen = new Set(value.map(keyOf))

  const add = (r) => { if (!chosen.has(keyOf(r))) onChange?.([...value, { kind: r.kind, id: r.id, name: r.name }]) }
  const remove = (r) => onChange?.(value.filter((v) => keyOf(v) !== keyOf(r)))
  const toggle = (r) => (chosen.has(keyOf(r)) ? remove(r) : add(r))

  function key(e) {
    const n = lk.results.length
    if (e.key === 'ArrowDown') { e.preventDefault(); lk.setActive((i) => Math.min(n - 1, i + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); lk.setActive((i) => Math.max(0, i - 1)) }
    else if (e.key === 'Enter') { e.preventDefault(); if (lk.results[lk.active]) toggle(lk.results[lk.active]) }
    else if (e.key === 'Escape') { e.preventDefault(); lk.setQ('') }
  }

  const listId = `${uid}-list`
  const text = lk.q.trim()
  return (
    <div className="orgpick orglist">
      {label && <label className="orgpick-label" htmlFor={`${uid}-input`}>{label}</label>}
      <div className="orgpick-box" onClick={() => input.current?.focus()}>
        <Search size={16} className="orglist-icon" aria-hidden="true" />
        <input id={`${uid}-input`} ref={input} type="search" autoComplete="off"
          aria-controls={listId} aria-describedby={`${uid}-hint`}
          value={lk.q} placeholder={placeholder || 'Nombre o NIF…'}
          onChange={(e) => lk.setQ(e.target.value)} onKeyDown={key} />
        {lk.st.status === 'loading' && <LoaderCircle size={16} className="spinner" aria-hidden="true" />}
      </div>
      <span id={`${uid}-hint`} className="sr-only">Escribe al menos dos letras; flechas para recorrer, Intro para añadir.</span>
      <span className="sr-only" role="status" aria-live="polite">{lk.announce}</span>

      <ul id={listId} className="orglist-panel orglist-results" aria-label={`Resultados de ${lk.what}`}>
        {text.length < 2 && <li className="orgpick-empty">Escribe al menos dos letras para buscar.</li>}
        {text.length >= 2 && lk.st.status === 'error' && <li className="orgpick-empty">No se pudo buscar: {lk.st.message}</li>}
        {text.length >= 2 && lk.st.status === 'done' && !lk.results.length && <li className="orgpick-empty">Ninguna coincidencia</li>}
        {text.length >= 2 && lk.results.map((r, i) => {
          const on = chosen.has(keyOf(r))
          return (
            <li key={keyOf(r)} className={`orglist-row ${i === lk.active ? 'on' : ''} ${on ? 'added' : ''}`}
              onMouseEnter={() => lk.setActive(i)}>
              <span className="orglist-text">
                <span className="orgpick-name">{r.name}</span>
                <span className="orgpick-meta">{r.id} · {orgFacts(r)}</span>
              </span>
              <button type="button" className="orglist-btn" aria-pressed={on}
                aria-label={on ? `Quitar ${r.name}` : `Añadir ${r.name}`} title={on ? 'Quitar' : 'Añadir'}
                onClick={() => toggle(r)}>
                {on ? <Check size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
              </button>
            </li>
          )
        })}
      </ul>

      <div className="orglist-head">
        <span>{chosenLabel} <b>({value.length})</b></span>
        {value.length > 1 && <button type="button" className="orglist-clear" onClick={() => onChange?.([])}>Quitar todos</button>}
      </div>
      <ul className="orglist-panel orglist-chosen" aria-label={chosenLabel}>
        {!value.length && <li className="orgpick-empty">Todavía no has añadido ninguno.</li>}
        {value.map((v) => (
          <li key={keyOf(v)} className="orglist-row">
            <span className="orglist-text">
              <span className="orgpick-name">{v.name}</span>
              {v.name !== v.id && <span className="orgpick-meta">{v.id}</span>}
            </span>
            <button type="button" className="orglist-btn remove" aria-label={`Quitar ${v.name}`} title="Quitar"
              onClick={() => remove(v)}>
              <X size={15} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
