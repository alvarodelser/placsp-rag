// Pure filter helpers (no React).
//
// The filter state is an OR of condiciones (groups), each an AND of criteria, plus a
// freshness limit that applies to all of them:
//   { groups: [group, ...], updated_months: 4, sort: 'publication_date desc' }
// A group holds the flat criterion fields (cpv, nuts, ..., budget_max) and `soft`:
// { criterionKey: penalty } for criteria that only lower the score instead of excluding.
// A group with `negate: true` is an exclusion: it searches nothing itself, it takes away what it
// matches from what the other groups (and the terms) return — (A o B) excepto C. Always strict.
// The API receives the whole thing as one JSON `filter` param (search-api/filters.py).
//
// One filter, two views: «el filtro dice qué contratos; la vista dice lista o red». The same state drives
// the tender search (view "search") and the contracting network (view "graph", red/model.js turns it into a
// graph_filter). Some criteria only mean something in one of them — the network holds awarded contracts
// only, so no state, result, deadline or PLACSP freshness; Cypher conditions run on the graph — and
// notApplicable() says which and why: the screens grey them out with that reason, never hide or drop them,
// so switching view keeps everything. Soft criteria exist in the search only (it scores); the network
// cannot score, so there a flexible criterion is applied as strict (softNote says so).

export const EMPTY_GROUP = {
  cpv: [], nuts: [], status: [], result: [], contract_type: [], procedure: [], authority: [],
  company: [], company_role: 'any',  // NIFs; what they did: won | bid | any (the search only knows "won")
  pub_from: '', pub_to: '', award_from: '', award_to: '', deadline_from: '', deadline_to: '',
  budget_min: '', budget_max: '',
  cypher: [],  // [{label, where}]: conditions in Cypher on the contract `ct`, the network only
  soft: {},
  negate: false,  // an exclusion: subtract what it matches
  labels: {},  // authority id / NIF -> name, for the chips (not sent to the API)
}

// Freshness: drop expedientes whose last change in the PLACSP feed is older than this.
export const DEFAULT_UPDATED_MONTHS = 4
export const UPDATED_PRESETS = [1, 4, 12, 24, 0]  // 0 = sin límite

export const EMPTY = { groups: [EMPTY_GROUP], updated_months: DEFAULT_UPDATED_MONTHS, sort: '' }

export const EXPLORE = {
  ...EMPTY,
  groups: [{ ...EMPTY_GROUP, status: ['PUB', 'PRE'] }],
  sort: 'publication_date desc',
}

// criterion key -> the group fields that make it up (mirrors CRITERIA in filters.py)
export const CRITERIA = {
  cpv: ['cpv'], nuts: ['nuts'], status: ['status'], result: ['result'],
  contract_type: ['contract_type'], procedure: ['procedure'], authority: ['authority'], company: ['company'],
  pub: ['pub_from', 'pub_to'], award: ['award_from', 'award_to'], deadline: ['deadline_from', 'deadline_to'],
  budget: ['budget_min', 'budget_max'],
}
// Criteria only the contracting network (red/) understands: kept in the same group, never sent to the
// search API (cleanGroup and groupParams read CRITERIA only).
// cypher: [{label, where}], conditions in Cypher on the contract `ct` for what no other tab can say.
export const GRAPH_CRITERIA = { cypher: ['cypher'] }
export const COMPANY_ROLES = [['any', 'Ganó o licitó'], ['won', 'Ganó'], ['bid', 'Licitó']]
export const CRITERION_LABELS = {
  cpv: 'CPV', nuts: 'Ubicación', status: 'Estado', result: 'Resultado',
  contract_type: 'Tipo', procedure: 'Procedimiento', authority: 'Órgano',
  pub: 'Publicación', award: 'Adjudicación', deadline: 'Presentación', budget: 'Presupuesto',
  company: 'Empresa', cypher: 'Avanzado', updated: 'Última actualización',
}

// ── Where each criterion applies ────────────────────────────────────────────
// view: "search" (licitaciones) | "graph" (la red). `updated` is the freshness limit (state.updated_months).
export const VIEW_NAMES = { search: 'licitaciones', graph: 'la red' }
const ONLY_AWARDED = 'La red solo tiene contratos adjudicados'
const NOT_IN = {
  graph: {
    status: `${ONLY_AWARDED}: el estado no aplica`,
    result: `${ONLY_AWARDED}: el resultado no aplica`,
    deadline: `${ONLY_AWARDED}: el plazo de presentación no aplica`,
    updated: 'La red no sabe cuándo cambió cada expediente en PLACSP: la última actualización no aplica',
  },
  search: {
    cypher: 'Las condiciones Cypher se evalúan sobre el grafo: solo se aplican en la red',
  },
}

