// search-ui/src/red/OrgPicker.jsx — find a company or a contracting authority by name or NIF.
// An ARIA 1.2 combobox: type, move with ↑/↓, choose with Enter, close with Esc; the count of
// suggestions is announced. Two uses (keep these props stable: the search filters use the multi one):
//   single: <OrgPicker onPick={(org) => …} />
//   multi:  <OrgPicker value={[{kind, id, name}]} onChange={…} kind="company" />   (a filter: chosen ones are chips)
// The buscador's search bar (components/SearchBar) picks them too, on the same suggestions (useOrgLookup).
import { useId, useRef } from 'react'
import { KIND } from './model.js'
import useOrgLookup, { orgFacts } from './useOrgLookup.js'
import { X, LoaderCircle } from '../icons.js'
import './red.css'

export default function OrgPicker({ kind = 'all', value, onChange, onPick, label, placeholder, autoFocus = false }) {
  const multi = Array.isArray(value)
  const uid = useId()
  const input = useRef(null)
  const lk = useOrgLookup({
    kind, exclude: new Set((value || []).map((v) => `${v.kind}:${v.id}`)),
    onChoose: (r) => {
      if (multi) onChange?.([...value, { kind: r.kind, id: r.id, name: r.name }])
      onPick?.(r)
      input.current?.focus()
    },
  })

  function key(e) {
    if (lk.key(e)) return
    if (e.key === 'Backspace' && !lk.q && multi && value.length) onChange?.(value.slice(0, -1))
  }

  const listId = `${uid}-list`, optId = (i) => `${uid}-opt-${i}`
  return (
    <div className="orgpick">
      {label && <label className="orgpick-label" htmlFor={`${uid}-input`}>{label}</label>}
      <div className="orgpick-box" onClick={() => input.current?.focus()}>
        {multi && value.map((v) => (
          <span key={`${v.kind}:${v.id}`} className="orgpick-chip">
            <i className={`kind-mark k-${v.kind}`} aria-hidden="true" />
            <span>{v.name}</span>
            <button type="button" aria-label={`Quitar ${v.name}`}
              onClick={() => onChange?.(value.filter((x) => !(x.kind === v.kind && x.id === v.id)))}>
              <X size={13} aria-hidden="true" />
            </button>
          </span>
        ))}
        <input id={`${uid}-input`} ref={input} type="text" role="combobox" autoComplete="off" autoFocus={autoFocus}
          aria-expanded={lk.expanded} aria-controls={listId} aria-autocomplete="list"
          aria-activedescendant={lk.expanded && lk.active >= 0 ? optId(lk.active) : undefined}
          aria-describedby={`${uid}-hint`}
          value={lk.q} placeholder={placeholder || 'Nombre o NIF…'}
          onChange={(e) => lk.setQ(e.target.value)}
          onKeyDown={key} onBlur={() => setTimeout(() => lk.setOpen(false), 150)} />
        {lk.st.status === 'loading' && <LoaderCircle size={16} className="spinner" aria-hidden="true" />}
      </div>
      <span id={`${uid}-hint`} className="sr-only">Escribe al menos dos letras; flechas para recorrer, Intro para elegir.</span>
      <span className="sr-only" role="status" aria-live="polite">{lk.announce}</span>
      {lk.expanded && <Suggestions lk={lk} listId={listId} optId={optId} />}
    </div>
  )
}

export function Suggestions({ lk, listId, optId }) {
  return (
    <ul id={listId} role="listbox" className="orgpick-list" aria-label={`Sugerencias de ${lk.what}`}>
      {lk.st.status === 'error' && <li className="orgpick-empty" role="presentation">No se pudo buscar: {lk.st.message}</li>}
      {lk.st.status === 'done' && !lk.results.length && <li className="orgpick-empty" role="presentation">Ninguna coincidencia</li>}
      {lk.results.map((r, i) => (
        <li key={`${r.kind}:${r.id}`} id={optId(i)} role="option" aria-selected={i === lk.active}
          className={`orgpick-opt ${i === lk.active ? 'on' : ''}`}
          onMouseDown={(e) => { e.preventDefault(); lk.choose(r) }} onMouseEnter={() => lk.setActive(i)}>
          <span className="orgpick-kind"><i className={`kind-mark k-${r.kind}`} aria-hidden="true" />{KIND[r.kind].es}</span>
          <span className="orgpick-name">{r.name}</span>
          <span className="orgpick-meta">{r.id} · {orgFacts(r)}</span>
        </li>
      ))}
    </ul>
  )
}
