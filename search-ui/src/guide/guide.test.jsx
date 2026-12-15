import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { useState } from 'react'

const api = vi.hoisted(() => ({ getGuide: vi.fn(), putGuide: vi.fn() }))
vi.mock('../api.js', () => api)
vi.mock('../AuthContext.jsx', () => ({ useAuth: () => ({ user: { user_id: 'u1', display_name: 'Ana Pérez' } }) }))

import { GuideProvider, useGuideBridge, useGuide } from './GuideContext.jsx'
import GuidePage from './GuidePage.jsx'
import Demo, { DEMOS } from './demos.jsx'
import { TUTORIALS, LEVELS, nextTutorial } from './tutorials.js'
import { EXPLORE } from '../filters.js'

const SUGG = {
  status: 'ready', generic: false, company: { name: 'LIMPIEZAS ACME SL', nif: 'B11111111', source: 'profile' },
  searches: [{ text: 'limpieza de colegios públicos', why: '3 lotes ganados con este CPV' }],
  filter_examples: ['limpieza en plazo en Madrid'], province: { nuts: 'ES300', name: 'Madrid' },
}

let setApp
function Host({ initial = {} }) {
  const search = vi.fn((text) => setC((c) => ({ ...c, term: text, status: 'done', total: 1234, totalExact: true })))
  const [c, setC] = useState({
    page: 'search', term: '', status: 'done', total: 5000, totalExact: true, nResults: 15, savedCount: 0,
    filters: EXPLORE, filtersOpen: false, saveSearchOpen: false, suggestions: SUGG, ...initial,
  })
  setApp = setC
  useGuideBridge({ ...c, actions: { search, openFilters: vi.fn(), setFilters: vi.fn(), applyFilters: vi.fn(), openSaveSearch: vi.fn() } })
  return null
}
function Starter({ id }) {
  const g = useGuide()
  return <button type="button" onClick={() => g.start(id)}>start {id}</button>
}

beforeEach(() => {
  api.getGuide.mockReset().mockResolvedValue({ state: { welcome: 'dismissed' } })
  api.putGuide.mockReset().mockResolvedValue({})
  window.location.hash = ''
})

