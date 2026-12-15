import { useState, useRef, useEffect } from 'react'
import { useAuth } from '../AuthContext.jsx'
import { LogOut, Network, UserRound, Bell, Bookmark } from '../icons.js'
import { goAccount } from './account/route.js'

export default function UserMenu() {
  const { user, logout } = useAuth()
  const [open, setOpen] = useState(false)
  const ref = useRef(null)

  // Close on click outside
  useEffect(() => {
    if (!open) return
    function handleClick(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [open])

  if (!user) return null

  const initial = (user.display_name || user.email || '?')[0].toUpperCase()
  const go = (tab) => () => { setOpen(false); goAccount(tab) }

  return (
    <div className="user-menu" ref={ref}>
      <button
        type="button"
        className="user-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className="user-avatar">{initial}</span>
        <span className="user-name">{user.display_name || user.email}</span>
      </button>

      {open && (
        <div className="user-dropdown" role="menu">
          <div className="user-dropdown-id">
            <b>{user.display_name}</b>
            <span>{user.email}</span>
          </div>
          <hr />
          <button type="button" role="menuitem" onClick={go('perfil')}><UserRound size={16} /> Mi perfil</button>
          <button type="button" role="menuitem" onClick={go('suscripciones')}><Bell size={16} /> Búsquedas guardadas y suscripciones</button>
          <button type="button" role="menuitem" onClick={go('guardadas')}><Bookmark size={16} /> Licitaciones guardadas</button>
          <hr />
          <button
            type="button" role="menuitem"
            onClick={() => { setOpen(false); window.location.hash = '#/pilot' }}
          >
            <Network size={16} /> Piloto documental
          </button>
          <hr />
          <button type="button" role="menuitem" onClick={() => { setOpen(false); logout() }}>
            <LogOut size={16} /> Cerrar sesión
          </button>
        </div>
      )}
    </div>
  )
}
