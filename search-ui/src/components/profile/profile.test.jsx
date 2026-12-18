import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { profileOf, profileHref } from './route.js'
import { divisionColors, eurShort, sectorName, SLOTS, OTHER } from './charts.jsx'

vi.mock('../../AuthContext.jsx', () => ({
  useAuth: () => ({ user: { email: 'a@b.es', display_name: 'Ana' }, savedIds: new Set(), toggleSave: () => {}, logout: () => {} }),
}))
const { default: ProfilePage } = await import('./ProfilePage.jsx')

const cpv = {
  total: { n: 3, eur: 450 },
  divisions: [
    { code: '90', n: 2, eur: 150, groups: [{ code: '909', n: 2, eur: 150 }, { code: '905', n: 1, eur: 100 }] },
    { code: '45', n: 1, eur: 300, groups: [{ code: '452', n: 1, eur: 300 }] },
  ],
  leaves: [{ code: '90910', n: 1, eur: 50 }, { code: '90500', n: 1, eur: 100 }, { code: '45200', n: 1, eur: 300 }],
}
const AUTH = {
  kind: 'authority', id: 'L01', name: 'Ayuntamiento de Soria', org_top_level: 'Entidades locales',
  kpis: { contracts: 3, awarded: 450, companies: 2 }, n_companies: 2,
  companies: [{ id: 'A1', name: 'LIMPIEZAS SL', n: 2, eur: 150 }, { id: 'B2', name: 'OBRAS SA', n: 1, eur: 300 }],
  cpv,
  how: {
    procedures: [{ code: '1', n: 2, eur: 150, share_n: 2 / 3, share_eur: 1 / 3 }, { code: '3', n: 1, eur: 300, share_n: 1 / 3, share_eur: 2 / 3 }],
    competition: { known: { n: 3, eur: 450 }, median: 3, buckets: [
      { key: '1', label: 'Una sola oferta', n: 1, eur: 100, share_n: 1 / 3, share_eur: 0.22 },
      { key: '2-3', label: '2 o 3 ofertas', n: 1, eur: 50, share_n: 1 / 3, share_eur: 0.11 },
      { key: '4-5', label: '4 o 5 ofertas', n: 0, eur: 0, share_n: 0, share_eur: 0 },
      { key: '6+', label: '6 o más', n: 1, eur: 300, share_n: 1 / 3, share_eur: 0.67 }] },
    sme: { known: { n: 3, eur: 450 }, yes: { n: 2, eur: 150 } },
  },
}
const COMP = {
  kind: 'company', id: 'B12345678', name: 'LIMPIEZAS SL', is_ute: false, aliases: ['Limpiezas, S.L.'],
  kpis: { won: 2, awarded: 150, took_part: 4, authorities: 1 }, n_authorities: 1,
  authorities: [{ id: 'L01', name: 'Ayuntamiento de Soria', n: 2, eur: 150 }],
  cpv: { total: { n: 2, eur: 150 }, divisions: [{ code: '90', n: 2, eur: 150, took_part: 4, groups: [{ code: '909', n: 2, eur: 150 }] }], leaves: [{ code: '90910', n: 2, eur: 150 }] },
  bid_data: true,
  contracts: { won: [{ id: 's1', title: 'Limpieza de colegios', date: '2026-01-02', authority_id: 'L01', authority_name: 'Ayto', eur: 100 }],
    lost: [{ id: 's2', title: 'Limpieza viaria', date: '2025-01-02', authority_id: 'L01', authority_name: 'Ayto', eur: null }], n_won: 2, n_lost: 1 },
}

function serve(routes) {
  vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
    const u = String(url)
    const hit = Object.entries(routes).find(([k]) => u.includes(k))
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(hit ? hit[1] : {}) })
  })
}

beforeEach(() => { vi.restoreAllMocks(); window.location.hash = ''; localStorage.clear() })

describe('profile routes', () => {
  it('reads and writes #/organo and #/empresa', () => {
    expect(profileOf('#/organo/L01?tab=licitaciones')).toEqual({ kind: 'authority', id: 'L01' })
    expect(profileOf('#/empresa/B1%2F2')).toEqual({ kind: 'company', id: 'B1/2' })
    expect(profileOf('#/red/company/B1')).toBeNull()
    expect(profileHref('company', 'B1/2')).toBe('#/empresa/B1%2F2')
    expect(profileHref('authority', null)).toBeNull()
  })
})

