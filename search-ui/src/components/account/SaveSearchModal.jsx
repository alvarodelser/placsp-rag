// "Guardar búsqueda": keeps the current terms and filters as a saved search and sets how often
// its new results are emailed (a subscription). Opened from the search page.
import { useState } from 'react'
import { createSearch } from '../../api.js'
import { stateToParams, termsToParams } from '../../filters.js'
import { useAuth } from '../../AuthContext.jsx'
import { BellPlus, X, LoaderCircle, Check } from '../../icons.js'
import ScheduleFields from './ScheduleFields.jsx'
import SearchSummary from './SearchSummary.jsx'
import { DEFAULT_SCHEDULE, defaultName, scheduleText, summaryLines } from './schedule.js'
import { goAccount } from './route.js'

export function searchPayload(filters, terms) {
  const liveTerms = terms.filter((t) => t.text.trim())
  return {
    state: { filters, terms: liveTerms, summary: summaryLines(filters, liveTerms) },
    params: { ...stateToParams(filters), ...termsToParams(liveTerms) },
  }
}

export default function SaveSearchModal({ filters, terms, onClose }) {
  const { user } = useAuth()
  const [name, setName] = useState(() => defaultName(filters, terms))
  const [schedule, setSchedule] = useState(DEFAULT_SCHEDULE)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [saved, setSaved] = useState(null)
  const payload = searchPayload(filters, terms)

  async function submit(e) {
    e.preventDefault()
    setBusy(true); setError(null)
    try {
      setSaved(await createSearch({ name, ...schedule, ...payload }))
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal" role="dialog" aria-label="Guardar búsqueda">
        <div className="modal-head">
          <div className="modal-title"><BellPlus size={18} /> Guardar búsqueda</div>
          <button type="button" className="icon-btn" aria-label="Cerrar" onClick={onClose}><X size={18} /></button>
        </div>

        {saved ? (
          <div className="modal-body done">
            <div className="done-ico"><Check size={22} /></div>
            <p><b>«{saved.name}»</b> guardada.</p>
            <p className="muted">
              {saved.frequency === 'off'
                ? 'No enviará emails; puedes activarlos en Suscripciones.'
                : <>{scheduleText(saved)} recibirás en <b>{user?.email}</b> las licitaciones nuevas que encajen.</>}
            </p>
            <div className="modal-actions">
              <button type="button" className="btn-ghost" onClick={onClose}>Seguir buscando</button>
              <button type="button" onClick={() => { onClose(); goAccount('suscripciones') }}>Ver suscripciones</button>
            </div>
          </div>
        ) : (
          <form className="modal-body" onSubmit={submit}>
            <label className="field">
              <span>Nombre</span>
              <input type="text" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required autoFocus />
            </label>
            <div className="field">
              <span>Criterios</span>
              <div className="modal-summary"><SearchSummary state={payload.state} /></div>
            </div>
            <div className="field">
              <span>Avisos por email</span>
              <ScheduleFields value={schedule} onChange={setSchedule} />
              <small className="muted">
                {schedule.frequency === 'off'
                  ? 'Se guardará para reabrirla cuando quieras.'
                  : `${scheduleText(schedule)} (hora peninsular), a ${user?.email}: solo las licitaciones nuevas o actualizadas desde el último envío.`}
              </small>
            </div>
            {error && <div className="err">{error}</div>}
            <div className="modal-actions">
              <button type="button" className="btn-ghost" onClick={onClose}>Cancelar</button>
              <button type="submit" disabled={busy || !name.trim()}>
                {busy ? <><LoaderCircle size={15} className="spinner" /> Guardando…</> : 'Guardar'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
