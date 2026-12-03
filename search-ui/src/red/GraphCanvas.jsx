// search-ui/src/red/GraphCanvas.jsx — the contracting network as a force layout on a canvas, drawn as the
// pilot draws its graph: authorities (blue) and companies (green) are circles sized by their links, a
// contract is the graphite diamond between them sized by its amount, a lot a small amber circle. A link
// is green when it is an award and grey otherwise. Contracts carry no name on the map, only their
// expediente number when pointed at or selected; organizations' names are a budget for the screen.
// What grows keeps its place: nodes already drawn stay put and new ones start beside what brought them.
// Mouse: click a node to select it (the page then loads its neighbours), drag it to move it, drag the
// background to pan, wheel to zoom. Keyboard (the canvas takes focus): arrows go through the nodes,
// Enter loads the selected one's neighbours, Esc lets go, +/− zoom, 0 fits. The panel beside the canvas
// lists the same things as buttons and links, for screen readers.
import { useEffect, useMemo, useRef } from 'react'
import { forceSimulation, forceLink, forceManyBody, forceCollide, forceX, forceY } from 'd3-force'
import { shortOrg } from '../pilot/labels.js'
import { KIND, linkStyle } from './model.js'

const ORDER = { authority: 0, contract: 1, lot: 2, company: 3 }
const NAMES_PER_PX = 1 / 26000      // names a screen carries: one per this many square pixels
const CLOSE = 25                    // nodes in view below which a name gets a line of detail
const BG = '#fbfbfc', INK = '#0f172a'
const MONO = '"IBM Plex Mono", ui-monospace, Menlo, monospace'

// Around the node just expanded its relations sit on rings, nearest first: an authority's contracts and
// then their companies; a company's contracts, then their authorities, then the other companies; a
// contract's lots (close in) and then its authority and every company that won or bid.
const TIERS = {
  authority: [['contract'], ['company']],
  company: [['contract'], ['authority'], ['company']],
  contract: [['lot'], ['authority', 'company']],
}
const SLOT = 12                     // free arc between two nodes on a ring
const FIRST = 90, NEXT = 85         // least distance from the centre to the first ring, and between rings
const LINE = 0.6                    // lines are drawn thinner than the legend's
const PAST = 0.6                    // what earlier expansions brought: a light fade (hover fades to 0.15)

const reduced = () =>typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
const radius = (n) => (n.kind === 'contract' ? 3 + Math.min(6, Math.max(0, (Math.log10(n.amount || 1e4) - 4) * 1.5))
  : n.kind === 'lot' ? 3.5 : 5 + 2 * Math.log2(1 + n.deg))

