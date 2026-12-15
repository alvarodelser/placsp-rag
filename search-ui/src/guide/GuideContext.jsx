// search-ui/src/guide/GuideContext.jsx — the guide: the welcome on the first sign-in, the guided tutorials
// (tutorials.js), help in context (hints.js) and what the user has seen of them (useGuideState). Copy and
// rules: docs/TUTORIALS.md.
//
// App.jsx shares its state with useGuideBridge(ctx) on every render; the guide reads it to know when a step
// is done and calls ctx.actions for «Hazlo por mí». The bridge setter is a context of its own, stable, so
// sharing never re-renders App: only the guide's layer follows it.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useAuth } from '../AuthContext.jsx'
import useGuideState from './useGuideState.js'
import { TUTORIALS, tutorialById, snapshot, suggested } from './tutorials.js'
import { HINTS } from './hints.js'
import { find, reveal } from './dom.js'
import Demo from './demos.jsx'
import { X } from '../icons.js'
import './guide.css'

const BridgeCtx = createContext(() => {})
const GuideCtx = createContext(null)

/** App's side: share the state the tutorials read (see tutorials.js). */
export function useGuideBridge(value) {
  const set = useContext(BridgeCtx)
  useEffect(() => { set(value) })
}

/** The guide: { state, ready, start(id), stop(), resetAll(), setHintsOn(on), tutorials }. */
export const useGuide = () => useContext(GuideCtx)

const today = () => new Date().toISOString().slice(0, 10)
const text = (v, c) => (typeof v === 'function' ? v(c) : v)

function goPage(page) {
  const h = window.location.hash
  if (page === 'red' && !h.startsWith('#/red')) window.location.hash = '#/red'
  if (page === 'search' && (h.startsWith('#/red') || h.startsWith('#/cuenta') || h.startsWith('#/pilot'))) window.location.hash = ''
  if (page === 'any' && (h.startsWith('#/cuenta') || h.startsWith('#/pilot'))) window.location.hash = ''
}

export function GuideProvider({ children }) {
  const { user } = useAuth()
  const [state, update, ready] = useGuideState(user)
  const [ctx, setCtx] = useState(null)
  const [tour, setTour] = useState(null)      // { id, i }
  const [final, setFinal] = useState(null)    // { id, did: { filtered, saved } }
  const [toast, setToast] = useState(null)

  useEffect(() => { if (!user) { setTour(null); setFinal(null) } }, [user])

  const start = useCallback((id) => {
    const def = tutorialById(id)
    if (!def) return
    setFinal(null)
    goPage(def.page)
    setTour({ id, i: 0, from: snapshot(ctx) })
  }, [ctx])

  const finish = useCallback((did) => {
    if (!tour) return
    const def = tutorialById(tour.id)
    update((s) => ({ ...s, done: { ...(s.done || {}), [tour.id]: today() } }))
    setTour(null)
    if (def.showcase || def.final) setFinal({ id: tour.id, did })
    else setToast(`${def.title}: hecho.`)
  }, [tour, update])

  const stop = useCallback(() => {
    setTour(null)
    if (!state.exitNotice) {
      setToast('Puedes retomarlo en Perfil › Guía y tutoriales.')
      update((s) => ({ ...s, exitNotice: 1 }))
    }
  }, [state.exitNotice, update])

  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(null), 5000)
    return () => clearTimeout(id)
  }, [toast])

  const value = useMemo(() => ({
    state, ready, ctx, tutorials: TUTORIALS, start, stop,
    active: tour?.id || null,
    setHintsOn: (on) => update((s) => ({ ...s, hintsOn: on })),
    resetAll: () => update(() => ({ welcome: 'dismissed' })),
    dismissHint: (id) => update((s) => ({ ...s, hints: { ...(s.hints || {}), [id]: 1 } })),
  }), [state, ready, ctx, tour, start, stop, update])

  const busy = !!tour || !!final
  const welcome = user && ready && !state.welcome && ctx?.page === 'search' && !busy

  return (
    <BridgeCtx.Provider value={setCtx}>
      <GuideCtx.Provider value={value}>
        {children}
        {user && ready && ctx && createPortal(
          <div className="gt-root">
            {welcome && (
              <Welcome name={user.display_name}
                onStart={() => { update((s) => ({ ...s, welcome: 'started' })); start('primeros-pasos') }}
                onLater={() => update((s) => ({ ...s, welcome: 'dismissed' }))} />
            )}
            {tour && (
              <Tour key={`${tour.id}-${tour.i}`} def={tutorialById(tour.id)} i={tour.i} ctx={ctx} from={tour.from}
                onNext={(did) => {
                  const def = tutorialById(tour.id)
                  const nextDid = { ...(tour.did || {}), ...did }
                  if (tour.i + 1 >= def.steps.length) finish(nextDid)
                  else setTour({ ...tour, i: tour.i + 1, did: nextDid })
                }}
                onExit={stop} />
            )}
            {final && <Final {...final} ctx={ctx} onClose={() => setFinal(null)} onStart={start} />}
            {!busy && !welcome && state.hintsOn !== false && <Hints ctx={ctx} seen={state.hints || {}} onSeen={value.dismissHint} onStart={start} />}
            {toast && <div className="gt-toast" role="status">{toast}</div>}
          </div>,
          document.body,
        )}
      </GuideCtx.Provider>
    </BridgeCtx.Provider>
  )
}

