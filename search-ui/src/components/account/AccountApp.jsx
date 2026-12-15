// The user space (#/cuenta/<tab>): Mi perfil, Suscripciones, Licitaciones guardadas, Emails, Guía y tutoriales.
import { useAuth } from '../../AuthContext.jsx'
import { UserRound, Bell, Bookmark, ArrowLeft, LogOut, CircleHelp, Mail } from '../../icons.js'
import UserMenu from '../UserMenu.jsx'
import ProfilePage from './ProfilePage.jsx'
import SubscriptionsPage from './SubscriptionsPage.jsx'
import SavedPage from './SavedPage.jsx'
import EmailsPage from './EmailsPage.jsx'
import GuidePage from '../../guide/GuidePage.jsx'
import { ACCOUNT_TABS, goAccount, goSearch } from './route.js'

const ICONS = { perfil: UserRound, suscripciones: Bell, guardadas: Bookmark, emails: Mail, guia: CircleHelp }

export default function AccountApp({ tab, onOpenSearch }) {
  const { logout } = useAuth()
  return (
    <>
      <header>
        <div className="wrap">
          <div className="header-top">
            <div className="brand">
              <h1>Búsqueda de licitaciones · PLACSP</h1>
              <div className="sub">Tu espacio</div>
            </div>
            <UserMenu />
          </div>
        </div>
      </header>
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
            {tab === 'emails' && <EmailsPage />}
            {tab === 'guia' && <GuidePage />}
          </div>
        </div>
      </main>
    </>
  )
}
