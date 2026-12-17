// search-ui/src/guide/GuideContext.jsx — the guide: the welcome on the first sign-in, the guided tutorials
// (tutorials.js) and what the user has seen of them (useGuideState).
//
// App.jsx shares its state with useGuideBridge(ctx) on every render; the guide reads it to know when a step
// is done and calls ctx.actions for «Hazlo por mí». The bridge setter is a context of its own, stable, so
// sharing never re-renders App: only the guide's layer follows it.
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useAuth } from '../AuthContext.jsx'
import useGuideState from './useGuideState.js'
import { TUTORIALS, tutorialById, nextTutorial, snapshot } from './tutorials.js'
import { find, reveal, visible } from './dom.js'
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
  // The fichas (a licitación, an órgano, an empresa) start where the reader is, or from the search.
  if (page === 'fichas' && (h.startsWith('#/cuenta') || h.startsWith('#/pilot'))) window.location.hash = ''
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
    if (def.showcase || def.final || nextTutorial(tour.id)) setFinal({ id: tour.id, did })   // «hecho», with the next one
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
              <Tour key={tour.id} def={tutorialById(tour.id)} i={tour.i} ctx={ctx}
                onNext={(did) => {
                  const def = tutorialById(tour.id)
                  const nextDid = { ...(tour.did || {}), ...did }
                  if (tour.i + 1 >= def.steps.length) finish(nextDid)
                  else setTour({ ...tour, i: tour.i + 1, did: nextDid })
                }}
                onExit={stop} />
            )}
            {final && <Final {...final} onClose={() => setFinal(null)} onStart={start} />}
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

/** A target this big is a container (a list, a map, the panel): no ring round it, the card and the hand say
 * where to look. Only things the size of a control or a card get the ring. */
function isWide(r, vw, vh) {
  return r.height > vh * 0.45 || r.width * r.height > vw * vh * 0.14
}

/** Everything a glow names: every visible match of a selector, or what a function or list finds. */
function findAll(t) {
  if (typeof t !== 'string') return [find(t)].filter(Boolean)
  return [...document.querySelectorAll(t)].filter((x) => visible(x)).slice(0, 8)
}

function useFollow(target, gestureAt, glowAt, ring, refs) {
  const moved = useRef(false)   // a target was followed before: a new one is glided to, not jumped to
  useLayoutEffect(() => {
    let id = 0
    let n = 0
    let el = null
    let gel = null
    let side = null
    let timer = 0
    let glows = []
    const all = () => [refs.spot.current, refs.card.current, refs.hand.current].filter(Boolean)
    // The card, the light and the hand travel to their next place (a step, a stage, a panel opening).
    const glide = () => {
      all().forEach((x) => x.dataset.placed && x.classList.add('gt-glide'))
      clearTimeout(timer)
      timer = setTimeout(() => all().forEach((x) => x.classList.remove('gt-glide')), 480)
    }
    if (moved.current) glide()
    moved.current = true
    const mark = (next) => {
      if (next === el) return
      el?.removeAttribute('data-gt-on')
      el = next
      el?.setAttribute('data-gt-on', '')
    }
    // What the card talks about glows softly (the similarity, the count), wherever it is now.
    const glow = () => {
      const next = glowAt ? findAll(glowAt) : []
      glows.filter((g) => !next.includes(g)).forEach((g) => g.removeAttribute('data-gt-glow'))
      next.forEach((g) => g.setAttribute('data-gt-glow', ''))
      glows = next
    }
    const tick = () => {
      if (n++ % 12 === 0 || (el && !el.isConnected)) {
        const next = find(target)
        if (el && next && next !== el) glide()
        mark(next)
        const g = gestureAt ? find(gestureAt) || el : el
        if (gel && g && g !== gel) glide()
        gel = g
        glow()
      }
      const vw = window.innerWidth
      const vh = window.innerHeight
      const spot = refs.spot.current
      const card = refs.card.current
      const hand = refs.hand.current
      const r = el?.getBoundingClientRect()
      if (el && r) {
        const wide = !ring && isWide(r, vw, vh) ? 'wide' : ''
        if (el.getAttribute('data-gt-on') !== wide) el.setAttribute('data-gt-on', wide)
      }
      const docked = !!el?.closest('.ws-overlay')
      document.body.classList.toggle('gt-dock', docked)
      if (spot) {
        if (r) {
          spot.classList.remove('full')
          spot.style.translate = `${r.left - PAD}px ${r.top - PAD}px`
          spot.style.width = `${r.width + 2 * PAD}px`
          spot.style.height = `${r.height + 2 * PAD}px`
        } else spot.classList.add('full')
        spot.dataset.placed = '1'
      }
      if (card) {
        const w = card.offsetWidth
        const h = card.offsetHeight
        document.body.style.setProperty('--gt-dock-h', `${h}px`)
        let pos
        if (docked) pos = dock(w, h, vw, vh)
        else if (r && !ring && isWide(r, vw, vh)) {
          // Round a container the card takes a side if one has room, else the lower right corner: never the middle.
          pos = place(r, w, h, side, vw, vh)
          const covers = pos.left < r.left + r.width && pos.left + w > r.left && pos.top < r.top + r.height && pos.top + h > r.top
          if (covers) pos = { side: 'corner', left: vw - w - 20, top: vh - h - 20 }
          side = pos.side
        } else { pos = place(r, w, h, side, vw, vh); side = pos.side }
        card.style.translate = `${Math.round(pos.left)}px ${Math.round(pos.top)}px`
        card.style.visibility = 'visible'
        card.dataset.placed = '1'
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
          hand.dataset.placed = '1'
        }
      }
      id = frame(tick)
    }
    tick()
    return () => {
      unframe(id)
      clearTimeout(timer)
      all().forEach((x) => x.classList.remove('gt-glide'))
      mark(null)
      glows.forEach((g) => g.removeAttribute('data-gt-glow'))
      document.body.classList.remove('gt-dock')
    }
  }, [target, gestureAt, glowAt, ring, refs])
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
const GESTURE_WORD = { click: 'Pulsa', type: 'Escribe', hover: 'Pasa el ratón', drag: 'Arrastra' }