/** Why criterion `key` of `group` does not apply in `view`, or null when it does. */
export function notApplicable(view, key, group) {
  if (view === 'search' && key === 'company' && group?.company_role === 'bid') {
    return 'Licitaciones solo sabe qué empresa ganó cada contrato: «Licitó» solo se aplica en la red'
  }
  return NOT_IN[view]?.[key] || null
}
/** The short form, for chips: «no aplica en la red», «no aplica en licitaciones». */
export const naShort = (view) => `no aplica en ${VIEW_NAMES[view] || view}`

/** What a criterion that applies does differently in `view` (for a tooltip), or null. */
export function applyNote(view, key, group) {
  if (view === 'graph' && group?.soft?.[key] != null && !group.negate) {
    return 'Flexible en licitaciones; la red no puntúa, así que aquí se aplica como obligatorio'
  }
  if (view === 'search' && key === 'company' && (group?.company_role || 'any') === 'any') {
    return 'En licitaciones solo cuenta la empresa adjudicataria («Ganó»)'
  }
  return null
}

/** The criteria a group sets that do not apply in `view`. */
export function inapplicable(view, group) {
  return criteriaOf(group).filter((k) => notApplicable(view, k, group))
}
export const DEFAULT_PENALTY = 0.3

// One colour per filtro (the user-facing name of a condición), so tabs, pills and result badges can be matched by eye.
export const GROUP_COLORS = ['#4f46e5', '#9333ea', '#d97706', '#0d9488', '#e11d48', '#475569', '#65a30d', '#0891b2']
export const groupColor = (i) => GROUP_COLORS[i % GROUP_COLORS.length]
export const groupName = (i) => `Filtro ${i + 1}`

/** The word before the k-th shown filtro in a sentence: «o» between includes, «excepto» before an exclusion. */
export function groupJoin(group, k) {
  if (group?.negate) return k === 0 ? 'Excepto' : 'excepto'
  return k === 0 ? '' : 'o'
}

const empty = (v) => v == null || v === '' || (Array.isArray(v) && v.length === 0)

export function hasCriterion(group, key) {
  return (CRITERIA[key] || GRAPH_CRITERIA[key] || []).some((f) => !empty(group[f]))
}

export function todayISO(date = new Date()) {
  return date.toISOString().slice(0, 10)
}

/** ISO day + n days. */
export function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return todayISO(d)
}

/** Whole days from ISO day a to ISO day b. */
export function daysBetween(a, b) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000)
}

/** Last ISO day of a YYYY-MM month. */
export function monthEnd(ym) {
  const [y, m] = ym.split('-').map(Number)
  return todayISO(new Date(Date.UTC(y, m, 0)))
}

/** YYYY-MM months from `offset` months away from today's, `count` of them. */
export function monthSpan(offset, count, today = new Date()) {
  const out = []
  for (let i = 0; i < count; i++) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + offset + i, 1))
    out.push(todayISO(d).slice(0, 7))
  }
  return out
}

const MONTH_ABBR = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
export function fmtDay(iso) {
  if (!iso) return ''
  const [y, m, d] = iso.split('-').map(Number)
  return `${d} ${MONTH_ABBR[m - 1]} ${y}`
}
export const monthAbbr = (ym) => MONTH_ABBR[Number(ym.slice(5, 7)) - 1]

export function addMonths(date, n) {
  const d = new Date(date.getTime())
  d.setUTCMonth(d.getUTCMonth() + n)
  return d
}

export function updatedFrom(months, today = new Date()) {
  return months > 0 ? todayISO(addMonths(today, -months)) : ''
}

/** A group with empty fields dropped; soft flags only on criteria that are set. For the search API: a
 *  criterion that does not apply there (a company that only bid) is left out. */
export function cleanGroup(group) {
  const out = {}
  for (const [k, fields] of Object.entries(CRITERIA)) {
    if (notApplicable('search', k, group)) continue
    for (const f of fields) if (!empty(group[f])) out[f] = group[f]
  }
  if (group.negate) {
    out.negate = true
    return out  // an exclusion is strict: no soft criteria
  }
  const soft = {}
  for (const [k, p] of Object.entries(group.soft || {})) if (hasCriterion(group, k)) soft[k] = p
  if (Object.keys(soft).length) out.soft = soft
  return out
}

