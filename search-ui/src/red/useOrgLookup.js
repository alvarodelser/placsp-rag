// search-ui/src/red/useOrgLookup.js — suggestions of companies and authorities as the reader types, for
// the comboboxes that pick them (OrgPicker in the filters, the buscador's SearchBar on companies and authorities): debounced,
// cancelled when the text changes, with ↑/↓/Enter/Esc and the words a screen reader announces.
import { useEffect, useState } from 'react'
import { lookup } from './redApi.js'

const DEBOUNCE_MS = 220

export default function useOrgLookup({ kind = 'all', exclude = new Set(), onChoose }) {
  const [q, setQ] = useState('')
  const [st, setSt] = useState({ status: 'idle', results: [] })
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)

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

  const results = st.results.filter((r) => !exclude.has(`${r.kind}:${r.id}`))
  const expanded = open && q.trim().length >= 2 && st.status !== 'idle'

  function choose(r) {
    if (!r) return
    onChoose?.(r)
    setQ(''); setOpen(false); setActive(-1)
  }
  // Keys the combobox handles; returns true when it used the key.
  function key(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((i) => Math.min(results.length - 1, i + 1)); return true }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); return true }
    if (e.key === 'Enter' && open && results[active]) { e.preventDefault(); choose(results[active]); return true }
    if (e.key === 'Escape') { e.preventDefault(); if (open) setOpen(false); else setQ(''); return true }
    return false
  }

  const what = kind === 'company' ? 'empresas' : kind === 'authority' ? 'órganos' : 'organizaciones'
  const announce = st.status === 'loading' ? 'Buscando…'
    : st.status === 'error' ? `Error: ${st.message}`
    : st.status === 'done' ? (results.length ? `${results.length} ${what} encontradas` : 'Ninguna coincidencia') : ''

  return { q, setQ: (v) => { setQ(v); setOpen(true) }, st, results, open, setOpen, active, setActive, expanded, choose, key, what, announce }
}

// The line under a suggestion's name.
export function orgFacts(r) {
  if (r.kind === 'authority') return `${r.contracts} contrato${r.contracts === 1 ? '' : 's'}`
  return [`${r.lots_won} lote${r.lots_won === 1 ? '' : 's'} adjudicado${r.lots_won === 1 ? '' : 's'}`,
    r.bids ? `${r.bids} oferta${r.bids === 1 ? '' : 's'}` : null].filter(Boolean).join(' · ')
}