function Gesture({ kind, handRef }) {
  return (
    <div ref={handRef} className={`gt-hand gt-hand-${kind}`} data-kind={kind} aria-hidden="true">
      {kind === 'type'
        ? <span className="gt-keys"><Keyboard size={15} /><i className="gt-caret" /></span>
        : <>
            {kind === 'click' && <span className="gt-ripple" />}
            {kind === 'drag' && <span className="gt-drag-trail" />}
            <svg className="gt-pointer" width="26" height="26" viewBox="0 0 24 24">
              <path d="M4.5 3.2 19 10.1c.8.4.7 1.5-.1 1.8l-5.9 1.7-2.6 5.6c-.4.8-1.5.7-1.8-.1L3.3 4.4c-.3-.8.5-1.5 1.2-1.2Z" />
            </svg>
          </>}
    </div>
  )
}

// ── A tutorial, one step at a time ──────────────────────────────────────────
// Every step is the same small card: «Paso N de M · título», the progress, a line or two, what to do (with its
// gesture) and the foot: blue only for the step's own action, gray for help («Hazlo por mí») and ways out.
// The card, the light and the hand stay mounted for the whole tutorial and glide from step to step.
// A step with `parts` is a short tour of its own (the filter criteria, one by one) inside the same card; a step
// with `stage` changes what it asks as the reader goes (open the panel → pick → «Ver resultados»).
// The tour never holds the reader: it steps aside while they read a licitación or a modal of their own.
function Tour({ def, i, ctx, onNext, onExit }) {
  const step = def.steps[i]
  const parts = step.parts || null
  const [p, setP] = useState(0)
  const [doneFlash, setDoneFlash] = useState(false)
  const [working, setWorking] = useState(null)   // which button started something slow
  const [shownI, setShownI] = useState(i)
  if (shownI !== i) { setShownI(i); setP(0); setDoneFlash(false); setWorking(null) }
  const free = !!(parts && step.free)
  const beat = useBeat(250)
  // A free step explains whichever criterion tab is open, however the reader got there; a walked one, its stop.
  const openTab = free ? document.querySelector('.ws-cat.on')?.textContent || '' : ''
  const fp = free ? parts.findIndex((x) => openTab.includes(x.tab)) : -1
  const part = free ? null : parts?.[p] || null
  const topic = free && fp >= 0 ? parts[fp] : null
  // What the step compares against: the state when it began, taken before its first render.
  const begun = useRef(null)
  const begunAt = useRef(-1)
  const fired = useRef(false)
  if (begunAt.current !== i) { begunAt.current = i; begun.current = snapshot(ctx); fired.current = false }
  const spot = useRef(null)
  const card = useRef(null)
  const hand = useRef(null)
  const refs = useMemo(() => ({ spot, card, hand }), [])

  const stageKey = step.stage ? step.stage(ctx, begun.current) : null
  const stages = typeof step.stages === 'function' ? step.stages(stageKey, ctx) : step.stages?.[stageKey]
  const stage = (stageKey && stages) || {}
  const target = part?.target || stage.target || step.target
  const gesture = part ? part.gesture : ('gesture' in stage ? stage.gesture : step.gesture)
  const glowAt = part?.glow || ('glow' in stage ? stage.glow : step.glow) || null
  useFollow(target, gesture?.at || null, glowAt, !!step.ring, refs)

  // Out of the way while the reader is elsewhere: another page, or a modal the step does not point into.
  const offPage = def.page !== 'any' && def.page !== 'fichas' && ctx.page !== def.page
  const modal = find('.modal')
  const lit = modal && find(target)
  const paused = offPage || (!!modal && !(lit && modal.contains(lit)))
  useEffect(() => {
    document.body.classList.toggle('gt-paused', paused)
    return () => document.body.classList.remove('gt-paused')
  }, [paused])

  // The step begins: what it needs open, and its target in view.
  useEffect(() => {
    step.before?.(ctx)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i])
  useEffect(() => {
    part?.before?.(ctx)
    const id = setTimeout(() => reveal(find(target)), 120)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i, p])

  const advance = useCallback((did, flash) => {
    if (fired.current) return
    fired.current = true
    if (!flash) { onNext(did); return }
    setDoneFlash(true)
    setTimeout(() => onNext(did), 320)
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

  // What the app recounts as the reader chooses (the filter count, the tab's figures) pulses when it changes.
  const lastCount = useRef(null)
  useEffect(() => {
    if (!step.pulse) return
    const el = find(step.pulse.watch)
    const now = el?.textContent || null
    if (!now) { lastCount.current = null; return }
    if (now.includes('Calculando')) return
    const before = lastCount.current
    lastCount.current = now
    if (before == null || before === now) return
    const els = [el, ...document.querySelectorAll(step.pulse.also || ':not(*)')]
    els.forEach((x) => { x.classList.remove('gt-pulse'); void x.offsetWidth; x.classList.add('gt-pulse') })
    const id = setTimeout(() => els.forEach((x) => x.classList.remove('gt-pulse')), 1200)
    return () => clearTimeout(id)
  }, [beat, step])

  // A slow action gives up its spinner if nothing comes of it.
  useEffect(() => {
    if (!working) return
    const id = setTimeout(() => setWorking(null), 12000)
    return () => clearTimeout(id)
  }, [working])
  useEffect(() => { if (ctx.status === 'error') setWorking(null) }, [ctx.status])

  const waiting = !paused && !!step.busy?.(ctx)
  useEffect(() => {
    document.body.classList.toggle('gt-waiting', waiting)
    return () => document.body.classList.remove('gt-waiting')
  }, [waiting])

  if (paused) {
    return offPage ? (
      <div className="gt-paused-pill" role="status">
        <span>{def.title}: en pausa</span>
        <button type="button" className="gt-ghost" onClick={() => goPage(def.page)}>Volver al recorrido</button>
        <button type="button" className="gt-exit" aria-label="Salir del recorrido" onClick={onExit}><X size={15} aria-hidden="true" /></button>
      </div>
    ) : null
  }

  const busy = step.busy?.(ctx)
  const retry = step.retry?.()
  const chip = step.chip?.(ctx)
  const typed = step.typed?.() || ''
  const examples = step.examples?.(ctx) || []
  const canDo = step.doIt && (!step.canDoIt || step.canDoIt(ctx))
  const run = (which, fn) => { setWorking(which); fn() }
  const n = def.steps.length
  const title = part ? part.title : text(step.title, ctx)
  const body = part ? part.body : topic ? <><b>{topic.title}.</b> {topic.body}</> : text(step.body, ctx)
  const task = part ? part.task : text(stage.task ?? step.task, ctx)

  // The foot: the step's own action, blue, on the right; help and ways out in gray. The last step always
  // ends with «Finalizar»: nothing in it is required.
  const lastStep = i === n - 1
  let primary = null
  let help = null
  const skip = step.optional && !lastStep ? { label: step.skip || 'Saltar este paso', act: () => { step.skipDo?.(ctx); advance() } } : null
  if (parts && !free) {
    const last = p === parts.length - 1
    primary = { label: last ? 'Terminar' : `Siguiente: ${parts[p + 1].label}`, icon: last ? null : 'next', act: () => (last ? advance() : setP(p + 1)) }
  } else if (chip) {
    help = { id: 'doit', label: 'Hazlo por mí', act: () => run('doit', () => ctx.actions.search(chip.text)) }
    primary = { id: 'search', label: 'Buscar', icon: 'search', off: !typed, act: () => typed && run('search', () => ctx.actions.search(typed)) }
  } else {
    if (step.ack || lastStep) primary = { label: lastStep ? 'Finalizar' : step.ack, act: () => advance() }
    if (canDo) help = { id: 'doit', label: step.doItLabel ? text(step.doItLabel, ctx) : 'Hazlo por mí', act: () => run('doit', () => step.doIt(ctx)) }
  }
  const btn = (b, cls) => b && (
    <button type="button" className={`${cls}${b.off ? ' is-off' : ''}`} disabled={b.off || (!!working && working === b.id)} onClick={b.act}>
      {working && working === b.id
        ? <LoaderCircle size={15} className="spinner" aria-hidden="true" />
        : b.icon === 'search' && <Search size={15} aria-hidden="true" />}
      <span>{b.label}</span>
      {b.icon === 'next' && <ChevronRight size={15} aria-hidden="true" />}
    </button>
  )

  return (
    <>
      <div ref={spot} className={`gt-spot full${step.dim ? '' : ' nodim'}`} />
      {gesture && !busy && !doneFlash && <Gesture key={gesture.kind} kind={gesture.kind} handRef={hand} />}
      <section ref={card} className={`gt-card${doneFlash ? ' is-done' : ''}`} role="dialog" aria-live="polite"
        aria-labelledby="gt-c-title" style={{ visibility: 'hidden' }}>
        <header className="gt-head">
          <h3 id="gt-c-title">
            <span className="gt-step">Paso {i + 1} de {n}</span>
            <span className="gt-title" key={`${i}-${p}`}>{title}</span>
          </h3>
          <button type="button" className="gt-exit" aria-label="Salir del recorrido" title="Salir del recorrido" onClick={onExit}>
            <X size={15} aria-hidden="true" />
          </button>
        </header>
        <div className="gt-progress" aria-hidden="true">
          {def.steps.map((_, k) => (
            <span key={k} className={k < i || (k === i && doneFlash) ? 'done' : k === i ? 'now' : ''}>
              {k === i && parts && !free && !doneFlash && <i style={{ width: `${((p + 1) / parts.length) * 100}%` }} />}
            </span>
          ))}
        </div>
        <div className="gt-inner" key={`${i}-${p}`}>
          {body && <p className="gt-body">{body}</p>}
          {step.links && !part && (
            <nav className="gt-parts" aria-label="Criterios">
              {step.links.map((l) => <button key={l.label} type="button" className="gt-part" onClick={() => l.act(ctx)}>{l.label}</button>)}
            </nav>
          )}
          {free && (
            <nav className="gt-parts" aria-label="Criterios">
              {parts.map((x, k) => (
                <button key={x.label} type="button" className={`gt-part${k === fp ? ' on' : ''}`}
                  aria-current={k === fp ? 'true' : undefined} onClick={() => x.before?.(ctx)}>{x.label}</button>
              ))}
            </nav>
          )}
          {parts && !free && (
            <nav className="gt-parts" aria-label="Criterios">
              {parts.map((x, k) => (
                <button key={x.label} type="button" className={`gt-part${k === p ? ' on' : ''}${k < p ? ' seen' : ''}`}
                  aria-current={k === p ? 'step' : undefined} onClick={() => setP(k)}>{x.label}</button>
              ))}
            </nav>
          )}
          {doneFlash ? (
            <p className="gt-task gt-ok"><Check size={15} aria-hidden="true" /> Hecho</p>
          ) : busy ? (
            <p className="gt-task gt-busy" role="status"><LoaderCircle size={15} className="spinner" aria-hidden="true" /> {busy}</p>
          ) : task && (
            <p className="gt-task" key={stageKey || 'task'}>
              {gesture
                ? <span className="gt-task-ico" title={GESTURE_WORD[gesture.kind]}>{gesture.kind === 'type' ? <Keyboard size={13} /> : <MousePointer2 size={13} />}</span>
                : <span className="gt-task-ico"><ChevronRight size={13} /></span>}
              <span><b>Tu turno:</b> {task}</span>
            </p>
          )}
          {retry && <p className="gt-retry" role="alert">{retry}</p>}
          {chip && !busy && (
            <p className="gt-suggest">
              Hazlo por mí busca «{chip.text}».
              {chip.why && <> <span className="gt-why">Sugerida para tu empresa: {chip.why}</span></>}
            </p>
          )}
          {examples.length > 0 && (
            <div className="gt-chips">
              {examples.map((x) => <button key={x} type="button" className="gt-chip" onClick={() => step.runExample(x)}>{x}</button>)}
            </div>
          )}
        </div>
        {(primary || help || skip || (parts && !free)) && (
          <footer className="gt-actions">
            {parts && !free && p > 0 && (
              <button type="button" className="gt-back" aria-label="Anterior" onClick={() => setP(p - 1)}><ChevronLeft size={16} /></button>
            )}
            {btn(help, 'gt-quiet')}
            {btn(skip, 'gt-quiet')}
            <span className="gt-grow" />
            {btn(primary, 'gt-primary')}
          </footer>
        )}
      </section>
    </>
  )
}

// ── After a tutorial ────────────────────────────────────────────────────────
// It is over: one clear blue «Terminar». What could come next is offered, quietly, never asked for: nothing
// here saves a search or opens anything on the reader's behalf. Titles and lines are the tutorials' own.
const MORE = ['avisos', 'autofiltros', 'filtros', 'red']
const duration = (m) => (m < 1 ? `${Math.round(m * 60)} s` : `${m} min`)

function Final({ id, did, onClose, onStart }) {
  const def = tutorialById(id)
  // Over the filter panel the small card keeps to the rail the panel makes room for, off «Ver resultados».
  useEffect(() => {
    if (def.showcase) return undefined
    document.body.classList.add('gt-dock')
    return () => document.body.classList.remove('gt-dock')
  }, [def.showcase])
  if (!def.showcase) {
    // The next one by topic, unless the tutorial names its own.
    const next = def.final?.next ? tutorialById(def.final.next) : nextTutorial(id)
    return (
      <section className="gt-card gt-final-sm" role="dialog" aria-label={`${def.title}: hecho`}>
        <h3><span className="gt-final-ok"><Check size={14} aria-hidden="true" /></span> {def.title}: hecho</h3>
        {next && (
          <button type="button" className="gt-next-row" onClick={() => onStart(next.id)}>
            <span><small>Siguiente</small><b>{next.title}</b></span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        )}
        <div className="gt-actions">
          <span className="gt-grow" />
          <button type="button" className="gt-primary" onClick={onClose} autoFocus>Terminar</button>
        </div>
      </section>
    )
  }
  return (
    <div className="gt-backdrop">
      <section className="gt-final" role="dialog" aria-modal="true" aria-labelledby="gt-f-title">
        <header>
          <h2 id="gt-f-title"><span className="gt-final-ok"><Check size={16} aria-hidden="true" /></span> Ya tienes lo básico</h2>
          <p className="gt-did">
            {did?.filtered && 'Tu búsqueda queda filtrada. '}
            {did?.saved && 'Tienes licitaciones guardadas en tu perfil. '}
            Todo lo que has visto sigue aquí, tal cual.
          </p>
        </header>
        <div className="gt-more">
          <div className="gt-more-head">
            <h3>Otros tutoriales, cuando quieras</h3>
            <button type="button" className="gt-inline" onClick={() => { onClose(); window.location.hash = '#/cuenta/guia' }}>Ver todos</button>
          </div>
          <ul>
            {MORE.map(tutorialById).map((m) => (
              <li key={m.id}>
                <button type="button" className="gt-more-row" onClick={() => onStart(m.id)}>
                  <span><b>{m.title}</b><span>{m.line}</span></span>
                  <small>{duration(m.minutes)}</small>
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="gt-actions">
          <span className="gt-grow" />
          <button type="button" className="gt-primary gt-done-btn" onClick={onClose} autoFocus>Terminar</button>
        </div>
      </section>
    </div>
  )
}
