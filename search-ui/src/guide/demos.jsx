// search-ui/src/guide/demos.jsx — the minidemos: short loops that show a
// feature on a pared-down copy of the interface. Drawn on a 480×300 stage scaled to the box, driven by a
// clock (useLoop), not by video: crisp at any size, no files, and the copy can carry the user's own search.
// The pieces copy the app's own: the result card (ResultCard), the filter panel (FilterWorkspace), the
// digest email (search-api/digest.py) and the network's side panel (red/Details).
// With «reducir movimiento», or `paused`, the hold frame shows, still.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { KIND } from '../red/model.js'
import { Bell, Bookmark, ExternalLink, FileText, Mail, Euro, FileSignature, Layers, ListChecks, LoaderCircle, MapPin, Search, Sparkles } from '../icons.js'
import { INCLUDE_COLORS } from '../filters.js'
import { SLOTS } from '../components/profile/charts.jsx'

const W = 480
const H = 300

// ── Timeline helpers ─────────────────────────────────────────────────────────
const clamp = (x) => Math.max(0, Math.min(1, x))
const ease = (x) => 1 - (1 - x) ** 3
/** Ease-out with a small overshoot: labels and tags land with a bounce. */
const backOut = (x) => 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2
/** Minimum-jerk profile: speeds up and slows down smoothly, as a hand does. */
const smooth = (x) => x * x * x * (x * (6 * x - 15) + 10)
const k01 = (t, a, d) => clamp((t - a) / d)
/** 0 → 1 between a and a + d, eased. */
const p = (t, a, d = 0.35) => ease(k01(t, a, d))
const lerp = (a, b, k) => a + (b - a) * k
/** Comes in: fades and rises dy px. */
const enter = (t, a, d = 0.35, dy = 8) => { const k = p(t, a, d); return { opacity: k, transform: `translateY(${(1 - k) * dy}px)` } }
/** Pops in: fades and grows past its size, then settles. */
const pop = (t, a, d = 0.3) => { const k = k01(t, a, d); return { opacity: ease(Math.min(1, k * 2)), transform: `scale(${0.7 + 0.3 * backOut(k)})` } }
const typed = (t, a, b, text) => text.slice(0, Math.round(clamp((t - a) / (b - a)) * text.length))
const nf = (x) => x.toLocaleString('es-ES', { useGrouping: 'always' })
/** A count rolling from a to b between t0 and t0 + d, on a log scale so it slows as it lands. */
const roll = (t, t0, d, a, b) => Math.round(Math.exp(lerp(Math.log(a), Math.log(b), smooth(k01(t, t0, d)))))
const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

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

const frame = (cb) => (window.requestAnimationFrame ? window.requestAnimationFrame(cb) : setTimeout(() => cb(performance.now()), 16))
const cancel = (id) => (window.cancelAnimationFrame ? window.cancelAnimationFrame(id) : clearTimeout(id))

/** Seconds into the loop; the hold frame when it does not play. */
function useLoop(T, hold, play) {
  const [t, setT] = useState(play ? 0 : hold)
  useEffect(() => {
    if (!play) { setT(hold); return }
    let raf = 0
    const t0 = performance.now()
    const tick = (now) => { setT(((now - t0) / 1000) % T); raf = frame(tick) }
    raf = frame(tick)
    return () => cancel(raf)
  }, [T, hold, play])
  return t
}

// ── The cursor ───────────────────────────────────────────────────────────────
// It is there only to act. Each act is [time, x, y, kind, …]: a 'tap' presses at that time (it arrives a beat
// before); a 'drag' presses there and, held down, moves to [x2, y2] in `dur` s ([t, x, y, 'drag', x2, y2, dur]);
// a 'hover' rests there from that time. Between acts it travels on a slight arc, with the time a hand would
// take for the distance; when the next act is far off, or after the last one, it leaves.
const LEAD = 0.16
const IDLE = 1.6
const travel = (d) => Math.min(0.7, 0.3 + d / 800)

function cursorMoves(acts) {
  const moves = []
  const leave = (q) => moves.push({ t0: q.at + 0.3, t1: q.at + 0.62, a: [q.x, q.y], b: [q.x + 10, q.y + 14], o: [1, 0] })
  let q = null
  for (const [at, x, y, kind = 'tap', x2, y2, dur] of acts) {
    const arrive = at - (kind === 'hover' ? 0 : LEAD)
    const d = q ? Math.hypot(x - q.x, y - q.y) : 0
    if (!q || arrive - q.at > IDLE) {
      if (q) leave(q)
      moves.push({ t0: arrive - 0.45, t1: arrive, a: [x + 26, y + 34], b: [x, y], o: [0, 1] })
    } else {
      moves.push({ t0: Math.max(q.at + 0.15, arrive - travel(d)), t1: arrive, a: [q.x, q.y], b: [x, y], o: [1, 1] })
    }
    if (kind === 'drag') {
      moves.push({ t0: at + 0.05, t1: at + dur, a: [x, y], b: [x2, y2], o: [1, 1], straight: true })
      q = { at: at + dur, x: x2, y: y2, kind }
    } else q = { at, x, y, kind }
  }
  if (q && q.kind !== 'hover') leave(q)
  return moves
}

/** Position on a gently bowed path from a to b, at progress k (already eased). */
function arc(a, b, k, bend = 0.12) {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
  const c = [(a[0] + b[0]) / 2 - dy * bend, (a[1] + b[1]) / 2 + dx * bend]
  const u = 1 - k
  return [u * u * a[0] + 2 * u * k * c[0] + k * k * b[0], u * u * a[1] + 2 * u * k * c[1] + k * k * b[1]]
}

function cursorAt(t, moves) {
  let last = { pos: moves[0].a, o: 0 }
  for (const m of moves) {
    if (t < m.t0) return last
    if (t <= m.t1) {
      const k = (t - m.t0) / (m.t1 - m.t0)
      const fade = m.o[0] < m.o[1] ? clamp(k * 2.5) : m.o[0] > m.o[1] ? ease(k) : 1
      return { pos: arc(m.a, m.b, smooth(k), m.straight ? 0 : 0.12), o: lerp(m.o[0], m.o[1], fade) }
    }
    last = { pos: m.b, o: m.o[1] }
  }
  return last
}

/** How far down the button is (0–1): it goes down just before a press, stays down through a drag, springs back. */
function pressAt(t, acts) {
  for (const [at, , , kind = 'tap', , , dur = 0] of acts) {
    if (kind === 'hover') continue
    const up = at + (kind === 'drag' ? dur : 0)
    if (t >= at - 0.1 && t < at) return ease(k01(t, at - 0.1, 0.1))
    if (t >= at && t < up) return 1
    if (t >= up && t < up + 0.3) return 1 - backOut(k01(t, up, 0.22))
  }
  return 0
}

function Cursor({ t, acts }) {
  const { pos: [x, y], o } = cursorAt(t, cursorMoves(acts))
  if (o <= 0.01) return null
  const tap = acts.find(([at, , , kind = 'tap']) => kind !== 'hover' && t >= at && t < at + 0.45)
  const ring = tap ? k01(t, tap[0], 0.45) : null
  return (
    <div className="gd-cursor" style={{ left: x, top: y, opacity: o }}>
      {ring != null && <span className="gd-ring" style={{ transform: `translate(-50%, -50%) scale(${0.3 + ease(ring) * 1.1})`, opacity: 1 - ring }} />}
      <svg className="gd-pointer" width="22" height="22" viewBox="0 0 24 24" style={{ transform: `scale(${1 - 0.16 * pressAt(t, acts)})` }}>
        <path d="M4.5 3.2 19 10.1c.8.4.7 1.5-.1 1.8l-5.9 1.7-2.6 5.6c-.4.8-1.5.7-1.8-.1L3.3 4.4c-.3-.8.5-1.5 1.2-1.2Z" />
      </svg>
    </div>
  )
}

// ── Pieces of the app, pared down ────────────────────────────────────────────
const Bar = ({ w, style }) => <span className="gd-bar" style={{ width: w, ...style }} />
const BLUE = INCLUDE_COLORS[0]
const CYAN = INCLUDE_COLORS[1]

