// How often a saved search emails its new results: frequency, day, hour, size.
// compact: frequency, day and hour only (the save-search modal; the rest is set later).
// noOff: no "Sin emails" choice (a switch beside it turns the emails off).
import { FREQUENCIES, WEEKDAYS, MAX_RESULTS, hourLabel } from './schedule.js'

export default function ScheduleFields({ value, onChange, compact = false, noOff = false }) {
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.type === 'checkbox' ? e.target.checked : (k === 'frequency' ? e.target.value : Number(e.target.value)) })
  const off = value.frequency === 'off'
  return (
    <div className={`sched${compact ? ' compact' : ''}`}>
      <div className="sched-freq" role="radiogroup" aria-label="Periodicidad">
        {FREQUENCIES.filter(([v]) => !noOff || v !== 'off').map(([v, l]) => (
          <button type="button" key={v} role="radio" aria-checked={value.frequency === v}
            className={`seg${value.frequency === v ? ' on' : ''}`}
            onClick={() => onChange({ ...value, frequency: v })}>{l}</button>
        ))}
      </div>
      {!off && (
        <div className="sched-fields">
          {value.frequency === 'weekly' && (
            <label>Día
              <select value={value.weekday} onChange={set('weekday')}>
                {WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
              </select>
            </label>
          )}
          {value.frequency === 'monthly' && (
            <label>Día del mes
              <select value={value.month_day} onChange={set('month_day')}>
                {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </label>
          )}
          <label>Hora
            <select value={value.hour} onChange={set('hour')}>
              {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
            </select>
          </label>
          {!compact && (
            <>
              <label>Máx. resultados
                <select value={value.max_results} onChange={set('max_results')}>
                  {MAX_RESULTS.map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
              <label className="sched-check">
                <input type="checkbox" checked={value.skip_empty} onChange={set('skip_empty')} />
                No enviar si no hay novedades
              </label>
            </>
          )}
        </div>
      )}
    </div>
  )
}
