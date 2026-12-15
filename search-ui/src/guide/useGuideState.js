// search-ui/src/guide/useGuideState.js — what the user has seen of the guide, kept on the server
// (GET/PUT /api/users/me/guide) so the welcome shows once per account, not once per browser. Shape:
//   { welcome: 'started' | 'dismissed', done: { <tutorial id>: ISO date }, hints: { <hint id>: 1 },
//     hintsOn: bool (default on), exitNotice: 1 (the «puedes retomarlo» toast was shown) }
// When the server cannot be reached the state lives in localStorage, so the welcome does not come back on
// every reload of a server without the endpoint.
import { useCallback, useEffect, useRef, useState } from 'react'
import { getGuide, putGuide } from '../api.js'

const localKey = (user) => `placsp.guide.${user.user_id}`

function readLocal(user) {
  try { return JSON.parse(localStorage.getItem(localKey(user)) || '{}') || {} } catch { return {} }
}
function writeLocal(user, state) {
  try { localStorage.setItem(localKey(user), JSON.stringify(state)) } catch { /* private mode: keep in memory */ }
}

/** [state, update(fn | patch), ready]. `ready` is false until the first answer (or its failure). */
export default function useGuideState(user, api = { get: getGuide, put: putGuide }) {
  const [state, setState] = useState({})
  const [ready, setReady] = useState(false)
  const remote = useRef(true)
  const uid = user?.user_id

  useEffect(() => {
    setReady(false)
    if (!uid) { setState({}); return }
    let alive = true
    api.get()
      .then((r) => { if (alive) { remote.current = true; setState(r?.state || {}); setReady(true) } })
      .catch(() => { if (alive) { remote.current = false; setState(readLocal(user)); setReady(true) } })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid])

  const update = useCallback((change) => {
    setState((prev) => {
      const next = typeof change === 'function' ? change(prev) : { ...prev, ...change }
      if (user) {
        writeLocal(user, next)
        if (remote.current) api.put(next).catch(() => { remote.current = false })
      }
      return next
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid])

  return [state, update, ready]
}
