// search-ui/src/components/SearchBar.jsx — the one search bar of the buscador, in the document pilot's style:
// one box, the input borderless inside, the action on the right. Above it sit the scopes, each in its nodes'
// colour: on licitaciones, "Empresas" and "Órganos"; picking one flies it into the bar as the button, and the
// page below becomes the contracting network (the parent follows `onScope`). There, "Licitaciones" goes back,
// and "Empresas y órganos" searches both. On contracts the text is a query (`onSearch`); on companies and
// authorities, suggestions drop below as an ARIA combobox and Enter or the button picks one (`onPick`).
// On contracts, `suggestions` (useSuggestions: searches from what the user's company has won) give the
// placeholder its examples.
// Whatever is passed as children sits to the right of the bar.
//   <SearchBar scope="contract" onScope={(k) => …} value={q} onSearch={(text) => …} onPick={(org) => …}>{buttons}</SearchBar>
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Search, Building2, Landmark, FileText, X, LoaderCircle } from '../icons.js'
import { KIND } from '../red/model.js'
import useOrgLookup from '../red/useOrgLookup.js'
import { Suggestions } from '../red/OrgPicker.jsx'
import '../red/red.css'

export const SCOPES = [
  { key: 'company', label: 'Empresas', Icon: Building2, placeholder: 'Nombre o NIF de la empresa…' },
  { key: 'authority', label: 'Órganos', Icon: Landmark, placeholder: 'Nombre del órgano…' },
]
// Each scope in its own colour: licitaciones the search's accent, empresas and órganos their nodes' colours;
// both together, the two.
const C_CONTRACT = 'var(--accent)'
const C_COMPANY = KIND.company.color
const C_AUTHORITY = KIND.authority.color
const BOTH = `linear-gradient(90deg, ${C_COMPANY}, ${C_AUTHORITY})`
const CONTRACT_PLACEHOLDER = 'Ej.: «limpieza», «ascensores»…'
const ORG_LABEL = 'Buscar una empresa o un órgano de contratación'

function contractPlaceholder(sugg) {
  // The company's own searches as examples, as many as stay short: a placeholder must fit the box.
  const ex = []
  for (const s of (sugg?.searches || []).slice(0, 2)) if ([...ex, s.text].join('').length <= 44) ex.push(`«${s.text}»`)
  return ex.length ? `Ej.: ${ex.join(', ')}…` : CONTRACT_PLACEHOLDER
}

export default function SearchBar({ scope = 'contract', onScope, value = '', onSearch, busy, onPick, autoFocus = true, suggestions, children }) {
  const contracts = scope === 'contract'
  const org = SCOPES.find((s) => s.key === scope)          // a single kind of organisation, or none
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  const lk = useOrgLookup({ kind: contracts ? 'all' : scope, onChoose: (r) => onPick?.(r) })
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
  }, [scope])

  const pick = (k, e) => {
    if (e) from.current = e.currentTarget.getBoundingClientRect()
    if (contracts && k !== 'contract' && text.trim() && !lk.q) lk.setQ(text)   // what was typed goes along
    onScope?.(k)
    input.current?.focus()
  }
  const listId = `${uid}-list`, optId = (i) => `${uid}-opt-${i}`

  // What sits above the bar: the scopes the reader is not in.
  const chips = !onScope ? [] : contracts ? SCOPES : [
    { key: 'contract', label: 'Licitaciones', Icon: FileText },
    ...SCOPES.filter((s) => s.key !== scope),
    ...(org ? [{ key: 'all', label: 'Empresas y órganos' }] : []),
  ]

  const comboProps = contracts ? {} : {
    role: 'combobox', autoComplete: 'off',
    'aria-expanded': lk.expanded, 'aria-controls': listId, 'aria-autocomplete': 'list',
    'aria-activedescendant': lk.expanded && lk.active >= 0 ? optId(lk.active) : undefined,
    'aria-describedby': `${uid}-hint`,
    onKeyDown: lk.key, onBlur: () => setTimeout(() => lk.setOpen(false), 150),
  }

  return (
    <div className="ss osearch">
      {chips.length > 0 && (
        <div className="osearch-scopes" role="group" aria-label="Buscar en">
          {chips.map((s) => (
            s.key === 'all'
              ? <button key={s.key} type="button" className="osearch-scope both" onClick={(e) => pick(s.key, e)}>
                  <Building2 size={14} aria-hidden="true" style={{ color: C_COMPANY }} />
                  <Landmark size={14} aria-hidden="true" style={{ color: C_AUTHORITY }} />
                  <span><span style={{ color: C_COMPANY }}>Empresas</span> y <span style={{ color: C_AUTHORITY }}>órganos</span></span>
                </button>
              : <button key={s.key} type="button" className="osearch-scope" style={{ '--k': s.key === 'contract' ? C_CONTRACT : KIND[s.key].color }}
                  onClick={(e) => pick(s.key, e)}>
                  <s.Icon size={14} aria-hidden="true" /> {s.label}
                </button>
          ))}
        </div>
      )}
      <div className="ss-row">
        <form className="ss-bar osearch-bar" role="search" onSubmit={(e) => {
          e.preventDefault()
          if (contracts) onSearch?.(text)
          else lk.choose(lk.results[Math.max(0, lk.active)])
        }}>
          {!org && <Search size={16} className="ss-icon" aria-hidden="true" />}
          <input id={`${uid}-input`} ref={input} type="search" autoFocus={autoFocus} {...comboProps}
            aria-label={contracts ? 'Buscar licitaciones' : org ? `${ORG_LABEL} (solo ${org.label.toLowerCase()})` : ORG_LABEL}
            value={contracts ? text : lk.q}
            placeholder={contracts ? contractPlaceholder(suggestions) : org ? org.placeholder : 'Empresa u órgano: nombre o NIF…'}
            onChange={(e) => (contracts ? setText(e.target.value) : lk.setQ(e.target.value))} />
          {!contracts && lk.st.status === 'loading' && <LoaderCircle size={16} className="spinner" aria-hidden="true" />}
          {(contracts ? text : lk.q) && (
            <button type="button" className="ss-x" aria-label="Borrar" onClick={() => {
              if (contracts) { setText(''); onSearch?.('') } else lk.setQ('')
              input.current?.focus()
            }}><X size={16} /></button>
          )}
          <button ref={btn} type="submit" className="ss-go" disabled={contracts ? busy : !lk.results.length}
            style={org ? { '--k': KIND[org.key].color } : !contracts ? { background: BOTH, borderColor: 'transparent' } : undefined}>
            {org ? <><org.Icon size={15} aria-hidden="true" /> {org.label}</>
              : contracts ? <><FileText size={15} aria-hidden="true" /> Licitaciones</>
              : <><Building2 size={15} aria-hidden="true" /><Landmark size={15} aria-hidden="true" /> Empresas y órganos</>}
          </button>
          {!contracts && lk.expanded && <Suggestions lk={lk} listId={listId} optId={optId} />}
        </form>
        {children}
      </div>
      {!contracts && <>
        <span id={`${uid}-hint`} className="sr-only">Escribe al menos dos letras; flechas para recorrer, Intro para añadirla a la red.</span>
        <span className="sr-only" role="status" aria-live="polite">{lk.announce}</span>
      </>}
    </div>
  )
}