/** ResultCard: badges and score, then its lines; the «Guardar» gutter on the right; filtro bands on the left. */
function RCard({ top, h, badges = ['Licitación', 'En plazo'], score, pen, bands, style, children }) {
  return (
    <div className="gd-rcard" style={{ left: 24, top, width: 432, height: h, ...style }}>
      {bands && <span className="gd-bands">{bands.map((c, i) => <i key={i} style={{ background: c.color || c, ...c.style }} />)}</span>}
      <div className="gd-rmain">
        {(badges || score != null) && (
          <div className="gd-rtop">
            {(badges || []).map((b) => <span key={b} className={`gd-badge${b === 'En plazo' ? ' ok' : ''}`}>{b}</span>)}
            {score != null && <span className={`gd-rscore${pen ? ' pen' : ''}`}>{score}%</span>}
          </div>
        )}
        {children}
      </div>
      <span className="gd-gutter"><Bookmark size={13} aria-hidden="true" /></span>
    </div>
  )
}

/** FilterWorkspace: the filtro tabs on a grey band, the criteria down the side, the count and «Ver resultados» below. */
function Workspace({ style, count, badge, children }) {
  return (
    <div className="gd-ws" style={{ left: 16, top: 6, width: 448, height: 248, ...style }}>
      <div className="gd-ws-head"><span className="gd-ws-tab" style={{ '--g': BLUE }}><i />Filtro A{badge ? <b>{badge}</b> : null}</span></div>
      {children}
      <div className="gd-ws-foot"><span className="gd-ws-count"><b>{nf(count)}</b> resultados</span><span className="gd-btn">Ver resultados</span></div>
    </div>
  )
}

const CritItem = ({ Icon, label, on, badge, soft, tight, style, children }) => (
  <div className={`gd-crit-item${on ? ' on' : ''}${tight ? ' tight' : ''}`} style={style}>
    <Icon size={13} aria-hidden="true" /><span>{label}</span>{children}
    {soft && <em className="gd-soft" style={soft}>≈</em>}
    {badge && <b className="gd-ws-badge" style={badge}>1</b>}
  </div>
)

// ── M1 · Buscar por significado ─────────────────────────────────────────────
// A fixed search, not the user's: the point is results that do not say it the same way — other words, a
// typo in the title, another language.
function M1({ t }) {
  const q = 'mantenimiento de ascensores'
  const rows = [
    { s: 94, parts: [['Conservación', 1], [' de '], ['aparatos elevadores', 1], [' municipales']], org: 'Ayuntamiento de Getafe' },
    { s: 91, parts: [['Mantenimeinto', 1], [' de '], ['ascensores', 1], [' en colegios']], org: 'Diputación de Badajoz' },
    { s: 89, parts: [['Manteniment', 1], [' dels '], ['ascensors', 1], [' municipals']], org: 'Ajuntament de Girona' },
  ]
  return (
    <>
      <div className="gd-search" style={{ left: 24, top: 14, width: 432 }}>
        <Search size={15} className="gd-search-ico" aria-hidden="true" />
        <span className="gd-search-txt">{typed(t, 0.2, 1.4, q)}<i className="gd-caret" style={{ opacity: t < 1.5 ? 1 : 0 }} /></span>
      </div>
      {rows.map((r, i) => {
        const lit = p(t, 2.1 + i * 0.35, 0.35)
        return (
          <RCard key={i} top={60 + i * 66} h={62} score={r.s} badges={['Licitación', 'Servicios', 'En plazo']} style={enter(t, 1.5 + i * 0.12)}>
            <span className="gd-rtitle">{r.parts.map(([w, hl], j) => (hl ? <mark key={j} className="gd-hl" style={{ backgroundSize: `${lit * 100}% 100%` }}>{w}</mark> : w))}</span>
            <span className="gd-rrow"><b>Órgano:</b> {r.org}</span>
          </RCard>
        )
      })}
    </>
  )
}

// ── M2 · Exigir o preferir ──────────────────────────────────────────────────
// The case: you look for services, but some authorities file them as works by mistake. Tipo → Servicios
// (the count drops), «Flexibilizar» (it comes back), then the results: the services first, and below them
// the «Obras» that would have been lost, their score and their «No cumple Tipo» in orange.
const TIPOS = [['Obras', 380], ['Servicios', 860], ['Suministros', 410]]
function M2({ t }) {
  const picked = t > 1.25
  const flex = t > 2.45
  const count = t < 1.25 ? 1240 : t < 2.45 ? roll(t, 1.3, 0.45, 1240, 860) : roll(t, 2.5, 0.45, 860, 1240)
  const panel = 1 - p(t, 3.3, 0.25)
  const res = (i) => enter(t, 3.5 + i * 0.12, 0.3)
  return (
    <>
      {panel > 0.01 && (
        <Workspace count={count} badge={picked ? 1 : null} style={{ opacity: panel, transform: `scale(${lerp(0.97, 1, panel)})` }}>
          <div className="gd-ws-side" />
          {[[ListChecks, 'Estado'], [Euro, 'Presupuesto'], [Layers, 'CPV'], [MapPin, 'Ubicación'], [FileSignature, 'Tipo']].map(([Icon, label], i) => (
            <CritItem key={label} Icon={Icon} label={label} on={i === 4 && t > 0.55} style={{ left: 6, top: 36 + i * 27, width: 138 }}
              badge={i === 4 && picked ? pop(t, 1.25) : null} soft={i === 4 && flex ? pop(t, 2.45) : null} />
          ))}
          <div className="gd-layer" style={{ opacity: p(t, 0.6, 0.3) }}>
            {TIPOS.map(([label, n], i) => {
              const on = label === 'Servicios' && picked
              return (
                <span key={label} className={`gd-tipo${on ? ' on' : ''}`} style={{ left: 170, top: 44 + i * 34, width: 250 }}>
                  <i style={on ? pop(t, 1.25, 0.25) : undefined}>{on ? '✓' : ''}</i>{label}<small>{nf(n)}</small>
                </span>
              )
            })}
          </div>
          <span className={`gd-strict${flex ? ' on' : ''}`} style={{ right: 12, top: 176, ...(picked ? (flex ? pop(t, 2.45) : enter(t, 1.35, 0.25, 4)) : { opacity: 0 }) }}>
            {flex ? '≈ Flexible · −30 %' : 'Flexibilizar'}
          </span>
        </Workspace>
      )}
      {panel < 1 && (
        <>
          {[92, 85].map((s, i) => (
            <RCard key={s} top={8 + i * 60} h={54} score={s} badges={['Licitación', 'Servicios', 'En plazo']} style={res(i)}>
              <Bar w={[260, 220][i]} style={{ height: 10, background: '#d5dae5' }} /><Bar w={[150, 170][i]} />
            </RCard>
          ))}
          {[64, 55].map((s, i) => (
            <RCard key={s} top={128 + i * 60} h={54} score={s} pen badges={['Licitación', 'Obras', 'En plazo']} style={res(2 + i)}>
              <span className="gd-match gd-match-pen" style={pop(t, 4.0 + i * 0.15)}>No cumple Tipo (×0,70)</span>
              <Bar w={[240, 200][i]} style={{ height: 10, background: '#d5dae5' }} />
            </RCard>
          ))}
        </>
      )}
      <Cursor t={t} acts={[[0.55, 80, 162], [1.25, 204, 98], [2.45, 412, 193], [3.2, 402, 235]]} />
    </>
  )
}