export default function GraphCanvas({ graph, selected, busy, onSelect, onOpen, height = 600, label }) {
  const canvas = useRef(null)
  const st = useRef({ x: 0, y: 0, k: 1, hover: null, drag: null, pan: null, touched: false, nodes: [], links: [] })
  st.current.selected = selected
  st.current.busy = busy

  const { nodes, links, recent, grown } = useMemo(() => {
    const prev = Object.fromEntries(st.current.nodes.map((n) => [n.id, n]))
    const nodes = graph.nodes.map((n) => Object.assign(prev[n.id] || {}, n, { deg: 0 }))
    const byId = Object.fromEntries(nodes.map((n) => [n.id, n]))
    const links = graph.edges.filter((e) => byId[e.src] && byId[e.dst]).map((e) => ({ ...e, source: e.src, target: e.dst }))
    for (const l of links) { byId[l.src].deg++; byId[l.dst].deg++ }
    for (const n of nodes) n.r = radius(n)
    const c = byId[graph.center]
    const placed = nodes.filter((n) => n.x != null).length
    if (c && c.x == null) { c.x = 0; c.y = 0 }
    const recent = c ? rings(c, nodes, links, byId) : null
    if (recent) clear(c, nodes, recent)
    // New nodes start at the centre and move out to their ring, or beside a neighbour already placed.
    for (const n of nodes) {
      n.tenders = 0; n.won = 0
      if (n.x != null) continue
      if (recent?.has(n.id) && n.tx != null) { n.x = c.x + (n.tx - c.x) * 0.15; n.y = c.y + (n.ty - c.y) * 0.15; continue }
      const l = links.find((x) => (x.src === n.id && byId[x.dst].x != null) || (x.dst === n.id && byId[x.src].x != null))
      const m = l && byId[l.src === n.id ? l.dst : l.src]
      if (m) { const a = Math.random() * 2 * Math.PI; n.x = m.x + Math.cos(a) * 30; n.y = m.y + Math.sin(a) * 30 }
    }
    for (const l of links) {
      const a = byId[l.src], b = byId[l.dst]
      if (b.kind === 'contract') a.tenders++
      if (a.kind === 'contract') b.tenders++
      if (l.outcome === 'won') a.won++
    }
    for (const n of nodes) n.pull = recent?.has(n.id) ? 0.5 : n.cleared ? 0.3 : n.tx != null ? 0.12 : 0.03
    return { nodes, links, recent, grown: placed > 0 }
  }, [graph])

  useEffect(() => {
    const s = st.current
    s.nodes = nodes; s.links = links; s.center = graph.center; s.recent = recent
    s.byId = Object.fromEntries(nodes.map((n) => [n.id, n]))
    s.adj = {}
    for (const l of links) { (s.adj[l.src] ||= new Set()).add(l.dst); (s.adj[l.dst] ||= new Set()).add(l.src) }
    s.order = [...nodes].sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || (a.name || '').localeCompare(b.name || ''))
    const sim = forceSimulation(nodes)
      .force('link', forceLink(links).id((d) => d.id)
        .distance((l) => (l.rel === 'HAS_LOT' ? 18 : l.rel === 'TENDERED' ? 40 : 70) + l.source.r + l.target.r)
        // a node on the rings is held by its ring, not dragged by its links; elsewhere links pull as before
        .strength((l) => (recent?.has(l.source.id) || recent?.has(l.target.id) ? 0.01 : l.rel === 'PARTICIPATED' ? 0.2 : 0.6)))
      .force('charge', forceManyBody().strength((n) => (recent?.has(n.id) ? -12 : -40 - 6 * n.r)).distanceMax(500))
      .force('collide', forceCollide((n) => n.r * 1.25 + 3))
      // each node is drawn to its place: strongly on the current rings, weakly where earlier ones put it
      .force('x', forceX((n) => n.tx ?? n.x ?? 0).strength((n) => n.pull))
      .force('y', forceY((n) => n.ty ?? n.y ?? 0).strength((n) => n.pull))
      .alphaDecay(0.03)
    if (grown) sim.alpha(0.5)                 // what was there only makes room for what came
    if (reduced()) { sim.stop(); for (let i = 0; i < 260; i++) sim.tick(); if (!s.touched) fit(); draw() }
    else sim.on('tick', () => { if (!s.touched && !grown && sim.alpha() > 0.1) fit(); draw() })
      .on('end', () => { if (!s.touched) fit(); draw() })
    s.sim = sim
    return () => sim.stop()
  }, [nodes, links]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { draw() }, [selected, busy]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const on = () => draw()
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }) // eslint-disable-line react-hooks/exhaustive-deps

  function fit() {
    const s = st.current, c = canvas.current
    const ns = s.nodes.filter((n) => n.x != null)
    if (!c || !ns.length) return
    const W = c.clientWidth, H = c.clientHeight, m = 40
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const n of ns) { x0 = Math.min(x0, n.x - n.r); y0 = Math.min(y0, n.y - n.r); x1 = Math.max(x1, n.x + n.r); y1 = Math.max(y1, n.y + n.r) }
    s.k = Math.min(1.6, Math.max(0.12, Math.min((W - 2 * m) / (x1 - x0 || 1), (H - 2 * m) / (y1 - y0 || 1))))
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
      const ls = linkStyle(l)
      const won = l.outcome === 'won'
      const on = focus && (l.source.id === focus.id || l.target.id === focus.id)
      const past = s.recent && !(s.recent.has(l.source.id) && s.recent.has(l.target.id)) ? PAST : 1
      ctx.globalAlpha = on ? 0.8 : near ? 0.05 : (won ? 0.42 : 0.18) * past
      ctx.strokeStyle = ls.color
      ctx.lineWidth = (ls.width * LINE * (on ? 1.4 : 1)) / Math.sqrt(k)
      ctx.beginPath(); ctx.moveTo(l.source.x, l.source.y); ctx.lineTo(l.target.x, l.target.y); ctx.stroke()
    }

    const t = performance.now()
    for (const n of s.nodes) {
      ctx.globalAlpha = near ? (near.has(n.id) ? 1 : 0.15) : s.recent && !s.recent.has(n.id) ? PAST : 1
      if (n.id === s.selected) {
        outline(ctx, n, n.r + 4 / k); ctx.lineWidth = 2 / k; ctx.strokeStyle = INK; ctx.stroke()
      }
      if (n.id === s.busy) {                    // its neighbours are on their way: a turning ring
        ctx.beginPath(); ctx.arc(n.x, n.y, n.r + 7 / k, (t / 300) % (2 * Math.PI), (t / 300) % (2 * Math.PI) + 4)
        ctx.lineWidth = 2 / k; ctx.strokeStyle = KIND[n.kind]?.color || INK; ctx.stroke()
      }
      outline(ctx, n, n.r)
      ctx.fillStyle = KIND[n.kind]?.color || '#94a3b8'; ctx.fill()
      ctx.lineWidth = 1.5 / k; ctx.strokeStyle = '#fff'; ctx.stroke()      // a rim keeps touching shapes apart
    }
    if (s.busy && !s.raf && !reduced()) s.raf = requestAnimationFrame(() => { s.raf = 0; draw() })

    // Names: a budget for what is on screen, first what is in focus, then the most connected.
    const x0 = -s.x / k, y0 = -s.y / k, x1 = (W - s.x) / k, y1 = (H - s.y) / k
    const inView = s.nodes.filter((n) => n.x >= x0 && n.x <= x1 && n.y >= y0 && n.y <= y1)
    const close = inView.length <= CLOSE
    const budget = Math.max(8, Math.round(W * H * NAMES_PER_PX / (close ? 2 : 1)))
    const rank = (n) => (n.id === s.selected ? 1e7 : 0) + (n.id === s.hover?.id ? 1e7 : 0) + (near?.has(n.id) ? 1e6 : 0) + n.deg * 10 + n.r
    ctx.textAlign = 'center'
    ctx.lineJoin = 'round'
    const taken = []
    let shown = 0
    for (const n of inView.sort((a, b) => rank(b) - rank(a))) {
      if (shown >= budget) break
      if (near && !near.has(n.id)) continue
      let txt, sub = '', mono = false
      if (n.kind === 'contract') {
        if (n.id !== s.selected && n.id !== s.hover?.id) continue
        txt = n.expediente || n.key; mono = true
      } else if (n.kind === 'lot') {
        if (!near?.has(n.id)) continue
        txt = cut(n.name, 24)
      } else {
        txt = shortOrg(n.name, close ? 44 : 26)
        sub = close ? detail(n) : ''
      }
      if (!txt) continue
      const y = n.y + n.r * 1.25 + 12 / k
      const font = mono ? `600 ${10.5 / k}px ${MONO}` : `${11 / k}px Inter, system-ui, sans-serif`
      ctx.font = font
      let w = ctx.measureText(txt).width
      if (sub) { ctx.font = `${10 / k}px Inter, system-ui, sans-serif`; w = Math.max(w, ctx.measureText(sub).width) }
      const box = [n.x - w / 2, y - 10 / k, n.x + w / 2, y + (sub ? 14 : 2) / k]
      if (taken.some((b) => !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]))) continue
      taken.push(box)
      ctx.globalAlpha = !near && s.recent && !s.recent.has(n.id) ? 0.75 : 1
      ctx.font = font
      halo(ctx, txt, n.x, y, mono ? KIND.contract.color : INK, k)
      if (sub) { ctx.font = `${10 / k}px Inter, system-ui, sans-serif`; halo(ctx, sub, n.x, y + 12 / k, '#5b6474', k) }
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
      if (d < n.r * 1.25 + 4 / s.k && d < bd) { best = n; bd = d }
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
    if (s.pan && !s.moved) onSelect?.(null)          // a click on the background lets go
    if (s.drag) {
      if (!s.moved) onOpen?.(s.drag)                 // a click on a node: select it and load its neighbours
      if (s.moved) {                                 // where it is dropped becomes its place
        s.drag.tx = s.drag.fx ?? s.drag.x; s.drag.ty = s.drag.fy ?? s.drag.y
        s.sim.force('x').x((n) => n.tx ?? n.x ?? 0); s.sim.force('y').y((n) => n.ty ?? n.y ?? 0)
      }
      if (!reduced()) { s.drag.fx = null; s.drag.fy = null }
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
        aria-roledescription="grafo" aria-label={label} aria-describedby="rg-keys"
        onMouseDown={down} onMouseMove={move} onMouseUp={up}
        onMouseLeave={() => { up(); st.current.hover = null; draw() }}
        onKeyDown={keys} />
      <div className="rg-tools">
        <button type="button" onClick={() => zoom(1.25)} aria-label="Acercar">+</button>
        <button type="button" onClick={() => zoom(0.8)} aria-label="Alejar">−</button>
        <button type="button" onClick={() => { st.current.touched = false; fit(); draw() }}>Encajar</button>
      </div>
      <p id="rg-keys" className="sr-only">
        Con el foco en el grafo: flechas para recorrer los nodos, Intro para cargar los vecinos del seleccionado,
        Escape para soltarlo, más y menos para acercar o alejar, cero para encajar.
        La lista junto al grafo muestra los mismos datos.
      </p>
    </div>
  )
}

