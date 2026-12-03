// search-ui/src/red/red.test.jsx — the network's routes, memory, wording, search bars, filters and page.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'
import { cleanGroup, activeFilterList, removeFromGroup } from '../filters.js'
import { EMPTY_GRAPH_FILTER } from './GraphFilters.jsx'
import { graphFilterToGroup, groupToGraphFilter, contractTerms, edgeText, isRed, linkStyle, merge, neighbours, parseRed, redHref, remember, touch, trim } from './model.js'
import OrgPicker from './OrgPicker.jsx'
import OrgSearch from './OrgSearch.jsx'

vi.mock('./redApi.js', () => ({
  lookup: vi.fn(async () => ({ results: [
    { kind: 'company', id: 'B12345678', name: 'LIMPIEZAS MADRID SL', lots_won: 2, bids: 1 },
    { kind: 'authority', id: 'L01280796', name: 'Ayuntamiento de Madrid', contracts: 12 },
  ] })),
  neighbourhood: vi.fn(),
  find: vi.fn(),
  nl: vi.fn(),
}))

describe('routes', () => {
  it('reads and writes #/red/<kind>/<id>', () => {
    const href = redHref('contract', 'https://x/y?z=1')
    expect(parseRed(href)).toEqual({ kind: 'contract', id: 'https://x/y?z=1', params: {} })
    expect(parseRed('#/red')).toEqual({ kind: null, id: null, params: {} })
    expect(parseRed('#/red/lot/a:1').kind).toBeNull()
    expect(isRed('#/red/company/B1')).toBe(true)
    expect(isRed('#/redirect')).toBe(false)
    expect(isRed('#/pilot')).toBe(false)
  })
})

describe('graph model', () => {
  const a = { center: 'company:A', nodes: [{ id: 'company:A', name: 'A' }, { id: 'contract:c', kind: 'contract', name: 'C' }],
    edges: [{ src: 'company:A', dst: 'contract:c', rel: 'PARTICIPATED', outcome: 'won' }] }
  const b = { center: 'contract:c', nodes: [{ id: 'contract:c', kind: 'contract', name: 'C', amount: 5 }, { id: 'company:B', name: 'B' }],
    edges: [{ src: 'company:A', dst: 'contract:c', rel: 'PARTICIPATED', outcome: 'won' },
      { src: 'company:B', dst: 'contract:c', rel: 'PARTICIPATED', outcome: 'lost' }] }

  it('merges without duplicates and keeps the first centre', () => {
    const m = merge(a, b)
    expect(m.center).toBe('company:A')
    expect(m.nodes.map((n) => n.id)).toEqual(['company:A', 'contract:c', 'company:B'])
    expect(m.nodes[1].amount).toBe(5)
    expect(m.edges).toHaveLength(2)
  })

  it('lists the neighbours of a node', () => {
    expect(neighbours(merge(a, b), 'contract:c').map((x) => x.node.id)).toEqual(['company:A', 'company:B'])
  })

  it('remembers what was loaded and forgets the least recently seen past the cap', () => {
    let g = remember(null, a, { tick: 1, max: 3 })
    g = remember(g, b, { tick: 2, max: 3 })
    expect(g.nodes.map((n) => [n.id, n.seen])).toEqual([['company:A', 1], ['contract:c', 2], ['company:B', 2]])
    const c = { center: 'company:D', nodes: [{ id: 'company:D' }], edges: [{ src: 'company:D', dst: 'contract:c', rel: 'PARTICIPATED' }] }
    const h = remember(g, c, { tick: 3, max: 3 })       // A (seen at 1) goes, with its edge
    expect(h.nodes.map((n) => n.id)).toEqual(['contract:c', 'company:B', 'company:D'])
    expect(h.edges.every((e) => e.src !== 'company:A')).toBe(true)
    // touched nodes are kept instead
    const t = remember(touch(g, ['company:A'], 9), c, { tick: 10, max: 3 })
    expect(t.nodes.map((n) => n.id)).toContain('company:A')
    expect(trim(g, 1, new Set(['company:A'])).nodes.map((n) => n.id)).toEqual(['company:A'])
  })

  it('draws a link green only when it is an award', () => {
    expect(linkStyle({ rel: 'PARTICIPATED', outcome: 'won' }).color).toBe('#16a34a')
    for (const o of ['lost', 'excluded', 'unknown', undefined]) expect(linkStyle({ rel: 'PARTICIPATED', outcome: o }).color).toBe('#9ca3af')
    expect(linkStyle({ rel: 'TENDERED' }).color).toBe('#9ca3af')
  })

  it('keeps only the contract terms of a filter', () => {
    expect(contractTerms({ entity: 'authority', name: 'x', date_from: '2025-01-01', cpv: [], nuts: ['ES30'], amount_min: undefined }))
      .toEqual({ date_from: '2025-01-01', nuts: ['ES30'] })
  })

  it('words an edge', () => {
    expect(edgeText({ rel: 'PARTICIPATED', outcome: 'won', lots: 3, lots_won: 2 })).toBe('Adjudicataria · 2 de 3 lotes')
    expect(edgeText({ rel: 'PARTICIPATED', outcome: 'lost', rank: 2 })).toBe('No adjudicataria · puesto 2')
    expect(edgeText({ rel: 'PARTICIPATED' })).toBe('Resultado desconocido')
    expect(edgeText({ rel: 'TENDERED', src: 'authority:a', dst: 'contract:c' }, 'authority:a')).toBe('Contrato que licitó')
    expect(edgeText({ rel: 'TENDERED', src: 'authority:a', dst: 'contract:c' }, 'contract:c')).toBe('Órgano que lo licitó')
  })
})

