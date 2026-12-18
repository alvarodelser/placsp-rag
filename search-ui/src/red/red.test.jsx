// search-ui/src/red/red.test.jsx — the network's routes, memory, wording, search bars, filters and page.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import React from 'react'
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'
import { cleanGroup, activeFilterList, removeFromGroup } from '../filters.js'
import { EMPTY_GRAPH_FILTER } from './GraphFilters.jsx'
import { graphFilterToGroup, groupToGraphFilter, contractTerms, edgeText, isRed, linkStyle, merge, neighbours, parseRed, redHref, remember, touch, trim,
  afterPage, bloom, clusters, display, explored, onLots, forget, itemKind, itemPart, nodeColor, pageItems, pairKey, relLabel, remaining,
  aliasLoads, labelColor, mergePublic, rootOf } from './model.js'
import { diff, stagger, popScale, pressScale, fade, moving, clockDelay } from './anim.js'
import OrgPicker from './OrgPicker.jsx'
import GraphCanvas, { arrange, sectorAngles, sectorsOf, tint } from './GraphCanvas.jsx'
import { keyFacts, registerLine } from './Details.jsx'
import OrgListPicker from './OrgListPicker.jsx'
import SearchBar from '../components/SearchBar.jsx'

vi.mock('./redApi.js', () => ({
  lookup: vi.fn(async () => ({ results: [
    { kind: 'company', id: 'B12345678', name: 'LIMPIEZAS MADRID SL', lots_won: 2, bids: 1 },
    { kind: 'authority', id: 'L01280796', name: 'Ayuntamiento de Madrid', contracts: 12 },
  ] })),
  neighbourhood: vi.fn(),
  find: vi.fn(),
  nl: vi.fn(),
  check: vi.fn(),
  details: vi.fn(async () => null),
}))

const SOLO = 'EXISTS { MATCH (ct)-[:HAS_LOT]->(l:Lot) WHERE l.n_bids = 1 }'
const SOLO_F = { cypher: [{ label: 'Un solo licitador', where: SOLO }] }

describe('structure links', () => {
  it('style, words and the dial of the structure view', () => {
    expect(linkStyle({ rel: 'PART_OF' })).toMatchObject({ drop: true, color: '#2563eb' })   // the blue drop
    expect(linkStyle({ rel: 'SAME_NIF_AS' }).dash).toBeFalsy()          // every link alike; only a bid is dashed
    expect(linkStyle({ rel: 'SAME_ENTITY_AS' })).toMatchObject(linkStyle({ rel: 'TENDERED' }))
    expect(linkStyle({ rel: 'PARTICIPATED', outcome: 'lost' }).dash).toBeTruthy()
    expect(linkStyle({ rel: 'SAME_NIF_AS' }, 'orgs').double).toBe(true)                // the organizations' own vocabulary
    expect(linkStyle({ rel: 'PART_OF' }, 'structure')).toMatchObject({ drop: true })
    expect(linkStyle({ rel: 'DEALT', won: 0, contracts: 3 }, 'orgs').dash).toBeTruthy()
    expect(relLabel({ rel: 'SAME_ENTITY_AS' })).toMatch(/misma entidad/)
    expect(relLabel({ rel: 'PARTICIPATED', outcome: 'won', src: 'company:x' })).toBe('Adjudicataria')
    expect(relLabel({ rel: 'MORE' })).toBeNull()
    expect(nodeColor({ kind: 'company', public: true })).toBe(nodeColor({ kind: 'company' }))   // told by the 8, not a tint
    expect(pageItems({ center: 'company:a', nodes: [{ id: 'company:a', kind: 'company' }, { id: 'company:t', kind: 'company', twin_only: true }] }, 'company')).toEqual([])
    const e = { src: 'authority:a', dst: 'authority:b', rel: 'PART_OF' }
    expect(edgeText(e, 'authority:a')).toBe('Depende de este órgano')
    expect(edgeText(e, 'authority:b')).toBe('Órgano que depende de él')
    expect(itemKind('authority', 'structure')).toBe('org')
    expect(itemKind('contract', 'structure')).toBe('contract')
    const d = { center: 'authority:a', items: ['company:c', 'authority:b'],
      nodes: [{ id: 'authority:a', kind: 'authority' }, { id: 'authority:b', kind: 'authority' }, { id: 'company:c', kind: 'company' }] }
    expect(pageItems(d, 'org').map((n) => n.id)).toEqual(['company:c', 'authority:b'])     // the server's order
    expect(pageItems({ ...d, items: undefined }, 'org').map((n) => n.id)).toEqual(['authority:b', 'company:c'])
  })
  it('a register line for the popup', () => {
    expect(registerLine({ kind: 'authority', name: 'Servicio', level: 'Administración Local', official_name: 'Servicio de Obras' }))
      .toBe('Administración Local · «Servicio de Obras»')
    expect(registerLine({ kind: 'authority', name: 'X' }, { register: { entity_type: 'Ayuntamiento', official_name: 'x' } })).toBe('Ayuntamiento')
    expect(registerLine({ kind: 'company', invente: 'E1' })).toBe('Entidad del sector público (INVENTE)')
    expect(registerLine({ kind: 'company' })).toBeNull()
  })
})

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
  it('joins a company to the lot it took part in, not to the lot\'s contract too', () => {
    const edges = [{ src: 'k', dst: 'l1', rel: 'HAS_LOT' }, { src: 'w', dst: 'k', rel: 'PARTICIPATED', outcome: 'won' },
      { src: 'w', dst: 'l1', rel: 'PARTICIPATED', outcome: 'won' }, { src: 'o', dst: 'k', rel: 'PARTICIPATED', outcome: 'lost' }]
    expect(onLots(edges).map((e) => `${e.src}>${e.dst}`)).toEqual(['k>l1', 'w>l1', 'o>k'])
    // lots hidden: the company hangs from the contract again
    const g = { nodes: [{ id: 'k', kind: 'contract' }, { id: 'l1', kind: 'lot' }, { id: 'w', kind: 'company' }], edges }
    expect(display(g, [], { hidden: new Set(['lot']) }).edges.map((e) => `${e.src}>${e.dst}`)).toContain('w>k')
    expect(display(g, []).edges.map((e) => `${e.src}>${e.dst}`)).not.toContain('w>k')
  })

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

  it('draws every link alike, one light grey at one weight; only what was not won is dashed', () => {
    const won = linkStyle({ rel: 'PARTICIPATED', outcome: 'won' })
    expect(won).toMatchObject({ color: '#cbd5e1' }); expect(won.dash).toBeUndefined()
    for (const o of ['lost', 'excluded', 'unknown', undefined]) {
      const s = linkStyle({ rel: 'PARTICIPATED', outcome: o })
      expect(s.color).toBe(won.color); expect(s.width).toBe(won.width); expect(s.dash?.length).toBe(2)
    }
    for (const rel of ['TENDERED', 'HAS_LOT']) { expect(linkStyle({ rel })).toMatchObject({ color: won.color, width: won.width }); expect(linkStyle({ rel }).dash).toBeUndefined() }
    // DEALT: thicker with more contracts (log), solid when the company won one, dashed when never
    const few = linkStyle({ rel: 'DEALT', contracts: 1, won: 0 }), many = linkStyle({ rel: 'DEALT', contracts: 200, won: 3 })
    expect(few.dash).toBeTruthy(); expect(many.dash).toBeUndefined()
    expect(many.width).toBeGreaterThan(few.width); expect(many.width).toBeLessThanOrEqual(7)
    for (const e of [linkStyle({ rel: 'MORE' }), few, many]) expect(e.color).toBe(won.color)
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
    expect(edgeText({ rel: 'DEALT', contracts: 1234, won: 1, last: '2025-03-01T00:00:00' })).toBe('1.234 contratos · 1 adjudicado · último 2025-03-01')
    expect(edgeText({ rel: 'DEALT', contracts: 1, won: 0 })).toBe('1 contrato · ninguno adjudicado')
  })
})

