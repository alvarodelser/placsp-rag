// search-ui/src/components/Modal.jsx — the shell of every dialog over the page: a backdrop and a panel.
// Escape or a press on the backdrop closes it; focus goes in when it opens (to `initialFocus`, else to
// what already took it, e.g. an autoFocus field, else to the first control), Tab stays inside, and
// focus goes back where it was when it closes. The look is the caller's: pass the backdrop's and
// the panel's classes.
import { useEffect, useRef } from 'react'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export default function Modal({
  onClose, children, className = 'modal', backdropClassName = 'modal-backdrop', role = 'dialog',
  label, labelledBy, describedBy, initialFocus, style,
}) {
  const panel = useRef(null)
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    const before = document.activeElement
    const box = panel.current
    if (initialFocus?.current) initialFocus.current.focus()
    else if (box && !box.contains(document.activeElement)) (box.querySelector(FOCUSABLE) || box).focus()

    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close.current(); return }
      if (e.key !== 'Tab' || !box) return
      const els = [...box.querySelectorAll(FOCUSABLE)]
      if (!els.length) return
      const first = els[0], last = els[els.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      if (before instanceof HTMLElement && before.isConnected) before.focus()
    }
  }, [initialFocus])

  return (
    <div className={backdropClassName} onMouseDown={(e) => { if (e.target === e.currentTarget) close.current() }}>
      <div ref={panel} className={className} role={role} aria-modal="true" aria-label={label}
        aria-labelledby={labelledBy} aria-describedby={describedBy} tabIndex={-1} style={style}>
        {children}
      </div>
    </div>
  )
}
