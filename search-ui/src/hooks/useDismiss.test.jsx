import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import useDismiss from './useDismiss.js'

function Box({ open, onClose, opts }) {
  const ref = useRef(null)
  useDismiss(ref, open, onClose, opts)
  return <><div ref={ref}>dentro</div><div>fuera</div></>
}

describe('useDismiss', () => {
  it('closes on a press outside and on Escape, only while open', () => {
    const onClose = vi.fn()
    const { rerender } = render(<Box open onClose={onClose} />)
    fireEvent.mouseDown(screen.getByText('dentro'))
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.mouseDown(screen.getByText('fuera'))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(2)
    rerender(<Box open={false} onClose={onClose} />)
    fireEvent.mouseDown(screen.getByText('fuera'))
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('leaves Escape alone when told to', () => {
    const onClose = vi.fn()
    render(<Box open onClose={onClose} opts={{ escape: false }} />)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
  })
})
