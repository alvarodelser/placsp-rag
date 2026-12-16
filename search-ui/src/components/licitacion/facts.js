// search-ui/src/components/licitacion/facts.js — how a licitación's facts read, shared by its page,
// the saved list and the search results.
import statusMap from '../../codelists/status.json'

/** The href of a licitación's own page: by index id, else by syndication_id; `lote` opens that lot's tab. */
export const licitacionHref = (r, { lote } = {}) => {
  const id = r?._id || r?.item_id || r?.syndication_id
  if (!id) return null
  const base = `#/licitacion/${encodeURIComponent(id)}`
  return lote != null ? `${base}?tab=lotes&lote=${encodeURIComponent(lote)}` : base
}

/** A lot's number from its graph key ("<syndication_id>:3" → "3"). */
export const lotNumber = (key) => String(key ?? '').split(/[#:|/]/).pop()

export function formatDate(iso) {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? String(iso).slice(0, 10)
    : d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })
}

/** {text, cls} for a submission deadline: closed, today, in N days (soon within a week). */
export function deadlineInfo(iso) {
  if (!iso) return null
  const days = Math.ceil((new Date(iso) - new Date()) / 86400000)
  if (Number.isNaN(days)) return null
  if (days < 0) return { text: `Plazo cerrado (${formatDate(iso)})`, cls: 'closed' }
  if (days === 0) return { text: 'Cierra hoy', cls: 'soon' }
  return { text: `Cierra en ${days} día${days === 1 ? '' : 's'} · ${formatDate(iso)}`, cls: days <= 7 ? 'soon' : '' }
}

/**
 * The status to show beside a deadline: PLACSP leaves a licitación «En plazo» (or «Publicada») until the
 * órgano publishes its next step, often weeks after the deadline. Past the deadline that label is stale, so
 * it reads «Plazo cerrado» instead.
 */
export function liveStatus(label, deadline) {
  if (!label) return ''
  const past = deadline && new Date(`${String(deadline).slice(0, 10)}T23:59:59`) < new Date()
  return past && /PLAZO|PUBLICAD/i.test(label) ? 'Plazo cerrado' : label
}

/** A status code as a sentence-case label ("EN PLAZO" → "En plazo"). */
export function statusLabel(code, fallback) {
  const l = statusMap[code] || fallback || code || ''
  return l ? l.charAt(0).toUpperCase() + l.slice(1).toLowerCase() : ''
}

/** A file name to show for a document URL, or null when the URL has none (a download service). */
export function docName(url) {
  try {
    const u = new URL(url)
    const last = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '')
    return /\.[a-z0-9]{2,5}$/i.test(last) && last.length < 80 ? last : null
  } catch { return null }
}
