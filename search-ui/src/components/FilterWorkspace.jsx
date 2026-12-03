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
import {
  budgetToPos, posToBudget, presetRange, presetDeadlineRange, groupParams, monthSpan,
  PUB_PRESETS, DEADLINE_PRESETS, OPEN_STATUSES, isOpenOnly, EMPTY_GROUP, CRITERION_LABELS,
  DEFAULT_PENALTY, hasCriterion, activeFilterList, groupColor, groupName, UPDATED_PRESETS,
  freshnessLabel, COMPANY_ROLES,
} from '../filters.js'
import { money } from '../format.js'
import {
  Layers, MapPin, Landmark, Calendar, Hourglass, Euro, ListChecks, FileSignature, Hammer, X, Trophy, Check, Plus, History,
  Building2, Braces,
} from '../icons.js'
import { RESULT_GROUPS, TYPE_GROUPS, PROC_GROUPS } from '../facetGroups.js'

// Criterion tabs (ids are filters.js CRITERIA keys) — they edit the active condición.
const CATS = [
  { id: 'cpv',           label: 'CPV',           Icon: Layers },
  { id: 'nuts',          label: 'Ubicación',     Icon: MapPin },
  { id: 'authority',     label: 'Órgano de contratación', Icon: Landmark },
  { id: 'pub',           label: 'Publicación',   Icon: Calendar },
  { id: 'deadline',      label: 'Presentación',  Icon: Hourglass },
  { id: 'budget',        label: 'Presupuesto',   Icon: Euro },
  { id: 'status',        label: 'Estado',        Icon: ListChecks },
  { id: 'result',        label: 'Resultado',     Icon: Trophy },
  { id: 'contract_type', label: 'Tipo',          Icon: FileSignature },
  { id: 'procedure',     label: 'Procedimiento', Icon: Hammer },
]

// The same workspace filters the contracting network (mode="graph", red/RedApp): its criteria are what the
// graph holds — awarded contracts, so no state, result or deadline — plus who took part, and Avanzado:
// conditions in Cypher for whatever the other tabs cannot say.
const GRAPH_CATS = [
  { id: 'cpv',           label: 'CPV',           Icon: Layers },
  { id: 'nuts',          label: 'Ubicación',     Icon: MapPin },
  { id: 'authority',     label: 'Órgano de contratación', Icon: Landmark },
  { id: 'company',       label: 'Empresa',       Icon: Building2 },
  { id: 'pub',           label: 'Adjudicación',  Icon: Calendar },
  { id: 'budget',        label: 'Importe',       Icon: Euro },
  { id: 'contract_type', label: 'Tipo',          Icon: FileSignature },
  { id: 'procedure',     label: 'Procedimiento', Icon: Hammer },
  { id: 'cypher',        label: 'Avanzado',      Icon: Braces },
]