describe('charts', () => {
  it('colours a sector by its identity, not by the mode shown', () => {
    const c = divisionColors(cpv.divisions)
    expect(c['90']).toBe(SLOTS[0])        // most contracts, though less importe
    expect(c['45']).toBe(SLOTS[1])
    const many = Array.from({ length: 9 }, (_, i) => ({ code: String(10 + i), n: 20 - i, eur: 0 }))
    expect(divisionColors(many)['18']).toBe(OTHER)
  })
  it('writes amounts short', () => {
    expect(eurShort(48_200_000)).toBe('48,2 M€')
    expect(eurShort(640_000)).toBe('640 k€')
  })
})

describe('Órgano page', () => {
  it('shows who it awards to, the sunburst total counted once, and how it awards', async () => {
    serve({ '/api/graph/profile': AUTH, '/api/facets': { total: 4 }, '/api/search': { results: [], total: 0 } })
    const { container } = render(<ProfilePage kind="authority" id="L01" />)
    expect(await screen.findByRole('heading', { name: 'Ayuntamiento de Soria' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'OBRAS SA' }).getAttribute('href')).toBe('#/empresa/B2')
    // the centre counts each contract once (450 €), not the sectors' sum
    expect(screen.getByRole('img', { name: /Sectores CPV/ }).textContent).toContain('450')
    // Cómo adjudica: one question per block, no mixed table
    expect(screen.getByRole('heading', { name: '¿Por qué procedimiento?' })).toBeTruthy()
    expect(screen.getByText('Negociado sin publicidad')).toBeTruthy()
    expect(container.querySelector('.pf-big').textContent).toBe('33 %')   // pymes: 150 of 450 €, by importe
    // the «Contratos» tile is the page's switch: every chart counts by número
    fireEvent.click(screen.getByRole('button', { name: /Contratos adjudicados/ }))
    expect(screen.getByRole('button', { name: /Contratos adjudicados/ })).toHaveAttribute('aria-pressed', 'true')
    expect(container.querySelector('.pf-big').textContent).toBe('67 %')   // pymes: 2 of 3 lots
    expect(screen.getByText(/por número de contratos/)).toBeTruthy()
    expect(screen.queryByText('Cuándo contrata')).toBeNull()
    await waitFor(() => expect(screen.getByText('Abiertas ahora')).toBeTruthy())
  })

  it('counts by número across the page, remembered, and drills into a division', async () => {
    serve({ '/api/graph/profile': AUTH, '/api/facets': { total: 0 } })
    localStorage.setItem('profile.mode', 'n')
    render(<ProfilePage kind="authority" id="L01" />)
    await screen.findByRole('heading', { name: 'Ayuntamiento de Soria' })
    expect(screen.queryByRole('radiogroup', { name: 'Qué compra' })).toBeNull()   // no switch per card
    expect(screen.getByRole('img', { name: /número de contratos/ }).textContent).toContain('3')
    fireEvent.click(screen.getByRole('button', { name: `${sectorName('90')}: 2 contr.` }))
    await waitFor(() => expect(screen.getByRole('button', { name: /^← 90/ })).toBeTruthy())
    // zoomed: the rings are 90's, its children sum to it, and the centre goes back up
    expect(screen.getByRole('button', { name: `${sectorName('909')}: 1 contr.` })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /^← 90/ }))
    await waitFor(() => expect(screen.queryByRole('button', { name: /^← 90/ })).toBeNull())
  })
})