describe('the network filter is the search filter', () => {
  const g = { ...EMPTY_GRAPH_FILTER.groups[0], cpv: ['45000000'], nuts: ['ES30'], authority: ['L1'], company: ['B1'], company_role: 'won',
    pub_from: '2025-01-01', pub_to: '', budget_min: '1000', budget_max: '500000', contract_type: ['3'], max_bids: '1', labels: { B1: 'LIMPIEZAS SL' } }

  it('turns a group into graph_filter keys and back', () => {
    const f = groupToGraphFilter(g)
    expect(f).toEqual({ cpv: ['45000000'], nuts: ['ES30'], authority_ids: ['L1'], company_nifs: ['B1'], role: 'won',
      date_from: '2025-01-01', amount_max: 500000, contract_type: ['3'], max_bids: 1 })       // 1000 is the slider's end: no limit
    const back = graphFilterToGroup({ ...f, entity: 'authority', name: 'ayto', authority_name: 'madrid' })
    expect(back.group).toMatchObject({ company: ['B1'], company_role: 'won', pub_from: '2025-01-01', budget_max: '500000', max_bids: '1' })
    expect(back.listing).toEqual({ entity: 'authority', name: 'ayto' })
    expect(back.extra).toEqual({ authority_name: 'madrid' })
  })

  it('shows the network-only criteria as chips and never sends them to the search', () => {
    const chips = activeFilterList(g)
    expect(chips).toContainEqual({ field: 'company', value: 'B1', label: 'LIMPIEZAS SL (ganó)' })
    expect(chips).toContainEqual({ field: 'competition', value: 'un único licitador' })
    expect(removeFromGroup(g, 'competition').max_bids).toBe('')
    expect(removeFromGroup(g, 'company', 'B1').company).toEqual([])
    const sent = cleanGroup(g)
    expect(sent).not.toHaveProperty('company')
    expect(sent).not.toHaveProperty('max_bids')
  })
})

