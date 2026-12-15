// search-ui/src/components/tender/Criteria.jsx — the award criteria, the same in the pilot and on the
// licitación page: grouped by how they are scored (judgement, then formulas), each with its weight in
// the total; the bar and the rows light each other up on hover. A page can wrap a criterion's name
// (`wrapName`: where it was found), add an action to its row (`action`) and a row under it (`below`),
// and put something over the table (`headExtra` beside the title, `before` above the bar).
import { Fragment, useState } from 'react'
import { fmtNum } from './codes.jsx'

const CRIT_GROUP = { JUDGEMENT: 'Evaluables mediante juicio de valor', FORMULA: 'Evaluables mediante fórmulas', OTHER: 'Sin tipo' }
export const CRIT_ORDER = ['JUDGEMENT', 'FORMULA', 'OTHER']
const CRIT_COLOR = { JUDGEMENT: '#b4637a', FORMULA: '#6d5bd0' }
export const kindOf = (c) => (CRIT_GROUP[c.subtype] && c.subtype !== 'OTHER' ? c.subtype : 'OTHER')
export const sortCriteria = (cs) => [...cs].sort((x, y) => CRIT_ORDER.indexOf(kindOf(x)) - CRIT_ORDER.indexOf(kindOf(y)))

// `cs`: [{name, description?, points?, subtype?: JUDGEMENT | FORMULA, note?, warn?}], already sorted.
export default function Criteria({ cs, title = 'Criterios de adjudicación', headExtra, before, wrapName, action, below }) {
  const [hot, setHot] = useState(null)
  if (!cs.length) return null
  const total = cs.reduce((n, c) => n + (Number(c.points) || 0), 0)
  const pct = (p) => (total ? (100 * (Number(p) || 0)) / total : 0)
  const groups = CRIT_ORDER.map((kind) => ({ kind, items: cs.map((c, k) => ({ c, k })).filter(({ c }) => kindOf(c) === kind) }))
    .filter((g) => g.items.length)
  const color = (c) => CRIT_COLOR[c.subtype] || '#94a3b8'
  const one = groups.length === 1 && groups[0].kind === 'OTHER'          // no kinds: no group rows
  return (
    <section className="tv-card">
      <div className="cr-head">
        <h3>{title}{total > 0 && <span className="muted"> · {fmtNum(total)} puntos</span>}</h3>
        {headExtra}
      </div>
      {before}
      {total > 0 && (
        <div className={`cr-bar ${hot != null ? 'has-hot' : ''}`} role="img" aria-label="Peso de cada criterio" onMouseLeave={() => setHot(null)}>
          {cs.map((c, k) => (Number(c.points) ? (
            <span key={k} className={hot === k ? 'hot' : ''} onMouseEnter={() => setHot(k)}
              style={{ width: `${pct(c.points)}%`, background: color(c) }}
              title={`${c.name}: ${fmtNum(c.points)} puntos (${fmtNum(pct(c.points))} %)`} />
          ) : null))}
        </div>
      )}
      <table className="ptable cr-table">
        <thead><tr><th>Criterio</th><th className="num">Puntos</th><th>Peso</th>{action && <th />}</tr></thead>
        {groups.map((g) => {
          const pts = g.items.reduce((n, { c }) => n + (Number(c.points) || 0), 0)
          return (
            <tbody key={g.kind}>
              {!one && (
                <tr className="cr-group"><td colSpan={action ? 4 : 3}>
                  <i style={{ background: CRIT_COLOR[g.kind] || '#94a3b8' }} />{CRIT_GROUP[g.kind]}
                  <span className="muted"> · {fmtNum(pts)} puntos{total ? ` (${fmtNum(pct(pts))} %)` : ''}</span>
                </td></tr>
              )}
              {g.items.map(({ c, k }) => {
                const name = (
                  <div className="cr-cell">
                    <span className="cr-name">{c.name}</span>
                    {c.description && <span className="cr-desc">{c.description}</span>}
                    {c.note && <span className="cr-raw">{c.note}</span>}
                    {c.warn && <span className="small warn-text">{c.warn}</span>}
                  </div>
                )
                const extra = below?.(c, k)
                return (
                  <Fragment key={k}>
                    <tr className={`cr-row ${hot === k ? 'hot' : ''}`} style={{ '--cr': color(c) }} onMouseEnter={() => setHot(k)} onMouseLeave={() => setHot(null)}>
                      <td>{wrapName ? wrapName(c, name) : name}</td>
                      <td className="num cr-pts">{c.points != null ? fmtNum(c.points) : '—'}</td>
                      <td className="cr-w">{Number(c.points) ? <><span className="cr-wbar"><i style={{ width: `${pct(c.points)}%`, background: color(c) }} /></span> {fmtNum(pct(c.points))} %</> : null}</td>
                      {action && <td>{action(c, k)}</td>}
                    </tr>
                    {extra && <tr className="cr-fx"><td colSpan={action ? 4 : 3}>{extra}</td></tr>}
                  </Fragment>
                )
              })}
            </tbody>
          )
        })}
      </table>
    </section>
  )
}
