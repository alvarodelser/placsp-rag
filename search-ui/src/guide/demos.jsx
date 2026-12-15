// search-ui/src/guide/demos.jsx — the minidemos (docs/TUTORIALS.md «Minidemos»): short loops that show a
// feature on a pared-down copy of the interface. Drawn on a 480×300 stage scaled to the box, driven by a
// clock (useLoop), not by video: crisp at any size, no files, and the copy can carry the user's own search.
// The pieces copy the app's own: the result card (ResultCard), the filter panel (FilterWorkspace), the
// digest email (search-api/digest.py) and the network's side panel (red/Details).
// With «reducir movimiento», or `paused`, the hold frame shows, still.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Bell, Bookmark, Euro, FileSignature, Layers, ListChecks, ListFilterPlus, LoaderCircle, MapPin, Search } from '../icons.js'
import { INCLUDE_COLORS } from '../filters.js'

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
function RCard({ top, h, badges = ['Licitación', 'En plazo'], score, bands, style, children }) {
  return (
    <div className="gd-rcard" style={{ left: 24, top, width: 432, height: h, ...style }}>
      {bands && <span className="gd-bands">{bands.map((c, i) => <i key={i} style={{ background: c.color || c, ...c.style }} />)}</span>}
      <div className="gd-rmain">
        {(badges || score != null) && (
          <div className="gd-rtop">
            {(badges || []).map((b) => <span key={b} className={`gd-badge${b === 'En plazo' ? ' ok' : ''}`}>{b}</span>)}
            {score != null && <span className="gd-rscore">{score}%</span>}
          </div>
        )}
        {children}
      </div>
      <span className="gd-gutter"><Bookmark size={13} aria-hidden="true" /></span>
    </div>
  )
}

/** «Cumple ● Filtro A y ● Filtro B», as ResultCard's match line. */
const Met = ({ gs, style }) => (
  <span className="gd-match" style={style}>Cumple {gs.map(([name, color, st], i) => (
    <span key={name} className="gd-match-g" style={{ '--g': color, ...st }}>{i > 0 && <span className="gd-match-sep">y</span>}<i />{name}</span>
  ))}</span>
)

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
          <RCard key={i} top={66 + i * 64} h={60} score={r.s} badges={['Licitación', 'Servicios', 'En plazo']} style={enter(t, 1.5 + i * 0.12)}>
            <span className="gd-rtitle">{r.parts.map(([w, hl], j) => (hl ? <mark key={j} className="gd-hl" style={{ backgroundSize: `${lit * 100}% 100%` }}>{w}</mark> : w))}</span>
            <span className="gd-rrow"><b>Órgano:</b> {r.org}</span>
          </RCard>
        )
      })}
    </>
  )
}