describe('OrgPicker', () => {
  beforeEach(() => vi.useRealTimers())

  it('is a combobox that suggests, moves with the keyboard and picks with Enter', async () => {
    const onPick = vi.fn()
    render(<OrgPicker label="Buscar" onPick={onPick} />)
    const box = screen.getByRole('combobox', { name: 'Buscar' })
    fireEvent.change(box, { target: { value: 'madrid' } })
    const options = await screen.findAllByRole('option')
    expect(options).toHaveLength(2)
    expect(box).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('status')).toHaveTextContent('2 organizaciones encontradas')
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    expect(box.getAttribute('aria-activedescendant')).toBe(options[1].id)
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ kind: 'authority', id: 'L01280796' }))
  })

  it('keeps chosen organizations as removable chips in multi mode', async () => {
    const onChange = vi.fn()
    const value = [{ kind: 'company', id: 'B12345678', name: 'LIMPIEZAS MADRID SL' }]
    render(<OrgPicker label="Empresas" value={value} onChange={onChange} kind="company" />)
    fireEvent.click(screen.getByRole('button', { name: 'Quitar LIMPIEZAS MADRID SL' }))
    expect(onChange).toHaveBeenCalledWith([])
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'madrid' } })
    const options = await screen.findAllByRole('option')
    expect(options).toHaveLength(1)                   // the chosen one is not offered again
  })
})

describe('OrgSearch', () => {
  it('narrows to a scope that becomes the button, and the button takes the highlighted suggestion', async () => {
    const { lookup } = await import('./redApi.js')
    const onPick = vi.fn()
    render(<OrgSearch onPick={onPick}><button type="button">Extra</button></OrgSearch>)
    expect(screen.getByRole('button', { name: 'Extra' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Órganos/ }))
    expect(screen.getByRole('button', { name: /En todo/ })).toBeInTheDocument()
    const box = screen.getByRole('combobox', { name: /solo órganos/ })
    fireEvent.change(box, { target: { value: 'madrid' } })
    await screen.findAllByRole('option')
    expect(lookup).toHaveBeenLastCalledWith('madrid', 'authority', expect.anything())
    fireEvent.submit(box.closest('form'))
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ id: 'B12345678' }))
  })
})

const NB = {
  'contract:c1': {
    center: 'contract:c1', total: 1, shown: 1, truncated: false,
    nodes: [{ id: 'contract:c1', kind: 'contract', key: 'c1', name: 'Limpieza de colegios' },
      { id: 'authority:L1', kind: 'authority', key: 'L1', name: 'Ayuntamiento de Madrid' },
      { id: 'company:B1', kind: 'company', key: 'B1', name: 'LIMPIEZAS SL' },
      { id: 'company:A2', kind: 'company', key: 'A2', name: 'SERVICIOS SA' }],
    edges: [{ src: 'authority:L1', dst: 'contract:c1', rel: 'TENDERED' },
      { src: 'company:B1', dst: 'contract:c1', rel: 'PARTICIPATED', outcome: 'won', amount: 950 },
      { src: 'company:A2', dst: 'contract:c1', rel: 'PARTICIPATED', outcome: 'lost', price: 990, rank: 2 }],
  },
  'company:A2': {
    center: 'company:A2', total: 1, shown: 1, truncated: false,
    nodes: [{ id: 'company:A2', kind: 'company', key: 'A2', name: 'SERVICIOS SA' },
      { id: 'contract:c9', kind: 'contract', key: 'c9', name: 'Jardines' }],
    edges: [{ src: 'company:A2', dst: 'contract:c9', rel: 'PARTICIPATED', outcome: 'won' }],
  },
}