// ── Welcome ─────────────────────────────────────────────────────────────────
function Welcome({ name, onStart, onLater }) {
  const first = (name || '').trim().split(/\s+/)[0]
  return (
    <div className="gt-backdrop">
      <section className="gt-welcome" role="dialog" aria-modal="true" aria-labelledby="gt-w-title">
        <h2 id="gt-w-title">Te damos la bienvenida{first ? `, ${first}` : ''}. ¿Hacemos juntos tu primera búsqueda?</h2>
        <div className="gt-actions">
          <button type="button" className="gt-primary" onClick={onStart} autoFocus>Empezar · 1 min</button>
          <button type="button" className="gt-ghost" onClick={onLater}>Ahora no</button>
        </div>
        <p className="gt-note">Lo tienes siempre en tu perfil.</p>
      </section>
    </div>
  )
}

// ── Where the target is, followed while the page moves ──────────────────────
function useTarget(target, tick) {
  const [rect, setRect] = useState(null)
  useEffect(() => {
    const el = find(target)
    if (!el) { setRect(null); return }
    const r = el.getBoundingClientRect()
    setRect((old) => (old && old.top === r.top && old.left === r.left && old.width === r.width && old.height === r.height
      ? old : { top: r.top, left: r.left, width: r.width, height: r.height }))
  }, [target, tick])
  return rect
}

function useTick(ms) {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setTick((x) => x + 1), ms)
    const now = () => setTick((x) => x + 1)
    window.addEventListener('scroll', now, true)
    window.addEventListener('resize', now)
    return () => { clearInterval(id); window.removeEventListener('scroll', now, true); window.removeEventListener('resize', now) }
  }, [ms])
  return tick
}

/** Where a card of size w×h goes beside rect: below, above, right or left, the first that fits on screen
 * without covering it; else the side with most room, still off the target where it can be. */
function place(rect, w, h) {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const m = 12
  const gap = 14
  if (!rect) return { left: Math.max(m, (vw - w) / 2), top: Math.max(m, (vh - h) / 2) }
  const clampX = (x) => Math.min(Math.max(m, x), vw - w - m)
  const clampY = (y) => Math.min(Math.max(m, y), vh - h - m)
  const below = { left: clampX(rect.left), top: rect.top + rect.height + gap, room: vh - (rect.top + rect.height + gap) - h }
  const above = { left: clampX(rect.left), top: rect.top - gap - h, room: rect.top - gap - h }
  const right = { left: rect.left + rect.width + gap, top: clampY(rect.top), room: vw - (rect.left + rect.width + gap) - w }
  const left = { left: rect.left - gap - w, top: clampY(rect.top), room: rect.left - gap - w }
  const fit = [below, above, right, left].find((c) => c.room >= m)
  if (fit) return { left: fit.left, top: fit.top }
  const best = [below, above].sort((x, y) => y.room - x.room)[0]
  return { left: best.left, top: clampY(best.top) }
}

