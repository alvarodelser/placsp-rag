// search-ui/src/components/tender/Head.jsx — a tender's head, the same in the pilot and on the
// licitación page: a kicker (its channel or type, its expediente), the title (its ids on hover), the
// authority and the money (every figure on hover), and one line for where it stands (state, from
// publication to deadline or award, days left), with the page's actions on its right.
import { money } from '../../format.js'
import Tip from './Tip.jsx'

// `kicker`: the tag; `code`: the expediente; `ids`: [label, value] on hover over the title;
// `authority`: {name, href?, onClick?}; `money`: [label, amount], the first is the headline;
// `period`: see Period; `actions`: on the period line's right; `side`: buttons in a column down the head's
// right edge, as on a search result card (Original, Guardar).
export default function TenderHead({ kicker, code, title, fullName, ids, authority, money: figures, period, actions, side }) {
  const idRows = (ids || []).filter(([, v]) => v)
  const head = (
    <div className="tv-head">
      <div className={`tv-title${idRows.length ? ' hp' : ''}`} tabIndex={idRows.length ? 0 : undefined}>
        {(kicker || code) && <div className="tv-kicker">{kicker && <span className="chip">{kicker}</span>}{code && <span className="mono">{code}</span>}</div>}
        <h2>{title}</h2>
        {fullName && fullName !== title && <div className="tv-fullname">{fullName}</div>}
        {idRows.length > 0 && <div className="hp-card">{idRows.map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}</div>}
      </div>
      <div className="tv-mid">
        {authority?.name && (
          <div className="tv-auth">
            <span className="tv-lbl">Órgano de contratación</span>
            {authority.href ? <a className="tv-auth-name" href={authority.href}>{authority.name}</a>
              : authority.onClick ? <button type="button" className="linkish" onClick={authority.onClick}>{authority.name}</button>
                : <span className="tv-auth-name">{authority.name}</span>}
            {authority.sub && <div className="muted small">{authority.sub}</div>}
          </div>
        )}
        <HeadMoney rows={figures || []} />
      </div>
      <Period {...period} actions={actions} />
    </div>
  )
  if (!side) return head
  return <div className="tv-headwrap">{head}<div className="card-side tv-side">{side}</div></div>
}

// The headline figure, and every figure the record has on hover, each with what it means.
function HeadMoney({ rows }) {
  const xs = rows.filter(([, v]) => v != null)
  if (!xs.length) return null
  return (
    <div className="hp tv-money" tabIndex={0}>
      <b>{money(xs[0][1])}</b>
      {xs.length > 1 && (
        <div className="hp-card right">
          {xs.map(([k, v]) => <div key={k} className="hp-money"><span>{k}</span><b>{money(v)}</b></div>)}
        </div>
      )}
    </div>
  )
}

// Where the tender stands: `label` and `cls` (st-open, st-pending, st-done, st-void) for the dot,
// `title` the raw status on hover, `from` → `to` already written with what each is on hover, and
// `left` (hoy, mañana, en N días) while it is open.
export function Period({ label, cls, title, from, fromTip, to, toTip, left, actions }) {
  if (!label && !from && !to && !actions) return null
  return (
    <div className="tv-period">
      {label && <span className={`status ${cls || ''}`} title={title || undefined}>{label}</span>}
      {(from || to) && (
        <span className="tv-range">
          {from ? <Tip tip={fromTip}>{from}</Tip> : '…'}
          {' '}<span className="muted">→</span>{' '}
          {to ? <Tip tip={toTip}>{to}</Tip> : '…'}
        </span>
      )}
      {left && <span className="dl-open">({left})</span>}
      {actions && <span className="tv-acts">{actions}</span>}
    </div>
  )
}

// hoy, mañana, en N días; null once past.
export function daysLeft(deadline) {
  if (!deadline) return null
  const days = Math.ceil((new Date(`${String(deadline).slice(0, 10)}T23:59:59`) - new Date()) / 86400000)
  if (!(days >= 0)) return null
  return days === 0 ? 'hoy' : days === 1 ? 'mañana' : `en ${days} días`
}
