// search-ui/src/red/GraphCanvas.jsx — the contracting network as a force layout on a canvas, drawn as the
// pilot draws its graph: authorities (blue) and companies (green) are circles sized by their links, a
// contract is the graphite diamond between them sized by its amount, a lot a small amber circle. An award
// is a thick green link, a bid that did not win a dashed grey one, what holds the picture together (an
// authority's contract, a contract's lot) a thin light line; in the organizations view one DEALT link per
// authority and company, thicker the more contracts. What a page left out is a "+N" capsule (kind "more")
// hung on its node: opening it lets out the next items as petals, their links fanning out from it in curves,
// and the capsule moves on to the tip with what is left. Contracts carry no name on the map, only their
// expediente number when pointed at or selected; organizations' names are a budget for the screen.
// What grows keeps its place: nodes already drawn stay put, new ones pop out of what brought them (anim.js),
// what goes shrinks toward where it hung. The path explored (`path`: the nodes expanded and the links between
// them) is drawn whole; only the rest of earlier expansions fades.
// Mouse: click a node to select it (the page then loads its neighbours), drag it to move it, drag the
// background to pan, wheel to zoom; click a DEALT link to choose it. Keyboard (the canvas takes focus):
// arrows go through the nodes, Enter loads the selected one's neighbours (or opens a "+N"), Esc lets go,
// +/− zoom, 0 fits. The panel beside the canvas lists the same things as buttons and links, for screen
// readers. `api` (a ref) gets {focus(id), hint(id)}: centre the camera on a node, or point it out.
import { useEffect, useMemo, useRef } from 'react'
import { forceSimulation, forceLink, forceManyBody, forceCollide, forceX, forceY } from 'd3-force'
import { shortOrg } from '../pilot/labels.js'
import { KIND, linkStyle, pairKey } from './model.js'
import { EXIT, MOVE, clamp01, easeOut, fade, growth, hoverValue, moving, popMove, popScale, pressScale, stagger } from './anim.js'

const ORDER = { authority: 0, contract: 1, lot: 2, company: 3, more: 4 }
const NAMES_PER_PX = 1 / 26000      // names a screen carries: one per this many square pixels
const CLOSE = 25                    // nodes in view below which a name gets a line of detail
const BG = '#fbfbfc', INK = '#0f172a'
const MONO = '"IBM Plex Mono", ui-monospace, Menlo, monospace'
const SANS = 'Inter, system-ui, sans-serif'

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
const PAST = 0.45                   // the leaves of earlier expansions: a fade (hover fades the rest to 0.15)
const BASE = { won: 0.6, PARTICIPATED: 0.4, DEALT: 0.5, MORE: 0.8 }   // a link's resting opacity
const PILL_H = 16, PILL_FONT = 9.5
const NO_DASH = []
const NO_PATH = { nodes: new Set(), edges: new Set(), expanded: new Set() }

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
const radius = (n) => (n.kind === 'contract' ? 3 + Math.min(6, Math.max(0, (Math.log10(n.amount || 1e4) - 4) * 1.5))
  : n.kind === 'lot' ? 3.5 : n.kind === 'more' ? PILL_H / 2 : 5 + 2 * Math.log2(1 + n.deg))
const raf = (f) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(f) : 0)