// ── A tutorial, one step at a time ──────────────────────────────────────────
function Tour({ def, i, ctx, from, onNext, onExit }) {
  const step = def.steps[i]
  const tick = useTick(300)
  const rect = useTarget(step.target, tick)
  const begun = useRef(null)
  const fired = useRef(false)
  const card = useRef(null)
  const [size, setSize] = useState({ w: 360, h: 220 })

  // The step begins: what it compares against, what it needs open, and its target in view.
  useEffect(() => {
    begun.current = snapshot(ctx)
    step.before?.(ctx)
    const id = setTimeout(() => reveal(find(step.target)), 150)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const advance = useCallback((did) => {
    if (fired.current) return
    fired.current = true
    onNext(did)
  }, [onNext])

  // Done by the reader: the app's state or the page says so.
  useEffect(() => {
    if (!step.done || !begun.current) return
    if (step.done(ctx, begun.current)) {
      const did = {}
      if (def.id === 'primeros-pasos' && i === 2) did.filtered = true
      if (def.id === 'primeros-pasos' && i === 3) did.saved = true
      advance(did)
    }
  }, [ctx, tick, step, advance, def.id, i])

  // …or by an event where the step points (a hover, a move over the graph).
  useEffect(() => {
    if (!step.event) return
    let n = 0
    const on = (e) => {
      if (e.target instanceof Element && e.target.closest(step.event.selector) && ++n >= (step.event.count || 1)) advance()
    }
    document.addEventListener(step.event.type, on, true)
    return () => document.removeEventListener(step.event.type, on, true)
  }, [step, advance])

  useEffect(() => {
    if (card.current) {
      const r = card.current.getBoundingClientRect()
      if (Math.abs(r.width - size.w) > 2 || Math.abs(r.height - size.h) > 2) setSize({ w: r.width, h: r.height })
    }
  })

  const canDo = step.doIt && (!step.canDoIt || step.canDoIt(ctx))
  const chip = step.chip?.(ctx)
  const examples = step.examples?.(ctx) || []
  const retry = step.retry?.()
  const pos = place(rect, size.w, size.h)
  const pad = 6
  const n = def.steps.length

  return (
    <>
      {rect
        ? <div className="gt-spot" style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + 2 * pad, height: rect.height + 2 * pad }} />
        : <div className="gt-dim" />}
      <section ref={card} className="gt-card" style={pos} role="dialog" aria-live="polite" aria-labelledby="gt-c-title">
        <div className="gt-card-head">
          <span className="gt-step" title={def.title}>Paso {i + 1} de {n}</span>
          <button type="button" className="gt-exit" onClick={onExit}>Salir del recorrido</button>
        </div>
        <div className="gt-progress" aria-hidden="true">
          {def.steps.map((_, k) => <span key={k} className={k <= i ? 'on' : ''} />)}
        </div>
        <h3 id="gt-c-title">{text(step.title, ctx)}{step.optional && <small className="gt-opt"> · opcional</small>}</h3>
        {step.body && <p className="gt-body">{text(step.body, ctx)}</p>}
        {step.task && <p className="gt-task"><b>Tu turno:</b> {text(step.task, ctx)}</p>}
        {retry && <p className="gt-retry" role="alert">{retry}</p>}
        {chip && (
          <div className="gt-chips">
            <button type="button" className="gt-chip" onClick={() => ctx.actions.search(chip.text)}>{chip.text}</button>
            {chip.why && <small className="gt-why">Sugerida para tu empresa: {chip.why}</small>}
          </div>
        )}
        {examples.length > 0 && (
          <div className="gt-chips">
            {examples.map((x) => <button key={x} type="button" className="gt-chip" onClick={() => step.runExample(x)}>{x}</button>)}
          </div>
        )}
        <div className="gt-actions">
          {step.ack && <button type="button" className="gt-primary" onClick={() => advance()}>{step.ack}</button>}
          {canDo && (
            <button type="button" className={step.ack ? 'gt-ghost' : 'gt-primary'} onClick={() => step.doIt(ctx)}>
              {step.doItLabel ? text(step.doItLabel, ctx) : 'Hazlo por mí'}
            </button>
          )}
          {step.optional && <button type="button" className="gt-ghost" onClick={() => advance()}>{step.skip || 'Saltar este paso'}</button>}
        </div>
      </section>
    </>
  )
}