/** Flat params for one group's strict criteria (the per-tab facet endpoints and CPV counts).
 *  Soft criteria do not exclude, so they do not narrow the counts either. */
export function groupParams(group, months = 0, today = new Date()) {
  const soft = group.soft || {}
  const out = {}
  for (const [k, fields] of Object.entries(CRITERIA)) {
    if (k in soft || notApplicable('search', k, group)) continue
    for (const f of fields) if (!empty(group[f])) out[f] = group[f]
  }
  const upd = updatedFrom(months, today)
  if (upd) out.updated_from = upd
  return out
}

/** The API params for the whole expression. */
export function stateToParams(state, today = new Date()) {
  const filter = { groups: state.groups.map(cleanGroup) }
  const upd = updatedFrom(state.updated_months, today)
  if (upd) filter.updated_from = upd
  const out = { filter: JSON.stringify(filter) }
  if (state.sort) out.sort = state.sort
  return out
}

/** Search terms as the API's `terms` param (empty texts dropped), or {} when none. */
export function termsToParams(terms) {
  const t = terms.map((x) => ({ text: x.text.trim(), target: x.target })).filter((x) => x.text)
  return t.length ? { terms: JSON.stringify(t) } : {}
}

export function presetRange(name, today = new Date()) {
  if (name === 'all') return { pub_from: '', pub_to: '' }
  const d = new Date(today.getTime())
  if (name === 'day') d.setUTCDate(d.getUTCDate() - 1)
  else if (name === 'week') d.setUTCDate(d.getUTCDate() - 7)
  else if (name === 'month') d.setUTCMonth(d.getUTCMonth() - 1)
  else if (name === 'quarter') d.setUTCMonth(d.getUTCMonth() - 3)
  else if (name === 'year') d.setUTCFullYear(d.getUTCFullYear() - 1)
  return { pub_from: todayISO(d), pub_to: todayISO(today) }
}
export const PUB_PRESETS = [
  ['day', 'Último día'], ['week', 'Última semana'], ['month', 'Último mes'],
  ['quarter', '3 meses'], ['year', 'Año'], ['all', 'Todo'],
]

// Presentación: "at least N of plazo left" — deadline_from = today+N, no upper bound.
export function presetDeadlineRange(name, today = new Date()) {
  if (name === 'all') return { deadline_from: '', deadline_to: '' }
  const d = new Date(today.getTime())
  if      (name === 'week')     d.setUTCDate(d.getUTCDate() + 7)
  else if (name === 'twoweeks') d.setUTCDate(d.getUTCDate() + 14)
  else if (name === 'month')    d.setUTCMonth(d.getUTCMonth() + 1)
  else if (name === 'quarter')  d.setUTCMonth(d.getUTCMonth() + 3)
  return { deadline_from: todayISO(d), deadline_to: '' }
}
export const DEADLINE_PRESETS = [
  ['all', 'Todos'], ['week', 'Una semana de plazo o más'], ['twoweeks', 'Dos semanas o más'],
  ['month', 'Un mes o más'], ['quarter', 'Tres meses o más'],
]

// A deadline filter only makes sense for tenders still taking offers.
export const OPEN_STATUSES = ['PUB', 'PRE']
export function isOpenOnly(group) {
  const s = group.status || []
  return s.length === OPEN_STATUSES.length && OPEN_STATUSES.every((c) => s.includes(c))
}

/** A date range as a chip reads it: «25 nov 2026 – 2 dic 2026», «desde …», «hasta …». */
export function rangeLabel(from, to) {
  if (from && to) return from === to ? fmtDay(from) : `${fmtDay(from)} – ${fmtDay(to)}`
  return from ? `desde ${fmtDay(from)}` : `hasta ${fmtDay(to)}`
}

const LIST_FIELDS = ['cpv', 'nuts', 'status', 'result', 'contract_type', 'procedure', 'authority']

