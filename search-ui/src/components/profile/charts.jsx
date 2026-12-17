// search-ui/src/components/profile/charts.jsx — the profile pages' charts: a ranked list with bars (who it
// awards to, whom it works for), share rows (how it awards) and the CPV sunburst (what it buys or sells).
// Every one shows importe or número de contratos, as its card's switch says (`mode`: 'eur' | 'n').
import { useEffect, useMemo, useRef, useState } from 'react'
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

// The rings: divisions (2 digits), groups (3), classes (4) and 5-digit codes. Only the 5-digit leaves carry a
// size (`data.leaves`); each ring above sums its children, so a parent's arc is exactly its children's.
const DIGITS = [2, 3, 4, 5]
const C = 120, HOLE = 40, OUT = 118
const TAU = 2 * Math.PI

/** The tree of `leaves` by prefix, sized by `mode`, siblings largest first, laid out as a partition:
 *  x0/x1 the share of the circle (0–1), depth 1–4. */
function cpvTree(leaves, mode) {
  const root = { code: '', depth: 0, n: 0, eur: 0, children: new Map() }
  for (const l of leaves || []) {
    let node = root
    root.n += l.n; root.eur += l.eur
    for (const [i, k] of DIGITS.entries()) {
      const code = l.code.slice(0, k)
      let c = node.children.get(code)
      if (!c) node.children.set(code, (c = { code, depth: i + 1, n: 0, eur: 0, children: new Map(), parent: node }))
      c.n += l.n; c.eur += l.eur
      node = c
    }
  }
  const all = []
  const lay = (node, x0, x1) => {
    node.x0 = x0; node.x1 = x1
    all.push(node)
    const kids = [...node.children.values()].filter((c) => c[mode] > 0)
      .sort((a, b) => b[mode] - a[mode] || a.code.localeCompare(b.code))
    node.kids = kids
    const sum = kids.reduce((s, c) => s + c[mode], 0)
    let a = x0
    for (const c of kids) { const b = a + ((x1 - x0) * c[mode]) / sum; lay(c, a, b); a = b }
  }
  lay(root, 0, 1)
  return { root, all, byCode: new Map(all.map((d) => [d.code, d])) }
}

const P = (r, a) => `${(C + r * Math.sin(a)).toFixed(2)} ${(C - r * Math.cos(a)).toFixed(2)}`
function arc(r0, r1, a0, a1) {
  const b = Math.min(a1, a0 + TAU - 1e-4)          // a full circle as an almost-full one
  const l = b - a0 > Math.PI ? 1 : 0
  return `M ${P(r1, a0)} A ${r1} ${r1} 0 ${l} 1 ${P(r1, b)} L ${P(r0, b)} A ${r0} ${r0} 0 ${l} 0 ${P(r0, a0)} Z`
}
const clamp01 = (x) => Math.max(0, Math.min(1, x))
const easeOut = (t) => 1 - Math.pow(1 - t, 3)