// ── After a tutorial ────────────────────────────────────────────────────────
const SHOWCASE = [
  ['M2', 'Exigir o preferir', 'Lo que no cumple un criterio baja en la lista, no desaparece.', 'filtros'],
  ['M4', 'Escríbelo con palabras', '«Obras en plazo en Madrid», y la IA monta el filtro.', 'autofiltros'],
  ['M5', 'Avisos', 'Te escribimos solo cuando sale algo nuevo que encaja.', 'avisos'],
  ['M6', 'Red de contratación', 'Quién gana con qué órgano, y por cuánto.', 'red'],
]

function Final({ id, did, ctx, onClose, onStart }) {
  const def = tutorialById(id)
  if (!def.showcase) {
    const next = tutorialById(def.final.next)
    return (
      <section className="gt-card gt-final-sm" role="dialog" aria-label={`${def.title}: hecho`}>
        <h3>{def.title}: hecho</h3>
        <div className="gt-actions">
          <button type="button" className="gt-primary" onClick={() => onStart(next.id)}>{def.final.text}</button>
          <button type="button" className="gt-ghost" onClick={onClose}>Cerrar</button>
        </div>
      </section>
    )
  }
  const term = ctx?.term
  return (
    <div className="gt-backdrop">
      <section className="gt-final" role="dialog" aria-modal="true" aria-labelledby="gt-f-title">
        <button type="button" className="gt-x" aria-label="Cerrar" onClick={onClose}><X size={18} /></button>
        <h2 id="gt-f-title">Esto es lo básico. Hay más:</h2>
        {(did?.filtered || did?.saved) && (
          <p className="gt-did">
            {did.filtered && 'Tu búsqueda queda filtrada. '}
            {did.saved && 'Tienes licitaciones guardadas en tu perfil.'}
          </p>
        )}
        <div className="gt-showcase">
          {SHOWCASE.map(([demo, title, line, tid]) => (
            <button type="button" key={tid} className="gt-show" onClick={() => onStart(tid)}>
              <Demo id={demo} query={term || suggested(ctx)} />
              <b>{title}</b>
              <span>{line}</span>
            </button>
          ))}
        </div>
        <div className="gt-actions">
          {term && (
            <button type="button" className="gt-primary" onClick={() => { onClose(); ctx.actions.openSaveSearch() }}>
              Recibir avisos de «{term}»
            </button>
          )}
          <button type="button" className={term ? 'gt-ghost' : 'gt-primary'} onClick={onClose}>Seguir buscando</button>
          <button type="button" className="gt-ghost" onClick={() => { onClose(); window.location.hash = '#/cuenta/guia' }}>Ver todos los tutoriales</button>
        </div>
      </section>
    </div>
  )
}

// ── Help in context ─────────────────────────────────────────────────────────
function Hints({ ctx, seen, onSeen, onStart }) {
  const tick = useTick(600)
  const [open, setOpen] = useState(null)
  // The first hint not yet seen whose target is on screen: one dot at a time.
  const hint = useMemo(() => HINTS.find((h) => !seen[h.id] && (!h.when || h.when(ctx)) && find(h.target)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ctx, seen, tick])
  const rect = useTarget(hint?.target, tick)
  if (!hint || !rect) return null
  const dot = { top: rect.top - 7, left: rect.left + rect.width - 7 }
  const isOpen = open === hint.id
  const pos = place({ top: dot.top, left: Math.max(12, dot.left - 300), width: 320, height: 14 }, 320, hint.demo ? 330 : 150)
  return (
    <>
      <button type="button" className="gt-hotspot" style={dot} aria-expanded={isOpen}
        aria-label={`Novedad: ${hint.title}`} onClick={() => setOpen(isOpen ? null : hint.id)}>
        <span className="gt-ping" aria-hidden="true" />
      </button>
      {isOpen && (
        <section className="gt-hint" style={pos} role="dialog" aria-label={hint.title}>
          {hint.demo && <Demo id={hint.demo} query={suggested(ctx)} />}
          <div className="gt-hint-body">
            <h3>{hint.title}</h3>
            <p>{hint.text}</p>
            <div className="gt-actions">
              {hint.tutorial && (
                <button type="button" className="gt-link" onClick={() => { onSeen(hint.id); setOpen(null); onStart(hint.tutorial) }}>
                  Ver el tutorial
                </button>
              )}
              <button type="button" className="gt-primary" onClick={() => { onSeen(hint.id); setOpen(null) }}>Entendido</button>
            </div>
          </div>
        </section>
      )}
    </>
  )
}
