// search-ui/src/red/Details.jsx — the selected node in full, at the top of the side panel: what the graph
// knows of it beyond what is drawn (search-api/graph_api.py `details`). A contract: its expediente, type,
// procedure, state, amounts, dates, place, CPVs, authority and each lot with its winners. An authority or a
// company: its totals, the organizations it dealt with most and its CPV divisions. Names are buttons that
// add that organization to the network. Fetched once per node (kept for the session), the facts the map
// already has shown meanwhile.
import { useEffect, useState } from 'react'
import { ArrowRight, LoaderCircle } from '../icons.js'
import { money } from '../format.js'
import { shortOrg } from '../pilot/labels.js'
import cpvMap from '../codelists/cpv.json'
import nutsMap from '../codelists/nuts.json'
import typeMap from '../codelists/contract_type.json'
import procMap from '../codelists/procedure.json'
import statusMap from '../codelists/status.json'
import { details } from './redApi.js'
import { nf } from './model.js'

const cache = new Map()
const day = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : null)
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : s)
const cpvName = (c) => (cpvMap[c] || '').replace(/\.$/, '')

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

export default function Details({ n, onOrg }) {
  const st = useDetails(n)
  if (!st) return null
  if (st.status === 'loading') return <p className="red-count rd-wait"><LoaderCircle size={13} className="spinner" aria-hidden="true" /> Cargando la ficha…</p>
  if (st.status === 'error') return <p className="red-count" role="alert">No se pudo cargar la ficha: {st.message}</p>
  const d = st.d
  const org = (kind, id, name, max = 40) => (
    <button type="button" className="linkish rd-org" onClick={() => onOrg({ kind, key: id, name })} title={`Añadir ${name} a la red`}>
      {shortOrg(name, max)}
    </button>
  )
  if (d.kind === 'contract') {
    const nuts = d.nuts.map((c) => nutsMap[c] || c).join(', ')
    return (
      <div className="rd">
        <div className="red-facts">
          {d.expediente && <span>Exp. {d.expediente}</span>}
          {typeMap[d.contract_type_code] && <span>{typeMap[d.contract_type_code]}</span>}
          {procMap[d.procedure_code] && <span>{procMap[d.procedure_code]}</span>}
          {statusMap[d.status_code] && <span>{cap(statusMap[d.status_code])}</span>}
        </div>
        <Facts rows={[
          ['Órgano', d.authority && org('authority', d.authority.id, d.authority.name, 60)],
          ['Presupuesto', d.budget_amount != null && money(d.budget_amount)],
          ['Valor estimado', d.estimated_value != null && d.estimated_value !== d.budget_amount && money(d.estimated_value)],
          ['Adjudicado', d.awarded != null && money(d.awarded)],
          ['Publicación', day(d.publication_date)],
          ['Adjudicación', day(d.award_date)],
          ['Lugar', nuts],
          ['Licitadores', d.n_bidders ? nf(d.n_bidders) : null],
        ]} />
        {d.id && (
          <a className="rd-open" href={`#/licitacion/${encodeURIComponent(d.id)}`}>
            Ver la licitación completa <ArrowRight size={13} />
          </a>
        )}
        {d.cpv.length > 0 && <Cpvs items={d.cpv.map((c) => ({ code: c }))} />}
        {d.lots.length > 1 && (
          <section className="rd-sec" aria-label="Lotes">
            <h4>Lotes <span className="n">{d.lots.length}</span></h4>
            <ol className="rd-lots">
              {d.lots.map((lo) => (
                <li key={lo.key}>
                  <div className="rd-lot-head"><span className="rd-lot-name">{lo.name || lo.key.split(':').pop()}</span>
                    <span className="rf-meta">{[lo.amount != null && money(lo.amount), lo.n_bids && `${nf(lo.n_bids)} ofertas`].filter(Boolean).join(' · ')}</span></div>
                  {lo.winners.length > 0 && <div className="rd-lot-win">{lo.winners.map((w, i) => <span key={w.nif}>{i ? ', ' : ''}{org('company', w.nif, w.name, 34)}</span>)}</div>}
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>
    )
  }
  const tops = d.kind === 'authority' ? d.top_companies : d.top_authorities
  const n0 = d.kind === 'authority' ? d.n_companies : d.n_authorities
  return (
    <div className="rd">
      <Facts rows={d.kind === 'authority' ? [
        ['Identificador', d.id],
        ['Nivel', d.org_top_level],
        ['Contratos', nf(d.contracts)],
        ['Presupuesto', d.budget != null && money(d.budget)],
        ['Adjudicado', d.awarded != null && money(d.awarded)],
        ['Periodo', span(d.first, d.last)],
      ] : [
        ['NIF', d.id],
        ['UTE', d.is_ute ? 'Sí' : null],
        ['Contratos ganados', `${nf(d.won)}${d.lots_won > d.won ? ` (${nf(d.lots_won)} lotes)` : ''}`],
        ['Participaciones', d.took_part ? nf(d.took_part) : null],
        ['Adjudicado', d.awarded != null && money(d.awarded)],
        ['Periodo', span(d.first, d.last)],
      ]} />
      {tops.length > 0 && (
        <section className="rd-sec" aria-label={d.kind === 'authority' ? 'Empresas que más ganaron' : 'Órganos con los que más ganó'}>
          <h4>{d.kind === 'authority' ? 'Empresas que más ganaron' : 'Órganos con los que más ganó'} <span className="n">{nf(n0)}</span></h4>
          <ol className="rd-top">
            {tops.map((t) => (
              <li key={t.id}>{org(d.kind === 'authority' ? 'company' : 'authority', t.id, t.name)}
                <span className="rf-meta">{nf(t.contracts)} {t.contracts === 1 ? 'contrato' : 'contratos'}{t.amount ? ` · ${money(t.amount)}` : ''}</span></li>
            ))}
          </ol>
        </section>
      )}
      {d.cpv.length > 0 && <Cpvs items={d.cpv} divisions />}
    </div>
  )
}

const span = (a, b) => (a && b ? (day(a) === day(b) ? day(a) : `${day(a)} – ${day(b)}`) : day(a || b))

function Facts({ rows }) {
  const shown = rows.filter(([, v]) => v != null && v !== false && v !== '')
  if (!shown.length) return null
  return <dl className="rd-facts">{shown.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
}

function Cpvs({ items, divisions }) {
  return (
    <section className="rd-sec" aria-label="CPV">
      <h4>{divisions ? 'Sectores (CPV)' : 'CPV'}</h4>
      <ul className="rd-cpv">
        {items.slice(0, 6).map((c) => (
          <li key={c.code} title={cpvMap[c.code] || ''}>
            <code>{divisions ? c.code.slice(0, 2) : c.code}</code> {cpvName(c.code)}{c.n ? <span className="n"> · {nf(c.n)}</span> : null}
          </li>
        ))}
        {items.length > 6 && <li className="n">y {items.length - 6} más</li>}
      </ul>
    </section>
  )
}
