import { useState, useEffect, useRef } from 'react'
import {
  budgetDist, datesDist, locationDist, updatedDist,
  statusDist, resultDist, typeDist, procedureDist,
} from '../api.js'
import CpvMiller from './CpvMiller.jsx'
import SpainMap from './SpainMap.jsx'
import DensitySlider from './DensitySlider.jsx'
import StatusDiagram from './StatusLifecycle.jsx'
import GroupedFacet from './GroupedFacet.jsx'
import ProcedureAxis from './ProcedureAxis.jsx'
import {
  budgetToPos, posToBudget, presetRange, presetDeadlineRange, todayISO, groupParams,
  PUB_PRESETS, DEADLINE_PRESETS, OPEN_STATUSES, isOpenOnly, EMPTY_GROUP, CRITERION_LABELS,
  DEFAULT_PENALTY, hasCriterion, activeFilterList, groupColor, groupName, UPDATED_PRESETS,
  freshnessLabel,
} from '../filters.js'
import { money } from '../format.js'
import {
  Layers, MapPin, Calendar, Hourglass, Euro, ListChecks, Scale, Gavel, X, Trophy, Check, Plus, History,
} from '../icons.js'
import { RESULT_GROUPS, TYPE_GROUPS, PROC_GROUPS } from '../facetGroups.js'

// Criterion tabs (ids are filters.js CRITERIA keys) — they edit the active condición.
const CATS = [
  { id: 'cpv',           label: 'CPV',           Icon: Layers },
  { id: 'nuts',          label: 'Ubicación',     Icon: MapPin },
  { id: 'pub',           label: 'Publicación',   Icon: Calendar },
  { id: 'deadline',      label: 'Presentación',  Icon: Hourglass },
  { id: 'budget',        label: 'Presupuesto',   Icon: Euro },
  { id: 'status',        label: 'Estado',        Icon: ListChecks },
  { id: 'result',        label: 'Resultado',     Icon: Trophy },
  { id: 'contract_type', label: 'Tipo',          Icon: Scale },
  { id: 'procedure',     label: 'Procedimiento', Icon: Gavel },
]

function catCount(id, g) {
  if (['cpv', 'nuts', 'status', 'result', 'contract_type', 'procedure'].includes(id)) return (g[id] || []).length
  return hasCriterion(g, id) ? 1 : 0
}

