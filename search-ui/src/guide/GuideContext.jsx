// search-ui/src/guide/GuideContext.jsx — the guide: the welcome on the first sign-in, the guided tutorials
// (tutorials.js) and what the user has seen of them (useGuideState). Copy and rules: docs/TUTORIALS.md.
//
// App.jsx shares its state with useGuideBridge(ctx) on every render; the guide reads it to know when a step
// is done and calls ctx.actions for «Hazlo por mí». The bridge setter is a context of its own, stable, so
// sharing never re-renders App: only the guide's layer follows it.
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useAuth } from '../AuthContext.jsx'
import useGuideState from './useGuideState.js'
import { TUTORIALS, tutorialById, nextTutorial, snapshot, suggested } from './tutorials.js'
import { find, reveal } from './dom.js'
import Demo from './demos.jsx'
import { X, Check, ChevronLeft, ChevronRight, LoaderCircle, Search, MousePointer2, Keyboard } from '../icons.js'
import './guide.css'

const BridgeCtx = createContext(() => {})
const GuideCtx = createContext(null)

/** App's side: share the state the tutorials read (see tutorials.js). */
export function useGuideBridge(value) {
  const set = useContext(BridgeCtx)
  useEffect(() => { set(value) })
}

/** The guide: { state, ready, start(id), stop(), resetAll(), tutorials }. */
export const useGuide = () => useContext(GuideCtx)

const today = () => new Date().toISOString().slice(0, 10)
const text = (v, c) => (typeof v === 'function' ? v(c) : v)

function goPage(page) {
  const h = window.location.hash
  if (page === 'red' && !h.startsWith('#/red')) window.location.hash = '#/red'
  if (page === 'search' && (h.startsWith('#/red') || h.startsWith('#/cuenta') || h.startsWith('#/pilot') || h.startsWith('#/licitacion'))) window.location.hash = ''
  if (page === 'any' && (h.startsWith('#/cuenta') || h.startsWith('#/pilot') || h.startsWith('#/licitacion'))) window.location.hash = ''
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
    setTour({ id, i: 0 })
  }, [])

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
    resetAll: () => update(() => ({ welcome: 'dismissed' })),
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
              <Tour key={`${tour.id}-${tour.i}`} def={tutorialById(tour.id)} i={tour.i} ctx={ctx}
                onNext={(did) => {
                  const def = tutorialById(tour.id)
                  const nextDid = { ...(tour.did || {}), ...did }
                  if (tour.i + 1 >= def.steps.length) finish(nextDid)
                  else setTour({ ...tour, i: tour.i + 1, did: nextDid })
                }}
                onExit={stop} />
            )}
            {final && <Final {...final} ctx={ctx} onClose={() => setFinal(null)} onStart={start} />}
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

// ── Following the target ────────────────────────────────────────────────────
// Every animation frame, not on React renders: the light, the card and the gesture are written straight to
// the DOM, so they stay on the target while the page scrolls. The ring is an outline on the target itself
// ([data-gt-on]), drawn by the browser with the element, so it never lags; the dim around it is an overlay.
const frame = typeof window !== 'undefined' && window.requestAnimationFrame
  ? (f) => window.requestAnimationFrame(f) : (f) => setTimeout(f, 16)
const unframe = typeof window !== 'undefined' && window.cancelAnimationFrame
  ? (id) => window.cancelAnimationFrame(id) : (id) => clearTimeout(id)

const M = 12     // margin to the screen edge
const GAP = 14   // between the target and the card
const PAD = 8    // the light's margin around the target
const DOCK_W = 900

/** Where a card w×h goes beside rect: the side it was on if it still fits, else below, above, right or left,
 * the first that fits without covering it; always inside the screen. */
function place(rect, w, h, prev, vw = window.innerWidth, vh = window.innerHeight) {
  const clampX = (x) => Math.min(Math.max(M, x), Math.max(M, vw - w - M))
  const clampY = (y) => Math.min(Math.max(M, y), Math.max(M, vh - h - M))
  if (!rect) return { side: null, left: clampX((vw - w) / 2), top: clampY((vh - h) / 2) }
  const b = rect.top + rect.height
  const r = rect.left + rect.width
  const sides = [
    { side: 'below', left: rect.left, top: b + GAP, room: vh - (b + GAP) - h },
    { side: 'above', left: rect.left, top: rect.top - GAP - h, room: rect.top - GAP - h },
    { side: 'right', left: r + GAP, top: rect.top, room: vw - (r + GAP) - w },
    { side: 'left', left: rect.left - GAP - w, top: rect.top, room: rect.left - GAP - w },
  ]
  const pick = sides.find((c) => c.side === prev && c.room >= 0)
    || sides.find((c) => c.room >= M)
    || sides.slice(0, 2).sort((x, y) => y.room - x.room)[0]
  return { side: pick.side, left: clampX(pick.left), top: clampY(pick.top) }
}

