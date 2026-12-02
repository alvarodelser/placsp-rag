import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { scheduleText, defaultName, summaryLines, DEFAULT_SCHEDULE } from './schedule.js'
import { accountTab, isAccount } from './route.js'
import { EMPTY, EMPTY_GROUP } from '../../filters.js'

const auth = { user: { email: 'a@b.es', display_name: 'Ana', email_notifications: true, stats: {} } }
vi.mock('../../AuthContext.jsx', () => ({
  useAuth: () => ({ user: auth.user, setUser: () => {}, reloadUser: () => Promise.resolve(auth.user), forgetSaved: () => {} }),
}))

const { default: SaveSearchModal } = await import('./SaveSearchModal.jsx')
const { default: SubscriptionsPage } = await import('./SubscriptionsPage.jsx')
const { default: SavedPage } = await import('./SavedPage.jsx')

function mockFetch(routes) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((url, init = {}) => {
    const key = `${init.method || 'GET'} ${String(url).replace(/^.*\/api/, '/api').split('?')[0]}`
    const body = typeof routes === 'function' ? routes(key, init) : routes[key]
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body ?? {}) })
  })
}

beforeEach(() => { vi.restoreAllMocks(); window.location.hash = '' })

describe('schedule helpers', () => {
  it('describes each frequency', () => {
    expect(scheduleText({ ...DEFAULT_SCHEDULE, frequency: 'daily', hour: 7 })).toBe('Cada día a las 07:00')
    expect(scheduleText({ ...DEFAULT_SCHEDULE, weekday: 4 })).toBe('Cada viernes a las 08:00')
    expect(scheduleText({ ...DEFAULT_SCHEDULE, frequency: 'monthly', month_day: 15 })).toBe('El día 15 de cada mes a las 08:00')
    expect(scheduleText({ ...DEFAULT_SCHEDULE, frequency: 'off' })).toMatch(/sin emails/)
  })
  it('names a search after its terms, else its criteria', () => {
    expect(defaultName(EMPTY, [{ text: 'limpieza', target: 'all' }])).toBe('«limpieza»')
    expect(defaultName(EMPTY, [])).toBe('Mi búsqueda')
    expect(defaultName({ ...EMPTY, groups: [{ ...EMPTY_GROUP, budget_min: '1000' }] }, [])).toMatch(/1000/)
  })
})

describe('summaryLines', () => {
  it('reads the terms and each condición', () => {
    const f = { ...EMPTY, groups: [{ ...EMPTY_GROUP, status: ['PUB'] }, { ...EMPTY_GROUP, budget_min: '1000' }] }
    const lines = summaryLines(f, [{ text: 'obras', target: 'company' }])
    expect(lines[0]).toBe('Términos: «obras» (empresa)')
    expect(lines[1]).toMatch(/^Condición 1 → .*EN PLAZO/)
    expect(lines[2]).toMatch(/^o condición 2 → .*1000/)
  })
})

describe('account routes', () => {
  it('parses the tab', () => {
    expect(isAccount('#/cuenta/guardadas')).toBe(true)
    expect(isAccount('#/pilot')).toBe(false)
    expect(accountTab('#/cuenta/suscripciones')).toBe('suscripciones')
    expect(accountTab('#/cuenta')).toBe('perfil')
    expect(accountTab('#/cuenta/nope')).toBe('perfil')
  })
})

describe('SaveSearchModal', () => {
  it('saves the terms, filters and schedule', async () => {
    const f = mockFetch((key, init) => key === 'POST /api/users/me/searches'
      ? { id: 1, ...JSON.parse(init.body) } : {})
    render(<SaveSearchModal filters={EMPTY} terms={[{ text: 'obras', target: 'all' }, { text: ' ', target: 'all' }]} onClose={() => {}} />)
    fireEvent.click(screen.getByRole('radio', { name: 'Diaria' }))
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await screen.findByText(/guardada/)
    const body = JSON.parse(f.mock.calls.find(([u]) => String(u).includes('/searches'))[1].body)
    expect(body.name).toBe('«obras»')
    expect(body.frequency).toBe('daily')
    expect(body.state.terms).toEqual([{ text: 'obras', target: 'all' }])
    expect(JSON.parse(body.params.terms)).toEqual([{ text: 'obras', target: 'all' }])
    expect(JSON.parse(body.params.filter).groups).toHaveLength(1)
  })
})

const SUB = {
  id: 7, name: 'Obras Madrid', frequency: 'weekly', weekday: 0, month_day: 1, hour: 8, max_results: 20,
  skip_empty: true, next_send_at: '2026-12-07T07:00:00+00:00', last_sent_at: null,
  state: { filters: EMPTY, terms: [{ text: 'obras', target: 'all' }] }, params: {},
}

describe('SubscriptionsPage', () => {
  it('explains how to add one when there are none', async () => {
    mockFetch({ 'GET /api/users/me/searches': { items: [], email_configured: true } })
    render(<SubscriptionsPage onOpenSearch={() => {}} />)
    expect(await screen.findByText(/Aún no tienes búsquedas guardadas/)).toBeInTheDocument()
  })

  it('lists, pauses and reopens a subscription', async () => {
    const f = mockFetch((key, init) => {
      if (key === 'GET /api/users/me/searches') return { items: [SUB], email_configured: false }
      if (key === 'PATCH /api/users/me/searches/7') return { ...SUB, ...JSON.parse(init.body) }
      return {}
    })
    const open = vi.fn()
    render(<SubscriptionsPage onOpenSearch={open} />)
    expect(await screen.findByText('Obras Madrid')).toBeInTheDocument()
    expect(screen.getByText('Cada lunes a las 08:00')).toBeInTheDocument()
    expect(screen.getByText(/no está configurado/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Enviar ahora/ })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: /Activa/ }))
    await screen.findByRole('button', { name: /Pausada/ })
    expect(JSON.parse(f.mock.calls.find(([, i]) => i?.method === 'PATCH')[1].body)).toEqual({ frequency: 'off' })
    fireEvent.click(screen.getByRole('button', { name: /Abrir en la búsqueda/ }))
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }))
  })
})

describe('SavedPage', () => {
  it('shows saved licitaciones with their snapshot and removes one', async () => {
    const f = mockFetch({
      'GET /api/users/me/saved': { total: 2, items: [
        { item_id: 'a', syndication_id: 'S1', title: 'Limpieza colegios', saved_at: '2026-11-01T00:00:00Z',
          snapshot: { contracting_authority: 'Ayto. Soria', budget_amount: 12000, status_label: 'En plazo' } },
        { item_id: 'b', title: 'Obras puente', saved_at: '2026-11-02T00:00:00Z', snapshot: {} },
      ] },
    })
    render(<SavedPage />)
    expect(await screen.findByText('Limpieza colegios')).toBeInTheDocument()
    expect(screen.getByText('Ayto. Soria')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /Análisis IA/ })[0]).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Filtrar guardadas'), { target: { value: 'puente' } })
    expect(screen.queryByText('Limpieza colegios')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Quitar/ }))
    await waitFor(() => expect(f.mock.calls.some(([u, i]) => i?.method === 'DELETE' && String(u).endsWith('/saved/b'))).toBe(true))
    expect(screen.queryByText('Obras puente')).not.toBeInTheDocument()
  })
})
