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
const { default: EmailFormat } = await import('./EmailFormat.jsx')
const { default: SavedAlert } = await import('./SavedAlert.jsx')
const { isLicitacion, licitacionId } = await import('../licitacion/route.js')

function mockFetch(routes) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((url, init = {}) => {
    const key = `${init.method || 'GET'} ${String(url).replace(/^.*\/api/, '/api').split('?')[0]}`
    let body = typeof routes === 'function' ? routes(key, init) : routes[key]
    let headers = { get: () => '1' }
    if (body?.__html != null) { const hs = body.__headers; headers = { get: (h) => hs[h] ?? null }; body = body.__html }  // an HTML reply
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body ?? {}),
      text: () => Promise.resolve(String(body ?? '')), headers })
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
    expect(defaultName(EMPTY, [{ text: 'limpieza', target: 'all' }])).toBe('limpieza')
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
    expect(accountTab('#/cuenta/emails')).toBe('suscripciones')
    expect(accountTab('#/cuenta/suscripciones?formato')).toBe('suscripciones')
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
    expect(body.name).toBe('obras')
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
    expect(await screen.findByText(/Aún no tienes alertas/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Formato de los emails/ })).toBeInTheDocument()
  })

  it('lists, pauses and reopens a subscription', async () => {
    const f = mockFetch((key, init) => {
      if (key === 'GET /api/users/me/searches') return { items: [SUB], email_configured: false }
      if (key === 'PATCH /api/users/me/searches/7') return { ...SUB, ...JSON.parse(init.body) }
      if (key === 'GET /api/users/me/searches/7/email') return { __html: '<p>email</p>', __headers: {
        'X-Email-Subject': encodeURIComponent('Nuevas licitaciones: Obras Madrid'), 'X-Email-Total': '2', 'X-Email-Since': '2026-12-01' } }
      return {}
    })
    const open = vi.fn()
    render(<SubscriptionsPage onOpenSearch={open} />)
    expect(await screen.findByText('Obras Madrid')).toBeInTheDocument()
    expect(screen.getByText('Cada lunes a las 08:00')).toBeInTheDocument()
    expect(screen.getByText('filtrado por')).toBeInTheDocument()
    expect(screen.getByText(/no está disponible/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Enviar ahora/ })).not.toBeInTheDocument()
    const sw = screen.getByRole('switch', { name: 'Emails' })
    expect(sw).toBeChecked()
    fireEvent.click(sw)
    await waitFor(() => expect(sw).not.toBeChecked())
    expect(JSON.parse(f.mock.calls.find(([, i]) => i?.method === 'PATCH')[1].body)).toEqual({ frequency: 'off' })
    expect(screen.getByText('obras')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Abrir en la búsqueda/ })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Novedades/ }))
    expect(await screen.findByText('Nuevas licitaciones: Obras Madrid')).toBeInTheDocument()
    expect(screen.getByText(/novedades desde el/).textContent).toMatch(/^2 novedades/)
    fireEvent.click(screen.getByRole('button', { name: /Abrir en la búsqueda/ }))
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }))
    open.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Obras Madrid' }))
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }))
  })
})

const ALERT = { frequency: 'off', weekday: 0, month_day: 1, hour: 8, changes: ['status', 'deadline', 'award', 'amount'], remind_days: 3 }
const PREFS = { layout: 'compact', links: 'app', fields: ['status', 'amount'], criteria: false }
const SETTINGS = { prefs: PREFS, saved_alert: ALERT, email_configured: true }