/** Where the card docks when the target lives in a full-screen panel (the filters): a rail on the right,
 * which the panel makes room for (body.gt-dock), or the bottom on narrow screens. */
function dock(w, h, vw, vh) {
  return vw >= DOCK_W
    ? { left: vw - w - 20, top: Math.max(M, (vh - h) / 2) }
    : { left: Math.max(M, (vw - w) / 2), top: vh - h - M }
}

function useFollow(target, gestureAt, refs) {
  useLayoutEffect(() => {
    let id = 0
    let n = 0
    let el = null
    let gel = null
    let side = null
    const mark = (next) => {
      if (next === el) return
      el?.removeAttribute('data-gt-on')
      el = next
      el?.setAttribute('data-gt-on', '')
    }
    const tick = () => {
      if (n++ % 12 === 0 || (el && !el.isConnected)) {
        mark(find(target))
        gel = gestureAt ? find(gestureAt) || el : el
      }
      const vw = window.innerWidth
      const vh = window.innerHeight
      const spot = refs.spot.current
      const card = refs.card.current
      const hand = refs.hand.current
      const r = el?.getBoundingClientRect()
      const docked = !!el?.closest('.ws-overlay')
      document.body.classList.toggle('gt-dock', docked)
      if (spot) {
        if (r) {
          spot.classList.remove('full')
          spot.style.translate = `${r.left - PAD}px ${r.top - PAD}px`
          spot.style.width = `${r.width + 2 * PAD}px`
          spot.style.height = `${r.height + 2 * PAD}px`
        } else spot.classList.add('full')
      }
      if (card) {
        const w = card.offsetWidth
        const h = card.offsetHeight
        document.body.style.setProperty('--gt-dock-h', `${h}px`)
        let pos
        if (docked) pos = dock(w, h, vw, vh)
        else { pos = place(r, w, h, side, vw, vh); side = pos.side }
        card.style.translate = `${Math.round(pos.left)}px ${Math.round(pos.top)}px`
        card.style.visibility = 'visible'
      }
      if (hand) {
        const g = gel?.getBoundingClientRect()
        const onScreen = g && g.bottom > 0 && g.top < vh && g.width > 0
        hand.style.visibility = onScreen ? 'visible' : 'hidden'
        if (onScreen) {
          const kind = hand.dataset.kind
          const x = kind === 'type' ? g.left + Math.min(28, g.width / 2) : g.left + g.width / 2
          const y = kind === 'type' ? g.top : g.top + g.height / 2
          hand.style.translate = `${Math.round(x)}px ${Math.round(y)}px`
        }
      }
      id = frame(tick)
    }
    tick()
    return () => {
      unframe(id)
      mark(null)
      document.body.classList.remove('gt-dock')
    }
  }, [target, gestureAt, refs])
}

/** A beat that re-checks steps that read the page (a modal opened, a message shown). */
function useBeat(ms) {
  const [beat, setBeat] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setBeat((x) => x + 1), ms)
    return () => clearInterval(id)
  }, [ms])
  return beat
}

// ── Gestures: what to do with the hand, drawn where to do it ────────────────
const GESTURE_WORD = { click: 'Pulsa', type: 'Escribe', hover: 'Pasa el ratón' }

function Gesture({ kind, handRef }) {
  return (
    <div ref={handRef} className={`gt-hand gt-hand-${kind}`} data-kind={kind} aria-hidden="true">
      {kind === 'type'
        ? <span className="gt-keys"><Keyboard size={15} /><i className="gt-caret" /></span>
        : <>
            {kind === 'click' && <span className="gt-ripple" />}
            <svg className="gt-pointer" width="26" height="26" viewBox="0 0 24 24">
              <path d="M4.5 3.2 19 10.1c.8.4.7 1.5-.1 1.8l-5.9 1.7-2.6 5.6c-.4.8-1.5.7-1.8-.1L3.3 4.4c-.3-.8.5-1.5 1.2-1.2Z" />
            </svg>
          </>}
    </div>
  )
}

