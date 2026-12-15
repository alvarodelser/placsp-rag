import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const register = vi.fn().mockResolvedValue({})
const checkInvite = vi.fn()
vi.mock('../AuthContext.jsx', () => ({ useAuth: () => ({ login: vi.fn(), register }) }))
vi.mock('../api.js', () => ({ checkInvite: (c) => checkInvite(c) }))
const { default: AuthPage } = await import('./AuthPage.jsx')

function fill() {
  fireEvent.change(screen.getByPlaceholderText('Nombre'), { target: { value: 'Ana' } })
  fireEvent.change(screen.getByPlaceholderText('Email'), { target: { value: 'ana@acme.es' } })
  screen.getAllByPlaceholderText(/contraseña/i).forEach((el) => fireEvent.change(el, { target: { value: 'contraseña-larga' } }))
  fireEvent.submit(screen.getByPlaceholderText('Email').closest('form'))
}

describe('AuthPage', () => {
  beforeEach(() => { register.mockClear(); checkInvite.mockReset() })
  afterEach(() => window.history.replaceState(null, '', '/'))

  it('has no company field: an invite link brings the code, unseen', async () => {
    window.history.replaceState(null, '', '/?invitacion=7K3Q-9XPA-M2HT')
    checkInvite.mockResolvedValue({ ok: true, reason: null, company: { name: 'LIMPIEZAS ACME SL', contracts_won: 112,
      sectors: ['servicios de limpieza de edificios'], province: 'Madrid' } })
    render(<AuthPage />)
    expect(await screen.findByRole('heading', { name: 'LIMPIEZAS ACME SL' })).toBeInTheDocument()
    expect(screen.getByText(/Partimos de vuestros/)).toHaveTextContent('112 contratos adjudicados: servicios de limpieza de edificios · Madrid')
    expect(screen.getByRole('button', { name: 'Crear cuenta y ver licitaciones' })).toBeInTheDocument()
    expect(screen.queryByText(/código|cif|invitado/i)).toBeNull()
    fill()
    await waitFor(() => expect(register).toHaveBeenCalledWith(
      { email: 'ana@acme.es', password: 'contraseña-larga', display_name: 'Ana', code: '7K3Q-9XPA-M2HT' }))
    expect(window.location.search).toBe('')
  })

  it('a used-up link says why, and an invited email still signs up', async () => {
    window.history.replaceState(null, '', '/?invitacion=OLD')
    checkInvite.mockResolvedValue({ ok: false, reason: 'Ese código de empresa ya no tiene plazas libres.' })
    render(<AuthPage />)
    expect(await screen.findByRole('alert')).toHaveTextContent('plazas libres')
    fill()
    await waitFor(() => expect(register).toHaveBeenCalledWith(expect.objectContaining({ code: undefined })))
  })

  it('without a link, sign-up is for invited emails', () => {
    render(<AuthPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }))
    expect(screen.getByText(/usa el email con el que te invitaron/)).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Crear cuenta' })).toHaveLength(2)   // tab and submit
    expect(checkInvite).not.toHaveBeenCalled()
  })

  it('a valid link for a company the data does not know still pitches, without a name', async () => {
    window.history.replaceState(null, '', '/?invitacion=NEW')
    checkInvite.mockResolvedValue({ ok: true, reason: null, company: null })
    render(<AuthPage />)
    expect(await screen.findByRole('heading', { name: 'Las licitaciones que encajan con tu empresa' })).toBeInTheDocument()
  })
})