describe('the network filter is the search filter', () => {
  const g = { ...EMPTY_GRAPH_FILTER.groups[0], cpv: ['45000000'], nuts: ['ES30'], authority: ['L1'], company: ['B1'], company_role: 'won',
    pub_from: '2025-01-01', pub_to: '', budget_min: '1000', budget_max: '500000', contract_type: ['3'], cypher: [{ label: 'Un solo licitador', where: SOLO }, { label: '', where: ' ' }], labels: { B1: 'LIMPIEZAS SL' } }

  it('turns a group into graph_filter keys and back', () => {
    const f = groupToGraphFilter(g)
    expect(f).toEqual({ cpv: ['45000000'], nuts: ['ES30'], authority_ids: ['L1'], company_nifs: ['B1'], role: 'won',
      pub_from: '2025-01-01', amount_max: 500000, contract_type: ['3'], ...SOLO_F })       // 1000 is the slider's end: no limit
    const back = graphFilterToGroup({ ...f, entity: 'authority', name: 'ayto', authority_name: 'madrid' })
    expect(back.group).toMatchObject({ company: ['B1'], company_role: 'won', pub_from: '2025-01-01', budget_max: '500000', ...SOLO_F })
    expect(back.listing).toEqual({ entity: 'authority', name: 'ayto' })
    expect(back.extra).toEqual({ authority_name: 'madrid' })
  })

  it('shows the network-only criteria as chips and never sends them to the search', () => {
    const chips = activeFilterList(g)
    expect(chips).toContainEqual({ field: 'company', value: 'B1', label: 'LIMPIEZAS SL (ganó)' })
    expect(chips).toContainEqual({ field: 'cypher', value: SOLO, label: 'Un solo licitador' })
    expect(chips.filter((c) => c.field === 'cypher')).toHaveLength(1)                 // a blank condition is no filter
    expect(removeFromGroup(g, 'cypher', SOLO).cypher).toEqual([{ label: '', where: ' ' }])
    expect(removeFromGroup(g, 'company', 'B1').company).toEqual([])
    const sent = cleanGroup(g)
    expect(sent.company).toEqual(['B1'])                                           // the adjudicataria: the search knows it
    expect(cleanGroup({ ...g, company_role: 'bid' })).not.toHaveProperty('company') // a bidder: the network only
    expect(sent).not.toHaveProperty('cypher')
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

describe('OrgListPicker', () => {
  beforeEach(() => vi.useRealTimers())

  it('adds with the plus button, keeps the results open and lists the chosen ones apart', async () => {
    const onChange = vi.fn()
    const { rerender } = render(<OrgListPicker label="Órganos" value={[]} onChange={onChange} kind="authority" />)
    fireEvent.change(screen.getByRole('searchbox', { name: 'Órganos' }), { target: { value: 'madrid' } })
    const add = await screen.findAllByRole('button', { name: /^Añadir / })
    fireEvent.click(add[0])
    const picked = onChange.mock.calls[0][0]
    expect(picked).toHaveLength(1)
    rerender(<OrgListPicker label="Órganos" value={picked} onChange={onChange} kind="authority" />)
    expect(screen.getByRole('searchbox')).toHaveValue('madrid')        // the search stays
    expect(screen.getAllByRole('button', { name: `Quitar ${picked[0].name}` })).toHaveLength(2)  // in results and in the list
  })
})

describe('SearchBar on companies and authorities', () => {
  it('narrows to a scope that becomes the button, and the button takes the highlighted suggestion', async () => {
    const { lookup } = await import('./redApi.js')
    const onPick = vi.fn()
    function Bar() {
      const [scope, setScope] = React.useState('company')
      return <SearchBar scope={scope} onScope={setScope} onPick={onPick}><button type="button">Extra</button></SearchBar>
    }
    render(<Bar />)
    expect(screen.getByRole('button', { name: 'Extra' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Licitaciones/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Órganos/ }))
    expect(screen.getByRole('button', { name: /Empresas/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Empresas y órganos/ })).toBeNull()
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
    localStorage.clear()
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
    // The popup: the contract's few facts and «Acceder» to its licitación; no list of its links.
    const pop = screen.getByRole('dialog', { name: 'Contrato: Limpieza de colegios' })
    expect(within(pop).getByRole('link', { name: /Acceder/ })).toHaveAttribute('href', '#/licitacion/c1')
    expect(within(pop).queryByRole('button', { name: /Vínculos/ })).toBeNull()
    expect(within(pop).queryByRole('button', { name: /LIMPIEZAS SL/ })).toBeNull()
    expect(neighbourhood).toHaveBeenCalledWith(expect.objectContaining({ kind: 'contract', id: 'c1', limit: 20, offset: 0, sort: 'recent', bidders: 'winners', view: 'contracts' }))
    expect(screen.queryByRole('checkbox', { name: /licitadores/i })).toBeNull()      // bidders are always drawn

    // Loading a neighbour adds to the network: both contracts are there.
    pick(/^SERVICIOS SA$/)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Vecinos/ })) })
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'SERVICIOS SA' })).toBeInTheDocument())
    // The history: a button beside Filtros opens it as a sidebar; closed, it is out of the way.
    expect(screen.queryByRole('complementary', { name: 'Historial' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Historial/ }))
    const trail = screen.getByRole('complementary', { name: 'Historial' })
    expect(screen.getByRole('button', { name: /Historial/ })).toHaveAttribute('aria-expanded', 'true')
    expect(within(trail).getByRole('button', { name: /Limpieza de colegios/ })).toBeInTheDocument()
    expect(within(trail).getByRole('button', { name: /SERVICIOS SA/ })).toBeInTheDocument()
    expect(trail).toHaveTextContent('5 de 500 entidades en memoria')
    expect(within(trail).getByRole('button', { name: /SERVICIOS SA/ })).toHaveAttribute('aria-current', 'step')
    expect(within(trail).getByRole('button', { name: /SERVICIOS SA/ })).toHaveTextContent('Servicios')   // its short name
    pick(/^Jardines/)                                                    // its contract is on the map

    // Selecting what is loaded does not ask again.
    neighbourhood.mockClear()
    fireEvent.click(within(trail).getByRole('button', { name: /Limpieza de colegios/ }))
    expect(screen.getByRole('heading', { level: 2, name: 'Limpieza de colegios' })).toBeInTheDocument()
    expect(neighbourhood).not.toHaveBeenCalled()

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Limpiar/ })) })
    expect(screen.queryByRole('complementary', { name: 'Historial' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Historial/ })).toBeNull()
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull()                 // no graph, and no explanation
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
    for (const tab of ['CPV', 'Ubicación', 'Órgano de contratación', 'Empresa', 'Publicación', 'Adjudicación', 'Presupuesto', 'Tipo', 'Procedimiento', 'Avanzado']) {
      expect(within(dialog).getByRole('button', { name: new RegExp(`^${tab}`) })).toBeInTheDocument()
    }
    for (const tab of ['Estado', 'Resultado', 'Presentación', 'Última actualización']) {   // the graph only holds awarded contracts
      expect(within(dialog).queryByRole('button', { name: new RegExp(`^${tab}`) })).toBeNull()
    }
    expect(within(dialog).queryByRole('radiogroup', { name: 'Para qué es el filtro' })).toBeNull()
    expect(within(dialog).queryByText('Obligatorio')).toBeNull()

    const box = within(dialog).getByRole('searchbox', { name: /con palabras/ })
    fireEvent.change(box, { target: { value: 'borra todo' } })
    await act(async () => { fireEvent.submit(box.closest('form')) })
    expect(await within(dialog).findByText(/Solo puedo filtrar/)).toBeInTheDocument()
    fireEvent.change(box, { target: { value: 'empresas que ganaron desde 2025 con Madrid' } })
    await act(async () => { fireEvent.submit(box.closest('form')) })

    // The screen closes; what was understood is listed, and the criteria are the filter in force (the tally).
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByText('adjudicados desde 2025-01-01')).toBeInTheDocument()
    expect(screen.queryByText(/MATCH/)).toBeNull()                                  // no Cypher for the reader
    expect(screen.getByRole('button', { name: 'Filtro A (1 condición)' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Filtro A (1 condición)' }))
    expect(screen.getByRole('dialog', { name: 'Filtro A: condiciones' })).toHaveTextContent('Adjudicación')
    expect(screen.getByText('Órgano «madrid»')).toBeInTheDocument()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Añadir SERVICIOS SA a la red' })) })
    expect(neighbourhood).toHaveBeenCalledWith(expect.objectContaining({ kind: 'company', id: 'A2', filter: { award_from: '2025-01-01', authority_name: 'madrid' } }))   // the model's date_from: the award range

    expect(within(dialog).queryByRole('button', { name: /^Competencia/ })).toBeNull()

    // By hand: single bidder (a Cypher condition in Avanzado), applied to the network.
    fireEvent.click(screen.getByRole('button', { name: /Filtros/ }))
    const d2 = screen.getByRole('dialog', { name: 'Filtros de la red' })
    fireEvent.click(within(d2).getByRole('button', { name: /^Avanzado/ }))
    fireEvent.click(within(d2).getByRole('button', { name: 'Un solo licitador' }))
    await act(async () => { fireEvent.click(within(d2).getByRole('button', { name: 'Aplicar a la red' })) })
    expect(screen.queryByRole('dialog', { name: 'Filtros de la red' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Filtro A (2 condiciones)' })).toBeInTheDocument()
  })
  it('keeps its own filter when arriving from outside the network', async () => {
    const { neighbourhood } = await import('./redApi.js')
    window.location.hash = '#/red'
    const { default: RedApp } = await import('./RedApp.jsx')
    await act(async () => { render(<RedApp />) })
    fireEvent.click(screen.getByRole('button', { name: /Filtros/ }))
    const d = screen.getByRole('dialog', { name: 'Filtros de la red' })
    fireEvent.click(within(d).getByRole('button', { name: /^Avanzado/ }))
    fireEvent.click(within(d).getByRole('button', { name: 'Un solo licitador' }))
    await act(async () => { fireEvent.click(within(d).getByRole('button', { name: 'Aplicar a la red' })) })
    expect(screen.getByRole('button', { name: 'Filtro A (1 condición)' })).toBeInTheDocument()

    // Within the network: the filter stays and goes with the load.
    await act(async () => { window.location.hash = redHref('contract', 'c1'); window.dispatchEvent(new HashChangeEvent('hashchange')) })
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Limpieza de colegios' })).toBeInTheDocument())
    expect(neighbourhood).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'contract', id: 'c1', filter: SOLO_F }))

    // Off to the search, then a link back to a company: the filter stays and goes with that load too.
    await act(async () => { window.location.hash = '#/'; window.dispatchEvent(new HashChangeEvent('hashchange')) })
    neighbourhood.mockClear()
    await act(async () => { window.location.hash = redHref('company', 'A2'); window.dispatchEvent(new HashChangeEvent('hashchange')) })
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'SERVICIOS SA' })).toBeInTheDocument())
    expect(neighbourhood).toHaveBeenCalledWith(expect.objectContaining({ kind: 'company', id: 'A2', filter: SOLO_F }))
    fireEvent.click(screen.getByRole('button', { name: 'Filtro A (1 condición)' }))
    expect(screen.getByRole('dialog', { name: 'Filtro A: condiciones' })).toHaveTextContent('Un solo licitador')
    fireEvent.click(screen.getByRole('button', { name: /Historial/ }))
    const trail = screen.getByRole('complementary', { name: 'Historial' })
    expect(within(trail).getByRole('button', { name: /SERVICIOS SA/ })).toBeInTheDocument()
    expect(within(trail).getByRole('button', { name: /Limpieza de colegios/ })).toBeInTheDocument()
  })
})

