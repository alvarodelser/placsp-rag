import DensitySlider from './DensitySlider.jsx'
import DatePill from './DatePill.jsx'
import { addDays, daysBetween, monthEnd, fmtDay, monthAbbr, todayISO } from '../filters.js'

/**
 * A date range over a monthly density, chosen to the day: drag the handles, click a date pill to
 * open a calendar (type the day, month and year, or click a day), or pick a preset. A handle at
 * either end of the timeline means "no limit" on that side.
 *
 *   from, to   ISO days ('' = open)
 *   months     the timeline, as YYYY-MM (fixed, so it never jumps when the counts arrive)
 *   counts     {YYYY-MM: n} for the density
 *   presets    [[id, label], ...] and presetFn(id) -> {from, to}
 */
export default function DateRange({ from, to, onChange, months, counts = {}, loading, presets = [], presetFn }) {
  const start = `${months[0]}-01`
  const end = monthEnd(months[months.length - 1])
  const n = daysBetween(start, end)
  const idx = (iso) => Math.max(0, Math.min(n, daysBetween(start, iso)))
  const lo = from ? idx(from) : 0
  const hi = to ? idx(to) : n

  const ticks = []
  const short = months.length <= 24
  const monthly = months.length <= 8   // a six-month window: a tick per month
  months.forEach((m) => {
    const jan = m.slice(5) === '01'
    if (!jan && !monthly && !(short && ['04', '07', '10'].includes(m.slice(5)))) return
    ticks.push({ pos: daysBetween(start, `${m}-01`) / n, label: jan ? m.slice(0, 4) : monthAbbr(m) })
  })
  const today = todayISO()
  if (today >= start && today <= end) ticks.push({ pos: daysBetween(start, today) / n, label: 'hoy' })

  const fmt = (i) => {
    const v = Math.round(i)
    if (v <= 0 && !from) return 'Sin inicio'
    if (v >= n && !to) return 'Sin fin'
    return fmtDay(addDays(start, v))
  }
  const current = presets.find(([p]) => {
    const r = presetFn(p)
    return (r.from || '') === (from || '') && (r.to || '') === (to || '')
  })?.[0]

  // Picking an edge past the other one drags the other one along, so the range never inverts
  const pickFrom = (iso) => onChange({ from: iso, to: iso && to && to < iso ? iso : to })
  const pickTo = (iso) => onChange({ from: from && iso && from > iso ? iso : from, to: iso })

  return (
    <div className="date-range">
      <DensitySlider
        min={0} max={n} low={lo} high={hi}
        density={months.map((m) => counts[m] || 0)}
        format={fmt}
        toValue={(p, a, b) => Math.round(a + Math.max(0, Math.min(1, p)) * (b - a))}
        ticks={ticks}
        loading={loading}
        renderValue={(side, raw, text) => (
          <DatePill side={side} label={side === 'low' ? 'Inicio' : 'Fin'} text={text}
            value={side === 'low' ? from : to}
            onPick={side === 'low' ? pickFrom : pickTo} />
        )}
        onChange={({ low, high }) => {
          const l = Math.round(low), h = Math.round(high)
          onChange({ from: l <= 0 ? '' : addDays(start, l), to: h >= n ? '' : addDays(start, h) })
        }}
      />
      <div className="presets">
        {presets.map(([p, l]) => (
          <button key={p} type="button" className={`preset${current === p ? ' on' : ''}`} aria-pressed={current === p}
            onClick={() => onChange(presetFn(p))}>{l}</button>
        ))}
      </div>
    </div>
  )
}
