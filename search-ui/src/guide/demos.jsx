// search-ui/src/guide/demos.jsx — the minidemos (docs/TUTORIALS.md «Minidemos»): short loops that show a
// feature on a pared-down copy of the interface. Drawn on a 480×300 stage scaled to the box, driven by a
// clock (useLoop), not by video: crisp at any size, no files, and the copy can carry the user's own search.
// With «reducir movimiento», or `paused`, the last frame shows, still.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Bell, Sparkles } from '../icons.js'

const W = 480
const H = 300

// ── Timeline helpers ─────────────────────────────────────────────────────────
const clamp = (x) => Math.max(0, Math.min(1, x))
const ease = (x) => 1 - (1 - x) ** 3
/** 0 → 1 between a and a + d, eased. */
const p = (t, a, d = 0.35) => ease(clamp((t - a) / d))
const lerp = (a, b, k) => a + (b - a) * k
/** Comes in: fades and rises dy px. */
const enter = (t, a, d = 0.35, dy = 8) => { const k = p(t, a, d); return { opacity: k, transform: `translateY(${(1 - k) * dy}px)` } }
/** Where the cursor is: points [time, x, y], moving between them eased. */
function along(t, pts) {
  if (t <= pts[0][0]) return pts[0].slice(1)
  for (let i = 1; i < pts.length; i++) {
    const [t1, x1, y1] = pts[i]
    const [t0, x0, y0] = pts[i - 1]
    if (t <= t1) { const k = ease(clamp((t - t0) / (t1 - t0))); return [lerp(x0, x1, k), lerp(y0, y1, k)] }
  }
  return pts[pts.length - 1].slice(1)
}
const typed = (t, a, b, text) => text.slice(0, Math.round(clamp((t - a) / (b - a)) * text.length))
const nf = (x) => x.toLocaleString('es-ES')

function useReducedMotion() {
  const q = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null
  const [reduce, setReduce] = useState(!!q?.matches)
  useEffect(() => {
    if (!q) return
    const on = () => setReduce(q.matches)
    q.addEventListener?.('change', on)
    return () => q.removeEventListener?.('change', on)
  }, [q])
  return reduce
}

const frame = (cb) => (window.requestAnimationFrame ? window.requestAnimationFrame(cb) : setTimeout(() => cb(performance.now()), 33))
const cancel = (id) => (window.cancelAnimationFrame ? window.cancelAnimationFrame(id) : clearTimeout(id))

/** Seconds into the loop; the hold frame when it does not play. */
function useLoop(T, hold, play) {
  const [t, setT] = useState(play ? 0 : hold)
  useEffect(() => {
    if (!play) { setT(hold); return }
    let raf = 0
    let last = 0
    const t0 = performance.now()
    const tick = (now) => {
      if (now - last > 30) { last = now; setT(((now - t0) / 1000) % T) }
      raf = frame(tick)
    }
    raf = frame(tick)
    return () => cancel(raf)
  }, [T, hold, play])
  return t
}

function Cursor({ t, pts, clicks = [] }) {
  const [x, y] = along(t, pts)
  const c = clicks.find((tc) => t >= tc && t < tc + 0.45)
  const k = c != null ? (t - c) / 0.45 : 0
  return (
    <div className="gd-cursor" style={{ left: x, top: y, opacity: p(t, pts[0][0], 0.2) }}>
      {c != null && <span className="gd-ring" style={{ transform: `translate(-50%, -50%) scale(${0.4 + k * 1.4})`, opacity: 1 - k }} />}
    </div>
  )
}

const Bar = ({ w, style }) => <span className="gd-bar" style={{ width: w, ...style }} />