// ── A tutorial, one step at a time ──────────────────────────────────────────
// Every step is the same card: «Paso N de M · título», the progress, the explanation, what to do (with its
// gesture) and, at the foot, the step's own action on the right and «Saltar» / «Hazlo por mí» on the left.
// A step with `parts` is a short tour of its own (the filter criteria, one by one) inside the same card.
function Tour({ def, i, ctx, onNext, onExit }) {
  const step = def.steps[i]
  const parts = step.parts || null
  const [p, setP] = useState(0)
  const part = parts?.[p] || null
  const beat = useBeat(250)
  const begun = useRef(null)
  const fired = useRef(false)
  const [doneFlash, setDoneFlash] = useState(false)
  const [working, setWorking] = useState(null)   // which button started something slow
  const spot = useRef(null)
  const card = useRef(null)
  const hand = useRef(null)
  const refs = useMemo(() => ({ spot, card, hand }), [])

  const target = part?.target || step.target
  const gesture = part ? part.gesture : step.gesture
  useFollow(target, gesture?.at || null, refs)

  // The step begins: what it compares against, what it needs open, and its target in view.
  useEffect(() => {
    begun.current = snapshot(ctx)
    step.before?.(ctx)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    part?.before?.(ctx)
    const id = setTimeout(() => reveal(find(target)), 120)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p])

  const advance = useCallback((did, flash) => {
    if (fired.current) return
    fired.current = true
    if (!flash) { onNext(did); return }
    setDoneFlash(true)
    setTimeout(() => onNext(did), 280)
  }, [onNext])

  // Done by the reader: the app's state or the page says so.
  useEffect(() => {
    if (!step.done || !begun.current) return
    if (step.done(ctx, begun.current)) {
      const did = {}
      if (def.id === 'primeros-pasos' && step.marks) did[step.marks] = true
      advance(did, true)
    }
  }, [ctx, beat, step, advance, def.id])

  // …or by an event where the step points (a hover, a move over the graph).
  useEffect(() => {
    if (!step.event) return
    let n = 0
    const on = (e) => {
      if (e.target instanceof Element && e.target.closest(step.event.selector) && ++n >= (step.event.count || 1)) advance({}, true)
    }
    document.addEventListener(step.event.type, on, true)
    return () => document.removeEventListener(step.event.type, on, true)
  }, [step, advance])

  // A slow action gives up its spinner if nothing comes of it.
  useEffect(() => {
    if (!working) return
    const id = setTimeout(() => setWorking(null), 12000)
    return () => clearTimeout(id)
  }, [working])
  useEffect(() => { if (ctx.status === 'error') setWorking(null) }, [ctx.status])

  const busy = step.busy?.(ctx)
  const retry = step.retry?.()
  const chip = step.chip?.(ctx)
  const examples = step.examples?.(ctx) || []
  const canDo = step.doIt && (!step.canDoIt || step.canDoIt(ctx))
  const run = (which, fn) => { setWorking(which); fn() }
  const n = def.steps.length
  const title = part ? part.title : text(step.title, ctx)
  const body = part ? part.body : text(step.body, ctx)
  const task = part ? part.task : text(step.task, ctx)

  // The foot: one action on the right, at most one way out on the left.
  let primary = null
  let secondary = null
  if (parts) {
    const last = p === parts.length - 1
    primary = { label: last ? 'Terminar' : `Siguiente: ${parts[p + 1].label}`, icon: last ? null : 'next', act: () => (last ? advance() : setP(p + 1)) }
    if (step.optional) secondary = { label: step.skip || 'Saltar este paso', act: () => advance() }
  } else {
    if (step.ack) primary = { label: step.ack, act: () => advance() }
    else if (chip) primary = { id: 'search', label: 'Buscar', icon: 'search', act: () => run('search', () => ctx.actions.search(chip.text)) }
    const doIt = canDo && { id: 'doit', label: step.doItLabel ? text(step.doItLabel, ctx) : 'Hazlo por mí', act: () => run('doit', () => step.doIt(ctx)) }
    if (!primary && doIt) primary = doIt
    else if (doIt) secondary = doIt
    if (step.optional) {
      const skip = { label: step.skip || 'Saltar este paso', act: () => advance() }
      if (!primary) primary = skip
      else secondary = skip
    }
  }
  const btn = (b, cls) => b && (
    <button type="button" className={cls} disabled={!!working && working === b.id} onClick={b.act}>
      {working && working === b.id
        ? <LoaderCircle size={16} className="spinner" aria-hidden="true" />
        : b.icon === 'search' && <Search size={16} aria-hidden="true" />}
      <span>{b.label}</span>
      {b.icon === 'next' && <ChevronRight size={16} aria-hidden="true" />}
    </button>
  )

  return (
    <>
      <div ref={spot} className="gt-spot full" />
      {gesture && !busy && !doneFlash && <Gesture key={`${p}-${gesture.kind}`} kind={gesture.kind} handRef={hand} />}
      <section ref={card} className={`gt-card${doneFlash ? ' is-done' : ''}`} role="dialog" aria-live="polite"
        aria-labelledby="gt-c-title" style={{ visibility: 'hidden' }}>
        <header className="gt-head">
          <h3 id="gt-c-title">
            <span className="gt-step">Paso {i + 1} de {n}</span>
            <span className="gt-title">{title}</span>
            {step.optional && !part && <span className="gt-opt">opcional</span>}
          </h3>
          <button type="button" className="gt-exit" aria-label="Salir del recorrido" title="Salir del recorrido" onClick={onExit}>
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        <div className="gt-progress" aria-hidden="true">
          {def.steps.map((_, k) => (
            <span key={k} className={k < i || (k === i && doneFlash) ? 'done' : k === i ? 'now' : ''}>
              {k === i && parts && !doneFlash && <i style={{ width: `${((p + 1) / parts.length) * 100}%` }} />}
            </span>
          ))}
        </div>
        {body && <p className="gt-body">{body}</p>}
        {parts && (
          <nav className="gt-parts" aria-label="Criterios">
            {parts.map((x, k) => (
              <button key={x.label} type="button" className={`gt-part${k === p ? ' on' : ''}${k < p ? ' seen' : ''}`}
                aria-current={k === p ? 'step' : undefined} onClick={() => setP(k)}>{x.label}</button>
            ))}
          </nav>
        )}
        {doneFlash ? (
          <p className="gt-task gt-ok"><Check size={16} aria-hidden="true" /> Hecho</p>
        ) : busy ? (
          <p className="gt-task gt-busy" role="status"><LoaderCircle size={16} className="spinner" aria-hidden="true" /> {busy}</p>
        ) : task && (
          <p className="gt-task">
            {gesture
              ? <span className="gt-task-ico" title={GESTURE_WORD[gesture.kind]}>{gesture.kind === 'type' ? <Keyboard size={15} /> : <MousePointer2 size={15} />}</span>
              : <span className="gt-task-ico"><ChevronRight size={15} /></span>}
            <span><b>Tu turno:</b> {task}</span>
          </p>
        )}
        {retry && <p className="gt-retry" role="alert">{retry}</p>}
        {chip && !busy && (
          <p className="gt-suggest">
            <span>Prueba con <button type="button" className="gt-inline" onClick={() => run('search', () => ctx.actions.search(chip.text))}>«{chip.text}»</button></span>
            {chip.why && <small className="gt-why">Sugerida para tu empresa: {chip.why}</small>}
          </p>
        )}
        {examples.length > 0 && (
          <div className="gt-chips">
            {examples.map((x) => <button key={x} type="button" className="gt-chip" onClick={() => step.runExample(x)}>{x}</button>)}
          </div>
        )}
        {(primary || secondary || parts) && (
          <footer className="gt-actions">
            {parts && p > 0 && (
              <button type="button" className="gt-back" aria-label="Anterior" onClick={() => setP(p - 1)}><ChevronLeft size={18} /></button>
            )}
            {btn(secondary, 'gt-ghost')}
            <span className="gt-grow" />
            {btn(primary, 'gt-primary')}
          </footer>
        )}
      </section>
    </>
  )
}

