// search-ui/src/components/profile/charts.jsx — the profile pages' charts: a ranked list with bars (who it
// awards to, whom it works for), share rows (how it awards) and the CPV sunburst (what it buys or sells).
// Every one shows importe or número de contratos, as its card's switch says (`mode`: 'eur' | 'n').
import { useState } from 'react'
import { money } from '../../format.js'
import { cpvLabel } from '../tender/codes.jsx'
import { profileHref } from './route.js'

// 48,2 M€, 640 k€, 950 €: short enough for a tile or a bar's end; the exact figure on hover.
export function eurShort(v) {
  const x = Number(v) || 0
  if (Math.abs(x) >= 1e6) return `${(x / 1e6).toLocaleString('es-ES', { maximumFractionDigits: 1 })} M€`
  if (Math.abs(x) >= 1e4) return `${Math.round(x / 1e3).toLocaleString('es-ES')} k€`
  return money(x) || '0 €'
}
export const nf = (n) => Number(n || 0).toLocaleString('es-ES')
export const pct = (x) => `${Math.round((x || 0) * 100)} %`
export const MODES = [['eur', 'Importe'], ['n', 'Nº contratos']]
export const fmtValue = (mode, v, unit = 'contr.') => (mode === 'eur' ? eurShort(v) : `${nf(v)} ${unit}`)

/**
 * Counterparts ranked by `mode`, each with a bar to the largest: rank, name (its own page), value.
 * `rows`: [{id, name, n, eur}]; `kind`: what they are (company | authority), which sets the tint.
 */
export function RankList({ rows, mode, kind }) {
  const sorted = [...rows].sort((a, b) => (b[mode] - a[mode]) || (b.n - a.n))
  const max = sorted[0]?.[mode] || 1
  return (
    <ol className={`pf-rank pf-${kind}`}>
      {sorted.map((r, i) => (
        <li key={r.id}>
          <span className="pf-rank-i">{i + 1}</span>
          <a className="pf-rank-name" href={profileHref(kind, r.id)} title={r.name}>{r.name}</a>
          <span className="pf-rank-v" title={`${nf(r.n)} contratos · ${money(r.eur) || '0 €'}`}>{fmtValue(mode, r[mode])}</span>
          <span className="pf-bar" aria-hidden="true"><i style={{ width: `${Math.max(1, (r[mode] / max) * 100)}%` }} /></span>
        </li>
      ))}
    </ol>
  )
}

/** Parts of one whole, one row each: label, bar, share. `rows`: [{key, label, share, title?}]. */
export function ShareRows({ rows }) {
  return (
    <ul className="pf-share">
      {rows.map((r) => (
        <li key={r.key} title={r.title}>
          <span className="pf-share-l">{r.label}</span>
          <span className="pf-bar" aria-hidden="true"><i style={{ width: `${Math.max(0.5, r.share * 100)}%` }} /></span>
          <span className="pf-share-v">{pct(r.share)}</span>
        </li>
      ))}
    </ul>
  )
}

// ── Sunburst ────────────────────────────────────────────────────────────────
// Colour names the sector, never its size: the largest divisions (by contracts, so switching to importe
// does not repaint them) take the categorical slots in order; the rest share one grey, as «Otros». The
// outer ring is each division's groups, in lighter steps of its hue.
export const SLOTS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2']
export const OTHER = '#9aa3b2'

export function divisionColors(divisions) {
  const byN = [...divisions].sort((a, b) => (b.n - a.n) || (b.eur - a.eur) || a.code.localeCompare(b.code))
  return Object.fromEntries(byN.map((d, i) => [d.code, SLOTS[i] || OTHER]))
}

function tint(hex, t) {   // toward white by t (0–1)
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  return `#${c.map((x) => Math.round(x + (255 - x) * t).toString(16).padStart(2, '0')).join('')}`
}

export const sectorName = (code) => cpvLabel(String(code).padEnd(8, '0')) || `CPV ${code}`

const C = 120
const P = (r, a) => `${(C + r * Math.sin(a)).toFixed(2)} ${(C - r * Math.cos(a)).toFixed(2)}`
function arc(r0, r1, a0, a1) {
  const b = Math.min(a1, a0 + 2 * Math.PI - 1e-4)          // a full circle as an almost-full one
  const l = b - a0 > Math.PI ? 1 : 0
  return `M ${P(r1, a0)} A ${r1} ${r1} 0 ${l} 1 ${P(r1, b)} L ${P(r0, b)} A ${r0} ${r0} 0 ${l} 0 ${P(r0, a0)} Z`
}

/**
 * The CPV sunburst: divisions inside, their groups outside, sized by `mode`. A contract with several CPVs
 * counts in each sector it touches, so the sectors share out the circle by their own sums, while the centre
 * shows the total that counts each contract once (`data.total`). Pointing at a sector names it in the
 * centre; clicking a division (here or in the legend) lists its groups. `note(d)`: an extra word per
 * division in the legend (the company's success there).
 */