// ── M3 · Dos búsquedas, una lista ───────────────────────────────────────────
// The app's own filtro colours (filters.js), and the card's own match line and bands.
function M3({ t }) {
  const b = pop(t, 1.15, 0.3)
  const both = t > 2.5
  const ins = smooth(k01(t, 1.9, 0.4))
  const rows = [
    { y: 74, w: 260 },
    { y: 74 + 46 * (1 + ins), w: 230, both: true },
    { y: 74 + 46 * (2 + ins), w: 200 },
  ]
  return (
    <>
      <div className="gd-ws-head gd-strip" style={{ left: 24, top: 8, width: 432 }}>
        <span className="gd-ws-tab" style={{ '--g': BLUE }}><i />Filtro A</span>
        <span className="gd-tab-room" style={{ width: 82 * ease(k01(t, 1.1, 0.25)) }}><span className="gd-ws-tab off" style={{ '--g': CYAN, ...b }}><i />Filtro B</span></span>
        <span className="gd-gadd">+</span>
      </div>
      <div className="gd-note" style={{ left: 26, top: 48, ...enter(t, 1.4, 0.3, 4) }}>
        Contratos que cumplen <b style={{ color: BLUE }}>Filtro A</b> o <b style={{ color: CYAN }}>Filtro B</b>
      </div>
      {rows.map((r, i) => (
        <RCard key={i} top={r.y} h={40} badges={null} bands={r.both && both ? [BLUE, { color: CYAN, style: pop(t, 2.5) }] : [BLUE]}
          style={r.both ? { borderColor: `rgba(37, 99, 235, ${0.35 * Math.sin(Math.PI * k01(t, 2.5, 0.9))})` } : null}>
          <Bar w={r.w + 90} style={{ background: 'var(--accent-soft)' }} />
          <Bar w={r.w} />
        </RCard>
      ))}
      <RCard top={120} h={40} badges={null} bands={[CYAN]} style={{ opacity: clamp((ins - 0.7) / 0.3), transform: `scale(${0.96 + 0.04 * ins})` }}>
        <Bar w={310} style={{ background: 'var(--accent-soft)' }} />
        <Bar w={220} />
      </RCard>
      <Cursor t={t} acts={[[1.0, 138, 27]]} />
    </>
  )
}

// ── M4 · Dilo en una frase ──────────────────────────────────────────────────
// The phrase box at the top of the filter panel; what it understood stays as chips, and fills the criteria.
// Always this phrase: its labels have to match it.
function M4({ t }) {
  const text = 'obras en plazo en Madrid'
  const chips = [['Tipo: Obras', 147], ['Estado: En plazo', 252], ['Ubicación: Madrid', 368]]
  const crit = [[FileSignature, 'Tipo', 'Obras'], [ListChecks, 'Estado', 'En plazo'], [MapPin, 'Ubicación', 'Madrid'], [Euro, 'Presupuesto']]
  const rowY = (i) => 104 + i * 25
  const busy = t > 1.75 && t < 2.35
  const send = (i) => 3.0 + i * 0.22
  return (
    <>
      <Workspace count={roll(t, 4.0, 0.6, 48210, 312)}>
        <div className="gd-search gd-nl" style={{ left: 12, top: 36, width: 424, height: 34 }}>
          <span className="gd-search-txt">{typed(t, 0.2, 1.3, text)}<i className="gd-caret" style={{ opacity: t < 1.5 ? 1 : 0 }} /></span>
          <span className={`gd-go${busy ? ' busy' : ''}`}>
            {busy ? <LoaderCircle size={12} aria-hidden="true" style={{ transform: `rotate(${(t - 1.75) * 720}deg)` }} /> : <Sparkles size={12} aria-hidden="true" />} Interpretar
          </span>
        </div>
        <div className="gd-understood" style={{ left: 12, top: 76, ...enter(t, 2.3, 0.25, 4) }}>
          <b>Entendido:</b>
          {chips.map(([c], i) => <span key={c} className="gd-chip on" style={pop(t, 2.4 + i * 0.15)}>{c}</span>)}
        </div>
        {crit.map(([Icon, label, value], i) => {
          const lit = i < 3 && t > send(i) + 0.38
          return (
            <CritItem key={label} Icon={Icon} label={label} tight style={{ left: 12, top: rowY(i), width: 424 }} badge={lit ? pop(t, send(i) + 0.38) : null}>
              {lit && <span className="gd-crit-val" style={enter(t, send(i) + 0.38, 0.25, 3)}>{value}</span>}
            </CritItem>
          )
        })}
      </Workspace>
      {chips.map(([c, cx], i) => {
        // A spark carries each label to its criterion.
        const k = k01(t, send(i), 0.4)
        if (k <= 0 || k >= 1) return null
        const [x, y] = arc([cx, 104], [70, 6 + rowY(i) + 12], smooth(k), -0.15)
        return <span key={c} className="gd-spark-dot" style={{ left: x - 4, top: y - 4, opacity: 1 - ease(k) * 0.4 }} />
      })}
      <Cursor t={t} acts={[[1.7, 394, 59]]} />
    </>
  )
}

// ── M5 · Lo nuevo y lo que cambia, en tu email ──────────────────────────────
// The search saved with daily emails; the email as digest.py writes it: new ones, and the ones that changed.
function M5({ t, query }) {
  const q = clip(query || 'Limpieza en Madrid', 30)
  const modal = p(t, 0.7, 0.3)
  const fold = smooth(k01(t, 2.15, 0.45))
  const daily = t > 1.4
  const adj = t > 4.4
  // At the end it is sent: it squeezes into a small mail icon, which pops with a burst of sparks and is gone.
  const squeeze = smooth(k01(t, 6.0, 0.4))
  const icon = k01(t, 6.3, 0.32)
  const burst = k01(t, 6.42, 0.5)
  const gone = k01(t, 6.95, 0.22)
  return (
    <>
      <div className="gd-meta" style={{ left: 24, top: 18, width: 432 }}>
        <Bar w={150} />
        <span className="gd-link">Guardar búsqueda</span>
      </div>
      {[0, 1, 2].map((i) => <div key={i} className="gd-card" style={{ left: 24, top: 52 + i * 46, width: 432, height: 36, opacity: 0.5 }}><Bar w={[220, 180, 200][i]} /></div>)}
      <span className="gd-bell" style={{ left: 431, top: 18, ...pop(t, 2.5, 0.3) }} aria-hidden="true">
        <Bell size={18} style={{ transform: `rotate(${14 * Math.sin(k01(t, 2.75, 0.5) * Math.PI * 3) * (1 - k01(t, 2.75, 0.5))}deg)`, transformOrigin: '50% 10%' }} />
      </span>
      {/* It folds into the bell: its top-right corner travels to the bell as it shrinks. */}
      <div className="gd-card gd-modal" style={{
        left: 90, top: 34, width: 300, height: 196, opacity: modal * (1 - clamp((fold - 0.6) / 0.4)),
        transform: `translate(${fold * 52}px, ${fold * -14}px) scale(${lerp(0.96, 1, modal) * (1 - 0.93 * fold)})`,
      }}>
        <div className="gd-label">Guardar búsqueda</div>
        <div className="gd-field"><small>Nombre</small><span>{q}</span></div>
        <div className={`gd-field${daily ? ' on' : ''}`}><small>Avisos por email</small><span>{daily ? 'Cada día · 8:00' : 'Cada semana'}</span></div>
        <span className={`gd-btn${t > 2.0 && t < 2.3 ? ' down' : ''}`}>Guardar</span>
      </div>
      <div className="gd-mail" style={squeeze > 0
        ? { left: 60, top: 6, width: 360, height: 248, opacity: 1 - clamp((squeeze - 0.55) / 0.35), transform: `scale(${lerp(1, 0.06, squeeze)})`, borderRadius: lerp(12, 120, squeeze) }
        : { left: 60, top: 6, width: 360, height: 248, ...enter(t, 2.9, 0.35, -14) }}>
        <div className="gd-mail-kick">Suscripción diaria · 3 novedades</div>
        <div className="gd-mail-title">{q}</div>
        <div className="gd-mail-sec" style={enter(t, 3.2, 0.25, 3)}>Nuevas publicaciones (2)</div>
        {[0, 1].map((i) => (
          <div key={i} className="gd-mail-row line" style={enter(t, 3.3 + i * 0.18, 0.3, 4)}>
            <span className="gd-rtop"><span className="gd-badge ok">En plazo</span><span className="gd-badge">Servicios</span></span>
            <Bar w={[210, 180][i]} style={{ height: 10, background: '#d5dae5' }} />
          </div>
        ))}
        <div className="gd-mail-sec" style={enter(t, 3.75, 0.25, 3)}>Actualizadas (1)</div>
        <div className={`gd-mail-row${adj ? ' changed' : ''}`} style={enter(t, 3.85, 0.3, 4)}>
          <span className="gd-rtop">
            {adj ? <span className="gd-badge blue" style={pop(t, 4.4)}>Adjudicada</span> : <span className="gd-badge ok">En plazo</span>}
            <span className="gd-badge">Servicios</span>
          </span>
          <span className="gd-mail-t">Limpieza de colegios públicos</span>
          <span className="gd-mail-win" style={enter(t, 4.6, 0.3, 3)}>Adjudicada a <b>Limpiezas Norte SL</b> por 212.000 €</span>
        </div>
      </div>
      {icon > 0 && gone < 1 && <Sent icon={icon} burst={burst} gone={gone} />}
      <Cursor t={t} acts={[[0.6, 356, 29], [1.4, 300, 143], [2.0, 340, 205]]} />
    </>
  )
}

