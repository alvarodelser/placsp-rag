import { describe, it, expect, vi, afterEach } from 'vitest'
import { buildQuery, facets, nlSearch } from './api.js'

describe('buildQuery', () => {
  it('omits empty values', () => {
    expect(buildQuery({ q: 'obras', mode: 'hybrid', cpv: [], status: '' }))
      .toBe('q=obras&mode=hybrid')
  })
  it('repeats array params', () => {
    expect(buildQuery({ cpv: ['45', '72'] })).toBe('cpv=45&cpv=72')
  })
  it('encodes values', () => {
    expect(buildQuery({ q: 'obras públicas' })).toBe('q=obras%20p%C3%BAblicas')
  })
})

afterEach(() => vi.restoreAllMocks())

describe('facets()', () => {
  it('GETs /api/facets with serialized params and returns json', async () => {
    const body = { total: 5, nuts: { ES30: 5 }, dates: { publication: [], plazo: [] } }
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      { ok: true, json: () => Promise.resolve(body) })
    const out = await facets({ cpv: ['45'], status: ['PUB'] })
    expect(out).toEqual(body)
    const url = spy.mock.calls[0][0]
    expect(url).toContain('/api/facets?')
    expect(url).toContain('cpv=45')
    expect(url).toContain('status=PUB')
  })
})

describe('nlSearch()', () => {
  it('POSTs the sentence and returns the filtro', async () => {
    const body = { kind: 'filter', group: { status: ['PUB'] }, query: '', description: ['estado: En plazo'] }
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, json: () => Promise.resolve(body) })
    expect(await nlSearch('abiertas')).toEqual(body)
    const [url, init] = spy.mock.calls[0]
    expect(url).toMatch(/\/api\/search\/nl$/)
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({ text: 'abiertas' })
  })
  it('throws with the status, so a 503 can say the feature is off', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false, status: 503, json: () => Promise.resolve({ detail: 'off' }) })
    await expect(nlSearch('abiertas')).rejects.toMatchObject({ status: 503, message: 'off' })
  })
})
