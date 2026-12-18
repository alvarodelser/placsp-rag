// search-ui/src/format.js — how the app writes numbers, money and dates (Spanish locale). One home for
// every formatter, so a figure reads the same on every page.

const eur = new Intl.NumberFormat('es-ES', {
  style: 'currency',
  currency: 'EUR',
  maximumFractionDigits: 0,
})

/** 1234567 → «1.234.567 €»; nothing → null. */
export function money(v) {
  return v == null || v === '' ? null : eur.format(Number(v))
}

/** A count in little room: 950 → «950», 1234 → «1.2k», 12345 → «12k», 2500000 → «2.5M»; nothing → null. */
export function compact(n) {
  if (n == null || n === '') return null
  const x = Number(n)
  if (x >= 1_000_000) return `${(x / 1_000_000).toFixed(1)}M`
  if (x >= 1000) return `${(x / 1000).toFixed(x >= 10_000 ? 0 : 1)}k`
  return x.toLocaleString('es-ES')
}

/** A plain figure: 1234.56 → «1234,6» (one decimal at most). */
export const num = (x) => Number(x || 0).toLocaleString('es-ES', { maximumFractionDigits: 1 })

/** A share 0–1 → «42 %». */
export const pct = (x) => `${Math.round((x || 0) * 100)} %`

/** 2026-03-04 (or {date}) → «04/03/2026»; anything else as it is. */
export function dmy(d) {
  const x = typeof d === 'string' ? d : d?.date
  if (!x || !/^\d{4}-\d{2}-\d{2}/.test(x)) return x || ''
  return x.slice(0, 10).split('-').reverse().join('/')
}

/** An ISO date or timestamp → «4 mar 2026»; unreadable → its first ten characters; nothing → null. */
export function dateShort(iso) {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? String(iso).slice(0, 10)
    : d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })
}
