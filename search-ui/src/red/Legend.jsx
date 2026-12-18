// search-ui/src/red/Legend.jsx — the network's modes and legend, floating in the canvas's top left corner.
// The modes are always in sight, a segmented control:
//   Todo            órganos, contratos, lotes and empresas: who tendered what and who won it
//   Organizaciones  órganos and empresas only: what they did together, and from the public registers
//                   (DIR3, INVENTE) who depends on whom and who is who
// Beside them, «Leyenda» opens the legend below (folded at first): one line on the mode, the kinds of node on
// the map (each a switch that hides or shows that kind), and the links of that mode. In «Todo» every link
// looks alike and only a bid is dashed; the views of organizations have their own vocabulary (model.js
// ORG_LINKS). `compact`: no modes, no switches, a card that folds (the profile pages' «Red cercana»).
import { useState } from 'react'
import { ChevronDown, ChevronUp, FileText, Building2, Layers } from '../icons.js'
import { KIND, LINK, ORG_LINKS, OUTCOME, VIEW_LINKS } from './model.js'

export const VIEWS = [
  ['contracts', 'Todo', 'Órganos, contratos y empresas: quién licitó qué y quién lo ganó.', FileText],
  ['orgs', 'Organizaciones', 'Órganos y empresas: qué contratos comparten y, según DIR3 e INVENTE, quién depende de quién.', Building2],
]

export default function Legend({ hidden = new Set(), onToggle, view = 'contracts', onView, counts = {}, compact = false }) {
  const [open, setOpen] = useState(false)
  const kinds = Object.entries(KIND).filter(([k]) => counts[k] || hidden.has(k))
  const guide = VIEWS.find(([k]) => k === (view === 'structure' ? 'orgs' : view))?.[2]
  const links = view === 'contracts'
    ? [[LINK, 'Relación: licitó, ganó, lote de…'], [OUTCOME.lost, 'Licitó sin ganar']]
    : VIEW_LINKS[view].map((k) => [ORG_LINKS[k], ORG_LINKS[k].es])
  const body = (
    <div className="rg-legend-body">
      {guide && !compact && <p className="rg-guide">{guide}</p>}
      {kinds.length > 0 && (
        <ul className="rg-kinds" aria-label={onToggle ? 'Tipos de nodo: pulsa uno para ocultarlo o mostrarlo' : 'Tipos de nodo'}>
          {kinds.map(([k, v]) => (
            <li key={k}>
              {onToggle ? (
                <button type="button" className="rg-kind" aria-pressed={!hidden.has(k)} aria-label={`Mostrar ${v.plural.toLowerCase()}`}
                  title={hidden.has(k) ? `Mostrar ${v.plural.toLowerCase()}` : `Ocultar ${v.plural.toLowerCase()}`} onClick={() => onToggle(k)}>
                  <Glyph kind={k} />{v.plural}{counts[k] ? <span className="n">{counts[k]}</span> : null}
                </button>
              ) : <span className="rg-kind"><Glyph kind={k} />{v.plural}</span>}
            </li>
          ))}
          {counts.public > 0 && <li><span className="rg-kind"><PublicGlyph />Entidad pública que también gana contratos (arco verde)</span></li>}
        </ul>
      )}
      <ul className="rg-links" aria-label="Tipos de enlace">
        {links.map(([style, text]) => <li key={text}><Line style={style} />{text}</li>)}
      </ul>
      <p className="rg-legend-hint">Pasa el ratón por un enlace para ver qué es{kinds.length && !compact ? ' · «+N»: lo que falta, púlsalo' : ''}</p>
    </div>
  )
  if (compact || !onView) {
    return (
      <div className={`rg-legend${open ? ' open' : ''}${compact ? ' compact' : ''}`}>
        <div className="rg-legend-top">
          <span className="rg-legend-title">Leyenda</span>
          <button type="button" className="rg-legend-fold" aria-expanded={open} onClick={() => setOpen(!open)}
            aria-label={open ? 'Plegar la leyenda' : 'Desplegar la leyenda'} title={open ? 'Plegar' : 'Desplegar'}>
            {open ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
          </button>
        </div>
        {open && body}
      </div>
    )
  }
  return (
    <div className="rg-legend-wrap">
      <div className="rg-legend-bar">
        <div className="rg-ltabs" role="tablist" aria-label="Qué dibujar">
          {VIEWS.map(([k, l, title, Icon]) => (
            <button key={k} type="button" role="tab" aria-selected={view === k || (k === 'orgs' && view === 'structure')} title={title}
              onClick={() => onView(k)}><Icon size={14} aria-hidden="true" />{l}</button>
          ))}
        </div>
        <button type="button" className={`rg-legend-head${open ? ' on' : ''}`} aria-expanded={open} aria-controls="rg-legend"
          onClick={() => setOpen(!open)} title={open ? 'Ocultar la leyenda' : 'Mostrar la leyenda'}>
          <Layers size={14} aria-hidden="true" /> Leyenda
        </button>
      </div>
      {open && <div id="rg-legend" className="rg-legend open">{body}</div>}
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

// A public body that also wins: one blue dot, a green arc on its rim where its wins come in.
export function PublicGlyph() {
  return (
    <svg className="glyph" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="5" fill={KIND.authority.color} />
      <path d="M12.6 4.2A6.6 6.6 0 0 1 12.6 11.8" fill="none" stroke={KIND.company.color} strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

export function Line({ style }) {
  if (style.drop) {
    return (
      <svg className="line" viewBox="0 0 28 8" aria-hidden="true">
        <path d="M1 0.8 L24.5 3.3 A0.8 0.8 0 0 1 24.5 4.7 L1 7.2 A3.2 3.2 0 0 1 1 0.8Z" fill={style.color} opacity="0.85" />
        <circle cx="27" cy="4" r="0" />
      </svg>
    )
  }
  const x2 = style.arrow ? 22 : 27, dash = style.dash?.join(' ')
  return (
    <svg className="line" viewBox="0 0 28 8" aria-hidden="true">
      {style.double ? <>
        <line x1="1" y1="2.4" x2={x2} y2="2.4" stroke={style.color} strokeWidth={style.width} strokeDasharray={dash} />
        <line x1="1" y1="5.6" x2={x2} y2="5.6" stroke={style.color} strokeWidth={style.width} strokeDasharray={dash} />
      </> : <line x1="1" y1="4" x2={x2} y2="4" stroke={style.color} strokeWidth={Math.min(style.width, 3.2)} strokeDasharray={dash} />}
      {style.arrow && <path d="M27 4 21 1 21 7Z" fill={style.color} />}
    </svg>
  )
}
