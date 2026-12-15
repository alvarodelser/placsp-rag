import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import FilterTally from './FilterTally.jsx'
import { EMPTY, EMPTY_GROUP } from '../filters.js'

describe('FilterTally', () => {
  it('names the criteria of one filtro and opens the details on click', () => {
    const state = { ...EMPTY, updated_months: 4,
      groups: [{ ...EMPTY_GROUP, status: ['PUB', 'PRE'], authority: ['X'], labels: { X: 'Ayto. X' }, soft: { authority: 0.3 } }] }
    const onEdit = vi.fn()
    render(<FilterTally state={state} onEdit={onEdit} onFreshness={() => {}} />)
    const btn = screen.getByRole('button', { name: /filtrado por/i })
    expect(btn).toHaveTextContent(/Filtrado por Estado y Órgano≈/)
    expect(btn).toHaveTextContent(/últimos 4 meses/)
    fireEvent.click(btn)
    const pop = screen.getByRole('dialog', { name: 'Filtros aplicados' })
    expect(pop).toHaveTextContent('Ayto. X')
    expect(pop).toHaveTextContent('≈ −30%')
    fireEvent.click(screen.getByRole('button', { name: 'Órgano' }))
    expect(onEdit).toHaveBeenCalledWith(0, 'authority')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows each filtro by name, joined by o, and edits the one chosen', () => {
    const state = { ...EMPTY, groups: [{ ...EMPTY_GROUP, status: ['ADJ'] }, { ...EMPTY_GROUP, budget_min: '1000' }] }
    const onEdit = vi.fn()
    render(<FilterTally state={state} onEdit={onEdit} onFreshness={() => {}} />)
    const btn = screen.getByRole('button', { name: /Filtro 1: Estado/ })
    expect(btn).toHaveTextContent(/Filtro 2: Presupuesto/)
    fireEvent.click(btn)
    fireEvent.click(screen.getAllByRole('button', { name: 'Editar' })[1])
    expect(onEdit).toHaveBeenCalledWith(1, 'budget')
  })
})