// ── M1 · Buscar por significado ─────────────────────────────────────────────
function M1({ t, query }) {
  const q = query || 'software de nóminas'
  const scores = [94, 89, 81]
  const open = p(t, 3.0, 0.4)
  return (
    <>
      <div className="gd-search" style={{ left: 24, top: 18, width: 432 }}>
        <span className="gd-search-ico" aria-hidden="true" />
        <span className="gd-search-txt">{typed(t, 0.2, 1.5, q)}<i className="gd-caret" style={{ opacity: t < 1.7 ? 1 : 0 }} /></span>
      </div>
      {scores.map((s, i) => (
        <div key={s} className="gd-card" style={{ left: 24, top: 72 + i * 50, width: 432, height: 40, ...enter(t, 1.7 + i * 0.15) }}>
          <span className="gd-score">{s}%</span>
          <Bar w={[210, 180, 230][i]} />
          <span className="gd-btn-sm" style={i === 0 && t > 2.8 ? { background: 'var(--accent)', color: '#fff' } : null}>Pliegos</span>
        </div>
      ))}
      <div className="gd-card gd-pliego" style={{ left: 24, top: 118, width: 432, height: 132, opacity: open, transform: `translateY(${(1 - open) * -10}px)` }}>
        <div className="gd-label">Criterios de adjudicación</div>
        {[['Precio', 60], ['Técnica', 40]].map(([k, v], i) => (
          <div key={k} className="gd-crit">
            <span>{k}</span>
            <span className="gd-crit-track"><span className="gd-crit-fill" style={{ width: `${v * p(t, 3.2 + i * 0.15, 0.6)}%` }} /></span>
            <b>{Math.round(v * p(t, 3.2 + i * 0.15, 0.6))}</b>
          </div>
        ))}
        <div className="gd-chips">
          {['Solvencia: 200.000 €', 'Garantía definitiva 5 %', 'Plazo: 12 meses'].map((c, i) => (
            <span key={c} className="gd-chip" style={enter(t, 3.9 + i * 0.3, 0.3, 4)}>{c}</span>
          ))}
        </div>
      </div>
      <Cursor t={t} pts={[[1.9, 300, 236], [2.7, 418, 92], [3.3, 418, 92], [4.0, 452, 236]]} clicks={[2.8]} />
    </>
  )
}

// ── M2 · Exigir o preferir ──────────────────────────────────────────────────
function M2({ t }) {
  const tabs = ['CPV', 'Ubicación', 'Presupuesto', 'Estado']
  const on = t > 0.75
  const flex = t > 2.85
  const back = p(t, 3.5, 0.5)
  const out = p(t, 1.4, 0.3)
  const count = t < 1.45 || t > 3.6 ? 1240 : 310
  const row = (i) => 16 + i * 48
  const cards = [
    { y: row(0), o: 1 },
    { y: t < 3.4 ? row(1) : row(2), o: t < 3.4 ? 1 - out : back * 0.55, tag: t >= 3.4 },
    { y: lerp(row(2), row(1), p(t, 1.5, 0.4)), o: 1 },
    { y: row(3), o: t < 3.4 ? 1 - out : p(t, 3.7, 0.5) * 0.55, tag: t >= 3.4 },
  ]
  return (
    <>
      <div className="gd-card gd-panel" style={{ left: 16, top: 12, width: 196, height: 240 }}>
        <div className="gd-count"><b>{nf(count)}</b> licitaciones</div>
        {tabs.map((x, i) => (
          <div key={x} className={`gd-tab${i === 2 && on ? ' on' : ''}`}>{x}{i === 2 && on && <span className="gd-dot" />}</div>
        ))}
        <span className="gd-chip on" style={{ ...enter(t, 1.0, 0.3, 4), alignSelf: 'flex-start' }}>Más de 100.000 €</span>
        <span className={`gd-flex${flex ? ' on' : ''}`}>≈ Flexible</span>
        <span className="gd-pen" style={enter(t, 3.0, 0.3, 4)}>Si no cumple: −30 %</span>
      </div>
      {cards.map((c, i) => (
        <div key={i} className="gd-card" style={{ left: 228, top: c.y, width: 236, height: 40, opacity: c.o }}>
          <Bar w={[150, 120, 160, 130][i]} />
          {c.tag && <span className="gd-tag">−30 %</span>}
        </div>
      ))}
      <Cursor t={t} pts={[[0.2, 160, 250], [0.65, 80, 124], [0.95, 80, 150], [2.6, 80, 150], [2.75, 70, 196], [4.4, 150, 250]]} clicks={[0.7, 1.0, 2.8]} />
    </>
  )
}

