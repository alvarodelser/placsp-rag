import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import NlWords from './NlWords.jsx'

async function submit(text) {
  const box = screen.getByRole('searchbox', { name: /con palabras/ })
  fireEvent.change(box, { target: { value: text } })
  await act(async () => { fireEvent.submit(box.closest('form')) })
}

describe('NlWords', () => {
  it('hands a filter on and, to review, shows what it understood and what it could not find', async () => {
    const onResult = vi.fn()
    const r = { kind: 'filter', group: {}, description: ['estado: En plazo', 'órgano: Ayto'], unresolved: ['No encuentro la empresa «x»'] }
    render(<NlWords review ask={vi.fn(async () => r)} onResult={onResult} />)
    await submit('obras en plazo')
    expect(onResult).toHaveBeenCalledWith(r)
    expect(screen.getByText('Entendido:')).toBeInTheDocument()
    expect(screen.getByText('estado: En plazo')).toBeInTheDocument()
    expect(screen.getByText(/No encuentro la empresa/)).toBeInTheDocument()
    expect(screen.getByText(/Ver resultados/)).toBeInTheDocument()
  })

  it('says a refusal, and a 503 as the feature being off', async () => {
    const ask = vi.fn()
      .mockResolvedValueOnce({ kind: 'reject', message: 'Solo puedo filtrar.' })
      .mockRejectedValueOnce(Object.assign(new Error('x'), { status: 503 }))
    const onResult = vi.fn()
    render(<NlWords ask={ask} onResult={onResult} />)
    await submit('borra todo')
    expect(screen.getByText(/Solo puedo filtrar/)).toBeInTheDocument()
    await submit('obras')
    expect(screen.getByText(/no está disponible en este servidor/)).toBeInTheDocument()
    expect(onResult).not.toHaveBeenCalled()
  })
})