export default function GraphCanvas({ graph, selected, busy, onSelect, onOpen, onEdge, path, hint, api, tools, children, height = 600, label }) {
  const canvas = useRef(null)
  const st = useRef({ x: 0, y: 0, k: 1, hover: null, drag: null, pan: null, touched: false, nodes: [], links: [], adj: {}, ghosts: [], mem: new Map() })
  st.current.selected = selected
  st.current.busy = busy
  st.current.path = path || NO_PATH
  st.current.hint = hint

  const { nodes, links, recent, grown } = useMemo(() => {
    const s = st.current
    const prev = Object.fromEntries(s.nodes.map((n) => [n.id, n]))
    const nodes = graph.nodes.map((n) => {
      let o = prev[n.id]
      if (!o && s.mem.has(n.id)) { o = s.mem.get(n.id); o._b = null; o._ox = null; o._oy = null }   // back: where it was
      if (!o) o = {}
      if (!prev[n.id]) o._new = true
      return Object.assign(o, n, { deg: 0 })
    })
    const byId = Object.fromEntries(nodes.map((n) => [n.id, n]))
    const links = graph.edges.filter((e) => byId[e.src] && byId[e.dst])
      .map((e) => ({ ...e, source: e.src, target: e.dst, key: pairKey(e.src, e.dst), ls: linkStyle(e) }))
    for (const l of links) { byId[l.src].deg++; byId[l.dst].deg++ }
    for (const n of nodes) { n.r = radius(n); if (n.kind === 'more') n.w = pillWidth(n.name) }
    const c = byId[graph.center]
    const placed = nodes.filter((n) => n.x != null).length
    if (c && c.x == null) { c.x = 0; c.y = 0 }
    let recent = null
    if (graph.grow?.cluster) recent = petals(graph.grow, nodes, links, { ...prev, ...byId })
    else if (c) { recent = rings(c, nodes, links, byId); if (recent) clear(c, nodes, recent) }
    // A new "+N" hangs off its node, away from what surrounds it.
    for (const n of nodes) {
      if (n.kind !== 'more' || n.x != null) continue
      const p = byId[n.parent]
      if (p?.x == null) continue
      hang(n, p, c, recent, links, byId)
      recent?.add(n.id)
    }
    // New nodes go straight to their place and are drawn coming out of what brought them; one with no
    // place of its own starts beside a neighbour already placed.
    for (const n of nodes) {
      n.tenders = 0; n.won = 0
      if (n.x != null) continue
      if (recent?.has(n.id) && n.tx != null) {
        n.x = n.tx; n.y = n.ty
        if (n._ox == null) { n._ox = c?.x ?? n.x; n._oy = c?.y ?? n.y }
        continue
      }
      const l = links.find((x) => (x.src === n.id && byId[x.dst].x != null) || (x.dst === n.id && byId[x.src].x != null))
      const m = l && byId[l.src === n.id ? l.dst : l.src]
      if (m) { const a = Math.random() * 2 * Math.PI; n.x = m.x + Math.cos(a) * 30; n.y = m.y + Math.sin(a) * 30; n._ox = m.x; n._oy = m.y }
    }
    for (const l of links) {
      const a = byId[l.src], b = byId[l.dst]
      if (b.kind === 'contract') a.tenders++
      if (a.kind === 'contract') b.tenders++
      if (l.outcome === 'won') a.won++
      // a petal's link from the node it hangs from fans out through where its "+N" was
      const p = b.root === a.id ? b : a.root === b.id ? a : null
      l.petal = p && p.cvx != null ? p : null
    }
    for (const n of nodes) n.pull = n.kind === 'more' ? 0.6 : recent?.has(n.id) ? 0.5 : n.cleared ? 0.3 : n.tx != null ? 0.12 : 0.03
    return { nodes, links, recent, grown: placed > 0 }
  }, [graph])

  useEffect(() => {
    const s = st.current, now = performance.now(), still = reduced()
    const byId = Object.fromEntries(nodes.map((n) => [n.id, n]))
    // What went shrinks toward a neighbour that stays (or the centre) and is then dropped; its place is
    // remembered, should it come back.
    s.ghosts = s.ghosts.filter((g) => !byId[g.n.id])
    for (const n of s.nodes) {
      if (byId[n.id]) continue
      if (s.mem.size > 4 * nodes.length + 1000) s.mem.delete(s.mem.keys().next().value)
      s.mem.set(n.id, n)
      if (still || n.x == null) continue
      const to = [...(s.adj[n.id] || [])].map((id) => byId[id]).find(Boolean) || byId[graph.center] || n
      s.ghosts.push({ n, t0: now, tx: to.x, ty: to.y, links: s.links.filter((l) => l.source === n || l.target === n) })
    }
    s.nodes = nodes; s.links = links; s.center = graph.center; s.recent = recent
    s.byId = byId
    s.adj = {}
    for (const l of links) { (s.adj[l.src] ||= new Set()).add(l.dst); (s.adj[l.dst] ||= new Set()).add(l.src) }
    s.order = [...nodes].sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || (a.name || '').localeCompare(b.name || ''))
    const sim = forceSimulation(nodes)
      .force('link', forceLink(links).id((d) => d.id)
        .distance((l) => (l.rel === 'HAS_LOT' ? 18 : l.rel === 'TENDERED' ? 40 : l.rel === 'MORE' ? 30 : l.rel === 'DEALT' ? 90 : 70) + l.source.r + l.target.r)
        // a node on the rings is held by its ring, not dragged by its links; elsewhere links pull as before
        .strength((l) => (l.rel === 'MORE' ? 0.05 : recent?.has(l.source.id) || recent?.has(l.target.id) ? 0.01 : l.rel === 'PARTICIPATED' || l.rel === 'DEALT' ? 0.2 : 0.6)))
      .force('charge', forceManyBody().strength((n) => (n.kind === 'more' ? -10 : recent?.has(n.id) ? -12 : -40 - 6 * n.r)).distanceMax(500))
      .force('collide', forceCollide((n) => (n.kind === 'more' ? n.w / 2 + 2 : n.r * 1.25 + 3)))
      // each node is drawn to its place: strongly on the current rings, weakly where earlier ones put it
      .force('x', forceX((n) => n.tx ?? n.x ?? 0).strength((n) => n.pull))
      .force('y', forceY((n) => n.ty ?? n.y ?? 0).strength((n) => n.pull))
      .alphaDecay(0.03)
    // What came pops in, a few at a time (after the simulation gave the unplaced a place).
    const fresh = nodes.filter((n) => n._new)
    for (const n of fresh) delete n._new
    if (still) for (const n of fresh) n._b = null
    else {
      const at = stagger(fresh, byId[graph.center], now)
      for (const n of fresh) { n._b = at.get(n.id); if (n._ox == null) { n._ox = n.x; n._oy = n.y } }
    }
    if (grown) sim.alpha(0.5)                 // what was there only makes room for what came
    if (grown && !still && !s.touched) {      // and the camera glides at once to where it is all going
      const to = framing(true)
      if (to) s.cam = { from: { x: s.x, y: s.y, k: s.k }, to, t0: now }
    }
    if (still) { sim.stop(); for (let i = 0; i < 260; i++) sim.tick(); if (!s.touched) fit(); draw() }
    else sim.on('tick', () => { if (!s.touched && !grown && sim.alpha() > 0.1) fit(); draw() })
      .on('end', () => {                      // a last glide to where things settled
        const to = !s.touched && framing()
        if (to) { s.cam = { from: { x: s.x, y: s.y, k: s.k }, to, t0: performance.now() }; frame() } else draw()
      })
    s.sim = sim
    frame()
    return () => sim.stop()
  }, [nodes, links]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { draw() }, [selected, busy, path, hint]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const on = () => draw()
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (st.current.raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(st.current.raf) }, [])

  // The camera, for the trail: glide to a node (keeping the zoom, at least near 1), or point one out.
  if (api) {
    api.current = {
      focus(id) {
        const s = st.current, c = canvas.current, n = s.byId?.[id]
        if (!c || n?.x == null) return
        const k = Math.max(s.k, 0.9), to = { x: c.clientWidth / 2 - k * n.x, y: c.clientHeight / 2 - k * n.y, k }
        s.touched = true
        if (reduced()) { Object.assign(s, to); draw() } else { s.cam = { from: { x: s.x, y: s.y, k: s.k }, to, t0: performance.now() }; frame() }
      },
      hint(id) { st.current.hint = id; draw() },
    }
  }

  function frame() {
    const s = st.current
    if (!s.raf) s.raf = raf(() => { s.raf = 0; draw() })
  }

  // The camera that shows everything: where things are, or (`ahead`) where they are going.
  function framing(ahead) {
    const s = st.current, c = canvas.current
    const ns = s.nodes.filter((n) => n.x != null)
    if (!c || !ns.length) return null
    const W = c.clientWidth, H = c.clientHeight, m = 40
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const n of ns) {
      const x = ahead ? n.tx ?? n.x : n.x, y = ahead ? n.ty ?? n.y : n.y
      x0 = Math.min(x0, x - n.r); y0 = Math.min(y0, y - n.r); x1 = Math.max(x1, x + n.r); y1 = Math.max(y1, y + n.r)
    }
    const k = Math.min(1.6, Math.max(0.12, Math.min((W - 2 * m) / (x1 - x0 || 1), (H - 2 * m) / (y1 - y0 || 1))))
    return { k, x: W / 2 - k * (x0 + x1) / 2, y: H / 2 - k * (y0 + y1) / 2 }
  }
  function fit() {
    const to = framing()
    if (to) { Object.assign(st.current, to); st.current.cam = null }
  }

  function draw() {
    const s = st.current, c = canvas.current
    if (!c || !s.nodes) return
    const dpr = window.devicePixelRatio || 1, W = c.clientWidth, H = c.clientHeight
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr) }
    const ctx = c.getContext('2d')
    if (!ctx) return
    const now = performance.now(), still = reduced()
    let more = false                            // whether another frame is needed
    if (s.cam) {
      const t = clamp01((now - s.cam.t0) / 220), e = easeOut(t), { from, to } = s.cam
      s.x = from.x + (to.x - from.x) * e; s.y = from.y + (to.y - from.y) * e; s.k = from.k + (to.k - from.k) * e
      if (t >= 1) s.cam = null; else more = true
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, W, H)
    ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H)
    ctx.translate(s.x, s.y); ctx.scale(s.k, s.k)
    const k = s.k, sk = Math.sqrt(k)
    const path = s.path
    const focus = s.hover || s.byId?.[s.hint] || s.byId?.[s.selected] || null
    const near = focus ? s.adj[focus.id] : null
    const isNear = (id) => !focus || id === focus.id || near?.has(id)
    const selEdge = s.selected?.startsWith('edge:') ? s.selected.slice(5) : null
    const faded = (id) => s.recent && !s.recent.has(id) && !path.nodes.has(id)

    // Where each node is drawn this frame: popping out of what brought it, scaled by hover and press.
    for (const n of s.nodes) {
      n.dx = n.x; n.dy = n.y; n.sc = 1
      if (still || n.x == null) continue
      if (n._b != null && now < n._b + MOVE) {
        const m = popMove(n._b, now)
        n.dx = n._ox + (n.x - n._ox) * m; n.dy = n._oy + (n.y - n._oy) * m
        n.sc = popScale(n._b, now)
      }
      if (n._ht != null) n.sc *= 1 + 0.08 * hoverValue(n, now)
      if (n._pd != null) { n.sc *= pressScale(n, now); if (n._pu != null && !moving(n, now)) { n._pd = null; n._pu = null } }
      if (s.drag === n && s.moved) n.sc *= 1.1
      if (!more && moving(n, now)) more = true
    }

    // What went: its links and itself, shrinking toward where it hung.
    for (const g of s.ghosts) {
      const f = fade(g.t0, now)
      if (f >= 1) continue
      more = true
      const n = g.n, x = n.x + (g.tx - n.x) * f, y = n.y + (g.ty - n.y) * f
      ctx.globalAlpha = 0.5 * (1 - f)
      for (const l of g.links) {
        const o = l.source === n ? l.target : l.source
        ctx.strokeStyle = l.ls.color; ctx.lineWidth = (l.ls.width * LINE) / sk; ctx.setLineDash(NO_DASH)
        ctx.beginPath(); ctx.moveTo(o.dx ?? o.x, o.dy ?? o.y); ctx.lineTo(x, y); ctx.stroke()
      }
      ctx.globalAlpha = 1 - f
      if (n.kind === 'more') pill(ctx, n, x, y, 1 - f, k)
      else { outline(ctx, n, x, y, n.r * (1 - f)); ctx.fillStyle = KIND[n.kind]?.color || '#94a3b8'; ctx.fill() }
    }
    if (s.ghosts.length && s.ghosts.every((g) => now - g.t0 >= EXIT)) s.ghosts = []

    for (const l of s.links) {
      const a = l.source, b = l.target, ls = l.ls
      // a new link grows from its older end to its newer one
      const young = (b._b ?? -1) >= (a._b ?? -1) ? b : a, old = young === a ? b : a
      let p = 1
      if (!still && young._b != null) { p = growth(young._b, now); if (p < 1) more = true; if (p <= 0) continue }
      const on = focus && (a === focus || b === focus)
      const onPath = path.edges.has(l.key)
      const sel = selEdge === l.key
      const base = BASE[l.outcome === 'won' ? 'won' : l.rel] ?? 0.55
      ctx.globalAlpha = sel || on ? 0.9 : near ? 0.05 : onPath ? 0.85 : base * (faded(a.id) || faded(b.id) ? PAST : 1)
      ctx.strokeStyle = sel ? INK : ls.color
      ctx.lineWidth = (ls.width * LINE * (sel ? 2 : on ? 1.4 : onPath ? 1.7 : 1)) / sk
      if (ls.dash) { if (ls._k !== k) { ls._d = ls.dash.map((d) => d / sk); ls._k = k } ctx.setLineDash(ls._d) } else ctx.setLineDash(NO_DASH)
      ctx.beginPath()
      if (l.petal) {                            // fanned out of its "+N": a curve through where the capsule was
        const r = l.petal === a ? b : a, cx = r.dx + l.petal.cvx, cy = r.dy + l.petal.cvy
        const [x0, y0, x2, y2] = r === old ? [r.dx, r.dy, l.petal.dx, l.petal.dy] : [l.petal.dx, l.petal.dy, r.dx, r.dy]
        const qx = x0 + (cx - x0) * p, qy = y0 + (cy - y0) * p                   // the curve cut at p
        const ex = (1 - p) * (1 - p) * x0 + 2 * (1 - p) * p * cx + p * p * x2, ey = (1 - p) * (1 - p) * y0 + 2 * (1 - p) * p * cy + p * p * y2
        ctx.moveTo(x0, y0); ctx.quadraticCurveTo(qx, qy, ex, ey)
      } else {
        ctx.moveTo(old.dx, old.dy); ctx.lineTo(old.dx + (young.dx - old.dx) * p, old.dy + (young.dy - old.dy) * p)
      }
      ctx.stroke()
    }
    ctx.setLineDash(NO_DASH)

    for (const n of s.nodes) {
      if (n.sc <= 0 || n.dx == null) continue
      const r = n.r * n.sc
      ctx.globalAlpha = (near ? (isNear(n.id) ? 1 : 0.15) : faded(n.id) ? PAST : 1)
        * (n._b != null && !still ? clamp01((now - n._b) / 60) : 1)
      const lift = s.drag === n && s.moved && !still
      if (n.id === s.selected) {
        outline(ctx, n, n.dx, n.dy, (n.kind === 'more' ? PILL_H / 2 : r) + 5 / k); ctx.lineWidth = 2 / k; ctx.strokeStyle = INK; ctx.stroke()
      }
      if (n.id === s.busy) {                    // its neighbours are on their way: a turning ring
        const a0 = (now / 300) % (2 * Math.PI)
        ctx.beginPath(); ctx.arc(n.dx, n.dy, (n.kind === 'more' ? n.w / 2 : r) + 8 / k, a0, a0 + 4)
        ctx.lineWidth = 2 / k; ctx.strokeStyle = KIND[n.kind === 'more' ? n.of : n.kind]?.color || INK; ctx.stroke()
      }
      if (lift) { ctx.shadowColor = 'rgba(15,23,42,.35)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 4 }
      if (n.kind === 'more') pill(ctx, n, n.dx, n.dy, n.sc, k)
      else {
        if (path.expanded.has(n.id)) {          // expanded: a ring of its colour around a white gap
          outline(ctx, n, n.dx, n.dy, r + 3 / k); ctx.lineWidth = 1.6 / k; ctx.strokeStyle = KIND[n.kind]?.color || INK; ctx.stroke()
        }
        outline(ctx, n, n.dx, n.dy, r)
        ctx.fillStyle = KIND[n.kind]?.color || '#94a3b8'; ctx.fill()
        if (lift) { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0 }
        ctx.lineWidth = 1.5 / k; ctx.strokeStyle = '#fff'; ctx.stroke()      // a rim keeps touching shapes apart
      }
      if (lift) { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0 }
    }
    if ((more || (s.busy && s.byId?.[s.busy])) && !still) frame()

    // Names: a budget for what is on screen, first what is in focus, then the most connected.
    const x0 = -s.x / k, y0 = -s.y / k, x1 = (W - s.x) / k, y1 = (H - s.y) / k
    const inView = s.nodes.filter((n) => n.kind !== 'more' && n.sc > 0.5 && n.x >= x0 && n.x <= x1 && n.y >= y0 && n.y <= y1)
    const close = inView.length <= CLOSE
    const budget = Math.max(8, Math.round(W * H * NAMES_PER_PX / (close ? 2 : 1)))
    const rank = (n) => (n.id === s.selected ? 1e7 : 0) + (n.id === focus?.id ? 1e7 : 0) + (near?.has(n.id) ? 1e6 : 0)
      + (path.expanded.has(n.id) ? 1e5 : 0) + n.deg * 10 + n.r
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    ctx.lineJoin = 'round'
    const taken = []
    let shown = 0
    for (const n of inView.sort((a, b) => rank(b) - rank(a))) {
      if (shown >= budget) break
      if (!isNear(n.id)) continue
      let txt, sub = '', mono = false
      if (n.kind === 'contract') {
        if (n.id !== s.selected && n.id !== focus?.id) continue
        txt = n.expediente || n.key; mono = true
      } else if (n.kind === 'lot') {
        if (!near?.has(n.id)) continue
        txt = cut(n.name, 24)
      } else {
        txt = shortOrg(n.name, close ? 44 : 26)
        sub = close ? detail(n) : ''
      }
      if (!txt) continue
      const y = n.dy + n.r * 1.25 + 12 / k
      const font = mono ? `600 ${10.5 / k}px ${MONO}` : `${11 / k}px ${SANS}`
      ctx.font = font
      let w = ctx.measureText(txt).width
      if (sub) { ctx.font = `${10 / k}px ${SANS}`; w = Math.max(w, ctx.measureText(sub).width) }
      const box = [n.dx - w / 2, y - 10 / k, n.dx + w / 2, y + (sub ? 14 : 2) / k]
      if (taken.some((b) => !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]))) continue
      taken.push(box)
      ctx.globalAlpha = !near && faded(n.id) ? 0.7 : 1
      ctx.font = font
      halo(ctx, txt, n.dx, y, mono ? KIND.contract.color : INK, k)
      if (sub) { ctx.font = `${10 / k}px ${SANS}`; halo(ctx, sub, n.dx, y + 12 / k, '#5b6474', k) }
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
      const hit = n.kind === 'more' ? Math.abs(n.x - x) < n.w / 2 + 3 / s.k && Math.abs(n.y - y) < PILL_H / 2 + 3 / s.k
        : d < n.r * 1.25 + 4 / s.k
      if (hit && d < bd) { best = n; bd = d }
    }
    return { node: best, x, y }
  }
  // The DEALT link under the pointer, if any (only those can be chosen on the map).
  function atEdge(x, y) {
    const s = st.current
    let best = null, bd = Infinity
    for (const l of s.links) {
      if (l.rel !== 'DEALT') continue
      const d = segDist(x, y, l.source, l.target)
      if (d < (l.ls.width * LINE) / Math.sqrt(s.k) / 2 + 4 / s.k && d < bd) { best = l; bd = d }
    }
    return best
  }
  function setHover(h) {
    const s = st.current, now = performance.now()
    if (h?.id === s.hover?.id) return
    if (s.hover) { s.hover._hf = hoverValue(s.hover, now); s.hover._hv = 0; s.hover._ht = now }
    if (h) { h._hf = hoverValue(h, now); h._hv = 1; h._ht = now }
    s.hover = h
    draw(); frame()
  }
  function down(e) {
    const s = st.current, hit = at(e)
    s.moved = false
    if (hit.node) {
      s.drag = hit.node; hit.node.fx = hit.node.x; hit.node.fy = hit.node.y
      hit.node._pd = performance.now(); hit.node._pu = null; frame()
      if (!reduced()) s.sim.alphaTarget(0.2).restart()
    } else {
      s.edgeHit = atEdge(hit.x, hit.y)
      s.pan = { x: e.clientX - s.x, y: e.clientY - s.y }
    }
  }
  function move(e) {
    const s = st.current
    if (s.drag) {
      const p = at(e); s.drag.fx = p.x; s.drag.fy = p.y; s.moved = true; s.touched = true
      if (reduced()) { s.drag.x = p.x; s.drag.y = p.y; draw() }
      return
    }
    if (s.pan) { s.x = e.clientX - s.pan.x; s.y = e.clientY - s.pan.y; s.moved = true; s.touched = true; draw(); return }
    const p = at(e)
    setHover(p.node)
    canvas.current.style.cursor = p.node || atEdge(p.x, p.y) ? 'pointer' : 'grab'
  }
  function up() {
    const s = st.current
    if (s.pan && !s.moved) {
      if (s.edgeHit) onEdge?.(s.edgeHit)              // a click on a DEALT link chooses it
      else onSelect?.(null)                           // a click on the background lets go
    }
    if (s.drag) {
      s.drag._pu = performance.now(); frame()
      if (!s.moved) onOpen?.(s.drag)                 // a click on a node: select it and load its neighbours
      if (s.moved) {                                 // where it is dropped becomes its place
        s.drag.tx = s.drag.fx ?? s.drag.x; s.drag.ty = s.drag.fy ?? s.drag.y
        s.sim.force('x').x((n) => n.tx ?? n.x ?? 0); s.sim.force('y').y((n) => n.ty ?? n.y ?? 0)
      }
      if (!reduced()) { s.drag.fx = null; s.drag.fy = null }
      s.sim.alphaTarget(0)
    }
    s.drag = null; s.pan = null; s.edgeHit = null
  }
  function zoom(f, mx, my) {
    const s = st.current, c = canvas.current
    mx ??= c.clientWidth / 2; my ??= c.clientHeight / 2
    const k = Math.min(6, Math.max(0.1, s.k * f))
    s.x = mx - (mx - s.x) * k / s.k; s.y = my - (my - s.y) * k / s.k; s.k = k; s.touched = true; s.cam = null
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
        onMouseLeave={() => { up(); setHover(null) }}
        onKeyDown={keys} />
      {tools && <div className="rg-bar">{tools}</div>}
      <div className="rg-corner">
        {children}
        <div className="rg-tools">
          <button type="button" onClick={() => zoom(1.25)} aria-label="Acercar">+</button>
          <button type="button" onClick={() => zoom(0.8)} aria-label="Alejar">−</button>
          <button type="button" onClick={() => { st.current.touched = false; st.current.cam = null; fit(); draw() }}>Encajar</button>
        </div>
      </div>
      <p id="rg-keys" className="sr-only">
        Con el foco en el grafo: flechas para recorrer los nodos, Intro para cargar los vecinos del seleccionado
        o desplegar un grupo «+N», Escape para soltarlo, más y menos para acercar o alejar, cero para encajar.
        La lista junto al grafo muestra los mismos datos.
      </p>
    </div>
  )
}

