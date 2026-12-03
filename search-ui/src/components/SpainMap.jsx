import { useMemo, useState } from 'react'
import { geoMercator, geoPath, geoCentroid } from 'd3-geo'
import nuts2 from '../geo/spain-nuts2.json'
import nuts3 from '../geo/spain-nuts3.json'
import { aggregateByLevel } from '../geo/nuts.js'
import { X } from '../icons.js'

const W = 460, H = 360
const PAD = 8 // keeps the Ceuta/Melilla dots inside the viewBox
// Canary Islands are drawn at mainland scale in an inset in the empty sea
// south of Valencia/Murcia, not at their real position off Morocco.
const INSET = { x0: 282, y0: 282, x1: W - 4, y1: H - 4 }
const DOT_R = 6

const isCanary = (f) => f.id.startsWith('ES7')
const isCity = (f) => f.id.startsWith('ES63') || f.id.startsWith('ES64') // Ceuta, Melilla

function shade(n, max) {
  if (!n) return 'var(--bg)'
  const t = Math.min(1, Math.log(n + 1) / Math.log(max + 1))
  const steps = ['#eef2f7', '#cfe0f3', '#9cc1e8', '#5b94d6', '#2f6fc0']
  return steps[Math.min(steps.length - 1, Math.floor(t * steps.length))]
}

function fmtCount(n) {
  if (!n) return null
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`
  return String(n)
}

export default function SpainMap({ value, counts, onChange }) {
  const [level, setLevel] = useState(2)
  const fc = level === 2 ? nuts2 : nuts3
  const byLevel = useMemo(() => aggregateByLevel(counts || {}, level), [counts, level])
  const max = Math.max(1, ...Object.values(byLevel))

  const { pathOf, centroids } = useMemo(() => {
    const mainland = { type: 'FeatureCollection', features: fc.features.filter((f) => !isCanary(f)) }
    const canary = { type: 'FeatureCollection', features: fc.features.filter(isCanary) }
    const mainProj = geoMercator().fitExtent([[PAD, PAD], [W - PAD, H - PAD]], mainland)

    // Same scale as the mainland, translated so the islands sit centred in the inset
    const canProj = geoMercator().scale(mainProj.scale()).translate([0, 0])
    const [[bx0, by0], [bx1, by1]] = geoPath(canProj).bounds(canary)
    canProj.translate([
      (INSET.x0 + INSET.x1) / 2 - (bx0 + bx1) / 2,
      (INSET.y0 + INSET.y1) / 2 - (by0 + by1) / 2,
    ])

    const mainPath = geoPath(mainProj)
    const canPath = geoPath(canProj)
    const projOf = (f) => (isCanary(f) ? canProj : mainProj)
    const centroids = {}
    fc.features.forEach((f) => {
      centroids[f.id] = projOf(f)(geoCentroid(f))
    })
    return { pathOf: (f) => (isCanary(f) ? canPath : mainPath)(f), centroids }
  }, [fc])

  const toggle = (id) =>
    onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id])

  // At province level only label regions with enough count to be legible
  const labelThreshold = level === 3 ? max * 0.08 : 0
  const labelSize = level === 3 ? 7 : 9

  return (
    <div className="spain-map">
      <div className="sm-toggle">
        <button type="button" className={level === 2 ? 'on' : ''} onClick={() => setLevel(2)}>Comunidades</button>
        <button type="button" className={level === 3 ? 'on' : ''} onClick={() => setLevel(3)}>Provincias</button>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="sm-svg">
        <rect
          className="sm-inset"
          x={INSET.x0} y={INSET.y0}
          width={INSET.x1 - INSET.x0} height={INSET.y1 - INSET.y0}
          rx={6}
        />
        {fc.features.map((f) => {
          const n = byLevel[f.id]
          const c = centroids[f.id]
          const label = fmtCount(n)
          const city = isCity(f)
          const d = city ? null : pathOf(f)
          if (!city && !d) return null
          if (city && !c) return null
          const regionProps = {
            className: `sm-region${city ? ' sm-city' : ''}${value.includes(f.id) ? ' sel' : ''}`,
            fill: shade(n, max),
            onClick: () => toggle(f.id),
          }
          const title = <title>{f.properties.name} · {n || 0} contratos</title>
          return (
            <g key={f.id}>
              {city
                ? <circle cx={c[0]} cy={c[1]} r={DOT_R} {...regionProps}>{title}</circle>
                : <path d={d} {...regionProps}>{title}</path>}
              {label && c && n > labelThreshold && (
                <text
                  x={city ? c[0] + DOT_R + 3 : c[0]} y={c[1]}
                  textAnchor={city ? 'start' : 'middle'} dominantBaseline="middle"
                  className="sm-region-label"
                  style={{ pointerEvents: 'none', fontSize: labelSize, fill: !city && n > max * 0.5 ? '#fff' : '#334155', fontWeight: 700 }}
                >
                  {label}
                </text>
              )}
            </g>
          )
        })}
      </svg>
      <div className="sm-list">
        {value.map((id) => {
          const f = fc.features.find((x) => x.id === id)
          return (
            <span className="chip" key={id}>{f ? f.properties.name : id}
              <button type="button" aria-label="Quitar" onClick={() => toggle(id)}><X size={12} /></button>
            </span>
          )
        })}
      </div>
    </div>
  )
}
