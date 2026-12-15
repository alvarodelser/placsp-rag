import { useState } from 'react'
import { activeFilterList, groupMonths, groupColor, groupName, groupJoin, freshnessLabel, CRITERION_LABELS, notApplicable, applyNote, naShort } from '../filters.js'
import { GROUPS_BY_FIELD } from '../facetGroups.js'
import cpvMap from '../codelists/cpv.json'
import nutsMap from '../codelists/nuts.json'
import statusMap from '../codelists/status.json'
import { X, Plus, History } from '../icons.js'

// Grouped facets (result, contract_type, procedure) are labelled by their
// group, not by per-code codelists — see facetGroups.js.
const MAPS = { cpv: cpvMap, nuts: nutsMap, status: statusMap }

export const CAT_ORDER = ['status', 'cpv', 'nuts', 'authority', 'company', 'contract_type', 'procedure', 'result', 'pub', 'award', 'deadline', 'budget', 'cypher']

export function labelFor({ field, value, label }) {
  if (label != null) return label
  const m = MAPS[field]
  if (m) return m[value] || value
  return value
}

const LIMIT = 3

// A criterion that does not apply in this view (filters.notApplicable) is shown greyed, «no aplica en …»,
// with the reason as its tooltip: it is kept, and applies again in the other view. `note` is how one that
// applies is applied differently here (a flexible criterion is strict in the network).
function CategoryGroup({ field, items, penalty, onRemove, label, na, note, view }) {
  const [expanded, setExpanded] = useState(false)
  const visible = expanded ? items : items.slice(0, LIMIT)
  const extra = items.length - LIMIT
  const soft = penalty != null

  return (
    <div className={`af-group${na ? ' na' : ''}`} title={na || undefined}>
      <span className="af-cat">
        {label || CRITERION_LABELS[field]}
        {soft && !na && <span className="af-soft" title={note || `Flexible: si no se cumple, la puntuación baja un ${Math.round(penalty * 100)}%`}>
          ≈ {note ? 'obligatorio aquí' : `−${Math.round(penalty * 100)}%`}{note && <span className="sr-only"> {note}</span>}</span>}
        {!soft && note && <span className="af-note" title={note}>ⓘ<span className="sr-only"> {note}</span></span>}
        {na && <span className="af-na">{naShort(view)}</span>}
      </span>
      <div className="af-items">
        {visible.map((e) => (
          <span className={`af-chip${soft ? ' soft' : ''}`} key={`${e.field}:${e.value}`}>
            {labelFor(e)}
            <button type="button" aria-label="Quitar" onClick={() => onRemove(e.field, e.value)}><X size={12} /></button>
          </span>
        ))}
        {!expanded && extra > 0 && (
          <button type="button" className="af-more" onClick={() => setExpanded(true)}>{extra} más…</button>
        )}
        {expanded && extra > 0 && (
          <button type="button" className="af-more" onClick={() => setExpanded(false)}>Menos</button>
        )}
      </div>
    </div>
  )
}

export function groupItems(group) {
  const out = {}
  for (const e of activeFilterList(group)) {
    if (GROUPS_BY_FIELD[e.field]) continue // grouped facets collapsed below
    ;(out[e.field] ||= []).push(e)
  }
  // Collapse grouped facets: one chip per group that has any code selected;
  // its value is the whole code set, so removing it clears all of them.
  for (const field of Object.keys(GROUPS_BY_FIELD)) {
    const sel = group[field] || []
    if (sel.length === 0) continue
    const items = GROUPS_BY_FIELD[field]
      .filter((g) => g.codes.some((c) => sel.includes(c)))
      .map((g) => ({ field, value: g.codes, label: g.label }))
    if (items.length) out[field] = items
  }
  return out
}

/**
 * The filters in force, as the user should read them: one coloured block per filtro, joined by
 * "o"; flexible criteria marked ≈ with their penalty; then the freshness limit, common to all of
 * them, as one more block in the same style.
 */