// The sent email: a small mail icon where the email squeezed, popping with a ring of sparks, then gone.
const BURST = ['var(--accent)', 'var(--ok)', '#f59e0b', '#2563eb', '#ec4899']
function Sent({ icon, burst, gone }) {
  const size = (0.6 + 0.4 * backOut(icon)) * (1 - ease(gone))
  return (
    <>
      {burst > 0 && burst < 1 && Array.from({ length: 10 }, (_, i) => {
        const ang = (i / 10) * Math.PI * 2 - Math.PI / 2
        const r = lerp(10, i % 2 ? 26 : 34, ease(burst))
        const d = (1 - burst) * (i % 2 ? 4 : 5.5)
        return <i key={i} className="gd-sent-dot" style={{ left: 240 + Math.cos(ang) * r - d / 2, top: 130 + Math.sin(ang) * r - d / 2, width: d, height: d, background: BURST[i % BURST.length] }} />
      })}
      <span className="gd-sent" style={{ opacity: ease(Math.min(1, icon * 2)), transform: `translate(-50%, -50%) scale(${size})` }} aria-hidden="true">
        <Mail size={13} strokeWidth={2.4} />
      </span>
    </>
  )
}

// ── M6 · Quién gana con quién ───────────────────────────────────────────────
// The network on the left; opening a company brings its record into the side panel (red/Details) and its
// other authorities into the network.
const AUTH = '#2563eb'
const COMP = '#16a34a'
function M6({ t }) {
  const cx = 160
  const cy = 128
  const companies = [18, 12, 10, 9, 8, 7].map((r, i) => {
    const a = Math.PI + 0.35 + i * (Math.PI / 3)
    return { r, x: cx + Math.cos(a) * 100, y: cy + Math.sin(a) * 88 }
  })
  const big = companies[0]
  const sel = t > 2.5
  const extra = [-2.2, -1.6, -1.0].map((a) => ({ x: big.x + Math.cos(a) * 56, y: big.y + Math.sin(a) * 52 }))
  const open = smooth(k01(t, 2.6, 0.45))
  const tops = [['Ayto. Móstoles', '12 · 1,2 M€'], ['Cons. Educación', '9 · 980.000 €'], ['Univ. Alcalá', '6 · 410.000 €'], ['Ayto. Getafe', '5 · 300.000 €']]
  return (
    <>
      <div className="gd-graph" style={{ left: 12, top: 6, width: lerp(456, 270, open), height: 248 }} />
      <svg className="gd-svg" width={W} height={260} aria-hidden="true">
        {companies.map((c, i) => {
          const k = smooth(k01(t, 0.6 + i * 0.16, 0.45))
          const len = Math.hypot(c.x - cx, c.y - cy)
          return <line key={`l${i}`} x1={cx} y1={cy} x2={c.x} y2={c.y} stroke="#475569" strokeOpacity={(sel && i > 0 ? 0.2 : 0.55)}
            strokeWidth={i === 0 && sel ? 3 : 1.6} strokeDasharray={len} strokeDashoffset={len * (1 - k)} />
        })}
        {extra.map((e, i) => {
          const k = smooth(k01(t, 3.35 + i * 0.15, 0.4))
          const len = Math.hypot(e.x - big.x, e.y - big.y)
          return <line key={`e${i}`} x1={big.x} y1={big.y} x2={e.x} y2={e.y} stroke="#475569" strokeOpacity={0.55} strokeWidth={1.6}
            strokeDasharray={len} strokeDashoffset={len * (1 - k)} />
        })}
        <circle cx={cx} cy={cy} r={14 * backOut(k01(t, 0.1, 0.35))} fill={AUTH} />
        {companies.map((c, i) => (
          <circle key={`c${i}`} cx={c.x} cy={c.y} r={c.r * backOut(k01(t, 0.9 + i * 0.16, 0.35)) * (i === 0 && sel ? 1 + 0.1 * p(t, 2.5, 0.2) : 1)} fill={COMP}
            opacity={sel && i > 0 ? 0.35 : 1} stroke={i === 0 && sel ? '#0f172a' : 'none'} strokeWidth={2} />
        ))}
        {extra.map((e, i) => <circle key={`x${i}`} cx={e.x} cy={e.y} r={8 * backOut(k01(t, 3.6 + i * 0.15, 0.3))} fill={AUTH} />)}
        <text className="gd-node-label" x={cx} y={cy + 28} textAnchor="middle" opacity={p(t, 0.4, 0.3)}>Ayto. Móstoles</text>
        <text className="gd-node-label" x={big.x} y={big.y + 32} textAnchor="middle" opacity={p(t, 1.2, 0.3)}>Limpiezas Norte</text>
      </svg>
      <div className="gd-legend" style={{ left: 22, top: 232 }}>
        <span><i style={{ background: AUTH }} /> Órgano</span><span><i style={{ background: COMP }} /> Empresa</span><span>tamaño = importe</span>
      </div>
      <div className="gd-red" style={{ left: 290, top: 6, width: 178, height: 248, opacity: open, transform: `translateX(${(1 - open) * 16}px)` }}>
        <div className="gd-red-kind"><i style={{ background: COMP }} /> Empresa</div>
        <div className="gd-red-name">Limpiezas Norte SL</div>
        <dl className="gd-red-facts">
          <dt>NIF</dt><dd>B12345678</dd>
          <dt>Ganados</dt><dd>48 contratos</dd>
          <dt>Adjudicado</dt><dd>4.200.000 €</dd>
        </dl>
        <div className="gd-red-h">Órganos con los que más ganó <span>23</span></div>
        {tops.map(([n, m], i) => (
          <div key={n} className="gd-red-top" style={enter(t, 3.1 + i * 0.15, 0.25, 3)}><u>{n}</u><span>{m}</span></div>
        ))}
      </div>
      <Cursor t={t} acts={[[2.5, big.x + 4, big.y + 5]]} />
    </>
  )
}