// ── M3 · Dos búsquedas, una lista ───────────────────────────────────────────
const BLUE = '#2563eb'
const CYAN = '#0891b2'
function M3({ t }) {
  const rows = [
    { c: [BLUE], w: 220 },
    { c: [CYAN], w: 180, at: 2.0 },
    { c: t > 2.6 ? [BLUE, CYAN] : [BLUE], w: 240, both: true },
    { c: [CYAN], w: 200, at: 2.3 },
    { c: [BLUE], w: 160 },
  ]
  let y = 58
  const placed = rows.map((r) => {
    const v = r.at ? p(t, r.at, 0.4) : 1
    const out = { ...r, y, v }
    y += (30 + 8) * v
    return out
  })
  return (
    <>
      <div className="gd-gtabs" style={{ left: 24, top: 16 }}>
        <span className="gd-gtab" style={{ '--g': BLUE }}><span className="gd-dot" /> Limpieza · Madrid</span>
        <span className="gd-gtab" style={{ '--g': CYAN, ...enter(t, 1.25, 0.3, 4) }}><span className="gd-dot" /> Jardinería · Toledo</span>
        <span className="gd-gadd">+</span>
      </div>
      {placed.map((r, i) => (
        <div key={i} className="gd-card" style={{ left: 24, top: r.y, width: 432, height: 30, opacity: r.v, transform: `scaleY(${0.6 + 0.4 * r.v})` }}>
          <span className="gd-marks">{r.c.map((c) => <span key={c} className="gd-mark" style={{ background: c }} />)}</span>
          <Bar w={r.w} />
        </div>
      ))}
      <div className="gd-tip" style={{ left: 250, top: placed[2].y - 30, ...enter(t, 3.6, 0.25, 4) }}>Cumple los dos filtros</div>
      <Cursor t={t} pts={[[0.3, 300, 40], [0.9, 352, 30], [1.5, 352, 30], [3.3, 48, placed[2].y + 15], [5, 48, placed[2].y + 15]]} clicks={[1.0]} />
    </>
  )
}

// ── M4 · Dilo en una frase ──────────────────────────────────────────────────
function M4({ t }) {
  const text = 'obras en plazo en Madrid'
  const chips = [['Tipo: Obras', 'Tipo'], ['Estado: En plazo', 'Estado'], ['Ubicación: Madrid', 'Ubicación']]
  const tabs = ['Tipo', 'Estado', 'Ubicación', 'CPV', 'Importe']
  const tabX = (i) => 24 + i * 88
  const busy = t > 1.75 && t < 2.35
  return (
    <>
      <div className="gd-search gd-nl" style={{ left: 24, top: 18, width: 432 }}>
        <Sparkles size={15} className="gd-spark" aria-hidden="true" />
        <span className="gd-search-txt">{typed(t, 0.2, 1.4, text)}<i className="gd-caret" style={{ opacity: t < 1.6 ? 1 : 0 }} /></span>
        <span className={`gd-go${busy ? ' busy' : ''}`}>{busy ? 'Interpretando…' : 'Interpretar'}</span>
      </div>
      <div className="gd-understood" style={{ left: 24, top: 76, ...enter(t, 2.35, 0.25, 4) }}><b>Entendido:</b></div>
      {chips.map(([label], i) => {
        const a = 3.4 + i * 0.18
        const k = p(t, a, 0.5)
        const x = lerp(112 + i * 118, tabX(i) + 4, k)
        const y = lerp(72, 150, k)
        const o = p(t, 2.45 + i * 0.18, 0.25) * (1 - p(t, a + 0.45, 0.2))
        return <span key={label} className="gd-chip on" style={{ position: 'absolute', left: x, top: y, opacity: o }}>{label}</span>
      })}
      <div className="gd-tabsrow" style={{ left: 24, top: 146 }}>
        {tabs.map((x, i) => {
          const lit = i < 3 && t > 3.4 + i * 0.18 + 0.5
          return <span key={x} className={`gd-tab inline${lit ? ' on' : ''}`} style={{ left: tabX(i) - 24 }}>{x}{lit && <span className="gd-dot" />}</span>
        })}
      </div>
      <div className="gd-count big" style={{ left: 24, top: 204, ...enter(t, 4.5, 0.3) }}><b>312</b> licitaciones</div>
      <Cursor t={t} pts={[[1.2, 300, 70], [1.6, 420, 38], [2.2, 420, 38], [3.0, 440, 230]]} clicks={[1.7]} />
    </>
  )
}

