import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown, Check } from '../icons.js'

/**
 * The app's dropdown, in place of the browser's <select>: a pill that opens a small list in the
 * same popover style as the date pill. Arrows move, Enter or Space picks, Esc or a click outside
 * closes, typing a letter jumps to the first option that starts with it.
 *
 *   value      the current option value
 *   options    [[value, label], ...]
 *   onChange   (value) => void
 *   label      accessible name (shown only to screen readers)
 *   align      'left' | 'right': which edge the list hangs from
 *   size       'sm' for inline uses (sort menus)
 */
export default function Select({ value, options, onChange, label, disabled = false, align = 'left', size, className = '' }) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const rootRef = useRef(null)
  const listRef = useRef(null)
  const btnRef = useRef(null)
  const id = useId()
  const index = Math.max(0, options.findIndex(([v]) => v === value))
  const current = options[index]

  useEffect(() => {
    if (!open) return
    const onDown = (e) => { if (!rootRef.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('touchstart', onDown)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('touchstart', onDown)
    }
  }, [open])

  // Keep the highlighted option in view as it moves
  useEffect(() => {
    if (open) listRef.current?.children[active]?.scrollIntoView?.({ block: 'nearest' })
  }, [open, active])

  const show = () => { setActive(index); setOpen(true) }
  const close = () => { setOpen(false); btnRef.current?.focus() }
  const pick = (i) => { onChange(options[i][0]); close() }

  const onKey = (e) => {
    if (disabled) return
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); show() }
      return
    }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(options.length - 1, a + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)) }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0) }
    else if (e.key === 'End') { e.preventDefault(); setActive(options.length - 1) }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(active) }
    else if (e.key === 'Tab') setOpen(false)
    else if (e.key.length === 1) {
      const k = e.key.toLowerCase()
      const i = options.findIndex(([, l], j) => j > active && String(l).toLowerCase().startsWith(k))
      const j = i >= 0 ? i : options.findIndex(([, l]) => String(l).toLowerCase().startsWith(k))
      if (j >= 0) setActive(j)
    }
  }

  return (
    <div className={`sel-root sel-${align}${size ? ` sel-${size}` : ''} ${className}`} ref={rootRef}>
      <button type="button" ref={btnRef} className={`sel-btn${open ? ' on' : ''}`} disabled={disabled}
        aria-haspopup="listbox" aria-expanded={open} aria-label={label ? `${label}: ${current?.[1] ?? ''}` : undefined}
        aria-controls={open ? `${id}-list` : undefined}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        onClick={() => (open ? setOpen(false) : show())} onKeyDown={onKey}>
        <span className="sel-text">{current?.[1]}</span>
        <ChevronDown size={14} className="sel-caret" aria-hidden="true" />
      </button>
      {open && (
        <ul className="sel-pop" role="listbox" id={`${id}-list`} aria-label={label} ref={listRef}>
          {options.map(([v, l], i) => (
            <li key={String(v)} id={`${id}-${i}`} role="option" aria-selected={v === value}
              className={`sel-opt${i === active ? ' act' : ''}${v === value ? ' sel' : ''}`}
              onMouseEnter={() => setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(i)}>
              <span>{l}</span>
              {v === value && <Check size={14} aria-hidden="true" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