// ── M7 · Filtrar la red y volver sobre tus pasos ─────────────────────────────
// The Red's legend is a set of switches: pressing «Contratos» takes the contracts off the map. Opening a
// company adds a step to the historial above; pointing at the first step lights its node on the map.
function M7({ t }) {
  const col = (k) => KIND[k].color
  const A = { x: 150, y: 140 }
  const comps = [[-2.3, 92, 13], [-1.2, 96, 10], [0.2, 92, 9], [1.4, 90, 8], [2.6, 92, 8]]
    .map(([a, d, r]) => ({ x: A.x + Math.cos(a) * d, y: A.y + Math.sin(a) * d * 0.8, r }))
  // A contract between the authority and each company: the diamond halfway along.
  const deals = comps.map((c) => ({ x: (A.x + c.x) / 2, y: (A.y + c.y) / 2 }))
  const hide = smooth(k01(t, 1.5, 0.4))             // «Contratos» switched off
  const big = comps[1]
  const opened = t > 2.9
  const more = [-0.55, 0, 0.55].map((a) => ({ x: big.x + Math.cos(a) * 64, y: big.y + Math.sin(a) * 34 }))
  const lit = t > 4.1 && t < 5.9                      // the historial's first step pointed at
  const kinds = [['authority', 'Órganos', opened ? 4 : 1], ['company', 'Empresas', comps.length], ['contract', 'Contratos', deals.length]]
  return (
    <>
      <div className="gd-graph" style={{ left: 12, top: 40, width: 456, height: 214 }} />
      <div className="gd-trail" style={{ left: 14, top: 8 }}>
        <span className={`gd-step${lit ? ' hint' : ''}${!opened ? ' on' : ''}`}><i style={{ background: col('authority') }} />Ayto. Móstoles</span>
        {opened && <span className="gd-sep" style={pop(t, 2.95)}>›</span>}
        {opened && <span className="gd-step on" style={pop(t, 3.0)}><i style={{ background: col('company') }} />Limpiezas Norte</span>}
      </div>
      <svg className="gd-svg" width={W} height={260} aria-hidden="true">
        {comps.map((c, i) => (
          <line key={`l${i}`} x1={A.x} y1={A.y} x2={c.x} y2={c.y} stroke="#94a3b8" strokeWidth={1.4} opacity={p(t, 0.3 + i * 0.1, 0.4)} />
        ))}
        {more.map((e, i) => {
          const k = smooth(k01(t, 3.0 + i * 0.12, 0.4))
          const len = Math.hypot(e.x - big.x, e.y - big.y)
          return <line key={`m${i}`} x1={big.x} y1={big.y} x2={e.x} y2={e.y} stroke="#94a3b8" strokeWidth={1.4} strokeDasharray={len} strokeDashoffset={len * (1 - k)} />
        })}
        {deals.map((d, i) => {
          const s = (1 - hide) * backOut(k01(t, 0.5 + i * 0.08, 0.3))
          return s > 0.01 && <path key={`d${i}`} d={`M${d.x} ${d.y - 6 * s} L${d.x + 6 * s} ${d.y} L${d.x} ${d.y + 6 * s} L${d.x - 6 * s} ${d.y}Z`} fill={col('contract')} opacity={1 - hide} />
        })}
        {lit && <circle cx={A.x} cy={A.y} r={22 + 3 * Math.sin((t - 4.1) * 6)} fill="none" stroke="var(--accent)" strokeWidth={2.5} opacity={p(t, 4.1, 0.2)} />}
        <circle cx={A.x} cy={A.y} r={15 * backOut(k01(t, 0.1, 0.35))} fill={col('authority')} />
        {comps.map((c, i) => (
          <circle key={`c${i}`} cx={c.x} cy={c.y} r={c.r * backOut(k01(t, 0.35 + i * 0.1, 0.35))} fill={col('company')}
            stroke={i === 1 && opened ? '#0f172a' : 'none'} strokeWidth={2} />
        ))}
        {more.map((e, i) => <circle key={`x${i}`} cx={e.x} cy={e.y} r={7 * backOut(k01(t, 3.25 + i * 0.12, 0.3))} fill={col('authority')} />)}
        <text className="gd-node-label" x={A.x} y={A.y + 30} textAnchor="middle" opacity={p(t, 0.4, 0.3)}>Ayto. Móstoles</text>
        <text className="gd-node-label" x={big.x} y={big.y + 24} textAnchor="middle" opacity={p(t, 0.8, 0.3)}>Limpiezas Norte</text>
      </svg>
      <div className="gd-rlegend" style={{ left: 336, top: 52, ...enter(t, 0.2, 0.3, 4) }}>
        <b>Vista y leyenda</b>
        {kinds.map(([k, label, n]) => {
          const off = k === 'contract' && t > 1.5
          return (
            <span key={k} className={`gd-rkind${off ? ' off' : ''}`}>
              {k === 'contract'
                ? <svg width="10" height="10" viewBox="0 0 16 16"><path d="M8 3 13 8 8 13 3 8Z" fill={col(k)} /></svg>
                : <i style={{ background: col(k) }} />}
              {label}<small>{n}</small>
            </span>
          )
        })}
      </div>
      <div className="gd-rstatus" style={{ left: 22, top: 230 }}>
        {t < 1.6 ? '11 nodos' : opened ? '9 nodos' : '6 nodos'}{t > 1.6 && <span style={enter(t, 1.6, 0.25, 2)}> · ocultos: contratos</span>}
      </div>
      <Cursor t={t} acts={[[1.5, 372, 134], [2.9, big.x + 3, big.y + 4], [4.1, 60, 18, 'hover']]} />
    </>
  )
}

// ── M8 · La licitación ──────────────────────────────────────────────────────
// The licitación page (components/licitacion), pared down: its head, then the cursor goes through the tabs —
// Resumen (object, timeline), Lotes (award criteria and solvency), Documentos (the pliegos), Similares.
const LTABS = [['Resumen', 28, 66], ['Lotes', 98, 46], ['Documentos', 148, 82], ['Similares', 234, 70]]
const LTAP = [1.7, 3.1, 4.5]
function M8({ t }) {
  const on = LTAP.filter((x) => t >= x).length
  // The underline slides from one tab to the next.
  const k = on === 0 ? 0 : smooth(k01(t, LTAP[on - 1], 0.3))
  const from = LTABS[Math.max(0, on - 1)]
  const to = LTABS[on]
  const ux = lerp(from[1], to[1], k)
  const uw = lerp(from[2], to[2], k)
  const shown = (i) => (on === i ? enter(t, i === 0 ? 0.5 : LTAP[i - 1] + 0.05, 0.3, 6) : { display: 'none' })
  return (
    <>
      <div className="gd-lic" style={{ left: 12, top: 6, width: 456, height: 248, ...enter(t, 0.05, 0.3, 4) }}>
        <div className="gd-lic-kick"><span className="gd-badge">Servicios</span><span className="gd-mono">EXP 2026/114</span></div>
        <div className="gd-lic-title">Limpieza de colegios públicos</div>
        <div className="gd-lic-mid"><span><small>Órgano de contratación</small><u>Ayuntamiento de Getafe</u></span><b>212.000 €</b></div>
        <div className="gd-lic-period"><span className="gd-dot" />Abierta <span>2 mar. → 30 mar.</span> <em>(en 12 días)</em></div>
      </div>
      <div className="gd-ltabs" style={{ left: 12, top: 104, width: 456 }}>
        {LTABS.map(([label, x, w], i) => (
          <span key={label} className={`gd-ltab${i === on ? ' on' : ''}`} style={{ left: x - 12, width: w }}>{label}</span>
        ))}
        <i className="gd-luline" style={{ left: ux - 12, width: uw }} />
      </div>
      <div className="gd-lpane" style={{ left: 28, top: 142, width: 424, ...shown(0) }}>
        <div className="gd-lh">Objeto</div>
        <Bar w={400} /><Bar w={330} style={{ marginTop: 5 }} />
        <div className="gd-lh" style={{ marginTop: 10 }}>Cronología</div>
        <div className="gd-tl">
          {[['Publicada', '2 mar.', 1], ['Fin de ofertas', '30 mar.', 1], ['Adjudicación', '—', 0]].map(([e, d, done], i) => (
            <span key={e} style={pop(t, 0.8 + i * 0.15)}><i className={done ? 'on' : ''} /><b>{d}</b>{e}</span>
          ))}
        </div>
      </div>
      <div className="gd-lpane" style={{ left: 28, top: 142, width: 424, ...shown(1) }}>
        <div className="gd-lh">Lote 1 · Colegios zona norte <span>120.000 €</span></div>
        <div className="gd-crit">
          <span style={{ width: `${60 * p(t, 1.95, 0.5)}%`, background: 'var(--accent)' }}>Precio 60</span>
          <span style={{ width: `${40 * p(t, 2.15, 0.5)}%`, background: '#a5b4fc' }}>Calidad 40</span>
        </div>
        <div className="gd-lh" style={{ marginTop: 14 }}>Solvencia</div>
        <div className="gd-req"><i />Económica: volumen anual ≥ 180.000 €</div>
        <div className="gd-req"><i />Técnica: 3 servicios similares</div>
      </div>
      <div className="gd-lpane gd-docs" style={{ left: 28, top: 142, width: 424, ...shown(2) }}>
        {[['Pliego administrativo', 'PCAP'], ['Prescripciones técnicas', 'PPT'], ['Anuncio de licitación', 'PDF']].map(([n, tag], i) => (
          <span key={n} className="gd-doc" style={enter(t, 3.2 + i * 0.12, 0.25, 4)}>
            <FileText size={16} aria-hidden="true" /><b>{n}</b><small>{tag}</small><ExternalLink size={12} aria-hidden="true" />
          </span>
        ))}
      </div>
      <div className="gd-lpane" style={{ left: 28, top: 142, width: 424, ...shown(3) }}>
        {[[92, 300], [88, 260], [85, 320]].map(([sim, w], i) => (
          <div key={sim} className="gd-sim" style={enter(t, 4.6 + i * 0.12, 0.25, 4)}>
            <span className="gd-badge ok">En plazo</span><Bar w={w * 0.85} /><b>{sim}%</b>
          </div>
        ))}
      </div>
      <Cursor t={t} acts={LTAP.map((at, i) => [at, LTABS[i + 1][1] + LTABS[i + 1][2] / 2, 120])} />
    </>
  )
}

