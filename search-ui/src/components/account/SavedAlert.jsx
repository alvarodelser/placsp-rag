// The alert of the saved licitaciones: an email with what changed in each since it was last told
// (status, deadline, award, amounts) and the deadlines about to close — at once, or gathered into a
// daily or weekly summary. The card on Licitaciones guardadas switches it on and off and sums it up;
// its settings (AlertFields) are edited in the «Avisos y formato» block (EmailFormat), which tells the
// card of every change with a 'saved-alert' window event. Alertas shows the same card (*away*), whose
// link leads to that block.
import { useEffect, useState } from 'react'
import { getEmailSettings, updateEmailSettings, sendSavedAlertNow } from '../../api.js'
import { useAuth } from '../../AuthContext.jsx'
import { Bell, Check, ChevronRight, LoaderCircle, Send } from '../../icons.js'
import Select from '../Select.jsx'
import { WEEKDAYS, hourLabel } from './schedule.js'
import { goAccount } from './route.js'

export const ALERT_KEYS = ['frequency', 'weekday', 'hour', 'changes', 'remind_days']
const CHANGES = [['status', 'Estado'], ['deadline', 'Plazo'], ['award', 'Adjudicación'], ['amount', 'Importe']]
const ALL = CHANGES.map(([c]) => c)
const SENDS = [['instant', 'Al momento'], ['daily', 'Resumen diario'], ['weekly', 'Resumen semanal'], ['off', 'Pausados']]
const WHICH = [['all', 'Cualquier cambio'], ['some', 'Solo algunos']]
const REMIND = [[0, 'No recordar'], [1, '1 día antes'], [2, '2 días antes'], [3, '3 días antes'], [7, '7 días antes']]
const HOURS = Array.from({ length: 24 }, (_, h) => [h, hourLabel(h)])
const DAYS = WEEKDAYS.map((d, i) => [i, `los ${d}${d.endsWith('s') ? '' : 's'}`])
const SEND_NOTE = {
  instant: 'Un email en cuanto cambie una licitación guardada.',
  daily: 'Los cambios del día, juntos en un email.',
  weekly: 'Los cambios de la semana, juntos en un email.',
  off: 'No se envía ningún aviso.',
}

export const pickAlert = (a) => Object.fromEntries(ALERT_KEYS.map((k) => [k, a[k]]))
/** Tell the other views showing the alert that it changed. */
export const announceAlert = (a) => window.dispatchEvent(new CustomEvent('saved-alert', { detail: a }))

export function sendText(a) {
  if (a.frequency === 'instant') return 'Al momento'
  if (a.frequency === 'daily') return `Resumen cada día a las ${hourLabel(a.hour)}`
  if (a.frequency === 'weekly') return `Resumen cada ${WEEKDAYS[a.weekday]} a las ${hourLabel(a.hour)}`
  return 'Pausados'
}

export function changesText(a) {
  const ls = CHANGES.filter(([c]) => a.changes.includes(c)).map(([, l]) => l.toLowerCase())
  return ls.length === CHANGES.length ? 'Cualquier cambio' : ls.length ? `Cambios de ${ls.join(', ')}` : 'Solo cierres'
}