describe('SavedPage', () => {
  it('shows saved licitaciones with their snapshot and removes one', async () => {
    const f = mockFetch({
      'GET /api/users/me/emails': SETTINGS,
      'GET /api/users/me/saved': { total: 2, items: [
        { item_id: 'a', syndication_id: 'S1', title: 'Limpieza colegios', saved_at: '2026-11-01T00:00:00Z',
          snapshot: { contracting_authority: 'Ayto. Soria', budget_amount: 12000, status_label: 'En plazo' } },
        { item_id: 'b', title: 'Obras puente', saved_at: '2026-11-02T00:00:00Z', snapshot: {} },
      ] },
    })
    render(<SavedPage />)
    expect(await screen.findByText('Limpieza colegios')).toBeInTheDocument()
    expect(screen.getByText('Ayto. Soria')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Filtrar guardadas'), { target: { value: 'puente' } })
    expect(screen.queryByText('Limpieza colegios')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Quitar de guardadas' }))
    await waitFor(() => expect(f.mock.calls.some(([u, i]) => i?.method === 'DELETE' && String(u).endsWith('/saved/b'))).toBe(true))
    expect(screen.queryByText('Obras puente')).not.toBeInTheDocument()
  })
})

describe('Saved alert', () => {
  it('turns the alert on with the default schedule', async () => {
    const f = mockFetch((key, init) => {
      if (key === 'GET /api/users/me/saved') return { total: 1, items: [{ item_id: 'a', title: 'Limpieza', snapshot: {} }] }
      if (key === 'GET /api/users/me/emails') return SETTINGS
      if (key === 'PATCH /api/users/me/emails') return { ...SETTINGS, saved_alert: { ...ALERT, ...JSON.parse(init.body).saved_alert } }
      return {}
    })
    render(<SavedPage />)
    const sw = await screen.findByRole('switch', { name: 'Avisos por email' })
    expect(sw).not.toBeChecked()
    fireEvent.click(sw)
    await screen.findByText('Resumen cada día a las 08:00')
    expect(JSON.parse(f.mock.calls.find(([, i]) => i?.method === 'PATCH')[1].body)).toEqual({ saved_alert: { frequency: 'daily' } })
    expect(screen.getByText('Cualquier cambio')).toBeInTheDocument()
  })
})

describe('EmailFormat', () => {
  it('saves the whole format and previews it', async () => {
    const f = mockFetch((key, init) => {
      if (key === 'GET /api/users/me/emails') return SETTINGS
      if (key === 'PATCH /api/users/me/emails') return { ...SETTINGS, prefs: JSON.parse(init.body).prefs }
      if (key === 'GET /api/users/me/emails/preview') return '<p>email</p>'
      return {}
    })
    render(<EmailFormat />)
    expect(screen.queryByRole('radio', { name: 'PLACSP' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Formato de los emails/ }))
    fireEvent.click(await screen.findByRole('radio', { name: 'PLACSP' }))
    fireEvent.click(screen.getByRole('button', { name: 'Lugar' }))
    await screen.findByText('Guardado', {}, { timeout: 2000 })
    const patches = f.mock.calls.filter(([, i]) => i?.method === 'PATCH').map(([, i]) => JSON.parse(i.body).prefs)
    expect(patches.at(-1)).toEqual({ ...PREFS, links: 'placsp', fields: ['status', 'amount', 'place'] })
    await waitFor(() => expect(f.mock.calls.some(([u]) => String(u).includes('/emails/preview') && String(u).includes('placsp'))).toBe(true))
    expect(screen.getByText(/con licitaciones de ejemplo/)).toBeInTheDocument()
    expect(screen.getByText('para a@b.es')).toBeInTheDocument()
  })
})

describe('EmailFormat of the saved alert', () => {
  it('keeps its own format and previews the alert', async () => {
    const f = mockFetch((key, init) => {
      if (key === 'GET /api/users/me/emails') return { ...SETTINGS, prefs: { ...PREFS, saved: { layout: 'detailed', links: 'app', fields: ['status'] } } }
      if (key === 'PATCH /api/users/me/emails') return SETTINGS
      if (key === 'GET /api/users/me/emails/preview') return '<p>email</p>'
      return {}
    })
    render(<EmailFormat kind="saved" />)
    fireEvent.click(screen.getByRole('button', { name: /Avisos y formato/ }))
    expect(await screen.findByRole('radio', { name: 'Detallado' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.queryByText(/criterios de la búsqueda/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'PLACSP' }))
    await screen.findByText('Guardado', {}, { timeout: 2000 })
    const patch = JSON.parse(f.mock.calls.filter(([, i]) => i?.method === 'PATCH').at(-1)[1].body).prefs
    expect(patch).toEqual({ ...PREFS, saved: { layout: 'detailed', links: 'placsp', fields: ['status'] } })
    await waitFor(() => expect(f.mock.calls.some(([u]) => String(u).includes('kind=saved'))).toBe(true))
  })

  it('sets when the alert goes, what it tells and the close reminder, and previews them', async () => {
    const f = mockFetch((key, init) => {
      if (key === 'GET /api/users/me/emails') return { ...SETTINGS, saved_alert: { ...ALERT, frequency: 'daily' } }
      if (key === 'PATCH /api/users/me/emails') return { ...SETTINGS, saved_alert: { ...ALERT, ...JSON.parse(init.body).saved_alert } }
      if (key === 'GET /api/users/me/emails/preview') return '<p>email</p>'
      return {}
    })
    render(<EmailFormat kind="saved" />)
    fireEvent.click(screen.getByRole('button', { name: /Avisos y formato/ }))
    expect(await screen.findByRole('radio', { name: 'Cualquier cambio' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getAllByRole('button', { name: 'Importe' })).toHaveLength(1) // only the email's facts
    fireEvent.click(screen.getByRole('radio', { name: 'Al momento' }))
    expect(screen.queryByRole('button', { name: 'Hora' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'Solo algunos' }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Importe' })[0]) // the alert's, above the facts
    await screen.findByText('Guardado', {}, { timeout: 2000 })
    const body = JSON.parse(f.mock.calls.filter(([, i]) => i?.method === 'PATCH').at(-1)[1].body)
    expect(body).toEqual({ saved_alert: { frequency: 'instant', changes: ['status', 'deadline', 'award'] } })
    await waitFor(() => expect(f.mock.calls.some(([u]) => decodeURIComponent(String(u)).includes('"frequency":"instant"'))).toBe(true))
  })

  it('leaves the alert out of the subscriptions\' format', async () => {
    mockFetch((key) => (key === 'GET /api/users/me/emails' ? SETTINGS : key === 'GET /api/users/me/emails/preview' ? '<p>email</p>' : {}))
    render(<EmailFormat />)
    fireEvent.click(screen.getByRole('button', { name: /Formato de los emails/ }))
    await screen.findByRole('radio', { name: 'PLACSP' })
    expect(screen.queryByRole('radio', { name: 'Al momento' })).not.toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: 'Licitaciones guardadas' })).not.toBeInTheDocument()
  })

  it('is offered on top of Alertas, linked to Licitaciones guardadas', async () => {
    mockFetch((key) => (key === 'GET /api/users/me/emails' ? SETTINGS : {}))
    render(<SavedAlert away />)
    expect(await screen.findByText('Avisos de licitaciones guardadas')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Configurar/ }))
    expect(window.location.hash).toBe('#/cuenta/guardadas?formato')
  })
})

describe('licitación route', () => {
  it('reads the id', () => {
    expect(isLicitacion('#/licitacion/abc-1')).toBe(true)
    expect(isLicitacion('#/cuenta')).toBe(false)
    expect(licitacionId('#/licitacion/abc-1?x=1')).toBe('abc-1')
  })
})