function outline(ctx, n, x, y, r) {
  ctx.beginPath()
  if (KIND[n.kind]?.shape === 'diamond') {
    const d = r * 1.2
    ctx.moveTo(x, y - d); ctx.lineTo(x + d, y); ctx.lineTo(x, y + d); ctx.lineTo(x - d, y); ctx.closePath()
  } else if (n.kind === 'more') {
    const w = n.w / 2 + (r - PILL_H / 2), h = r
    ctx.roundRect ? ctx.roundRect(x - w, y - h, 2 * w, 2 * h, h) : ctx.rect(x - w, y - h, 2 * w, 2 * h)
  } else ctx.arc(x, y, r, 0, Math.PI * 2)
}

// A "+N" capsule: white, a dashed rim and its text in the colour of what it holds.
function pill(ctx, n, x, y, sc, k) {
  const color = KIND[n.of]?.color || INK, w = (n.w / 2) * sc, h = (PILL_H / 2) * sc
  ctx.beginPath()
  ctx.roundRect ? ctx.roundRect(x - w, y - h, 2 * w, 2 * h, h) : ctx.rect(x - w, y - h, 2 * w, 2 * h)
  ctx.fillStyle = '#fff'; ctx.fill()
  ctx.setLineDash([3 / Math.sqrt(k), 2 / Math.sqrt(k)]); ctx.lineWidth = 1.3 / Math.sqrt(k); ctx.strokeStyle = color; ctx.stroke()
  ctx.setLineDash(NO_DASH)
  if (sc < 0.4) return
  ctx.font = `600 ${PILL_FONT * sc}px ${SANS}`; ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  ctx.fillText(n.name, x, y + 0.5)
  ctx.textBaseline = 'alphabetic'
}
const pillWidth = (t) => (t || '').length * PILL_FONT * 0.56 + 14

