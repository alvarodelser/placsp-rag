import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import App from '../App.jsx'

// The app runs behind sign-in: render it as a signed-in user.
const auth = { user: { email: 'a@b.es', display_name: 'A' } }
vi.mock('../AuthContext.jsx', () => ({
  useAuth: () => ({ user: auth.user, savedIds: new Set(), toggleSave: () => {}, logout: () => {} }),
}))

beforeEach(() => {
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
})