// ── M5 · Solo lo nuevo, en tu email ─────────────────────────────────────────
function M5({ t, query }) {
  const q = query || 'limpieza Madrid'
  const modal = p(t, 0.75, 0.3)
  const shrink = p(t, 2.2, 0.55)
  const daily = t > 1.45
  return (
    <>
      <div className="gd-meta" style={{ left: 24, top: 18, width: 432 }}>
        <Bar w={150} />
        <span className="gd-link">Guardar búsqueda</span>
      </div>
      {[0, 1, 2].map((i) => <div key={i} className="gd-card" style={{ left: 24, top: 52 + i * 46, width: 432, height: 36, opacity: 0.5 }}><Bar w={[220, 180, 200][i]} /></div>)}
      <span className="gd-bell" style={{ left: 432, top: 14, transform: `scale(${1 + 0.25 * Math.sin(clamp((t - 2.75) / 0.5) * Math.PI)})`, opacity: p(t, 2.6, 0.2) }} aria-hidden="true"><Bell size={18} /></span>
      <div className="gd-card gd-modal" style={{
        left: 90, top: 34, width: 300, height: 176, opacity: modal * (1 - shrink),
        transform: `translate(${shrink * 200}px, ${shrink * -60}px) scale(${lerp(0.96, 1, modal) * (1 - 0.85 * shrink)})`,
      }}>
        <div className="gd-label">Guardar búsqueda</div>
        <div className="gd-field"><small>Nombre</small><span>{q}</span></div>
        <div className={`gd-field${daily ? ' on' : ''}`}><small>Avisos por email</small><span>{daily ? 'Cada día · 8:00' : 'Cada semana'}</span></div>
        <span className="gd-btn">Guardar</span>
      </div>
      <div className="gd-card gd-mail" style={{ left: 70, top: 44, width: 340, ...enter(t, 3.0, 0.4, -16) }}>
        <div className="gd-mail-head"><b>3 licitaciones nuevas</b> para «{q}»</div>
        {[0, 1, 2].map((i) => (
          <div key={i} className="gd-mail-row" style={enter(t, 3.4 + i * 0.3, 0.3, 4)}><Bar w={[190, 160, 210][i]} /><span className="gd-new">Nueva</span></div>
        ))}
      </div>
      <Cursor t={t} pts={[[0.1, 300, 120], [0.5, 410, 24], [0.8, 410, 24], [1.35, 300, 128], [1.5, 300, 128], [1.9, 330, 182], [2.3, 330, 182], [3.0, 450, 240]]} clicks={[0.6, 1.4, 2.0]} />
    </>
  )
}

