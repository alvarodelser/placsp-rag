import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import ResultCard from './ResultCard.jsx'
import { groupColor } from '../filters.js'

const groups = [{ cpv: ['45000000'] }, { cpv: ['90910000'] }, { cpv: ['30000000'], negate: true }]
const r = { _id: 'x', title: 'Obra', _score: 0.8, _match: { group: 0, groups: [0, 1], penalized: [], multiplier: 1, terms: [] } }
const rgb = (hex) => `rgb(${hex.match(/\w\w/g).map((h) => parseInt(h, 16)).join(', ')})`

describe('ResultCard filtro bands', () => {
  it('draws one band per filtro the result meets, in its colour, without a «Cumple» line', () => {
    const { container } = render(<ResultCard r={r} showGroup groups={groups} />)
    const bands = container.querySelectorAll('.card-bands > span')
    expect(bands).toHaveLength(2)
    expect(bands[0].style.background).toBe(rgb(groupColor(0, groups)))
    expect(bands[1].style.background).toBe(rgb(groupColor(1, groups)))
    expect(screen.queryByText(/Cumple/)).toBeNull()
  })

  it('draws no bands with a single filtro', () => {
    const { container } = render(<ResultCard r={r} groups={groups} />)
    expect(container.querySelector('.card-bands')).toBeNull()
  })
})

describe('ResultCard side buttons', () => {
  it('has Original, Red and Guardar, the network one on the contract', () => {
    render(<ResultCard r={{ ...r, syndication_id: 'a/1', source_url: 'https://placsp/1' }} />)
    expect(screen.getByRole('link', { name: 'Original' })).toHaveAttribute('href', 'https://placsp/1')
    expect(screen.getByRole('link', { name: 'Ver en la red' })).toHaveAttribute('href', `#/red/contract/${encodeURIComponent('a/1')}`)
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeInTheDocument()
  })
})

describe('ResultCard score', () => {
  it('shows the score as a percentage, with the rank', () => {
    const { container } = render(<ResultCard r={{ _id: 'y', title: 'Obra', _score: 0.4567 }} rank={3} />)
    expect(container.querySelector('.scorebadge')).toHaveTextContent('#346%')
    expect(container.querySelector('.scorebadge.pen')).toBeNull()
  })

  it('is orange when flexible criteria lowered it', () => {
    const pen = { ...r, _score: 0.5, _match: { ...r._match, penalized: ['cpv'], multiplier: 0.5 } }
    const { container } = render(<ResultCard r={pen} />)
    expect(container.querySelector('.scorebadge.pen')).toHaveTextContent('50%')
  })

  it('puts an absolute score in words on its own scale, a relative one in none', () => {
    const card = (basis) => render(<ResultCard r={{ _id: basis, title: 'Obra', _score: 0.7, _score_basis: basis }} />)
      .container.querySelector('.scorebadge-words')
    expect(card('query')).toHaveTextContent('Muy relevante')
    expect(card('document')).toHaveTextContent('Algo parecida')
    expect(card('keyword')).toBeNull()
  })
})
