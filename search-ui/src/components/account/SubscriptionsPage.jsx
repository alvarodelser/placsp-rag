// Alertas: the saved searches and how often each emails its new results, then the format of every email
// (EmailFormat). Searches are added from the search page ("Guardar búsqueda"); here they are renamed,
// rescheduled, deleted, and their novedades seen as the next email (from which they are sent on demand or
// reopened in the search). The criteria show as on the search page: one line, details on hover.
import { useEffect, useState } from 'react'
import { listSearches, updateSearch, deleteSearch, fetchSearchEmail, sendSearchNow } from '../../api.js'
import { useAuth } from '../../AuthContext.jsx'
import { ArrowRight, Bell, Pencil, Trash2, Send, Mail, Search, LoaderCircle, Check, X, Clock } from '../../icons.js'
import FilterTally from '../FilterTally.jsx'
import ScheduleFields from './ScheduleFields.jsx'
import EmailFormat, { MailWindow } from './EmailFormat.jsx'
import SavedAlert from './SavedAlert.jsx'
import ConfirmDialog from '../ConfirmDialog.jsx'
import { scheduleText, formatDate, DEFAULT_SCHEDULE } from './schedule.js'
import { goAccount, goSearch } from './route.js'

const SCHEDULE_KEYS = ['frequency', 'weekday', 'month_day', 'hour', 'max_results', 'skip_empty']
const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]))
// The hour is already in the schedule text: the next send is just its day.
const nextDay = (iso) => new Date(iso).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' })

const TARGET = { company: 'empresa ', authority: 'órgano ' }

// The next email of a saved search, as it would go now, in a mail window whose title bar holds what can be
// done with it: open it in the search, send it now.
function NextEmail({ sub, tools }) {
  const [state, setState] = useState({ loading: true })
  useEffect(() => {
    fetchSearchEmail(sub.id).then(setState).catch((e) => setState({ error: e.message }))
  }, [sub.id])
  const active = sub.frequency !== 'off'
  const since = state.since && formatDate(state.since)
  return (
    <section className="sub-mail" aria-label="Próximo email">
      <div className="em-preview-cap">
        {state.loading ? <><LoaderCircle size={14} className="spinner" /> Buscando novedades…</>
          : <><Mail size={14} />
            {state.total ? <span><b>{state.total}</b> {state.total === 1 ? 'novedad' : 'novedades'}{since && ` desde el ${since}`}</span>
              : <span>Nada nuevo{since && ` desde el ${since}`}{active && sub.skip_empty && <span className="muted"> · no se enviará email</span>}</span>}
          </>}
      </div>
      {!state.loading && <MailWindow subject={state.subject} html={state.html} error={state.error} tools={tools}
        when={active && sub.next_send_at ? nextDay(sub.next_send_at) : 'ahora'} />}
    </section>
  )
}

