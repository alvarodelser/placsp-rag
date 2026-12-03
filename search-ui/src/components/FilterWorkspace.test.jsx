// search-ui/src/components/FilterWorkspace.test.jsx
import { describe, it, expect, vi } from 'vitest'
import { useState } from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import FilterWorkspace from './FilterWorkspace.jsx'
import { EMPTY, EMPTY_GROUP, fmtDay } from '../filters.js'

const base = {
  state: EMPTY, setState: () => {}, groupIndex: 0, setGroupIndex: () => {},
  facetsData: { total: 42 },
}

// A stateful host, to follow the workspace through edits.
function Host({ initial = EMPTY, spy = () => {}, ...rest }) {
  const [state, setState] = useState(initial)
  const [gi, setGi] = useState(0)
  spy(state, gi)
  return <FilterWorkspace {...base} {...rest} state={state} setState={setState} groupIndex={gi} setGroupIndex={setGi} onClose={() => {}} />
}

describe('FilterWorkspace', () => {
  it('shows category list, live count, and closes', () => {
    const onClose = vi.fn()
    render(<FilterWorkspace {...base} onClose={onClose} />)
    expect(screen.getByRole('button', { name: /CPV/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Ver resultados/i })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /cerrar/i }))
    expect(onClose).toHaveBeenCalled()
  })
  it('switches the center pane when a category is chosen', () => {
    render(<FilterWorkspace {...base} onClose={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /ubicación/i }))
    expect(screen.getByRole('button', { name: /comunidades/i })).toBeInTheDocument()
  })

  it('renders grouped facet cards for Resultado and Tipo', () => {
    render(<FilterWorkspace {...base} onClose={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /^Resultado/i }))
    expect(screen.getByRole('button', { name: 'Adjudicado' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^Tipo/i }))
    expect(screen.getByRole('button', { name: 'Obras' })).toBeInTheDocument()
  })

  it('renders the procedure concurrence axis', () => {
    render(<FilterWorkspace {...base} onClose={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /procedimiento/i }))
    expect(screen.getByText(/concurrencia/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Contrato menor' })).toBeInTheDocument()
  })

  it('adds an OR filtro as a new coloured tab in the header and edits it', () => {
    let last
    const initial = { ...EMPTY, groups: [{ ...EMPTY_GROUP, status: ['ADJ'] }] }
    render(<Host initial={initial} spy={(s, gi) => { last = { s, gi } }} />)
    fireEvent.click(screen.getByRole('button', { name: /otro filtro/i }))
    expect(last.s.groups).toHaveLength(2)
    expect(last.gi).toBe(1)
    expect(screen.getByRole('tab', { name: /filtro 2/i })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText(/se muestran los contratos que cumplen/i)).toHaveTextContent('Filtro 1 o Filtro 2')
    fireEvent.click(screen.getByRole('button', { name: /quitar filtro 2/i }))
    expect(last.s.groups).toHaveLength(1)
  })

  it('does not add another filtro while one is empty', () => {
    let last
    render(<Host spy={(s) => { last = s }} />)  // EMPTY: one condición, no criteria
    const add = screen.getByRole('button', { name: /otro filtro/i })
    expect(add).toBeDisabled()
    fireEvent.click(add)
    expect(last.groups).toHaveLength(1)
  })

  it('makes a criterion flexible with a penalty, only once it has values', () => {
    let last
    const initial = { ...EMPTY, groups: [{ ...EMPTY_GROUP, status: ['ADJ'] }] }
    render(<Host initial={initial} spy={(s) => { last = s }} />)
    expect(screen.getByRole('button', { name: 'Flexible' })).toBeDisabled()  // CPV is empty
    fireEvent.click(screen.getByRole('button', { name: /^Estado/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Flexible' }))
    expect(last.groups[0].soft).toEqual({ status: 0.3 })
    expect(screen.getByText(/multiplicada por 0,70/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Obligatorio' }))
    expect(last.groups[0].soft).toEqual({})
  })

  it('presentación: sets the open-status condition and the new presets', () => {
    let last
    render(<Host spy={(s) => { last = s }} />)
    fireEvent.click(screen.getByRole('button', { name: /^Presentación/ }))
    fireEvent.click(screen.getByRole('button', { name: /solo licitaciones en plazo/i }))
    expect(last.groups[0].status).toEqual(['PUB', 'PRE'])
    fireEvent.click(screen.getByRole('button', { name: 'Tres meses o más' }))
    expect(last.groups[0].deadline_from).not.toBe('')
    fireEvent.click(screen.getByRole('button', { name: 'Todos' }))
    expect(last.groups[0].deadline_from).toBe('')
  })

  it('publicación presets set exact days and show which one is on', () => {
    let last
    render(<Host spy={(s) => { last = s }} />)
    fireEvent.click(screen.getByRole('button', { name: /^Publicación/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Última semana' }))
    const g = last.groups[0]
    expect((Date.parse(g.pub_to) - Date.parse(g.pub_from)) / 86400000).toBe(7)
    expect(screen.getByRole('button', { name: 'Última semana' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /^Inicio:/ })).toHaveTextContent(fmtDay(g.pub_from))
    fireEvent.click(screen.getByRole('button', { name: 'Último día' }))
    expect((Date.parse(last.groups[0].pub_to) - Date.parse(last.groups[0].pub_from)) / 86400000).toBe(1)
    expect(screen.getByRole('button', { name: 'Última semana' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('publicación dates can be typed in the calendar, to the day', () => {
    let last
    render(<Host spy={(s) => { last = s }} />)
    fireEvent.click(screen.getByRole('button', { name: /^Publicación/ }))
    fireEvent.click(screen.getByRole('button', { name: /^Inicio:/ }))
    fireEvent.change(screen.getByLabelText('Inicio, escribe la fecha'), { target: { value: '17032026' } })
    expect(last.groups[0].pub_from).toBe('2026-03-17')
    expect(last.groups[0].pub_to).toBe('')
  })

  it('freshness is a global tab, 4 months by default', () => {
    let last
    render(<Host spy={(s) => { last = s }} />)
    fireEvent.click(screen.getByRole('button', { name: /^Última actualización/ }))
    expect(screen.getByRole('button', { name: 'Últimos 4 meses' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Sin límite' }))
    expect(last.updated_months).toBe(0)
  })
})