/** Compact: the title, its órgano, the amount counting up and the days left; beside it, the four tabs as big
 * rows, a highlight going down them as the full version's cursor does. */
const LTABS_C = [['Resumen', 'cronología'], ['Lotes', 'criterios y solvencia'], ['Documentos', 'los pliegos'], ['Similares', 'otras parecidas']]
const LTAP_C = [1.2, 2.2, 3.2, 4.2]
function M8c({ t }) {
  const on = Math.max(0, LTAP_C.filter((x) => t >= x).length - 1)
  const k = smooth(k01(t, LTAP_C[on], 0.3))
  const y = (i) => 22 + i * 58
  const hy = on === 0 ? y(0) : lerp(y(on - 1), y(on), k)
  const left = smooth(k01(t, 0.6, 1.2))
  return (
    <>
      <div className="gd-cpk" style={{ left: 22, top: 16, ...enter(t, 0.05, 0.3, 5) }}><span className="gd-badge ok big">Abierta</span></div>
      <div className="gd-cpname" style={{ left: 22, top: 46, width: 220, ...enter(t, 0.1, 0.3, 5) }}>Limpieza de colegios públicos</div>
      <div className="gd-clauth" style={{ left: 22, top: 112, width: 220, ...enter(t, 0.2, 0.3, 5) }}>Ayuntamiento de Getafe</div>
      <div className="gd-cpfig" style={{ left: 22, top: 140, ...enter(t, 0.3, 0.3, 5) }}><b>{count(t, 0.3, 1.0, 212000, (x) => `${nf(Math.round(x / 1000) * 1000)} €`)}</b></div>
      <div className="gd-cplazo" style={{ left: 22, top: 204, width: 220, ...enter(t, 0.5, 0.3, 5) }}>
        <span>Quedan <b>12 días</b></span>
        <i><em style={{ width: `${57 * left}%` }} /></i>
      </div>
      <div className="gd-ctabhl" style={{ left: 262, top: hy, width: 200, ...enter(t, LTAP_C[0], 0.25, 0) }} />
      {LTABS_C.map(([n, sub], i) => (
        <div key={n} className={`gd-ctab${i === on && t >= LTAP_C[0] ? ' on' : ''}`} style={{ left: 262, top: y(i), width: 200, ...enter(t, 0.4 + i * 0.1, 0.3, 5) }}>
          <b>{n}</b><small>{sub}</small>
        </div>
      ))}
    </>
  )
}

// ── M9, M10 · Las fichas de un órgano y de una empresa ─────────────────────
// The profile pages (components/profile), pared down: the head tinted by kind, four figures counting up, the
// tabs, then the Resumen's two charts drawing in. The sunburst's colours are the sectors' (the page's slots);
// its size switches between importe and número. Each has a compact version for small boxes: fewer pieces,
// big type, no cursor.
const SECT = [
  // [colour, importe M€, contratos]: the sizes the switch moves between
  [SLOTS[0], 22.9, 120], [SLOTS[2], 25.1, 40], [SLOTS[1], 10.9, 60], [SLOTS[3], 9.6, 35], [SLOTS[4], 4.2, 18],
]
function tintHex(hex, k) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  return `#${c.map((x) => Math.round(x + (255 - x) * k).toString(16).padStart(2, '0')).join('')}`
}
/** A ring sector from angle a0 to a1 (radians, clockwise from the top). */
function sector(cx, cy, r0, r1, a0, a1) {
  if (a1 - a0 < 0.002) return ''
  const P = (r, a) => `${(cx + r * Math.sin(a)).toFixed(1)} ${(cy - r * Math.cos(a)).toFixed(1)}`
  const l = a1 - a0 > Math.PI ? 1 : 0
  return `M${P(r1, a0)} A${r1} ${r1} 0 ${l} 1 ${P(r1, a1)} L${P(r0, a1)} A${r0} ${r0} 0 ${l} 0 ${P(r0, a0)}Z`
}
/** The CPV sunburst, swept in from the top as `sweep` goes 0 → 1, sized by importe (m = 0) or número (m = 1). */
function MiniSun({ cx, cy, r, sweep, m, sects = SECT, center, sub, big = 15, small = 8 }) {
  const v = sects.map(([, e, n]) => lerp(e / sects.reduce((a, x) => a + x[1], 0), n / sects.reduce((a, x) => a + x[2], 0), m))
  const max = sweep * 2 * Math.PI
  let a = 0
  const paths = []
  sects.forEach(([col], i) => {
    const a1 = a + v[i] * 2 * Math.PI
    const cut = (x) => Math.min(x, max)
    paths.push(<path key={`d${i}`} d={sector(cx, cy, r * 0.5, r * 0.8, cut(a), cut(a1))} fill={col} stroke="#fff" strokeWidth={1.5} />)
    const mid = a + (a1 - a) * 0.6
    paths.push(<path key={`g${i}a`} d={sector(cx, cy, r * 0.82, r, cut(a), cut(mid))} fill={tintHex(col, 0.3)} stroke="#fff" strokeWidth={1.5} />)
    paths.push(<path key={`g${i}b`} d={sector(cx, cy, r * 0.82, r, cut(mid), cut(a1))} fill={tintHex(col, 0.55)} stroke="#fff" strokeWidth={1.5} />)
    a = a1
  })
  return (
    <svg className="gd-svg" width={W} height={260} aria-hidden="true">
      {paths}
      <text x={cx} y={cy + big * 0.3} textAnchor="middle" className="gd-sun-big" style={{ fontSize: big, opacity: p(sweep, 0.6, 0.4) }}>{center}</text>
      <text x={cx} y={cy + big * 0.3 + small + 4} textAnchor="middle" className="gd-sun-sub" style={{ fontSize: small, opacity: p(sweep, 0.6, 0.4) }}>{sub}</text>
    </svg>
  )
}
/** A figure counting up to `to` from t0 over d seconds; `fmt` writes it. */
const count = (t, t0, d, to, fmt = (x) => nf(Math.round(x))) => fmt(to * smooth(k01(t, t0, d)))
const meur = (x) => `${x.toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} M€`

/** The page's head and its four figures. `kind`: authority | company. */
function PfHead({ t, kind, kicker, name, id, kpis }) {
  return (
    <>
      <div className={`gd-pf gd-pf-${kind}`} style={{ left: 12, top: 6, width: 456, height: 40, ...enter(t, 0.05, 0.3, 4) }}>
        <span className="gd-pf-kick"><i />{kicker}</span>
        <span className="gd-pf-name">{name}</span>
        <span className="gd-mono">{id}</span>
      </div>
      {kpis.map(([label, value], i) => (
        <div key={label} className="gd-kpi" style={{ left: 12 + i * 115, top: 52, width: 108, height: 42, ...enter(t, 0.2 + i * 0.07, 0.3, 4) }}>
          <small>{label}</small><b>{value}</b>
        </div>
      ))}
    </>
  )
}
/** Underlined tabs, the line sliding to the one picked at `taps[i]`. `tabs`: [label, x, w]. */
function PfTabs({ t, tabs, taps }) {
  const on = taps.filter((x) => t >= x).length
  const k = on === 0 ? 0 : smooth(k01(t, taps[on - 1], 0.3))
  const from = tabs[Math.max(0, on - 1)]
  const to = tabs[on]
  return (
    <div className="gd-ltabs" style={{ left: 12, top: 100, width: 456, height: 28, ...enter(t, 0.45, 0.3, 4) }}>
      {tabs.map(([label, x, w], i) => <span key={label} className={`gd-ltab${i === on ? ' on' : ''}`} style={{ left: x - 12, width: w, top: 7 }}>{label}</span>)}
      <i className="gd-luline" style={{ left: lerp(from[1], to[1], k) - 12, width: lerp(from[2], to[2], k) }} />
    </div>
  )
}
/** A ranked list with bars, as «A quién adjudica» / «De quién depende». */
function PfRank({ t, t0, rows, color }) {
  return rows.map(([n, v, w], i) => (
    <div key={n} className="gd-prow" style={enter(t, t0 + i * 0.09, 0.3, 4)}>
      <span><u style={{ color }}>{n}</u><b>{v}</b></span>
      <i><em style={{ width: `${w * 100 * p(t, t0 + 0.1 + i * 0.09, 0.5)}%`, background: color }} /></i>
    </div>
  ))
}
const SEG = (m, labels = ['Importe', 'Nº']) => (
  <span className="gd-seg">{labels.map((l, i) => <i key={l} className={(i === 0 ? m < 0.5 : m >= 0.5) ? 'on' : ''}>{l}</i>)}</span>
)