export default function ActiveFilters({
  state, onRemove, onEditGroup = () => {}, onRemoveGroup = () => {}, onAddGroup = () => {},
  onFreshness = () => {}, onClearFreshness = () => {}, mode = 'search',
}) {
  const graph = mode === 'graph'
  const view = graph ? 'graph' : 'search'
  const freshNa = notApplicable(view, 'updated')
  const multi = state.groups.length > 1
  const m = groupMonths(state.groups.find((g) => !g.negate), state)  // the network's own screen; the search shows FilterTally
  // No criteria at all: no empty "Sin criterios" box on the search page, just the button.
  const noFilters = state.groups.every((g) => activeFilterList(g).length === 0)
  const shown = !graph && noFilters ? [] : state.groups
  return (
    <div className="active-filters">
      <div className="af-conds">
        {shown.map((g, gi) => {
          const items = groupItems(g)
          const cats = CAT_ORDER.filter((c) => items[c]?.length > 0)
          return (
            <div key={gi} className="af-condwrap">
              {groupJoin(g, gi) && <span className="af-or">{groupJoin(g, gi)}</span>}
              <div className={`af-cond${g.negate ? ' neg' : ''}`} style={{ '--g': groupColor(gi, state.groups) }}>
                {(multi || g.negate) && (
                  <div className="af-cond-head">
                    <button type="button" className="af-cond-name" onClick={() => onEditGroup(gi)}
                      title="Editar este filtro">{g.negate && '− '}{groupName(gi)}{g.negate && ' (excluye)'}</button>
                    <button type="button" className="af-cond-del" aria-label={`Quitar ${groupName(gi)}`}
                      onClick={() => onRemoveGroup(gi)}><X size={12} /></button>
                  </div>
                )}
                {cats.length === 0 && (
                  <button type="button" className="af-empty" onClick={() => onEditGroup(gi)}>
                    {graph ? 'Sin filtros: la red muestra todos los contratos' : 'Sin criterios: incluye todos los contratos'}
                  </button>
                )}
                {cats.map((cat) => (
                  <CategoryGroup key={cat} field={cat} items={items[cat]} penalty={g.negate ? undefined : g.soft?.[cat]} view={view}
                    na={notApplicable(view, cat, g)} note={applyNote(view, cat, g)}
                    onRemove={(field, value) => onRemove(gi, field, value)} />
                ))}
              </div>
            </div>
          )
        })}
        {graph && m > 0 && (
          <div className="af-cond af-fresh-block">
            <div className="af-group na" title={freshNa}>
              <span className="af-cat"><History size={12} /> Última actualización <span className="af-na">{naShort(view)}</span></span>
              <div className="af-items"><span className="af-chip">{m === 1 ? 'Último mes' : `Últimos ${freshnessLabel(m)}`}</span></div>
            </div>
          </div>
        )}
        {!graph && <>
        <button type="button" className="af-add" onClick={onAddGroup}
          title={noFilters ? 'Filtra los contratos por categoría, lugar, estado, importe…'
            : 'Busca también los contratos que cumplan otro conjunto de criterios'}>
          <Plus size={13} /> {noFilters ? 'Filtrar' : 'Otro filtro'}
        </button>
        <div className="af-cond af-fresh-block">
          <div className="af-group">
            <span className="af-cat"><History size={12} /> Última actualización</span>
            <div className="af-items">
              <span className="af-chip">
                <button type="button" className="af-chip-label" onClick={onFreshness}
                  title="Última modificación del expediente en PLACSP">
                  {m ? (m === 1 ? 'Último mes' : `Últimos ${freshnessLabel(m)}`) : 'Sin límite'}
                </button>
                {m > 0 && (
                  <button type="button" aria-label="Quitar límite de actualización" onClick={onClearFreshness}>
                    <X size={12} /></button>
                )}
              </span>
            </div>
          </div>
        </div>
        </>}
      </div>
    </div>
  )
}
