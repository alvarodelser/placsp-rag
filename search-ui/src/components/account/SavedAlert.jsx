// The alert of the saved licitaciones: an email, at its schedule, with what changed in each since
// it was last told (status, deadline, award, amounts) and the deadlines about to close.
import { useEffect, useState } from 'react'
import { getEmailSettings, updateEmailSettings, sendSavedAlertNow } from '../../api.js'
import { useAuth } from '../../AuthContext.jsx'
import { Bell, Check, LoaderCircle, Send } from '../../icons.js'
import ScheduleFields from './ScheduleFields.jsx'
import { DEFAULT_SCHEDULE, scheduleText } from './schedule.js'
import { goAccount } from './route.js'

const CHANGES = [['status', 'Estado'], ['deadline', 'Plazo'], ['award', 'Adjudicación'], ['amount', 'Importe']]
const REMIND = [[0, 'No'], [1, '1 día antes'], [3, '3 días antes'], [7, '7 días antes']]
const SCHEDULE_KEYS = ['frequency', 'weekday', 'month_day', 'hour']
const pick = (o) => Object.fromEntries(SCHEDULE_KEYS.map((k) => [k, o[k]]))

function changesText(a) {
  const ls = CHANGES.filter(([c]) => a.changes.includes(c)).map(([, l]) => l.toLowerCase())
  return ls.length === CHANGES.length ? 'Cualquier cambio' : ls.length ? `Cambios de ${ls.join(', ')}` : 'Solo cierres'
}

export default function SavedAlert() {
  const { user } = useAuth()
  const [state, setState] = useState(null)
  const [edit, setEdit] = useState(null)
  const [busy, setBusy] = useState(null)
  const [msg, setMsg] = useState(null)

  useEffect(() => { getEmailSettings().then(setState).catch((e) => setMsg({ error: e.message })) }, [])
  if (!state) return null
  const a = state.saved_alert
  const on = a.frequency !== 'off'

  async function save(patch, kind = 'save') {
    setBusy(kind); setMsg(null)
    try {
      const d = await updateEmailSettings({ saved_alert: patch })
      setState(d); setEdit(null)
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
        <span className="alert-title"><Bell size={16} /> Avisos por email</span>
        <label className="sub-switch" title={on ? 'Pausar los avisos' : 'Activar los avisos'}>
          <input type="checkbox" role="switch" className="switch" aria-label="Avisos por email" checked={on}
            disabled={busy === 'toggle'}
            onChange={() => save({ frequency: on ? 'off' : DEFAULT_SCHEDULE.frequency }, 'toggle')} />
        </label>
      </div>

      {!on && !edit && <div className="alert-sum">Recibe un email cuando cambie una de tus licitaciones guardadas o esté a punto de cerrar.</div>}
      {on && !edit && (
        <div className="alert-sum">
          <span>{scheduleText(a)}</span>·<span>{changesText(a)}</span>
          {a.remind_days > 0 && <>·<span>aviso {a.remind_days} día{a.remind_days === 1 ? '' : 's'} antes del cierre</span></>}
          <button type="button" className="btn-link" onClick={() => setEdit({ ...pick(a), changes: a.changes, remind_days: a.remind_days })}>Editar</button>
          {state.email_configured && (
            <button type="button" className="btn-link" onClick={sendNow} disabled={busy === 'send'}>
              {busy === 'send' ? <LoaderCircle size={13} className="spinner" /> : <Send size={13} />} Enviar ahora
            </button>
          )}
          <button type="button" className="btn-link" onClick={() => goAccount('emails')}>Formato</button>
        </div>
      )}

      {edit && (
        <div className="alert-edit">
          <ScheduleFields value={{ ...edit, max_results: 20, skip_empty: true }} compact noOff
            onChange={(v) => setEdit({ ...edit, ...pick(v) })} />
          <div className="em-row top">
            <span className="em-label">Avisar de</span>
            <div className="em-chips">
              {CHANGES.map(([c, l]) => {
                const has = edit.changes.includes(c)
                return (
                  <button type="button" key={c} aria-pressed={has} className={`em-chip${has ? ' on' : ''}`}
                    onClick={() => setEdit({ ...edit, changes: has ? edit.changes.filter((x) => x !== c) : [...edit.changes, c] })}>{l}</button>
                )
              })}
            </div>
          </div>
          <div className="em-row">
            <span className="em-label">Cierre</span>
            <select aria-label="Recordar el cierre" value={edit.remind_days} onChange={(e) => setEdit({ ...edit, remind_days: Number(e.target.value) })}>
              {REMIND.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
          <div className="acc-form-actions">
            <button type="button" className="btn-ghost" onClick={() => setEdit(null)}>Cancelar</button>
            <button type="button" onClick={() => save(edit)} disabled={busy === 'save'}>Guardar</button>
          </div>
        </div>
      )}
      {msg && (msg.error ? <div className="err small">{msg.error}</div> : <div className="ok-msg"><Check size={14} /> {msg.ok}</div>)}
    </section>
  )
}