// ── M2 · Exigir o preferir ──────────────────────────────────────────────────
// The filter panel: Presupuesto, the minimum dragged to 100.000 €, then «Flexibilizar»; then the results.
const SL = { x0: 186, x1: 444, y: 112 }
const HIST = [3, 5, 8, 12, 15, 17, 16, 14, 12, 10, 8, 6, 5, 3, 2, 1]
function M2({ t }) {
  const drag = smooth(k01(t, 1.15, 0.65))
  const pos = 0.4 * drag // 100.000 € on the log axis from 1.000 € to 100 M€
  const kx = lerp(SL.x0, SL.x1, pos)
  const min = Math.round(10 ** (3 + 5 * pos) / (pos > 0.3 ? 10000 : 100)) * (pos > 0.3 ? 10000 : 100)
  const flex = t > 2.45
  const count = t < 2.45 ? Math.round(lerp(1240, 310, drag)) : roll(t, 2.5, 0.45, 310, 1240)
  const panel = 1 - p(t, 3.3, 0.25)
  const res = (i) => enter(t, 3.5 + i * 0.12, 0.3)
  return (
    <>
      {panel > 0.01 && (
        <Workspace count={count} badge={t > 1.8 ? 1 : null} style={{ opacity: panel, transform: `scale(${lerp(0.97, 1, panel)})` }}>
          <div className="gd-ws-side" />
          {[[Layers, 'CPV'], [MapPin, 'Ubicación'], [Euro, 'Presupuesto'], [ListChecks, 'Estado'], [FileSignature, 'Tipo']].map(([Icon, label], i) => (
            <CritItem key={label} Icon={Icon} label={label} on={i === 2 && t > 0.55} style={{ left: 6, top: 36 + i * 27, width: 138 }}
              badge={i === 2 && t > 1.8 ? pop(t, 1.8) : null} soft={i === 2 && flex ? pop(t, 2.45) : null} />
          ))}
          <div className="gd-hist" style={{ left: SL.x0 - 16, top: 50, width: SL.x1 - SL.x0, opacity: p(t, 0.6, 0.3) }}>
            {HIST.map((v, i) => <i key={i} style={{ height: v * 2.4, opacity: (i + 0.5) / HIST.length < pos ? 0.35 : 1 }} />)}
          </div>
          <div className="gd-layer" style={{ opacity: p(t, 0.6, 0.3) }}>
            <span className="gd-track" style={{ left: SL.x0 - 16, top: SL.y - 7, width: SL.x1 - SL.x0 }} />
            <span className="gd-track on" style={{ left: kx - 16, top: SL.y - 7, width: SL.x1 - kx }} />
            {['10k', '100k', '1M', '10M'].map((l, i) => <span key={l} className="gd-tick" style={{ left: lerp(SL.x0, SL.x1, 0.2 * (i + 1)) - 26, top: SL.y + 2 }}>{l}</span>)}
            <span className="gd-knob" style={{ left: kx - 16 - 7, top: SL.y - 13 }} />
            <span className="gd-knob" style={{ left: SL.x1 - 16 - 7, top: SL.y - 13 }} />
            <span className="gd-val" style={{ left: SL.x0 - 16, top: SL.y + 18 }}>{nf(min)} €</span>
            <span className="gd-val" style={{ left: SL.x1 - 16 - 104, top: SL.y + 18, width: 104 }}>100.000.000 €</span>
          </div>
          <span className={`gd-strict${flex ? ' on' : ''}`} style={{ right: 12, top: 176, ...(t > 1.8 ? (flex ? pop(t, 2.45) : enter(t, 1.85, 0.25, 4)) : { opacity: 0 }) }}>
            {flex ? '≈ Flexible · −30 %' : 'Flexibilizar'}
          </span>
        </Workspace>
      )}
      {panel < 1 && (
        <>
          {[92, 85].map((s, i) => (
            <RCard key={s} top={8 + i * 60} h={54} score={s} style={res(i)}>
              <Bar w={[260, 220][i]} style={{ height: 10, background: '#d5dae5' }} /><Bar w={[150, 170][i]} />
            </RCard>
          ))}
          {[62, 55].map((s, i) => (
            <RCard key={s} top={128 + i * 60} h={54} score={s} style={res(2 + i)}>
              <span className="gd-match gd-match-pen" style={pop(t, 4.0 + i * 0.15)}>No cumple Presupuesto (×0,70)</span>
              <Bar w={[240, 200][i]} style={{ height: 10, background: '#d5dae5' }} />
            </RCard>
          ))}
        </>
      )}
      <Cursor t={t} acts={[[0.55, 80, 108], [1.15, SL.x0, SL.y, 'drag', lerp(SL.x0, SL.x1, 0.4), SL.y, 0.65], [2.45, 412, 193], [3.2, 402, 235]]} />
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
    { y: 74, gs: [['Filtro A', BLUE]], w: 260 },
    { y: 74 + 46 * (1 + ins), gs: [['Filtro A', BLUE], ...(both ? [['Filtro B', CYAN, pop(t, 2.5)]] : [])], w: 230, both: true },
    { y: 74 + 46 * (2 + ins), gs: [['Filtro A', BLUE]], w: 200 },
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
          <Met gs={r.gs} />
          <Bar w={r.w} />
        </RCard>
      ))}
      <RCard top={120} h={40} badges={null} bands={[CYAN]} style={{ opacity: clamp((ins - 0.7) / 0.3), transform: `scale(${0.96 + 0.04 * ins})` }}>
        <Met gs={[['Filtro B', CYAN]]} />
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
          <ListFilterPlus size={14} className="gd-spark" aria-hidden="true" />
          <span className="gd-search-txt">{typed(t, 0.2, 1.3, text)}<i className="gd-caret" style={{ opacity: t < 1.5 ? 1 : 0 }} /></span>
          <span className={`gd-go${busy ? ' busy' : ''}`}>
            {busy ? <LoaderCircle size={12} aria-hidden="true" style={{ transform: `rotate(${(t - 1.75) * 720}deg)` }} /> : <ListFilterPlus size={12} aria-hidden="true" />} Interpretar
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
      <div className="gd-mail" style={{ left: 60, top: 6, width: 360, height: 248, ...enter(t, 2.9, 0.35, -14) }}>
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
      <Cursor t={t} acts={[[0.6, 356, 29], [1.4, 300, 143], [2.0, 340, 205]]} />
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

// Compact (a box narrower than COMPACT_MIN px): the stage is seen through a 300×188 window that follows the
// action, so the text stays readable instead of shrinking to half. `cam`: [time, x, y] of the window's centre
// on the 480×260 scene, eased from one to the next. `short`: the caption, for the narrower bar.
const CW = 300
const CH = 188
const COMPACT_MIN = 330

