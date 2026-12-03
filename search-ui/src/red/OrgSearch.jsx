// search-ui/src/red/OrgSearch.jsx — the network page's search bar, in the pilot's style (the same box as
// the contract search bar, components/SearchBar): the scopes sit quietly above it ("Empresas", "Órganos",
// each in its nodes' colour); picking one flies it into the bar as the button and narrows the
// suggestions; "En todo" goes back to both. Suggestions drop below as an ARIA combobox; Enter or the
// button takes the highlighted one. Whatever is passed as children sits to the right of the bar.
//   <OrgSearch onPick={(org) => …} autoFocus>{buttons}</OrgSearch>
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { Search, Building2, Landmark, X, LoaderCircle } from '../icons.js'
import { KIND } from './model.js'
import useOrgLookup from './useOrgLookup.js'
import { Suggestions } from './OrgPicker.jsx'
import './red.css'

export const SCOPES = [
  { key: 'company', label: 'Empresas', Icon: Building2, placeholder: 'Nombre o NIF de una empresa: «limpiezas», B12345678…' },
  { key: 'authority', label: 'Órganos', Icon: Landmark, placeholder: 'Nombre de un órgano: «Ayuntamiento de Sevilla», «Hospital»…' },
]

export default function OrgSearch({ onPick, autoFocus = false, label = 'Buscar una empresa o un órgano de contratación', children }) {
  const [kind, setKind] = useState('all')
  const scope = SCOPES.find((s) => s.key === kind)
  const lk = useOrgLookup({ kind, onChoose: (r) => onPick?.(r) })
  const uid = useId()
  const input = useRef(null)
  const btn = useRef(null)
  const from = useRef(null)

  // The scope flies from its place above into the bar, as in the pilot.
  useLayoutEffect(() => {
    const r = from.current
    from.current = null
    const el = btn.current
    if (!r || !el?.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const to = el.getBoundingClientRect()
    el.animate([
      { transform: `translate(${r.left - to.left}px, ${r.top - to.top}px)`, width: `${r.width}px`, height: `${r.height}px`, borderRadius: '999px' },
      { transform: 'none', width: `${to.width}px`, height: `${to.height}px` },
    ], { duration: 340, easing: 'cubic-bezier(.2,.8,.2,1)' })
  }, [kind])

  const pick = (k, e) => { if (e) from.current = e.currentTarget.getBoundingClientRect(); setKind(k); input.current?.focus() }
  const listId = `${uid}-list`, optId = (i) => `${uid}-opt-${i}`

  return (
    <div className="ss osearch">
      <div className="osearch-scopes" role="group" aria-label="Buscar en">
        {scope && (
          <button type="button" className="osearch-all" onClick={() => pick('all')}>
            <Search size={13} aria-hidden="true" /> En todo
          </button>
        )}
        {SCOPES.filter((s) => s.key !== kind).map((s) => (
          <button key={s.key} type="button" className="osearch-scope" style={{ '--k': KIND[s.key].color }} onClick={(e) => pick(s.key, e)}>
            <s.Icon size={14} aria-hidden="true" /> {s.label}
          </button>
        ))}
      </div>
      <div className="ss-row">
        <form className="ss-bar osearch-bar" role="search" onSubmit={(e) => { e.preventDefault(); lk.choose(lk.results[Math.max(0, lk.active)]) }}>
          {!scope && <Search size={16} className="ss-icon" aria-hidden="true" />}
          <input id={`${uid}-input`} ref={input} type="search" role="combobox" autoComplete="off" autoFocus={autoFocus}
            aria-label={scope ? `${label} (solo ${scope.label.toLowerCase()})` : label}
            aria-expanded={lk.expanded} aria-controls={listId} aria-autocomplete="list"
            aria-activedescendant={lk.expanded && lk.active >= 0 ? optId(lk.active) : undefined}
            aria-describedby={`${uid}-hint`}
            value={lk.q} placeholder={scope ? scope.placeholder : 'Empresa u órgano de contratación: nombre o NIF…'}
            onChange={(e) => lk.setQ(e.target.value)}
            onKeyDown={lk.key} onBlur={() => setTimeout(() => lk.setOpen(false), 150)} />
          {lk.st.status === 'loading' && <LoaderCircle size={16} className="spinner" aria-hidden="true" />}
          {lk.q && <button type="button" className="ss-x" aria-label="Borrar" onClick={() => { lk.setQ(''); input.current?.focus() }}><X size={16} /></button>}
          <button ref={btn} type="submit" className="ss-go" disabled={!lk.results.length} style={scope ? { '--k': KIND[scope.key].color } : undefined}>
            {scope ? <><scope.Icon size={15} aria-hidden="true" /> {scope.label}</> : <><Search size={15} aria-hidden="true" /> Buscar</>}
          </button>
          {lk.expanded && <Suggestions lk={lk} listId={listId} optId={optId} />}
        </form>
        {children}
      </div>
      <span id={`${uid}-hint`} className="sr-only">Escribe al menos dos letras; flechas para recorrer, Intro para añadirla a la red.</span>
      <span className="sr-only" role="status" aria-live="polite">{lk.announce}</span>
    </div>
  )
}