describe('the Avanzado tab', () => {
  it('writes Cypher conditions, adds the examples and checks them on the server', async () => {
    const { check } = await import('./redApi.js')
    const { default: CypherConditions } = await import('./CypherConditions.jsx')
    function Host() {
      const [v, setV] = React.useState([])
      return <><CypherConditions value={v} onChange={setV} /><output data-testid="v">{JSON.stringify(v)}</output></>
    }
    render(<Host />)
    const value = () => JSON.parse(screen.getByTestId('v').textContent)
    fireEvent.click(screen.getByRole('button', { name: /^Su órgano tuvo contratos en/ }))
    expect(value()[0].where).toMatch(/\(a\)-\[:TENDERED\]->\(c2:Contract\)/)
    expect(screen.getByRole('button', { name: /^Su órgano tuvo contratos en/ })).toBeDisabled()     // once is enough

    fireEvent.click(screen.getByRole('button', { name: /Añadir condición/ }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Nombre de la condición 2' }), { target: { value: 'Raro' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Cypher de la condición 2' }), { target: { value: 'ct.x = = 1' } })
    expect(value()[1]).toEqual({ label: 'Raro', where: 'ct.x = = 1' })
    check.mockResolvedValueOnce({ ok: false, message: "Invalid input '='" })
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: /Comprobar/ })[1]) })
    expect(check).toHaveBeenCalledWith('ct.x = = 1')
    expect(screen.getByText("Invalid input '='")).toBeInTheDocument()
    check.mockResolvedValueOnce({ ok: true, where: value()[0].where })
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: /Comprobar/ })[0]) })
    expect(screen.getByText('Condición válida.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Quitar la condición 2' }))
    expect(value()).toHaveLength(1)
  })
})

