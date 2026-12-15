import { useEffect, useState } from 'react'
import { useAuth } from '../AuthContext.jsx'
import { checkInvite } from '../api.js'
import { LoaderCircle, Mail, Lock, User, Eye, EyeOff } from '../icons.js'

// An invite link (…/?invitacion=CODE, from `manage_users.py code new`) opens the sign-up with the code already in:
// the account gets the company's CIF without the person seeing or typing it, whatever email they use.
const inviteFromUrl = () => new URLSearchParams(window.location.search).get('invitacion') || ''
function dropInviteFromUrl() {
  const u = new URL(window.location.href)
  if (!u.searchParams.has('invitacion')) return
  u.searchParams.delete('invitacion')
  window.history.replaceState(window.history.state, '', u.pathname + u.search + u.hash)
}

// What an invite link's page says about the company it is for (never its CIF): who, and what the app starts from.
function InvitePitch({ company }) {
  if (!company) {
    return (
      <div className="auth-pitch">
        <h2>Las licitaciones que encajan con tu empresa</h2>
        <p>Crea tu cuenta para verlas. Te avisamos de las nuevas en cuanto se publican.</p>
      </div>
    )
  }
  const n = company.contracts_won || 0
  const basis = [...(company.sectors || []), ...(company.province ? [company.province] : [])]
  return (
    <div className="auth-pitch">
      <span className="auth-pitch-for">Acceso para el equipo de</span>
      <h2>{company.name}</h2>
      <p>Las licitaciones públicas que encajan con lo que ya ganáis, en cuanto se publican.</p>
      {n > 0 && (
        <p className="auth-pitch-basis">
          Partimos de {n === 1 ? 'vuestro contrato adjudicado' : <>vuestros <b>{n.toLocaleString('es-ES')}</b> contratos adjudicados</>}
          {basis.length > 0 && <>: {basis.join(' · ')}</>}
        </p>
      )}
    </div>
  )
}

export default function AuthPage() {
  const { login, register } = useAuth()
  const [code] = useState(inviteFromUrl)
  const [invite, setInvite] = useState(code ? { status: 'checking' } : null)   // checking | ok | bad
  const [tab, setTab] = useState(code ? 'register' : 'login') // 'login' | 'register'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [displayName, setDisplayName] = useState('')
  useEffect(() => {
    if (!code) return
    let alive = true
    checkInvite(code)
      .then((r) => alive && setInvite(r.ok ? { status: 'ok', company: r.company || null } : { status: 'bad', reason: r.reason }))
      .catch(() => alive && setInvite({ status: 'ok' }))      // cannot check now: sign-up will say
    return () => { alive = false }
  }, [code])
  const [showPw, setShowPw] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')

    if (!email.trim() || !email.includes('@')) {
      setError('Introduce un email válido')
      return
    }
    if (password.length < 8) {
      setError('La contraseña debe tener al menos 8 caracteres')
      return
    }
    if (tab === 'register') {
      if (!displayName.trim()) {
        setError('El nombre es obligatorio')
        return
      }
      if (password !== confirmPw) {
        setError('Las contraseñas no coinciden')
        return
      }
    }

    setLoading(true)
    try {
      if (tab === 'login') {
        await login(email.trim(), password)
      } else {
        await register({ email: email.trim(), password, display_name: displayName.trim(), code: invite?.status === 'ok' ? code : undefined })
        dropInviteFromUrl()
      }
    } catch (err) {
      setError(err.message || 'Error inesperado')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-brand">
          <h1>PLACSP</h1>
          <p>Contratación del sector público</p>
        </div>

        <div className="auth-tabs">
          <button
            type="button"
            className={`auth-tab${tab === 'login' ? ' active' : ''}`}
            onClick={() => { setTab('login'); setError('') }}
          >
            Iniciar sesión
          </button>
          <button
            type="button"
            className={`auth-tab${tab === 'register' ? ' active' : ''}`}
            onClick={() => { setTab('register'); setError('') }}
          >
            Crear cuenta
          </button>
        </div>

        <form className="auth-form" onSubmit={handleSubmit}>
          {tab === 'register' && (
            invite?.status === 'ok' ? <InvitePitch company={invite.company} />
              : invite?.status === 'bad' ? <p className="auth-hint warn" role="alert">{invite.reason} Si te invitaron por email, puedes crear la cuenta con ese email.</p>
              : invite?.status === 'checking' ? null
              : <p className="auth-hint">Encuentra las licitaciones públicas que encajan con tu empresa. El acceso es por invitación: usa el email con el que te invitaron.</p>
          )}
          {tab === 'register' && (
            <div className="auth-field">
              <User size={18} className="auth-icon" />
              <input
                type="text"
                placeholder="Nombre"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                autoComplete="name"
              />
            </div>
          )}

          <div className="auth-field">
            <Mail size={18} className="auth-icon" />
            <input
              type="email"
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              autoFocus
            />
          </div>

          <div className="auth-field">
            <Lock size={18} className="auth-icon" />
            <input
              type={showPw ? 'text' : 'password'}
              placeholder="Contraseña"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={tab === 'login' ? 'current-password' : 'new-password'}
            />
            <button
              type="button"
              className="auth-toggle-pw"
              onClick={() => setShowPw(!showPw)}
              tabIndex={-1}
            >
              {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>

          {tab === 'register' && (
            <div className="auth-field">
              <Lock size={18} className="auth-icon" />
              <input
                type={showPw ? 'text' : 'password'}
                placeholder="Repetir contraseña"
                value={confirmPw}
                onChange={(e) => setConfirmPw(e.target.value)}
                autoComplete="new-password"
              />
            </div>
          )}

          {error && <div className="auth-error">{error}</div>}

          <button type="submit" className="auth-submit" disabled={loading}>
            {loading
              ? <><LoaderCircle size={18} className="spinner" /> Cargando…</>
              : tab === 'login' ? 'Entrar' : invite?.status === 'ok' ? 'Crear cuenta y ver licitaciones' : 'Crear cuenta'}
          </button>
        </form>
      </div>
    </div>
  )
}