/** The focus as a window {x0, x1, depth}, tweened when it changes (snappy, ~380 ms). */
function useTweened(target) {
  const [w, setW] = useState(target)
  const cur = useRef(target)
  useEffect(() => {
    const from = cur.current
    if (from.x0 === target.x0 && from.x1 === target.x1 && from.depth === target.depth) return
    if (typeof requestAnimationFrame === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      cur.current = target; setW(target); return
    }
    let raf, t0
    const step = (now) => {
      t0 ??= now
      const k = easeOut(Math.min(1, (now - t0) / 380))
      const v = { x0: from.x0 + (target.x0 - from.x0) * k, x1: from.x1 + (target.x1 - from.x1) * k, depth: from.depth + (target.depth - from.depth) * k }
      cur.current = v; setW(v)
      if (k < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [target.x0, target.x1, target.depth])
  return w
}

/**
 * The CPV sunburst: divisions inside, then groups, classes and 5-digit codes, sized by `mode`. Clicking a
 * sector zooms into it (it becomes the centre, its descendants fill the rings); the centre, the trail above
 * and Esc go back up. A contract with several CPVs counts in each code it touches, so the sectors may add
 * up to more than the total in the centre, which counts each contract once (`data.total`). Colour names
 * the division (`colors`), lighter outwards. `note(d)`: an extra word per division in the legend.
 */
export function Sunburst({ data, mode, colors, totalLabel, note }) {
  const [focusCode, setFocus] = useState('')
  const [hover, setHover] = useState(null)
  // An older payload without leaves: its 3-digit groups stand in for them.
  const leaves = data.leaves || (data.divisions || []).flatMap((d) => d.groups.map((g) => ({ ...g, code: g.code.padEnd(5, '0') })))
  const tree = useMemo(() => cpvTree(leaves, mode), [data, mode])
  const focus = tree.byCode.get(focusCode) || tree.root
  const w = useTweened({ x0: focus.x0, x1: focus.x1, depth: focus.depth })
  const divNote = useMemo(() => new Map((data.divisions || []).map((d) => [d.code, d])), [data.divisions])
  if (!tree.root.kids.length) return <p className="muted small">Sin códigos CPV en sus contratos.</p>

  const span = w.x1 - w.x0 || 1
  const ringW = (OUT - HOLE) / Math.max(1, DIGITS.length - w.depth)
  const colorOf = (d) => {
    const base = colors[d.code.slice(0, 2)] || OTHER
    if (d.depth <= 1) return base
    const i = d.parent.kids.indexOf(d)
    return tint(base, 0.14 * (d.depth - 1) + (i % 2 ? 0.26 : 0))   // siblings alternate, clearly
  }
  const arcs = []
  for (const d of tree.all) {
    if (!d.depth) continue
    const r0 = HOLE + (d.depth - w.depth - 1) * ringW, r1 = r0 + ringW
    if (r1 <= HOLE + 0.5) continue
    const a0 = clamp01((d.x0 - w.x0) / span) * TAU, a1 = clamp01((d.x1 - w.x0) / span) * TAU
    if (a1 - a0 < 0.002) continue
    arcs.push({ d, path: arc(Math.max(HOLE, r0), r1 - 0.5, a0, a1) })
  }
  const hovered = hover && arcs.find((x) => x.d === hover)
  const isRoot = focus === tree.root
  const shown = hover || (isRoot ? null : focus)
  const zoom = (d) => setFocus(d && d.kids?.length ? d.code : d?.code === focusCode ? (d.parent?.code ?? '') : focusCode)
  const up = () => setFocus(focus.parent?.code ?? '')
  const trail = []
  for (let d = focus; d && d.depth; d = d.parent) trail.unshift(d)
  const name = (d) => sectorName(d.code)

  return (
    <div className="pf-sun" onKeyDown={(e) => { if (e.key === 'Escape' && !isRoot) { e.stopPropagation(); up() } }}>
      <div className="pf-sun-chart">
        <svg viewBox="0 0 240 240" role="img" aria-label={`Sectores CPV por ${mode === 'eur' ? 'importe' : 'número de contratos'}`}>
          {arcs.map(({ d, path }) => (
            <path key={d.code} d={path} fill={colorOf(d)} stroke="#fff" strokeWidth="1"
              onMouseEnter={() => setHover(d)} onMouseLeave={() => setHover(null)}
              onClick={() => (d.kids.length ? setFocus(d.code) : null)} style={{ cursor: d.kids.length ? 'pointer' : 'default' }}>
              <title>{`${d.code} · ${name(d)}: ${nf(d.n)} contratos · ${money(d.eur) || '0 €'}`}</title>
            </path>
          ))}
          {hovered && <path d={hovered.path} fill="none" stroke="var(--ink)" strokeWidth="2" pointerEvents="none" />}
          <circle cx={C} cy={C} r={HOLE - 1} className={isRoot ? 'pf-sun-hole' : 'pf-sun-hole back'}
            onClick={isRoot ? undefined : up}>
            {!isRoot && <title>Volver</title>}
          </circle>
          <foreignObject x={C - HOLE + 4} y={C - HOLE + 4} width={2 * (HOLE - 4)} height={2 * (HOLE - 4)} pointerEvents="none">
            <div className="pf-sun-centre">
              {!isRoot && !hover && <span className="pf-sun-up" aria-hidden="true">↑</span>}
              <b>{fmtValue(mode, shown ? shown[mode] : data.total[mode], '')}</b>
              <span>{shown ? `${shown.code} · ${name(shown)}` : totalLabel(mode)}</span>
            </div>
          </foreignObject>
        </svg>
      </div>
      <div className="pf-legend">
        <nav className="pf-sun-trail" aria-label="Nivel CPV">
          <button type="button" className="linkish" disabled={isRoot} onClick={() => setFocus('')}>Todos</button>
          {trail.map((d) => (
            <span key={d.code}> › <button type="button" className="linkish" disabled={d === focus} onClick={() => setFocus(d.code)} title={name(d)}>{d.code}</button></span>
          ))}
        </nav>
        {!isRoot && (
          <button type="button" className="pf-leg on" onClick={up}>
            <i style={{ background: colorOf(focus) }} /><span title={name(focus)}>← {focus.code} · {name(focus)}</span>
            <b>{fmtValue(mode, focus[mode])}</b>
          </button>
        )}
        <div className="pf-legend-list">
          {focus.kids.map((d) => {
            const extra = d.depth === 1 && divNote.get(d.code) ? note?.(divNote.get(d.code)) : null
            return (
              <button key={d.code} type="button" className={`pf-leg${hover === d ? ' on' : ''}`} onClick={() => zoom(d)}
                onMouseEnter={() => setHover(d)} onMouseLeave={() => setHover(null)}
                aria-label={`${name(d)}: ${fmtValue(mode, d[mode])}`}>
                <i style={{ background: colorOf(d) }} /><span title={name(d)}>{d.code} · {name(d)}</span>
                <b>{fmtValue(mode, d[mode])}{extra && <small> · {extra}</small>}</b>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