describe('the dial around the expanded node', () => {
  const build = (center, ns, es) => {
    const nodes = ns.map(([id, kind]) => ({ id, kind, r: 6, deg: 1, ...(kind === 'more' ? { w: 50, parent: center } : {}) }))
    const byId = Object.fromEntries(nodes.map((n) => [n.id, n]))
    const links = es.map(([src, dst, outcome]) => ({ src, dst, outcome }))
    const c = byId[center]; c.x = 0; c.y = 0
    return { c, nodes, links, byId }
  }
  const dist = (n, c = { x: 0, y: 0 }) => Math.hypot(n.tx - c.x, n.ty - c.y)
  const clock = (n) => ((Math.atan2(n.ty, n.tx) + Math.PI / 2) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI)

  it('puts an authority\'s contracts on the first ring, clockwise from 12 in the server\'s order, and their companies beyond', () => {
    const { c, nodes, links, byId } = build('a', [['a', 'authority'], ['k1', 'contract'], ['k2', 'contract'], ['k3', 'contract'], ['co', 'company'], ['more:a', 'more']],
      [['a', 'k1'], ['a', 'k2'], ['a', 'k3'], ['co', 'k2', 'won'], ['a', 'more:a']])
    const job = arrange(c, nodes, links, byId, { items: ['k3', 'k1', 'k2'] })
    expect(job.span).toBeCloseTo(2 * Math.PI)
    const r1 = dist(byId.k1)
    expect(dist(byId.k2)).toBeCloseTo(r1); expect(dist(byId.k3)).toBeCloseTo(r1); expect(r1).toBeGreaterThanOrEqual(95)
    // the order of the page, round the clock; the "+N" last
    expect(clock(byId.k3)).toBeCloseTo(0)
    expect(clock(byId.k3)).toBeLessThan(clock(byId.k1)); expect(clock(byId.k1)).toBeLessThan(clock(byId.k2))
    expect(clock(byId.k2)).toBeLessThan(clock(byId['more:a']))
    expect(job.ids.get('k3').frac).toBe(0); expect(job.ids.get('co').tier).toBe(1)
    // the company beyond, facing its contract
    expect(dist(byId.co)).toBeGreaterThan(r1 + 50)
    expect(Math.atan2(byId.co.ty, byId.co.tx)).toBeCloseTo(Math.atan2(byId.k2.ty, byId.k2.tx))
  })

  it('another order moves the same contracts round the dial', () => {
    const { c, nodes, links, byId } = build('a', [['a', 'authority'], ['k1', 'contract'], ['k2', 'contract']], [['a', 'k1'], ['a', 'k2']])
    arrange(c, nodes, links, byId, { items: ['k1', 'k2'] })
    expect(clock(byId.k1)).toBeLessThan(clock(byId.k2))
    arrange(c, nodes, links, byId, { items: ['k2', 'k1'], first: false })
    expect(clock(byId.k2)).toBeLessThan(clock(byId.k1))
  })

  it('keeps a readable spacing: past the largest ring, the rest go on further rings', () => {
    const many = Array.from({ length: 160 }, (_, i) => [`k${i}`, 'contract'])
    const { c, nodes, links, byId } = build('a', [['a', 'authority'], ...many], many.map(([id]) => ['a', id]))
    arrange(c, nodes, links, byId, { items: many.map(([id]) => id) })
    expect(dist(byId.k0)).toBeLessThanOrEqual(260)
    expect(dist(byId.k159)).toBeGreaterThan(dist(byId.k0))
    const ring = many.map(([id]) => byId[id]).filter((n) => Math.abs(dist(n) - dist(byId.k0)) < 1)
    const gaps = ring.map((n, i) => Math.hypot(n.tx - ring[(i + 1) % ring.length].tx, n.ty - ring[(i + 1) % ring.length].ty))
    expect(Math.min(...gaps)).toBeGreaterThan(14)
  })

  it('opens half a dial facing away from the rest of the network, stepping out to make room, and leaves the path alone', () => {
    const { c, nodes, links, byId } = build('k', [['k', 'contract'], ['a', 'authority'], ['w', 'company'], ['b', 'company'], ['x', 'contract']],
      [['a', 'k'], ['w', 'k', 'won'], ['b', 'k', 'lost'], ['a', 'x']])
    byId.a.x = -200; byId.a.y = 0; byId.x.x = -250; byId.x.y = 60             // the authority (path) and another contract, to the left
    const job = arrange(c, nodes, links, byId, { fixed: new Set(['a']) })
    expect(job.span).toBeCloseTo(Math.PI)
    expect(byId.a.tx).toBeUndefined()                                          // the path stays put
    expect(byId.k.tx).toBeGreaterThan(0)                                       // the contract steps out, away from it
    for (const n of [byId.w, byId.b]) expect(n.tx).toBeGreaterThan(byId.k.tx - 1)
    expect(clock({ tx: byId.w.tx - byId.k.tx, ty: byId.w.ty - byId.k.ty })).not.toBeCloseTo(clock({ tx: byId.b.tx - byId.k.tx, ty: byId.b.ty - byId.k.ty }))
  })

  it('keeps a contract\'s lots close round it, each facing its companies, which go on the dial lot by lot', () => {
    const { c, nodes, links, byId } = build('k', [['k', 'contract'], ['a', 'authority'], ['l1', 'lot'], ['l2', 'lot'], ['w1', 'company'], ['w2', 'company']],
      [['a', 'k'], ['k', 'l1'], ['k', 'l2'], ['w2', 'l2', 'won'], ['w1', 'l1', 'won']])
    byId.l1.key = 'k:1'; byId.l2.key = 'k:2'
    const job = arrange(c, nodes, links, byId)
    for (const lo of [byId.l1, byId.l2]) expect(dist(lo)).toBeLessThan(45)
    for (const w of [byId.w1, byId.w2]) { expect(dist(w)).toBeGreaterThanOrEqual(95); expect(job.ids.get(w.id).tier).toBe(0) }
    expect(job.ids.get('a').frac).toBe(0)                                           // the authority first, then lot 1's, lot 2's
    expect(job.ids.get('w1').frac).toBeLessThan(job.ids.get('w2').frac)
    const ang = (n) => Math.atan2(n.ty, n.tx)
    expect(Math.cos(ang(byId.l1) - ang(byId.w1))).toBeGreaterThan(0.9)
  })
})