function outline(ctx, n, r) {
  ctx.beginPath()
  if (KIND[n.kind]?.shape === 'diamond') {
    const d = r * 1.2
    ctx.moveTo(n.x, n.y - d); ctx.lineTo(n.x + d, n.y); ctx.lineTo(n.x, n.y + d); ctx.lineTo(n.x - d, n.y); ctx.closePath()
  } else ctx.arc(n.x, n.y, r, 0, Math.PI * 2)
}

function halo(ctx, t, x, y, fill, k) {
  ctx.lineWidth = 3 / k; ctx.strokeStyle = BG; ctx.strokeText(t, x, y)
  ctx.fillStyle = fill; ctx.fillText(t, x, y)
}

/**
 * Give the centre's relations their places (tx, ty) on rings around it, and return the ids so placed
 * (the centre too). Each ring takes the nodes of its kinds linked to the centre or an inner ring; its
 * radius grows with how many it holds. The first ring is even, grouped by what lies beyond each node;
 * an outer node sits facing the inner nodes it is linked to, spread so none overlap.
 */
export function rings(c, nodes, links, byId) {
  const tiers = TIERS[c.kind]
  if (!tiers) return null
  const adj = {}, won = new Set()
  for (const l of links) {
    (adj[l.src] ||= []).push(l.dst); (adj[l.dst] ||= []).push(l.src)
    if (l.outcome === 'won') { won.add(l.src); won.add(`${l.src}|${l.dst}`) }
  }
  c.tx = c.x; c.ty = c.y
  const done = new Set([c.id]), angle = {}
  let R = c.r
  for (let t = 0; t < tiers.length; t++) {
    const kinds = new Set(tiers[t])
    const ring = []
    for (const id of done) for (const m of adj[id] || []) {
      const n = byId[m]
      if (n && !done.has(m) && kinds.has(n.kind) && !ring.includes(n)) ring.push(n)
    }
    if (!ring.length) continue
    const size = (n) => 2 * n.r * (n.kind === 'contract' ? 1.2 : 1) + SLOT
    const arc = ring.reduce((a, n) => a + size(n), 0)
    R = Math.max(R + (R === c.r ? (kinds.has('lot') ? FIRST / 2 : FIRST) : NEXT), arc / (2 * Math.PI))
    // what each node faces: the mean direction of the inner-ring nodes it is linked to
    for (const n of ring) {
      const ps = (adj[n.id] || []).filter((m) => angle[m] != null)
      n._a = ps.length ? Math.atan2(ps.reduce((a, m) => a + Math.sin(angle[m]), 0), ps.reduce((a, m) => a + Math.cos(angle[m]), 0)) : null
    }
    const facing = ring.filter((n) => n._a != null).length
    if (facing < ring.length / 2) {
      // an even ring: authority first, then winners, nodes sharing what lies beyond them side by side
      const beyond = (n) => {
        const out = (adj[n.id] || []).map((m) => byId[m]).filter((m) => m && !done.has(m.id) && m.kind !== n.kind)
        out.sort((a, b) => (won.has(`${b.id}|${n.id}`) - won.has(`${a.id}|${n.id}`)) || b.deg - a.deg)
        return out[0]?.id || ''
      }
      const rank = (n) => (n.kind === 'authority' ? 0 : won.has(n.id) ? 1 : 2)
      const key = Object.fromEntries(ring.map((n) => [n.id, beyond(n)]))
      ring.sort((a, b) => rank(a) - rank(b) || (key[a.id] < key[b.id] ? -1 : key[a.id] > key[b.id] ? 1 : 0)
        || (b.amount || 0) - (a.amount || 0) || (a.name || '').localeCompare(b.name || ''))
      if (arc < 0.9 * 2 * Math.PI * R) ring.forEach((n, i) => { n._a = -Math.PI / 2 + (i * 2 * Math.PI) / ring.length })
      else {                                     // a full ring: each node the arc its size needs
        let s = -Math.PI / 2
        for (const n of ring) { const w = (size(n) / arc) * 2 * Math.PI; n._a = s + w / 2; s += w }
      }
    } else spread(ring, R, size)
    for (const n of ring) {
      angle[n.id] = n._a
      n.tx = c.x + R * Math.cos(n._a); n.ty = c.y + R * Math.sin(n._a)
      delete n._a
    }
    for (const n of ring) done.add(n.id)
  }
  done.R = R
  return done
}