export const DEMOS = {
  M1: { C: M1, short: 'Otras palabras, erratas, idiomas', cam: [[0, 160, 94], [1.9, 160, 94], [2.5, 160, 160]], T: 6.2, caption: 'Por significado: otras palabras, erratas, otros idiomas', label: 'La búsqueda «mantenimiento de ascensores» encuentra «conservación de aparatos elevadores», un título con la errata «mantenimeinto» y «manteniment dels ascensors», en catalán.' },
  M2: { C: M2, short: 'Exige o solo prefiere', cam: [[0, 150, 100], [1.95, 150, 100], [2.25, 330, 170], [3.4, 330, 170], [3.6, 160, 160]], T: 6.6, caption: 'Exige un criterio, o solo prefiérelo', label: 'En el panel de filtros se pide un presupuesto de más de 100.000 €: quedan 310. Al hacerlo flexible vuelven las 1.240, y las que no lo cumplen bajan en la lista con su puntuación multiplicada por 0,70.' },
  M3: { C: M3, short: 'Dos filtros, una lista', cam: [[0, 150, 100], [2.3, 150, 100], [2.8, 150, 150]], T: 5.6, caption: 'Dos filtros, una sola lista', label: 'Al añadir un segundo filtro, sus licitaciones se intercalan en la lista con su color; una que cumple los dos lleva ambas marcas.' },
  M4: { C: M4, short: 'Dilo en una frase', cam: [[0, 160, 100], [1.3, 160, 100], [1.55, 310, 100], [2.25, 310, 100], [2.7, 175, 170]], T: 6.4, caption: 'Dilo en una frase y el filtro se rellena', label: 'La frase «obras en plazo en Madrid» se convierte en tres criterios, tipo, estado y ubicación, y la lista baja a 312 resultados.' },
  M5: { C: M5, short: 'Lo nuevo y lo que cambia', cam: [[0, 300, 100], [0.6, 300, 100], [0.9, 240, 132], [2.6, 240, 132], [2.9, 210, 100], [3.8, 210, 100], [4.2, 210, 160]], T: 6.8, caption: 'Lo nuevo y lo que cambia, en tu email', label: 'Se guarda una búsqueda con avisos diarios; el email trae dos licitaciones nuevas y una que ha cambiado de estado: ahora está adjudicada.' },
  M6: { C: M6, short: 'Quién gana con quién', cam: [[0, 150, 130], [3.9, 150, 130], [4.4, 330, 130]], T: 6.4, caption: 'Quién gana con quién, y por cuánto', label: 'Un órgano de contratación y las empresas a las que adjudica, del tamaño de lo adjudicado; al abrir la mayor se ve su ficha y aparecen sus otros órganos.' },
}

/** The window's top-left corner on the scene at time t (compact): the track's centres, eased, kept inside. */
function camAt(t, cam) {
  let [, x, y] = cam[0]
  for (let i = 1; i < cam.length; i++) {
    const [t0, x0, y0] = cam[i - 1]
    const [t1, x1, y1] = cam[i]
    if (t <= t0) break
    const k = smooth(k01(t, t0, t1 - t0))
    x = lerp(x0, x1, k)
    y = lerp(y0, y1, k)
  }
  return [Math.max(0, Math.min(W - CW, x - CW / 2)), Math.max(0, Math.min(H - 40 - CH, y - CH / 2))]
}

/** A minidemo filling the width of its box. `paused`: shows the hold frame (the profile's cards until hovered).
 * `at`: shows that second of the loop, still (the gallery's scrubber, demos.html). `compact`: the small-box
 * version; by default, when the box is narrower than COMPACT_MIN. */
export default function Demo({ id, query, paused = false, at = null, compact: forced }) {
  const d = DEMOS[id]
  const box = useRef(null)
  const [bw, setBw] = useState(W)
  const reduce = useReducedMotion()
  const loop = useLoop(d?.T || 6, (d?.T || 6) - 0.9, !!d && !paused && !reduce && at == null)
  const t = at ?? loop
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const fit = () => setBw(el.clientWidth || W)
    fit()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  if (!d) return null
  const { C } = d
  const fade = p(t, 0, 0.25) * (1 - p(t, d.T - 0.35, 0.3))
  if (forced ?? bw < COMPACT_MIN) {
    const [x, y] = camAt(t, d.cam)
    return (
      <div className="gd compact" ref={box} role="img" aria-label={d.label}>
        <div className="gd-stage" style={{ width: CW, height: CH + 40, transform: `scale(${bw / CW})` }}>
          <div className="gd-view">
            <div className="gd-scene" style={{ opacity: fade, transform: `translate(${-x}px, ${-y}px)` }}><C t={t} query={query} /></div>
          </div>
          <div className="gd-cap">{d.short}</div>
        </div>
      </div>
    )
  }
  return (
    <div className="gd" ref={box} role="img" aria-label={d.label}>
      <div className="gd-stage" style={{ transform: `scale(${bw / W})` }}>
        <div className="gd-scene" style={{ opacity: fade }}><C t={t} query={query} /></div>
        <div className="gd-cap">{d.caption}</div>
      </div>
    </div>
  )
}

export { H as DEMO_H, W as DEMO_W }