// ── After a tutorial ────────────────────────────────────────────────────────
// In the order of the topics (tutorials.js LEVELS): from the basics to the advanced.
const SHOWCASE = [
  ['M4', 'Escríbelo con palabras', '«Obras en plazo en Madrid», y el filtro se rellena.', 'autofiltros'],
  ['M5', 'Avisos', 'Te escribimos cuando sale algo nuevo que encaja, o cambia lo que sigues.', 'avisos'],
  ['M2', 'Exigir o preferir', 'Lo que no cumple un criterio baja en la lista, no desaparece.', 'filtros'],
  ['M6', 'Red de contratación', 'Quién gana con qué órgano, y por cuánto.', 'red'],
]

function Final({ id, did, ctx, onClose, onStart }) {
  const def = tutorialById(id)
  if (!def.showcase) {
    // The next one by topic, unless the tutorial names its own.
    const next = def.final?.next ? tutorialById(def.final.next) : nextTutorial(id)
    return (
      <section className="gt-card gt-final-sm" role="dialog" aria-label={`${def.title}: hecho`}>
        <h3>{def.title}: hecho</h3>
        <div className="gt-actions">
          {next && <button type="button" className="gt-primary" onClick={() => onStart(next.id)}>{def.final?.text || `Siguiente: ${next.title}`}</button>}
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
