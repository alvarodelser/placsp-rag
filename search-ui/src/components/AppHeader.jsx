// search-ui/src/components/AppHeader.jsx — the one header of every page: brand, the main pages, guide and user.
import { Search, Network, Bookmark } from '../icons.js'
import GuideButton from '../guide/GuideButton.jsx'
import UserMenu from './UserMenu.jsx'

const PAGES = [
  ['search', 'Licitaciones', Search, '#/'],
  ['red', 'Red', Network, '#/red'],
  ['guardadas', 'Guardadas', Bookmark, '#/cuenta/guardadas'],
]

// `page` marks the current one; `onNav(key)` may take over a link (the search page keeps the last Red view).
export default function AppHeader({ page, onNav, children }) {
  const click = (k) => (e) => {
    if (!onNav || e.metaKey || e.ctrlKey || e.shiftKey) return
    if (onNav(k) !== false) e.preventDefault()
  }
  return (
    <header>
      <div className="wrap">
        <div className="header-top">
          <a className="brand" href="#/" onClick={click('search')}>
            <h1>PLACSP</h1>
            <span className="sub">Contratación del sector público</span>
          </a>
          <nav className="main-nav" aria-label="Páginas">
            {PAGES.map(([k, label, Icon, href]) => (
              <a key={k} href={href} className={`main-nav-btn${page === k ? ' on' : ''}`}
                aria-current={page === k ? 'page' : undefined} onClick={click(k)}>
                <Icon size={15} aria-hidden="true" /> <span>{label}</span>
              </a>
            ))}
          </nav>
          <div className="header-tools"><GuideButton /><UserMenu /></div>
        </div>
        {children}
      </div>
    </header>
  )
}
