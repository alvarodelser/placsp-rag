import { describe, it, expect, vi } from 'vitest'
import { createSearchCache } from './searchCache.js'

function deferred() {
  let resolve, reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

describe('createSearchCache', () => {
  it('answers the same parameters once, and peeks at a settled answer', async () => {
    const fetcher = vi.fn(async (p) => ({ offset: p.offset }))
    const c = createSearchCache(fetcher)
    expect(c.peek({ offset: 0 })).toBeUndefined()
    expect(await c.get({ offset: 0 })).toEqual({ offset: 0 })
    expect(await c.get({ offset: 0 })).toEqual({ offset: 0 })
    expect(c.peek({ offset: 0 })).toEqual({ offset: 0 })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('forgets answers after the TTL, and failures at once', async () => {
    let t = 0
    const fetcher = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValue({ ok: 1 })
    const c = createSearchCache(fetcher, { ttl: 100, now: () => t })
    await expect(c.get({ a: 1 })).rejects.toThrow('boom')
    await c.get({ a: 1 })
    t = 150
    await c.get({ a: 1 })
    expect(fetcher).toHaveBeenCalledTimes(3)
  })

  it('a prefetched page is the one shown next, without asking again', async () => {
    const d = deferred()
    const fetcher = vi.fn(() => d.promise)
    const c = createSearchCache(fetcher)
    c.prefetch({ offset: 15 })
    const shown = c.get({ offset: 15 }, new AbortController().signal)
    d.resolve({ offset: 15 })
    expect(await shown).toEqual({ offset: 15 })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('a superseded search is cancelled, unless a prefetch wants it too', async () => {
    const signals = []
    const c = createSearchCache((p, signal) => { signals.push(signal); return new Promise(() => {}) })
    const ctrl = new AbortController()
    const first = c.get({ q: 'a' }, ctrl.signal)
    ctrl.abort()
    await expect(first).rejects.toMatchObject({ name: 'AbortError' })
    expect(signals[0].aborted).toBe(true)

    c.prefetch({ q: 'b' })
    const ctrl2 = new AbortController()
    const second = c.get({ q: 'b' }, ctrl2.signal)
    ctrl2.abort()
    await expect(second).rejects.toMatchObject({ name: 'AbortError' })
    expect(signals[1].aborted).toBe(false)
  })
})
