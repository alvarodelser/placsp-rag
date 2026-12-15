// The signed-in user's search suggestions (api.mySuggestions). While the server is still computing them
// (status "pending", the generic set meanwhile) it asks again a few times, a few seconds apart. null until the
// first answer, and when there is no user or the server does not have the endpoint.
import { useEffect, useState } from 'react'
import { mySuggestions } from '../api.js'

const RETRY_MS = 4000
const MAX_TRIES = 6

export default function useSuggestions(user, fetcher = mySuggestions) {
  const [data, setData] = useState(null)
  const key = user ? `${user.user_id}|${user.company_nif || ''}` : ''
  useEffect(() => {
    if (!key) { setData(null); return }
    let alive = true, timer = null, tries = 0
    const load = () => fetcher().then((d) => {
      if (!alive) return
      setData(d)
      if (d?.status === 'pending' && ++tries < MAX_TRIES) timer = setTimeout(load, RETRY_MS)
    }).catch(() => {})
    load()
    return () => { alive = false; clearTimeout(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return data
}
