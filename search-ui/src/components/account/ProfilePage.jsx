// Mi perfil: personal details, email notifications, password and sessions, data export and
// account deletion.
import { useEffect, useState } from 'react'
import { useAuth } from '../../AuthContext.jsx'
import { updateProfile, changePassword, logoutAll, deleteAccount, exportUrl } from '../../api.js'
import { UserRound, Bell, KeyRound, Monitor, Download, Trash2, Check, LoaderCircle, Bookmark, Clock, Building2 } from '../../icons.js'
import { formatDate, formatDateTime } from './schedule.js'
import { goAccount } from './route.js'
import ConfirmDialog from '../ConfirmDialog.jsx'

function Section({ icon: Icon, title, desc, children, danger = false }) {
  return (
    <section className={`acc-section${danger ? ' danger' : ''}`}>
      <div className="acc-section-head">
        <Icon size={18} />
        <div>
          <h3>{title}</h3>
          {desc && <p>{desc}</p>}
        </div>
      </div>
      <div className="acc-section-body">{children}</div>
    </section>
  )
}

function Status({ state }) {
  if (!state) return null
  if (state.error) return <div className="err small">{state.error}</div>
  if (state.ok) return <span className="ok-msg"><Check size={14} /> {state.ok}</span>
  return null
}

function useAction() {
  const [state, setState] = useState(null)
  const [busy, setBusy] = useState(false)
  async function run(fn, okMsg) {
    setBusy(true); setState(null)
    try {
      const r = await fn()
      setState({ ok: okMsg })
      return r
    } catch (e) {
      setState({ error: e.message })
      return undefined
    } finally {
      setBusy(false)
    }
  }
  return { state, busy, run, setState }
}

