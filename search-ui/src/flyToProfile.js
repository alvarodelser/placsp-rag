// "Saved" feedback: a small licitación (bookmark) or búsqueda (bell) icon leaves the button that saved it,
// flies in an arc to the profile circle in the header and lands there with a springy pulse.
// Plain DOM + Web Animations, so any click handler can call it; a no-op when there's no avatar on screen.

const ICONS = {
  // Lucide "bookmark" and "bell-plus", inlined so the flyer needs no React render
  licitacion: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>',
  busqueda: '<path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M15 8h6"/><path d="M18 5v6"/>'
    + '<path d="M20.002 14.464a9 9 0 0 0 .738.863A1 1 0 0 1 20 17H4a1 1 0 0 1-.74-1.673C4.59 13.956 6 12.499 6 8a6 6 0 0 1 9.004-5.196"/>',
}

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

function visibleAvatar() {
  for (const el of document.querySelectorAll('.user-avatar')) {
    const r = el.getBoundingClientRect()
    if (r.width && r.height) return el
  }
  return null
}

function pulse(avatar) {
  avatar.animate?.(
    [{ transform: 'scale(1)' }, { transform: 'scale(1.28)', offset: 0.35 }, { transform: 'scale(0.92)', offset: 0.7 }, { transform: 'scale(1)' }],
    { duration: 420, easing: 'ease-out' },
  )
}

export function flyToProfile(fromEl, kind = 'licitacion') {
  if (typeof document === 'undefined' || !fromEl?.getBoundingClientRect) return
  const avatar = visibleAvatar()
  if (!avatar) return
  if (reduced() || !avatar.animate) { pulse(avatar); return }

  const a = fromEl.getBoundingClientRect()
  const b = avatar.getBoundingClientRect()
  const size = 26
  const x0 = a.left + a.width / 2 - size / 2, y0 = a.top + a.height / 2 - size / 2
  const x1 = b.left + b.width / 2 - size / 2, y1 = b.top + b.height / 2 - size / 2
  // Control point pushed off the midpoint, perpendicular to the straight path, so the flight always
  // bows, even when the avatar sits straight above (or level with) the button. It bends up, or for a
  // vertical path to the left, away from the header's right corner.
  const dx = x1 - x0, dy = y1 - y0
  const len = Math.hypot(dx, dy) || 1
  let nx = dy / len, ny = -dx / len
  if (ny > 0 || (Math.abs(ny) < 1e-3 && nx > 0)) { nx = -nx; ny = -ny }
  const bend = Math.max(70, len * 0.3)
  const cx = (x0 + x1) / 2 + nx * bend, cy = (y0 + y1) / 2 + ny * bend

  const flyer = document.createElement('div')
  flyer.className = 'fly-to-profile'
  flyer.setAttribute('aria-hidden', 'true')
  flyer.innerHTML = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${ICONS[kind] || ICONS.licitacion}</svg>`
  document.body.appendChild(flyer)

  // Sample the quadratic Bézier; the easing is applied to t so the icon accelerates into the avatar
  const N = 24
  const frames = []
  for (let i = 0; i <= N; i++) {
    const p = i / N
    const t = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2
    const x = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t ** 2 * x1
    const y = (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t ** 2 * y1
    const s = p < 0.15 ? 1 + (p / 0.15) * 0.25 : 1.25 - ((p - 0.15) / 0.85) * 0.75
    frames.push({ transform: `translate(${x}px, ${y}px) scale(${s})`, opacity: p > 0.92 ? (1 - p) / 0.08 : 1, offset: p })
  }
  const anim = flyer.animate(frames, { duration: 700, easing: 'linear', fill: 'forwards' })
  const done = () => { flyer.remove(); pulse(avatar) }
  anim.onfinish = done
  anim.oncancel = () => flyer.remove()
}
