// search-ui/src/red/anim.js — the canvas's motion, short and physical rather than floaty: a node pops in with
// a small overshoot from where it hangs, its link growing out to it; what goes shrinks and fades toward
// where it hung; a node swells a little under the pointer, squashes when pressed and springs back when let
// go. Times in ms; pure, so the timing is tested without a browser. GraphCanvas keeps the per-node state.
export const ENTER = 160, MOVE = 190, EDGE = 120, EXIT = 110, HOVER = 80, PRESS = 70, RELEASE = 220
export const STEP = 8, SPREAD = 150         // stagger between new nodes, and the most it may add up to

export const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t)
export const easeOut = (t) => 1 - (1 - t) ** 3
export const easeIn = (t) => t * t * t
export const easeOutBack = (t, s = 1.70158) => 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2   // peaks ~1.1

// What changed between two drawings: the ids that came and those that went.
export function diff(prev, next) {
  const p = new Set(prev), n = new Set(next)
  return { born: next.filter((id) => !p.has(id)), died: prev.filter((id) => !n.has(id)) }
}

// When each new node starts: the centre first, then contracts, lots, authorities, companies and clusters,
// nearest to the centre first; a few ms apart, all within SPREAD. Returns id → start time.
const RANK = { contract: 1, lot: 2, authority: 3, company: 4, more: 5 }
export function stagger(nodes, center, now = 0) {
  const cx = center?.x ?? 0, cy = center?.y ?? 0
  const d = (n) => Math.hypot((n.tx ?? n.x ?? cx) - cx, (n.ty ?? n.y ?? cy) - cy)
  const order = [...nodes].sort((a, b) => (b.id === center?.id) - (a.id === center?.id)
    || (RANK[a.kind] || 6) - (RANK[b.kind] || 6) || d(a) - d(b))
  const step = Math.min(STEP, SPREAD / Math.max(1, order.length))
  return new Map(order.map((n, i) => [n.id, now + i * step]))
}

// A node's scale as it pops in (0 before it starts, overshooting to ~1.1, then 1).
export const popScale = (b, now) => {
  const t = (now - b) / ENTER
  return t <= 0 ? 0 : t >= 1 ? 1 : Math.max(0, easeOutBack(t))
}
// How far along its way out (0 → 1, with the overshoot) a new node is drawn.
export const popMove = (b, now) => {
  const t = (now - b) / MOVE
  return t <= 0 ? 0 : t >= 1 ? 1 : easeOutBack(t)
}
// How much of a new link is drawn.
export const growth = (b, now) => clamp01((now - b) / EDGE)
// A node on its way out: 0 just gone, 1 vanished.
export const fade = (d, now) => easeIn(clamp01((now - d) / EXIT))

// Hover: `n._hv` the target (0 or 1), `n._hf` where it started, `n._ht` when.
export function hoverValue(n, now) {
  if (n._ht == null) return 0
  return n._hf + (n._hv - n._hf) * easeOut(clamp01((now - n._ht) / HOVER))
}
// Press: `n._pd` when pressed, `n._pu` when let go; squashed to 0.92, then a spring back with an overshoot.
export function pressScale(n, now) {
  if (n._pd == null) return 1
  if (n._pu == null) return 1 - 0.08 * easeOut(clamp01((now - n._pd) / PRESS))
  const t = clamp01((now - n._pu) / RELEASE)
  return t >= 1 ? 1 : 0.92 + 0.08 * easeOutBack(t, 3)
}
// Whether any of a node's own motions is still running at `now`.
export const moving = (n, now) => (n._b != null && now < n._b + MOVE) || (n._ht != null && now < n._ht + HOVER)
  || (n._pd != null && now < (n._pu == null ? n._pd + PRESS : n._pu + RELEASE))
