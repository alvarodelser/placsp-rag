import { useState, useEffect, useRef } from 'react'
import {
  budgetDist, datesDist, locationDist, updatedDist,
  statusDist, resultDist, typeDist, procedureDist,
} from '../api.js'
import CpvMiller from './CpvMiller.jsx'
import SpainMap from './SpainMap.jsx'
import DensitySlider from './DensitySlider.jsx'
import DateRange from './DateRange.jsx'
import OrgPicker from '../red/OrgPicker.jsx'
import OrgListPicker from '../red/OrgListPicker.jsx'
import CypherConditions from '../red/CypherConditions.jsx'
import StatusDiagram from './StatusLifecycle.jsx'
import GroupedFacet from './GroupedFacet.jsx'
import ProcedureAxis from './ProcedureAxis.jsx'
import ConfirmDialog from './ConfirmDialog.jsx'
import {
  budgetToPos, posToBudget, presetRange, presetDeadlineRange, groupParams, monthSpan,
  PUB_PRESETS, DEADLINE_PRESETS, OPEN_STATUSES, isOpenOnly, EMPTY_GROUP, CRITERION_LABELS,
  DEFAULT_PENALTY, hasCriterion, activeFilterList, groupColor, groupName, orderGroups, UPDATED_PRESETS,
  freshnessLabel, COMPANY_ROLES, criteriaOf, conditionsOf, groupMonths, notApplicable, applyNote, VIEW_NAMES,
  shownIn, statusConflict, statusFix, statusNames, STATUS_RULES, DEFAULT_UPDATED_MONTHS,
} from '../filters.js'
import { money } from '../format.js'
import {
  Layers, MapPin, Landmark, Calendar, Hourglass, Euro, ListChecks, FileSignature, Hammer, X, Trophy, Check, Plus, History,
  Building2, Braces, Gavel, Ban,
} from '../icons.js'
import { RESULT_GROUPS, TYPE_GROUPS, PROC_GROUPS } from '../facetGroups.js'

// Criterion tabs (ids are filters.js CRITERIA keys) — they edit the active filtro. The tender search (mode
// "search") and the contracting network (mode "graph", red/GraphFilters) each keep their own filter, and a
// view shows only the tabs that mean something in it (filters.shownIn): the network has no Estado,
// Resultado, Presentación or Última actualización; licitaciones no Avanzado (Cypher). In licitaciones, the
// tabs that depend on Estado (filters.STATUS_RULES) are greyed while Estado rules them out: clicking one
// offers to change Estado; changing Estado so that it rules out a criterion already set asks first.
const CATS = [
  { id: 'status',        label: 'Estado',        Icon: ListChecks },
  { id: 'budget',        label: 'Presupuesto',   Icon: Euro },
  { id: 'cpv',           label: 'CPV',           Icon: Layers },
  { id: 'pub',           label: 'Publicación',   Icon: Calendar },
  { id: 'deadline',      label: 'Presentación',  Icon: Hourglass },
  { id: 'updated',       label: 'Última actualización', Icon: History },
  { id: 'award',         label: 'Adjudicación',  Icon: Gavel },
  { id: 'authority',     label: 'Órgano de contratación', Icon: Landmark },
  { id: 'nuts',          label: 'Ubicación',     Icon: MapPin },
  { id: 'result',        label: 'Resultado',     Icon: Trophy },
  { id: 'company',       label: 'Empresa',       Icon: Building2 },
  { id: 'contract_type', label: 'Tipo',          Icon: FileSignature },
  { id: 'procedure',     label: 'Procedimiento', Icon: Hammer },
  { id: 'cypher',        label: 'Avanzado',      Icon: Braces },
]

// A criterion the reader has set (the default freshness limit is not theirs: it goes without asking).
function isSet(id, g) {
  if (id === 'updated') return (g.updated_months ?? DEFAULT_UPDATED_MONTHS) !== DEFAULT_UPDATED_MONTHS && g.updated_months > 0
  return hasCriterion(g, id)
}
/** The criteria already set in `g` that Estado `next` would turn off. */
function turnedOff(g, next) {
  return Object.keys(STATUS_RULES).filter((k) => isSet(k, g) && !statusConflict(k, g.status) && statusConflict(k, next))
}