describe('welcome', () => {
  it('greets a new user once and remembers «Ahora no» on the server', async () => {
    api.getGuide.mockResolvedValue({ state: {} })
    render(<GuideProvider><Host /></GuideProvider>)
    expect(await screen.findByText(/Te damos la bienvenida, Ana\. ¿Hacemos juntos tu primera búsqueda\?/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ahora no' }))
    await waitFor(() => expect(screen.queryByText(/Te damos la bienvenida/)).toBeNull())
    expect(api.putGuide).toHaveBeenCalledWith(expect.objectContaining({ welcome: 'dismissed' }))
  })

  it('does not greet a user who has seen it', async () => {
    render(<GuideProvider><Host /></GuideProvider>)
    await waitFor(() => expect(api.getGuide).toHaveBeenCalled())
    expect(screen.queryByText(/Te damos la bienvenida/)).toBeNull()
  })

  it('«Empezar» opens the first step of the welcome tour', async () => {
    api.getGuide.mockResolvedValue({ state: {} })
    render(<GuideProvider><Host /></GuideProvider>)
    fireEvent.click(await screen.findByRole('button', { name: 'Empezar · 1 min' }))
    expect(await screen.findByText('Búsqueda de contratos')).toBeInTheDocument()
    expect(screen.getByText('Paso 1 de 4')).toBeInTheDocument()
    expect(api.putGuide).toHaveBeenCalledWith(expect.objectContaining({ welcome: 'started' }))
  })
})

describe('the welcome tour', () => {
  it('«Hazlo por mí» runs the company search; «Buscar» waits gray for the reader’s own words', async () => {
    const bar = document.createElement('form')
    bar.className = 'ss-bar'
    bar.innerHTML = '<input />'
    bar.getBoundingClientRect = () => ({ top: 0, left: 0, width: 300, height: 40, bottom: 40, right: 300 })
    bar.querySelector('input').getBoundingClientRect = bar.getBoundingClientRect
    document.body.appendChild(bar)
    render(<GuideProvider><Host /><Starter id="primeros-pasos" /></GuideProvider>)
    fireEvent.click(await screen.findByText('start primeros-pasos'))
    expect(await screen.findByText(/Sugerida para tu empresa: 3 lotes ganados con este CPV/)).toBeInTheDocument()
    expect(screen.getByText(/Hazlo por mí busca «limpieza de colegios públicos»/)).toBeInTheDocument()
    const buscar = screen.getByRole('button', { name: 'Buscar' })
    expect(buscar).toBeDisabled()
    expect(buscar).toHaveClass('is-off')
    bar.querySelector('input').value = 'limpieza viaria'
    await waitFor(() => expect(screen.getByRole('button', { name: 'Buscar' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'Hazlo por mí' }))
    expect(await screen.findByText(/1234 licitaciones encajan con «limpieza de colegios públicos», ordenadas por similitud semántica/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /Paso 2 de 4\s*Resultados/ })).toBeInTheDocument()
    bar.remove()
  })

  it('says «Más de» when the total is not exact', async () => {
    render(<GuideProvider><Host /><Starter id="primeros-pasos" /></GuideProvider>)
    fireEvent.click(await screen.findByText('start primeros-pasos'))
    await screen.findByText('Búsqueda de contratos')
    act(() => setApp((c) => ({ ...c, term: 'obras', total: 200, totalExact: false })))
    expect(await screen.findByText(/Más de 200 licitaciones encajan con «obras»/)).toBeInTheDocument()
  })

  it('walks results → filtros → guardar without forcing anything, and ends on one next step', async () => {
    render(<GuideProvider><Host /><Starter id="primeros-pasos" /></GuideProvider>)
    fireEvent.click(await screen.findByText('start primeros-pasos'))
    await screen.findByText('Búsqueda de contratos')
    act(() => setApp((c) => ({ ...c, term: 'obras' })))
    await screen.findByText(/encajan con «obras»/)
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
    expect(await screen.findByText(/Ya te hemos filtrado las licitaciones en plazo/)).toBeInTheDocument()
    expect(screen.getByText(/abre el panel de filtros/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ubicación' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Filtrar por Madrid' })).toHaveClass('gt-quiet')
    fireEvent.click(screen.getByRole('button', { name: 'Así está bien' }))
    expect(await screen.findByRole('heading', { name: /Paso 4 de 4\s*Guardar/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Finalizar' })).toBeInTheDocument()
    act(() => setApp((c) => ({ ...c, savedCount: 1 })))
    expect(await screen.findByText('Ya tienes lo básico')).toBeInTheDocument()
    expect(screen.getByText(/Tienes licitaciones guardadas/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Recibir avisos de «obras»' })).toBeInTheDocument()
    expect(document.querySelectorAll('.gt-final .gd')).toHaveLength(1)
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
    expect(api.putGuide).toHaveBeenCalledWith(expect.objectContaining({ done: { 'primeros-pasos': expect.any(String) } }))
  })

  it('«Finalizar» ends the tour without saving anything', async () => {
    render(<GuideProvider><Host /><Starter id="primeros-pasos" /></GuideProvider>)
    fireEvent.click(await screen.findByText('start primeros-pasos'))
    await screen.findByText('Búsqueda de contratos')
    act(() => setApp((c) => ({ ...c, term: 'obras' })))
    fireEvent.click(await screen.findByRole('button', { name: 'Siguiente' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Así está bien' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Finalizar' }))
    expect(await screen.findByText('Ya tienes lo básico')).toBeInTheDocument()
  })

  it('steps aside while the reader is on another page, and offers the way back', async () => {
    render(<GuideProvider><Host /><Starter id="primeros-pasos" /></GuideProvider>)
    fireEvent.click(await screen.findByText('start primeros-pasos'))
    await screen.findByText('Búsqueda de contratos')
    act(() => setApp((c) => ({ ...c, page: 'licitacion' })))
    expect(await screen.findByText('Recorrido de bienvenida: en pausa')).toBeInTheDocument()
    expect(screen.queryByText('Búsqueda de contratos')).toBeNull()
    act(() => setApp((c) => ({ ...c, page: 'search' })))
    expect(await screen.findByText('Búsqueda de contratos')).toBeInTheDocument()
  })

  it('«Salir del recorrido» closes it and says once where to take it up again', async () => {
    render(<GuideProvider><Host /><Starter id="primeros-pasos" /></GuideProvider>)
    fireEvent.click(await screen.findByText('start primeros-pasos'))
    fireEvent.click(await screen.findByRole('button', { name: 'Salir del recorrido' }))
    expect(screen.queryByText('Búsqueda de contratos')).toBeNull()
    expect(screen.getByRole('status')).toHaveTextContent('Puedes retomarlo en Perfil › Guía y tutoriales.')
    expect(api.putGuide).toHaveBeenCalledWith(expect.objectContaining({ exitNotice: 1 }))
  })
})

describe('the step card', () => {
  it('puts the step and its title on one line and the action at the foot, with a spinner while searching', async () => {
    render(<GuideProvider><Host /><Starter id="primeros-pasos" /></GuideProvider>)
    fireEvent.click(await screen.findByText('start primeros-pasos'))
    const title = await screen.findByRole('heading', { name: /Paso 1 de 4\s*Búsqueda de contratos/ })
    expect(title).toBeInTheDocument()
    expect(screen.getByText('Tu turno:')).toBeInTheDocument()
    act(() => setApp((c) => ({ ...c, status: 'loading' })))
    expect(await screen.findByText('Buscando licitaciones…')).toBeInTheDocument()
  })

  it('walks the filter criteria one by one, each its own link', async () => {
    render(<GuideProvider><Host initial={{ filtersOpen: true }} /><Starter id="filtros" /></GuideProvider>)
    fireEvent.click(await screen.findByText('start filtros'))
    // The panel is open already: step 1 is done on its own.
    expect(await screen.findByText('CPV por niveles')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Siguiente: Ubicación/ }))
    expect(screen.getByText('Sobre el mapa')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Avanzado' }))
    expect(screen.getByText('Condiciones a medida')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Terminar' }))
    expect(await screen.findByText('Elige y mira cuántas quedan')).toBeInTheDocument()
  })

  it('«Elige» moves on when a criterion is chosen', async () => {
    render(<GuideProvider><Host initial={{ filtersOpen: true }} /><Starter id="filtros" /></GuideProvider>)
    fireEvent.click(await screen.findByText('start filtros'))
    fireEvent.click(await screen.findByRole('button', { name: 'Saltar el repaso' }))
    await screen.findByText('Elige y mira cuántas quedan')
    act(() => setApp((c) => ({ ...c, filters: { ...c.filters, groups: [{ ...c.filters.groups[0], nuts: ['ES300'] }] } })))
    expect(await screen.findByText('Exigir o solo preferir')).toBeInTheDocument()
  })
})

describe('the Red tutorial', () => {
  it('offers to load the user’s own company', async () => {
    render(<GuideProvider><Host initial={{ page: 'red' }} /><Starter id="red" /></GuideProvider>)
    fireEvent.click(await screen.findByText('start red'))
    fireEvent.click(await screen.findByRole('button', { name: 'Cargar LIMPIEZAS ACME SL' }))
    expect(window.location.hash).toBe('#/red/company/B11111111')
  })
})

describe('Perfil › Guía y tutoriales', () => {
  it('lists the tutorials by topic, shows which are done, and folds a topic', async () => {
    localStorage.removeItem('guide.folded')
    api.getGuide.mockResolvedValue({ state: { welcome: 'started', done: { filtros: '2026-12-01', 'varios-filtros': '2026-12-02' } } })
    render(<GuideProvider><Host initial={{ page: 'account' }} /><GuidePage /></GuideProvider>)
    expect(await screen.findByText('Recorrido de bienvenida')).toBeInTheDocument()
    expect(screen.getByText('2 de 6')).toBeInTheDocument()
    // Empezar and Red are open; Filtros, all done, starts folded.
    const filtros = screen.getByRole('button', { name: /Filtros/ })
    expect(filtros).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('heading', { level: 4, name: 'Varios filtros a la vez' })).toBeNull()
    fireEvent.click(filtros)
    expect(filtros).toHaveAttribute('aria-expanded', 'true')
    for (const t of TUTORIALS) expect(screen.getByRole('heading', { level: 4, name: t.title })).toBeInTheDocument()
    expect(screen.getAllByText('Hecho')).toHaveLength(2)
    expect(screen.getByText(/hecho el 1 de diciembre/)).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem('guide.folded'))).toEqual({ filtros: true })
    fireEvent.click(screen.getByRole('button', { name: /Empezar/ , expanded: true }))
    expect(screen.queryByRole('heading', { level: 4, name: 'Autofiltros' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Reiniciar' })).toBeNull()
  })
})

describe('definitions', () => {
  it('every step can be done: by state, by an event or by a button', () => {
    for (const t of TUTORIALS) {
      expect(t.steps.length).toBeGreaterThanOrEqual(2)
      expect(t.steps.length).toBeLessThanOrEqual(5)
      expect(DEMOS[t.demo]).toBeTruthy()
      for (const s of t.steps) {
        expect(s.title).toBeTruthy()
        expect(!!(s.done || s.event || s.ack || s.parts)).toBe(true)
      }
    }
  })
  it('every gesture is one the card knows how to draw', () => {
    for (const t of TUTORIALS) {
      for (const s of t.steps) {
        for (const g of [s.gesture, ...(s.parts || []).map((x) => x.gesture)].filter(Boolean)) {
          expect(['click', 'type', 'hover']).toContain(g.kind)
        }
      }
    }
  })
  it('every tutorial sits in one topic, the welcome first, and each leads to the next', () => {
    const ids = LEVELS.flatMap((l) => l.ids)
    expect([...ids].sort()).toEqual(TUTORIALS.map((t) => t.id).sort())
    expect(ids[0]).toBe(TUTORIALS[0].id)
    ids.slice(0, -1).forEach((id, i) => expect(nextTutorial(id).id).toBe(ids[i + 1]))
    expect(nextTutorial(ids[ids.length - 1])).toBeNull()
  })
  it('each minidemo draws its last frame when paused, with its caption and description', () => {
    for (const id of Object.keys(DEMOS)) {
      const { unmount } = render(<Demo id={id} query="limpieza" paused />)
      expect(screen.getByRole('img', { name: DEMOS[id].label })).toBeInTheDocument()
      expect(screen.getByText(DEMOS[id].caption)).toBeInTheDocument()
      unmount()
    }
  })
})
