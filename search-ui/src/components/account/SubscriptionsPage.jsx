// Suscripciones: the saved searches and how often each emails its new results. Searches are
// added from the search page ("Guardar búsqueda"); here they are renamed, rescheduled, previewed,
// sent on demand, reopened in the search or deleted.
import { useEffect, useState } from 'react'
import { listSearches, updateSearch, deleteSearch, previewSearch, sendSearchNow, emailPreviewUrl } from '../../api.js'
import { useAuth } from '../../AuthContext.jsx'
import { Bell, BellOff, BellPlus, Pencil, Trash2, Send, Eye, Search, LoaderCircle, Check, X, ExternalLink, Clock, Mail } from '../../icons.js'
import { money } from '../../format.js'
import SearchSummary from './SearchSummary.jsx'
import ScheduleFields from './ScheduleFields.jsx'
import { scheduleText, formatDateTime, formatDate, DEFAULT_SCHEDULE } from './schedule.js'
import { goAccount, goSearch } from './route.js'

const SCHEDULE_KEYS = ['frequency', 'weekday', 'month_day', 'hour', 'max_results', 'skip_empty']
const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]))

function Preview({ sub }) {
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
        {total
          ? <><b>{total}</b> {total === 1 ? 'licitación nueva' : 'licitaciones nuevas'} desde el {formatDate(since)} que aún no te hemos enviado</>
          : <>Nada nuevo desde el {formatDate(since)}</>}
        {total > items.length && <span className="muted"> · el email llevará las {items.length} primeras</span>}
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
    const r = await act('schedule', () => updateSearch(sub.id, schedule), 'Avisos actualizados')
    if (r) { onChange(r); setEditing(false) }
  }
  async function saveName(e) {
    e.preventDefault()
    const r = await act('name', () => updateSearch(sub.id, { name }))
    if (r) { onChange(r); setRenaming(false) }
  }
  async function toggle() {
    const next = active ? { frequency: 'off' } : { frequency: sub._lastFrequency || DEFAULT_SCHEDULE.frequency }
    const r = await act('toggle', () => updateSearch(sub.id, next), active ? 'Avisos pausados' : 'Avisos activados')
    if (r) { onChange({ ...r, _lastFrequency: active ? sub.frequency : undefined }); setSchedule(pick(r, SCHEDULE_KEYS)) }
  }
  async function sendNow() {
    const r = await act('send', () => sendSearchNow(sub.id),
      (res) => (res.new ? `Enviado a ${user.email} (${res.new} nueva${res.new === 1 ? '' : 's'})` : `Enviado a ${user.email}: sin novedades`))
    if (r) onChange({ ...sub, last_sent_at: new Date().toISOString() })
  }
  async function remove() {
    if (!window.confirm(`¿Eliminar «${sub.name}»? Dejarás de recibir sus emails.`)) return
    const r = await act('delete', () => deleteSearch(sub.id))
    if (r) onDelete(sub.id)
  }

  return (
    <article className={`sub-card${active ? '' : ' paused'}`}>
      <div className="sub-head">
        {renaming ? (
          <form className="sub-rename" onSubmit={saveName}>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus required />
            <button type="submit" className="icon-btn solid" aria-label="Guardar nombre" disabled={busy === 'name'}><Check size={16} /></button>
            <button type="button" className="icon-btn" aria-label="Cancelar" onClick={() => { setRenaming(false); setName(sub.name) }}><X size={16} /></button>
          </form>
        ) : (
          <h3>
            {sub.name}
            <button type="button" className="icon-btn" aria-label="Renombrar" title="Renombrar" onClick={() => setRenaming(true)}><Pencil size={14} /></button>
          </h3>
        )}
        <button type="button" className={`sub-pill${active ? ' on' : ''}`} onClick={toggle} disabled={busy === 'toggle'}
          title={active ? 'Pausar los emails' : 'Activar los emails'}>
          {active ? <><Bell size={13} /> Activa</> : <><BellOff size={13} /> Pausada</>}
        </button>
      </div>

      <SearchSummary state={sub.state} />

      {editing ? (
        <div className="sub-edit">
          <ScheduleFields value={schedule} onChange={setSchedule} />
          <div className="acc-form-actions">
            <button type="button" className="btn-ghost" onClick={() => { setEditing(false); setSchedule(pick(sub, SCHEDULE_KEYS)) }}>Cancelar</button>
            <button type="button" onClick={saveSchedule} disabled={busy === 'schedule'}>Guardar avisos</button>
          </div>
        </div>
      ) : (
        <div className="sub-sched">
          <span className="sub-sched-main"><Clock size={14} /> {scheduleText(sub)}</span>
          {active && sub.next_send_at && <span>Próximo envío: {formatDateTime(sub.next_send_at)}</span>}
          <span>{sub.last_sent_at ? `Último envío: ${formatDateTime(sub.last_sent_at)}` : 'Aún sin envíos'}</span>
          {active && <span>Hasta {sub.max_results} resultados{sub.skip_empty ? ', solo si hay novedades' : ''}</span>}
          <button type="button" className="btn-link" onClick={() => setEditing(true)}>Cambiar periodicidad</button>
        </div>
      )}

      <div className="sub-actions">
        <button type="button" className="btn-ghost sm" onClick={() => onOpen(sub)}><Search size={14} /> Abrir en la búsqueda</button>
        <button type="button" className={`btn-ghost sm${preview ? ' on' : ''}`} onClick={() => setPreview(!preview)}><Eye size={14} /> Novedades ahora</button>
        <a className="btn-ghost sm as-btn" href={emailPreviewUrl(sub.id)} target="_blank" rel="noopener noreferrer"
          title="Cómo se ve el email, con los resultados de ahora"><Mail size={14} /> Ver email</a>
        <button type="button" className="btn-ghost sm" onClick={sendNow} disabled={!emailConfigured || busy === 'send'}
          title={emailConfigured ? `Enviar el email ahora a ${user.email}` : 'El envío de emails no está configurado en el servidor'}>
          {busy === 'send' ? <LoaderCircle size={14} className="spinner" /> : <Send size={14} />} Enviar ahora
        </button>
        <span className="spacer" />
        <button type="button" className="btn-ghost sm danger" onClick={remove} disabled={busy === 'delete'}><Trash2 size={14} /> Eliminar</button>
      </div>
      {msg && (msg.error ? <div className="err small">{msg.error}</div> : <div className="ok-msg"><Check size={14} /> {msg.ok}</div>)}
      {preview && <Preview sub={sub} />}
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
          <h2>Suscripciones</h2>
          <p className="muted">
            Búsquedas guardadas que te envían por email las licitaciones nuevas a <b>{user.email}</b>.
            {items.length > 0 && ` ${nActive} de ${items.length} con avisos activos.`}
          </p>
        </div>
        <button type="button" onClick={goSearch}><BellPlus size={16} /> Nueva suscripción</button>
      </div>

      {!state.emailConfigured && (
        <div className="note warn">El envío de emails aún no está configurado en el servidor (SMTP). Puedes crear y ajustar suscripciones; empezarán a enviarse cuando se configure.</div>
      )}
      {user.email_notifications === false && (
        <div className="note warn">Tienes los emails desactivados en <button type="button" className="btn-link inline" onClick={() => goAccount('perfil')}>Mi perfil</button>: no recibirás ninguna suscripción hasta que los actives.</div>
      )}

      {items.length === 0 ? (
        <div className="acc-empty">
          <Bell size={40} strokeWidth={1.5} />
          <p>Aún no tienes búsquedas guardadas</p>
          <ol>
            <li>Haz una búsqueda: escribe términos y aplica <b>Filtros</b>.</li>
            <li>Pulsa <b>Guardar búsqueda</b> junto al botón Buscar.</li>
            <li>Elige la periodicidad: diaria, semanal o mensual.</li>
          </ol>
          <button type="button" onClick={goSearch}><ExternalLink size={15} /> Ir a la búsqueda</button>
        </div>
      ) : items.map((s) => (
        <SubscriptionCard key={s.id} sub={s} user={user} emailConfigured={state.emailConfigured}
          onChange={(n) => setItems((xs) => xs.map((x) => (x.id === n.id ? { ...x, ...n } : x)))}
          onDelete={(id) => setItems((xs) => xs.filter((x) => x.id !== id))}
          onOpen={onOpenSearch} />
      ))}
    </div>
  )
}
