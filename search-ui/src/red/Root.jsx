// search-ui/src/red/Root.jsx — picks the page: the contracting network on #/red, else the search app (which
// also routes the document pilot and the account, and signs the user in). Over both, two tabs move between
// searching tenders and the network of companies and authorities. The search app stays mounted, hidden,
// while the network is open, so coming back finds the results and filters as they were left; and the
// network stays mounted while the search is open, so its graph is still there when the reader returns.
import { useEffect, useRef, useState } from 'react'
import App from '../App.jsx'
import { useAuth } from '../AuthContext.jsx'
import { isPilot, useHash } from '../pilot/route.js'
import { isAccount } from '../components/account/route.js'
import { FileText, Network } from '../icons.js'
import RedApp from './RedApp.jsx'
import { isRed } from './model.js'

export default function Root() {
  const hash = useHash()
  const { user } = useAuth()
  const red = isRed(hash) && !!user          // not signed in: the search app shows the sign-in page
  const tabs = !!user && !isPilot(hash) && !isAccount(hash)
  // The hash each side was last on, so a tab returns to where the reader was.
  const lastRed = useRef('#/red')
  const lastSearch = useRef('#/')
  const [seenRed, setSeenRed] = useState(red)
  useEffect(() => {
    if (red) { lastRed.current = hash; setSeenRed(true) } else if (tabs) lastSearch.current = hash || '#/'
  }, [hash, red, tabs])

  return (
    <>
      {tabs && (
        <nav className="apptabs" aria-label="Secciones">
          <a href={red ? lastSearch.current : '#/'} aria-current={!red ? 'page' : undefined} className={!red ? 'on' : ''}>
            <FileText size={15} aria-hidden="true" /> Licitaciones
          </a>
          <a href={red ? '#/red' : lastRed.current} aria-current={red ? 'page' : undefined} className={red ? 'on' : ''}>
            <Network size={15} aria-hidden="true" /> Red de empresas y órganos
          </a>
        </nav>
      )}
      {seenRed && !!user && <div hidden={!red}><RedApp /></div>}
      <div hidden={red}><App /></div>
    </>
  )
}
