// search-ui/src/hooks/useDismiss.js — close an open popover, menu or picker when the pointer goes down outside
// it, or on Escape. One listener set while it is open, none while it is closed.
import { useEffect, useRef } from 'react'

/**
 * @param {React.RefObject<Element>} ref  the element that counts as «inside»
 * @param {boolean} open                  listen only while true
 * @param {() => void} onClose
 * @param {{ escape?: boolean, ownEscape?: boolean }} [opts]
 *   escape: Escape closes it too (default true).
 *   ownEscape: Escape is this layer's alone — caught before anything else sees it (an inner popover inside
 *   a panel that also closes on Escape).
 */
export default function useDismiss(ref, open, onClose, { escape = true, ownEscape = false } = {}) {
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    if (!open) return undefined
    const onDown = (e) => { if (!ref.current?.contains(e.target)) close.current() }
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      if (ownEscape) e.stopPropagation()
      close.current()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('touchstart', onDown)
    if (escape) document.addEventListener('keydown', onKey, ownEscape)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('touchstart', onDown)
      if (escape) document.removeEventListener('keydown', onKey, ownEscape)
    }
  }, [ref, open, escape, ownEscape])
}