describe('pages and "+N" clusters', () => {
  const c = (k) => ({ id: `contract:${k}`, kind: 'contract', key: k, name: k })
  const page = (ids, meta) => ({ center: 'authority:L1', ...meta,
    nodes: [{ id: 'authority:L1', kind: 'authority', key: 'L1', name: 'Ayto' }, ...ids.map(c), { id: 'company:B1', kind: 'company', key: 'B1' }],
    edges: [...ids.map((k) => ({ src: 'authority:L1', dst: `contract:${k}`, rel: 'TENDERED' })), { src: 'company:B1', dst: `contract:${ids[0]}`, rel: 'PARTICIPATED', outcome: 'won' }] })

  it('lists a page\'s items in order and cuts one out with what hangs from it', () => {
    const d = page(['a', 'b'], { total: 10, shown: 2 })
    expect(pageItems(d, 'contract').map((n) => n.id)).toEqual(['contract:a', 'contract:b'])
    const part = itemPart(d, 'contract:a')
    expect(part.nodes.map((n) => n.id).sort()).toEqual(['authority:L1', 'company:B1', 'contract:a'])
    expect(part.edges).toHaveLength(2)
    expect(itemKind('authority', 'orgs')).toBe('company'); expect(itemKind('company', 'orgs')).toBe('authority')
    expect(itemKind('contract', 'orgs')).toBe('contract'); expect(itemKind('company', 'contracts')).toBe('contract')
  })

  it('counts what is left as pages come in, and one by one', () => {
    let l = afterPage({ id: 'authority:L1', next: 0, picked: [], items: [] }, page(['a', 'b'], { meta: { total: 1194, shown: 2 } }), { offset: 0, items: ['contract:a', 'contract:b'] })
    expect([l.total, l.next, remaining(l)]).toEqual([1194, 2, 1192])
    l = afterPage(l, { meta: { total: 1194, shown: 12 } }, { offset: 2, items: ['contract:x'] })
    expect([l.next, remaining(l)]).toEqual([14, 1180])
    l = afterPage(l, {}, { pick: 40, items: ['contract:y'] })                 // chosen from further on
    expect([l.next, remaining(l), l.items.length]).toEqual([14, 1179, 4])
    l = afterPage(l, { shown: 50 }, { offset: 14 })                            // the page that holds it
    expect([l.next, remaining(l)]).toEqual([64, 1194 - 64])
  })

  it('builds the clusters from what is loaded, not counted as entities, gone with their node or kind', () => {
    const g = { center: 'authority:L1', nodes: [{ id: 'authority:L1', kind: 'authority' }, { id: 'contract:a', kind: 'contract', n_hidden_bidders: 3 }, { id: 'contract:b', kind: 'contract', n_hidden_bidders: 0 }],
      edges: [{ src: 'authority:L1', dst: 'contract:a', rel: 'TENDERED' }] }
    const loads = [{ id: 'authority:L1', center: 'authority:L1', of: 'contract', total: 1194, next: 20, picked: [] }]
    // the bidders' "+N" only on the contract selected
    expect(clusters(g, loads).nodes.map((n) => n.id)).toEqual(['more:authority:L1'])
    const sel = { selected: 'contract:a' }
    const { nodes, edges } = clusters(g, loads, sel)
    expect(nodes.map((n) => [n.id, n.name, n.parent])).toEqual([
      ['more:authority:L1', '+1.174 contratos', 'authority:L1'], ['more:contract:a:bidders', '+3 licitadores', 'contract:a']])
    expect(edges).toEqual([{ src: 'authority:L1', dst: 'more:authority:L1', rel: 'MORE', of: 'contract' }, { src: 'contract:a', dst: 'more:contract:a:bidders', rel: 'MORE', of: 'company' }])
    // all its bidders loaded: no "+N licitadores"; nothing left: no "+N"
    expect(clusters(g, [...loads, { id: 'contract:a', center: 'contract:a', bidders: 'all', total: 1, next: 1 }], sel).nodes.map((n) => n.id)).toEqual(['more:authority:L1'])
    expect(clusters(g, [{ ...loads[0], next: 1194 }], sel).nodes.map((n) => n.id)).toEqual(['more:contract:a:bidders'])
    // its node forgotten (memory trimmed it): its cluster goes too
    expect(clusters({ ...g, nodes: g.nodes.slice(1) }, loads, sel).nodes.map((n) => n.id)).toEqual(['more:contract:a:bidders'])
    // hiding a kind hides its nodes, their links and the clusters of that kind
    const d = display(g, loads, { hidden: new Set(['contract']) })
    expect(d.nodes.map((n) => n.id)).toEqual(['authority:L1'])
    expect(d.edges).toEqual([])
    expect(display(g, loads, { selected: 'contract:a' }).nodes).toHaveLength(5)
    expect(g.nodes).toHaveLength(3)                                                          // the graph is left alone
  })

  it('marks the new items of a page as petals of the cluster, and forgets old pages', () => {
    const before = { nodes: [{ id: 'authority:L1' }, { id: 'contract:a' }], edges: [] }
    const after = { nodes: [...before.nodes, { id: 'contract:x' }], edges: [] }
    const b = bloom(before, after, ['contract:a', 'contract:x'], 'more:authority:L1')
    expect(b.nodes.map((n) => n.bloom)).toEqual([undefined, undefined, 'more:authority:L1'])
    const g = { nodes: [{ id: 'authority:L1' }, { id: 'contract:a' }, { id: 'company:B1' }, { id: 'contract:k' }, { id: 'company:K' }],
      edges: [{ src: 'authority:L1', dst: 'contract:a' }, { src: 'company:B1', dst: 'contract:a' }, { src: 'authority:L1', dst: 'contract:k' }, { src: 'company:K', dst: 'contract:k' }] }
    const f = forget(g, ['contract:a', 'contract:k'], new Set(['authority:L1', 'contract:k']))
    expect(f.nodes.map((n) => n.id)).toEqual(['authority:L1', 'contract:k', 'company:K'])  // B1 hung only from a
  })
})

describe('the path explored', () => {
  const g = { nodes: ['company:A', 'contract:c', 'authority:L', 'company:B', 'contract:d'].map((id) => ({ id })),
    edges: [{ src: 'company:A', dst: 'contract:c' }, { src: 'authority:L', dst: 'contract:c' }, { src: 'company:B', dst: 'contract:c' }, { src: 'authority:L', dst: 'contract:d' }] }

  it('joins each step to where the reader came from, directly or through the node between', () => {
    const loads = [{ id: 'company:A', center: 'company:A' }, { id: 'authority:L', center: 'authority:L', from: 'company:A' },
      { id: 'contract:d', center: 'contract:d', from: 'authority:L' }, { id: 'company:Z', center: 'company:Z', from: 'contract:d' }]
    const p = explored(g, loads)
    expect([...p.expanded]).toEqual(['company:A', 'authority:L', 'contract:d'])          // Z is not in the graph
    expect(p.nodes.has('contract:c')).toBe(true)                                         // the contract between A and L
    expect([...p.edges].sort()).toEqual([pairKey('company:A', 'contract:c'), pairKey('authority:L', 'contract:c'), pairKey('authority:L', 'contract:d')].sort())
    expect(p.nodes.has('company:B')).toBe(false)                                         // a leaf: it may fade
  })
})

