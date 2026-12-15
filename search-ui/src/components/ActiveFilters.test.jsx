import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import ActiveFilters from './ActiveFilters.jsx'
import { EMPTY, EMPTY_GROUP } from '../filters.js'

const f = (over) => ({ ...EMPTY, groups: [{ ...EMPTY_GROUP, ...over }] })

describe('ActiveFilters grouped facets', () => {
  it('collapses grouped result codes into one chip per group', () => {
    // 1,2 -> Adjudicado ; 3 -> Desierto
    render(<ActiveFilters state={f({ result: ['1', '2', '3'] })} onRemove={() => {}} />)
    expect(screen.getByText('Adjudicado')).toBeInTheDocument()
    expect(screen.getByText('Desierto')).toBeInTheDocument()
    // not one chip per granular code
    expect(screen.queryByText('Adjudicado Provisionalmente')).not.toBeInTheDocument()
  })

  it('removing a grouped chip removes the whole code set', () => {
    const onRemove = vi.fn()
    render(<ActiveFilters state={f({ result: ['1', '2', '3'] })} onRemove={onRemove} />)
    const chip = screen.getByText('Adjudicado').closest('.af-chip')
    fireEvent.click(within(chip).getByRole('button', { name: /quitar/i }))
    expect(onRemove).toHaveBeenCalledWith(0, 'result', ['1', '2', '8', '9', '10', '11'])
  })

  it('still renders non-grouped fields one chip per value', () => {
    render(<ActiveFilters state={f({ nuts: ['ES1', 'ES2'] })} onRemove={() => {}} />)
    expect(screen.getByText('Ubicación')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^quitar$/i })).toHaveLength(2)
  })

  it('shows each filtro separately, joined by "o", with flexible criteria marked', () => {
    const state = { ...EMPTY, groups: [
      { ...EMPTY_GROUP, cpv: ['45000000-7'], soft: { cpv: 0.3 } },
      { ...EMPTY_GROUP, nuts: ['ES3'] },
    ] }
    const onEditGroup = vi.fn()
    render(<ActiveFilters state={state} onRemove={() => {}} onEditGroup={onEditGroup} />)
    expect(screen.getByText('o')).toBeInTheDocument()
    expect(screen.getByText(/≈ −30%/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Filtro B' }))
    expect(onEditGroup).toHaveBeenCalledWith(1)
    expect(screen.getByText('Última actualización')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Últimos 4 meses' })).toBeInTheDocument()
  })
})

describe('ActiveFilters in each view', () => {
  it('greys, never hides, what does not apply in the network, and says flexible is strict there', () => {
    const state = { ...EMPTY, updated_months: 4, groups: [{ ...EMPTY_GROUP, status: ['PUB'], cpv: ['45000000'], soft: { cpv: 0.3 } }] }
    render(<ActiveFilters mode="graph" state={state} onRemove={() => {}} />)
    const estado = screen.getByText('Estado').closest('.af-group')
    expect(estado).toHaveClass('na')
    expect(estado).toHaveAttribute('title', expect.stringMatching(/solo tiene contratos adjudicados/))
    expect(within(estado).getByText('no aplica en la red')).toBeInTheDocument()
    expect(screen.getByText(/obligatorio aquí/)).toHaveAttribute('title', expect.stringMatching(/la red no puntúa/))
    expect(screen.queryByText('Última actualización')).toBeNull()        // the network has no freshness: not shown
  })

  it('greys what the Estado rules out in licitaciones', () => {
    render(<ActiveFilters state={f({ status: ['PUB'], award_from: '2026-01-01' })} onRemove={() => {}} />)
    expect(screen.getByText('Adjudicación').closest('.af-group')).toHaveClass('na')
    expect(screen.getByText('no aplica con este Estado')).toBeInTheDocument()
  })

  it('greys Cypher conditions and a bidder in licitaciones', () => {
    const g = { cypher: [{ label: 'Un solo licitador', where: 'x' }], company: ['B1'], company_role: 'bid', labels: { B1: 'SA' } }
    render(<ActiveFilters state={f(g)} onRemove={() => {}} />)
    expect(screen.getByText('Avanzado').closest('.af-group')).toHaveClass('na')
    expect(screen.getByText('Empresa').closest('.af-group')).toHaveClass('na')
    expect(screen.getAllByText('no aplica en licitaciones')).toHaveLength(2)
  })
})