function SubscriptionCard({ sub, user, emailConfigured, onChange, onDelete, onOpen }) {
  const [editing, setEditing] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState(sub.name)
  const [schedule, setSchedule] = useState(pick(sub, SCHEDULE_KEYS))
  const [preview, setPreview] = useState(false)
  const [busy, setBusy] = useState(null)
  const [msg, setMsg] = useState(null)
  const [confirming, setConfirming] = useState(false)
  const active = sub.frequency !== 'off'

  async function act(kind, fn, okMsg) {
    setBusy(kind); setMsg(null)
    try {
      const r = await fn()
      if (okMsg) setMsg({ ok: typeof okMsg === 'function' ? okMsg(r) : okMsg })
      return r
    } catch (e) {
      setMsg({ error: e.message })
      return undefined
    } finally {
      setBusy(null)
    }
  }
  async function saveSchedule() {
    const r = await act('schedule', () => updateSearch(sub.id, schedule))
    if (r) { onChange(r); setEditing(false) }
  }
  async function saveName(e) {
    e.preventDefault()
    const r = await act('name', () => updateSearch(sub.id, { name }))
    if (r) { onChange(r); setRenaming(false) }
  }
  async function toggle() {
    const next = active ? { frequency: 'off' } : { frequency: sub._lastFrequency || DEFAULT_SCHEDULE.frequency }
    const r = await act('toggle', () => updateSearch(sub.id, next))
    if (r) { onChange({ ...r, _lastFrequency: active ? sub.frequency : undefined }); setSchedule(pick(r, SCHEDULE_KEYS)) }
  }
  async function sendNow() {
    const r = await act('send', () => sendSearchNow(sub.id),
      (res) => (res.new ? `Enviado a ${user.email} (${res.new} nueva${res.new === 1 ? '' : 's'})` : `Enviado a ${user.email}: sin novedades`))
    if (r) onChange({ ...sub, last_sent_at: new Date().toISOString() })
  }
  async function remove() {
    setConfirming(false)
    const r = await act('delete', () => deleteSearch(sub.id))
    if (r) onDelete(sub.id)
  }

  const terms = (sub.state?.terms || []).filter((t) => t.text?.trim())
  const hasFilters = sub.state?.filters?.groups?.length > 0
  const tools = (
    <>
      <button type="button" className="em-tool" onClick={() => onOpen(sub)}><Search size={14} /> Abrir en la búsqueda</button>
      {emailConfigured && active && (
        <button type="button" className="em-tool" onClick={sendNow} disabled={busy === 'send'}>
          {busy === 'send' ? <LoaderCircle size={14} className="spinner" /> : <Send size={14} />} Enviar ahora
        </button>
      )}
    </>
  )

  return (
    <article className={`sub-card${active ? '' : ' paused'}`}>
      <div className="sub-head">
        {renaming ? (
          <form className="sub-rename" onSubmit={saveName}>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus required aria-label="Nombre" />
            <button type="submit" className="icon-btn solid" aria-label="Guardar nombre" disabled={busy === 'name'}><Check size={16} /></button>
            <button type="button" className="icon-btn" aria-label="Cancelar" onClick={() => { setRenaming(false); setName(sub.name) }}><X size={16} /></button>
          </form>
        ) : (
          <h3>
            <button type="button" className="sub-open" onClick={() => onOpen(sub)} title="Abrir en la búsqueda">
              {sub.name} <ArrowRight size={15} className="sub-open-arrow" aria-hidden="true" />
            </button>
            <button type="button" className="icon-btn sub-rename-btn" aria-label="Renombrar" title="Renombrar" onClick={() => setRenaming(true)}><Pencil size={14} /></button>
          </h3>
        )}
        <label className="sub-switch" title={active ? 'Pausar los emails' : 'Activar los emails'}>
          <span>Emails</span>
          <input type="checkbox" role="switch" className="switch" checked={active} disabled={busy === 'toggle'}
            onChange={toggle} aria-label="Emails" />
        </label>
      </div>

      {(terms.length > 0 || hasFilters) && (
        <div className="meta sub-tally">
          {terms.length > 0 && (
            <button type="button" className="sub-terms" onClick={() => onOpen(sub)} title="Abrir en la búsqueda">
              {terms.map((t, i) => <span className="ss-chip term" key={i}>{TARGET[t.target] || ''}{t.text}</span>)}
            </button>
          )}
          {hasFilters && <FilterTally state={sub.state.filters} onEdit={() => onOpen(sub)}
            lead={<span className="meta-lead">{terms.length ? ' filtrado por ' : 'Filtrado por '}</span>} />}
        </div>
      )}

      {editing ? (
        <div className="sub-edit">
          <ScheduleFields value={schedule} onChange={setSchedule} />
          <div className="acc-form-actions">
            <button type="button" className="btn-ghost" onClick={() => { setEditing(false); setSchedule(pick(sub, SCHEDULE_KEYS)) }}>Cancelar</button>
            <button type="button" onClick={saveSchedule} disabled={busy === 'schedule'}>Guardar</button>
          </div>
        </div>
      ) : (
        <div className="sub-foot">
          <span className="sub-sched">
            {active ? (
              <>
                <Clock size={14} /> {scheduleText(sub)}
                {sub.next_send_at && <span className="muted"> · próximo {nextDay(sub.next_send_at)}</span>}
                <button type="button" className="btn-link" onClick={() => setEditing(true)}>Editar</button>
              </>
            ) : <span className="muted">Sin emails</span>}
          </span>
          <span className="sub-actions">
            <button type="button" className={`btn-ghost sm${preview ? ' on' : ''}`} aria-expanded={preview}
              onClick={() => setPreview(!preview)}><Mail size={14} /> Novedades</button>
            <button type="button" className="icon-btn danger" onClick={() => setConfirming(true)} disabled={busy === 'delete'}
              aria-label="Eliminar alerta" title="Eliminar alerta"><Trash2 size={16} /></button>
          </span>
        </div>
      )}
      {msg && (msg.error ? <div className="err small">{msg.error}</div> : <div className="ok-msg"><Check size={14} /> {msg.ok}</div>)}
      {preview && <NextEmail sub={sub} tools={tools} />}
      {confirming && (
        <ConfirmDialog title={`¿Eliminar «${sub.name}»?`} confirmLabel="Eliminar" onConfirm={remove} onCancel={() => setConfirming(false)}>
          Dejarás de recibir sus emails. La búsqueda guardada se borra.
        </ConfirmDialog>
      )}
    </article>
  )
}