function catCount(id, g) {
  if (['cpv', 'nuts', 'status', 'result', 'contract_type', 'procedure', 'authority', 'company'].includes(id)) return (g[id] || []).length
  if (id === 'cypher') return (g.cypher || []).filter((c) => c.where?.trim()).length
  return hasCriterion(g, id) ? 1 : 0
}

/** «Estado», «Estado y CPV», «Estado, CPV y Órgano». */
export function listCriteria(fields) {
  const names = fields.map((f) => CRITERION_LABELS[f] || f)
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`
}

function fmtTotal(n) {
  if (n == null) return null
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k`
  return n.toLocaleString('es-ES')
}

// Fixed timelines, so the slider never rescales when the counts arrive or other filters change.
const PUB_MONTHS = monthSpan(-5, 6)              // the last six months, to the day
const DEADLINE_MONTHS = monthSpan(0, 6)         // the next six months, to the day
const AWARD_MONTHS = monthSpan(-71, 72)          // awards of the last six years (and the network's publications)

const monthCounts = (series) => Object.fromEntries((series || []).map((s) => [s.month, s.count]))

const BUDGET_TICKS = [
  { pos: budgetToPos(10_000),     label: '10k' },
  { pos: budgetToPos(100_000),    label: '100k' },
  { pos: budgetToPos(1_000_000),  label: '1M' },
  { pos: budgetToPos(10_000_000), label: '10M' },
]

// Counts already fetched, per endpoint and filter state: going back to a state shows them at once.
const tabCache = new Map()
const TAB_CACHE_MAX = 200
function remember(cacheKey, data) {
  tabCache.delete(cacheKey)
  tabCache.set(cacheKey, data)
  if (tabCache.size > TAB_CACHE_MAX) tabCache.delete(tabCache.keys().next().value)
}

// The params each tab's endpoint leaves out of its own counts (so the whole range stays visible).
// They are dropped before fetching: moving a tab's own filter never refetches its counts.
const TAB_IGNORES = {
  nuts: ['nuts'], status: ['status'], result: ['result'], contract_type: ['contract_type'],
  procedure: ['procedure'], budget: ['budget_min', 'budget_max'],
  'pub+deadline': ['pub_from', 'pub_to', 'deadline_from', 'deadline_to'], updated: ['updated_from'],
}
const without = (params, keys = []) =>
  Object.fromEntries(Object.entries(params).filter(([k]) => !keys.includes(k)))

function useLazyTab(active, tabId, allParams, fetcher, enabled = true) {
  const tabIds = Array.isArray(tabId) ? tabId : [tabId]
  const params = without(allParams, TAB_IGNORES[tabIds.join('+')])
  const [data, setData]       = useState(null)
  const [loading, setLoading] = useState(false)
  const keyRef = useRef(null)
  const key = JSON.stringify(params)
  useEffect(() => {
    if (!enabled || !tabIds.includes(active)) return
    if (key === keyRef.current) return
    const cacheKey = `${tabIds.join('+')}|${key}`
    if (tabCache.has(cacheKey)) {
      setData(tabCache.get(cacheKey)); keyRef.current = key; setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    fetcher(params)
      .then(d  => { remember(cacheKey, d); if (!cancelled) { setData(d); keyRef.current = key } })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [active, key]) // eslint-disable-line react-hooks/exhaustive-deps
  return { data, loading }
}

/**
 * Flexible for one criterion of the active condición: a small button in the bottom-right corner of the
 * view, shown once the criterion has values. One click makes it flexible and opens the penalty slider.
 */
function Strictness({ id, group, onSoft }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e) => { if (!rootRef.current?.contains(e.target)) setOpen(false) }
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open])
  useEffect(() => setOpen(false), [id])

  const label = CRITERION_LABELS[id]
  if (!hasCriterion(group, id)) return null
  const pen = group.soft?.[id]
  const flexible = pen != null
  const pct = Math.round((pen ?? DEFAULT_PENALTY) * 100)
  const click = () => {
    if (!flexible) { onSoft(id, DEFAULT_PENALTY); setOpen(true) } else setOpen(!open)
  }
  return (
    <div className="strict-corner" ref={rootRef}>
      {open && flexible && (
        <div className="strict-pop" role="dialog" aria-label={`Penalización de ${label}`}>
          <label className="strict-pen">
            <span>Si no cumple {label}</span>
            <input type="range" min={10} max={90} step={10} value={pct} aria-label={`Penalización de ${label}`}
              onChange={(e) => onSoft(id, Number(e.target.value) / 100)} />
            <b>−{pct}%</b>
          </label>
          <p className="ws-help">
            No se excluye: baja en la lista (puntuación ×{(1 - pen).toFixed(2).replace('.', ',')}).
            Varios criterios flexibles se multiplican.
          </p>
          <button type="button" className="strict-off" onClick={() => { onSoft(id, null); setOpen(false) }}>
            Hacer obligatorio
          </button>
        </div>
      )}
      <button type="button" className={`strict-btn${flexible ? ' on' : ''}`} aria-expanded={flexible ? open : undefined}
        title={flexible ? `${label} es flexible: los contratos que no lo cumplen bajan un ${pct}%`
          : `Hacer ${label} flexible: no excluir los contratos que no lo cumplan, solo bajarlos`}
        onClick={click}>
        <span className="strict-sym" aria-hidden="true">≈</span>
        {flexible ? `Flexible · −${pct}%` : 'Flexibilizar'}
      </button>
    </div>
  )
}

