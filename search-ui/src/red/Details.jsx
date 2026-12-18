// search-ui/src/red/Details.jsx — what the popup says of the selected node beyond what the map draws, in one
// line: a contract's state, amount and expediente; an authority's contracts, amount awarded and years; a
// company's wins and amount won (search-api/graph_api.py `details`). Fetched once per node and kept for the session; the
// node's own facts are shown meanwhile. The rest of the file (lots, tops, CPVs) is for the organization and
// company pages.
import { useEffect, useState } from 'react'
import { money } from '../format.js'
import statusMap from '../codelists/status.json'
import { details } from './redApi.js'
import { ENCARGO, nf } from './model.js'

const cache = new Map()
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : s)
const year = (d) => (d ? String(d).slice(0, 4) : null)

export function useDetails(n) {
  const k = n && ['contract', 'authority', 'company'].includes(n.kind) ? `${n.kind}:${n.key}` : null
  const [state, setState] = useState(() => (k && cache.has(k) ? { status: 'done', d: cache.get(k) } : null))
  useEffect(() => {
    if (!k) { setState(null); return undefined }
    if (cache.has(k)) { setState({ status: 'done', d: cache.get(k) }); return undefined }
    const ctl = new AbortController()
    setState({ status: 'loading' })
    details(n.kind, n.key, ctl.signal)
      .then((d) => { if (d) cache.set(k, d); setState(d ? { status: 'done', d } : null) })
      .catch((e) => { if (e.name !== 'AbortError') setState({ status: 'error', message: e.message }) })
    return () => ctl.abort()
  }, [k]) // eslint-disable-line react-hooks/exhaustive-deps
  return state
}

// The node in one line, three facts at most: the node's own (`n`) until the file (`d`) is in.
export function keyFacts(n, d) {
  const parts = n.kind === 'contract' ? [
    n.channel === ENCARGO && 'Encargo a medio propio',
    d && statusMap[d.status_code] && cap(statusMap[d.status_code]),
    (d?.awarded ?? d?.budget_amount ?? n.amount) != null && money(d?.awarded ?? d?.budget_amount ?? n.amount),
    (d?.expediente || n.expediente) && `Exp. ${d?.expediente || n.expediente}`,
  ] : n.kind === 'authority' ? [
    d && `${nf(d.contracts)} ${d.contracts === 1 ? 'contrato' : 'contratos'}`,
    n.units > 0 && `${nf(n.units)} unidad${n.units === 1 ? '' : 'es'} más con su NIF`,
    d?.awarded != null && money(d.awarded),
    d && period(d),
  ] : n.kind === 'company' ? [
    (d?.is_ute || n.is_ute) && 'UTE',
    d && `${nf(d.won)} ${d.won === 1 ? 'ganado' : 'ganados'}${d.took_part > d.won ? ` de ${nf(d.took_part)}` : ''}`,
    d?.awarded != null && money(d.awarded),
  ] : [n.amount != null && money(n.amount), n.date && String(n.date).slice(0, 10)]
  return parts.filter(Boolean).slice(0, 3).join(' · ')
}

// What the public registers (DIR3, INVENTE) say of it, in one line: the kind of body and its official
// name when it differs; an empresa that is a public entity. From the node (the structure view carries it)
// or the file (`d.register`).
export function registerLine(n, d) {
  const r = d?.register || n
  if (n.kind === 'authority') {
    const off = r.official_name && r.official_name.toLowerCase() !== (n.name || '').toLowerCase() ? r.official_name : null
    return [r.entity_type || r.level, off && `«${off}»`].filter(Boolean).join(' · ') || null
  }
  if (n.kind === 'company' && r.invente) return 'Entidad del sector público (INVENTE)'
  return null
}

const period = (d) => {
  const a = year(d.first), b = year(d.last)
  return a && b ? (a === b ? a : `${a}–${b}`) : a || b
}
