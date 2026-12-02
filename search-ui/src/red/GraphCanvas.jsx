// search-ui/src/red/GraphCanvas.jsx — a neighbourhood of the contracting graph as a force layout on a canvas.
// Shapes say the kind (authority ■, contract ◆, company ●, lot ▲); a company's line to a contract or lot
// says how it went: solid = won, dashed = lost, dotted = excluded, dash-dot = unknown.
// Mouse: drag a node, drag the background to pan, wheel to zoom, click to select, double-click to explore from it.
// Keyboard (the canvas takes focus): ←/→ go through the nodes, Enter explores from the selected one,
// Esc lets go, +/− zoom, 0 fits. The panel beside it lists the same nodes as links for screen readers.
import { useEffect, useMemo, useRef } from 'react'
import { forceSimulation, forceLink, forceManyBody, forceCollide, forceX, forceY } from 'd3-force'
import { KIND, OUTCOME, LINK } from './model.js'

const ORDER = { authority: 0, contract: 1, lot: 2, company: 3 }
const NAMES_PER_PX = 1 / 22000
const BG = '#fbfbfc', INK = '#111827'

const cut = (s, m) => (s && s.length > m ? `${s.slice(0, m - 1)}…` : s || '')
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

export default function GraphCanvas({ graph, selected, onSelect, onOpen, height = 600, label }) {
  const canvas = useRef(null)
  const st = useRef({ x: 0, y: 0, k: 1, hover: null, drag: null, pan: null, touched: false, nodes: [], links: [] })
  st.current.selected = selected

  const { nodes, links } = useMemo(() => {
    const prev = Object.fromEntries(st.current.nodes.map((n) => [n.id, n]))
    const nodes = graph.nodes.map((n) => Object.assign(prev[n.id] || {}, n, { deg: 0 }))
    const byId = Object.fromEntries(nodes.map((n) => [n.id, n]))
    const links = graph.edges.filter((e) => byId[e.src] && byId[e.dst]).map((e) => ({ ...e, source: e.src, target: e.dst }))
    for (const l of links) { byId[l.src].deg++; byId[l.dst].deg++ }
    for (const n of nodes) {
      n.r = n.id === graph.center ? 13
        : n.kind === 'contract' ? 5 + Math.min(6, Math.max(0, (Math.log10(n.amount || 1e4) - 4) * 1.4))
        : n.kind === 'lot' ? 5 : 5 + 2 * Math.log2(1 + n.deg)
      if (n.x == null && n.id === graph.center) { n.x = 0; n.y = 0 }
    }
    return { nodes, links }
  }, [graph])

  useEffect(() => {
    const s = st.current
    s.nodes = nodes; s.links = links; s.center = graph.center
    s.byId = Object.fromEntries(nodes.map((n) => [n.id, n]))
    s.adj = {}
    for (const l of links) { (s.adj[l.src] ||= new Set()).add(l.dst); (s.adj[l.dst] ||= new Set()).add(l.src) }
    s.order = [...nodes].sort((a, b) => (a.id === graph.center ? -1 : b.id === graph.center ? 1 : 0)
      || ORDER[a.kind] - ORDER[b.kind] || (a.name || '').localeCompare(b.name || ''))
    const sim = forceSimulation(nodes)
      .force('link', forceLink(links).id((d) => d.id)
        .distance((l) => (l.rel === 'HAS_LOT' ? 22 : l.rel === 'TENDERED' ? 55 : 80) + l.source.r + l.target.r)
        .strength((l) => (l.rel === 'PARTICIPATED' ? 0.25 : 0.6)))
      .force('charge', forceManyBody().strength((n) => -60 - 8 * n.r).distanceMax(600))
      .force('collide', forceCollide((n) => n.r * 1.3 + 3))
      .force('x', forceX(0).strength(0.04)).force('y', forceY(0).strength(0.04))
      .alphaDecay(0.035)
    if (reduced()) { sim.stop(); for (let i = 0; i < 240; i++) sim.tick(); if (!s.touched) fit(); draw() }
    else sim.on('tick', () => { if (!s.touched && sim.alpha() > 0.08) fit(); draw() }).on('end', draw)
    s.sim = sim
    return () => sim.stop()
  }, [nodes, links]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { draw() }, [selected]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const on = () => draw()
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }) // eslint-disable-line react-hooks/exhaustive-deps

  function fit() {
    const s = st.current, c = canvas.current
    if (!c || !s.nodes.length) return
    const W = c.clientWidth, H = c.clientHeight, m = 50
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const n of s.nodes) { x0 = Math.min(x0, n.x - n.r); y0 = Math.min(y0, n.y - n.r); x1 = Math.max(x1, n.x + n.r); y1 = Math.max(y1, n.y + n.r) }
    s.k = Math.min(2.2, Math.max(0.15, Math.min((W - 2 * m) / (x1 - x0 || 1), (H - 2 * m) / (y1 - y0 || 1))))
    s.x = W / 2 - s.k * (x0 + x1) / 2
    s.y = H / 2 - s.k * (y0 + y1) / 2
  }

  function draw() {
    const s = st.current, c = canvas.current
    if (!c || !s.nodes) return
    const dpr = window.devicePixelRatio || 1, W = c.clientWidth, H = c.clientHeight
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr) }
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, W, H)
    ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H)
    ctx.translate(s.x, s.y); ctx.scale(s.k, s.k)
    const k = s.k
    const focus = s.hover || s.byId?.[s.selected] || null
    const near = focus ? new Set([focus.id, ...(s.adj[focus.id] || [])]) : null

    for (const l of s.links) {
      const st_ = l.rel === 'PARTICIPATED' ? (OUTCOME[l.outcome] || OUTCOME.unknown) : LINK
      const on = focus && (l.source.id === focus.id || l.target.id === focus.id)
      ctx.globalAlpha = on ? 1 : near ? 0.08 : 0.75
      ctx.strokeStyle = st_.color
      ctx.lineWidth = (st_.width * (on ? 1.4 : 1)) / Math.sqrt(k)
      ctx.setLineDash(st_.dash.map((d) => d / Math.sqrt(k)))
      ctx.beginPath(); ctx.moveTo(l.source.x, l.source.y); ctx.lineTo(l.target.x, l.target.y); ctx.stroke()
    }
    ctx.setLineDash([])

    for (const n of s.nodes) {
      ctx.globalAlpha = near && !near.has(n.id) ? 0.2 : 1
      if (n.id === s.selected || n.id === s.center) {
        shape(ctx, n, n.r + 4 / k); ctx.lineWidth = (n.id === s.selected ? 2.5 : 1.5) / k
        ctx.strokeStyle = n.id === s.selected ? INK : '#9ca3af'; ctx.stroke()
      }
      shape(ctx, n, n.r)
      ctx.fillStyle = KIND[n.kind]?.color || '#94a3b8'; ctx.fill()
      ctx.lineWidth = 1 / k; ctx.strokeStyle = '#fff'; ctx.stroke()
    }

    // Names: a budget for the screen, given first to the centre, the selection and what they touch.
    const budget = Math.max(6, Math.round(W * H * NAMES_PER_PX))
    const rank = (n) => (n.id === s.selected ? 1e7 : 0) + (n.id === s.hover?.id ? 1e7 : 0) + (n.id === s.center ? 5e6 : 0)
      + (near?.has(n.id) ? 1e6 : 0) + (n.kind === 'contract' ? 0 : 1e3) + n.deg * 10
    const taken = []
    let shown = 0
    ctx.textAlign = 'center'
    for (const n of [...s.nodes].sort((a, b) => rank(b) - rank(a))) {
      if (shown >= budget) break
      if (near && !near.has(n.id)) continue
      const t = cut(n.kind === 'contract' && n.expediente && k < 0.9 ? n.expediente : n.name, k > 1.2 ? 44 : 30)
      if (!t) continue
      const y = n.y + n.r + 12 / k
      ctx.font = `${n.id === s.center ? 600 : 400} ${11.5 / k}px Inter, system-ui, sans-serif`
      const w = ctx.measureText(t).width
      const box = [n.x - w / 2, y - 10 / k, n.x + w / 2, y + 3 / k]
      if (taken.some((b) => !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]))) continue
      taken.push(box)
      ctx.globalAlpha = 1
      ctx.lineWidth = 3.5 / k; ctx.strokeStyle = BG; ctx.strokeText(t, n.x, y)
      ctx.fillStyle = INK; ctx.fillText(t, n.x, y)
      shown++
    }
    ctx.globalAlpha = 1
  }

  function at(e) {
    const s = st.current, r = canvas.current.getBoundingClientRect()
    const x = (e.clientX - r.left - s.x) / s.k, y = (e.clientY - r.top - s.y) / s.k
    let best = null, bd = Infinity
    for (const n of s.nodes) {
      const d = Math.hypot(n.x - x, n.y - y)
      if (d < n.r * 1.3 + 4 / s.k && d < bd) { best = n; bd = d }
    }
    return { node: best, x, y }
  }
  function down(e) {
    const s = st.current, hit = at(e)
    s.moved = false
    if (hit.node) { s.drag = hit.node; hit.node.fx = hit.node.x; hit.node.fy = hit.node.y; if (!reduced()) s.sim.alphaTarget(0.2).restart() }
    else s.pan = { x: e.clientX - s.x, y: e.clientY - s.y }
  }
  function move(e) {
    const s = st.current
    if (s.drag) {
      const p = at(e); s.drag.fx = p.x; s.drag.fy = p.y; s.moved = true; s.touched = true
      if (reduced()) { s.drag.x = p.x; s.drag.y = p.y; draw() }
      return
    }
    if (s.pan) { s.x = e.clientX - s.pan.x; s.y = e.clientY - s.pan.y; s.moved = true; s.touched = true; draw(); return }
    const h = at(e).node
    if (h?.id !== s.hover?.id) { s.hover = h; canvas.current.style.cursor = h ? 'pointer' : 'grab'; draw() }
  }
  function up() {
    const s = st.current
    if (s.pan && !s.moved) onSelect?.(null)
    if (s.drag) {
      if (!s.moved) onSelect?.(s.drag.id)
      else if (!reduced()) { s.drag.fx = null; s.drag.fy = null }   // a moved node stays where it was put when nothing else moves
      s.sim.alphaTarget(0)
    }
    s.drag = null; s.pan = null
  }
  function zoom(f, mx, my) {
    const s = st.current, c = canvas.current
    mx ??= c.clientWidth / 2; my ??= c.clientHeight / 2
    const k = Math.min(6, Math.max(0.1, s.k * f))
    s.x = mx - (mx - s.x) * k / s.k; s.y = my - (my - s.y) * k / s.k; s.k = k; s.touched = true
    draw()
  }
  function keys(e) {
    const s = st.current
    const i = s.order.findIndex((n) => n.id === s.selected)
    const step = (d) => { e.preventDefault(); const n = s.order[(i + d + s.order.length) % s.order.length]; onSelect?.(n.id) }
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') step(1)
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') step(i < 0 ? 0 : -1)
    else if (e.key === 'Enter' && s.byId[s.selected]) { e.preventDefault(); onOpen?.(s.byId[s.selected]) }
    else if (e.key === 'Escape' && s.selected) { e.preventDefault(); onSelect?.(null) }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); zoom(1.25) }
    else if (e.key === '-') { e.preventDefault(); zoom(0.8) }
    else if (e.key === '0') { e.preventDefault(); s.touched = false; fit(); draw() }
  }
  useEffect(() => {
    const c = canvas.current
    const wheel = (e) => {
      e.preventDefault()
      const r = c.getBoundingClientRect()
      zoom(e.deltaY < 0 ? 1.12 : 0.89, e.clientX - r.left, e.clientY - r.top)
    }
    c.addEventListener('wheel', wheel, { passive: false })
    return () => c.removeEventListener('wheel', wheel)
  }) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="rg">
      <canvas ref={canvas} className="rg-canvas" style={{ height }} tabIndex={0} role="application"
        aria-roledescription="grafo" aria-label={label}
        aria-describedby="rg-keys"
        onMouseDown={down} onMouseMove={move} onMouseUp={up}
        onMouseLeave={() => { up(); st.current.hover = null; draw() }}
        onDoubleClick={(e) => { const n = at(e).node; if (n) onOpen?.(n) }}
        onKeyDown={keys} />
      <div className="rg-tools">
        <button type="button" onClick={() => zoom(1.25)} aria-label="Acercar">+</button>
        <button type="button" onClick={() => zoom(0.8)} aria-label="Alejar">−</button>
        <button type="button" onClick={() => { st.current.touched = false; fit(); draw() }}>Encajar</button>
      </div>
      <p id="rg-keys" className="sr-only">
        Con el foco en el grafo: flechas para recorrer los nodos, Intro para explorar desde el seleccionado,
        Escape para soltarlo, más y menos para acercar o alejar, cero para encajar.
        La lista junto al grafo muestra los mismos datos.
      </p>
    </div>
  )
}

function shape(ctx, n, r) {
  const sh = KIND[n.kind]?.shape
  ctx.beginPath()
  if (sh === 'diamond') {
    const d = r * 1.25
    ctx.moveTo(n.x, n.y - d); ctx.lineTo(n.x + d, n.y); ctx.lineTo(n.x, n.y + d); ctx.lineTo(n.x - d, n.y); ctx.closePath()
  } else if (sh === 'square') {
    const d = r * 0.9
    ctx.rect(n.x - d, n.y - d, 2 * d, 2 * d)
  } else if (sh === 'triangle') {
    const d = r * 1.2
    ctx.moveTo(n.x, n.y - d); ctx.lineTo(n.x + d, n.y + d * 0.8); ctx.lineTo(n.x - d, n.y + d * 0.8); ctx.closePath()
  } else ctx.arc(n.x, n.y, r, 0, Math.PI * 2)
}
