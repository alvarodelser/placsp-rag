// The user space (#/cuenta/<tab>): Mi perfil, Búsquedas guardadas y suscripciones, Licitaciones guardadas, Guía y tutoriales.
import { useAuth } from '../../AuthContext.jsx'
import { UserRound, Bell, Bookmark, ArrowLeft, LogOut, CircleHelp } from '../../icons.js'
import AppHeader from '../AppHeader.jsx'
import ProfilePage from './ProfilePage.jsx'
import SubscriptionsPage from './SubscriptionsPage.jsx'
import SavedPage from './SavedPage.jsx'
import GuidePage from '../../guide/GuidePage.jsx'
import { ACCOUNT_TABS, goAccount, goSearch } from './route.js'

const ICONS = { perfil: UserRound, suscripciones: Bell, guardadas: Bookmark, guia: CircleHelp }

export default function AccountApp({ tab, onOpenSearch }) {
  const { logout } = useAuth()
  return (
    <>
      <AppHeader page={tab === 'guardadas' ? 'guardadas' : undefined} />
      <main>
        <div className="wrap acc-layout">
          <nav className="acc-nav" aria-label="Tu espacio">
            <button type="button" className="acc-back" onClick={goSearch}><ArrowLeft size={16} /> Volver a la búsqueda</button>
            {ACCOUNT_TABS.map(([t, label]) => {
              const Icon = ICONS[t]
              return (
                <button type="button" key={t} className={`acc-tab${tab === t ? ' on' : ''}`}
                  aria-current={tab === t ? 'page' : undefined} onClick={() => goAccount(t)}>
                  <Icon size={17} /> {label}
                </button>
              )
            })}
            <hr />
            <button type="button" className="acc-tab" onClick={logout}><LogOut size={17} /> Cerrar sesión</button>
          </nav>
          <div className="acc-main">
            {tab === 'perfil' && <ProfilePage />}
            {tab === 'suscripciones' && <SubscriptionsPage onOpenSearch={onOpenSearch} />}
            {tab === 'guardadas' && <SavedPage />}
            {tab === 'guia' && <GuidePage />}
          </div>
        </div>
      </main>
    </>
  )
}
