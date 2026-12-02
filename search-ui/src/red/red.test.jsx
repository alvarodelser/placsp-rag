// search-ui/src/red/red.test.jsx — the network's routes, merging, wording, picker and panel.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { edgeText, isRed, merge, neighbours, parseRed, redHref } from './model.js'
import OrgPicker from './OrgPicker.jsx'

vi.mock('./redApi.js', () => ({
  lookup: vi.fn(async () => ({ results: [
    { kind: 'company', id: 'B12345678', name: 'LIMPIEZAS MADRID SL', lots_won: 2, bids: 1 },
    { kind: 'authority', id: 'L01280796', name: 'Ayuntamiento de Madrid', contracts: 12 },
  ] })),
  neighbourhood: vi.fn(),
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

describe('RedApp', () => {
  it('loads a neighbourhood and lists it in words', async () => {
    const { neighbourhood } = await import('./redApi.js')
    neighbourhood.mockResolvedValue({
      center: 'contract:c1', total: 1, shown: 1, truncated: false,
      nodes: [{ id: 'contract:c1', kind: 'contract', key: 'c1', name: 'Limpieza de colegios' },
        { id: 'authority:L1', kind: 'authority', key: 'L1', name: 'Ayuntamiento de Madrid' },
        { id: 'company:B1', kind: 'company', key: 'B1', name: 'LIMPIEZAS SL' },
        { id: 'company:A2', kind: 'company', key: 'A2', name: 'SERVICIOS SA' }],
      edges: [{ src: 'authority:L1', dst: 'contract:c1', rel: 'TENDERED' },
        { src: 'company:B1', dst: 'contract:c1', rel: 'PARTICIPATED', outcome: 'won', amount: 950 },
        { src: 'company:A2', dst: 'contract:c1', rel: 'PARTICIPATED', outcome: 'lost', price: 990, rank: 2 }],
    })
    HTMLCanvasElement.prototype.getContext = () => null
    window.location.hash = redHref('contract', 'c1')
    const { default: RedApp } = await import('./RedApp.jsx')
    await act(async () => { render(<RedApp />) })
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Limpieza de colegios' })).toBeInTheDocument())
    expect(neighbourhood).toHaveBeenCalledWith(expect.objectContaining({ kind: 'contract', id: 'c1', bidders: true }), expect.anything())
    expect(screen.getByRole('button', { name: /LIMPIEZAS SL\. Adjudicataria\. Seleccionar/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /SERVICIOS SA\. No adjudicataria · puesto 2/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Explorar desde Ayuntamiento de Madrid' })).toHaveAttribute('href', '#/red/authority/L1')
    fireEvent.click(screen.getByRole('button', { name: /SERVICIOS SA\. No adjudicataria/ }))
    expect(screen.getByRole('heading', { level: 2, name: 'SERVICIOS SA' })).toBeInTheDocument()
  })
})
