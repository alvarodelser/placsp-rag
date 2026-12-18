// search-ui/src/components/profile/orgchart.jsx — «Jerarquía» drawn as a small org chart: the órgano it
// depends on on top, this órgano under it, its dependents in two columns hanging from a spine. Boxes sit
// where the layout puts them (nothing floats), joined by right-angle lines; each box can be dragged, and the
// background pans everything. The lines follow, still at right angles. «Recolocar» springs them back.
// With «Sumar» on, a dashed frame holds this órgano and its dependents: what the figures add up.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { RotateCcw } from '../../icons.js'
import { nf } from './charts.jsx'
import { profileHref } from './route.js'

const PAD = 12, NODE_H = 60, ROW_GAP = 10, LEVEL_GAP = 26, SPINE = 32, MAX_W = 300
export const CHART_KIDS = 6

/**
 * Where each box goes at `width`: {nodes: [{key, role: up | self | kid, x, y, w, h, …}], height}.
 * `parent` ({id, name}) or null, `self` ({name}), `kids` ([{id, name, contracts}]).
 */
export function chartLayout(width, parent, self, kids) {
  const W = Math.max(width, 240)
  const w = Math.min(W - 2 * PAD, MAX_W)
  const cx = (W - w) / 2
  const nodes = []
  let y = PAD
  if (parent) {
    nodes.push({ key: 'up', role: 'up', ...parent, x: cx, y, w, h: NODE_H })
    y += NODE_H + LEVEL_GAP
  }
  nodes.push({ key: 'self', role: 'self', ...self, x: cx, y, w, h: NODE_H })
  y += NODE_H + LEVEL_GAP - 6
  const colW = (W - 2 * PAD - SPINE) / 2
  kids.forEach((k, i) => {
    const row = Math.floor(i / 2)
    nodes.push({ key: `kid:${k.id}`, role: 'kid', ...k, x: i % 2 ? W - PAD - colW : PAD, y: y + row * (NODE_H + ROW_GAP), w: colW, h: NODE_H })
  })
  const bottom = Math.max(...nodes.map((n) => n.y + n.h))
  return { nodes, height: bottom + PAD }
}

const box = (n) => ({ l: n.x, r: n.x + n.w, t: n.y, b: n.y + n.h, cx: n.x + n.w / 2, cy: n.y + n.h / 2 })

/**
 * The right-angle path from box `s` (the one above in the hierarchy) to box `t`, wherever they have been
 * dragged: down (or up) from `s`'s middle, then across into `t`'s side; or, when `t` sits under `s`'s
 * middle, down to half way, across, and down into `t`'s top; side by side, across, down, across.
 */
export function elbow(sn, tn) {
  const s = box(sn), t = box(tn)
  const below = t.t >= s.b + 6, above = t.b <= s.t - 6
  if (below || above) {
    const y0 = below ? s.b : s.t
    if (t.l > s.cx + 4) return `M${s.cx},${y0} V${t.cy} H${t.l}`
    if (t.r < s.cx - 4) return `M${s.cx},${y0} V${t.cy} H${t.r}`
    const ym = below ? (s.b + t.t) / 2 : (s.t + t.b) / 2
    return `M${s.cx},${y0} V${ym} H${t.cx} V${below ? t.t : t.b}`
  }
  if (t.l >= s.r) { const xm = (s.r + t.l) / 2; return `M${s.r},${s.cy} H${xm} V${t.cy} H${t.l}` }
  if (t.r <= s.l) { const xm = (s.l + t.r) / 2; return `M${s.l},${s.cy} H${xm} V${t.cy} H${t.r}` }
  return `M${s.cx},${s.cy} L${t.cx},${t.cy}`   // on top of each other: the line is hidden anyway
}

const springOut = (t) => 1 - Math.pow(2, -9 * t) * Math.cos(t * 7.5)   // a little overshoot, then rest

