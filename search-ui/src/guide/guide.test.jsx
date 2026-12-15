import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { useState } from 'react'

const api = vi.hoisted(() => ({ getGuide: vi.fn(), putGuide: vi.fn() }))
vi.mock('../api.js', () => api)
vi.mock('../AuthContext.jsx', () => ({ useAuth: () => ({ user: { user_id: 'u1', display_name: 'Ana Pérez' } }) }))

import { GuideProvider, useGuideBridge, useGuide } from './GuideContext.jsx'
import GuidePage from './GuidePage.jsx'
import Demo, { DEMOS } from './demos.jsx'
import { TUTORIALS } from './tutorials.js'
import { HINTS } from './hints.js'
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
    expect(await screen.findByText('Busca como lo dirías')).toBeInTheDocument()
    expect(screen.getByText('Paso 1 de 4')).toBeInTheDocument()
    expect(api.putGuide).toHaveBeenCalledWith(expect.objectContaining({ welcome: 'started' }))
  })
})

describe('the welcome tour', () => {
  it('suggests the company search, runs it, and moves on to the results with their count', async () => {
    render(<GuideProvider><Host /><Starter id="primeros-pasos" /></GuideProvider>)
    fireEvent.click(await screen.findByText('start primeros-pasos'))
    expect(await screen.findByText(/Sugerida para tu empresa: 3 lotes ganados con este CPV/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'limpieza de colegios públicos' }))
    expect(await screen.findByText('1234 licitaciones encajan con «limpieza de colegios públicos»')).toBeInTheDocument()
  })

  it('says «Más de» when the total is not exact', async () => {
    render(<GuideProvider><Host /><Starter id="primeros-pasos" /></GuideProvider>)
    fireEvent.click(await screen.findByText('start primeros-pasos'))
    await screen.findByText('Busca como lo dirías')
    act(() => setApp((c) => ({ ...c, term: 'obras', total: 200, totalExact: false })))
    expect(await screen.findByText('Más de 200 licitaciones encajan con «obras»')).toBeInTheDocument()
  })

  it('lets optional steps be skipped and ends on the showcase', async () => {
    render(<GuideProvider><Host /><Starter id="primeros-pasos" /></GuideProvider>)
    fireEvent.click(await screen.findByText('start primeros-pasos'))
    await screen.findByText('Busca como lo dirías')
    act(() => setApp((c) => ({ ...c, term: 'obras' })))
    await screen.findByText(/encajan con «obras»/)
    // Step 2 waits for the pliegos to open; jump past it as the reader would by opening one.
    const modal = document.createElement('div')
    modal.className = 'pliegos-modal'
    modal.getBoundingClientRect = () => ({ top: 0, left: 0, width: 100, height: 100 })
    document.body.appendChild(modal)
    expect(await screen.findByText('Ya ves solo lo que está abierto')).toBeInTheDocument()
    modal.remove()
    expect(screen.getByRole('button', { name: 'Filtrar por Madrid' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Así está bien' }))
    expect(await screen.findByText('Guarda las que vas a preparar')).toBeInTheDocument()
    act(() => setApp((c) => ({ ...c, savedCount: 1 })))
    expect(await screen.findByText('Esto es lo básico. Hay más:')).toBeInTheDocument()
    expect(screen.getByText(/Tienes licitaciones guardadas/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Recibir avisos de «obras»' })).toBeInTheDocument()
    expect(api.putGuide).toHaveBeenCalledWith(expect.objectContaining({ done: { 'primeros-pasos': expect.any(String) } }))
  })

  it('«Salir del recorrido» closes it and says once where to take it up again', async () => {
    render(<GuideProvider><Host /><Starter id="primeros-pasos" /></GuideProvider>)
    fireEvent.click(await screen.findByText('start primeros-pasos'))
    fireEvent.click(await screen.findByRole('button', { name: 'Salir del recorrido' }))
    expect(screen.queryByText('Busca como lo dirías')).toBeNull()
    expect(screen.getByRole('status')).toHaveTextContent('Puedes retomarlo en Perfil › Guía y tutoriales.')
    expect(api.putGuide).toHaveBeenCalledWith(expect.objectContaining({ exitNotice: 1 }))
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
  it('lists the tutorials with their state and resets the guide', async () => {
    api.getGuide.mockResolvedValue({ state: { welcome: 'started', done: { filtros: '2026-12-01' } } })
    render(<GuideProvider><Host initial={{ page: 'account' }} /><GuidePage /></GuideProvider>)
    expect(await screen.findByText('Recorrido de bienvenida')).toBeInTheDocument()
    expect(screen.getByText('sin hacer', { exact: false })).toBeInTheDocument()
    for (const t of TUTORIALS.slice(1)) expect(screen.getByText(t.title)).toBeInTheDocument()
    expect(screen.getAllByText('Visto')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Reiniciar' }))
    expect(api.putGuide).toHaveBeenLastCalledWith({ welcome: 'dismissed' })
    fireEvent.click(screen.getByRole('checkbox'))
    expect(api.putGuide).toHaveBeenLastCalledWith(expect.objectContaining({ hintsOn: false }))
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
        expect(!!(s.done || s.event || s.ack)).toBe(true)
      }
    }
  })
  it('hints point at real tutorials and demos', () => {
    for (const h of HINTS) {
      if (h.tutorial) expect(TUTORIALS.some((t) => t.id === h.tutorial)).toBe(true)
      if (h.demo) expect(DEMOS[h.demo]).toBeTruthy()
    }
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