function catCount(id, g) {
  if (['cpv', 'nuts', 'status', 'result', 'contract_type', 'procedure', 'authority', 'company'].includes(id)) return (g[id] || []).length
  if (id === 'cypher') return (g.cypher || []).filter((c) => c.where?.trim()).length
  return hasCriterion(g, id) ? 1 : 0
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
const AWARD_MONTHS = monthSpan(-71, 72)          // the network: awards of the last six years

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

/** Obligatorio / Flexible switch for one criterion of the active condición. */
function Strictness({ id, group, onSoft }) {
  const label = CRITERION_LABELS[id]
  const set = hasCriterion(group, id)
  const pen = group.soft?.[id]
  const flexible = pen != null
  const pct = Math.round((pen ?? DEFAULT_PENALTY) * 100)
  return (
    <div className={`strict${flexible ? ' flex' : ''}`}>
      <span className="strict-q">Si un contrato no cumple este criterio:</span>
      <div className="ws-axis" role="group" aria-label={`Rigor del criterio ${label}`}>
        <button type="button" className={!flexible ? 'on' : ''} aria-pressed={!flexible}
          onClick={() => onSoft(id, null)}>Obligatorio</button>
        <button type="button" className={flexible ? 'on' : ''} aria-pressed={flexible} disabled={!set}
          onClick={() => onSoft(id, DEFAULT_PENALTY)}>Flexible</button>
      </div>
      {flexible && (
        <label className="strict-pen">
          Penalización
          <input type="range" min={10} max={90} step={10} value={pct}
            onChange={(e) => onSoft(id, Number(e.target.value) / 100)} />
          <b>−{pct}%</b>
        </label>
      )}
      <p className="ws-help">
        {!set ? `Elige valores de ${label}; después podrás hacerlo flexible.`
          : flexible ? <>Los contratos que no cumplan {label} no se excluyen: aparecen más abajo, con su puntuación
            multiplicada por {(1 - pen).toFixed(2).replace('.', ',')}. Si fallan varios criterios flexibles, los factores se
            multiplican (dos de −30% dejan ×0,49). Útil cuando el dato puede venir mal (p. ej. un CPV mal asignado).</>
          : `Solo se muestran contratos que cumplan ${label}.`}
      </p>
    </div>
  )
}

function freshPresetLabel(m) {
  if (!m) return 'Sin límite'
  if (m === 1) return 'Último mes'
  if (m === 12) return 'Último año'
  return `Últimos ${freshnessLabel(m)}`
}

function Freshness({ months, onChange, counts, loading, multi }) {
  return (
    <div className="fresh">
      <h3>Última actualización en PLACSP</h3>
      <p className="ws-help">
        Descarta los expedientes cuya última modificación publicada en PLACSP (la fecha del propio feed oficial, no la de
        nuestra ingesta) es más antigua que este límite: los que nadie ha tocado en mucho tiempo suelen estar
        abandonados o cerrados. Por defecto, 4 meses.{multi && ' Es común a todos los filtros.'}
      </p>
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
      <label className="fresh-custom">
        Otro límite:
        <input type="number" min={0} max={240} value={months}
          onChange={(e) => onChange(Math.max(0, Math.min(240, Number(e.target.value) || 0)))} />
        meses (0 = sin límite)
      </label>
    </div>
  )
}

/**
 * mode "search" (the tender search) or "graph" (the network: its own criteria, one filter, no counts).
 * `intro` sits under the header; `footer`, when given, replaces the count and the buttons at the bottom.
 */
export default function FilterWorkspace({
  state, setState, groupIndex, setGroupIndex, facetsData, onClose, onClear, initialTab = 'cpv',
  mode = 'search', intro, footer, title = 'Filtros',
}) {
  const graph = mode === 'graph'
  const cats = graph ? GRAPH_CATS : CATS
  const [active, setActive] = useState(initialTab)
  const gi = Math.min(groupIndex, state.groups.length - 1)
  const group = state.groups[gi]
  const color = groupColor(gi)
  const params = groupParams(group, state.updated_months)

  function patch(p) {
    setState((s) => ({ ...s, groups: s.groups.map((g, i) => (i === gi ? { ...g, ...p } : g)) }))
  }
  function setList(field, vals) {
    const p = { [field]: vals }
    if (vals.length === 0 && group.soft?.[field] != null) {
      const { [field]: _, ...rest } = group.soft
      p.soft = rest
    }
    patch(p)
  }
  function setSoft(id, pen) {
    const { [id]: _, ...rest } = group.soft || {}
    patch({ soft: pen == null ? rest : { ...rest, [id]: pen } })
  }
  // A new condición only once every existing one has a criterion: an empty one is gone to instead.
  const emptyAt = state.groups.findIndex((g) => activeFilterList(g).length === 0)
  function addGroup() {
    if (emptyAt >= 0) { setGroupIndex(emptyAt); return }
    setState((s) => ({ ...s, groups: [...s.groups, { ...EMPTY_GROUP }] }))
    setGroupIndex(state.groups.length)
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
          <div className="authority-filter">
            <OrgListPicker kind="authority" label="Órganos de contratación" chosenLabel="Órganos añadidos"
              placeholder="Escribe el nombre o el identificador del órgano…"
              value={(group.authority || []).map((id) => ({ kind: 'authority', id, name: group.labels?.[id] || id }))}
              onChange={(list) => {
                const labels = { ...(group.labels || {}) }
                for (const o of list) labels[o.id] = o.name
                setList('authority', list.map((o) => o.id))
                patch({ labels })
              }} />
            <p className="ws-help">Añade uno o varios órganos: se muestran los contratos de <b>cualquiera</b> de ellos.</p>
          </div>
        )

      case 'company': {
        const role = group.company_role || 'any'
        return (
          <div className="authority-filter">
            <OrgPicker kind="company" label="Empresas"
              placeholder="Escribe el nombre o el NIF de la empresa…"
              value={(group.company || []).map((id) => ({ kind: 'company', id, name: group.labels?.[id] || id }))}
              onChange={(list) => {
                const labels = { ...(group.labels || {}) }
                for (const o of list) labels[o.id] = o.name
                patch({ company: list.map((o) => o.id), labels })
              }} />
            <div className="ws-axis" role="group" aria-label="Qué hizo la empresa">
              {COMPANY_ROLES.map(([k, l]) => (
                <button key={k} type="button" className={role === k ? 'on' : ''} aria-pressed={role === k}
                  onClick={() => patch({ company_role: k })}>{l}</button>
              ))}
            </div>
            <p className="ws-help">Contratos en que participó <b>cualquiera</b> de ellas: los que ganó, aquellos a los que presentó oferta, o ambos.</p>
          </div>
        )
      }

      case 'cypher':
        return <CypherConditions value={group.cypher || []} onChange={(v) => patch({ cypher: v })} />

      case 'status':
        return <StatusDiagram value={group.status} counts={statusData || {}} loading={statusLoading}
          onChange={(v) => setList('status', v)} />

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
        return <Freshness months={state.updated_months} counts={updatedData} loading={updatedLoading} multi={state.groups.length > 1}
          onChange={(m) => setState((s) => ({ ...s, updated_months: m }))} />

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

      case 'deadline': {
        const openOnly = isOpenOnly(group)
        return (
          <div className="dates-filter">
            <button type="button" className={`cond-toggle${openOnly ? ' on' : ''}`} aria-pressed={openOnly}
              onClick={() => patch({ status: openOnly ? [] : [...OPEN_STATUSES] })}>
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
  return (
    <div className="ws-overlay" role="dialog" aria-label={title}>
      <div className="ws-panel" style={{ '--g': color }}>
        <div className={`ws-head${graph ? '' : ' has-tabs'}`}>
          {graph ? <h2 className="ws-title">{title}</h2> : (
          <div className="ws-tabs" role="tablist" aria-label="Filtros">
            {state.groups.map((g, i) => {
              const n = activeFilterList(g).length
              return (
                <span key={i} className={`ws-gtab${i === gi ? ' on' : ''}${multi ? ' multi' : ''}`} style={{ '--g': groupColor(i) }}>
                  <button type="button" role="tab" aria-selected={i === gi} onClick={() => setGroupIndex(i)}>
                    <span className="ws-dot" /> {groupName(i)}
                    {n > 0 && <span className="ws-badge">{n}</span>}
                  </button>
                  {multi && (
                    <button type="button" className="ws-gdel" aria-label={`Quitar ${groupName(i)}`}
                      onClick={() => removeGroup(i)}><X size={12} /></button>
                  )}
                </span>
              )
            })}
            <button type="button" className="ws-gadd" onClick={addGroup} disabled={emptyAt >= 0}
              title={emptyAt >= 0 ? `Pon algún criterio en ${groupName(emptyAt)} antes de añadir otro filtro`
                : 'Añadir otro filtro: busca también los contratos que cumplan otro conjunto de criterios'}
              aria-label="Añadir otro filtro">
              <Plus size={18} />
            </button>
          </div>
          )}
          <button type="button" className="ws-close" aria-label="Cerrar" onClick={onClose}><X size={18} /></button>
        </div>
        {intro}
        {multi && (
          <p className="ws-explain">
            Se muestran los contratos que cumplen {state.groups.map((_, i) => (
              <span key={i}>{i > 0 && (i === state.groups.length - 1 ? ' o ' : ', ')}
                <b style={{ color: groupColor(i) }}>{groupName(i)}</b></span>
            ))}.
          </p>
        )}
        <div className="ws-body">
          <nav className="ws-cats">
            {cats.map((c) => {
              const n = catCount(c.id, group)
              const soft = group.soft?.[c.id] != null
              return (
                <button key={c.id} type="button"
                  className={`ws-cat${active === c.id ? ' on' : ''}`} onClick={() => setActive(c.id)}>
                  <c.Icon size={18} /> <span>{c.label}</span>
                  {soft && <span className="ws-soft" title="Flexible">≈</span>}
                  {n > 0 && <span className="ws-badge">{n}</span>}
                </button>
              )
            })}
            {!graph && <button type="button" className={`ws-cat${active === 'updated' ? ' on' : ''}`}
              onClick={() => setActive('updated')}>
              <History size={18} /> <span>Última actualización</span>
              {state.updated_months > 0 && (
                <span className="ws-badge" title={`Últimos ${freshnessLabel(state.updated_months)}`}>{state.updated_months}m</span>
              )}
            </button>}
          </nav>
          <section className="ws-view">
            {center()}
            {active !== 'updated' && !graph && <Strictness id={active} group={group} onSoft={setSoft} />}
          </section>
        </div>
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
