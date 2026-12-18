// search-ui/src/red/GraphCanvas.jsx — the contracting network on a canvas, drawn as the pilot draws its
// graph: authorities (blue) and companies (green) are circles sized by their links, a contract is the
// graphite diamond between them sized by its amount, a lot a small light-grey diamond. A public body is one
// blue dot (model.js mergePublic): what it wins comes in at a green arc on its rim. Links are light grey and
// leave an organization in its colour (model.js rootOf), a bid that did not win dashed; «depende de» is a
// blue drop, wide at the dependent; a contract opened into its lots sits on a pale grey wash with them; in
// the organizations view one DEALT link per authority and company, thicker the more contracts. What a page left out is a "+N" capsule (kind
// "more") at the end of its node's dial: opening it brings the next items onto the same dial, in order.
// Names (names.js, by rules): what was expanded (the history) keeps its name on the map whatever else is
// there, a little bolder: those are the landmarks. The rest share a budget for the screen, in order of
// importance: what is selected or pointed at, its neighbours, then the most connected organizations and, close
// up, the largest contracts. A contract is named by a short title, with its expediente below it close up.
// Layout (`arrange`): the node expanded (`layout.center`) gets a dial. Its items sit on it in the server's
// order (`layout.items`: most recent, largest… first), clockwise from 12 o'clock — the whole circle for the
// first node, half a circle facing away from the rest of the network after that, the node stepping out to
// make room — on as many rings as they need at a readable spacing; what they lead to (a contract's
// companies, its authority) on a ring beyond, facing them. A contract's lots sit close round it, each facing
// the companies that took part in it, which go on the dial lot by lot. Nodes already drawn elsewhere and the path
// explored stay put. An expansion comes out like a clock hand going round (anim.js), fast; what changes
// place (another order, a page more) glides there; what goes shrinks toward where it hung. Nothing fades at
// rest: pointing at a node dims what is not linked to it, except the path explored (`path`).
// Mouse: click a node to select it (the page then loads its neighbours), drag it to move it (its dial comes
// along, its other neighbours a little, on springs; an expanded node stays), drag the
// background to pan, wheel to zoom; click a DEALT link to choose it. Keyboard (the canvas takes focus):
// arrows go through the nodes, Enter loads the selected one's neighbours (or opens a "+N"), Esc lets go,
// +/− zoom, 0 fits. `popup` (the page's detail card, which says the same in buttons and links, for screen
// readers) docks in the corner of the canvas that hides least of the network, never on what is selected; what
// ties them is no line but the node's ring, a ping when it is chosen, again when the pointer enters the card
// (which then lights the node as pointing at it would), and a marker on the canvas's edge when it is off screen. `api` (a ref) gets {focus(id), hint(id)}: centre
// the camera on a node, or point it out.
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { forceSimulation, forceCollide, forceX, forceY } from 'd3-force'
import { shortContract, shortOrg } from '../names.js'
import { KIND, labelColor, linkStyle, nodeColor, pairKey, relLabel, rootOf } from './model.js'
import { EXIT, MOVE, clamp01, clockDelay, easeOut, fade, growth, hoverValue, moving, popMove, popScale, pressScale, stagger } from './anim.js'

const ORDER = { authority: 0, contract: 1, lot: 2, company: 3, more: 4 }
const NAMES_PER_PX = 1 / 26000      // names a screen carries: one per this many square pixels
const CLOSE = 25                    // nodes in view below which a name gets a line of detail
const BG = '#fbfbfc', INK = '#0f172a', GREEN = KIND.company.color, LIGHT = '#cbd5e1', WASH_LOTS = '#eceef2'
const MONO = '"IBM Plex Mono", ui-monospace, Menlo, monospace'
const SANS = 'Inter, system-ui, sans-serif'

// The dial: free arc between two items, least and most radius of the first ring, the step to the next
// ring when one is full, the distance to the ring beyond, and the arc used once there is a network around.
const GAP = 16, MIN_R = 95, MAX_R = 250, RING = 46, BEYOND = 105, SECTOR = Math.PI
const LOT_R = 22                    // a contract's lots: this far out from its edge
const LINE = 0.85                   // lines are drawn a little thinner than the legend's
const MIN_PX = 1                    // and never thinner than this on screen
const BASE = 0.9                    // a link's resting opacity, the same for all
const DIM = 0.2, DIM_PATH = 0.75    // pointing at a node: what is not linked to it, and the path explored
const PILL_H = 16, PILL_FONT = 9.5
const ROOT = 16                     // the coloured start of a link, in screen pixels
const ARC_W = 3.2                   // the green arc on a public body's rim, in screen pixels
const NO_DASH = []
const NO_PATH = { nodes: new Set(), edges: new Set(), expanded: new Set() }
const PING = 650                    // the ripple out of a node when it is selected
const SPOTS = ['tr', 'br', 'tl', 'bl']   // where the popup may dock, the first preferred

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
const radius = (n) => (n.kind === 'contract' ? 3 + Math.min(6, Math.max(0, (Math.log10(n.amount || 1e4) - 4) * 1.5))
  : n.kind === 'lot' ? 3.5 : n.kind === 'more' ? PILL_H / 2 : 5 + 2 * Math.log2(1 + n.deg))
const raf = (f) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(f) : 0)

