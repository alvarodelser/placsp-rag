import { useId, useRef } from 'react'
import Modal from './Modal.jsx'

/**
 * A small confirmation over the page: a question, what it will undo, Cancelar (focused) and the action.
 * Esc or a click outside cancels.
 */
export default function ConfirmDialog({ title, children, confirmLabel = 'Confirmar', onConfirm, onCancel, color }) {
  const id = useId()
  const cancelRef = useRef(null)
  return (
    <Modal onClose={onCancel} backdropClassName="confirm-backdrop" className="confirm" role="alertdialog"
      labelledBy={`${id}-t`} describedBy={`${id}-d`} initialFocus={cancelRef} style={color ? { '--g': color } : undefined}>
      <h2 id={`${id}-t`} className="confirm-title">{title}</h2>
      <div id={`${id}-d`} className="confirm-body">{children}</div>
      <div className="confirm-actions">
        <button type="button" ref={cancelRef} className="confirm-cancel" onClick={onCancel}>Cancelar</button>
        <button type="button" className="confirm-ok" onClick={onConfirm}>{confirmLabel}</button>
      </div>
    </Modal>
  )
}
