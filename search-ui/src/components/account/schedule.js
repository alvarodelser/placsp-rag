// search-ui/src/components/account/schedule.js — subscription schedules, as search-api/digest.py
// reads them (Europe/Madrid hours), and the default name of a new saved search.
import { activeFilterList, CRITERION_LABELS } from '../../filters.js'
import { labelFor, groupItems, CAT_ORDER } from '../ActiveFilters.jsx'

export const FREQUENCIES = [
  ['daily', 'Diaria'],
  ['weekly', 'Semanal'],
  ['monthly', 'Mensual'],
  ['off', 'Sin emails'],
]
export const WEEKDAYS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']
export const MAX_RESULTS = [5, 10, 20, 50]

export const DEFAULT_SCHEDULE = { frequency: 'weekly', weekday: 0, month_day: 1, hour: 8, max_results: 20, skip_empty: true }

export const hourLabel = (h) => `${String(h).padStart(2, '0')}:00`

export function scheduleText(s) {
  const h = hourLabel(s.hour)
  if (s.frequency === 'daily') return `Cada día a las ${h}`
  if (s.frequency === 'weekly') return `Cada ${WEEKDAYS[s.weekday]} a las ${h}`
  if (s.frequency === 'monthly') return `El día ${s.month_day} de cada mes a las ${h}`
  return 'Guardada, sin emails'
}

export function formatDateTime(iso) {
  if (!iso) return null
  return new Date(iso).toLocaleString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export function formatDate(iso) {
  if (!iso) return null
  return new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })
}

/** A readable name for the search: its terms, else its first criteria. */
export function defaultName(filters, terms = []) {
  const t = terms.map((x) => x.text.trim()).filter(Boolean)
  if (t.length) return t.map((x) => `«${x}»`).join(' + ')
  const parts = []
  for (const g of filters.groups || []) {
    for (const e of activeFilterList(g)) {
      if (e.field === 'status') continue
      parts.push(labelFor(e))
      if (parts.length >= 2) break
    }
    if (parts.length >= 2) break
  }
  return parts.length ? parts.join(' · ').slice(0, 80) : 'Mi búsqueda'
}

const TARGET = { all: '', company: ' (empresa)', authority: ' (órgano)' }
const MAX_LABELS = 4

/** The criteria as short readable lines, stored with the search: the digest email shows them
 * (the API has no code lists to name CPV or NUTS codes). */
export function summaryLines(filters, terms = []) {
  const out = []
  const t = terms.filter((x) => x.text?.trim())
  if (t.length) out.push(`Términos: ${t.map((x) => `«${x.text.trim()}»${TARGET[x.target] || ''}`).join(' + ')}`)
  const groups = filters.groups || []
  groups.forEach((g, gi) => {
    const items = groupItems(g)
    const parts = CAT_ORDER.filter((c) => items[c]?.length).map((c) => {
      const labels = items[c].map(labelFor)
      const shown = labels.slice(0, MAX_LABELS).join(', ') + (labels.length > MAX_LABELS ? ` y ${labels.length - MAX_LABELS} más` : '')
      return `${CRITERION_LABELS[c]}${g.soft?.[c] != null ? ' (flexible)' : ''}: ${shown}`
    })
    if (!parts.length) return
    const head = g.negate ? `${gi === 0 ? 'Excepto' : 'excepto'} condición ${gi + 1} → `
      : groups.length > 1 ? `${gi === 0 ? 'Condición' : 'o condición'} ${gi + 1} → ` : ''
    out.push(head + parts.join(' · '))
  })
  return out
}

export { CRITERION_LABELS }
