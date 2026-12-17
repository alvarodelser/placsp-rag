import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import App from '../App.jsx'

// The app runs behind sign-in: render it as a signed-in user.
const auth = { user: { email: 'a@b.es', display_name: 'A' } }
vi.mock('../red/redApi.js', () => ({ lookup: vi.fn(async () => ({ results: [] })), neighbourhood: vi.fn(), find: vi.fn(), nl: vi.fn() }))
vi.mock('../AuthContext.jsx', () => ({
  useAuth: () => ({ user: auth.user, savedIds: new Set(), toggleSave: () => {}, logout: () => {} }),
}))

beforeEach(() => {
  window.location.hash = ''
  vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
    const body = String(url).includes('/api/facets')
      ? { total: 0, nuts: {}, dates: { publication: [], plazo: [] } }
      : { query: '', mode: 'browse', count: 0, total: 0, offset: 0, results: [], errors: null }
    return Promise.resolve({ ok: true, json: () => Promise.resolve(body) })
  })
  if (!globalThis.crypto?.randomUUID) {
    Object.defineProperty(globalThis, 'crypto', {
      value: { randomUUID: () => 'x', getRandomValues: () => {} },
      configurable: true,
    })
  }
})

describe('App', () => {
  it('shows the Filtros button and opens the workspace', async () => {
    render(<App />)
    const open = await screen.findByRole('button', { name: /filtros/i })
    fireEvent.click(open)
    expect(await screen.findByRole('dialog', { name: /filtros/i })).toBeInTheDocument()
  })

  it('does not search before the session is confirmed, and searches once it is', async () => {
    auth.user = undefined  // sign-in check pending
    const searches = () => fetch.mock.calls.filter(([u]) => String(u).includes('/api/search')).length
    const { rerender } = render(<App />)
    expect(searches()).toBe(0)
    auth.user = { email: 'a@b.es', display_name: 'A' }
    rerender(<App />)
    await waitFor(() => expect(searches()).toBe(1))
    expect(screen.queryByText(/error/i)).not.toBeInTheDocument()
  })

  it('becomes the network from the same search bar, without the contract list, and comes back', async () => {
    render(<App />)
    await screen.findByText(/Sin resultados/)
    const box = screen.getByRole('searchbox', { name: /buscar licitaciones/i })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Empresas/ }))
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
    expect(window.location.hash).toBe('#/red')
    // The same input, now on companies; the contract list and its Filtros give way to the network's tools.
    expect(screen.getByRole('combobox', { name: /solo empresas/ })).toBe(box)
    expect(screen.getByText(/Sin resultados/).closest('main')).not.toBeVisible()
    expect(screen.getByRole('button', { name: /Filtros/ }).getAttribute('aria-haspopup')).toBe('dialog')
    expect(screen.queryByText(/Explora la red/)).toBeNull()

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Licitaciones/ }))
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
    expect(screen.getByRole('searchbox', { name: /buscar licitaciones/i })).toBe(box)
    expect(screen.getByText(/Sin resultados/)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Filtros' }).getAttribute('aria-haspopup')).toBeNull()
  })

  it('prefetches the next page and shows it without asking again', async () => {
    fetch.mockImplementation((url) => {
      const u = new URL(String(url), 'http://x')
      const offset = Number(u.searchParams.get('offset') || 0)
      const body = u.pathname.includes('/api/facets')
        ? { total: 0, nuts: {}, dates: { publication: [], plazo: [] } }
        : { total: 40, total_kind: 'exact', page_limit: 10000, offset, errors: null,
            results: Array.from({ length: 15 }, (_, i) => ({ _id: `d${offset + i}`, title: `Contrato ${offset + i}` })) }
      return Promise.resolve({ ok: true, json: () => Promise.resolve(body) })
    })
    const pages = () => fetch.mock.calls.filter(([u]) => String(u).includes('/api/search')).map(([u]) => new URL(String(u), 'http://x').searchParams.get('offset'))
    render(<App />)
    await screen.findByText('Contrato 0')
    await waitFor(() => expect(pages()).toEqual(['0', '15']))  // page 2 asked for while page 1 is read
    window.scrollTo = () => {}
    fireEvent.click(screen.getByRole('button', { name: /Siguiente/ }))
    expect(await screen.findByText('Contrato 15')).toBeInTheDocument()
    await waitFor(() => expect(pages()).toEqual(['0', '15', '30']))  // page 3 prefetched, page 2 not asked again
  })
})