describe('motion', () => {
  it('tells what came and what went', () => {
    expect(diff(['a', 'b', 'c'], ['b', 'c', 'd'])).toEqual({ born: ['d'], died: ['a'] })
  })
  it('staggers new nodes: centre, contracts, then companies, nearest first, within 150 ms', () => {
    const ns = [{ id: 'co', kind: 'company', tx: 10, ty: 0 }, { id: 'k2', kind: 'contract', tx: 50, ty: 0 }, { id: 'k1', kind: 'contract', tx: 5, ty: 0 }, { id: 'c', kind: 'authority', x: 0, y: 0 }]
    const at = stagger(ns, ns[3], 1000)
    expect([...at.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id)).toEqual(['c', 'k1', 'k2', 'co'])
    expect(at.get('k1') - at.get('c')).toBeLessThanOrEqual(10)
    const many = Array.from({ length: 300 }, (_, i) => ({ id: `n${i}`, kind: 'company' }))
    expect(Math.max(...stagger(many, null, 0).values())).toBeLessThanOrEqual(150)
  })
  it('pops in with an overshoot, squashes when pressed and springs back, fades out in ~110 ms', () => {
    expect(popScale(100, 100)).toBe(0)
    const peak = Math.max(...Array.from({ length: 16 }, (_, i) => popScale(0, i * 10)))
    expect(peak).toBeGreaterThan(1.05); expect(peak).toBeLessThan(1.15)
    expect(popScale(0, 200)).toBe(1)
    const n = { _pd: 0 }
    expect(pressScale(n, 100)).toBeCloseTo(0.92)
    n._pu = 100
    expect(Math.max(...Array.from({ length: 22 }, (_, i) => pressScale(n, 100 + i * 10)))).toBeGreaterThan(1)
    expect(pressScale(n, 400)).toBe(1); expect(moving(n, 400)).toBe(false)
    expect(fade(0, 0)).toBe(0); expect(fade(0, 110)).toBe(1)
  })
})

describe('the clock', () => {
  it('sweeps round the dial fast, the ring beyond a beat later', () => {
    expect(clockDelay(0, 0, 20)).toBe(0)
    expect(clockDelay(1, 0, 20)).toBeLessThanOrEqual(340)
    expect(clockDelay(0.5, 0, 3)).toBeLessThan(clockDelay(0.5, 0, 20))           // few items: a quicker sweep
    expect(clockDelay(0, 1, 20)).toBeGreaterThan(clockDelay(0, 0, 20))
  })
})

