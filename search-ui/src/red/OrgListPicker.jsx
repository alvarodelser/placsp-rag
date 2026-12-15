// search-ui/src/red/OrgListPicker.jsx — pick several companies or authorities.
// Laid out as the CPV picker: the search field on top, then one box with the chosen ones on the left
// ("Añadidos") and the matches on the right (each row clickable as a whole to add or remove it).
//   <OrgListPicker value={[{kind, id, name}]} onChange={…} kind="authority" />
// ↑/↓ move through the matches from the search field, Enter adds or removes the highlighted one, Esc clears the text.
import { useId, useRef } from 'react'
import useOrgLookup, { orgFacts } from './useOrgLookup.js'
import { X, Check, Plus, LoaderCircle, Search } from '../icons.js'
import './red.css'

export default function OrgListPicker({ kind = 'authority', value = [], onChange, label, placeholder, hint, chosenLabel = 'Añadidos' }) {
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
    <div className="orglist cpv-miller">
      {label && <label className="sr-only" htmlFor={`${uid}-input`}>{label}</label>}
      <div className="cm-search orglist-search" onClick={() => input.current?.focus()}>
        <Search size={16} aria-hidden="true" />
        <input id={`${uid}-input`} ref={input} type="search" autoComplete="off"
          aria-controls={listId} aria-describedby={`${uid}-hint`}
          value={lk.q} placeholder={placeholder || 'Nombre o NIF…'}
          onChange={(e) => lk.setQ(e.target.value)} onKeyDown={key} />
        {lk.st.status === 'loading' && <LoaderCircle size={16} className="spinner" aria-hidden="true" />}
        {lk.q && lk.st.status !== 'loading' && (
          <button type="button" className="orglist-x" aria-label="Borrar búsqueda"
            onClick={() => { lk.setQ(''); input.current?.focus() }}><X size={14} /></button>
        )}
      </div>
      <span id={`${uid}-hint`} className="sr-only">Escribe al menos dos letras; flechas para recorrer, Intro para añadir.</span>
      <span className="sr-only" role="status" aria-live="polite">{lk.announce}</span>

      <div className="cm-three orglist-panes">
        {/* Left: the chosen ones, as in the CPV picker */}
        <section className="cm-pane cm-added" aria-label={chosenLabel}>
          <div className="cm-pane-title">
            <span>Añadidos{value.length > 0 ? ` (${value.length})` : ''}</span>
            {value.length > 1 && <button type="button" className="orglist-clear" onClick={() => onChange?.([])}>Quitar todos</button>}
          </div>
          {!value.length
            ? <div className="cm-empty">Ninguno</div>
            : (
              <ul className="orglist-chosen">
                {value.map((v) => (
                  <li key={keyOf(v)} className="cm-item orglist-pick" title={v.name !== v.id ? `${v.name} · ${v.id}` : v.name}>
                    <span className="cm-label">{v.name}</span>
                    <button type="button" className="cm-remove" aria-label={`Quitar ${v.name}`}
                      onClick={() => remove(v)}><X size={11} /></button>
                  </li>
                ))}
              </ul>
            )}
        </section>

        {/* Right: the matches */}
        <section className="cm-pane orglist-find" aria-label="Buscar y añadir">
          <ul id={listId} className="orglist-results" aria-label={`Resultados de ${lk.what}`}>
            {text.length < 2 && <li className="cm-empty">{hint || 'Escribe al menos dos letras para buscar.'}</li>}
            {text.length >= 2 && lk.st.status === 'error' && <li className="cm-empty">No se pudo buscar: {lk.st.message}</li>}
            {text.length >= 2 && lk.st.status === 'done' && !lk.results.length && <li className="cm-empty">Ninguna coincidencia</li>}
            {text.length >= 2 && lk.results.map((r, i) => {
              const on = chosen.has(keyOf(r))
              return (
                <li key={keyOf(r)} onMouseEnter={() => lk.setActive(i)}>
                  <button type="button" className={`orglist-row${i === lk.active ? ' on' : ''}${on ? ' added' : ''}`}
                    aria-pressed={on} aria-label={on ? `Quitar ${r.name}` : `Añadir ${r.name}`} onClick={() => toggle(r)}>
                    <span className="orglist-text">
                      <span className="orglist-name">{r.name}</span>
                      <span className="orglist-meta">{r.id} · {orgFacts(r)}</span>
                    </span>
                    <span className="orglist-mark" aria-hidden="true">{on ? <Check size={14} /> : <Plus size={14} />}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      </div>
    </div>
  )
}
