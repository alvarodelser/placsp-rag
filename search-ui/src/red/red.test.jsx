// search-ui/src/red/red.test.jsx — the network's routes, memory, wording, search bars, filters and page.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'
import { contractTerms, edgeText, isRed, linkStyle, merge, neighbours, parseRed, redHref, remember, touch, trim } from './model.js'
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

  it('turns a sentence into a filter, shows what it understood and adds what it found', async () => {
    const { nl, neighbourhood } = await import('./redApi.js')
    nl.mockResolvedValueOnce({ kind: 'reject', message: 'Solo puedo filtrar.' })
    nl.mockResolvedValueOnce({ kind: 'filter', filter: { entity: 'company', date_from: '2025-01-01' }, description: ['Empresas', 'adjudicados desde 2025-01-01'],
      message: 'ok', cypher: 'MATCH (co:Company) …', results: [{ kind: 'company', id: 'A2', name: 'SERVICIOS SA', contracts: 3, amount: 10 }] })
    window.location.hash = '#/red'
    const { default: RedApp } = await import('./RedApp.jsx')
    await act(async () => { render(<RedApp />) })
    fireEvent.click(screen.getByRole('button', { name: /Filtros/ }))
    const box = screen.getByRole('searchbox', { name: /con palabras/ })
    fireEvent.change(box, { target: { value: 'borra todo' } })
    await act(async () => { fireEvent.submit(box.closest('form')) })
    expect(await screen.findByText(/Solo puedo filtrar/)).toBeInTheDocument()
    fireEvent.change(box, { target: { value: 'empresas que ganaron desde 2025' } })
    await act(async () => { fireEvent.submit(box.closest('form')) })
    expect(await screen.findByText('adjudicados desde 2025-01-01')).toBeInTheDocument()
    expect(screen.getByText('MATCH (co:Company) …')).toBeInTheDocument()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Añadir SERVICIOS SA a la red' })) })
    expect(neighbourhood).toHaveBeenCalledWith(expect.objectContaining({ kind: 'company', id: 'A2' }))
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'SERVICIOS SA' })).toBeInTheDocument())
    // Its criteria go to the panel, and applying them redraws the network with them.
    fireEvent.click(screen.getByRole('button', { name: 'Usar estos criterios en el panel' }))
    expect(screen.getByLabelText('Desde')).toHaveValue('2025-01-01')
    neighbourhood.mockClear()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Aplicar a la red' })) })
    await waitFor(() => expect(neighbourhood).toHaveBeenCalledWith(expect.objectContaining({ kind: 'company', id: 'A2', filter: { date_from: '2025-01-01' } })))
  })
})
