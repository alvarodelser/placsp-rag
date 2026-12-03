import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import Pager, { pageList } from './Pager.jsx'
import { paging, countText } from '../App.jsx'

describe('pageList', () => {
  it('shows the ends and the neighbours with gaps', () => {
    expect(pageList(1, 1)).toEqual([1])
    expect(pageList(1, 20)).toEqual([1, 2, 3, 4, null, 20])
    expect(pageList(10, 20)).toEqual([1, null, 9, 10, 11, null, 20])
    expect(pageList(20, 20)).toEqual([1, null, 17, 18, 19, 20])
  })
})

describe('paging and countText', () => {
  it('pages an exact total', () => {
    const d = { total: 100, total_kind: 'exact', offset: 15, page_limit: 10000 }
    expect(paging(d, 15, 15)).toEqual({ page: 2, last: 7, hasNext: true })
    expect(countText(d, 15, 15)).toBe('100 contratos · 16–30')
  })
  it('stops at the page limit', () => {
    expect(paging({ total: 50000, offset: 0, page_limit: 10000 }, 15, 15).last).toBe(667)
  })
  it('pages while full when there is no total', () => {
    expect(paging({ total: null, offset: 30 }, 15, 15)).toEqual({ page: 3, last: null, hasNext: true })
    expect(paging({ total: null, offset: 30 }, 4, 15).hasNext).toBe(false)
    expect(countText({ total: null, offset: 30 }, 4, 15)).toBe('Resultados 31–34')
  })
  it('says "más de" for a capped ranked search and keeps going', () => {
    const d = { total: 200, total_exact: false, offset: 195 }
    expect(paging(d, 15, 15).hasNext).toBe(true)
    expect(countText(d, 15, 15)).toMatch(/^Más de 200 contratos/)
  })
  it('says the scope of a relevance search', () => {
    expect(countText({ total: 12345, total_kind: 'scope', offset: 0 }, 15, 15)).toMatch(/12\.345 contratos con estos filtros, por relevancia/)
  })
})

describe('Pager', () => {
  it('moves between pages', () => {
    const on = vi.fn()
    render(<Pager page={2} last={5} hasNext onPage={on} />)
    fireEvent.click(screen.getByRole('button', { name: /Siguiente/ }))
    fireEvent.click(screen.getByRole('button', { name: '5' }))
    fireEvent.click(screen.getByRole('button', { name: /Anterior/ }))
    expect(on.mock.calls).toEqual([[3], [5], [1]])
    expect(screen.getByRole('button', { name: '2' })).toHaveAttribute('aria-current', 'page')
  })
  it('hides with a single page', () => {
    const { container } = render(<Pager page={1} last={1} hasNext={false} onPage={() => {}} />)
    expect(container).toBeEmptyDOMElement()
  })
})

import { pruneEmpty } from '../App.jsx'
import { EMPTY_GROUP } from '../filters.js'

describe('pruneEmpty', () => {
  it('drops condiciones with no criteria and keeps one if all are empty', () => {
    const full = { ...EMPTY_GROUP, status: ['PUB'] }
    expect(pruneEmpty({ groups: [EMPTY_GROUP, full, EMPTY_GROUP] }).groups).toEqual([full])
    expect(pruneEmpty({ groups: [EMPTY_GROUP, EMPTY_GROUP] }).groups).toHaveLength(1)
  })
})