const M9_TAP_N = 3.2
const M9_TAP_LIC = 5.0
function M9({ t }) {
  const m = smooth(k01(t, M9_TAP_N + 0.05, 0.55))
  const lic = t >= M9_TAP_LIC
  const out = lic ? { opacity: 1 - p(t, M9_TAP_LIC, 0.15) } : {}
  return (
    <>
      <PfHead t={t} kind="authority" kicker="Órgano de contratación" name="Ayuntamiento de Soria" id="L01420173" kpis={[
        ['Contratos', count(t, 0.3, 0.9, 312)], ['Importe', count(t, 0.35, 0.9, 48.2, meur)],
        ['Empresas', count(t, 0.4, 0.9, 137)], ['Abiertas ahora', count(t, 0.45, 0.9, 9)]]} />
      <PfTabs t={t} tabs={[['Resumen', 24, 62], ['Licitaciones · 9', 96, 104]]} taps={[M9_TAP_LIC]} />
      {t < M9_TAP_LIC + 0.2 && <>
        <div className="gd-pcard gd-pcard-co" style={{ left: 12, top: 136, width: 222, height: 118, ...enter(t, 1.0, 0.3, 5), ...out }}>
          <b className="gd-ph">A quién adjudica</b>
          <PfRank t={t} t0={1.2} color={COMP} rows={[['Limpiezas del Duero', '11 M€', 1], ['Obras Numancia', '10,3 M€', 0.94], ['Serv. Castilla', '7,7 M€', 0.7], ['Jardinería Soria', '3,3 M€', 0.3]]} />
        </div>
        <div className="gd-pcard" style={{ left: 242, top: 136, width: 226, height: 118, ...enter(t, 1.1, 0.3, 5), ...out }}>
          <b className="gd-ph">Qué compra</b>
          <span style={{ position: 'absolute', right: 8, top: 7 }}>{SEG(m)}</span>
          <div className="gd-sunleg">
            {[['Limpieza', SLOTS[0]], ['Obras', SLOTS[2]], ['Informática', SLOTS[1]], ['Jardinería', SLOTS[3]]].map(([l, c], i) => (
              <span key={l} style={enter(t, 2.0 + i * 0.08, 0.25, 3)}><i style={{ background: c }} />{l}</span>
            ))}
          </div>
        </div>
        <div style={{ left: 0, top: 0, ...out }}>
          <MiniSun cx={298} cy={202} r={44} sweep={smooth(k01(t, 1.3, 0.9))} m={m} center={m < 0.5 ? '48,2 M€' : '312'} sub={m < 0.5 ? 'adjudicados' : 'contratos'} big={12} small={7} />
        </div>
      </>}
      {lic && [['Mantenimiento del alumbrado público', 'Cierra en 6 días'], ['Vestuario para la Policía Local', 'En 23 días'], ['Proyecto del pabellón de San Andrés', 'En 30 días']].map(([n, d], i) => (
        <div key={n} className="gd-plic" style={{ left: 12, top: 138 + i * 38, width: 456, height: 32, ...enter(t, M9_TAP_LIC + 0.15 + i * 0.1, 0.3, 6) }}>
          <span className="gd-badge ok">Abierta</span><b>{n}</b><em>{d}</em>
        </div>
      ))}
      <Cursor t={t} acts={[[M9_TAP_N, 452, 147], [M9_TAP_LIC, 146, 114]]} />
    </>
  )
}

/** Compact: the name, two big figures and the sunburst, switching to número on its own. */
function M9c({ t }) {
  const m = smooth(k01(t, 3.0, 0.6))
  return (
    <>
      <div className="gd-cpk" style={{ left: 22, top: 16, ...enter(t, 0.05, 0.3, 5) }}><i style={{ background: AUTH }} />Órgano</div>
      <div className="gd-cpname" style={{ left: 22, top: 44, width: 210, ...enter(t, 0.1, 0.3, 5) }}>Ayuntamiento de Soria</div>
      <div className="gd-cpfig" style={{ left: 22, top: 132, ...enter(t, 0.3, 0.3, 5) }}><b>{count(t, 0.3, 1.0, 312)}</b><small>contratos</small></div>
      <div className="gd-cpfig" style={{ left: 22, top: 188, ...enter(t, 0.4, 0.3, 5) }}><b>{count(t, 0.4, 1.0, 48.2, meur)}</b><small>adjudicados</small></div>
      <span style={{ left: 298, top: 8, ...enter(t, 0.6, 0.3, 4) }} className="gd-seg big">{['Importe', 'Nº'].map((l, i) => <i key={l} className={(i === 0 ? m < 0.5 : m >= 0.5) ? 'on' : ''}>{l}</i>)}</span>
      <MiniSun cx={355} cy={148} r={98} sweep={smooth(k01(t, 0.6, 1.1))} m={m} center={m < 0.5 ? '48,2 M€' : '312'} sub="qué compra" big={22} small={12} />
    </>
  )
}

const M10_TAP = 3.6
function M10({ t }) {
  const comp = t >= M10_TAP
  const out = comp ? { opacity: 1 - p(t, M10_TAP, 0.15) } : {}
  const SELLS = [[SLOTS[0], 3.9, 48], [SLOTS[1], 1.3, 12], [SLOTS[2], 0.9, 8], [SLOTS[3], 0.6, 6]]
  return (
    <>
      <PfHead t={t} kind="company" kicker="Empresa" name="Limpiezas del Duero SL" id="NIF B42000001" kpis={[
        ['Ganados', count(t, 0.3, 0.9, 41)], ['Importe', count(t, 0.35, 0.9, 6.9, meur)],
        ['Tasa de éxito', count(t, 0.4, 0.9, 53, (x) => `${Math.round(x)} %`)], ['Clientes', count(t, 0.45, 0.9, 14)]]} />
      <PfTabs t={t} tabs={[['Resumen', 24, 62], ['Competencia', 94, 88], ['Licitaciones', 190, 84]]} taps={[M10_TAP]} />
      {t < M10_TAP + 0.2 && <>
        <div className="gd-pcard gd-pcard-au" style={{ left: 12, top: 136, width: 222, height: 118, ...enter(t, 1.0, 0.3, 5), ...out }}>
          <b className="gd-ph">De quién depende</b>
          <PfRank t={t} t0={1.2} color={AUTH} rows={[['Ayto. de Soria', '4,3 M€', 1], ['Diputación de Soria', '1,1 M€', 0.3], ['Ayto. de Almazán', '620 k€', 0.16], ['Univ. de Valladolid', '410 k€', 0.1]]} />
        </div>
        <div className="gd-pcard" style={{ left: 242, top: 136, width: 226, height: 118, ...enter(t, 1.1, 0.3, 5), ...out }}>
          <b className="gd-ph">Qué vende</b>
          <div className="gd-sunleg">
            {[['Limpieza', SLOTS[0], 60], ['Jardinería', SLOTS[1], 50], ['Vigilancia', SLOTS[2], 17]].map(([l, c, s], i) => (
              <span key={l} style={enter(t, 2.0 + i * 0.08, 0.25, 3)}><i style={{ background: c }} />{l}<small>{s} % éxito</small></span>
            ))}
          </div>
        </div>
        <div style={{ left: 0, top: 0, ...out }}>
          <MiniSun cx={298} cy={202} r={44} sweep={smooth(k01(t, 1.3, 0.9))} m={0} sects={SELLS} center="6,9 M€" sub="ganados" big={12} small={7} />
        </div>
      </>}
      {comp && <div className="gd-pcard gd-pcard-co" style={{ left: 12, top: 136, width: 456, height: 118, ...enter(t, M10_TAP + 0.1, 0.3, 6) }}>
        <span className="gd-seg" style={{ position: 'absolute', left: 10, top: 8 }}><i className="on">Por ofertas</i><i>Por sectores</i><i>Por contratos parecidos</i></span>
        <span className="gd-duel-h" style={{ top: 34 }}><span>Rival</span><span>Lotes juntos · gana esta / el rival</span></span>
        {[['Serv. Integrales Castilla', 23, 14, 7], ['Clece SA', 17, 5, 10], ['Limpiezas Pisuerga', 12, 8, 3]].map(([n, tog, me, them], i) => {
          const k = p(t, M10_TAP + 0.35 + i * 0.12, 0.5)
          return (
            <div key={n} className="gd-duel" style={{ top: 52 + i * 21, ...enter(t, M10_TAP + 0.25 + i * 0.1, 0.25, 3) }}>
              <u>{n}</u><small>{tog}</small>
              <span><i style={{ width: `${(me / tog) * 100 * k}%`, background: COMP }} /><i style={{ width: `${(them / tog) * 100 * k}%`, background: '#94a3b8' }} /></span>
              <b>{me} / {them}</b>
            </div>
          )
        })}
      </div>}
      <Cursor t={t} acts={[[M10_TAP, 138, 114]]} />
    </>
  )
}

