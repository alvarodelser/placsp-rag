// search-ui/src/red/Legend.jsx — what each mark on the network means, floating in a corner of the canvas
// and folding away (remembered in localStorage). Each kind of node is also a switch: pressing it hides that kind on the map and in the
// panel's lists, and pressing it again brings it back. The links are explained as they are drawn; the
// organizations view's DEALT link only while that view is on.
import { useState } from 'react'
import { ChevronDown, ChevronRight } from '../icons.js'
import { KIND, LINK, OUTCOME, linkStyle } from './model.js'

export default function Legend({ hidden, onToggle, view }) {
  const [open, setOpen] = useState(() => { try { return localStorage.getItem('red.legend') !== 'closed' } catch { return true } })
  const flip = () => { setOpen(!open); try { localStorage.setItem('red.legend', open ? 'closed' : 'open') } catch { /* no storage */ } }
  return (
    <div className={`rg-legend${open ? ' open' : ''}`}>
      <button type="button" className="rg-legend-head" aria-expanded={open} onClick={flip}>
        {open ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />} Leyenda
      </button>
      {open && (
        <div className="rg-legend-body">
          <ul aria-label="Tipos de nodo: pulsa uno para ocultarlo o mostrarlo">
            {Object.entries(KIND).map(([k, v]) => (
              <li key={k}>
                <button type="button" className="rg-kind" aria-pressed={!hidden.has(k)} aria-label={`Mostrar ${v.plural.toLowerCase()}`}
                  title={hidden.has(k) ? `Mostrar ${v.plural.toLowerCase()}` : `Ocultar ${v.plural.toLowerCase()}`} onClick={() => onToggle(k)}>
                  <Glyph kind={k} />{v.plural}
                </button>
              </li>
            ))}
            <li className="rg-legend-note"><Glyph kind="more" />Lo que falta por mostrar: púlsalo para desplegarlo</li>
          </ul>
          <ul aria-label="Tipos de enlace">
            {view === 'orgs' && <li><Line style={linkStyle({ rel: 'DEALT', won: 1, contracts: 12 })} />Trataron: más grueso cuantos más contratos, verde si ganó alguno</li>}
            <li><Line style={OUTCOME.won} />Ganó</li>
            <li><Line style={OUTCOME.lost} />Licitó sin ganar</li>
            <li><Line style={LINK} />Órgano y contrato, contrato y lote</li>
          </ul>
        </div>
      )}
    </div>
  )
}

// The canvas's shapes, small: circles, the contract's diamond, the "+N" capsule.
export function Glyph({ kind }) {
  if (kind === 'more') {
    return (
      <svg className="glyph glyph-more" viewBox="0 0 22 14" aria-hidden="true">
        <rect x="1" y="2" width="20" height="10" rx="5" fill="#fff" stroke="#64748b" strokeDasharray="2.5 1.5" />
        <text x="11" y="10" textAnchor="middle" fontSize="7" fontWeight="700" fill="#64748b">+N</text>
      </svg>
    )
  }
  const { color, shape } = KIND[kind]
  return (
    <svg className="glyph" viewBox="0 0 16 16" aria-hidden="true">
      {shape === 'diamond' ? <path d="M8 3 13 8 8 13 3 8Z" fill={color} /> : <circle cx="8" cy="8" r={kind === 'lot' ? 4 : 6} fill={color} />}
    </svg>
  )
}

export function Line({ style }) {
  return (
    <svg className="line" viewBox="0 0 28 8" aria-hidden="true">
      <line x1="1" y1="4" x2="27" y2="4" stroke={style.color} strokeWidth={style.width} strokeDasharray={style.dash?.join(' ')} />
    </svg>
  )
}
