// search-ui/src/red/Details.jsx — what the popup says of the selected node beyond what the map draws, in a few
// words: a contract's state, type and amount; an authority's contracts and amount awarded; a company's wins
// and amount won (search-api/graph_api.py `details`). Fetched once per node and kept for the session; the
// node's own facts are shown meanwhile. The rest of the file (lots, tops, CPVs) is for the organization and
// company pages.
import { useEffect, useState } from 'react'
import { money } from '../format.js'
import typeMap from '../codelists/contract_type.json'
import statusMap from '../codelists/status.json'
import { details } from './redApi.js'
import { nf } from './model.js'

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

// The node's facts, at most four: the node's own (`n`) until the file (`d`) is in.
export function keyFacts(n, d) {
  if (n.kind === 'contract') {
    return [
      (d?.expediente || n.expediente) && `Exp. ${d?.expediente || n.expediente}`,
      d && statusMap[d.status_code] && cap(statusMap[d.status_code]),
      d && typeMap[d.contract_type_code],
      (d?.awarded ?? d?.budget_amount ?? n.amount) != null && money(d?.awarded ?? d?.budget_amount ?? n.amount),
      !d && n.date && String(n.date).slice(0, 10),
    ].filter(Boolean).slice(0, 4)
  }
  if (n.kind === 'authority') {
    return [
      d ? `${nf(d.contracts)} ${d.contracts === 1 ? 'contrato' : 'contratos'}` : n.key,
      d?.awarded != null && `${money(d.awarded)} adjudicados`,
      d && period(d),
      (d?.org_top_level || n.org_top_level),
    ].filter(Boolean).slice(0, 4)
  }
  if (n.kind === 'company') {
    return [
      `NIF ${n.key}`,
      (d?.is_ute || n.is_ute) && 'UTE',
      d && `${nf(d.won)} ${d.won === 1 ? 'ganado' : 'ganados'}${d.took_part > d.won ? ` de ${nf(d.took_part)}` : ''}`,
      d?.awarded != null && `${money(d.awarded)} ganados`,
    ].filter(Boolean).slice(0, 4)
  }
  return [n.expediente && `Exp. ${n.expediente}`, n.amount != null && money(n.amount), n.date && String(n.date).slice(0, 10)].filter(Boolean)
}

const period = (d) => {
  const a = year(d.first), b = year(d.last)
  return a && b ? (a === b ? a : `${a}–${b}`) : a || b
}
