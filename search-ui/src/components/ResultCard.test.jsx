import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import ResultCard from './ResultCard.jsx'
import { groupColor } from '../filters.js'

const groups = [{ cpv: ['45000000'] }, { cpv: ['90910000'] }, { cpv: ['30000000'], negate: true }]
const r = { _id: 'x', title: 'Obra', _score: 0.8, _match: { group: 0, groups: [0, 1], penalized: [], multiplier: 1, terms: [] } }
const rgb = (hex) => `rgb(${hex.match(/\w\w/g).map((h) => parseInt(h, 16)).join(', ')})`

describe('ResultCard filtro bands', () => {
  it('draws one band per filtro the result meets, in its colour, and names them', () => {
    const { container } = render(<ResultCard r={r} showGroup groups={groups} />)
    const bands = container.querySelectorAll('.card-bands > span')
    expect(bands).toHaveLength(2)
    expect(bands[0].style.background).toBe(rgb(groupColor(0, groups)))
    expect(bands[1].style.background).toBe(rgb(groupColor(1, groups)))
    expect(screen.getByText(/Cumple/).textContent).toMatch(/Filtro A y\s+Filtro B/)
  })

  it('draws no bands with a single filtro', () => {
    const { container } = render(<ResultCard r={r} groups={groups} />)
    expect(container.querySelector('.card-bands')).toBeNull()
  })
})