export function Sunburst({ data, mode, colors, totalLabel, note }) {
  const [sel, setSel] = useState(null)
  const [hover, setHover] = useState(null)
  const v = (x) => x[mode] || 0
  // Largest first by what is shown; the colours stay with each sector (`colors`).
  const divs = [...(data.divisions || [])].sort((a, b) => v(b) - v(a) || a.code.localeCompare(b.code))
    .map((d) => ({ ...d, groups: [...d.groups].sort((a, b) => v(b) - v(a) || a.code.localeCompare(b.code)) }))
  if (!divs.length) return <p className="muted small">Sin códigos CPV en sus contratos.</p>
  const sum = divs.reduce((a, d) => a + v(d), 0) || 1
  const arcs = []
  let a = 0
  for (const d of divs) {
    const a1 = a + (v(d) / sum) * 2 * Math.PI
    const color = colors[d.code] || OTHER
    const dim = sel && sel !== d.code
    const info = { code: d.code, name: sectorName(d.code), n: d.n, eur: d.eur }
    arcs.push({ key: d.code, d: arc(52, 86, a, a1), fill: color, dim, info, div: d.code })
    const gsum = d.groups.reduce((s, g) => s + v(g), 0) || 1
    let b = a
    d.groups.forEach((g, i) => {
      const e = b + (v(g) / gsum) * (a1 - a)
      arcs.push({ key: `${d.code}-${g.code}`, d: arc(88, 116, b, e), fill: tint(color, i % 2 ? 0.55 : 0.32), dim,
        info: { code: g.code, name: sectorName(g.code), n: g.n, eur: g.eur }, div: d.code })
      b = e
    })
    a = a1
  }
  const selD = sel && divs.find((d) => d.code === sel)
  const centre = hover || (selD ? { name: sectorName(selD.code), n: selD.n, eur: selD.eur } : null)
  const legend = selD
    ? selD.groups.map((g) => ({ key: g.code, code: g.code, n: g.n, eur: g.eur, fill: tint(colors[selD.code] || OTHER, 0.32) }))
    : divs.map((d) => ({ key: d.code, code: d.code, n: d.n, eur: d.eur, fill: colors[d.code] || OTHER, div: d }))
  return (
    <div className="pf-sun">
      <svg viewBox="0 0 240 240" role="img" aria-label={`Sectores CPV por ${mode === 'eur' ? 'importe' : 'número de contratos'}`}>
        {arcs.map((x) => (
          <path key={x.key} d={x.d} fill={x.fill} opacity={x.dim ? 0.25 : 1} stroke="#fff" strokeWidth="2"
            onMouseEnter={() => setHover(x.info)} onMouseLeave={() => setHover(null)}
            onClick={() => setSel(sel === x.div ? null : x.div)} style={{ cursor: 'pointer' }}>
            <title>{`${x.info.code} · ${x.info.name}: ${nf(x.info.n)} contratos · ${money(x.info.eur) || '0 €'}`}</title>
          </path>
        ))}
        <text x={C} y={centre ? 112 : 117} textAnchor="middle" className="pf-sun-big">
          {fmtValue(mode, centre ? centre[mode] : data.total[mode], '')}
        </text>
        <text x={C} y={centre ? 128 : 134} textAnchor="middle" className="pf-sun-sub">
          {centre ? (centre.name.length > 22 ? `${centre.name.slice(0, 21)}…` : centre.name) : totalLabel(mode)}
        </text>
        {centre && <text x={C} y={142} textAnchor="middle" className="pf-sun-sub">{mode === 'eur' ? `${nf(centre.n)} contratos` : eurShort(centre.eur)}</text>}
      </svg>
      <div className="pf-legend">
        {selD && (
          <button type="button" className="pf-leg on" onClick={() => setSel(null)}>
            <i style={{ background: colors[selD.code] || OTHER }} /><span>← {selD.code} · {sectorName(selD.code)}</span>
            <b>{fmtValue(mode, selD[mode])}</b>
          </button>
        )}
        <div className="pf-legend-list">
          {legend.map((l) => (
            <button key={l.key} type="button" className="pf-leg" onClick={() => l.div && setSel(l.code)}
              onMouseEnter={() => setHover({ code: l.code, name: sectorName(l.code), n: l.n, eur: l.eur })} onMouseLeave={() => setHover(null)}
              aria-label={`${sectorName(l.code)}: ${fmtValue(mode, l[mode])}`}>
              <i style={{ background: l.fill }} /><span title={sectorName(l.code)}>{l.code} · {sectorName(l.code)}</span>
              <b>{fmtValue(mode, l[mode])}{l.div && note?.(l.div) && <small> · {note(l.div)}</small>}</b>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
