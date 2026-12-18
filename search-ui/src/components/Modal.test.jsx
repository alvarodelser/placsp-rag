import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import Modal from './Modal.jsx'

describe('Modal', () => {
  it('focuses its first control, closes on Escape and on the backdrop, and gives focus back', () => {
    const opener = document.createElement('button')
    document.body.appendChild(opener)
    opener.focus()
    const onClose = vi.fn()
    const { container, unmount } = render(
      <Modal onClose={onClose} label="Prueba"><button type="button">Uno</button><button type="button">Dos</button></Modal>,
    )
    expect(screen.getByRole('dialog', { name: 'Prueba' })).toHaveAttribute('aria-modal', 'true')
    expect(document.activeElement).toBe(screen.getByText('Uno'))

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.mouseDown(container.querySelector('.modal-backdrop'))
    expect(onClose).toHaveBeenCalledTimes(2)
    fireEvent.mouseDown(screen.getByText('Dos'))
    expect(onClose).toHaveBeenCalledTimes(2)

    unmount()
    expect(document.activeElement).toBe(opener)
    opener.remove()
  })

  it('keeps Tab inside', () => {
    render(<Modal onClose={() => {}} label="Prueba"><button type="button">Uno</button><button type="button">Dos</button></Modal>)
    screen.getByText('Dos').focus()
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(document.activeElement).toBe(screen.getByText('Uno'))
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(screen.getByText('Dos'))
  })
})
