import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'
import { useState } from 'react'

const api = vi.hoisted(() => ({ getGuide: vi.fn(), putGuide: vi.fn() }))
vi.mock('../api.js', () => api)
vi.mock('../AuthContext.jsx', () => ({ useAuth: () => ({ user: { user_id: 'u1', display_name: 'Ana Pérez' } }) }))

import { GuideProvider, useGuideBridge, useGuide } from './GuideContext.jsx'
import GuidePage from './GuidePage.jsx'
import Demo, { DEMOS } from './demos.jsx'
import { TUTORIALS, LEVELS, nextTutorial, tutorialFor } from './tutorials.js'
import GuideButton from './GuideButton.jsx'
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

  it('walks results → filtros → guardar without forcing anything, and ends with a clear «Terminar»', async () => {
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
    // Nothing is pushed: no save-search prompt, no demo; the next tutorials as a quiet list, «Terminar» in blue.
    expect(screen.queryByRole('button', { name: /Recibir avisos/ })).toBeNull()
    expect(document.querySelectorAll('.gt-final .gd')).toHaveLength(0)
    expect(screen.getAllByRole('listitem')).toHaveLength(4)
    expect(screen.getByRole('button', { name: 'Terminar' })).toHaveClass('gt-primary')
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

  it('explains whichever criterion is open, and never makes the reader choose to go on', async () => {
    const panel = document.createElement('div')
    panel.innerHTML = '<div class="ws-panel"><nav class="ws-cats"><button class="ws-cat on">Ubicación</button></nav></div>'
    for (const el of panel.querySelectorAll('*')) el.getBoundingClientRect = () => ({ top: 0, left: 0, width: 100, height: 30, bottom: 30, right: 100 })
    document.body.appendChild(panel)
    render(<GuideProvider><Host initial={{ filtersOpen: true }} /><Starter id="filtros" /></GuideProvider>)
    fireEvent.click(await screen.findByText('start filtros'))
    // The panel is open already: step 1 is done on its own, and step 2 talks about the open tab.
    expect(await screen.findByText('Elige y mira cuántas quedan')).toBeInTheDocument()
    expect(screen.getByText('Sobre el mapa.')).toBeInTheDocument()
    expect(within(screen.getByRole('navigation', { name: 'Criterios' })).getByRole('button', { name: 'Ubicación' })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('button', { name: /Ubicación: Madrid/ })).toHaveClass('gt-quiet')
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
    expect(await screen.findByText('Exigir o solo preferir')).toBeInTheDocument()
    // The last step asks nothing: «Finalizar» closes it, flexible or not.
    fireEvent.click(screen.getByRole('button', { name: 'Finalizar' }))
    expect(await screen.findByText('Filtros: hecho')).toBeInTheDocument()
    panel.remove()
  })

  it('no step but the welcome’s first dims the page', () => {
    const dimmed = TUTORIALS.flatMap((t) => t.steps.map((s, k) => (s.dim ? `${t.id}:${k}` : null))).filter(Boolean)
    expect(dimmed).toEqual(['primeros-pasos:0'])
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

describe('Filtrar la red', () => {
  const box = (html) => {
    const el = document.createElement('div')
    el.innerHTML = html
    for (const x of [el, ...el.querySelectorAll('*')]) x.getBoundingClientRect = () => ({ top: 0, left: 0, width: 100, height: 30, bottom: 30, right: 100 })
    document.body.appendChild(el)
    return el
  }

  it('asks for a network only when there is none, and offers the user’s company', async () => {
    render(<GuideProvider><Host initial={{ page: 'red' }} /><Starter id="red-filtros" /></GuideProvider>)
    fireEvent.click(await screen.findByText('start red-filtros'))
    expect(await screen.findByText(/carga primero una empresa o un órgano/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cargar LIMPIEZAS ACME SL' })).toHaveClass('gt-quiet')
  })

  it('follows the modes, then the legend and a hidden kind; nothing is required to go on', async () => {
    const el = box('<section class="red-graph"><div class="rg-legend"><button class="rg-legend-head">Vista y leyenda</button></div></section><p class="red-status">11 nodos</p>')
    render(<GuideProvider><Host initial={{ page: 'red' }} /><Starter id="red-filtros" /></GuideProvider>)
    fireEvent.click(await screen.findByText('start red-filtros'))
    expect(await screen.findByText(/pasa a «Organizaciones»/)).toBeInTheDocument()       // the modes are always in sight
    const body = box('<div class="rg-legend-body"><button class="rg-kind" aria-pressed="false">Contratos</button></div>')
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
    expect(await screen.findByText('Oculta lo que sobra')).toBeInTheDocument()
    expect(await screen.findByText(/Púlsalo otra vez para traerlo de vuelta/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
    expect(await screen.findByText('Lo que un filtro normal no puede')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
    expect(await screen.findByRole('heading', { name: /Paso 4 de 4\s*Historial/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Finalizar' }))
    expect(await screen.findByRole('button', { name: /Siguiente\s*Página de una licitación/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Terminar' })).toHaveClass('gt-primary')
    el.remove(); body.remove()
  })

  it('comes after «Red de contratación», whose «hecho» card offers it', async () => {
    expect(nextTutorial('red').id).toBe('red-filtros')
    const el = box('<section class="red-graph"></section>')
    render(<GuideProvider><Host initial={{ page: 'red' }} /><Starter id="red" /></GuideProvider>)
    fireEvent.click(await screen.findByText('start red'))
    act(() => { box('<aside class="red-hist"><ol><li>x</li></ol></aside>') })
    fireEvent.click(await screen.findByRole('button', { name: 'Finalizar' }))
    expect(await screen.findByRole('button', { name: /Siguiente\s*Filtrar la red/ })).toBeInTheDocument()
    el.remove()
  })
})

describe('Perfil › Guía y tutoriales', () => {
  it('lists the tutorials by topic, shows which are done, and folds a topic', async () => {
    localStorage.removeItem('guide.folded')
    api.getGuide.mockResolvedValue({ state: { welcome: 'started', done: { filtros: '2026-12-01', 'varios-filtros': '2026-12-02' } } })
    render(<GuideProvider><Host initial={{ page: 'account' }} /><GuidePage /></GuideProvider>)
    expect(await screen.findByText('Recorrido de bienvenida')).toBeInTheDocument()
    expect(screen.getByText('2 de 10')).toBeInTheDocument()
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
      t.steps.forEach((s, k) => {
        expect(s.title).toBeTruthy()
        // The last step always has «Finalizar».
        expect(!!(s.done || s.event || s.ack || s.parts || k === t.steps.length - 1)).toBe(true)
      })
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
  it('a minidemo with a compact version draws it when asked, with its own description', () => {
    const ids = Object.keys(DEMOS).filter((id) => DEMOS[id].compact)
    expect(ids).toEqual(expect.arrayContaining(['M8', 'M9', 'M10']))
    for (const id of ids) {
      const { container, unmount } = render(<Demo id={id} paused compact />)
      expect(screen.getByRole('img', { name: DEMOS[id].compact.label })).toBeInTheDocument()
      expect(container.querySelector('.gd-compact')).toBeTruthy()
      expect(screen.getByText(DEMOS[id].caption)).toBeInTheDocument()
      unmount()
    }
  })
  it('the profile tutorials open the page from a result, or the reader\'s own company', () => {
    const emp = TUTORIALS.find((t) => t.id === 'empresa').steps[0]
    const c = { page: 'search', suggestions: SUGG }
    expect(emp.done(c)).toBe(false)
    expect(emp.done({ ...c, page: 'empresa' })).toBe(true)
    expect(emp.canDoIt(c)).toBe(true)
    expect(emp.doItLabel(c)).toBe('Ver la ficha de LIMPIEZAS ACME SL')
    emp.doIt(c)
    expect(window.location.hash).toBe('#/empresa/B11111111')
    expect(TUTORIALS.find((t) => t.id === 'organo').steps[0].stage({ page: 'organo' })).toBe('here')
  })
})

describe('the header «?»', () => {
  const box = (html) => {
    const el = document.createElement('div')
    el.innerHTML = html
    for (const x of [el, ...el.querySelectorAll('*')]) x.getBoundingClientRect = () => ({ top: 0, left: 0, width: 100, height: 30, bottom: 30, right: 100 })
    document.body.appendChild(el)
    return el
  }
  it('picks the tutorial for the page and what is open on it', () => {
    const c = { page: 'search', filters: EXPLORE, filtersOpen: false, saveSearchOpen: false }
    expect(tutorialFor(c)).toBe('primeros-pasos')
    expect(tutorialFor({ ...c, filtersOpen: true })).toBe('filtros')
    expect(tutorialFor({ ...c, filtersOpen: true, filters: { ...EXPLORE, groups: [...EXPLORE.groups, ...EXPLORE.groups] } })).toBe('varios-filtros')
    expect(tutorialFor({ ...c, saveSearchOpen: true })).toBe('avisos')
    expect(tutorialFor({ ...c, page: 'red' })).toBe('red')
    const panel = box('<div class="ws-panel">x</div>')
    expect(tutorialFor({ ...c, page: 'red' })).toBe('red-filtros')
    panel.remove()
    expect(tutorialFor({ ...c, page: 'organo' })).toBe('organo')
    expect(tutorialFor({ ...c, page: 'empresa' })).toBe('empresa')
    expect(tutorialFor({ ...c, page: 'licitacion' })).toBe('licitacion')
    expect(tutorialFor({ ...c, page: 'account' })).toBeNull()
  })

  it('starts that tutorial, ends a running one, and opens the guide where none fits', async () => {
    render(<GuideProvider><Host initial={{ filtersOpen: true }} /><GuideButton /></GuideProvider>)
    fireEvent.click(await screen.findByRole('button', { name: 'Tutorial: Filtros' }))
    const stop = await screen.findByRole('button', { name: 'Terminar el tutorial' })
    fireEvent.click(stop)
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Terminar el tutorial' })).toBeNull())
    act(() => setApp((c) => ({ ...c, page: 'account', filtersOpen: false })))
    expect(await screen.findByRole('link', { name: 'Guía y tutoriales' })).toHaveAttribute('href', '#/cuenta/guia')
  })
})