describe('RedApp pages, views and kinds', () => {
  const ct = (i) => ({ id: `contract:k${i}`, kind: 'contract', key: `k${i}`, name: `Contrato ${i}`, n_bidders: 2, n_hidden_bidders: i === 0 ? 1 : 0 })
  const au = { id: 'authority:L1', kind: 'authority', key: 'L1', name: 'Ayuntamiento de Madrid' }
  const co = { id: 'company:B1', kind: 'company', key: 'B1', name: 'LIMPIEZAS SL' }
  const resp = ({ offset = 0, limit = 20, view = 'contracts' }) => {
    if (view === 'orgs') {
      return { center: au.id, total: 7, shown: 1, offset, view, nodes: [au, co], edges: [{ src: au.id, dst: co.id, rel: 'DEALT', contracts: 4, won: 2, amount: 1000, last: '2025-01-02' }] }
    }
    const n = Math.min(limit, 30 - offset)
    const cts = Array.from({ length: n }, (_, i) => ct(offset + i))
    return { center: au.id, total: 30, shown: n, offset, view, nodes: [au, ...cts, co],
      edges: [...cts.map((c) => ({ src: au.id, dst: c.id, rel: 'TENDERED' })), ...cts.map((c) => ({ src: co.id, dst: c.id, rel: 'PARTICIPATED', outcome: 'won' }))] }
  }
  beforeEach(async () => {
    const { neighbourhood } = await import('./redApi.js')
    neighbourhood.mockReset()
    neighbourhood.mockImplementation(async (q) => resp(q))
    HTMLCanvasElement.prototype.getContext = () => null
  })

  it('lists a few, reorders, pages, switches view and hides a kind — all from the panel', async () => {
    const { neighbourhood } = await import('./redApi.js')
    window.location.hash = redHref('authority', 'L1')
    const { default: RedApp } = await import('./RedApp.jsx')
    await act(async () => { render(<RedApp />) })
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Ayuntamiento de Madrid' })).toBeInTheDocument())
    // a "+N" has no popup: its pages are on its node's
    expect(screen.getByText((_, el) => el?.className === 'red-count' && el.textContent === '20 de 30 contratos')).toBeInTheDocument()

    // Another order: the first page again, in it
    fireEvent.click(screen.getByRole('button', { name: /^Orden/ }))
    expect(screen.queryByRole('option', { name: 'Más frecuentes' })).toBeNull()             // only for organizations
    await act(async () => { fireEvent.click(screen.getByRole('option', { name: 'Mayor importe' })) })
    expect(neighbourhood).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 0, limit: 20, sort: 'amount' }))

    // No list of them in the popup, only the count and «+»; the organization's ficha one click away
    const pop = screen.getByRole('dialog', { name: /Ayuntamiento de Madrid/ })
    expect(within(pop).queryByRole('list')).toBeNull()
    expect(within(pop).getByRole('link', { name: /Acceder/ })).toHaveAttribute('href', '#/organo/L1')

    // The rest: the "+N" goes with the last page
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '10 más' })) })
    expect(neighbourhood).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 20, limit: 20, sort: 'amount' }))
    expect(screen.queryByRole('heading', { level: 2, name: /^\+\d+ contratos/ })).toBeNull()
    pick(/^Ayuntamiento de Madrid$/)
    expect(screen.queryByRole('button', { name: /más$/ })).toBeNull()

    // Hide contracts, and show them again
    // The legend is folded at first: «Leyenda» opens it
    expect(screen.queryByRole('button', { name: 'Mostrar contratos', pressed: true })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Leyenda/ }))
    const legend = (k = 'contratos') => screen.getAllByRole('button', { name: `Mostrar ${k}` }).find((b) => b.hasAttribute('aria-pressed'))
    fireEvent.click(legend())
    expect(legend()).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(legend())
    expect(legend()).toHaveAttribute('aria-pressed', 'true')

    // Only organizations: redrawn in that view
    await act(async () => { fireEvent.click(screen.getByRole('tab', { name: 'Organizaciones' })) })
    await waitFor(() => expect(neighbourhood).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'authority', id: 'L1', view: 'orgs' })))
    expect(screen.getByRole('tab', { name: 'Organizaciones' })).toHaveAttribute('aria-selected', 'true')
  })

  it('searches among a node\'s contracts and puts the ones found on the map', async () => {
    const { neighbourhood } = await import('./redApi.js')
    neighbourhood.mockImplementation(async (q) => (q.filter?.syndication_ids
      ? { center: au.id, total: 2, shown: 2, offset: 0, view: 'contracts', nodes: [au, ct(25), ct(26)],
        edges: [ct(25), ct(26)].map((c) => ({ src: au.id, dst: c.id, rel: 'TENDERED' })) }
      : resp(q)))
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => ({ ok: true, status: 200, json: async () => (String(url).includes('/api/search/of/authority/L1')
      ? { total: 2, total_exact: true, results: [{ _id: 'u25', syndication_id: 'k25', title: 'Contrato 25' }, { _id: 'u26', syndication_id: 'k26', title: 'Contrato 26' }] }
      : {}) }))
    window.location.hash = redHref('authority', 'L1')
    const { default: RedApp } = await import('./RedApp.jsx')
    await act(async () => { render(<RedApp />) })
    const pop = await screen.findByRole('dialog', { name: /Ayuntamiento de Madrid/ })
    // its own section of the popup, idle until something is asked
    const find = within(pop).getByRole('region', { name: 'Buscar entre sus 30 contratos' })
    expect(within(find).queryByRole('button', { name: /Añadir/ })).toBeNull()
    fireEvent.change(within(find).getByRole('searchbox'), { target: { value: 'contrato' } })
    expect(await within(pop).findByRole('link', { name: 'Contrato 25' }, { timeout: 2000 })).toBeInTheDocument()
    await act(async () => { fireEvent.click(within(pop).getByRole('button', { name: /Añadir 2 a la red/ })) })
    expect(neighbourhood).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'authority', id: 'L1', limit: 2, offset: 0,
      filter: expect.objectContaining({ syndication_ids: ['k25', 'k26'] }) }))
    expect(await screen.findByText(/2 contratos en la red/)).toBeInTheDocument()
    expect(screen.getByText((_, el) => el?.className === 'red-count' && el.textContent === '20 de 30 contratos')).toBeInTheDocument()   // its pages as they were
    vi.restoreAllMocks()
  })

  it('«Organizaciones» also draws the registers\' structure: who depends on whom, the same entity', async () => {
    const { neighbourhood } = await import('./redApi.js')
    const au = { id: 'authority:L1', kind: 'authority', key: 'L1', name: 'Ayuntamiento de Madrid', entity_type: 'Ayuntamiento' }
    const up = { id: 'authority:P1', kind: 'authority', key: 'P1', name: 'Comunidad de Madrid' }
    const down = { id: 'authority:K1', kind: 'authority', key: 'K1', name: 'Junta de Distrito de Retiro' }
    const co = { id: 'company:A1', kind: 'company', key: 'A1', name: 'EMPRESA MUNICIPAL SA', invente: 'E1' }
    neighbourhood.mockImplementation(async (q) => (q.view === 'orgs' ? {
      center: au.id, total: 0, shown: 0, offset: 0, view: 'orgs', nodes: [au, { ...up, twin_only: true }, { ...down, twin_only: true }, { ...co, twin_only: true }],
      edges: [{ src: au.id, dst: up.id, rel: 'PART_OF' }, { src: down.id, dst: au.id, rel: 'PART_OF' }, { src: co.id, dst: au.id, rel: 'SAME_ENTITY_AS' }],
    } : resp(q)))
    window.location.hash = redHref('authority', 'L1')
    const { default: RedApp } = await import('./RedApp.jsx')
    await act(async () => { render(<RedApp />) })
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Ayuntamiento de Madrid' })).toBeInTheDocument())
    expect(screen.queryByRole('tab', { name: 'Estructura' })).toBeNull()                 // one tab for both
    await act(async () => { fireEvent.click(screen.getByRole('tab', { name: 'Organizaciones' })) })
    await waitFor(() => expect(neighbourhood).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'authority', id: 'L1', view: 'orgs' })))
    fireEvent.click(screen.getByRole('button', { name: /Leyenda/ }))
    expect(screen.getByText('Depende de (se estrecha hacia el superior)')).toBeInTheDocument()                    // the legend explains the new links
    expect(screen.getByText('Solo licitó, sin ganar')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('Ayuntamiento')).toBeInTheDocument())   // the register line
    // The popup has no links of its own: the same entity is drawn beside it on the map.
    expect(screen.queryByRole('button', { name: /Ver como empresa/ })).toBeNull()
  })

  it('opens in the view its route names (an old «Estructura» link opens «Organizaciones»)', async () => {
    const { neighbourhood } = await import('./redApi.js')
    window.location.hash = redHref('authority', 'L1', 'structure')
    const { default: RedApp } = await import('./RedApp.jsx')
    await act(async () => { render(<RedApp />) })
    await waitFor(() => expect(neighbourhood).toHaveBeenCalledWith(expect.objectContaining({ kind: 'authority', id: 'L1', view: 'orgs' })))
    expect(screen.getByRole('tab', { name: 'Organizaciones' })).toHaveAttribute('aria-selected', 'true')
  })

  it('shows a cluster in the panel and opens it from there', async () => {
    const { neighbourhood } = await import('./redApi.js')
    window.location.hash = redHref('authority', 'L1')
    const { default: RedApp } = await import('./RedApp.jsx')
    await act(async () => { render(<RedApp />) })
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Ayuntamiento de Madrid' })).toBeInTheDocument())
    // the first contract left one bidder out: its popup says so and loads them all
    pick(/^Contrato 0$/)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '1 licitador' })) })
    expect(neighbourhood).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'contract', id: 'k0', bidders: 'all' }))
  })
})

// Goes round the map with the keyboard until the popup is that node's.
function pick(name, key = 'ArrowLeft') {
  const c = screen.getByRole('application')
  for (let i = 0; i < 80 && !screen.queryByRole('heading', { level: 2, name }); i++) fireEvent.keyDown(c, { key })
  expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument()
}

describe('the popup\'s facts', () => {
  it('says a contract in one line: state, amount and expediente', () => {
    const n = { kind: 'contract', key: 'c9', name: 'Limpieza', expediente: 'EXP-9', amount: 900 }
    expect(keyFacts(n, null)).toMatch(/^900.* · Exp\. EXP-9$/)
    const d = { kind: 'contract', id: 'c9', expediente: 'EXP-9', status_code: 'RES', budget_amount: 1000, awarded: 30 }
    expect(keyFacts(n, d)).toMatch(/^\S.* · 30.* · Exp\. EXP-9$/)
  })

  it('says an organization\'s totals in one line', () => {
    expect(keyFacts({ kind: 'company', key: 'B2', name: 'SER SA' }, { won: 4, took_part: 9, awarded: 5000 })).toMatch(/^4 ganados de 9 · 5000/)
    expect(keyFacts({ kind: 'authority', key: 'L1', name: 'Ay' }, { contracts: 3, awarded: 10, first: '2021-01-01', last: '2025-02-01' }))
      .toMatch(/^3 contratos · 10.* · 2021–2025$/)
  })
})

describe('the "+N" capsule', () => {
  it('is filled with a pale, opaque tint of what it holds', () => {
    expect(tint('#16a34a')).toBe('rgb(227, 244, 233)')
    expect(tint('#000000', 1)).toBe('rgb(0, 0, 0)')
    expect(tint(undefined)).toBe('#fff')
  })
})

