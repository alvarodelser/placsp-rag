import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import FilterTally from './FilterTally.jsx'
import { EMPTY, EMPTY_GROUP } from '../filters.js'

describe('FilterTally', () => {
  it('counts each filtro’s condiciones, freshness included, joined by o and excepto', () => {
    const state = { ...EMPTY, groups: [
      { ...EMPTY_GROUP, status: ['PUB', 'PRE'], authority: ['X'] },          // 2 + freshness
      { ...EMPTY_GROUP, budget_min: '1000', updated_months: 0 },             // 1
      { ...EMPTY_GROUP, cpv: ['45'], negate: true },                         // 1, no freshness
    ] }
    render(<FilterTally state={state} onEdit={() => {}} />)
    expect(screen.getByRole('button', { expanded: false }))
      .toHaveTextContent('Filtro A (3 condiciones) o Filtro B (1 condición) excepto Filtro C (1 condición)')
  })

  it('opens the details; a line opens that filtro on that tab', () => {
    const state = { ...EMPTY, groups: [
      { ...EMPTY_GROUP, status: ['ADJ'] },
      { ...EMPTY_GROUP, authority: ['X'], labels: { X: 'Ayto. X' }, soft: { authority: 0.3 } },
    ] }
    const onEdit = vi.fn()
    render(<FilterTally state={state} onEdit={onEdit} />)
    fireEvent.click(screen.getByRole('button', { name: /Filtro A/ }))
    const pop = screen.getByRole('dialog', { name: 'Filtros aplicados' })
    expect(pop).toHaveTextContent('Ayto. X')
    expect(pop).toHaveTextContent('≈−30%')
    expect(pop).toHaveTextContent('en los últimos 4 meses')
    fireEvent.click(screen.getByRole('button', { name: /^Órgano/ }))
    expect(onEdit).toHaveBeenCalledWith(1, 'authority')
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
