import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import FilterTally from './FilterTally.jsx'
import { EMPTY, EMPTY_GROUP } from '../filters.js'

describe('FilterTally', () => {
  it('counts each filtro’s condiciones, freshness included, joined by o and excepto', () => {
    const state = { ...EMPTY, groups: [
      { ...EMPTY_GROUP, status: ['PUB', 'PRE'], authority: ['X'] },          // 2 + freshness
      { ...EMPTY_GROUP, budget_min: '1000', updated_months: 0 },             // 1
      { ...EMPTY_GROUP, cpv: ['45'], negate: true },                         // 1, no freshness
    ] }
    const { container } = render(<FilterTally state={state} onEdit={() => {}} />)
    expect(container).toHaveTextContent('Filtro A (3 condiciones) o Filtro B (1 condición) excepto Filtro C (1 condición)')
  })

  it('opens only the filtro clicked; a line opens that filtro on that tab', () => {
    const state = { ...EMPTY, groups: [
      { ...EMPTY_GROUP, status: ['ADJ'] },
      { ...EMPTY_GROUP, authority: ['X'], labels: { X: 'Ayto. X' }, soft: { authority: 0.3 } },
    ] }
    const onEdit = vi.fn()
    render(<FilterTally state={state} onEdit={onEdit} />)
    fireEvent.click(screen.getByRole('button', { name: /Filtro B/ }))
    const pop = screen.getByRole('dialog', { name: 'Filtro B: condiciones' })
    expect(pop).not.toHaveTextContent('Adjudicada')
    expect(pop).toHaveTextContent('Ayto. X')
    expect(pop).toHaveTextContent('≈−30%')
    expect(pop).toHaveTextContent('en los últimos 4 meses')
    fireEvent.click(screen.getByRole('button', { name: /^Órgano/ }))
    expect(onEdit).toHaveBeenCalledWith(1, 'authority')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('in the network: counts what applies there, greys the rest, and removes a line', () => {
    const state = { ...EMPTY, groups: [{ ...EMPTY_GROUP, status: ['ADJ'], authority: ['X'], soft: { authority: 0.3 } }] }
    const onRemove = vi.fn()
    const { container } = render(<FilterTally mode="graph" state={state} onEdit={() => {}} onRemove={onRemove} />)
    expect(container).toHaveTextContent('Filtro A (1 condición)')  // the estado does not apply in the network
    fireEvent.click(screen.getByRole('button', { name: /Filtro A/ }))
    const pop = screen.getByRole('dialog', { name: 'Filtro A: condiciones' })
    expect(pop).not.toHaveTextContent('≈−30%')
    expect(pop).toHaveTextContent('no aplica en la red')
    fireEvent.click(screen.getByRole('button', { name: 'Quitar Órgano' }))
    expect(onRemove).toHaveBeenCalledWith(0, 'authority', ['X'])
  })

  it('shows a filtro on hover and hides it a beat after the pointer leaves', () => {
    vi.useFakeTimers()
    const state = { ...EMPTY, groups: [{ ...EMPTY_GROUP, status: ['ADJ'] }, { ...EMPTY_GROUP, authority: ['X'] }] }
    render(<FilterTally state={state} onEdit={() => {}} />)
    const a = screen.getByRole('button', { name: /Filtro A/ })
    fireEvent.mouseEnter(a)
    expect(screen.getByRole('dialog', { name: 'Filtro A: condiciones' })).toBeInTheDocument()
    fireEvent.mouseLeave(a)
    fireEvent.mouseEnter(screen.getByRole('dialog'))                       // into the popover: it stays
    act(() => { vi.advanceTimersByTime(500) })
    expect(screen.getByRole('dialog', { name: 'Filtro A: condiciones' })).toBeInTheDocument()
    fireEvent.mouseLeave(screen.getByRole('dialog'))
    act(() => { vi.advanceTimersByTime(500) })
    expect(screen.queryByRole('dialog')).toBeNull()
    vi.useRealTimers()
  })
})