const wrap = (a) => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)
describe('public bodies on the map', () => {
  const mk = (id, kind, extra = {}) => ({ id, kind, r: 8, ...extra })
  const au = { id: 'authority:a', kind: 'authority', key: 'a', name: 'Tragsa (órgano)' }
  const co = { id: 'company:A1', kind: 'company', key: 'A1', name: 'TRAGSA' }
  const k1 = { id: 'contract:1', kind: 'contract', key: '1' }, k2 = { id: 'contract:2', kind: 'contract', key: '2' }
  const g = { center: co.id, nodes: [au, co, k1, k2], edges: [
    { src: co.id, dst: au.id, rel: 'SAME_ENTITY_AS' }, { src: au.id, dst: k1.id, rel: 'TENDERED' },
    { src: co.id, dst: k2.id, rel: 'PARTICIPATED', outcome: 'won' }] }
  it('draws an órgano and the empresa it also is as one blue dot, its wins marked', () => {
    const { graph: m, alias } = mergePublic(g)
    expect(m.nodes.map((n) => n.id)).toEqual([au.id, k1.id, k2.id])
    expect(m.nodes[0]).toMatchObject({ public: true, empresa: 'A1' })
    expect(m.center).toBe(au.id)                                   // the centre follows the merge
    expect(m.edges).toEqual([{ src: au.id, dst: k1.id, rel: 'TENDERED' },
      { src: au.id, dst: k2.id, rel: 'PARTICIPATED', outcome: 'won', win: true, winEnd: 'src' }])
    expect(alias.get(co.id)).toBe(au.id)
    expect(aliasLoads([{ id: co.id, center: co.id, from: null }], alias)[0].center).toBe(au.id)
    expect(nodeColor(m.nodes[0])).toBe('#2563eb')
    expect(mergePublic({ ...g, edges: g.edges.slice(1) }).graph).toEqual({ ...g, edges: g.edges.slice(1) })   // no pair: as it was
  })
  it('starts each link in its organization\'s colour', () => {
    const kind = (id) => id.split(':')[0]
    expect(rootOf({ src: au.id, dst: k1.id, rel: 'TENDERED' }, kind)).toEqual([{ end: 'src', color: '#2563eb' }])
    expect(rootOf({ src: co.id, dst: k2.id, rel: 'PARTICIPATED' }, kind)).toEqual([{ end: 'src', color: '#16a34a' }])
    expect(rootOf({ src: au.id, dst: k2.id, rel: 'PARTICIPATED', win: true, winEnd: 'src' }, kind)).toEqual([{ end: 'src', color: '#16a34a', arc: true }])
    expect(rootOf({ src: au.id, dst: co.id, rel: 'DEALT' }, kind)).toHaveLength(2)
    expect(rootOf({ src: k1.id, dst: 'lot:1', rel: 'HAS_LOT' }, kind)).toEqual([])
    expect(labelColor({ kind: 'authority' })).toBe('#2563eb')
    expect(labelColor({ kind: 'lot' })).toBe('#8792a5')
  })
  it('lays out an órgano in sectors: its superior up, its wins clockwise after it, the rest by count', () => {
    const c = mk('authority:a', 'authority', { x: 0, y: 0 })
    const sup = mk('authority:p', 'authority'), wins = [1, 2].map((i) => mk(`contract:w${i}`, 'contract', { r: 4 }))
    const own = Array.from({ length: 8 }, (_, i) => mk(`contract:o${i}`, 'contract', { r: 4 }))
    const links = [{ src: c.id, dst: sup.id, rel: 'PART_OF' },
      ...wins.map((w) => ({ src: c.id, dst: w.id, rel: 'PARTICIPATED', win: true, winEnd: 'src' })),
      ...own.map((o) => ({ src: c.id, dst: o.id, rel: 'TENDERED' }))]
    const all = [c, sup, ...wins, ...own], byId = Object.fromEntries(all.map((n) => [n.id, n]))
    const gs = sectorsOf(c, [...own, ...wins, sup], links).groups
    expect(gs.map((x) => x.kind)).toEqual(['sup', 'win', 'own'])
    arrange(c, all, links, byId, {})
    expect(sup.tx).toBeCloseTo(0); expect(sup.ty).toBeLessThan(0)                    // up
    const ang = (n) => wrap(Math.atan2(n.ty, n.tx) + Math.PI / 2)                     // clockwise from up
    for (const w of wins) for (const o of own) expect(ang(w)).toBeLessThan(ang(o))  // the wins come first
    const sect = sectorAngles(gs, -Math.PI / 2, () => 20, 100)
    const span = (ns) => Math.max(...ns.map((n) => sect.at.get(n))) - Math.min(...ns.map((n) => sect.at.get(n)))
    expect(span(own)).toBeGreaterThan(span(wins))                                     // more lines, a wider sector
    expect(sectorsOf(c, own, links)).toBeNull()                                        // one sector: a plain dial
  })
  it('puts what an órgano won from its superior in a row across the drop, its dial opening round the superior', () => {
    const c = mk('authority:a', 'authority', { x: 0, y: 0 }), sup = mk('authority:p', 'authority', { x: 0, y: -300 })
    const enc = [1, 2, 3].map((i) => mk(`contract:e${i}`, 'contract', { r: 4 }))
    const own = Array.from({ length: 6 }, (_, i) => mk(`contract:o${i}`, 'contract', { r: 4 }))
    const links = [{ src: c.id, dst: sup.id, rel: 'PART_OF' },
      ...enc.flatMap((e) => [{ src: c.id, dst: e.id, rel: 'PARTICIPATED', win: true, winEnd: 'src' }, { src: sup.id, dst: e.id, rel: 'TENDERED' }]),
      ...own.map((o) => ({ src: c.id, dst: o.id, rel: 'TENDERED' }))]
    const all = [c, sup, ...enc, ...own], byId = Object.fromEntries(all.map((n) => [n.id, n]))
    const sec = sectorsOf(c, [...own, ...enc], links, byId)
    expect(sec.enc).toEqual(enc)
    expect(sec.sup).toBe(sup)
    arrange(c, all, links, byId, { fixed: new Set([sup.id]) })
    const cx = c.tx ?? c.x, cy = c.ty ?? c.y                                                    // it may step out first
    for (const e of enc) { expect(e.ty).toBeCloseTo((cy - 300) / 2); expect(e.tx).toBeGreaterThan(cx) }   // mid-drop, clockwise side
    expect(new Set(enc.map((e) => Math.round(e.tx))).size).toBe(3)                              // one row, apart
    for (const o of own) {                                                                      // nothing in the superior's cone
      const a = Math.abs(Math.atan2(o.tx - cx, -(o.ty - cy)))
      expect(a).toBeGreaterThan((17 * Math.PI) / 180)
    }
  })
  it('goes to the page of a node on double click', () => {
    const onVisit = vi.fn()
    const graph = { center: 'company:c', nodes: [{ id: 'company:c', kind: 'company', key: 'B1', name: 'C' }], edges: [] }
    const { container } = render(<GraphCanvas graph={graph} onVisit={onVisit} label="g" />)
    const c = container.querySelector('canvas')
    c.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 600 })
    fireEvent.doubleClick(c, { clientX: 0, clientY: 0 })
    expect(onVisit).toHaveBeenCalledWith(expect.objectContaining({ id: 'company:c' }))
  })
})