// ── M6 · Quién gana con quién ───────────────────────────────────────────────
const AUTH = '#2563eb'
const COMP = '#16a34a'
function M6({ t }) {
  const cx = 230
  const cy = 128
  const companies = [18, 12, 10, 9, 8, 7].map((r, i) => {
    const a = -Math.PI / 3 + i * (Math.PI / 3)
    return { r, x: cx + Math.cos(a) * 100, y: cy + Math.sin(a) * 92 }
  })
  const big = companies[0]
  const hover = t > 2.8
  const extra = [-0.9, -0.2, 0.5].map((a) => ({ x: big.x + Math.cos(a) * 70, y: big.y + Math.sin(a) * 62 }))
  return (
    <>
      <svg className="gd-svg" width={W} height={260} aria-hidden="true">
        {companies.map((c, i) => {
          const k = p(t, 0.8 + i * 0.2, 0.5)
          const len = Math.hypot(c.x - cx, c.y - cy)
          const dim = hover && i > 0 ? 0.25 : 1
          return <line key={`l${i}`} x1={cx} y1={cy} x2={c.x} y2={c.y} stroke="#475569" strokeOpacity={0.55 * dim}
            strokeWidth={i === 0 && hover ? 3 : 1.6} strokeDasharray={len} strokeDashoffset={len * (1 - k)} />
        })}
        {extra.map((e, i) => {
          const k = p(t, 3.9 + i * 0.2, 0.45)
          const len = Math.hypot(e.x - big.x, e.y - big.y)
          return <line key={`e${i}`} x1={big.x} y1={big.y} x2={e.x} y2={e.y} stroke="#475569" strokeOpacity={0.55} strokeWidth={1.6}
            strokeDasharray={len} strokeDashoffset={len * (1 - k)} />
        })}
        <circle cx={cx} cy={cy} r={14 * p(t, 0.1, 0.4)} fill={AUTH} />
        {companies.map((c, i) => (
          <circle key={`c${i}`} cx={c.x} cy={c.y} r={c.r * p(t, 1.1 + i * 0.2, 0.4) * (i === 0 && hover ? 1.12 : 1)} fill={COMP}
            opacity={hover && i > 0 ? 0.35 : 1} />
        ))}
        {extra.map((e, i) => <circle key={`x${i}`} cx={e.x} cy={e.y} r={8 * p(t, 4.2 + i * 0.2, 0.35)} fill={AUTH} />)}
      </svg>
      <div className="gd-tip" style={{ left: big.x - 70, top: big.y - 48, ...enter(t, 3.0, 0.25, 4) }}>4 contratos · 1,2 M€</div>
      <div className="gd-legend" style={{ left: 16, top: 236 }}>
        <span><i style={{ background: AUTH }} /> Órgano</span><span><i style={{ background: COMP }} /> Empresa</span>
      </div>
      <Cursor t={t} pts={[[2.0, 120, 230], [2.75, big.x + 4, big.y + 6], [4.6, big.x + 4, big.y + 6], [5.4, 420, 240]]} clicks={[3.6]} />
    </>
  )
}

export const DEMOS = {
  M1: { C: M1, T: 7.2, caption: 'Por significado, con los pliegos ya leídos', label: 'Una búsqueda escrita con palabras propias encuentra licitaciones y abre el resumen de sus pliegos: criterios de adjudicación, solvencia y garantía.' },
  M2: { C: M2, T: 6.6, caption: 'Lo que no cumple baja, no desaparece', label: 'Un criterio de presupuesto deja fuera dos licitaciones; al hacerlo flexible vuelven al final de la lista con una penalización del 30 %.' },
  M3: { C: M3, T: 6.4, caption: 'Dos búsquedas, una lista', label: 'Al añadir un segundo filtro, sus licitaciones se intercalan en la lista con otro color; una que cumple los dos lleva ambos.' },
  M4: { C: M4, T: 6.6, caption: 'Dilo en una frase; la IA monta el filtro', label: 'La frase «obras en plazo en Madrid» se convierte en tres criterios: tipo, estado y ubicación.' },
  M5: { C: M5, T: 7.0, caption: 'Solo lo nuevo, en tu email', label: 'Se guarda una búsqueda con avisos diarios y llega un email con tres licitaciones nuevas.' },
  M6: { C: M6, T: 6.8, caption: 'Quién gana con quién, y por cuánto', label: 'Un órgano de contratación y las empresas a las que adjudica, del tamaño de lo adjudicado; al abrir la mayor aparecen sus otros órganos.' },
}

/** A minidemo filling the width of its box. `paused`: shows the last frame (the profile's cards until hovered).
 * `at`: shows that second of the loop, still (the gallery's scrubber, demos.html). */
export default function Demo({ id, query, paused = false, at = null }) {
  const d = DEMOS[id]
  const box = useRef(null)
  const [k, setK] = useState(1)
  const reduce = useReducedMotion()
  const loop = useLoop(d?.T || 6, (d?.T || 6) - 0.9, !!d && !paused && !reduce && at == null)
  const t = at ?? loop
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const fit = () => setK((el.clientWidth || W) / W)
    fit()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  if (!d) return null
  const { C } = d
  const fade = p(t, 0, 0.25) * (1 - p(t, d.T - 0.35, 0.3))
  return (
    <div className="gd" ref={box} role="img" aria-label={d.label}>
      <div className="gd-stage" style={{ transform: `scale(${k})` }}>
        <div className="gd-scene" style={{ opacity: fade }}><C t={t} query={query} /></div>
        <div className="gd-cap">{d.caption}</div>
      </div>
    </div>
  )
}

export { H as DEMO_H, W as DEMO_W }