function freshPresetLabel(m) {
  if (!m) return 'Sin límite'
  if (m === 1) return 'Último mes'
  if (m === 12) return 'Último año'
  return `Últimos ${freshnessLabel(m)}`
}

// The Última actualización timeline: the last UPDATED_SPAN months (as /api/facets/updated serves them), today on
// the right. Expedientes older than that are most of them and would flatten the plot: they are set aside and
// counted under it. The handle is the limit: r = UPDATED_SPAN + 1 − months; the far left (r = 0) is «Sin límite».
const UPDATED_SPAN = 18
const FRESH_MAX = UPDATED_SPAN + 1
const FRESH_TICKS = [
  { pos: 0, label: 'sin límite' },
  { pos: (FRESH_MAX - 12) / FRESH_MAX, label: 'hace 1 año' },
  { pos: (FRESH_MAX - 4) / FRESH_MAX, label: '4 meses' },
  { pos: 1, label: 'hoy' },
]
const freshToR = (m) => (m > 0 ? FRESH_MAX - Math.min(m, UPDATED_SPAN) : 0)
const rToFresh = (r) => (r <= 0 ? 0 : FRESH_MAX - Math.min(r, UPDATED_SPAN))

/** How many a limit keeps: exact for the presets, else the last `m` months of the plot (≈). */
function freshKept(m, counts) {
  if (!counts) return null
  if (!m) return { n: counts.all }
  if (counts.months?.[m] != null) return { n: counts.months[m] }
  const s = counts.series || []
  return { n: s.slice(-m).reduce((t, x) => t + x.count, 0), approx: true }
}