function halo(ctx, t, x, y, fill, k) {
  ctx.lineWidth = 3 / k; ctx.strokeStyle = BG; ctx.strokeText(t, x, y)
  ctx.fillStyle = fill; ctx.fillText(t, x, y)
}

function segDist(x, y, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy
  const t = L ? clamp01(((x - a.x) * dx + (y - a.y) * dy) / L) : 0
  return Math.hypot(x - (a.x + t * dx), y - (a.y + t * dy))
}

/**
 * A "+N" opened: its new items (nodes stamped `bloom` with its id and not yet placed) go on an arc beyond it,
 * facing away from the node it hangs from; each remembers that node (`root`) and where the capsule was
 * (`cvx, cvy`, from the root), which its link curves through. The capsule moves on past the arc. Returns
 * what this bloom brought, with its root and capsule, as the nodes to hold in place (like rings do).
 */
export function petals(grow, nodes, links, byId) {
  const k = byId[grow.cluster], p = byId[k?.parent ?? grow.parent]
  if (!p || p.x == null) return null
  const o = k?.x != null ? k : p
  const fresh = nodes.filter((n) => n.bloom === grow.cluster && n.x == null)
  let ux = o.x - p.x, uy = o.y - p.y
  const d = Math.hypot(ux, uy)
  if (d < 1) { ux = 1; uy = 0 } else { ux /= d; uy /= d }
  const N = fresh.length, R = 60 + 5 * N, step = Math.min(0.32, 2 / Math.max(1, N)), a0 = Math.atan2(uy, ux)
  fresh.forEach((n, i) => {
    const a = a0 + (i - (N - 1) / 2) * step
    n.tx = o.x + R * Math.cos(a); n.ty = o.y + R * Math.sin(a)
    n._ox = o.x; n._oy = o.y; n.root = p.id; n.cvx = o.x - p.x; n.cvy = o.y - p.y
  })
  if (k && N) { k.tx = o.x + ux * (R + 45); k.ty = o.y + uy * (R + 45) }
  const held = new Set([p.id, ...(k ? [k.id] : []), ...fresh.map((n) => n.id), ...(grow.ids || [])])
  for (const l of links) if (fresh.some((n) => n.id === l.src || n.id === l.dst)) { held.add(l.src); held.add(l.dst) }
  return held
}

// Where a new "+N" hangs: beyond the rings when its node is the centre, else facing away from what
// surrounds its node.
function hang(n, p, c, recent, links, byId) {
  let a, dist = 55
  if (p === c && recent?.R) { a = Math.PI / 2; dist = recent.R + 50 }
  else {
    let mx = 0, my = 0, m = 0
    if (c && p !== c && c.x != null) { mx = c.x; my = c.y; m = 1 }
    else for (const l of links) {
      const o = byId[l.src === p.id ? l.dst : l.dst === p.id ? l.src : '']
      if (o?.x != null && o.kind !== 'more') { mx += o.x; my += o.y; m++ }
    }
    a = m && Math.hypot(p.x - mx / m, p.y - my / m) > 1 ? Math.atan2(p.y - my / m, p.x - mx / m) : Math.random() * 2 * Math.PI
  }
  n.tx = p.x + dist * Math.cos(a); n.ty = p.y + dist * Math.sin(a)
  n.x = n.tx; n.y = n.ty; n._ox = p.x; n._oy = p.y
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