export default function SubscriptionsPage({ onOpenSearch }) {
  const { user } = useAuth()
  const [state, setState] = useState({ loading: true })

  useEffect(() => {
    listSearches().then((d) => {
      setState({ items: d.items, emailConfigured: d.email_configured })
      // "Abrir la búsqueda" in a digest email links here with ?abrir=<id>.
      const id = Number(new URLSearchParams(window.location.hash.split('?')[1] || '').get('abrir'))
      const sub = id && d.items.find((s) => s.id === id)
      if (sub) onOpenSearch(sub)
    }).catch((e) => setState({ error: e.message }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const setItems = (fn) => setState((s) => ({ ...s, items: fn(s.items) }))

  if (state.loading) return <div className="acc-loading"><LoaderCircle size={26} className="spinner" /> Cargando…</div>
  if (state.error) return <div className="err">{state.error}</div>
  const items = state.items
  const nActive = items.filter((s) => s.frequency !== 'off').length

  return (
    <div className="acc-page">
      <div className="acc-page-head">
        <div>
          <h2>Alertas</h2>
          <p className="muted">
            Las novedades de tus búsquedas guardadas, por email a <b>{user.email}</b>
            {items.length > 0 && ` · ${nActive} de ${items.length} activas`}
          </p>
        </div>
      </div>

      {!state.emailConfigured && (
        <div className="note warn">El envío de emails aún no está disponible. Tus alertas empezarán a enviarse en cuanto lo esté.</div>
      )}
      {user.email_notifications === false && (
        <div className="note warn">Tienes los emails desactivados en <button type="button" className="btn-link inline" onClick={() => goAccount('perfil')}>Mi perfil</button>.</div>
      )}

      {/* The saved licitaciones' alert: switched here, set up on top of Licitaciones guardadas. */}
      <SavedAlert away />

      {items.length === 0 ? (
        <div className="acc-empty">
          <Bell size={40} strokeWidth={1.5} />
          <p>Aún no tienes alertas</p>
          <span className="muted">Pulsa «Guardar búsqueda», junto a Filtros, para recibir sus novedades por email.</span>
          <button type="button" onClick={goSearch}><Search size={15} /> Ir a la búsqueda</button>
        </div>
      ) : items.map((s) => (
        <SubscriptionCard key={s.id} sub={s} user={user} emailConfigured={state.emailConfigured}
          onChange={(n) => setItems((xs) => xs.map((x) => (x.id === n.id ? { ...x, ...n } : x)))}
          onDelete={(id) => setItems((xs) => xs.filter((x) => x.id !== id))}
          onOpen={onOpenSearch} />
      ))}

      <EmailFormat />
    </div>
  )
}
