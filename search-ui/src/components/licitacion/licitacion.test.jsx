import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { licitacionHref, lotNumber, statusLabel, docName } from './facts.js'

vi.mock('../../AuthContext.jsx', () => ({
  useAuth: () => ({ user: { email: 'a@b.es', display_name: 'Ana' }, savedIds: new Set(), toggleSave: () => {}, logout: () => {} }),
}))
const { default: LicitacionPage } = await import('./LicitacionPage.jsx')

const SID = 'https://contrataciondelestado.es/sindicacion/1'
const DATA = {
  doc: { _id: 'u1', syndication_id: SID, title: 'Limpieza de colegios', contracting_authority: 'Ayto. Soria',
    contracting_authority_id: 'A1', budget_amount: 120000, status_label: 'EN PLAZO', content: 'Servicio de limpieza.',
    document_urls: ['https://x/pliego.pdf', 'https://x/anexo.docx'], status_history: [{ code: 'PUB', date: '2026-11-01' }, { code: 'EV', date: '2026-12-01' }],
    cpv: ['90910000'], source_url: 'https://placsp/1' },
  pliego: { criterios_adjudicacion: [{ nombre: 'Precio', ponderacion: 60, tipo: 'Evaluable mediante fórmulas' },
    { nombre: 'Memoria', ponderacion: 40 }],
    pdf_links: [{ url: 'https://x/pliego.pdf', nombre: 'Pliego de cláusulas administrativas (PCAP): pliego.pdf' }] },
  award: { n_bidders: 3, lots: [{ key: 'k:1', winners: [{ nif: 'B123', name: 'Limpiezas SL', amount: 100000 }], n_bids: 3 }] },
  pilot: { id: SID, documents: 4 },
}

beforeEach(() => {
  vi.restoreAllMocks()
  vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
    const body = String(url).includes('/similar')
      ? (String(url).includes('offset=') ? { results: [{ _id: 'u3', title: 'Limpieza de playas', _score: 0.7, _score_basis: 'document' }], more: false }
        : { results: [{ _id: 'u2', title: 'Limpieza de piscinas', _score: 0.913, _score_basis: 'document', contracting_authority: 'Ayto. X' }], more: true })
      : DATA
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) })
  })
})

describe('licitación facts', () => {
  it('links by index id, else syndication id', () => {
    expect(licitacionHref({ _id: 'u1' })).toBe('#/licitacion/u1')
    expect(licitacionHref({ syndication_id: 'a/b' })).toBe('#/licitacion/a%2Fb')
    expect(licitacionHref({ syndication_id: 's1' }, { lote: '3' })).toBe('#/licitacion/s1?tab=lotes&lote=3')
    expect(lotNumber('https://x/y:3')).toBe('3')
    expect(statusLabel('PUB')).toBe('En plazo')
    expect(docName('https://x/y/pliego%20tecnico.pdf')).toBe('pliego tecnico.pdf')
  })
})

describe('LicitacionPage', () => {
  beforeEach(() => { window.location.hash = '' })

  it('opens on the lot the address names, as a lot in the Red links to it', async () => {
    const lots = [{ lot_id: '1', name: 'Norte' }, { lot_id: '2', name: 'Sur' }]
    globalThis.fetch.mockImplementation(() => Promise.resolve({ ok: true, status: 200,
      json: () => Promise.resolve({ ...DATA, doc: { ...DATA.doc, lots } }) }))
    window.location.hash = `#/licitacion/${encodeURIComponent(SID)}?tab=lotes&lote=2`
    render(<LicitacionPage id={SID} />)
    expect(await screen.findByRole('heading', { name: /Lote 2/ })).toHaveTextContent('Sur')
  })

  it('reads like the pilot: head, then tabs, with everything stored', async () => {
    window.location.hash = '#/licitacion/u1'
    render(<LicitacionPage id={SID} />)
    expect(await screen.findByRole('heading', { name: 'Limpieza de colegios' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ayto. Soria' })).toHaveAttribute('href', '#/organo/A1')
    expect(screen.getByRole('link', { name: 'Ver en la red' })).toHaveAttribute('href', `#/red/contract/${encodeURIComponent(SID)}`)
    // Resumen: the award, the timeline
    expect(screen.getByText('Limpiezas SL').closest('a')).toHaveAttribute('href', '#/empresa/B123')
    expect(screen.getByText('3 empresas participaron')).toBeInTheDocument()
    expect(screen.getByText('Pendiente de adjudicacion')).toBeInTheDocument()
    // the timeline's steps: done, then the award still to come
    const steps = screen.getByRole('heading', { name: 'Cronología' }).nextElementSibling.querySelectorAll('li:not(.tl-gap)')
    expect([...steps].map((li) => li.className)).toEqual(['done', 'next'])
    expect(steps[1]).toHaveTextContent('—Adjudicación')
    // past the last date and still open: the wait for the award is the stretch we are in
    expect(screen.getByRole('heading', { name: 'Cronología' }).nextElementSibling.querySelector('.tl-gap')).toHaveClass('now')
    // nothing that needs the documents read by AI
    expect(screen.queryByText(/Análisis de los documentos/)).toBeNull()
    expect(screen.queryByRole('tab', { name: /Preguntar/ })).toBeNull()
    // Lotes: the pliego's criteria and their weights; no formulas or calculator here
    fireEvent.click(screen.getByRole('tab', { name: /Lotes/ }))
    expect(screen.getByText('Precio')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Peso de cada criterio' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Ver fórmula|Calcular una puntuación/ })).toBeNull()
    // Documentos: the same URL once, the first one shown beside the list as published
    fireEvent.click(screen.getByRole('tab', { name: /Documentos/ }))
    expect(screen.getAllByRole('button', { name: /pliego|anexo/ })).toHaveLength(2)
    expect(screen.getAllByText('PCAP').length).toBeGreaterThan(0)
    expect(document.querySelector('iframe.op-frame')).toHaveAttribute('src', 'https://x/pliego.pdf')
    expect(screen.getByRole('link', { name: /Abrir en la Plataforma/ })).toHaveAttribute('href', 'https://x/pliego.pdf')
    // another picked: a .docx cannot be framed, so it is offered from the Plataforma; and it is in the address
    fireEvent.click(screen.getByRole('button', { name: 'anexo.docx' }))
    expect(screen.getByText(/no se puede mostrar en el navegador/)).toBeInTheDocument()
    expect(window.location.hash).toMatch(/tab=documentos&doc=2$/)
    // Similares
    fireEvent.click(screen.getByRole('tab', { name: 'Similares' }))
    expect(await screen.findByText('Limpieza de piscinas')).toBeInTheDocument()
    // As the search shows a result, with how alike it is; the next ones on demand.
    expect(screen.getByText('91%')).toBeInTheDocument()
    expect(screen.getByText('Casi idéntica')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Limpieza de piscinas' })).toHaveAttribute('href', '#/licitacion/u2')
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar más' }))
    expect(await screen.findByText('Limpieza de playas')).toBeInTheDocument()
    expect(screen.getByText('Limpieza de piscinas')).toBeInTheDocument()
    expect(screen.getByText(/2 similares: no hay más/)).toBeInTheDocument()
  })

  it('asks for similar open ones', async () => {
    const f = globalThis.fetch
    render(<LicitacionPage id="u1" />)
    fireEvent.click(await screen.findByRole('tab', { name: 'Similares' }))
    fireEvent.click(await screen.findByRole('radio', { name: 'En plazo' }))
    await waitFor(() => expect(f.mock.calls.some(([u]) => String(u).includes('/similar?open=true'))).toBe(true))
  })
})
