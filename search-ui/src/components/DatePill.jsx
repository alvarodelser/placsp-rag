import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, CalendarDays, X } from 'lucide-react'
import { todayISO, monthAbbr } from '../filters.js'

const WEEK = ['L', 'M', 'X', 'J', 'V', 'S', 'D']
const pad = (n) => String(n).padStart(2, '0')

/** 'dd/mm/yyyy' typed text -> ISO day, or null when it is not a real calendar day. */
function parseTyped(text) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text)
  if (!m) return null
  const [, d, mo, y] = m.map(Number)
  const dt = new Date(Date.UTC(y, mo - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null
  return `${y}-${pad(mo)}-${pad(d)}`
}

/** ISO day -> 'dd/mm/yyyy' (or '' when open). */
function toTyped(iso) {
  if (!iso) return ''
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

/** Digits as typed -> masked 'dd/mm/yyyy' while the user types. */
function mask(raw) {
  const d = raw.replace(/\D/g, '').slice(0, 8)
  if (d.length <= 2) return d
  if (d.length <= 4) return `${d.slice(0, 2)}/${d.slice(2)}`
  return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`
}

/**
 * A value pill that opens a calendar: type the day, month and year, or click a day in the grid.
 *   side     'low' | 'high' (which end; decides which edge the popover hangs from)
 *   value    ISO day or '' (open)
 *   text     what the pill shows
 *   onPick   (iso | '') => void
 *   label    'Inicio' / 'Fin' heading for the popover
 */
export default function DatePill({ side, value, text, onPick, label }) {
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState(toTyped(value))
  const [view, setView] = useState((value || todayISO()).slice(0, 7))
  const [invalid, setInvalid] = useState(false)
  const rootRef = useRef(null)
  const inputRef = useRef(null)

  // Keep the typed text and the visible month in step with the value when the popover is closed
  useEffect(() => {
    if (!open) {
      setTyped(toTyped(value))
      setInvalid(false)
    }
  }, [value, open])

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

  const toggle = () => {
    if (!open) {
      setView((value || todayISO()).slice(0, 7))
      setTyped(toTyped(value))
      setInvalid(false)
    }
    setOpen(!open)
    if (!open) setTimeout(() => inputRef.current?.focus(), 0)
  }

  const pick = (iso) => {
    onPick(iso)
    if (iso) setView(iso.slice(0, 7))
  }

  const onType = (e) => {
    const next = mask(e.target.value)
    setTyped(next)
    if (next === '') { setInvalid(false); onPick(''); return }
    const iso = parseTyped(next)
    setInvalid(next.length === 10 && !iso)
    if (iso) pick(iso)
  }

  const onTypeKey = (e) => {
    if (e.key === 'Enter') setOpen(false)
    if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) }
  }

  // Month grid, weeks starting on Monday
  const [y, m] = view.split('-').map(Number)
  const first = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const cells = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)]
  const today = todayISO()
  const shift = (n) => {
    const d = new Date(Date.UTC(y, m - 1 + n, 1))
    setView(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`)
  }

  return (
    <div className={`dp-root dp-${side}`} ref={rootRef}>
      <button type="button" className={`ds-val dp-pill${open ? ' on' : ''}`} aria-haspopup="dialog"
        aria-expanded={open} aria-label={`${label}: ${text}. Cambiar fecha`} onClick={toggle}>
        {text}
      </button>

      {open && (
        <div className="dp-pop" role="dialog" aria-label={`Fecha de ${label.toLowerCase()}`}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }}>
          <div className="dp-head">
            <span className="dp-title">{label}</span>
            <div className={`dp-input${invalid ? ' bad' : ''}`}>
              <CalendarDays size={14} aria-hidden="true" />
              <input ref={inputRef} type="text" inputMode="numeric" placeholder="dd/mm/aaaa"
                aria-label={`${label}, escribe la fecha`} aria-invalid={invalid || undefined}
                value={typed} onChange={onType} onKeyDown={onTypeKey} maxLength={10} />
              {typed && (
                <button type="button" className="dp-clear" aria-label="Borrar fecha"
                  onClick={() => { setTyped(''); setInvalid(false); onPick('') }}><X size={13} /></button>
              )}
            </div>
            {invalid && <p className="dp-err">Fecha no válida. Usa dd/mm/aaaa.</p>}
          </div>

          <div className="dp-cal">
            <div className="dp-nav">
              <button type="button" className="dp-arrow" aria-label="Mes anterior" onClick={() => shift(-1)}>
                <ChevronLeft size={16} /></button>
              <span className="dp-month">{monthAbbr(view)} {y}</span>
              <button type="button" className="dp-arrow" aria-label="Mes siguiente" onClick={() => shift(1)}>
                <ChevronRight size={16} /></button>
            </div>
            <div className="dp-grid" role="grid">
              {WEEK.map((w) => <span key={w} className="dp-wd" aria-hidden="true">{w}</span>)}
              {cells.map((d, i) => {
                if (d == null) return <span key={`e${i}`} />
                const iso = `${y}-${pad(m)}-${pad(d)}`
                return (
                  <button key={iso} type="button" role="gridcell"
                    className={`dp-day${iso === value ? ' sel' : ''}${iso === today ? ' today' : ''}`}
                    aria-selected={iso === value} aria-label={iso}
                    onClick={() => { pick(iso); setOpen(false) }}>{d}</button>
                )
              })}
            </div>
          </div>

          <div className="dp-foot">
            <button type="button" className="dp-link" onClick={() => { pick(today); setOpen(false) }}>Hoy</button>
            <button type="button" className="dp-link" onClick={() => { pick(''); setOpen(false) }}>Sin límite</button>
          </div>
        </div>
      )}
    </div>
  )
}