/** The chart. `id`/`name`: this órgano; `parent`, `kids`; `sum`: the frame round the summed branch. */
export default function OrgChart({ name, parent, kids, sum }) {
  const ref = useRef(null)
  const [width, setWidth] = useState(380)
  const [off, setOff] = useState({})          // each box's drag from its place, and 'pan' for the whole
  const drag = useRef(null)
  const moved = useRef(false)
  const anim = useRef(0)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const measure = () => el.clientWidth && setWidth(el.clientWidth)
    measure()
    if (typeof ResizeObserver !== 'function') return undefined
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useEffect(() => () => cancelAnimationFrame(anim.current), [])

  const { nodes, height } = chartLayout(width, parent, { name }, kids)
  const pan = off.pan || { x: 0, y: 0 }
  const placed = nodes.map((n) => ({ ...n, x: n.x + (off[n.key]?.x || 0), y: n.y + (off[n.key]?.y || 0) }))
  const at = Object.fromEntries(placed.map((n) => [n.key, n]))
  const edges = [
    at.up && ['up', 'self'],
    ...placed.filter((n) => n.role === 'kid').map((n) => ['self', n.key]),
  ].filter(Boolean)
  const branch = placed.filter((n) => n.role !== 'up')
  const frame = sum && {
    x: Math.min(...branch.map((n) => n.x)) - 6, y: Math.min(...branch.map((n) => n.y)) - 6,
    r: Math.max(...branch.map((n) => n.x + n.w)) + 6, b: Math.max(...branch.map((n) => n.y + n.h)) + 6,
  }
  const dirty = Object.values(off).some((o) => o && (o.x || o.y))

  // One pointer at a time: on a box it moves the box, on the background everything.
  const down = (key) => (e) => {
    if (e.button !== 0) return
    cancelAnimationFrame(anim.current)
    drag.current = { key, x0: e.clientX, y0: e.clientY, start: off[key] || { x: 0, y: 0 }, live: false }
    moved.current = false
    e.currentTarget.setPointerCapture?.(e.pointerId)
    e.stopPropagation()
  }
  const move = (e) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x0, dy = e.clientY - d.y0
    if (!d.live && Math.hypot(dx, dy) < 4) return
    d.live = moved.current = true
    // A box stays inside the frame (the background pans freely: «Recolocar» brings it back).
    const n = nodes.find((x) => x.key === d.key)
    const cl = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
    const to = n ? { x: cl(d.start.x + dx, 2 - n.x, width - n.w - 2 - n.x), y: cl(d.start.y + dy, 2 - n.y, height - n.h - 2 - n.y) }
      : { x: d.start.x + dx, y: d.start.y + dy }
    setOff((o) => ({ ...o, [d.key]: to }))
  }
  const up = () => { drag.current = null }
  // A box dragged is not a click on its link.
  const click = (e) => { if (moved.current) { e.preventDefault(); moved.current = false } }

  const reset = () => {
    const from = off
    const t0 = performance.now()
    const step = (now) => {
      const k = Math.min(1, (now - t0) / 520)
      const f = 1 - springOut(k)
      setOff(k < 1 ? Object.fromEntries(Object.entries(from).map(([key, o]) => [key, { x: o.x * f, y: o.y * f }])) : {})
      if (k < 1) anim.current = requestAnimationFrame(step)
    }
    anim.current = requestAnimationFrame(step)
  }

  return (
    <div ref={ref} className={`pf-chart${drag.current?.live ? ' dragging' : ''}`} style={{ height }}
      onPointerDown={down('pan')} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <div className="pf-chart-in" style={{ transform: `translate(${pan.x}px, ${pan.y}px)` }}>
        <svg className="pf-chart-lines" width={width} height={height} aria-hidden="true" style={{ overflow: 'visible' }}>
          {frame && <rect className="pf-chart-frame" x={frame.x} y={frame.y} width={frame.r - frame.x} height={frame.b - frame.y} rx="10" />}
          {edges.map(([a, b]) => <path key={b} className={sum && a === 'self' ? 'on' : ''} d={elbow(at[a], at[b])} />)}
        </svg>
        {placed.map((n) => {
          const style = { left: n.x, top: n.y, width: n.w, height: n.h }
          const cls = `pf-node pf-node-${n.role}${n.role === 'self' ? ' pf-tn-self' : ''}${sum && n.role !== 'up' ? ' sum' : ''}`
          const meta = n.role === 'self' ? 'este órgano' : n.role === 'up' ? 'depende de' : n.contracts > 0 ? `${nf(n.contracts)} contratos` : 'dependiente'
          const body = <><b>{n.name || n.id}</b><small>{meta}</small></>
          return n.id && n.role !== 'self'
            ? <a key={n.key} className={cls} style={style} href={profileHref('authority', n.id)} aria-label={n.name || n.id} title={n.name}
              draggable={false} onPointerDown={down(n.key)} onClick={click}>{body}</a>
            : <div key={n.key} className={cls} style={style} title={n.name} onPointerDown={down(n.key)}>{body}</div>
        })}
      </div>
      {dirty && (
        <button type="button" className="pf-chart-reset" onPointerDown={(e) => e.stopPropagation()} onClick={reset} title="Volver a colocar las cajas">
          <RotateCcw size={13} aria-hidden="true" /> Recolocar
        </button>
      )}
    </div>
  )
}