function fmtTotal(n) {
  if (n == null) return null
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k`
  return n.toLocaleString('es-ES')
}

function last36Months() {
  const out = []
  const now = new Date()
  for (let i = 35; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }
  return out
}
const STATIC_MONTHS = last36Months()

function next18Months() {
  const out = []
  const now = new Date()
  for (let i = 0; i <= 17; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1)
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }
  return out
}
const STATIC_FUTURE_MONTHS = next18Months()

const BUDGET_TICKS = [
  { pos: budgetToPos(10_000),     label: '10k' },
  { pos: budgetToPos(100_000),    label: '100k' },
  { pos: budgetToPos(1_000_000),  label: '1M' },
  { pos: budgetToPos(10_000_000), label: '10M' },
]

function useLazyTab(active, tabId, params, fetcher) {
  const tabIds = Array.isArray(tabId) ? tabId : [tabId]
  const [data, setData]       = useState(null)
  const [loading, setLoading] = useState(false)
  const keyRef = useRef(null)
  const key = JSON.stringify(params)
  useEffect(() => {
    if (!tabIds.includes(active)) return
    if (key === keyRef.current) return
    let cancelled = false
    setLoading(true)
    fetcher(params)
      .then(d  => { if (!cancelled) { setData(d); keyRef.current = key } })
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
          : flexible ? `Los contratos que no cumplan ${label} no se excluyen: aparecen más abajo, con su puntuación reducida un ${pct}%. Útil cuando el dato puede venir mal (p. ej. un CPV mal asignado).`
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

function Freshness({ months, onChange, counts, loading }) {
  return (
    <div className="fresh">
      <h3>Última actualización en PLACSP</h3>
      <p className="ws-help">
        Descarta los expedientes cuya última modificación en el feed de PLACSP es más antigua que este límite
        (los que nadie ha tocado en mucho tiempo suelen estar abandonados o cerrados).
        Se aplica a <b>todas</b> las condiciones. Por defecto, 4 meses.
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

export default function FilterWorkspace({ state, setState, groupIndex, setGroupIndex, facetsData, onClose, onClear, initialTab = 'cpv' }) {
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
  function addGroup() {
    setState((s) => ({ ...s, groups: [...s.groups, { ...EMPTY_GROUP }] }))
    setGroupIndex(state.groups.length)
  }
  function removeGroup(i) {
    setState((s) => ({ ...s, groups: s.groups.filter((_, j) => j !== i) }))
    setGroupIndex(Math.max(0, gi > i ? gi - 1 : Math.min(gi, state.groups.length - 2)))
  }

  const { data: locationData,  loading: locationLoading }  = useLazyTab(active, 'nuts',          params, locationDist)
  const { data: statusData,    loading: statusLoading }    = useLazyTab(active, 'status',        params, statusDist)
  const { data: resultData,    loading: resultLoading }    = useLazyTab(active, 'result',        params, resultDist)
  const { data: typeData,      loading: typeLoading }      = useLazyTab(active, 'contract_type', params, typeDist)
  const { data: procedureData, loading: procedureLoading } = useLazyTab(active, 'procedure',     params, procedureDist)
  const { data: budgetData,    loading: budgetLoading }    = useLazyTab(active, 'budget',        params, budgetDist)
  const { data: datesData,     loading: datesLoading }     = useLazyTab(active, ['pub', 'deadline'], params, datesDist)
  const { data: updatedData,   loading: updatedLoading }   = useLazyTab(active, 'updated',       params, updatedDist)

  const center = () => {
    switch (active) {
      case 'cpv':
        return <CpvMiller value={group.cpv} onChange={(v) => setList('cpv', v)} filterParams={params} />

      case 'nuts':
        return <SpainMap value={group.nuts} counts={locationData || {}} loading={locationLoading}
          onChange={(v) => setList('nuts', v)} />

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
        return <Freshness months={state.updated_months} counts={updatedData} loading={updatedLoading}
          onChange={(m) => setState((s) => ({ ...s, updated_months: m }))} />

      case 'budget': {
        const lo = Number(group.budget_min) || 1000
        const hi = Number(group.budget_max) || 100000000
        return (
          <div className={budgetLoading ? 'dist-loading' : ''}>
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
          </div>
        )
      }

      case 'pub': {
        const loadedSeries = datesData?.dates?.publication || []
        const months  = loadedSeries.length > 0 ? loadedSeries.map(s => s.month) : STATIC_MONTHS
        const density = loadedSeries.length > 0 ? loadedSeries.map(s => s.count) : []
        const n = Math.max(0, months.length - 1)
        const currentFrom = group.pub_from ? group.pub_from.slice(0, 7) : null
        const currentTo   = group.pub_to   ? group.pub_to.slice(0, 7)   : null
        const loIdx = currentFrom ? Math.max(0, months.indexOf(currentFrom)) : 0
        const hiIdx = currentTo   ? Math.max(0, months.indexOf(currentTo))   : n
        const dateTicks = n > 0
          ? months.map((m, i) => ({ m, i })).filter(({ m }) => m.slice(5) === '01')
              .map(({ m, i }) => ({ pos: i / n, label: m.slice(0, 4) }))
          : []
        return (
          <div className="dates-filter">
            <div className={datesLoading ? 'dist-loading' : ''}>
              <DensitySlider
                min={0} max={n}
                low={loIdx} high={hiIdx < 0 ? n : hiIdx}
                density={density}
                format={(i) => months[Math.round(Math.max(0, Math.min(n, i)))] || ''}
                toPos={(v, lo, hi) => hi <= lo ? 0 : Math.max(0, Math.min(1, (v - lo) / (hi - lo)))}
                toValue={(p, lo, hi) => Math.round(lo + p * (hi - lo))}
                ticks={dateTicks}
                loading={datesLoading}
                onChange={({ low, high }) => {
                  const from = months[Math.round(low)]
                  const to   = months[Math.round(high)]
                  patch({ pub_from: from ? `${from}-01` : '', pub_to: to ? `${to}-28` : '' })
                }}
              />
            </div>
            <div className="presets">
              {PUB_PRESETS.map(([p, label]) => (
                <button key={p} className="preset" onClick={() => patch(presetRange(p))}>{label}</button>
              ))}
            </div>
          </div>
        )
      }

      case 'deadline': {
        const thisMonth = todayISO().slice(0, 7)
        const loadedSeries = (datesData?.dates?.plazo || []).filter(s => s.month >= thisMonth)
        const months  = loadedSeries.length > 0 ? loadedSeries.map(s => s.month) : STATIC_FUTURE_MONTHS
        const density = loadedSeries.length > 0 ? loadedSeries.map(s => s.count) : []
        const n = Math.max(0, months.length - 1)
        const currentFrom = group.deadline_from ? group.deadline_from.slice(0, 7) : null
        const currentTo   = group.deadline_to   ? group.deadline_to.slice(0, 7)   : null
        const loIdx = currentFrom ? Math.max(0, months.indexOf(currentFrom)) : 0
        const hiIdx = currentTo   ? Math.max(0, months.indexOf(currentTo))   : n
        const dateTicks = n > 0
          ? months.map((m, i) => ({ m, i })).filter(({ m }) => m.slice(5) === '01')
              .map(({ m, i }) => ({ pos: i / n, label: m.slice(0, 4) }))
          : []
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
            <div className={datesLoading ? 'dist-loading' : ''}>
              <DensitySlider
                min={0} max={n}
                low={loIdx} high={hiIdx < 0 ? n : hiIdx}
                density={density}
                format={(i) => months[Math.round(Math.max(0, Math.min(n, i)))] || ''}
                toPos={(v, lo, hi) => hi <= lo ? 0 : Math.max(0, Math.min(1, (v - lo) / (hi - lo)))}
                toValue={(p, lo, hi) => Math.round(lo + p * (hi - lo))}
                ticks={dateTicks}
                loading={datesLoading}
                onChange={({ low, high }) => {
                  const from = months[Math.round(low)]
                  const to   = months[Math.round(high)]
                  patch({ deadline_from: from ? `${from}-01` : '', deadline_to: to ? `${to}-28` : '' })
                }}
              />
            </div>
            <div className="presets">
              {DEADLINE_PRESETS.map(([p, label]) => (
                <button key={p} className="preset" onClick={() => patch(presetDeadlineRange(p))}>{label}</button>
              ))}
            </div>
          </div>
        )
      }

      default: return null
    }
  }

  const multi = state.groups.length > 1
  return (
    <div className="ws-overlay" role="dialog" aria-label="Filtros">
      <div className="ws-panel" style={{ '--g': color }}>
        <div className="ws-head"><span>Filtros</span>
          <button type="button" className="ws-close" aria-label="Cerrar" onClick={onClose}><X size={18} /></button></div>
        <div className="ws-groups" role="tablist" aria-label="Condiciones">
          {state.groups.map((g, i) => (
            <span key={i} className="ws-gwrap">
              {i > 0 && <span className="ws-or">o</span>}
              <span className={`ws-gtab${i === gi ? ' on' : ''}`} style={{ '--g': groupColor(i) }}>
                <button type="button" role="tab" aria-selected={i === gi} onClick={() => setGroupIndex(i)}>
                  <span className="ws-dot" /> {groupName(i)}
                  {activeFilterList(g).length > 0 && <span className="ws-badge">{activeFilterList(g).length}</span>}
                </button>
                {multi && (
                  <button type="button" className="ws-gdel" aria-label={`Quitar ${groupName(i)}`}
                    onClick={() => removeGroup(i)}><X size={12} /></button>
                )}
              </span>
            </span>
          ))}
          <button type="button" className="ws-gadd" onClick={addGroup}><Plus size={14} /> Añade otra condición</button>
        </div>
        <p className="ws-explain">
          {multi
            ? <>Se muestran los contratos que cumplen <b>alguna</b> de las {state.groups.length} condiciones. Dentro de cada condición deben cumplirse <b>todos</b> sus criterios obligatorios. Estás editando la <b style={{ color }}>{groupName(gi)}</b>.</>
            : <>Todos los criterios obligatorios deben cumplirse. «Añade otra condición» para buscar también contratos que cumplan otro conjunto de criterios (O).</>}
        </p>
        <div className="ws-body">
          <nav className="ws-cats">
            {CATS.map((c) => {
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
            <div className="ws-cats-sep">Todas las condiciones</div>
            <button type="button" className={`ws-cat global${active === 'updated' ? ' on' : ''}`}
              onClick={() => setActive('updated')}>
              <History size={18} /> <span>Actualización</span>
              <span className="ws-badge" title={state.updated_months ? `Últimos ${freshnessLabel(state.updated_months)}` : 'Sin límite'}>
                {state.updated_months ? `≤${state.updated_months}m` : '∞'}</span>
            </button>
          </nav>
          <section className="ws-view">
            {active !== 'updated' && <Strictness id={active} group={group} onSoft={setSoft} />}
            {center()}
          </section>
        </div>
        <div className="ws-foot">
          <div className="ws-foot-count">
            {facetsData?.total != null
              ? <>{fmtTotal(facetsData.total)} <span>contratos{multi ? ' (todas las condiciones)' : ''}</span></>
              : <span className="ws-foot-loading">Calculando…</span>}
          </div>
          <button type="button" className="ws-clear" onClick={onClear}>Limpiar</button>
          <button type="button" className="ws-apply" onClick={onClose}>Ver resultados</button>
        </div>
      </div>
    </div>
  )
}
