// search-ui/src/red/Root.jsx — picks the page: the contracting network on #/red, else the search app
// (which also routes the document pilot and signs the user in). The search app stays mounted, hidden,
// while the network is open, so coming back finds the results and filters as they were left.
import App from '../App.jsx'
import { useAuth } from '../AuthContext.jsx'
import { useHash } from '../pilot/route.js'
import RedApp from './RedApp.jsx'
import { isRed } from './model.js'

export default function Root() {
  const hash = useHash()
  const { user } = useAuth()
  const red = isRed(hash) && !!user          // not signed in: the search app shows the sign-in page
  return (
    <>
      {red && <RedApp />}
      <div hidden={red}><App /></div>
    </>
  )
}