/** The active criteria of one group, one entry per list value / range (chips and badges). */
export function activeFilterList(group) {
  const out = []
  for (const f of LIST_FIELDS) {
    for (const v of group[f] || []) {
      out.push(f === 'authority' ? { field: f, value: v, label: group.labels?.[v] || v } : { field: f, value: v })
    }
  }
  if (group.pub_from || group.pub_to) {
    out.push({ field: 'pub', value: rangeLabel(group.pub_from, group.pub_to) })
  }
  if (group.award_from || group.award_to) {
    out.push({ field: 'award', value: rangeLabel(group.award_from, group.award_to) })
  }
  if (group.deadline_from || group.deadline_to) {
    out.push({ field: 'deadline', value: rangeLabel(group.deadline_from, group.deadline_to) })
  }
  if (!empty(group.budget_min) || !empty(group.budget_max)) {
    out.push({ field: 'budget', value: `${group.budget_min || '0'} – ${group.budget_max || '∞'}` })
  }
  const role = (COMPANY_ROLES.find(([k]) => k === (group.company_role || 'any')) || COMPANY_ROLES[0])[1].toLowerCase()
  for (const v of group.company || []) out.push({ field: 'company', value: v, label: `${group.labels?.[v] || v} (${role})` })
  for (const c of group.cypher || []) {
    if (c.where?.trim()) out.push({ field: 'cypher', value: c.where, label: c.label || c.where })
  }
  return out
}

/** The criteria a filtro sets (Estado, CPV, Órgano…: one each, however many values), in chip order. */
export function criteriaOf(group) {
  return [...new Set(activeFilterList(group).map((e) => e.field))]
}

export function countActive(state) {
  return state.groups.reduce((n, g) => n + activeFilterList(g).length, 0)
}

/** The group without one chip's value (or a whole criterion for ranges). */
export function removeFromGroup(group, field, value) {
  if (field === 'cypher') return { ...group, cypher: (group.cypher || []).filter((c) => c.where !== value) }
  if (LIST_FIELDS.includes(field) || field === 'company') {
    const next = { ...group, [field]: removeValues(group[field], value) }
    if (next[field].length === 0) next.soft = withoutKey(group.soft, field)
    return next
  }
  const blank = Object.fromEntries(CRITERIA[field].map((f) => [f, '']))
  return { ...group, ...blank, soft: withoutKey(group.soft, field) }
}

function withoutKey(obj, key) {
  const { [key]: _, ...rest } = obj || {}
  return rest
}

/** Remove one value or a whole set of values from a list field. */
export function removeValues(list, value) {
  const drop = Array.isArray(value) ? value : [value]
  return (list || []).filter((v) => !drop.includes(v))
}

const B_MIN = 1000
const B_MAX = 100000000
const B_LMIN = Math.log(B_MIN)
const B_LSPAN = Math.log(B_MAX) - B_LMIN

export function budgetToPos(v) {
  const x = Math.max(B_MIN, Math.min(B_MAX, Number(v) || B_MIN))
  return (Math.log(x) - B_LMIN) / B_LSPAN
}

export function posToBudget(p) {
  const t = Math.max(0, Math.min(1, Number(p)))
  return Math.round(Math.exp(B_LMIN + t * B_LSPAN))
}

/**
 * The filter narrowed to one authority (its id) or one company (its NIF, as adjudicataria): every filtro that
 * includes gets it, replacing what it had for that criterion; exclusions stay as they are. For a company, the
 * search's criteria that cannot hold for an awarded contract's winner (estado, resultado, plazo) and the
 * freshness limit go: its awards can be years old. `org`: {kind: 'authority'|'company', id, name}.
 */
export function narrowTo(state, org) {
  const company = org.kind === 'company'
  const field = company ? 'company' : 'authority'
  const groups = state.groups.map((g) => {
    if (g.negate) return g
    const next = { ...g, [field]: [org.id], labels: { ...(g.labels || {}), [org.id]: org.name || org.id }, soft: withoutKey(g.soft, field) }
    if (!company) return next
    for (const k of ['status', 'result']) { next[k] = []; next.soft = withoutKey(next.soft, k) }
    return { ...next, company_role: 'won', deadline_from: '', deadline_to: '', soft: withoutKey(next.soft, 'deadline') }
  })
  if (!groups.some((g) => !g.negate)) groups.unshift({ ...EMPTY_GROUP, [field]: [org.id], labels: { [org.id]: org.name || org.id }, ...(company ? { company_role: 'won' } : {}) })
  return { ...state, groups, updated_months: company ? 0 : state.updated_months }
}

export function freshnessLabel(months) {
  if (!months) return 'Sin límite'
  if (months % 12 === 0) return months === 12 ? '1 año' : `${months / 12} años`
  return months === 1 ? '1 mes' : `${months} meses`
}
