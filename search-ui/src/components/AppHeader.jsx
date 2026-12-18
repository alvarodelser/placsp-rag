// search-ui/src/components/AppHeader.jsx — the one header of every page: brand, then the guide and the user.
// No page tabs: the brand leads back to the search, the Red is reached from the search bar's scopes and the
// «Red» links, and the user space from the user menu.
import GuideButton from '../guide/GuideButton.jsx'
import UserMenu from './UserMenu.jsx'

// `onNav()` may take over the brand's link (the search page resets its own state instead of reloading).
// `busy`: a thin bar runs along the header's bottom edge, always in view however far the page is scrolled.
export default function AppHeader({ onNav, busy = false, children }) {
  const click = (e) => {
    if (!onNav || e.metaKey || e.ctrlKey || e.shiftKey) return
    if (onNav() !== false) e.preventDefault()
  }
  return (
    <header>
      <div className="wrap">
        <div className="header-top">
          <a className="brand" href="#/" onClick={click}>
            <h1>PLACSP</h1>
            <span className="sub">Contratación del sector público</span>
          </a>
          <div className="header-tools"><GuideButton /><UserMenu /></div>
        </div>
        {children}
      </div>
      {busy && <div className="top-progress" role="progressbar" aria-label="Cargando resultados"><i /></div>}
    </header>
  )
}
