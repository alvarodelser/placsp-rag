// search-ui/src/components/tender/Tip.jsx — a short explanation on hover (or focus), in a card fixed to the
// window so a scrolling panel never clips it.
import { useRef, useState } from 'react'
import { anchorPos } from '../../hooks/anchor.js'

const W = 260

export default function Tip({ tip, children, className = '' }) {
  const el = useRef(null)
  const [pos, setPos] = useState(null)
  if (!tip) return children
  const show = () => setPos(anchorPos(el.current, W))
  return (
    <span ref={el} className={`tip ${className}`} tabIndex={0} onMouseEnter={show} onMouseLeave={() => setPos(null)} onFocus={show} onBlur={() => setPos(null)}>
      {children}
      {pos && <span className="tip-card" role="tooltip" style={{ ...pos, maxWidth: W }}>{tip}</span>}
    </span>
  )
}