describe('RedApp', () => {
  beforeEach(async () => {
    const { neighbourhood } = await import('./redApi.js')
    neighbourhood.mockReset()
    neighbourhood.mockImplementation(async ({ kind, id }) => NB[`${kind}:${id}`])
    HTMLCanvasElement.prototype.getContext = () => null
  })

  it('loads a node, lists it in words, grows with each load and clears on demand', async () => {
    const { neighbourhood } = await import('./redApi.js')
    window.location.hash = redHref('contract', 'c1')
    const { default: RedApp } = await import('./RedApp.jsx')
    await act(async () => { render(<RedApp />) })
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Limpieza de colegios' })).toBeInTheDocument())
    expect(neighbourhood).toHaveBeenCalledWith(expect.objectContaining({ kind: 'contract', id: 'c1', limit: 40 }))
    expect(screen.queryByRole('checkbox', { name: /licitadores/i })).toBeNull()      // bidders are always drawn
    expect(screen.getByRole('button', { name: /LIMPIEZAS SL\. Adjudicataria\. Seleccionar/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /SERVICIOS SA\. No adjudicataria · puesto 2/ })).toBeInTheDocument()

    // Loading a neighbour adds to the network: both contracts are there.
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Cargar los vecinos de SERVICIOS SA' })) })
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'SERVICIOS SA' })).toBeInTheDocument())
    const trail = screen.getByRole('navigation', { name: 'Lo cargado en la red' })
    expect(within(trail).getByRole('button', { name: /Limpieza de colegios/ })).toBeInTheDocument()
    expect(within(trail).getByRole('button', { name: /SERVICIOS SA/ })).toBeInTheDocument()
    expect(within(trail).getByText('5 de 500 entidades en memoria')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Jardines. Adjudicataria/ })).toBeInTheDocument()

    // Selecting what is loaded does not ask again.
    neighbourhood.mockClear()
    fireEvent.click(within(trail).getByRole('button', { name: /Limpieza de colegios/ }))
    expect(screen.getByRole('heading', { level: 2, name: 'Limpieza de colegios' })).toBeInTheDocument()
    expect(neighbourhood).not.toHaveBeenCalled()

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Limpiar/ })) })
    expect(screen.queryByRole('navigation', { name: 'Lo cargado en la red' })).toBeNull()
    expect(screen.getByRole('heading', { level: 2, name: /Explora la red/ })).toBeInTheDocument()
    expect(window.location.hash).toBe('#/red')
  })

  it('filters on the search filter screen, from a sentence or by hand, and lists what it describes', async () => {
    const { nl, find, neighbourhood } = await import('./redApi.js')
    nl.mockResolvedValueOnce({ kind: 'reject', message: 'Solo puedo filtrar.' })
    nl.mockResolvedValueOnce({ kind: 'filter', filter: { entity: 'company', date_from: '2025-01-01', authority_name: 'madrid' },
      description: ['Empresas', 'adjudicados desde 2025-01-01'], message: 'ok', cypher: 'MATCH (co:Company) …',
      results: [{ kind: 'company', id: 'A2', name: 'SERVICIOS SA', contracts: 3, amount: 10 }] })
    find.mockResolvedValueOnce({ results: [{ kind: 'authority', id: 'L1', name: 'Ayuntamiento de Madrid', contracts: 2 }], description: ['Órganos de contratación'] })
    window.location.hash = '#/red'
    const { default: RedApp } = await import('./RedApp.jsx')
    await act(async () => { render(<RedApp />) })

    fireEvent.click(screen.getByRole('button', { name: /Filtros/ }))
    const dialog = screen.getByRole('dialog', { name: 'Filtros de la red' })
    for (const tab of ['CPV', 'Ubicación', 'Órgano de contratación', 'Empresa', 'Adjudicación', 'Importe', 'Tipo', 'Procedimiento', 'Competencia']) {
      expect(within(dialog).getByRole('button', { name: new RegExp(`^${tab}`) })).toBeInTheDocument()
    }
    expect(within(dialog).queryByRole('button', { name: /^Estado/ })).toBeNull()       // the graph only holds awarded contracts
    expect(within(dialog).queryByText('Obligatorio')).toBeNull()

    const box = within(dialog).getByRole('searchbox', { name: /con palabras/ })
    fireEvent.change(box, { target: { value: 'borra todo' } })
    await act(async () => { fireEvent.submit(box.closest('form')) })
    expect(await within(dialog).findByText(/Solo puedo filtrar/)).toBeInTheDocument()
    fireEvent.change(box, { target: { value: 'empresas que ganaron desde 2025 con Madrid' } })
    await act(async () => { fireEvent.submit(box.closest('form')) })

    // The screen closes; what was understood is listed, and the criteria are the filter in force (as chips).
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByText('adjudicados desde 2025-01-01')).toBeInTheDocument()
    expect(screen.queryByText(/MATCH/)).toBeNull()                                  // no Cypher for the reader
    expect(screen.getByText('Adjudicación')).toBeInTheDocument()
    expect(screen.getByText('Órgano «madrid»')).toBeInTheDocument()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Añadir SERVICIOS SA a la red' })) })
    expect(neighbourhood).toHaveBeenCalledWith(expect.objectContaining({ kind: 'company', id: 'A2', filter: { date_from: '2025-01-01', authority_name: 'madrid' } }))

    // By hand: single bidder, list authorities.
    fireEvent.click(screen.getByRole('button', { name: /Filtros/ }))
    const d2 = screen.getByRole('dialog', { name: 'Filtros de la red' })
    fireEvent.click(within(d2).getByRole('button', { name: /^Competencia/ }))
    fireEvent.click(within(d2).getByRole('button', { name: /un único licitador/ }))
    fireEvent.click(within(d2).getByRole('radio', { name: /Órganos/ }))
    await act(async () => { fireEvent.click(within(d2).getByRole('button', { name: 'Listar órganos' })) })
    expect(find).toHaveBeenCalledWith(expect.objectContaining({ entity: 'authority', max_bids: 1, date_from: '2025-01-01', authority_name: 'madrid' }), 50)
    expect(await screen.findByText('Ayuntamiento de Madrid')).toBeInTheDocument()
    expect(screen.getByText('un único licitador')).toBeInTheDocument()
  })
  it('clears leftover filters when arriving from outside the network, and keeps them within it', async () => {
    const { neighbourhood } = await import('./redApi.js')
    window.location.hash = '#/red'
    const { default: RedApp } = await import('./RedApp.jsx')
    await act(async () => { render(<RedApp />) })
    fireEvent.click(screen.getByRole('button', { name: /Filtros/ }))
    const d = screen.getByRole('dialog', { name: 'Filtros de la red' })
    fireEvent.click(within(d).getByRole('button', { name: /^Competencia/ }))
    fireEvent.click(within(d).getByRole('button', { name: /un único licitador/ }))
    await act(async () => { fireEvent.click(within(d).getByRole('button', { name: 'Aplicar a la red' })) })
    expect(screen.getByText('un único licitador')).toBeInTheDocument()

    // Within the network: the filter stays and goes with the load.
    await act(async () => { window.location.hash = redHref('contract', 'c1'); window.dispatchEvent(new HashChangeEvent('hashchange')) })
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Limpieza de colegios' })).toBeInTheDocument())
    expect(neighbourhood).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'contract', id: 'c1', filter: { max_bids: 1 } }))

    // Off to the search, then a link back to a company: the filter is cleared before it is loaded.
    await act(async () => { window.location.hash = '#/'; window.dispatchEvent(new HashChangeEvent('hashchange')) })
    neighbourhood.mockClear()
    await act(async () => { window.location.hash = redHref('company', 'A2'); window.dispatchEvent(new HashChangeEvent('hashchange')) })
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'SERVICIOS SA' })).toBeInTheDocument())
    expect(neighbourhood).toHaveBeenCalledWith(expect.objectContaining({ kind: 'company', id: 'A2', filter: {} }))
    expect(neighbourhood).not.toHaveBeenCalledWith(expect.objectContaining({ filter: { max_bids: 1 } }))
    expect(screen.queryByText('un único licitador')).toBeNull()
    const trail = screen.getByRole('navigation', { name: 'Lo cargado en la red' })
    expect(within(trail).getByRole('button', { name: /SERVICIOS SA/ })).toBeInTheDocument()
    expect(within(trail).getByRole('button', { name: /Limpieza de colegios/ })).toBeInTheDocument()
  })
})
