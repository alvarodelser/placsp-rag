import { useEffect, useId, useRef } from 'react'

/**
 * A small confirmation over the page: a question, what it will undo, Cancelar (focused) and the action.
 * Esc or a click outside cancels.
 */
export default function ConfirmDialog({ title, children, confirmLabel = 'Confirmar', onConfirm, onCancel, color }) {
  const id = useId()
  const cancelRef = useRef(null)
  useEffect(() => {
    cancelRef.current?.focus()
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel() } }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onCancel])
  return (
    <div className="confirm-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel() }}>
      <div className="confirm" role="alertdialog" aria-modal="true" aria-labelledby={`${id}-t`} aria-describedby={`${id}-d`}
        style={color ? { '--g': color } : undefined}>
        <h2 id={`${id}-t`} className="confirm-title">{title}</h2>
        <div id={`${id}-d`} className="confirm-body">{children}</div>
        <div className="confirm-actions">
          <button type="button" ref={cancelRef} className="confirm-cancel" onClick={onCancel}>Cancelar</button>
          <button type="button" className="confirm-ok" onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  )
}
