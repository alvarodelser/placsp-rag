import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import SearchBar from './SearchBar.jsx'

describe('SearchBar', () => {
  it('searches contracts only, and keeps what sits to its right', () => {
    const onSearch = vi.fn()
    render(<SearchBar value="" onSearch={onSearch}><button>Filtros</button></SearchBar>)
    expect(screen.queryByRole('button', { name: /empresas|órganos/i })).toBeNull()
    fireEvent.change(screen.getByRole('searchbox', { name: /buscar contratos/i }), { target: { value: 'limpieza' } })
    fireEvent.click(screen.getByRole('button', { name: 'Buscar' }))
    expect(onSearch).toHaveBeenCalledWith('limpieza')
    expect(screen.getByRole('button', { name: 'Filtros' })).toBeInTheDocument()
  })
})
