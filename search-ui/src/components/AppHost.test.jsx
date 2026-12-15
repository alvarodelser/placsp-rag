// App and the network share one filter: what RedApp gets in `host`, the «Ver en la red» link, and the
// «Interpretar» box of the search's filter screen. RedApp is stood in for, to read its `host`.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'

const seen = { host: null }
vi.mock('../red/RedApp.jsx', () => ({ default: ({ host }) => { seen.host = host; return null } }))
vi.mock('../AuthContext.jsx', () => ({
  useAuth: () => ({ user: { email: 'a@b.es' }, savedIds: new Set(), toggleSave: () => {}, logout: () => {} }),
}))
const { default: App } = await import('../App.jsx')

const searches = () => fetch.mock.calls.filter(([u]) => String(u).includes('/api/search?'))
const lastFilter = () => JSON.parse(new URL(String(searches().at(-1)[0]), 'http://x').searchParams.get('filter'))

beforeEach(() => {
  window.location.hash = ''
  seen.host = null
  vi.restoreAllMocks()
  vi.spyOn(globalThis, 'fetch').mockImplementation((url, init) => {
    const u = String(url)
    const body = u.includes('/api/search/nl')
      ? { kind: 'filter', target: 'search', group: { status: ['PUB'], contract_type: ['3'] }, query: 'ascensores',
          description: ['estado: En plazo', 'tipo: Obras'], unresolved: [] }
      : u.includes('/api/facets') ? { total: 0, dates: { publication: [], plazo: [] } }
        : { total: 0, offset: 0, results: [], errors: null }
    return Promise.resolve({ ok: true, json: () => Promise.resolve(body) })
  })
})

async function toRed() {
  await act(async () => { window.location.hash = '#/red'; window.dispatchEvent(new HashChangeEvent('hashchange')) })
}

describe('App shares its filter with the network', () => {
  it('gives the network the filter in force, follows its changes, and comes back narrowed to a company', async () => {
    render(<App />)
    await screen.findByText(/Sin resultados/)
    await toRed()
    expect(seen.host.filter.groups[0].status).toEqual(['PUB', 'PRE'])
    const before = searches().length
    await act(async () => { seen.host.setFilter((f) => ({ ...f, groups: [{ ...f.groups[0], cpv: ['45000000'] }] })) })
    expect(searches().length).toBe(before)                                   // not while the network is shown
    await act(async () => { window.location.hash = ''; window.dispatchEvent(new HashChangeEvent('hashchange')) })
    await waitFor(() => expect(searches().length).toBe(before + 1))           // the search follows when shown
    expect(lastFilter().groups[0].cpv).toEqual(['45000000'])

    await toRed()
    await act(async () => { seen.host.showTenders({ kind: 'company', id: 'B1', name: 'LIMPIEZAS SA' }) })
    expect(window.location.hash).toBe('')
    await waitFor(() => expect(lastFilter().groups[0]).toEqual({ cpv: ['45000000'], company: ['B1'] }))
    expect(lastFilter().updated_from).toBeUndefined()                         // its awards can be old
  })

  it('links the results to the network with the same filter, saying what does not apply there', async () => {
    render(<App />)
    await screen.findByText(/Sin resultados/)
    const link = screen.getByRole('button', { name: /Ver en la red/ })
    expect(link).toHaveAttribute('title', expect.stringMatching(/no aplica: Estado, Última actualización/))
    await act(async () => { fireEvent.click(link); window.dispatchEvent(new HashChangeEvent('hashchange')) })
    expect(window.location.hash).toBe('#/red')
    expect(seen.host.filter.groups[0].status).toEqual(['PUB', 'PRE'])
  })

  it('fills the filter from a sentence, to review, and applies it with «Ver resultados»', async () => {
    render(<App />)
    await screen.findByText(/Sin resultados/)
    fireEvent.click(screen.getByRole('button', { name: /^Filtros/ }))
    const dialog = await screen.findByRole('dialog', { name: /filtros/i })
    const box = within(dialog).getByRole('searchbox', { name: /con palabras/ })
    fireEvent.change(box, { target: { value: 'obras de ascensores en plazo' } })
    const before = searches().length
    await act(async () => { fireEvent.submit(box.closest('form')) })
    expect(within(dialog).getByText('Entendido:')).toBeInTheDocument()
    expect(within(dialog).getByText('tipo: Obras')).toBeInTheDocument()
    expect(searches().length).toBe(before)                                   // filled, not applied
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Ver resultados' })) })
    await waitFor(() => expect(searches().length).toBe(before + 1))
    expect(lastFilter().groups[0]).toEqual({ status: ['PUB'], contract_type: ['3'] })
    expect(String(searches().at(-1)[0])).toContain(encodeURIComponent('ascensores'))
  })
})
