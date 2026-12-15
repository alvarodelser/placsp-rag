// /api/search answers kept for a few minutes, by their parameters: going back a page, or on to a page
// prefetched while the reader looked at the one before, shows it at once. The data changes when the
// pipeline loads (daily), and the API keeps ranked candidates for as long (RANK_CACHE_TTL).

const TTL_MS = 5 * 60 * 1000
const MAX = 60

function abortError() {
  return new DOMException('superseded', 'AbortError')
}

/** fetcher(params, signal) -> Promise of the answer. */
export function createSearchCache(fetcher, { ttl = TTL_MS, max = MAX, now = () => Date.now() } = {}) {
  const entries = new Map()  // key -> { at, promise, data?, ctrl, owners }

  function fresh(key) {
    const e = entries.get(key)
    if (!e) return null
    if (now() - e.at >= ttl) { entries.delete(key); return null }
    entries.delete(key); entries.set(key, e)  // most recently used last
    return e
  }

  function start(key, params) {
    const ctrl = new AbortController()
    const e = { at: now(), ctrl, owners: 0 }
    e.promise = fetcher(params, ctrl.signal).then(
      (data) => { e.data = data; return data },
      (err) => { if (entries.get(key) === e) entries.delete(key); throw err },
    )
    e.promise.catch(() => {})  // a prefetch nobody waits for must not be an unhandled rejection
    entries.set(key, e)
    while (entries.size > max) entries.delete(entries.keys().next().value)
    return e
  }

  return {
    /** The answer if it is already here, else undefined: shown without a loading state. */
    peek(params) {
      return fresh(JSON.stringify(params))?.data
    },
    /**
     * The answer for params, from the cache or the API. Aborting `signal` rejects this call with an
     * AbortError, and cancels the request itself when no one else (a prefetch) wants it.
     */
    get(params, signal) {
      const key = JSON.stringify(params)
      const e = fresh(key) || start(key, params)
      if (!signal || e.data !== undefined) return e.promise
      e.owners += 1
      return new Promise((resolve, reject) => {
        const onAbort = () => {
          e.owners -= 1
          if (e.owners === 0 && !e.prefetched && e.data === undefined) {
            e.ctrl.abort()
            if (entries.get(key) === e) entries.delete(key)
          }
          reject(abortError())
        }
        if (signal.aborted) { onAbort(); return }
        signal.addEventListener('abort', onAbort, { once: true })
        e.promise.then(
          (d) => { signal.removeEventListener('abort', onAbort); e.owners -= 1; resolve(d) },
          (err) => { signal.removeEventListener('abort', onAbort); e.owners -= 1; reject(err) },
        )
      })
    },
    /** Ask for params ahead of time (the next page); failures are dropped. */
    prefetch(params) {
      const key = JSON.stringify(params)
      const e = fresh(key) || start(key, params)
      e.prefetched = true
    },
  }
}