export default function GraphCanvas({ graph, layout, selected, busy, onSelect, onOpen, onVisit, onEdge, onClear, path, hint, api, tools, children, popup, height = 600, label, view }) {
  const canvas = useRef(null)
  const menu = useRef(null)
  const pop = useRef(null)
  const corner = useRef(null)
  const tip = useRef(null)
  const st = useRef({ x: 0, y: 0, k: 1, hover: null, drag: null, pan: null, touched: false, nodes: [], links: [], adj: {}, ghosts: [], mem: new Map(),
    sig: new Map(), dial: new Map(), owner: new Map() })
  st.current.selected = selected
  st.current.view = view          // which links' vocabulary (model.js linkStyle): the views of organizations have their own
  st.current.busy = busy
  st.current.path = path || NO_PATH
  st.current.hint = hint

  const { nodes, links, job, grown } = useMemo(() => {
    const s = st.current
    const prev = Object.fromEntries(s.nodes.map((n) => [n.id, n]))
    const nodes = graph.nodes.map((n) => {
      let o = prev[n.id]
      if (!o && s.mem.has(n.id)) { o = s.mem.get(n.id); o._b = null; o._m = null; o._ox = null; o._oy = null }   // back: where it was
      if (!o) o = {}
      if (!prev[n.id]) o._new = true
      return Object.assign(o, n, { deg: 0 })
    })
    const byId = Object.fromEntries(nodes.map((n) => [n.id, n]))
    const links = graph.edges.filter((e) => byId[e.src] && byId[e.dst])
      .map((e) => ({ ...e, source: byId[e.src], target: byId[e.dst], key: pairKey(e.src, e.dst), ls: linkStyle(e, view), _v: view }))
    for (const l of links) { byId[l.src].deg++; byId[l.dst].deg++ }
    for (const n of nodes) { n.r = radius(n); if (n.kind === 'more') n.w = pillWidth(n.name) }
    for (const l of links) l.roots = rootOf(l, (id) => byId[id]?.kind)
    const placed = nodes.filter((n) => n.x != null)
    const c = byId[graph.center]
    if (c && c.x == null) {                    // a node come from a search: beside what is there, or at the middle
      if (placed.length) { c.x = Math.max(...placed.map((n) => n.x)) + 260; c.y = placed.reduce((a, n) => a + n.y, 0) / placed.length }
      else { c.x = 0; c.y = 0 }
      c.tx = c.x; c.ty = c.y
    }
    // The centre's dial, laid out again only when what hangs from it, or its order, changed.
    let job = null
    if (c) {
      const items = layout?.center === c.id ? layout.items || [] : []
      const around = links.filter((l) => l.src === c.id || l.dst === c.id).map((l) => (l.src === c.id ? l.dst : l.src)).sort()
      const sig = `${items.join(',')}#${around.join(',')}`
      // (also when one of them has no place: a render thrown away, as React's strict mode does, kept the places)
      if (s.sig.get(c.id) !== sig || around.some((id) => byId[id].x == null)) {
        const fixed = new Set([...s.path.nodes, ...s.path.expanded])
        fixed.delete(c.id)
        job = arrange(c, nodes, links, byId, { items, fixed, owner: s.owner, dial: s.dial.get(c.id), first: !s.sig.has(c.id) })
        s.sig.set(c.id, sig); s.dial.set(c.id, { start: job.start, span: job.span })
        for (const id of job.ids.keys()) if (id !== c.id) s.owner.set(id, c.id)
        // What the dial placed goes there: a new node is drawn coming out of what it hangs from, one that
        // was elsewhere glides over (anim.js times both, round the dial).
        for (const id of job.ids.keys()) {
          const n = byId[id]
          if (n.x == null) { n.x = n.tx; n.y = n.ty; n._ox = n._px ?? c.x; n._oy = n._py ?? c.y; continue }
          if (Math.hypot(n.x - n.tx, n.y - n.ty) > 2) { n._mx = n.dx ?? n.x; n._my = n.dy ?? n.y; n._glide = true; n.x = n.tx; n.y = n.ty }
        }
      }
    }
    // What has no place yet (a bidder's "+N", what a filter redraw brought back) starts beside a neighbour.
    for (const n of nodes) {
      if (n.x != null) { if (n.tx == null) { n.tx = n.x; n.ty = n.y } continue }
      if (n.kind === 'more' && byId[n.parent]?.x != null) { hang(n, byId[n.parent], c); continue }
      const l = links.find((x) => (x.src === n.id && byId[x.dst].x != null) || (x.dst === n.id && byId[x.src].x != null))
      const m = l && byId[l.src === n.id ? l.dst : l.src]
      if (m) { const a = Math.random() * 2 * Math.PI; n.x = m.x + Math.cos(a) * 60; n.y = m.y + Math.sin(a) * 60; n._ox = m.x; n._oy = m.y }
      else { n.x = c?.x ?? 0; n.y = (c?.y ?? 0) + 80 }
      n.tx = n.x; n.ty = n.y
    }
    for (const n of nodes) { n.tenders = 0; n.won = 0 }
    for (const l of links) {
      const a = byId[l.src], b = byId[l.dst]
      if (b.kind === 'contract') a.tenders++
      if (a.kind === 'contract') b.tenders++
      if (l.outcome === 'won') a.won++
    }
    return { nodes, links, job, grown: placed.length > 0 }
  }, [graph]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const s = st.current, now = performance.now(), still = reduced()
    const byId = Object.fromEntries(nodes.map((n) => [n.id, n]))
    // What went shrinks toward a neighbour that stays (or the centre) and is then dropped; its place is
    // remembered, should it come back.
    s.ghosts = s.ghosts.filter((g) => !byId[g.n.id])
    for (const n of s.nodes) {
      if (byId[n.id]) continue
      if (s.mem.size > 4 * nodes.length + 1000) s.mem.delete(s.mem.keys().next().value)
      s.mem.set(n.id, n); s.owner.delete(n.id)
      if (still || n.x == null) continue
      const to = [...(s.adj[n.id] || [])].map((id) => byId[id]).find(Boolean) || byId[graph.center] || n
      s.ghosts.push({ n, t0: now, tx: to.x, ty: to.y, links: s.links.filter((l) => l.source === n || l.target === n) })
    }
    s.nodes = nodes; s.links = links; s.center = graph.center
    s.byId = byId
    s.adj = {}
    for (const l of links) { (s.adj[l.src] ||= new Set()).add(l.dst); (s.adj[l.dst] ||= new Set()).add(l.src) }
    s.order = [...nodes].sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || (a.name || '').localeCompare(b.name || ''))
    // Each node is held at its place; the simulation only keeps them from overlapping (and lets a drag move one).
    const sim = forceSimulation(nodes)
      .force('collide', forceCollide((n) => (n.kind === 'more' ? n.w / 2 + 3 : n.r * 1.3 + 4)).strength(0.8))
      .force('x', forceX((n) => n.tx ?? n.x ?? 0).strength(0.45))
      .force('y', forceY((n) => n.ty ?? n.y ?? 0).strength(0.45))
      .alpha(0.35).alphaDecay(0.08)
    // Timing: round the dial for what it placed, a few ms apart for the rest.
    const fresh = nodes.filter((n) => n._new)
    for (const n of fresh) delete n._new
    if (still) { for (const n of nodes) { n._b = null; n._m = null; n._glide = false } }
    else {
      const rest = []
      for (const n of fresh) {
        const at = job?.ids.get(n.id)
        if (at) n._b = now + clockDelay(at.frac, at.tier, job.count)
        else rest.push(n)
      }
      const at = stagger(rest, byId[graph.center], now)
      for (const n of rest) { n._b = at.get(n.id); if (n._ox == null) { n._ox = n.x; n._oy = n.y } }
      for (const n of nodes) {
        if (!n._glide) continue
        const w = job?.ids.get(n.id)
        n._m = now + (w ? clockDelay(w.frac, w.tier, job.count) : 0); n._glide = false
      }
    }
    // The camera glides at once to where it is all going; once the reader has moved it, it stays, unless
    // what was just opened (its dial) would land out of frame: then it goes to that.
    const opened = job ? [...job.ids.keys()] : graph.center ? [graph.center] : []
    if (grown && !still) {
      const to = s.touched ? inFrame(opened) : framing(true)
      if (to) s.cam = { from: { x: s.x, y: s.y, k: s.k }, to, t0: now }
    }
    if (still) {
      sim.stop(); for (let i = 0; i < 120; i++) sim.tick()
      if (!s.touched) fit(); else if (grown) { const to = inFrame(opened); if (to) Object.assign(s, to) }
      draw()
    }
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
  useEffect(() => { ping(); if (!selected) st.current.popHover = false }, [selected]) // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => { place() })              // the popup's size may have changed with what it says
  useEffect(() => {
    const on = () => draw()
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }) // eslint-disable-line react-hooks/exhaustive-deps
  // The canvas's own box changes too, without the window's: the history opening beside it.
  const redraw = useRef(null)
  redraw.current = draw
  useEffect(() => {
    if (typeof ResizeObserver !== 'function' || !canvas.current) return undefined
    const ro = new ResizeObserver(() => redraw.current?.())
    ro.observe(canvas.current)
    return () => ro.disconnect()
  }, [])
  useEffect(() => () => { if (st.current.raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(st.current.raf) }, [])

  // The camera, for the history: glide to a node (keeping the zoom, at least near 1), or point one out.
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
      focusCanvas() { canvas.current?.focus() },
    }
  }

  // The selected node sends out a ripple: when it is chosen, and when the pointer reaches its card.
  function ping() {
    const s = st.current
    s.pingAt = reduced() ? null : performance.now()
    draw(); frame()
  }
  function popEnter() { st.current.popHover = true; ping() }
  function popLeave() { st.current.popHover = false; draw() }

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
    const ml = Math.max(m, (menu.current?.offsetWidth || 0) + 24)      // the menu in the top left corner is not in the way
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const n of ns) {
      const x = ahead ? n.tx ?? n.x : n.x, y = ahead ? n.ty ?? n.y : n.y
      x0 = Math.min(x0, x - n.r); y0 = Math.min(y0, y - n.r); x1 = Math.max(x1, x + n.r); y1 = Math.max(y1, y + n.r)
    }
    const k = Math.min(1.6, Math.max(0.12, Math.min((W - ml - m) / (x1 - x0 || 1), (H - 2 * m) / (y1 - y0 || 1))))
    return { k, x: ml + (W - ml - m) / 2 - k * (x0 + x1) / 2, y: H / 2 - k * (y0 + y1) / 2 }
  }
  // A camera that brings these nodes (where they are going) into frame, or null when they already are in it:
  // centred on them, zoomed out only as far as they need.
  function inFrame(ids) {
    const s = st.current, c = canvas.current
    const ns = ids.map((id) => s.byId?.[id]).filter((n) => n && (n.tx ?? n.x) != null)
    if (!c || !ns.length) return null
    const W = c.clientWidth, H = c.clientHeight, m = 40
    const ml = Math.max(m, (menu.current?.offsetWidth || 0) + 24)
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const n of ns) {
      const x = n.tx ?? n.x, y = n.ty ?? n.y
      x0 = Math.min(x0, x - n.r); y0 = Math.min(y0, y - n.r); x1 = Math.max(x1, x + n.r); y1 = Math.max(y1, y + n.r)
    }
    const sx = (x) => s.x + s.k * x, sy = (y) => s.y + s.k * y
    if (sx(x0) >= ml && sx(x1) <= W - m && sy(y0) >= m && sy(y1) <= H - m) return null
    const k = Math.max(0.12, Math.min(s.k, (W - ml - m) / (x1 - x0 || 1), (H - 2 * m) / (y1 - y0 || 1)))
    return { k, x: ml + (W - ml - m) / 2 - k * (x0 + x1) / 2, y: H / 2 - k * (y0 + y1) / 2 }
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
    // Pointing at a node (or at a step of the history) dims what is not linked to it; selecting one does not.
    const sel = s.byId?.[s.selected] || null
    const focus = s.hover || s.byId?.[s.hint] || (s.popHover ? sel : null)
    const ref = focus || sel
    const near = ref ? s.adj[ref.id] : null
    const isNear = (id) => !ref || id === ref.id || near?.has(id)
    const lit = (id) => !focus || id === focus.id || s.adj[focus.id]?.has(id)
    const selEdge = s.selected?.startsWith('edge:') ? s.selected.slice(5) : null

    // Where each node is drawn this frame: popping out of what brought it, scaled by hover and press.
    for (const n of s.nodes) {
      n.dx = n.x; n.dy = n.y; n.sc = 1
      if (still || n.x == null) continue
      if (n._b != null && now < n._b + MOVE) {
        const m = popMove(n._b, now)
        n.dx = n._ox + (n.x - n._ox) * m; n.dy = n._oy + (n.y - n._oy) * m
        n.sc = popScale(n._b, now)
      } else if (n._m != null) {                // gliding to a new place, when its turn on the dial comes
        if (now >= n._m + MOVE) { n._m = null; n._mx = null } else {
          const m = now < n._m ? 0 : popMove(n._m, now)
          n.dx = n._mx + (n.x - n._mx) * m; n.dy = n._my + (n.y - n._my) * m
        }
      }
      if (n._ht != null) n.sc *= 1 + 0.08 * hoverValue(n, now)
      if (n._pd != null) { n.sc *= pressScale(n, now); if (n._pu != null && !moving(n, now)) { n._pd = null; n._pu = null } }
      if (s.drag === n && s.moved) n.sc *= 1.1
      if (!more && moving(n, now)) more = true
    }
    place()

    // What went: its links and itself, shrinking toward where it hung.
    for (const g of s.ghosts) {
      const f = fade(g.t0, now)
      if (f >= 1) continue
      more = true
      const n = g.n, x = n.x + (g.tx - n.x) * f, y = n.y + (g.ty - n.y) * f
      ctx.globalAlpha = 0.5 * (1 - f)
      for (const l of g.links) {
        const o = l.source === n ? l.target : l.source
        ctx.strokeStyle = l.ls.color; ctx.lineWidth = Math.max(MIN_PX / k, (l.ls.width * LINE) / sk); ctx.setLineDash(NO_DASH)
        ctx.beginPath(); ctx.moveTo(o.dx ?? o.x, o.dy ?? o.y); ctx.lineTo(x, y); ctx.stroke()
      }
      ctx.globalAlpha = 1 - f
      if (n.kind === 'more') pill(ctx, n, x, y, 1 - f, k)
      else { outline(ctx, n, x, y, n.r * (1 - f)); ctx.fillStyle = nodeColor(n) || '#94a3b8'; ctx.fill() }
    }
    if (s.ghosts.length && s.ghosts.every((g) => now - g.t0 >= EXIT)) s.ghosts = []

    // A contract opened into its lots: a pale grey wash under it and them, one shape (opaque, so the parts
    // do not darken where they overlap).
    ctx.globalAlpha = 1; ctx.fillStyle = WASH_LOTS; ctx.strokeStyle = WASH_LOTS; ctx.lineCap = 'round'; ctx.setLineDash(NO_DASH)
    for (const [ct, lots] of lotGroups(s)) {
      ctx.lineWidth = 2 * (ct.r * ct.sc + 5)
      for (const lo of lots) { ctx.beginPath(); ctx.moveTo(ct.dx, ct.dy); ctx.lineTo(lo.dx, lo.dy); ctx.stroke() }
      ctx.beginPath(); ctx.arc(ct.dx, ct.dy, ct.r * ct.sc * 1.2 + 9, 0, TAU); ctx.fill()
      for (const lo of lots) { ctx.beginPath(); ctx.arc(lo.dx, lo.dy, lo.r * lo.sc * 1.2 + 7, 0, TAU); ctx.fill() }
    }
    ctx.lineCap = 'butt'

    for (const l of s.links) {
      if (l._v !== s.view) { l.ls = linkStyle(l, s.view); l._v = s.view }
      const a = l.source, b = l.target, ls = l.ls
      // a new link grows from its older end to its newer one
      const young = (b._b ?? -1) >= (a._b ?? -1) ? b : a, old = young === a ? b : a
      let p = 1
      if (!still && young._b != null) { p = growth(young._b, now); if (p < 1) more = true; if (p <= 0) continue }
      const on = ref && (a === ref || b === ref)
      const onPath = path.edges.has(l.key)
      const chosen = selEdge === l.key
      const base = BASE
      ctx.globalAlpha = chosen || on ? 0.95 : focus ? (onPath ? DIM_PATH : 0.07) : onPath ? 0.9 : base
      if (ls.drop) {                               // «depende de»: the blue drop, from the dependent (src) to its superior
        const ex = a.dx + (b.dx - a.dx) * p, ey = a.dy + (b.dy - a.dy) * p
        drop(ctx, a.dx, a.dy, a.r * a.sc, ex, ey, p >= 1 ? b.r * b.sc : 0, ls.color, onPath || chosen)
        continue
      }
      ctx.strokeStyle = chosen || onPath ? INK : rooted(ctx, l, old, young, k) || ls.color
      ctx.lineWidth = Math.max(MIN_PX / k, (ls.width * LINE * (chosen ? 2 : on ? 1.5 : onPath ? 1.8 : 1)) / sk)
      if (ls.dash && !onPath) { if (ls._k !== k) { ls._d = ls.dash.map((d) => d / sk); ls._k = k } ctx.setLineDash(ls._d) } else ctx.setLineDash(NO_DASH)
      const ex = old.dx + (young.dx - old.dx) * p, ey = old.dy + (young.dy - old.dy) * p
      if (ls.double && !onPath) {                // «es la misma entidad»: two thin lines side by side (=)
        const len = Math.hypot(ex - old.dx, ey - old.dy) || 1, g = Math.max(1.6 / k, ctx.lineWidth * 1.4)
        const nx = (-(ey - old.dy) / len) * g, ny = ((ex - old.dx) / len) * g
        ctx.beginPath()
        ctx.moveTo(old.dx + nx, old.dy + ny); ctx.lineTo(ex + nx, ey + ny)
        ctx.moveTo(old.dx - nx, old.dy - ny); ctx.lineTo(ex - nx, ey - ny)
        ctx.stroke()
      } else {
        ctx.beginPath(); ctx.moveTo(old.dx, old.dy); ctx.lineTo(ex, ey); ctx.stroke()
      }
    }
    ctx.setLineDash(NO_DASH)
    ctx.globalAlpha = 1

    for (const n of s.nodes) {
      if (n.sc <= 0 || n.dx == null) continue
      const r = n.r * n.sc
      ctx.globalAlpha = (lit(n.id) ? 1 : path.nodes.has(n.id) ? DIM_PATH : DIM)
        * (n._b != null && !still ? clamp01((now - n._b) / 60) : 1)
      const lift = s.drag === n && s.moved && !still
      if (n.id === s.selected) {
        const rr = (n.kind === 'more' ? PILL_H / 2 : r) + 5 / k
        if (s.pingAt != null && now - s.pingAt < PING) {   // a ripple in its colour, out and gone
          const t = (now - s.pingAt) / PING, a = ctx.globalAlpha
          outline(ctx, n, n.dx, n.dy, rr + easeOut(t) * 22 / k)
          ctx.globalAlpha = a * 0.55 * (1 - t); ctx.lineWidth = 3 / k
          ctx.strokeStyle = (n.kind === 'more' ? KIND[n.of]?.color : nodeColor(n)) || INK; ctx.stroke()
          ctx.globalAlpha = a; more = true
        }
        outline(ctx, n, n.dx, n.dy, rr); ctx.lineWidth = 2 / k; ctx.strokeStyle = INK; ctx.stroke()
      }
      if (n.id === s.busy) {                    // its neighbours are on their way: a turning ring
        const a0 = (now / 300) % (2 * Math.PI)
        ctx.beginPath(); ctx.arc(n.dx, n.dy, (n.kind === 'more' ? n.w / 2 : r) + 8 / k, a0, a0 + 4)
        ctx.lineWidth = 2 / k; ctx.strokeStyle = (n.kind === 'more' ? KIND[n.of]?.color : nodeColor(n)) || INK; ctx.stroke()
      }
      if (lift) { ctx.shadowColor = 'rgba(15,23,42,.35)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 4 }
      if (n.kind === 'more') pill(ctx, n, n.dx, n.dy, n.sc, k)
      else {
        if (path.expanded.has(n.id)) {          // expanded: a ring of its colour around a white gap
          outline(ctx, n, n.dx, n.dy, r + 3 / k); ctx.lineWidth = 1.6 / k; ctx.strokeStyle = nodeColor(n) || INK; ctx.stroke()
        }
        outline(ctx, n, n.dx, n.dy, r)
        ctx.fillStyle = nodeColor(n) || '#94a3b8'; ctx.fill()
        if (lift) { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0 }
        ctx.lineWidth = 1.5 / k; ctx.strokeStyle = '#fff'; ctx.stroke()      // a rim keeps touching shapes apart
        // a public body that wins: the green arc its wins come in at, outside any ring round it
        if (n.empresa) winArc(ctx, n, s, r + (n.id === s.selected ? 6 : path.expanded.has(n.id) ? 4 : 0) / k, k)
      }
      if (lift) { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0 }
    }
    if ((more || (s.busy && s.byId?.[s.busy])) && !still) frame()

    // Names: those of the history first, kept (sticky); then a budget for what is on screen, by importance.
    const x0 = -s.x / k, y0 = -s.y / k, x1 = (W - s.x) / k, y1 = (H - s.y) / k
    const inView = s.nodes.filter((n) => n.kind !== 'more' && n.sc > 0.5 && n.x >= x0 && n.x <= x1 && n.y >= y0 && n.y <= y1)
    const close = inView.length <= CLOSE
    const budget = Math.max(8, Math.round(W * H * NAMES_PER_PX / (close ? 2 : 1)))
    const sticky = (n) => path.expanded.has(n.id)
    const rank = (n) => (sticky(n) ? 1e8 : 0) + (n.id === s.selected ? 1e7 : 0) + (n.id === focus?.id ? 1e7 : 0) + (near?.has(n.id) ? 1e6 : 0)
      + (n.kind === 'contract' ? n.r : n.deg * 10 + n.r)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    ctx.lineJoin = 'round'
    const taken = []
    let shown = 0
    for (const n of inView.sort((a, b) => rank(b) - rank(a))) {
      const keep = sticky(n), named = keep || n.id === s.selected || n.id === focus?.id
      if (!keep && shown >= budget) break
      if (!keep && (!isNear(n.id) || !lit(n.id))) continue
      let txt, sub = '', subMono = false
      if (n.kind === 'contract') {
        // close up, or a neighbour of what is pointed at, a contract may take a name; else only when it is named
        if (!named && !(close && (near?.has(n.id) || !ref))) continue
        txt = shortContract(n.name, close || named ? 40 : 28)
        if (close && n.expediente && n.expediente !== txt) { sub = n.expediente; subMono = true }
      } else if (n.kind === 'lot') {
        if (!near?.has(n.id) && !named) continue
        txt = cut(n.name, 24)
      } else {
        txt = shortOrg(n.name, close ? 44 : 26)
        sub = close ? detail(n) : ''
      }
      if (!txt) continue
      const lx = n.dx, y = n.dy + n.r * 1.25 + 12 / k
      const font = `${keep ? 600 : 400} ${11 / k}px ${SANS}`
      const subFont = subMono ? `500 ${9.5 / k}px ${MONO}` : `${10 / k}px ${SANS}`
      ctx.font = font
      let w = ctx.measureText(txt).width
      if (sub) { ctx.font = subFont; w = Math.max(w, ctx.measureText(sub).width) }
      const box = [lx - w / 2, y - 10 / k, lx + w / 2, y + (sub ? 14 : 2) / k]
      if (taken.some((b) => !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]))) continue
      taken.push(box)
      // a kept name of something not linked to what is pointed at steps back, but stays
      ctx.globalAlpha = keep && !lit(n.id) ? 0.45 : 1
      ctx.font = font
      halo(ctx, txt, lx, y, labelColor(n), k)
      if (sub) { ctx.font = subFont; halo(ctx, sub, lx, y + 12 / k, '#5b6474', k) }
      if (!keep) shown++
    }
    ctx.globalAlpha = 1
    offscreen(ctx, sel, W, H)
  }

  // The selected node out of view: a small arrow in its colour on the canvas's edge, pointing to it.
  function offscreen(ctx, n, W, H) {
    const s = st.current
    if (!n || n.dx == null) return
    const sx = s.x + s.k * n.dx, sy = s.y + s.k * n.dy, m = 14
    if (sx >= 0 && sx <= W && sy >= 0 && sy <= H) return
    const cx = W / 2, cy = H / 2, dx = sx - cx, dy = sy - cy
    const f = Math.min((W / 2 - m) / Math.abs(dx || 1e-9), (H / 2 - m) / Math.abs(dy || 1e-9))
    const x = cx + dx * f, y = cy + dy * f, a = Math.atan2(dy, dx)
    ctx.setTransform(window.devicePixelRatio || 1, 0, 0, window.devicePixelRatio || 1, 0, 0)
    ctx.save(); ctx.translate(x, y); ctx.rotate(a)
    ctx.beginPath(); ctx.moveTo(7, 0); ctx.lineTo(-5, -6); ctx.lineTo(-2, 0); ctx.lineTo(-5, 6); ctx.closePath()
    ctx.fillStyle = (n.kind === 'more' ? KIND[n.of]?.color : nodeColor(n)) || INK; ctx.fill()
    ctx.lineWidth = 1.5; ctx.strokeStyle = '#fff'; ctx.stroke()
    ctx.restore()
  }

  // The popup docks in a corner of the canvas, away from what is selected: of the corners free of the menus,
  // the one that hides least of the network on screen (the selected node and its neighbours count most). It
  // moves only for a clearly better corner, and glides there (CSS). Run every frame, as things move.
  function place() {
    const el = pop.current, c = canvas.current, s = st.current
    if (!el || !c) return
    const W = c.clientWidth, H = c.clientHeight, w = el.offsetWidth, h = el.offsetHeight, m = 10
    const box = (e) => (e ? [e.offsetLeft, e.offsetTop, e.offsetLeft + e.offsetWidth, e.offsetTop + e.offsetHeight] : null)
    const bar = box(menu.current), tools = box(corner.current)
    const over = (a, b) => b && !(a[2] <= b[0] || a[0] >= b[2] || a[3] <= b[1] || a[1] >= b[3])
    // what to keep in view: the selected node (or edge's ends) above all, then its neighbours
    const key = new Set(), near = new Set()
    if (s.selected?.startsWith('edge:')) {
      const l = s.links.find((x) => x.key === s.selected.slice(5))
      if (l) { key.add(l.source.id); key.add(l.target.id) }
    } else if (s.byId?.[s.selected]) key.add(s.selected)
    for (const id of key) for (const o of s.adj[id] || []) near.add(o)
    const spots = {}
    for (const p of SPOTS) {
      let left = p[1] === 'r' ? W - w - m : m, top = p[0] === 't' ? m : H - h - m
      if (p[1] === 'l' && p[0] === 't' && bar) top = bar[3] + m          // below the menu, if it fits
      if (p[1] === 'r' && p[0] === 'b' && tools) top = tools[1] - h - m  // above the zoom buttons
      left = Math.max(m, left); top = Math.max(m, Math.min(top, H - h - m))
      const r = [left, top, left + w, top + h]
      let cost = (over(r, bar) ? 1e6 : 0) + (over(r, tools) ? 1e6 : 0)
      const pad = 14
      for (const n of s.nodes) {
        if (n.dx == null || n.sc <= 0) continue
        const sx = s.x + s.k * n.dx, sy = s.y + s.k * n.dy, rr = n.r * s.k + pad
        if (sx + rr < r[0] || sx - rr > r[2] || sy + rr < r[1] || sy - rr > r[3]) continue
        cost += key.has(n.id) ? 1e4 : near.has(n.id) ? 25 : 1
      }
      spots[p] = { left, top, cost }
    }
    let best = s.spot && spots[s.spot] ? s.spot : SPOTS[0]
    for (const p of SPOTS) if (spots[p].cost < spots[best].cost * 0.6 - 2 || (spots[best].cost >= 1e4 && spots[p].cost < spots[best].cost)) best = p
    s.spot = best
    const first = !el.dataset.spot                // a new card appears in its place, without gliding there
    if (first) el.style.transition = 'none'
    el.dataset.spot = best
    el.style.transform = `translate(${Math.round(spots[best].left)}px, ${Math.round(spots[best].top)}px)`
    if (first) { void el.offsetWidth; el.style.transition = '' }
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
  // The DEALT link under the pointer, if any (only those can be chosen on the map); with `any`, any link.
  function atEdge(x, y, any = false) {
    const s = st.current
    let best = null, bd = Infinity
    for (const l of s.links) {
      if (!any && l.rel !== 'DEALT') continue
      if (l.source.x == null || l.target.x == null) continue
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
      const g = hit.node
      s.drag = g; s.grab = g; s.grabOff = { x: 0, y: 0 }
      g.fx = g.x; g.fy = g.y
      s.from = { x: g.x, y: g.y }; s.follow = followers(g)
      hit.node._pd = performance.now(); hit.node._pu = null; frame()
      if (!reduced()) s.sim.alphaTarget(0.2).restart()
    } else {
      s.edgeHit = atEdge(hit.x, hit.y)
      s.pan = { x: e.clientX - s.x, y: e.clientY - s.y }
    }
  }
  function move(e) {
    const s = st.current
    if (tip.current && (s.drag || s.pan)) tip.current.hidden = true
    if (s.drag) {
      const g = s.grab, p = at(e), px = p.x - s.grabOff.x, py = p.y - s.grabOff.y
      g.fx = px; g.fy = py; s.moved = true; s.touched = true
      // what hangs from it comes along, its other neighbours a little, on springs
      const dx = px - s.from.x, dy = py - s.from.y
      for (const f of s.follow) { f.n.tx = f.x + f.w * dx; f.n.ty = f.y + f.w * dy }
      if (s.follow.length) { s.sim.force('x').x((n) => n.tx ?? n.x ?? 0); s.sim.force('y').y((n) => n.ty ?? n.y ?? 0) }
      if (reduced()) { g.x = px; g.y = py; for (const f of s.follow) { f.n.x = f.n.tx; f.n.y = f.n.ty } draw() }
      return
    }
    if (s.pan) { s.x = e.clientX - s.pan.x; s.y = e.clientY - s.pan.y; s.moved = true; s.touched = true; draw(); return }
    const p = at(e)
    setHover(p.node)
    canvas.current.style.cursor = p.node || atEdge(p.x, p.y) ? 'pointer' : 'grab'
    showTip(p.node ? null : atEdge(p.x, p.y, true), e)
  }
  // Pointing at a link: what kind of link it is, in a small label by the pointer.
  function showTip(l, e) {
    const el = tip.current
    if (!el) return
    const text = l && relLabel(l)
    if (!text) { el.hidden = true; return }
    const r = canvas.current.getBoundingClientRect()
    el.textContent = text
    el.hidden = false
    const x = Math.min(e.clientX - r.left + 12, r.width - el.offsetWidth - 6), y = e.clientY - r.top + 14
    el.style.transform = `translate(${Math.round(Math.max(6, x))}px, ${Math.round(y)}px)`
  }
  // Who moves with a dragged node, and how much: its dial (what it laid out, and a neighbour hanging from
  // it alone) all the way, its other neighbours a third; an expanded node stays where it is.
  function followers(n) {
    const s = st.current, out = []
    for (const m of s.nodes) {
      if (m === n || m.x == null || s.path.expanded.has(m.id)) continue
      const near = s.adj[n.id]?.has(m.id)
      const w = s.owner.get(m.id) === n.id || (near && (s.adj[m.id]?.size ?? 0) <= 1) ? 0.92 : near ? 0.33 : 0
      if (w) out.push({ n: m, w, x: m.tx ?? m.x, y: m.ty ?? m.y })
    }
    return out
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
      const g = s.grab
      if (s.moved) {                                 // where it is dropped becomes its place
        g.tx = g.fx ?? g.x; g.ty = g.fy ?? g.y
        s.sim.force('x').x((n) => n.tx ?? n.x ?? 0); s.sim.force('y').y((n) => n.ty ?? n.y ?? 0)
      }
      if (!reduced()) { g.fx = null; g.fy = null }
      s.sim.alphaTarget(0)
    }
    s.drag = null; s.grab = null; s.pan = null; s.edgeHit = null; s.follow = []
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
        onDoubleClick={(e) => { const n = at(e).node; if (n) onVisit?.(n) }}
        onMouseLeave={() => { up(); setHover(null); if (tip.current) tip.current.hidden = true }}
        onKeyDown={keys} />
      <div className="rg-tip" ref={tip} role="tooltip" hidden />
      <div className="rg-bar" ref={menu}>{tools}{children}</div>
      {popup && <div className="rg-pop" ref={pop} onMouseEnter={popEnter} onMouseLeave={popLeave}>{popup}</div>}
      <div className="rg-corner" ref={corner}>
        <div className="rg-tools">
          <button type="button" onClick={() => zoom(1.25)} aria-label="Acercar">+</button>
          <button type="button" onClick={() => zoom(0.8)} aria-label="Alejar">−</button>
          <button type="button" onClick={() => { st.current.touched = false; st.current.cam = null; fit(); draw() }}>Encajar</button>
          {onClear && <button type="button" onClick={onClear}>Limpiar</button>}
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

// ── Public bodies, links and washes ─────────────────────────────────────────
// A link's stroke: light grey, in its organization's colour for its first ROOT pixels at the end(s) that have
// one (model.js rootOf) — one stroke, one width. Null when it has none (the plain colour then).
function rooted(ctx, l, from, to, k) {
  if (!l.roots?.length) return null
  const L = Math.hypot(to.dx - from.dx, to.dy - from.dy)
  if (!L) return null
  const g = ctx.createLinearGradient(from.dx, from.dy, to.dx, to.dy)
  let a0 = null, a1 = null
  for (const r of l.roots) {
    const n = r.end === 'src' ? l.source : l.target, near = n === from
    const rim = (n.r * (n.sc || 1) + (r.arc ? ARC_W / k : 0)) / L, f = Math.min(0.45, rim + ROOT / k / L)
    if (near) a0 = { c: r.color, f } ; else a1 = { c: r.color, f }
  }
  g.addColorStop(0, a0 ? a0.c : LIGHT)
  if (a0) { g.addColorStop(Math.max(0, a0.f - ROOT / k / L), a0.c); g.addColorStop(a0.f, LIGHT) }
  if (a1) { g.addColorStop(1 - a1.f, LIGHT); g.addColorStop(Math.min(1, 1 - a1.f + ROOT / k / L), a1.c) }
  g.addColorStop(1, a1 ? a1.c : LIGHT)
  return g
}

// «Depende de»: a straight ribbon that grows out of the dependent (as wide as most of its dot), thins quickly
// then slowly, and ends round and thin short of its superior, fading in from pale. `ink`: on the path explored.
function drop(ctx, ax, ay, ra, bx, by, rb, color, ink) {
  const L = Math.hypot(bx - ax, by - ay)
  if (L < 1) return
  const ux = (bx - ax) / L, uy = (by - ay) / L, nx = -uy, ny = ux
  const w0 = Math.min(ra * 1.3, 8.5), w1 = Math.max(1.6, w0 * 0.24), t1 = Math.max(0, L - rb - 1.5 - w1 / 2), N = 16
  ctx.beginPath()
  for (let i = 0; i <= N; i++) {
    const q = i / N, d = t1 * q, w = w0 + (w1 - w0) * (1 - (1 - q) ** 1.6)
    ctx[i ? 'lineTo' : 'moveTo'](ax + ux * d + (nx * w) / 2, ay + uy * d + (ny * w) / 2)
  }
  const ex = ax + ux * t1, ey = ay + uy * t1, ang = Math.atan2(ny, nx)
  ctx.arc(ex, ey, w1 / 2, ang, ang + Math.PI, false)
  for (let i = N; i >= 0; i--) {
    const q = i / N, d = t1 * q, w = w0 + (w1 - w0) * (1 - (1 - q) ** 1.6)
    ctx.lineTo(ax + ux * d - (nx * w) / 2, ay + uy * d - (ny * w) / 2)
  }
  ctx.closePath()
  if (ink) ctx.fillStyle = color                // on the path explored: solid
  else {
    const g = ctx.createLinearGradient(ax, ay, bx, by)
    g.addColorStop(0, tint(color, 0.5)); g.addColorStop(1, color)
    ctx.fillStyle = g
  }
  ctx.fill()
}

// The green arc on a public body's rim: over the directions its wins come in from (the smallest arc that
// holds them all), a little wider; a single one gets a short arc. None while it has no win drawn.
function winArc(ctx, n, s, r, k) {
  const as = []
  for (const l of s.links) {
    if (!l.win) continue
    const me = l.winEnd === 'src' ? l.source : l.target
    if (me !== n) continue
    const o = me === l.source ? l.target : l.source
    if (o.dx == null) continue
    as.push(Math.atan2(o.dy - n.dy, o.dx - n.dx))
  }
  if (!as.length) return
  as.sort((a, b) => a - b)
  let gap = -1, at = 0
  for (let i = 0; i < as.length; i++) {
    const d = (i + 1 < as.length ? as[i + 1] : as[0] + TAU) - as[i]
    if (d > gap) { gap = d; at = i }
  }
  const pad = 0.18, a0 = as.length === 1 ? as[0] - 0.3 : as[(at + 1) % as.length] - pad
  const a1 = as.length === 1 ? as[0] + 0.3 : as[at] + (at + 1 === as.length ? 0 : TAU) + pad - (as.length > 1 && at + 1 < as.length ? 0 : 0)
  const end = as.length === 1 ? a1 : a0 + Math.min(TAU - 0.2, TAU - gap + 2 * pad)
  ctx.beginPath(); ctx.arc(n.dx, n.dy, r + ARC_W / k / 2 + 0.75 / k, a0, end)
  ctx.lineWidth = ARC_W / k; ctx.lineCap = 'round'; ctx.strokeStyle = GREEN; ctx.stroke(); ctx.lineCap = 'butt'
}

// The contracts drawn with their lots round them (two or more), and those lots.
function lotGroups(s) {
  const out = new Map()
  for (const l of s.links) {
    if (l.rel !== 'HAS_LOT') continue
    const ct = l.source, lo = l.target
    if (ct.dx == null || lo.dx == null || ct.sc <= 0 || lo.sc <= 0) continue
    if (!out.has(ct)) out.set(ct, [])
    out.get(ct).push(lo)
  }
  for (const [ct, lots] of out) if (lots.length < 2) out.delete(ct)
  return out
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

// A "+N" capsule: a pale tint of the colour of what it holds, a dashed rim and its text in that colour.
function pill(ctx, n, x, y, sc, k) {
  const color = KIND[n.of]?.color || INK, w = (n.w / 2) * sc, h = (PILL_H / 2) * sc
  ctx.beginPath()
  ctx.roundRect ? ctx.roundRect(x - w, y - h, 2 * w, 2 * h, h) : ctx.rect(x - w, y - h, 2 * w, 2 * h)
  ctx.fillStyle = tint(color); ctx.fill()
  ctx.setLineDash([3 / Math.sqrt(k), 2 / Math.sqrt(k)]); ctx.lineWidth = 1.3 / Math.sqrt(k); ctx.strokeStyle = color; ctx.stroke()
  ctx.setLineDash(NO_DASH)
  if (sc < 0.4) return
  ctx.font = `600 ${PILL_FONT * sc}px ${SANS}`; ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  ctx.fillText(n.name, x, y + 0.5)
  ctx.textBaseline = 'alphabetic'
}
// `hex` mixed with white (opaque, so the lines under a capsule do not show through it).
export function tint(hex, a = 0.12) {
  const n = parseInt(String(hex).replace('#', ''), 16)
  if (Number.isNaN(n)) return '#fff'
  const mix = (c) => Math.round(255 + (c - 255) * a)
  return `rgb(${mix((n >> 16) & 255)}, ${mix((n >> 8) & 255)}, ${mix(n & 255)})`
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

// Where a "+N" with no place on a dial hangs: facing away from the centre, beyond its node.
function hang(n, p, c) {
  const a = c && c !== p && c.x != null && Math.hypot(p.x - c.x, p.y - c.y) > 1 ? Math.atan2(p.y - c.y, p.x - c.x) : Math.PI / 2
  n.tx = p.x + 55 * Math.cos(a); n.ty = p.y + 55 * Math.sin(a)
  n.x = n.tx; n.y = n.ty; n._ox = p.x; n._oy = p.y
}

const TAU = 2 * Math.PI
const wrap = (a) => ((a % TAU) + TAU) % TAU

/**
 * The dial of node `c`: places (tx, ty) for what hangs from it, and the order they come in.
 * First ring: c's neighbours in `items` order (the server's ranking), then the rest (its authority, lots,
 * winners first), then its "+N"; clockwise from `start` over `span` — the whole circle (from 12 o'clock) the
 * first time when nothing else is drawn, else half a circle facing away from the rest of the network, c
 * stepping out that way first so its dial does not land on its neighbours. A ring holds what fits at GAP
 * spacing; past MAX_R the rest go on further rings. The ring beyond: what the first ring leads to (a
 * contract's companies and authority, a contract's "+N" bidders), each facing what it is linked to, spread so
 * none overlap. Left alone: nodes in `fixed` (the path explored) and nodes another dial placed (`owner`).
 * `dial` repeats an earlier start and span, so another order or a page more keeps the dial where it was.
 * An órgano's dial is in sectors (`sectors`): its superior first, then what it won (at its green arc), then
 * the rest; on a whole circle each sector gets an angle by how many it holds, the superior up.
 * Returns {ids: id → {tier, frac (0 → 1 round the dial)}, count (first ring), start, span, R}.
 */
export function arrange(c, nodes, links, byId, { items = [], fixed = new Set(), owner = new Map(), dial, first = true } = {}) {
  const adj = {}
  for (const l of links) { (adj[l.src] ||= new Set()).add(l.dst); (adj[l.dst] ||= new Set()).add(l.src) }
  const won = new Set(links.filter((l) => l.outcome === 'won').map((l) => l.src))
  const own = adj[c.id] || new Set()
  const free = (n) => n && n !== c && !fixed.has(n.id) && (n.x == null || !owner.has(n.id) || owner.get(n.id) === c.id)
  const rank = new Map(items.map((id, i) => [id, i]))
  const kindRank = (n) => (n.kind === 'authority' ? 0 : lotRank.has(n.id) ? 1 : won.has(n.id) ? 2 : 3)
  // What it won from its superior (an encargo) comes to it even from the superior's dial: it goes on the drop.
  const supIds = new Set(c.kind === 'authority' ? links.filter((l) => l.rel === 'PART_OF' && l.src === c.id).map((l) => l.dst) : [])
  const mine = (n) => free(n) || (n && n.kind === 'contract' && !fixed.has(n.id) && supIds.has(owner.get(n.id))
    && links.some((l) => l.win && (l.src === n.id || l.dst === n.id) && (l.winEnd === 'src' ? l.src : l.dst) === c.id))
  const ring0 = [...own].map((id) => byId[id]).filter(mine)
  // A contract's lots sit close round it; the companies that took part in them go on the dial, lot by lot.
  const lots = ring0.filter((n) => n.kind === 'lot').sort((a, b) => String(a.key ?? a.id).localeCompare(String(b.key ?? b.id), 'es', { numeric: true }))
  const lotRank = new Map()
  lots.forEach((lo, i) => { for (const id of adj[lo.id] || []) if (id !== c.id && !lotRank.has(id)) lotRank.set(id, i) })
  const viaLots = [...lotRank.keys()].map((id) => byId[id]).filter((n) => n && !own.has(n.id) && n.kind !== 'more' && free(n))
  const t0 = [...ring0.filter((n) => n.kind !== 'more' && n.kind !== 'lot'), ...viaLots]
    .sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9) || kindRank(a) - kindRank(b)
      || (lotRank.get(a.id) ?? -1) - (lotRank.get(b.id) ?? -1) || (a.name || '').localeCompare(b.name || ''))
  t0.push(...ring0.filter((n) => n.kind === 'more'))
  const sec = c.kind === 'authority' ? sectorsOf(c, t0, links, byId) : null
  const groups = sec?.groups
  if (sec) t0.splice(0, t0.length, ...groups.flatMap((g) => g.ns), ...sec.enc)
  const in0 = new Set(t0.map((n) => n.id))
  for (const lo of lots) in0.add(lo.id)
  const t1 = []
  for (const n of t0) {
    for (const id of adj[n.id] || []) {
      const m = byId[id]
      if (m && id !== c.id && !in0.has(id) && !own.has(id) && !t1.includes(m) && free(m) && (m.kind !== 'more' || in0.has(m.parent))) t1.push(m)
    }
  }
  const job = new Set([...in0, ...t1.map((n) => n.id)])
  const size = (n) => (n.kind === 'more' ? n.w : 2 * n.r * (n.kind === 'contract' || n.kind === 'lot' ? 1.2 : 1)) + GAP
  const sum = (ns) => ns.reduce((a, n) => a + size(n), 0)

  // The dial's arc: as before, or away from the rest of the network, or the whole circle.
  let start = -Math.PI / 2, span = TAU, away = null
  const others = nodes.filter((n) => n !== c && n.x != null && !job.has(n.id))
  if (others.length) {
    let mx = 0, my = 0
    for (const o of others) { mx += o.x; my += o.y }
    mx /= others.length; my /= others.length
    if (Math.hypot(c.x - mx, c.y - my) > 1) away = Math.atan2(c.y - my, c.x - mx)
  }
  if (dial) ({ start, span } = dial)
  else if (away != null) { span = SECTOR; start = away - span / 2 }
  // A superior drawn already (the reader came from it): the dial opens round it, clockwise, its cone left free.
  const supOut = sec?.sup && !t0.includes(sec.sup) ? sec.sup : null
  if (supOut) { start = Math.atan2(supOut.y - c.y, supOut.x - c.x) + SECT_CONE / 2; span = TAU - SECT_CONE }

  // The first ring(s), in order round the dial.
  const ids = new Map()
  let R = Math.max(MIN_R + c.r, Math.min(MAX_R, sum(t0) / span))
  const rings0 = []
  for (let i = 0; i < t0.length;) {
    let j = i, used = 0
    while (j < t0.length && (j === i || used + size(t0[j]) <= span * R)) used += size(t0[j++])
    rings0.push({ R, part: t0.slice(i, j), from: i })
    i = j
    if (i < t0.length) R += RING
  }
  const outer = R
  const R1 = Math.max(outer + BEYOND, sum(t1) / TAU)
  // A first expansion amid a network: c steps out along its way, so the dial and the ring beyond clear it.
  let cx = c.x, cy = c.y
  if (first && away != null && others.length && !dial && t0.some((n) => n.kind !== 'more')) {
    const d = t1.length ? R1 : outer
    cx = c.x + Math.cos(away) * d * 0.9; cy = c.y + Math.sin(away) * d * 0.9
    c.tx = cx; c.ty = cy
    ids.set(c.id, { tier: 0, frac: 0 })
  }
  const full = span >= TAU - 1e-6
  // An órgano on the whole circle, its sectors on one ring: each its own angle.
  const supAt = (n) => [n.tx ?? n.x, n.ty ?? n.y]
  const up = supOut ? Math.atan2(supAt(supOut)[1] - cy, supAt(supOut)[0] - cx) : start
  const sect = groups && (full || supOut) && rings0.length === 1 && groups.length > 1 && sectorAngles(groups, up, size, rings0[0].R)
  if (sect) {
    const r = sect.R
    t0.forEach((n, k) => {
      const a = sect.at.get(n)
      if (a == null) return                       // an encargo: its row is laid out below
      n.tx = cx + r * Math.cos(a); n.ty = cy + r * Math.sin(a); n._px = cx; n._py = cy
      ids.set(n.id, { tier: 0, frac: k / t0.length, a })
    })
  }
  for (const { R: r, part, from } of sect ? [] : rings0.map((x) => ({ ...x, part: x.part.filter((n) => !sec?.enc.includes(n)) }))) {
    part.forEach((n, k) => {
      const f = full ? k / part.length : (k + 0.5) / part.length
      const a = start + f * span
      n.tx = cx + r * Math.cos(a); n.ty = cy + r * Math.sin(a); n._px = cx; n._py = cy
      ids.set(n.id, { tier: 0, frac: (from + k) / t0.length, a })
    })
  }
  // Encargos from its superior: a row across the middle of the drop, on the green (clockwise) side.
  if (sec?.enc.length) {
    const sup = sec.sup, [sx, sy] = sup === supOut ? supAt(sup) : [sup.tx, sup.ty]
    const L = Math.hypot(sx - cx, sy - cy) || 1, ux = (sx - cx) / L, uy = (sy - cy) / L, nx = -uy, ny = ux
    const mx = (cx + sx) / 2, my = (cy + sy) / 2
    let d = 26
    sec.enc.forEach((n, k) => {
      d += size(n) / 2
      n.tx = mx + nx * d; n.ty = my + ny * d; n._px = cx; n._py = cy
      ids.set(n.id, { tier: 0, frac: k / t0.length, a: Math.atan2(n.ty - cy, n.tx - cx) })
      d += size(n) / 2
    })
  }
  // The lots, close round the contract, each facing the companies that took part in it.
  if (lots.length) {
    const rl = Math.max(c.r + LOT_R, sum(lots) / TAU)
    lots.forEach((lo, i) => {
      const as = [...(adj[lo.id] || [])].filter((id) => id !== c.id).map((id) => ids.get(id)?.a
        ?? (byId[id]?.x != null ? Math.atan2(byId[id].y - cy, byId[id].x - cx) : null)).filter((a) => a != null)
      lo._a = as.length ? Math.atan2(as.reduce((a, x) => a + Math.sin(x), 0), as.reduce((a, x) => a + Math.cos(x), 0))
        : start + ((i + 0.5) / lots.length) * span
    })
    spread(lots, rl, size)
    for (const lo of lots) {
      lo.tx = cx + rl * Math.cos(lo._a); lo.ty = cy + rl * Math.sin(lo._a); lo._px = cx; lo._py = cy
      ids.set(lo.id, { tier: 0, frac: 0, a: lo._a })
      delete lo._a
    }
  }
  // The ring beyond, each facing what it hangs from.
  for (const n of t1) {
    const ps = (n.kind === 'more' ? [n.parent] : [...(adj[n.id] || [])]).map((id) => ids.get(id)?.a).filter((a) => a != null)
    n._a = ps.length ? Math.atan2(ps.reduce((a, x) => a + Math.sin(x), 0), ps.reduce((a, x) => a + Math.cos(x), 0))
      : n.x != null ? Math.atan2(n.y - cy, n.x - cx) : start
  }
  spread(t1, R1, size)
  for (const n of t1) {
    const p = (n.kind === 'more' ? [n.parent] : [...(adj[n.id] || [])]).map((id) => byId[id]).find((m) => m && ids.has(m.id))
    n.tx = cx + R1 * Math.cos(n._a); n.ty = cy + R1 * Math.sin(n._a)
    n._px = p?.tx ?? cx; n._py = p?.ty ?? cy
    ids.set(n.id, { tier: 1, frac: full ? wrap(n._a - start) / TAU : clamp01(wrap(n._a - start) / span), a: n._a })
    delete n._a
  }
  return { ids, count: t0.length, start, span, R: t1.length ? R1 : outer }
}

// An órgano's first ring in sectors, in order clockwise: its superior (`sup`, a PART_OF it hangs from), what it
// won (`win`, the links mergePublic moved to it), then the rest (`own`; "+N" last). A superior already drawn
// elsewhere (not on this dial) keeps its sector, empty, so the others open round it. What it won from that
// superior (encargos, as a rule) is `enc`: a row across the drop, not on the dial. Null when there is only
// one sector and no encargo.
const SECT_GAP = (8 * Math.PI) / 180, SECT_MIN = (16 * Math.PI) / 180, SECT_CONE = (34 * Math.PI) / 180
export function sectorsOf(c, t0, links, byId = {}) {
  const sup = new Set(), win = new Set()
  for (const l of links) {
    if (l.rel === 'PART_OF' && l.src === c.id) sup.add(l.dst)
    if (l.win && (l.winEnd === 'src' ? l.src : l.dst) === c.id) win.add(l.winEnd === 'src' ? l.dst : l.src)
  }
  const supNs = t0.filter((n) => sup.has(n.id))
  const top = supNs[0] || [...sup].map((id) => byId[id]).find((n) => n && n.x != null) || null
  const bySup = new Set(top ? links.filter((l) => l.src === top.id || l.dst === top.id).map((l) => (l.src === top.id ? l.dst : l.src)) : [])
  const enc = t0.filter((n) => !sup.has(n.id) && win.has(n.id) && bySup.has(n.id))
  const groups = [
    { kind: 'sup', ns: supNs },
    { kind: 'win', ns: t0.filter((n) => !sup.has(n.id) && win.has(n.id) && !enc.includes(n)) },
    { kind: 'own', ns: t0.filter((n) => !sup.has(n.id) && !win.has(n.id)) },
  ].filter((g) => g.ns.length || (g.kind === 'sup' && top))
  return groups.length > 1 || enc.length ? { groups, sup: top, enc } : null
}
// The angle of each node of `groups` round a whole circle from `start` (up): the superior's sector a fixed cone
// centred on start (or, with none, the first sector centred there), the others clockwise after it, each an
// angle by how many it holds, never under SECT_MIN, SECT_GAP between them. Its radius: at least R0, enough for
// the fullest sector (up to MAX_R). Null when they do not fit, so the caller lays out plain rings.
export function sectorAngles(groups, start, size, R0) {
  const free = TAU - groups.length * SECT_GAP - (groups[0].kind === 'sup' ? SECT_CONE : 0)
  const rest = groups.filter((g) => g.kind !== 'sup')
  const N = rest.reduce((a, g) => a + g.ns.length, 0)
  const span = new Map()
  let floored = new Set()
  for (let it = 0; it < 4; it++) {
    const left = free - floored.size * SECT_MIN, n = rest.filter((g) => !floored.has(g)).reduce((a, g) => a + g.ns.length, 0)
    const next = new Set(floored)
    for (const g of rest) span.set(g, floored.has(g) ? SECT_MIN : (left * g.ns.length) / (n || 1))
    for (const g of rest) if (span.get(g) < SECT_MIN) next.add(g)
    if (next.size === floored.size) break
    floored = next
  }
  if (N === 0 && groups.length < 2) return null
  let R = R0
  for (const g of rest) R = Math.max(R, g.ns.reduce((a, n) => a + size(n), 0) / span.get(g))
  if (groups[0].kind === 'sup') R = Math.max(R, groups[0].ns.reduce((a, n) => a + size(n), 0) / SECT_CONE)
  if (R > MAX_R) return null
  const at = new Map()
  const lay = (g, a0, w) => g.ns.forEach((n, k) => at.set(n, a0 + ((k + 0.5) / g.ns.length) * w))
  let a = start
  if (groups[0].kind === 'sup') { lay(groups[0], start - SECT_CONE / 2, SECT_CONE); a = start + SECT_CONE / 2 + SECT_GAP }
  else a = start - span.get(rest[0]) / 2
  for (const g of rest) { lay(g, a, span.get(g)); a += span.get(g) + SECT_GAP }
  return { at, R }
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
