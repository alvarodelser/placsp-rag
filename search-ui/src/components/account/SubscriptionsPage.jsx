// Búsquedas guardadas y suscripciones: the saved searches and how often each emails its new results, then the
// format of every email (EmailFormat). Searches are added from the search page ("Guardar búsqueda");
// here they are renamed, rescheduled, previewed, sent on demand, reopened in the search or deleted.
import { useEffect, useState } from 'react'
import { listSearches, updateSearch, deleteSearch, previewSearch, sendSearchNow, emailPreviewUrl } from '../../api.js'
import { useAuth } from '../../AuthContext.jsx'
import { Bell, Pencil, Trash2, Send, Eye, Search, LoaderCircle, Check, X, Clock } from '../../icons.js'
import { money } from '../../format.js'
import SearchSummary from './SearchSummary.jsx'
import FilterTally from '../FilterTally.jsx'
import ScheduleFields from './ScheduleFields.jsx'
import EmailFormat from './EmailFormat.jsx'
import ConfirmDialog from '../ConfirmDialog.jsx'
import { scheduleText, formatDate, DEFAULT_SCHEDULE } from './schedule.js'
import { goAccount, goSearch } from './route.js'

const SCHEDULE_KEYS = ['frequency', 'weekday', 'month_day', 'hour', 'max_results', 'skip_empty']
const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]))
// The hour is already in the schedule text: the next send is just its day.
const nextDay = (iso) => new Date(iso).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' })

function Preview({ sub, sendButton }) {
  const [state, setState] = useState({ loading: true })
  useEffect(() => {
    previewSearch(sub.id).then((d) => setState({ data: d })).catch((e) => setState({ error: e.message }))
  }, [sub.id])
  if (state.loading) return <div className="sub-preview muted"><LoaderCircle size={16} className="spinner" /> Buscando novedades…</div>
  if (state.error) return <div className="sub-preview"><div className="err small">{state.error}</div></div>
  const { items, total, since } = state.data
  return (
    <div className="sub-preview">
      <div className="sub-preview-head">
        <span>
          {total
            ? <><b>{total}</b> {total === 1 ? 'nueva' : 'nuevas'} desde el {formatDate(since)}</>
            : <>Nada nuevo desde el {formatDate(since)}</>}
          {total > items.length && <span className="muted"> · el email lleva las {items.length} primeras</span>}
        </span>
        <span className="sub-preview-acts">
          <a className="btn-link" href={emailPreviewUrl(sub.id)} target="_blank" rel="noopener noreferrer">Ver el email</a>
          {sendButton}
        </span>
      </div>
      {items.map((h) => (
        <div className="sub-hit" key={h._id || h.syndication_id}>
          <div className="sub-hit-title">
            {h.source_url ? <a href={h.source_url} target="_blank" rel="noopener noreferrer">{h.title || h.syndication_id}</a> : (h.title || h.syndication_id)}
          </div>
          <div className="sub-hit-meta">
            {[h.contracting_authority, money(h.budget_amount), h.status_label].filter(Boolean).join(' · ')}
          </div>
        </div>
      ))}
    </div>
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

  const sendButton = emailConfigured && (
    <button type="button" className="btn-ghost sm" onClick={sendNow} disabled={busy === 'send'}>
      {busy === 'send' ? <LoaderCircle size={14} className="spinner" /> : <Send size={14} />} Enviar ahora
    </button>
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
            {sub.name}
            <button type="button" className="icon-btn sub-rename-btn" aria-label="Renombrar" title="Renombrar" onClick={() => setRenaming(true)}><Pencil size={14} /></button>
          </h3>
        )}
        <label className="sub-switch" title={active ? 'Pausar los emails' : 'Activar los emails'}>
          <span>Emails</span>
          <input type="checkbox" role="switch" className="switch" checked={active} disabled={busy === 'toggle'}
            onChange={toggle} aria-label="Emails" />
        </label>
      </div>

      {sub.state?.filters?.groups?.length > 0 && (
        <div className="meta sub-tally">
          <FilterTally state={sub.state.filters} onEdit={() => onOpen(sub)} lead={<span className="meta-lead">Filtrado por </span>} />
        </div>
      )}
      <SearchSummary state={sub.state} />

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
            <button type="button" className="btn-ghost sm" onClick={() => onOpen(sub)}><Search size={14} /> Abrir en la búsqueda</button>
            <button type="button" className={`btn-ghost sm${preview ? ' on' : ''}`} aria-pressed={preview}
              onClick={() => setPreview(!preview)}><Eye size={14} /> Novedades</button>
            <button type="button" className="icon-btn danger" onClick={() => setConfirming(true)} disabled={busy === 'delete'}
              aria-label="Eliminar suscripción" title="Eliminar suscripción"><Trash2 size={16} /></button>
          </span>
        </div>
      )}
      {msg && (msg.error ? <div className="err small">{msg.error}</div> : <div className="ok-msg"><Check size={14} /> {msg.ok}</div>)}
      {preview && <Preview sub={sub} sendButton={active && sendButton} />}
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
          <h2>Búsquedas guardadas y suscripciones</h2>
          <p className="muted">
            Novedades de tus búsquedas guardadas, a <b>{user.email}</b>
            {items.length > 0 && ` · ${nActive} de ${items.length} activas`}
          </p>
        </div>
      </div>

      {!state.emailConfigured && (
        <div className="note warn">El envío de emails aún no está disponible. Tus suscripciones empezarán a enviarse en cuanto lo esté.</div>
      )}
      {user.email_notifications === false && (
        <div className="note warn">Tienes los emails desactivados en <button type="button" className="btn-link inline" onClick={() => goAccount('perfil')}>Mi perfil</button>.</div>
      )}

      {items.length === 0 ? (
        <div className="acc-empty">
          <Bell size={40} strokeWidth={1.5} />
          <p>Aún no tienes suscripciones</p>
          <span className="muted">Pulsa «Guardar búsqueda», junto a Filtros, para recibir sus novedades.</span>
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
