// The criteria of a saved search, read-only: terms, then one block per condición.
import { groupItems, labelFor, CAT_ORDER } from '../ActiveFilters.jsx'
import { groupColor, groupJoin, freshnessLabel, CRITERION_LABELS } from '../../filters.js'

const TARGET_LABEL = { all: '', company: 'empresa: ', authority: 'órgano: ' }
const MAX_CHIPS = 4

export default function SearchSummary({ state }) {
  const filters = state?.filters || { groups: [] }
  const terms = (state?.terms || []).filter((t) => t.text?.trim())
  return (
    <div className="ss">
      {terms.length > 0 && (
        <div className="ss-row">
          <span className="ss-cat">Términos</span>
          {terms.map((t, i) => <span className="ss-chip term" key={i}>{TARGET_LABEL[t.target] || ''}{t.text}</span>)}
        </div>
      )}
      {filters.groups.map((g, gi) => {
        const items = groupItems(g)
        const cats = CAT_ORDER.filter((c) => items[c]?.length)
        if (!cats.length) return null
        return (
          <div className={`ss-cond${g.negate ? ' neg' : ''}`} key={gi} style={{ '--g': groupColor(gi) }}>
            {groupJoin(g, gi) && <span className="ss-or">{groupJoin(g, gi)}</span>}
            {cats.map((cat) => (
              <div className="ss-row" key={cat}>
                <span className="ss-cat">{CRITERION_LABELS[cat]}</span>
                {items[cat].slice(0, MAX_CHIPS).map((e) => (
                  <span className={`ss-chip${g.soft?.[cat] != null ? ' soft' : ''}`} key={String(e.value)}>{labelFor(e)}</span>
                ))}
                {items[cat].length > MAX_CHIPS && <span className="ss-more">+{items[cat].length - MAX_CHIPS}</span>}
              </div>
            ))}
          </div>
        )
      })}
      {filters.updated_months > 0 && (
        <div className="ss-row"><span className="ss-cat">Actualizados</span>
          <span className="ss-chip">últimos {freshnessLabel(filters.updated_months)}</span></div>
      )}
    </div>
  )
}
