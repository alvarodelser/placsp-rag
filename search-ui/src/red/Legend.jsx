// search-ui/src/red/Legend.jsx — the network's menu, floating in a corner of the canvas and folding away
// (remembered in localStorage): what to draw (contracts, organizations only, or the registers' structure), then what each mark means.
// Only the kinds of node on the map are listed (and those hidden); each is also a switch: pressing it hides
// that kind on the map and in the panel's lists, and pressing it again brings it back. Links carry no
// colour, only weight and stroke; the organizations view's DEALT link is explained only while it is on, and
// the structure view's links (depends on, same entity, same NIF) replace the contract ones while it is.
import { useState } from 'react'
import { ChevronDown, ChevronRight } from '../icons.js'
import { KIND, LINK, OUTCOME, STRUCTURE, linkStyle } from './model.js'

export default function Legend({ hidden, onToggle, view, onView, counts = {} }) {
  const [open, setOpen] = useState(() => { try { return localStorage.getItem('red.legend') !== 'closed' } catch { return true } })
  const flip = () => { setOpen(!open); try { localStorage.setItem('red.legend', open ? 'closed' : 'open') } catch { /* no storage */ } }
  const kinds = Object.entries(KIND).filter(([k]) => counts[k] || hidden.has(k))
  return (
    <div className={`rg-legend${open ? ' open' : ''}`}>
      <button type="button" className="rg-legend-head" aria-expanded={open} onClick={flip}>
        {open ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />} Vista y leyenda
      </button>
      {open && (
        <div className="rg-legend-body">
          {onView && (
            <div className="rg-view" role="group" aria-label="Qué dibujar">
              <button type="button" aria-pressed={view === 'contracts'} onClick={() => onView('contracts')}>Contratos</button>
              <button type="button" aria-pressed={view === 'orgs'} onClick={() => onView('orgs')}>Solo organizaciones</button>
              <button type="button" aria-pressed={view === 'structure'} onClick={() => onView('structure')}
                title="De quién depende cada órgano y quién es quién en los registros públicos (DIR3, INVENTE)">Estructura</button>
            </div>
          )}
          {kinds.length > 0 && (
            <ul aria-label="Tipos de nodo: pulsa uno para ocultarlo o mostrarlo">
              {kinds.map(([k, v]) => (
                <li key={k}>
                  <button type="button" className="rg-kind" aria-pressed={!hidden.has(k)} aria-label={`Mostrar ${v.plural.toLowerCase()}`}
                    title={hidden.has(k) ? `Mostrar ${v.plural.toLowerCase()}` : `Ocultar ${v.plural.toLowerCase()}`} onClick={() => onToggle(k)}>
                    <Glyph kind={k} />{v.plural}{counts[k] ? <span className="n">{counts[k]}</span> : null}
                  </button>
                </li>
              ))}
              <li className="rg-legend-note"><Glyph kind="more" />Lo que falta: púlsalo para verlo</li>
            </ul>
          )}
          <ul aria-label="Tipos de enlace">
            {view === 'orgs' && <li><Line style={linkStyle({ rel: 'DEALT', won: 1, contracts: 12 })} />Trataron: más grueso cuantos más contratos</li>}
            {view === 'orgs' && <li><Line style={linkStyle({ rel: 'DEALT', won: 0, contracts: 1 })} />Trataron sin ganar ninguno</li>}
            {view === 'structure' ? Object.entries(STRUCTURE).map(([k, v]) => <li key={k}><Line style={v} />{v.es}</li>) : <>
              <li><Line style={OUTCOME.won} />Ganó</li>
              <li><Line style={OUTCOME.lost} />Licitó sin ganar</li>
              <li><Line style={LINK} />Órgano y contrato, contrato y lote</li>
            </>}
            {view === 'structure' && <li className="rg-legend-note">Fuente: DIR3 e INVENTE</li>}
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
        <rect x="1" y="2" width="20" height="10" rx="5" fill="#f3f4f6" stroke="#64748b" strokeDasharray="2.5 1.5" />
        <text x="11" y="10" textAnchor="middle" fontSize="7" fontWeight="700" fill="#64748b">+N</text>
      </svg>
    )
  }
  const { color, shape } = KIND[kind]
  return (
    <svg className="glyph" viewBox="0 0 16 16" aria-hidden="true">
      {shape === 'diamond' ? <path d={kind === 'lot' ? 'M8 4.5 11.5 8 8 11.5 4.5 8Z' : 'M8 3 13 8 8 13 3 8Z'} fill={color} /> : <circle cx="8" cy="8" r="6" fill={color} />}
    </svg>
  )
}

export function Line({ style }) {
  return (
    <svg className="line" viewBox="0 0 28 8" aria-hidden="true">
      <line x1="1" y1="4" x2={style.arrow ? 22 : 27} y2="4" stroke={style.color} strokeWidth={style.width} strokeDasharray={style.dash?.join(' ')} />
      {style.arrow && <path d="M27 4 21 1 21 7Z" fill={style.color} />}
    </svg>
  )
}