// What earlier expansions placed inside the new rings moves out past the outermost one, keeping its bearing.
function clear(c, nodes, recent) {
  const out = recent.R + NEXT * 0.8
  for (const n of nodes) {
    if (recent.has(n.id)) { delete n.cleared; continue }
    const x = n.tx ?? n.x, y = n.ty ?? n.y
    if (x == null) continue
    const d = Math.hypot(x - c.x, y - c.y)
    if (d >= out) { delete n.cleared; continue }
    n.cleared = true
    const a = d > 1 ? Math.atan2(y - c.y, x - c.x) : Math.random() * 2 * Math.PI
    n.tx = c.x + out * Math.cos(a); n.ty = c.y + out * Math.sin(a)
  }
}

// Nodes on a ring of radius R, each wanting angle _a: in that order, moved apart until none overlap.
function spread(ring, R, size) {
  ring.forEach((n, i) => { if (n._a == null) n._a = (i / ring.length) * 2 * Math.PI })
  ring.sort((a, b) => a._a - b._a)
  const N = ring.length
  if (N < 2) return
  const gap = ring.map((n, i) => (size(n) + size(ring[(i + 1) % N])) / 2 / R)
  const total = gap.reduce((a, b) => a + b, 0)
  if (total >= 2 * Math.PI * 0.9) {                // nearly full: evenly, in their order
    const a0 = ring[0]._a
    let s = a0
    ring.forEach((n, i) => { n._a = s; s += gap[i] * (2 * Math.PI / total) })
    return
  }
  const want = ring.map((n) => n._a)
  for (let it = 0; it < 40; it++) {
    let moved = false
    for (let i = 0; i < N; i++) {
      const a = ring[i], b = ring[(i + 1) % N]
      const d = (b._a - a._a + (i === N - 1 ? 2 * Math.PI : 0)) - gap[i]
      if (d < -1e-6) { a._a += d / 2; b._a -= d / 2; moved = true }
    }
    if (!moved) break
  }
  // keep the ring facing as a whole the way its nodes wanted
  const drift = ring.reduce((a, n, i) => a + (n._a - want[i]), 0) / N
  for (const n of ring) n._a -= drift
}

const cut = (s, m) => (s && s.length > m ? `${s.slice(0, m - 1)}…` : s || '')

// The second line a name gets close up, as in the pilot.
function detail(n) {
  if (n.kind === 'authority') return n.tenders ? `${n.tenders} exp.` : ''
  return [n.tenders && `${n.tenders} exp.`, n.won && `${n.won} adjudicad${n.won === 1 ? 'o' : 'os'}`].filter(Boolean).join(' · ')
}