describe('Empresa page', () => {
  it('shows its clients, success per sector, and no «Empresas parecidas» card', async () => {
    serve({ '/api/graph/profile': COMP })
    render(<ProfilePage kind="company" id="B12345678" />)
    expect(await screen.findByRole('heading', { name: 'LIMPIEZAS SL' })).toBeTruthy()
    expect(screen.getByText(/También como/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Ayuntamiento de Soria' }).getAttribute('href')).toBe('#/organo/L01')
    expect(screen.getByText('50 %')).toBeTruthy()          // tasa de éxito 2/4
    expect(screen.getByText(/· 50 % éxito/)).toBeTruthy()
    expect(screen.queryByText('Empresas parecidas')).toBeNull()
  })

  it('lists rivals by offers, then by similar contracts', async () => {
    serve({
      '/api/graph/profile/rivals': { by: 'bids', rivals: [{ id: 'R1', name: 'CLECE SA', together: 5, me_won: 2, they_won: 3 }] },
      '/similar': { rivals: [{ id: 'R2', name: 'EULEN SA', contracts: 4, similarity: 0.86, example: 'Limpieza de playas', example_id: 'u9' }], from: 10 },
      '/api/graph/profile': COMP,
    })
    window.location.hash = '#/empresa/B12345678'
    render(<ProfilePage kind="company" id="B12345678" />)
    await screen.findByRole('heading', { name: 'LIMPIEZAS SL' })
    fireEvent.click(screen.getByRole('tab', { name: 'Competencia' }))
    expect(await screen.findByRole('link', { name: 'CLECE SA' })).toBeTruthy()
    expect(screen.getByText('2 / 3')).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: 'Por contratos parecidos' }))
    expect((await screen.findByRole('link', { name: 'Limpieza de playas' })).getAttribute('href')).toBe('#/licitacion/u9')
  })

  it('lists its licitaciones as the buscador does, by papel, and searches within them', async () => {
    const card = (id, title, extra = {}) => ({ _id: id, syndication_id: id, title, ...extra })
    serve({
      '/api/graph/profile': COMP,
      'q=viaria': { total: 1, total_exact: true, results: [card('s2', 'Limpieza viaria', { _score: 0.71, _score_basis: 'query' })] },
      'role=lost': { total: 1, total_exact: true, results: [card('s2', 'Limpieza viaria')] },
      '/api/search/of/company/B12345678': { total: 2, total_exact: true, results: [card('s1', 'Limpieza de colegios'), card('s2', 'Limpieza viaria')] },
    })
    render(<ProfilePage kind="company" id="B12345678" />)
    await screen.findByRole('heading', { name: 'LIMPIEZAS SL' })
    fireEvent.click(screen.getByRole('tab', { name: /Licitaciones/ }))
    expect(await screen.findByRole('link', { name: 'Limpieza de colegios' })).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: /Sin ganar/ }))
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Limpieza de colegios' })).toBeNull())
    fireEvent.change(screen.getByRole('searchbox', { name: /Buscar en sus licitaciones/ }), { target: { value: 'viaria' } })
    expect(await screen.findByText('Muy relevante', {}, { timeout: 2000 })).toBeTruthy()
  })
})

describe('the public registers on the pages', () => {
  const STRUCT_AU = {
    kind: 'authority', id: 'L01', name: 'Ayuntamiento de Soria',
    register: { dir3: 'L01420173', level: 3, entity_type: 'Entidad local' },
    ancestors: [{ dir3: 'A07', name: 'Castilla y León', id: 'CYL' }, { dir3: 'L01420173', name: 'Ayuntamiento de Soria', id: 'L01' }],
    parents: [{ id: 'CYL', name: 'Junta de Castilla y León', contracts: 900 }],
    children: [{ id: 'PM1', name: 'Patronato de Deportes', contracts: 12 }], children_total: 1, same_entity: [],
  }

  it('nearGraph draws an empresa with its clients, the órgano it also is and its rivals', async () => {
    const { nearGraph } = await import('./structure.jsx')
    const { graph, layout } = nearGraph(COMP, { same_entity: [{ id: 'L09', name: 'Soc' }] }, [{ id: 'R1', name: 'CLECE SA' }])
    expect(graph.center).toBe('company:B12345678')
    expect(graph.edges.map((e) => [e.src, e.dst, e.rel])).toEqual([
      ['company:B12345678', 'authority:L09', 'SAME_ENTITY_AS'], ['authority:L01', 'company:B12345678', 'DEALT'],
      ['company:B12345678', 'company:R1', 'RIVAL']])
    expect(layout.items).toEqual(['authority:L09', 'authority:L01', 'company:R1'])
  })

  it('an órgano: its chain of units, Dependencias, and the figures with its dependents', async () => {
    serve({ '/api/graph/structure': STRUCT_AU, 'scope=tree': { ...AUTH, kpis: { contracts: 7, awarded: 900, companies: 4 }, scope: { tree: true, authorities: 2 } },
      '/api/graph/profile': AUTH })
    render(<ProfilePage kind="authority" id="L01" />)
    expect(await screen.findByRole('link', { name: 'Castilla y León' })).toHaveAttribute('href', '#/organo/CYL')
    expect(screen.getByText(/Entidad local · nivel 3/)).toBeInTheDocument()
    // «Jerarquía»: the órgano above, this one, its dependent — and the switch that sums the branch
    const tree = screen.getByRole('region', { name: 'Jerarquía' })
    expect(within(tree).getByRole('link', { name: 'Junta de Castilla y León' })).toHaveAttribute('href', '#/organo/CYL')
    expect(within(tree).getByRole('link', { name: 'Patronato de Deportes' })).toHaveAttribute('href', '#/organo/PM1')
    fireEvent.click(within(tree).getByRole('switch', { name: /Sumar su dependiente/ }))
    expect(await screen.findByText(/Suman 2 órganos que han adjudicado/)).toBeInTheDocument()
    expect(tree.querySelector('.pf-tn-self.sum')).toBeTruthy()
    expect(globalThis.fetch.mock.calls.some(([u]) => String(u).includes('scope=tree'))).toBe(true)
    fireEvent.click(screen.getByRole('tab', { name: /Dependencias · 2/ }))
    expect(within(await screen.findByRole('tabpanel')).getByRole('link', { name: 'Patronato de Deportes' })).toHaveAttribute('href', '#/organo/PM1')
  })

  it('an empresa that is a public body: its kind, the órgano it also is, and its encargos', async () => {
    const enc = { n: 2, eur: 120, share_n: 1, share_eur: 0.8, by_admin: [{ name: 'Junta de Castilla y León', n: 2, eur: 120, share_n: 1, share_eur: 1 }] }
    serve({ '/api/graph/structure': { kind: 'company', id: 'B12345678', register: { invente: 'X1', invente_type: 'Sociedad mercantil' },
      same_entity: [{ id: 'L09', name: 'Sociedad Pública de Infraestructuras' }], same_nif: [] },
    '/api/graph/profile/rivals': { rivals: [] }, '/api/graph/profile': { ...COMP, encargos: enc } })
    render(<ProfilePage kind="company" id="B12345678" />)
    expect(await screen.findByText('Empresa · Entidad pública')).toBeInTheDocument()
    expect(screen.getByText('Entidad pública · Sociedad mercantil')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Ver como órgano.*Sociedad Pública de Infraestructuras/ })).toHaveAttribute('href', '#/organo/L09')
    expect(screen.getByText(/son encargos/)).toHaveTextContent('El 80 % del importe que gana')
  })
})