/** Compact: the name, its success as a gauge, and whom it beats and loses to. */
function M10c({ t }) {
  const g = smooth(k01(t, 0.5, 1.1)) * 0.53
  const C = 2 * Math.PI * 46
  return (
    <>
      <div className="gd-cpk" style={{ left: 22, top: 16, ...enter(t, 0.05, 0.3, 5) }}><i style={{ background: COMP }} />Empresa</div>
      <div className="gd-cpname" style={{ left: 22, top: 44, width: 210, ...enter(t, 0.1, 0.3, 5) }}>Limpiezas del Duero</div>
      <svg className="gd-svg" width={W} height={260} aria-hidden="true">
        <circle cx={78} cy={180} r={46} fill="none" stroke="#e3f2e8" strokeWidth={14} />
        <circle cx={78} cy={180} r={46} fill="none" stroke={COMP} strokeWidth={14} strokeLinecap="round"
          strokeDasharray={`${C * g} ${C}`} transform="rotate(-90 78 180)" />
        <text x={78} y={187} textAnchor="middle" className="gd-sun-big" style={{ fontSize: 22 }}>{Math.round(g * 100)} %</text>
      </svg>
      <div className="gd-cpfig col" style={{ left: 142, top: 146, ...enter(t, 0.5, 0.3, 4) }}><b>{count(t, 0.5, 1.0, 41)}</b><small>de 77 ganados</small></div>
      <div className="gd-cpriv" style={{ left: 262, top: 18, width: 200, ...enter(t, 1.0, 0.3, 5) }}>Compite con</div>
      {[['Serv. Castilla', 14, 7], ['Clece', 5, 10], ['Pisuerga', 8, 3]].map(([n, me, them], i) => {
        const k = p(t, 1.4 + i * 0.15, 0.5)
        return (
          <div key={n} className="gd-cduel" style={{ left: 262, top: 54 + i * 64, width: 200, ...enter(t, 1.2 + i * 0.15, 0.3, 5) }}>
            <span>{n}<b>{me} / {them}</b></span>
            <span className="gd-cduel-bar"><i style={{ width: `${(me / (me + them)) * 100 * k}%`, background: COMP }} /><i style={{ width: `${(them / (me + them)) * 100 * k}%`, background: '#94a3b8' }} /></span>
          </div>
        )
      })}
    </>
  )
}

export const DEMOS = {
  M1: { C: M1, T: 6.2, caption: 'Búsqueda', label: 'La búsqueda «mantenimiento de ascensores» encuentra «conservación de aparatos elevadores», un título con la errata «mantenimeinto» y «manteniment dels ascensors», en catalán.' },
  M2: { C: M2, T: 6.6, caption: 'Filtros flexibles', label: 'Se buscan servicios: en el panel de filtros se marca Tipo · Servicios y quedan 860. Al hacerlo flexible vuelven las 1.240, y las publicadas como obras bajan en la lista, con su puntuación multiplicada por 0,70 y en naranja.' },
  M3: { C: M3, T: 5.6, caption: 'Varios filtros', label: 'Al añadir un segundo filtro, sus licitaciones se intercalan en la lista con su color; una que cumple los dos lleva ambas marcas.' },
  M4: { C: M4, T: 6.4, caption: 'Autofiltros', label: 'La frase «obras en plazo en Madrid» se convierte en tres criterios, tipo, estado y ubicación, y la lista baja a 312 resultados.' },
  M5: { C: M5, T: 7.7, hold: 5.6, caption: 'Alertas', label: 'Se guarda una búsqueda con avisos diarios; el email trae dos licitaciones nuevas y una que ha cambiado de estado: ahora está adjudicada.' },
  M6: { C: M6, T: 6.4, caption: 'Red', label: 'Un órgano de contratación y las empresas a las que adjudica, del tamaño de lo adjudicado; al abrir la mayor se ve su ficha y aparecen sus otros órganos.' },
  M7: { C: M7, T: 6.8, caption: 'Filtrar la red', label: 'En la leyenda de la red se pulsa «Contratos» y los contratos desaparecen del mapa. Al abrir una empresa, el historial de arriba suma un paso; al señalar el primero, su órgano se ilumina en la red.' },
  M9: { C: M9, T: 7.6, hold: 4.6, compact: { C: M9c, T: 5.6, label: 'La ficha de un órgano de contratación: su nombre, 312 contratos y 48,2 M€ adjudicados, y un círculo con lo que compra por sector, que pasa de importe a número de contratos.' },
    caption: 'Ficha de un órgano', label: 'La ficha de un órgano de contratación: sus cifras (contratos, importe, empresas, licitaciones abiertas), a quién adjudica y qué compra, en un círculo por sectores que pasa de importe a número de contratos; luego la pestaña Licitaciones con las abiertas.' },
  M10: { C: M10, T: 7.4, hold: 3.2, compact: { C: M10c, T: 5.4, label: 'La ficha de una empresa: su tasa de éxito, 53 %, con 41 contratos ganados de 77, y con quién compite: cuántos lotes gana ella y cuántos el rival.' },
    caption: 'Ficha de una empresa', label: 'La ficha de una empresa: sus cifras (ganados, importe, tasa de éxito, clientes), de quién depende y qué vende con su éxito por sector; luego la pestaña Competencia con sus rivales cara a cara.' },
  M8: { C: M8, T: 7.0, compact: { C: M8c, T: 6.0, label: 'La página de una licitación: su título, el órgano que la convoca, 212.000 € y los días que le quedan; y sus cuatro pestañas: el resumen con la cronología, los lotes con criterios y solvencia, los pliegos y otras parecidas.' },
    caption: 'Licitación', label: 'La página de una licitación: su cabecera con órgano, importe y plazo; luego sus pestañas: el resumen con la cronología, los lotes con sus criterios de adjudicación y solvencia, los pliegos, y las licitaciones similares con su parecido.' },
}

/** A minidemo filling the width of its box. `paused`: shows the hold frame (the profile's cards until hovered).
 * Under COMPACT_BELOW px wide, a demo with a `compact` version draws that one instead (big type, few pieces);
 * `compact` true / false forces the choice.
 * `at`: shows that second of the loop, still (the gallery's scrubber, demos.html). It scales with the box,
 * smoothly, at any width: the whole scene, never a crop. */
export const COMPACT_BELOW = 340

export default function Demo({ id, query, paused = false, at = null, compact = null }) {
  const full = DEMOS[id]
  const box = useRef(null)
  const [bw, setBw] = useState(W)
  const reduce = useReducedMotion()
  // A small box draws the demo's compact version when it has one (`compact` forces either).
  const small = full?.compact && (compact ?? bw < COMPACT_BELOW)
  const d = small ? { ...full, ...full.compact, caption: full.caption } : full
  const loop = useLoop(d?.T || 6, d?.hold ?? (d?.T || 6) - 0.9, !!d && !paused && !reduce && at == null)
  const t = at ?? loop
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const fit = () => { if (el.clientWidth) setBw(el.clientWidth) }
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
    <div className={`gd${small ? ' gd-compact' : ''}`} ref={box} role="img" aria-label={d.label}>
      <div className="gd-stage" style={{ zoom: bw / W }}>
        <div className="gd-scene" style={{ opacity: fade }}><C t={t} query={query} /></div>
        <div className="gd-cap">{d.caption}</div>
      </div>
    </div>
  )
}

export { H as DEMO_H, W as DEMO_W }
