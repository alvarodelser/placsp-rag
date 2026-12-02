// search-ui/src/red/OrgPicker.jsx — find a company or a contracting authority by name or NIF.
// An ARIA 1.2 combobox: type, move with ↑/↓, choose with Enter, close with Esc; the count of
// suggestions is announced. Two uses:
//   single: <OrgPicker onPick={(org) => …} />                 (the explorer's search box)
//   multi:  <OrgPicker value={[{kind, id, name}]} onChange={…} kind="company" />   (a filter: chosen ones are chips)
import { useEffect, useId, useRef, useState } from 'react'
import { lookup } from './redApi.js'
import { KIND } from './model.js'
import { X, LoaderCircle } from '../icons.js'
import './red.css'

const DEBOUNCE_MS = 220

export default function OrgPicker({ kind = 'all', value, onChange, onPick, label, placeholder, autoFocus = false }) {
  const multi = Array.isArray(value)
  const [q, setQ] = useState('')
  const [st, setSt] = useState({ status: 'idle', results: [] })
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const uid = useId()
  const input = useRef(null)

  useEffect(() => {
    const text = q.trim()
    if (text.length < 2) { setSt({ status: 'idle', results: [] }); return }
    const ctl = new AbortController()
    const t = setTimeout(() => {
      setSt((s) => ({ ...s, status: 'loading' }))
      lookup(text, kind, ctl.signal)
        .then((d) => { setSt({ status: 'done', results: d.results }); setActive(d.results.length ? 0 : -1); setOpen(true) })
        .catch((e) => { if (e.name !== 'AbortError') setSt({ status: 'error', results: [], message: e.message }) })
    }, DEBOUNCE_MS)
    return () => { clearTimeout(t); ctl.abort() }
  }, [q, kind])

  const chosen = new Set((value || []).map((v) => `${v.kind}:${v.id}`))
  const results = st.results.filter((r) => !chosen.has(`${r.kind}:${r.id}`))

  function choose(r) {
    if (!r) return
    if (multi) onChange?.([...value, { kind: r.kind, id: r.id, name: r.name }])
    onPick?.(r)
    setQ(''); setOpen(false); setActive(-1)
    input.current?.focus()
  }
  function key(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((i) => Math.min(results.length - 1, i + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(0, i - 1)) }
    else if (e.key === 'Enter') { if (open && results[active]) { e.preventDefault(); choose(results[active]) } }
    else if (e.key === 'Escape') { if (open) { e.preventDefault(); setOpen(false) } else setQ('') }
    else if (e.key === 'Backspace' && !q && multi && value.length) onChange?.(value.slice(0, -1))
  }

  const listId = `${uid}-list`, optId = (i) => `${uid}-opt-${i}`
  const expanded = open && q.trim().length >= 2 && st.status !== 'idle'
  const what = kind === 'company' ? 'empresas' : kind === 'authority' ? 'órganos' : 'organizaciones'
  const announce = st.status === 'loading' ? 'Buscando…'
    : st.status === 'error' ? `Error: ${st.message}`
    : st.status === 'done' ? (results.length ? `${results.length} ${what} encontradas` : `Ninguna coincidencia`) : ''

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
          aria-expanded={expanded} aria-controls={listId} aria-autocomplete="list"
          aria-activedescendant={expanded && active >= 0 ? optId(active) : undefined}
          aria-describedby={`${uid}-hint`}
          value={q} placeholder={placeholder || 'Nombre o NIF…'}
          onChange={(e) => { setQ(e.target.value); setOpen(true) }}
          onKeyDown={key} onBlur={() => setTimeout(() => setOpen(false), 150)} />
        {st.status === 'loading' && <LoaderCircle size={16} className="spinner" aria-hidden="true" />}
      </div>
      <span id={`${uid}-hint`} className="sr-only">Escribe al menos dos letras; flechas para recorrer, Intro para elegir.</span>
      <span className="sr-only" role="status" aria-live="polite">{announce}</span>
      {expanded && (
        <ul id={listId} role="listbox" className="orgpick-list" aria-label={`Sugerencias de ${what}`}>
          {st.status === 'error' && <li className="orgpick-empty" role="presentation">No se pudo buscar: {st.message}</li>}
          {st.status === 'done' && !results.length && <li className="orgpick-empty" role="presentation">Ninguna coincidencia</li>}
          {results.map((r, i) => (
            <li key={`${r.kind}:${r.id}`} id={optId(i)} role="option" aria-selected={i === active}
              className={`orgpick-opt ${i === active ? 'on' : ''}`}
              onMouseDown={(e) => { e.preventDefault(); choose(r) }} onMouseEnter={() => setActive(i)}>
              <span className="orgpick-kind"><i className={`kind-mark k-${r.kind}`} aria-hidden="true" />{KIND[r.kind].es}</span>
              <span className="orgpick-name">{r.name}</span>
              <span className="orgpick-meta">{r.id} · {facts(r)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function facts(r) {
  if (r.kind === 'authority') return `${r.contracts} contrato${r.contracts === 1 ? '' : 's'}`
  return [`${r.lots_won} lote${r.lots_won === 1 ? '' : 's'} adjudicado${r.lots_won === 1 ? '' : 's'}`,
    r.bids ? `${r.bids} oferta${r.bids === 1 ? '' : 's'}` : null].filter(Boolean).join(' · ')
}