function Freshness({ months, onChange, counts, loading }) {
  const kept = freshKept(months, counts)
  return (
    <div className="fresh">
      <h3>Última actualización en PLACSP</h3>
      <p className="ws-help">
        Descarta los expedientes cuya última modificación publicada en PLACSP (la fecha del propio feed oficial, no la de
        nuestra ingesta) es más antigua que este límite: los que nadie ha tocado en mucho tiempo suelen estar
        abandonados o cerrados. Por defecto, 4 meses. Es una condición de este filtro.
      </p>
      <DensitySlider single
        min={0} max={FRESH_MAX} low={freshToR(months)} high={FRESH_MAX} step={1}
        density={(counts?.series || []).map((x) => x.count)}
        toValue={(p, a, b) => Math.round(a + Math.max(0, Math.min(1, p)) * (b - a))}
        format={() => `${freshPresetLabel(months)}${kept?.n != null ? ` · ${kept.approx ? '≈' : ''}${fmtTotal(kept.n)}` : ''}`}
        ticks={FRESH_TICKS}
        loading={loading}
        onChange={({ low }) => {
          const m = rToFresh(Math.min(Math.round(low), UPDATED_SPAN))
          if (m !== months) onChange(m)
        }} />
      {counts?.older != null && (
        <p className="fresh-older">
          Fuera del gráfico: <b>{fmtTotal(counts.older)}</b> expedientes sin tocar desde hace más de {UPDATED_SPAN} meses
          {months ? ', que este límite descarta' : ', incluidos al no haber límite'}.
        </p>
      )}
      <div className={`presets${loading ? ' dist-loading' : ''}`}>
        {UPDATED_PRESETS.map((m) => {
          const n = m ? counts?.months?.[m] : counts?.all
          return (
            <button key={m} type="button" className={`preset${months === m ? ' on' : ''}`} aria-pressed={months === m}
              onClick={() => onChange(m)}>
              {freshPresetLabel(m)}
              {n != null && <span className="preset-n"> · {fmtTotal(n)}</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/**
 * mode "search" (the tender search, with live counts and flexible criteria) or "graph" (the network: no counts,
 * every criterion strict). Both edit the same filter state; what does not apply in the mode is greyed with
 * its reason (see CATS). `intro` sits under the header (the «Interpretar» box); `footer`, when given,
 * replaces the count and the buttons at the bottom.
 */
export default function FilterWorkspace({
  state, setState, groupIndex, setGroupIndex, facetsData, onClose, onClear, initialTab = 'cpv',
  mode = 'search', intro, footer, title = 'Filtros',
}) {
  const graph = mode === 'graph'
  const view = graph ? 'graph' : 'search'
  const [active, setActive] = useState(shownIn(view, initialTab) ? initialTab : 'cpv')
  const gi = Math.min(groupIndex, state.groups.length - 1)
  const group = state.groups[gi]
  const color = groupColor(gi, state.groups)
  const months = groupMonths(group, state)
  const params = groupParams(group, months)

  function patch(p) {
    setState((s) => ({ ...s, groups: s.groups.map((g, i) => (i === gi ? { ...g, ...p } : g)) }))
  }
  // Include ↔ exclude. Exclusions sit to the right of the includes, so the filtro moves and the tab follows it.
  function setNegate(i, negate) {
    const groups = state.groups.map((g, j) => (j === i ? { ...g, negate, ...(negate ? { soft: {} } : {}) } : g))
    const ordered = orderGroups(groups)
    setState((s) => ({ ...s, groups: ordered }))
    setGroupIndex(ordered.indexOf(groups[i]))
  }
  function setList(field, vals) {
    const p = { [field]: vals }
    if (vals.length === 0 && group.soft?.[field] != null) {
      const { [field]: _, ...rest } = group.soft
      p.soft = rest
    }
    patch(p)
  }
  // Estado rules some criteria in or out (filters.STATUS_RULES). A change that turns off criteria the reader
  // set asks first; a greyed tab offers the Estado that lets it apply.
  const [pendingStatus, setPendingStatus] = useState(null)   // { next, lost, open? }
  function changeStatus(next) {
    const lost = graph ? [] : turnedOff(group, next)
    if (lost.length) setPendingStatus({ next, lost })
    else setList('status', next)
  }
  function askEnable(id) {
    const next = statusFix(id, group.status)
    setPendingStatus({ next, lost: turnedOff(group, next), open: id })
  }
  function confirmStatus() {
    const { next, open } = pendingStatus
    setList('status', next)
    if (open) setActive(open)
    setPendingStatus(null)
  }
  function setSoft(id, pen) {
    const { [id]: _, ...rest } = group.soft || {}
    patch({ soft: pen == null ? rest : { ...rest, [id]: pen } })
  }
  // A new condición only once every existing one has a criterion: an empty one is gone to instead.
  const emptyAt = state.groups.findIndex((g) => activeFilterList(g).length === 0)
  function addGroup() {
    if (emptyAt >= 0) { setGroupIndex(emptyAt); return }
    const at = state.groups.filter((g) => !g.negate).length   // a new filtro includes: before the exclusions
    setState((s) => ({ ...s, groups: [...s.groups.slice(0, at), { ...EMPTY_GROUP }, ...s.groups.slice(at)] }))
    setGroupIndex(at)
  }
  // Closing a filtro that has criteria asks first: they would be lost.
  const [pendingRemove, setPendingRemove] = useState(null)
  function askRemoveGroup(i) {
    if (criteriaOf(state.groups[i]).length) setPendingRemove(i)
    else removeGroup(i)
  }
  function removeGroup(i) {
    setState((s) => ({ ...s, groups: s.groups.filter((_, j) => j !== i) }))
    setGroupIndex(Math.max(0, gi > i ? gi - 1 : Math.min(gi, state.groups.length - 2)))
  }

  const { data: locationData,  loading: locationLoading }  = useLazyTab(active, 'nuts',          params, locationDist, !graph)
  const { data: statusData,    loading: statusLoading }    = useLazyTab(active, 'status',        params, statusDist, !graph)
  const { data: resultData,    loading: resultLoading }    = useLazyTab(active, 'result',        params, resultDist, !graph)
  const { data: typeData,      loading: typeLoading }      = useLazyTab(active, 'contract_type', params, typeDist, !graph)
  const { data: procedureData, loading: procedureLoading } = useLazyTab(active, 'procedure',     params, procedureDist, !graph)
  const { data: budgetData,    loading: budgetLoading }    = useLazyTab(active, 'budget',        params, budgetDist, !graph)
  const { data: datesData,     loading: datesLoading }     = useLazyTab(active, ['pub', 'deadline'], params, datesDist, !graph)
  const { data: updatedData,   loading: updatedLoading }   = useLazyTab(active, 'updated',       params, updatedDist, !graph)

  const center = () => {
    switch (active) {
      case 'cpv':
        return <CpvMiller value={group.cpv} onChange={(v) => setList('cpv', v)} filterParams={params} counts={!graph} />

      case 'nuts':
        return <SpainMap value={group.nuts} counts={locationData || {}} loading={locationLoading}
          onChange={(v) => setList('nuts', v)} />

      case 'authority':
        return (
          <div className="authority-filter org-split">
            <OrgListPicker kind="authority" label="Órganos de contratación" chosenLabel="Órganos añadidos"
              placeholder="Nombre o NIF del órgano…"
              hint="Añade uno o varios órganos: se muestran los contratos de cualquiera de ellos."
              value={(group.authority || []).map((id) => ({ kind: 'authority', id, name: group.labels?.[id] || id }))}
              onChange={(list) => {
                const labels = { ...(group.labels || {}) }
                for (const o of list) labels[o.id] = o.name
                setList('authority', list.map((o) => o.id))
                patch({ labels })
              }} />
          </div>
        )

      case 'company': {
        const role = group.company_role || 'any'
        return (
          <div className="authority-filter">
            <OrgPicker kind="company" label="Empresas"
              placeholder="Nombre o NIF de la empresa…"
              value={(group.company || []).map((id) => ({ kind: 'company', id, name: group.labels?.[id] || id }))}
              onChange={(list) => {
                const labels = { ...(group.labels || {}) }
                for (const o of list) labels[o.id] = o.name
                // Picked in licitaciones, a first company is the adjudicataria: the only role the search knows.
                const first = !graph && !(group.company || []).length && list.length
                patch({ company: list.map((o) => o.id), labels, ...(first ? { company_role: 'won' } : {}) })
              }} />
            {graph ? <>
              <div className="ws-axis" role="group" aria-label="Qué hizo la empresa">
                {COMPANY_ROLES.map(([k, l]) => (
                  <button key={k} type="button" className={role === k ? 'on' : ''} aria-pressed={role === k}
                    onClick={() => patch({ company_role: k })}>{l}</button>
                ))}
              </div>
              <p className="ws-help">Contratos en que participó <b>cualquiera</b> de ellas: los que ganó, aquellos a los que presentó oferta, o ambos.</p>
            </> : (
              <p className="ws-help">
                Licitaciones que ganó <b>cualquiera</b> de ellas (la adjudicataria). El buscador solo sabe quién ganó cada
                contrato: elegir si ganó o solo licitó se hace en la red.
                {role === 'any' && ' En la red este filtro cuenta también las ofertas que no ganó.'}
              </p>
            )}
          </div>
        )
      }

      case 'cypher':
        return <CypherConditions value={group.cypher || []} onChange={(v) => patch({ cypher: v })} />

      case 'status':
        return <StatusDiagram value={group.status} counts={statusData || {}} loading={statusLoading}
          onChange={changeStatus} />

      case 'result':
        return (
          <div className={resultLoading ? 'dist-loading' : ''}>
            <GroupedFacet groups={RESULT_GROUPS} value={group.result} counts={resultData || {}}
              onChange={(v) => setList('result', v)} />
          </div>
        )

      case 'contract_type':
        return (
          <div className={typeLoading ? 'dist-loading' : ''}>
            <GroupedFacet groups={TYPE_GROUPS} value={group.contract_type} counts={typeData || {}}
              onChange={(v) => setList('contract_type', v)} />
          </div>
        )

      case 'procedure':
        return (
          <div className={procedureLoading ? 'dist-loading' : ''}>
            <ProcedureAxis groups={PROC_GROUPS} value={group.procedure} counts={procedureData || {}}
              onChange={(v) => setList('procedure', v)} />
          </div>
        )

      case 'updated':
        if (group.negate) return <p className="ws-na-note" role="note">Una exclusión no tiene límite de actualización: quita lo que cumple, sea de cuando sea.</p>
        return <Freshness months={months} counts={updatedData} loading={updatedLoading}
          onChange={(m) => patch({ updated_months: m })} />

      case 'budget': {
        const lo = Number(group.budget_min) || 1000
        const hi = Number(group.budget_max) || 100000000
        return (
          <DensitySlider
            min={1000} max={100000000}
            low={lo} high={hi}
            density={(budgetData?.budget || []).map((b) => b.count)}
            toPos={budgetToPos}
            toValue={posToBudget}
            format={(v) => money(v)}
            ticks={BUDGET_TICKS}
            loading={budgetLoading}
            onChange={({ low, high }) => patch({ budget_min: String(low), budget_max: String(high) })}
          />
        )
      }

      case 'pub':
        return (
          <DateRange months={graph ? AWARD_MONTHS : PUB_MONTHS} counts={monthCounts(datesData?.dates?.publication)}
            loading={datesLoading} from={group.pub_from} to={group.pub_to}
            onChange={({ from, to }) => patch({ pub_from: from, pub_to: to })}
            presets={PUB_PRESETS}
            presetFn={(p) => { const r = presetRange(p); return { from: r.pub_from, to: r.pub_to } }} />
        )

      case 'award':
        return (
          <div className="dates-filter">
            <p className="ws-help">Fecha en que se adjudicó el contrato. Los que aún no se han adjudicado no la tienen: este criterio los deja fuera.</p>
            <DateRange months={AWARD_MONTHS} counts={{}}
              from={group.award_from} to={group.award_to}
              onChange={({ from, to }) => patch({ award_from: from, award_to: to })}
              presets={PUB_PRESETS}
              presetFn={(p) => { const r = presetRange(p); return { from: r.pub_from, to: r.pub_to } }} />
          </div>
        )

      case 'deadline': {
        const openOnly = isOpenOnly(group)
        return (
          <div className="dates-filter">
            <button type="button" className={`cond-toggle${openOnly ? ' on' : ''}`} aria-pressed={openOnly}
              onClick={() => changeStatus(openOnly ? [] : [...OPEN_STATUSES])}>
              <Check size={14} /> Solo licitaciones <b>En plazo</b> o <b>Anuncio previo</b>
            </button>
            <p className="ws-help">
              {openOnly
                ? 'Activado: Estado = En plazo o Anuncio previo. Las ya cerradas no se muestran.'
                : 'Pulsa para limitar a licitaciones que todavía aceptan ofertas (fija el filtro de Estado).'}
            </p>
            <DateRange months={DEADLINE_MONTHS} counts={monthCounts(datesData?.dates?.plazo)}
              loading={datesLoading} from={group.deadline_from} to={group.deadline_to}
              onChange={({ from, to }) => patch({ deadline_from: from, deadline_to: to })}
              presets={DEADLINE_PRESETS}
              presetFn={(p) => { const r = presetDeadlineRange(p); return { from: r.deadline_from, to: r.deadline_to } }} />
          </div>
        )
      }

      default: return null
    }
  }

  const multi = state.groups.length > 1
  const anyNeg = state.groups.some((g) => g.negate)
  const shownGroups = state.groups.map((g, i) => ({ g, i }))
  return (
    <div className="ws-overlay" role="dialog" aria-label={title}>
      <div className="ws-panel" style={{ '--g': color }}>
        <div className="ws-head has-tabs">
          {graph && <h2 className="sr-only">{title}</h2>}
          <div className="ws-tabs" role="tablist" aria-label="Filtros">
            {state.groups.map((g, i) => {
              const n = conditionsOf(g, state).length
              return (
                <span key={i} className={`ws-gtab${i === gi ? ' on' : ''}${multi ? ' multi' : ''}${g.negate ? ' neg' : ''}`} style={{ '--g': groupColor(i, state.groups) }}>
                  <button type="button" role="tab" aria-selected={i === gi} onClick={() => setGroupIndex(i)}
                    title={g.negate ? 'Excluye los contratos que cumplen este filtro' : undefined}>
                    <span className="ws-dot" /> {groupName(i)}{g.negate && <span className="sr-only"> (excluye)</span>}
                    {n > 0 && <span className="ws-badge">{n}</span>}
                  </button>
                  <button type="button" className="ws-gneg" aria-pressed={!!g.negate}
                    aria-label={g.negate ? `Incluir ${groupName(i)}` : `Excluir ${groupName(i)}`}
                    title={g.negate ? 'Excluye: quita de los resultados lo que cumple este filtro. Pulsa para incluir.'
                      : 'Pulsa para excluir: quitar de los resultados lo que cumple este filtro'}
                    onClick={() => setNegate(i, !g.negate)}><Ban size={13} /></button>
                  {multi && (
                    <button type="button" className="ws-gdel" aria-label={`Quitar ${groupName(i)}`}
                      onClick={() => askRemoveGroup(i)}><X size={12} /></button>
                  )}
                </span>
              )
            })}
            <button type="button" className="ws-gadd" onClick={addGroup} disabled={emptyAt >= 0}
              title={emptyAt >= 0 ? `Pon alguna condición en ${groupName(emptyAt)} antes de añadir otro filtro`
                : 'Añadir otro filtro: busca también los contratos que cumplan otro conjunto de condiciones'}
              aria-label="Añadir otro filtro">
              <Plus size={22} strokeWidth={2.2} />
            </button>
          </div>
          <button type="button" className="ws-close" aria-label="Cerrar" onClick={onClose}><X size={18} /></button>
        </div>
        {intro}
        {(multi || anyNeg) && (() => {
          const name = ({ i }) => <b key={i} style={{ color: groupColor(i, state.groups) }}>{groupName(i)}</b>
          const join = (list, sep) => list.flatMap((x, k) => (k ? [sep, name(x)] : [name(x)]))
          const pos = shownGroups.filter(({ g }) => !g.negate)
          const neg = shownGroups.filter(({ g }) => g.negate)
          return (
            <p className="ws-explain">
              Se muestran los contratos {pos.length ? 'que cumplen todas las condiciones de ' : 'de la búsqueda'}
              {join(pos, ' o de ')}
              {neg.length > 0 && ', excepto los que cumplen los de '}
              {join(neg, ' o los de ')}.
            </p>
          )
        })()}
        <div className="ws-body">
          <nav className="ws-cats">
            {CATS.filter((c) => shownIn(view, c.id)).map((c) => {
              const upd = c.id === 'updated'
              const n = upd ? 0 : catCount(c.id, group)
              const soft = !upd && group.soft?.[c.id] != null && !group.negate
              const na = notApplicable(view, c.id, group)
              const byStatus = !graph && statusConflict(c.id, group.status)
              return (
                <button key={c.id} type="button" title={na || undefined} aria-disabled={byStatus ? true : undefined}
                  className={`ws-cat${active === c.id ? ' on' : ''}${na ? ' na' : ''}`}
                  onClick={(e) => {
                    if (byStatus) { askEnable(c.id); return }
                    setActive(c.id); e.currentTarget.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
                  }}>
                  <c.Icon size={18} /> <span>{c.label}</span>
                  {na && <small className="ws-na">no aplica</small>}
                  {soft && <span className="ws-soft" title="Flexible">≈</span>}
                  {n > 0 && <span className="ws-badge">{n}</span>}
                  {upd && months > 0 && <span className="ws-badge" title={`Últimos ${freshnessLabel(months)}`}>{months}m</span>}
                </button>
              )
            })}
          </nav>
          <section className="ws-view">
            {(() => {
              const na = notApplicable(view, active, group)
              const note = !na && applyNote(view, active, group)
              if (na && !graph && statusConflict(active, group.status)) {
                return (
                  <p className="ws-na-note" role="note"><b>No aplica con este Estado.</b> {na}.{' '}
                    <button type="button" className="ws-na-fix" onClick={() => askEnable(active)}>Cambiar Estado</button></p>
                )
              }
              if (na) return <p className="ws-na-note" role="note"><b>No aplica en {VIEW_NAMES[view]}.</b> {na}.</p>
              return note ? <p className="ws-na-note soft" role="note">{note}.</p> : null
            })()}
            {center()}
            {active !== 'updated' && active !== 'cypher' && !graph && !group.negate && !notApplicable(view, active, group) && <Strictness id={active} group={group} onSoft={setSoft} />}
          </section>
        </div>
        {pendingRemove != null && state.groups[pendingRemove] && (() => {
          const fields = criteriaOf(state.groups[pendingRemove])
          return (
            <ConfirmDialog title={`¿Quitar ${groupName(pendingRemove)}?`} confirmLabel="Quitar filtro"
              color={groupColor(pendingRemove, state.groups)}
              onCancel={() => setPendingRemove(null)}
              onConfirm={() => { removeGroup(pendingRemove); setPendingRemove(null) }}>
              Tiene {fields.length === 1 ? 'una condición' : `${fields.length} condiciones`}: <b>{listCriteria(fields)}</b>.
              Se perderán, y dejarán de mostrarse los contratos que solo cumplía este filtro.
            </ConfirmDialog>
          )
        })()}
        {pendingStatus && (() => {
          const { next, lost, open } = pendingStatus
          const label = open && CRITERION_LABELS[open]
          return (
            <ConfirmDialog color={color}
              title={open ? `Para usar ${label}, cambia Estado` : `¿Cambiar Estado?`}
              confirmLabel={open ? 'Cambiar Estado' : 'Cambiar y desactivar'}
              onCancel={() => setPendingStatus(null)} onConfirm={confirmStatus}>
              {open && <>{statusConflict(open, group.status)}. </>}
              {open
                ? <>Estado pasará a <b>{statusNames(next)}</b>.{' '}</>
                : <>Con Estado <b>{statusNames(next) || 'cualquiera'}</b>, </>}
              {lost.length > 0
                ? <>{open ? 'Esto desactivará ' : 'se desactivará '}<b>{listCriteria(lost)}</b>: {lost.length === 1 ? 'no aplica' : 'no aplican'} con ese Estado.
                  {' '}{lost.length === 1 ? 'Su valor se guarda' : 'Sus valores se guardan'} y vuelve{lost.length === 1 ? '' : 'n'} a aplicarse si cambias Estado de nuevo.</>
                : (open ? '¿Continuar?' : null)}
            </ConfirmDialog>
          )
        })()}
        {footer || <div className="ws-foot">
          <div className="ws-foot-count">
            {facetsData?.total != null
              ? <>{fmtTotal(facetsData.total)} <span>contratos</span></>
              : <span className="ws-foot-loading">Calculando…</span>}
          </div>
          <button type="button" className="ws-clear" onClick={onClear}>Limpiar</button>
          <button type="button" className="ws-apply" onClick={onClose}>Ver resultados</button>
        </div>}
      </div>
    </div>
  )
}