export default function ProfilePage() {
  const { user, setUser, reloadUser } = useAuth()
  const [name, setName] = useState(user?.display_name || '')
  const nameAct = useAction()
  const notifAct = useAction()
  const nifAct = useAction()
  const [nif, setNif] = useState(user?.company_nif || '')
  const pwAct = useAction()
  const sessAct = useAction()
  const [confirmAll, setConfirmAll] = useState(false)
  const delAct = useAction()
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' })
  const [del, setDel] = useState({ open: false, password: '', confirm: '' })

  useEffect(() => {
    reloadUser().then((u) => { setName(u.display_name); setNif(u.company_nif || '') }).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!user) return null
  const stats = user.stats || {}
  const initial = (user.display_name || user.email || '?')[0].toUpperCase()
  const pwMismatch = pw.confirm && pw.next !== pw.confirm

  async function saveName(e) {
    e.preventDefault()
    const u = await nameAct.run(() => updateProfile({ display_name: name }), 'Guardado')
    if (u) setUser(u)
  }
  async function saveNif(e) {
    e.preventDefault()
    const u = await nifAct.run(() => updateProfile({ company_nif: nif.trim() }), nif.trim() ? 'Guardado: tus sugerencias se recalculan' : 'CIF quitado')
    if (u) { setUser(u); setNif(u.company_nif || '') }
  }
  async function toggleNotif(on) {
    const u = await notifAct.run(() => updateProfile({ email_notifications: on }),
      on ? 'Emails activados' : 'Emails desactivados')
    if (u) setUser(u)
  }
  async function savePassword(e) {
    e.preventDefault()
    if (pw.next !== pw.confirm) return
    const r = await pwAct.run(() => changePassword(pw.current, pw.next), 'Contraseña cambiada. Se han cerrado las demás sesiones.')
    if (r) { setPw({ current: '', next: '', confirm: '' }); reloadUser().catch(() => {}) }
  }
  async function closeAll() {
    setConfirmAll(false)
    const r = await sessAct.run(() => logoutAll(), 'Sesiones cerradas')
    if (r) setUser(null)
  }
  async function removeAccount(e) {
    e.preventDefault()
    const r = await delAct.run(() => deleteAccount(del.password), 'Cuenta eliminada')
    if (r) setUser(null)
  }

  return (
    <div className="acc-page">
      <div className="profile-card">
        <span className="profile-avatar">{initial}</span>
        <div className="profile-id">
          <h2>{user.display_name}</h2>
          <div className="muted">{user.email}</div>
          <div className="profile-dates">
            {user.created_at && <span>Miembro desde {formatDate(user.created_at)}</span>}
            {user.last_seen_at && <span><Clock size={12} /> Último acceso {formatDateTime(user.last_seen_at)}</span>}
          </div>
        </div>
        <div className="profile-stats">
          <button type="button" className="stat" onClick={() => goAccount('guardadas')}>
            <b>{stats.saved_items ?? '–'}</b><span><Bookmark size={12} /> Guardadas</span>
          </button>
          <button type="button" className="stat" onClick={() => goAccount('suscripciones')}>
            <b>{stats.searches ?? '–'}</b><span>Búsquedas</span>
          </button>
          <button type="button" className="stat" onClick={() => goAccount('suscripciones')}>
            <b>{stats.active_subscriptions ?? '–'}</b><span><Bell size={12} /> Con avisos</span>
          </button>
        </div>
      </div>

      <Section icon={UserRound} title="Datos personales" desc="Cómo te mostramos en la aplicación.">
        <form className="acc-form" onSubmit={saveName}>
          <label className="field">
            <span>Nombre</span>
            <input type="text" value={name} onChange={(e) => { setName(e.target.value); nameAct.setState(null) }} required maxLength={80} />
          </label>
          <label className="field">
            <span>Email</span>
            <input type="email" value={user.email} disabled />
            <small className="muted">El acceso es por invitación: para cambiar el email, pídelo al administrador.</small>
          </label>
          <div className="acc-form-actions">
            <button type="submit" disabled={nameAct.busy || !name.trim() || name.trim() === user.display_name}>
              {nameAct.busy ? <LoaderCircle size={15} className="spinner" /> : 'Guardar cambios'}
            </button>
            <Status state={nameAct.state} />
          </div>
        </form>
      </Section>

      <Section icon={Building2} title="Tu empresa" desc="Para sugerirte búsquedas según lo que ha ganado.">
        {user.company_nif_locked ? (
          <div className="acc-form">
            <label className="field">
              <span>CIF de la empresa</span>
              <input type="text" value={user.company_nif || ''} disabled />
              <small className="muted">Viene del código de tu empresa. Para cambiarlo, pídeselo al administrador.</small>
            </label>
          </div>
        ) : (
          <form className="acc-form" onSubmit={saveNif}>
            <label className="field">
              <span>CIF de la empresa</span>
              <input type="text" value={nif} onChange={(e) => { setNif(e.target.value.toUpperCase()); nifAct.setState(null) }}
                maxLength={12} placeholder="B12345678" autoComplete="off" spellCheck={false} />
              <small className="muted">Con él te sugerimos búsquedas según lo que ha ganado tu empresa.</small>
            </label>
            <div className="acc-form-actions">
              <button type="submit" disabled={nifAct.busy || nif.trim() === (user.company_nif || '')}>
                {nifAct.busy ? <LoaderCircle size={15} className="spinner" /> : 'Guardar'}
              </button>
              <Status state={nifAct.state} />
            </div>
          </form>
        )}
      </Section>

      <Section icon={Bell} title="Notificaciones" desc="Los emails de tus suscripciones y licitaciones guardadas.">
        <label className="switch-row">
          <span>
            <b>Recibir emails</b>
            <small className="muted">Desactívalo para pausar todos los avisos (suscripciones y guardadas) sin borrar nada.</small>
          </span>
          <input type="checkbox" className="switch" checked={!!user.email_notifications}
            disabled={notifAct.busy} onChange={(e) => toggleNotif(e.target.checked)} />
        </label>
        <Status state={notifAct.state} />
        {user.email_configured === false && (
          <div className="note warn">El envío de emails aún no está configurado en el servidor: tus suscripciones se guardan, pero no se enviarán hasta que lo esté.</div>
        )}
        <button type="button" className="btn-link" onClick={() => goAccount('suscripciones')}>Gestionar suscripciones →</button>
      </Section>

      <Section icon={KeyRound} title="Contraseña" desc="Al cambiarla se cierran las sesiones abiertas en otros dispositivos.">
        <form className="acc-form" onSubmit={savePassword}>
          <label className="field">
            <span>Contraseña actual</span>
            <input type="password" autoComplete="current-password" value={pw.current} required
              onChange={(e) => setPw({ ...pw, current: e.target.value })} />
          </label>
          <div className="field-row">
            <label className="field">
              <span>Nueva contraseña</span>
              <input type="password" autoComplete="new-password" minLength={8} value={pw.next} required
                onChange={(e) => setPw({ ...pw, next: e.target.value })} />
            </label>
            <label className="field">
              <span>Repite la nueva</span>
              <input type="password" autoComplete="new-password" value={pw.confirm} required
                onChange={(e) => setPw({ ...pw, confirm: e.target.value })} />
            </label>
          </div>
          {pwMismatch && <div className="err small">Las contraseñas no coinciden</div>}
          <small className="muted">Mínimo 8 caracteres.</small>
          <div className="acc-form-actions">
            <button type="submit" disabled={pwAct.busy || !pw.current || pw.next.length < 8 || pwMismatch}>
              {pwAct.busy ? <LoaderCircle size={15} className="spinner" /> : 'Cambiar contraseña'}
            </button>
            <Status state={pwAct.state} />
          </div>
        </form>
      </Section>

      <Section icon={Monitor} title="Sesiones" desc="Dispositivos con la sesión iniciada.">
        <div className="acc-inline">
          <span><b>{stats.sessions ?? '–'}</b> {stats.sessions === 1 ? 'sesión activa' : 'sesiones activas'}</span>
          <button type="button" className="btn-ghost" onClick={() => setConfirmAll(true)} disabled={sessAct.busy}>Cerrar sesión en todos los dispositivos</button>
        </div>
        {confirmAll && (
          <ConfirmDialog title="¿Cerrar todas las sesiones?" confirmLabel="Cerrar sesiones" onConfirm={closeAll} onCancel={() => setConfirmAll(false)}>
            Se cerrará la sesión en todos los dispositivos, también en este.
          </ConfirmDialog>
        )}
        <Status state={sessAct.state} />
      </Section>

      <Section icon={Download} title="Tus datos" desc="Descarga lo que guardamos de ti: perfil, licitaciones guardadas y búsquedas.">
        <a className="btn-ghost as-btn" href={exportUrl()} download="mis-datos-placsp.json"><Download size={15} /> Descargar mis datos (JSON)</a>
      </Section>

      <Section icon={Trash2} title="Eliminar cuenta" danger
        desc="Borra tu cuenta, tus licitaciones guardadas y tus suscripciones. No se puede deshacer.">
        {!del.open ? (
          <button type="button" className="btn-danger" onClick={() => setDel({ ...del, open: true })}>Eliminar mi cuenta…</button>
        ) : (
          <form className="acc-form" onSubmit={removeAccount}>
            <label className="field">
              <span>Tu contraseña</span>
              <input type="password" autoComplete="current-password" value={del.password} required
                onChange={(e) => setDel({ ...del, password: e.target.value })} />
            </label>
            <label className="field">
              <span>Escribe <b>ELIMINAR</b> para confirmar</span>
              <input type="text" value={del.confirm} onChange={(e) => setDel({ ...del, confirm: e.target.value })} />
            </label>
            <div className="acc-form-actions">
              <button type="button" className="btn-ghost" onClick={() => setDel({ open: false, password: '', confirm: '' })}>Cancelar</button>
              <button type="submit" className="btn-danger" disabled={delAct.busy || !del.password || del.confirm !== 'ELIMINAR'}>
                Eliminar definitivamente
              </button>
              <Status state={delAct.state} />
            </div>
          </form>
        )}
      </Section>
    </div>
  )
}
