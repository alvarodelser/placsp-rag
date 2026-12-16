// search-ui/src/components/FilterWorkspace.test.jsx
import { describe, it, expect, vi } from 'vitest'
import { useState } from 'react'
import { render, screen, fireEvent, within } from '@testing-library/react'
import FilterWorkspace from './FilterWorkspace.jsx'
import { EMPTY, EMPTY_GROUP, fmtDay, groupColor, INCLUDE_COLORS, EXCLUDE_COLORS } from '../filters.js'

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
    expect(screen.getByRole('tab', { name: /filtro b/i })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText(/se muestran los contratos que cumplen/i)).toHaveTextContent('Filtro A o de Filtro B')
    fireEvent.click(screen.getByRole('button', { name: /quitar filtro b/i }))   // empty: no question
    expect(last.s.groups).toHaveLength(1)
  })

  it('asks before closing a filtro that has criteria', () => {
    let last
    const initial = { ...EMPTY, groups: [{ ...EMPTY_GROUP }, { ...EMPTY_GROUP, status: ['ADJ', 'RES'], cpv: ['90910000'] }] }
    render(<Host initial={initial} spy={(s) => { last = s }} />)
    fireEvent.click(screen.getByRole('button', { name: /quitar filtro b/i }))
    const dialog = screen.getByRole('alertdialog', { name: /quitar filtro b/i })
    expect(dialog).toHaveTextContent('2 condiciones')
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(last.groups).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: /quitar filtro b/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Quitar filtro' }))
    expect(last.groups).toHaveLength(1)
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
    expect(screen.queryByRole('button', { name: /flexibilizar/i })).toBeNull()  // CPV is empty
    fireEvent.click(screen.getByRole('button', { name: /^Estado/ }))
    fireEvent.click(screen.getByRole('button', { name: /flexibilizar/i }))   // one click: flexible, slider open
    expect(last.groups[0].soft).toEqual({ status: 0.3 })
    expect(screen.getByText(/×0,70/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Hacer obligatorio' }))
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

  it('freshness is a condición of each filtro, 4 months by default', () => {
    let last
    render(<Host spy={(s) => { last = s }} />)
    fireEvent.click(screen.getByRole('button', { name: /^Última actualización/ }))
    expect(screen.getByRole('button', { name: 'Últimos 4 meses' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Sin límite' }))
    expect(last.groups[0].updated_months).toBe(0)
  })

  it('turns a filtro into an exclusion that subtracts from the others', () => {
    let last
    const initial = { ...EMPTY, groups: [{ ...EMPTY_GROUP, status: ['ADJ'] }, { ...EMPTY_GROUP, cpv: ['45000000'], soft: { cpv: 0.3 } }] }
    render(<Host initial={initial} spy={(s) => { last = s }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Excluir Filtro B' }))
    expect(last.groups[1].negate).toBe(true)
    expect(last.groups[1].soft).toEqual({})
    expect(screen.getByText(/se muestran los contratos que cumplen/i)).toHaveTextContent('Filtro A, excepto los que cumplen los de Filtro B')
    fireEvent.click(screen.getByRole('button', { name: 'Incluir Filtro B' }))
    expect(last.groups[1].negate).toBe(false)
  })

  it('moves an exclusion to the right of the includes, and colours it red', () => {
    let last
    const initial = { ...EMPTY, groups: [{ ...EMPTY_GROUP, status: ['ADJ'] }, { ...EMPTY_GROUP, cpv: ['45000000'] }] }
    render(<Host initial={initial} spy={(s) => { last = s }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Excluir Filtro A' }))
    expect(last.groups.map((g) => !!g.negate)).toEqual([false, true])
    expect(last.groups[1].status).toEqual(['ADJ'])
    expect(screen.getByRole('tab', { name: /filtro b/i })).toHaveAttribute('aria-selected', 'true')
    expect(groupColor(1, last.groups)).toBe(EXCLUDE_COLORS[0])
    expect(groupColor(0, last.groups)).toBe(INCLUDE_COLORS[0])
  })

  it('shows each view only its own tabs', () => {
    const { unmount } = render(<Host />)
    const names = () => screen.getAllByRole('button').filter((b) => b.classList.contains('ws-cat')).map((b) => b.querySelector('span').textContent)
    expect(names()).toEqual(['Estado', 'Presupuesto', 'CPV', 'Publicación', 'Presentación', 'Última actualización', 'Adjudicación',
      'Órgano de contratación', 'Ubicación', 'Resultado', 'Empresa', 'Tipo', 'Procedimiento'])
    unmount()
    render(<Host mode="graph" footer={<div />} initialTab="status" />)
    expect(names()).toEqual(['Presupuesto', 'CPV', 'Publicación', 'Adjudicación', 'Órgano de contratación', 'Ubicación',
      'Empresa', 'Tipo', 'Procedimiento', 'Avanzado'])
    expect(screen.getByRole('button', { name: /^CPV/ })).toHaveClass('on')   // a tab the view lacks opens CPV
  })

  it('greys what Estado rules out; clicking it offers to change Estado', () => {
    let last
    const initial = { ...EMPTY, groups: [{ ...EMPTY_GROUP, status: ['PUB', 'ADJ'] }] }
    render(<Host initial={initial} spy={(s) => { last = s }} />)
    for (const tab of [/^Adjudicación/, /^Resultado/, /^Presentación/, /^Última actualización/, /^Empresa/]) {
      expect(screen.getByRole('button', { name: tab })).toHaveClass('na')
    }
    fireEvent.click(screen.getByRole('button', { name: /^Adjudicación/ }))
    const d = screen.getByRole('alertdialog', { name: 'Para usar Adjudicación, cambia Estado' })
    expect(d).toHaveTextContent('Estado pasará a Adjudicada')
    fireEvent.click(within(d).getByRole('button', { name: 'Cambiar Estado' }))
    expect(last.groups[0].status).toEqual(['ADJ'])
    expect(screen.getByRole('button', { name: /^Adjudicación/ })).toHaveClass('on')
    expect(screen.getByRole('button', { name: /^Adjudicación/ })).not.toHaveClass('na')
    expect(screen.getByRole('button', { name: /^Presentación/ })).toHaveClass('na')
  })

  it('an empty Estado leaves everything on; choosing one that turns a set criterion off asks first', () => {
    let last
    const initial = { ...EMPTY, groups: [{ ...EMPTY_GROUP, deadline_from: '2026-12-20', deadline_to: '2027-01-20' }] }
    render(<Host initial={initial} spy={(s) => { last = s }} initialTab="status" />)
    expect(screen.getByRole('button', { name: /^Presentación/ })).not.toHaveClass('na')
    expect(screen.getByRole('button', { name: /^Adjudicación/ })).not.toHaveClass('na')
    fireEvent.click(screen.getByRole('button', { name: /Adjudicada/ }))
    const d = screen.getByRole('alertdialog', { name: '¿Cambiar Estado?' })
    expect(d).toHaveTextContent('se desactivará Presentación')
    fireEvent.click(within(d).getByRole('button', { name: 'Cancelar' }))
    expect(last?.groups[0].status ?? []).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: /Adjudicada/ }))
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cambiar y desactivar' }))
    expect(last.groups[0].status).toEqual(['ADJ'])
    expect(last.groups[0].deadline_from).toBe('2026-12-20')                 // kept, not applied
    expect(screen.getByRole('button', { name: /^Presentación/ })).toHaveClass('na')
  })

  it('in the network a flexible criterion is strict, and says so', () => {
    const initial = { ...EMPTY, groups: [{ ...EMPTY_GROUP, cpv: ['45000000'], soft: { cpv: 0.3 } }] }
    render(<Host initial={initial} mode="graph" footer={<div />} />)
    expect(screen.getByRole('note')).toHaveTextContent(/se aplica como obligatorio/)
  })

  it('edits the award range; the company role is the network\'s only', () => {
    let last
    render(<Host spy={(s) => { last = s }} />)
    fireEvent.click(screen.getByRole('button', { name: /^Adjudicación/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Último mes' }))
    expect(last.groups[0].award_from).not.toBe('')
    expect(last.groups[0].pub_from).toBe('')
    fireEvent.click(screen.getByRole('button', { name: /^Empresa/ }))
    expect(screen.queryByRole('group', { name: 'Qué hizo la empresa' })).toBeNull()
    expect(screen.getByText(/solo sabe quién ganó/)).toBeInTheDocument()
  })

  it('shows filtros and exclusions in the network too, which draws their OR', () => {
    const initial = { ...EMPTY, groups: [{ ...EMPTY_GROUP, cpv: ['45000000'] }, { ...EMPTY_GROUP, nuts: ['ES30'], negate: true }] }
    render(<Host initial={initial} mode="graph" footer={<div />} />)
    expect(screen.getByRole('tab', { name: /filtro b/i })).toBeInTheDocument()
    expect(screen.getByText(/se muestran los contratos que cumplen/i)).toHaveTextContent('Filtro A, excepto los que cumplen los de Filtro B')
  })
})