describe('the Jerarquía org chart', () => {
  it('lays out parent, órgano and two columns of dependents, joined at right angles', async () => {
    const { chartLayout, elbow } = await import('./orgchart.jsx')
    const kids = [1, 2, 3].map((i) => ({ id: `K${i}`, name: `Hijo ${i}` }))
    const { nodes } = chartLayout(400, { id: 'P', name: 'Padre' }, { name: 'Yo' }, kids)
    const at = Object.fromEntries(nodes.map((n) => [n.key, n]))
    expect(at.up.y).toBeLessThan(at.self.y)
    expect(at['kid:K1'].x).toBeLessThan(at['kid:K2'].x)          // left column, then right
    expect(at['kid:K3'].y).toBeGreaterThan(at['kid:K1'].y)       // next row
    // every path is made of horizontal and vertical moves only
    for (const k of ['self', 'kid:K1', 'kid:K2', 'kid:K3']) {
      expect(elbow(k === 'self' ? at.up : at.self, at[k])).toMatch(/^M[\d.,-]+( [VH][\d.-]+)+$/)
    }
    // dragged beside its parent, a box is still reached at right angles
    expect(elbow(at.self, { ...at['kid:K1'], x: at.self.x + at.self.w + 40, y: at.self.y })).toMatch(/^M[\d.,-]+ H[\d.-]+ V[\d.-]+ H[\d.-]+$/)
  })

  it('a dragged box moves and does not open its page; a click does', async () => {
    const { default: OrgChart } = await import('./orgchart.jsx')
    render(<OrgChart name="Yo" parent={{ id: 'P', name: 'Padre' }} kids={[{ id: 'K1', name: 'Hijo', contracts: 3 }]} />)
    const link = screen.getByRole('link', { name: 'Hijo' })
    const left = link.style.left
    fireEvent.pointerDown(link, { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
    fireEvent.pointerMove(link, { clientX: 60, clientY: 40, pointerId: 1 })
    fireEvent.pointerUp(link, { pointerId: 1 })
    expect(link.style.left).not.toBe(left)
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true })
    link.dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(true)
    expect(screen.getByRole('button', { name: /Recolocar/ })).toBeTruthy()
    const again = new MouseEvent('click', { bubbles: true, cancelable: true })
    link.dispatchEvent(again)
    expect(again.defaultPrevented).toBe(false)
  })
})