function Segmented({ label, options, value, onChange }) {
  return (
    <div className="sched-freq" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => (
        <button type="button" key={v} role="radio" aria-checked={value === v}
          className={`seg${value === v ? ' on' : ''}`} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  )
}

/** When the alert goes, what it tells and how long before a close it reminds. */
export function AlertFields({ value: a, onChange }) {
  const all = ALL.every((c) => a.changes.includes(c))
  const [some, setSome] = useState(!all)
  const toggle = (c) => {
    const has = a.changes.includes(c)
    onChange({ changes: has ? a.changes.filter((x) => x !== c) : [...a.changes, c] })
  }
  return (
    <>
      <div className="em-row top">
        <span className="em-label">Envío</span>
        <div className="em-stack">
          <Segmented label="Envío" options={SENDS} value={a.frequency} onChange={(frequency) => onChange({ frequency })} />
          {(a.frequency === 'daily' || a.frequency === 'weekly') && (
            <div className="em-inline">
              {a.frequency === 'weekly' && <Select label="Día" value={a.weekday} options={DAYS} onChange={(weekday) => onChange({ weekday })} />}
              <span className="muted">a las</span>
              <Select label="Hora" value={a.hour} options={HOURS} onChange={(hour) => onChange({ hour })} />
            </div>
          )}
          <span className="em-note muted">{SEND_NOTE[a.frequency]}</span>
        </div>
      </div>
      <div className="em-row top">
        <span className="em-label">Avisar de</span>
        <div className="em-stack">
          <Segmented label="Avisar de" options={WHICH} value={some ? 'some' : 'all'}
            onChange={(v) => { setSome(v === 'some'); if (v === 'all') onChange({ changes: ALL }) }} />
          {some && (
            <div className="em-chips">
              {CHANGES.map(([c, l]) => (
                <button type="button" key={c} aria-pressed={a.changes.includes(c)}
                  className={`em-chip${a.changes.includes(c) ? ' on' : ''}`} onClick={() => toggle(c)}>{l}</button>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="em-row">
        <span className="em-label">Cierre</span>
        <Select label="Recordar el cierre" value={a.remind_days} options={REMIND} onChange={(remind_days) => onChange({ remind_days })} />
      </div>
    </>
  )
}

export default function SavedAlert({ away = false }) {
  const { user } = useAuth()
  const [state, setState] = useState(null)
  const [busy, setBusy] = useState(null)
  const [msg, setMsg] = useState(null)

  useEffect(() => { getEmailSettings().then(setState).catch((e) => setMsg({ error: e.message })) }, [])
  useEffect(() => {
    const on = (e) => setState((s) => (s ? { ...s, saved_alert: { ...s.saved_alert, ...e.detail } } : s))
    window.addEventListener('saved-alert', on)
    return () => window.removeEventListener('saved-alert', on)
  }, [])
  if (!state?.saved_alert) return msg?.error ? <div className="err small">{msg.error}</div> : null
  const a = state.saved_alert
  const on = a.frequency !== 'off'

  async function toggle() {
    setBusy('toggle'); setMsg(null)
    try {
      const d = await updateEmailSettings({ saved_alert: { frequency: on ? 'off' : 'daily' } })
      setState(d); announceAlert(d.saved_alert)
    } catch (e) { setMsg({ error: e.message }) } finally { setBusy(null) }
  }
  async function sendNow() {
    setBusy('send'); setMsg(null)
    try {
      const r = await sendSavedAlertNow()
      setMsg({ ok: r.changes ? `Enviado a ${user.email}` : `Enviado a ${user.email}: sin cambios` })
    } catch (e) { setMsg({ error: e.message }) } finally { setBusy(null) }
  }

  return (
    <section className="alert-card">
      <div className="alert-head">
        <span className="alert-title"><Bell size={16} /> {away ? 'Avisos de licitaciones guardadas' : 'Avisos por email'}</span>
        <label className="sub-switch" title={on ? 'Pausar los avisos' : 'Activar los avisos'}>
          <input type="checkbox" role="switch" className="switch" aria-label="Avisos por email" checked={on}
            disabled={busy === 'toggle'} onChange={toggle} />
        </label>
      </div>

      {!on && (
        <div className="alert-sum">
          Recibe un email cuando cambie una de tus licitaciones guardadas o esté a punto de cerrar.
          {away && <button type="button" className="btn-link" onClick={() => goAccount('guardadas?formato')}>Configurar <ChevronRight size={13} /></button>}
        </div>
      )}
      {on && (
        <div className="alert-sum">
          <span>{sendText(a)}</span>·<span>{changesText(a)}</span>
          {a.remind_days > 0 && <>·<span>aviso {a.remind_days} día{a.remind_days === 1 ? '' : 's'} antes del cierre</span></>}
          <button type="button" className="btn-link" onClick={() => goAccount('guardadas?formato')}>
            {away ? <>Configurar <ChevronRight size={13} /></> : 'Editar'}
          </button>
          {state.email_configured && (
            <button type="button" className="btn-link" onClick={sendNow} disabled={busy === 'send'}>
              {busy === 'send' ? <LoaderCircle size={13} className="spinner" /> : <Send size={13} />} Enviar ahora
            </button>
          )}
        </div>
      )}
      {msg && (msg.error ? <div className="err small">{msg.error}</div> : <div className="ok-msg"><Check size={14} /> {msg.ok}</div>)}
    </section>
  )
}
