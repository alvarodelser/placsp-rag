import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import SearchBar from './SearchBar.jsx'

describe('SearchBar', () => {
  it('searches licitaciones, and keeps what sits to its right', () => {
    const onSearch = vi.fn()
    render(<SearchBar value="" onSearch={onSearch}><button>Filtros</button></SearchBar>)
    expect(screen.queryByRole('button', { name: /empresas|órganos/i })).toBeNull()     // no scopes without onScope
    fireEvent.change(screen.getByRole('searchbox', { name: /buscar licitaciones/i }), { target: { value: 'limpieza' } })
    fireEvent.click(screen.getByRole('button', { name: 'Licitaciones' }))
    expect(onSearch).toHaveBeenCalledWith('limpieza')
    expect(screen.getByRole('button', { name: 'Filtros' })).toBeInTheDocument()
  })

  it('offers companies and authorities above the bar, and hands over the scope picked', () => {
    const onScope = vi.fn()
    render(<SearchBar value="" onSearch={() => {}} onScope={onScope} />)
    const scopes = screen.getByRole('group', { name: 'Buscar en' })
    expect(within(scopes).queryByRole('button', { name: /licitaciones/i })).toBeNull()   // already on them
    fireEvent.click(within(scopes).getByRole('button', { name: /Empresas/ }))
    expect(onScope).toHaveBeenCalledWith('company')
  })

  it('takes its placeholder examples from the company\'s suggested searches, with no dropdown', () => {
    const suggestions = { status: 'ready', generic: false, company: { name: 'LIMPIEZAS ACME SL', nif: 'B1', source: 'db' },
      searches: [{ text: 'limpieza de colegios', why: 'x' }, { text: 'limpieza hospitalaria', why: null }], filter_examples: [], province: null }
    render(<SearchBar autoFocus={false} onSearch={() => {}} suggestions={suggestions} />)
    const box = screen.getByRole('searchbox', { name: 'Buscar licitaciones' })
    expect(box).toHaveAttribute('placeholder', expect.stringContaining('«limpieza de colegios», «limpieza hospitalaria»'))
    fireEvent.focus(box)
    expect(screen.queryByRole('listbox')).toBeNull()
  })

})
