// How often a saved search emails its new results: frequency, day, hour, size.
// compact: frequency, day and hour only (the save-search modal; the rest is set later).
// noOff: no "Sin emails" choice (a switch beside it turns the emails off).
import { FREQUENCIES, WEEKDAYS, MAX_RESULTS, hourLabel } from './schedule.js'
import Select from '../Select.jsx'

const HOURS = Array.from({ length: 24 }, (_, h) => [h, hourLabel(h)])
const MONTH_DAYS = Array.from({ length: 28 }, (_, i) => [i + 1, `Día ${i + 1}`])
const DAY_INITIALS = ['L', 'M', 'X', 'J', 'V', 'S', 'D']

/** A row of segments, like the frequency picker. */
function Segments({ label, options, value, onPick, className = '' }) {
  return (
    <div className={`sched-freq ${className}`} role="radiogroup" aria-label={label}>
      {options.map(([v, l, aria]) => (
        <button type="button" key={v} role="radio" aria-checked={value === v} aria-label={aria}
          className={`seg${value === v ? ' on' : ''}`} onClick={() => onPick(v)}>{l}</button>
      ))}
    </div>
  )
}

export default function ScheduleFields({ value, onChange, compact = false, noOff = false }) {
  const set = (k) => (v) => onChange({ ...value, [k]: v })
  const off = value.frequency === 'off'
  return (
    <div className={`sched${compact ? ' compact' : ''}`}>
      <Segments label="Periodicidad" value={value.frequency} onPick={set('frequency')}
        options={FREQUENCIES.filter(([v]) => !noOff || v !== 'off')} />
      {!off && (
        <div className="sched-fields">
          {value.frequency === 'weekly' && (
            <div className="sched-field">
              <span>Día</span>
              <Segments label="Día de la semana" value={value.weekday} onPick={set('weekday')} className="sched-days"
                options={WEEKDAYS.map((d, i) => [i, DAY_INITIALS[i], d])} />
            </div>
          )}
          {value.frequency === 'monthly' && (
            <div className="sched-field">
              <span>Día del mes</span>
              <Select label="Día del mes" value={value.month_day} options={MONTH_DAYS} onChange={set('month_day')} />
            </div>
          )}
          <div className="sched-field">
            <span>Hora</span>
            <Select label="Hora" value={value.hour} options={HOURS} onChange={set('hour')} />
          </div>
          {!compact && (
            <>
              <div className="sched-field">
                <span>Máx. resultados</span>
                <Segments label="Máximo de resultados" value={value.max_results} onPick={set('max_results')}
                  options={MAX_RESULTS.map((n) => [n, String(n)])} />
              </div>
              <label className="sched-check">
                <input type="checkbox" role="switch" className="switch sm" checked={value.skip_empty}
                  onChange={(e) => onChange({ ...value, skip_empty: e.target.checked })} />
                No enviar si no hay novedades
              </label>
            </>
          )}
        </div>
      )}
    </div>
  )
}
