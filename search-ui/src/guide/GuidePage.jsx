// search-ui/src/guide/GuidePage.jsx — Perfil › Guía y tutoriales (#/cuenta/guia): the tutorials by topic, from
// the basics to the advanced (tutorials.js LEVELS), the welcome tour first. Each topic folds; it starts folded
// once all of its tutorials are done, and the choice is remembered on this device. Each card shows its
// minidemo (still until hovered) and whether it was done, and when. The whole card starts it; «Empezar» sits on
// the right of its foot.
import { useState } from 'react'
import { useGuide } from './GuideContext.jsx'
import { LEVELS, suggested, tutorialById } from './tutorials.js'
import { Check, ChevronDown } from '../icons.js'
import Demo from './demos.jsx'

const fmt = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })
const FOLD_KEY = 'guide.folded'
const readFolds = () => { try { return JSON.parse(localStorage.getItem(FOLD_KEY) || '{}') || {} } catch { return {} } }

export default function GuidePage() {
  const g = useGuide()
  const [hover, setHover] = useState(null)
  const [folds, setFolds] = useState(readFolds)
  if (!g) return null
  const done = g.state.done || {}
  const q = suggested(g.ctx)
  const levels = LEVELS.map((lv) => ({ ...lv, ts: lv.ids.map(tutorialById).filter(Boolean) })).filter((lv) => lv.ts.length)
  const total = levels.reduce((n, lv) => n + lv.ts.length, 0)
  const nDone = levels.reduce((n, lv) => n + lv.ts.filter((t) => done[t.id]).length, 0)

  const toggle = (id, open) => {
    const next = { ...folds, [id]: open }
    setFolds(next)
    try { localStorage.setItem(FOLD_KEY, JSON.stringify(next)) } catch { /* private mode: this visit only */ }
  }

  return (
    <div className="acc-page guide-page">
      <div className="guide-top">
        <div>
          <h2>Guía y tutoriales</h2>
          <p className="muted">De lo básico a lo avanzado. Pasa el ratón por una tarjeta para verlo en marcha.</p>
        </div>
        <div className="guide-progress">
          <span><b>{nDone} de {total}</b> hechos</span>
          <span className="guide-bar" role="progressbar" aria-label="Tutoriales hechos" aria-valuemin={0} aria-valuemax={total} aria-valuenow={nDone}>
            <i style={{ width: `${(nDone / total) * 100}%` }} />
          </span>
        </div>
      </div>

      {levels.map((lv, n) => {
        const k = lv.ts.filter((t) => done[t.id]).length
        const all = k === lv.ts.length
        const open = folds[lv.id] ?? !all
        return (
          <section key={lv.id} className={`guide-level${open ? ' open' : ''}`}>
            <h3 className="guide-h">
              <button type="button" className="guide-lv-head" aria-expanded={open} aria-controls={`guide-lv-${lv.id}`}
                onClick={() => toggle(lv.id, !open)}>
                <span className={`guide-lv-n${all ? ' all' : ''}`}>{all ? <Check size={13} strokeWidth={3} aria-hidden="true" /> : n + 1}</span>
                <span className="guide-lv-txt"><b>{lv.title}</b><small>{lv.line}</small></span>
                <span className={`guide-lv-count${all ? ' all' : ''}`}>{k}/{lv.ts.length}</span>
                <ChevronDown size={18} className="guide-lv-chev" aria-hidden="true" />
              </button>
            </h3>
            {open && (
              <div className="guide-grid" id={`guide-lv-${lv.id}`}>
                {lv.ts.map((t) => {
                  const on = done[t.id]
                  return (
                    <article key={t.id} className={`guide-card${on ? ' done' : ''}`} onClick={() => g.start(t.id)} onMouseEnter={() => setHover(t.id)} onMouseLeave={() => setHover(null)}
                      onFocus={() => setHover(t.id)} onBlur={() => setHover(null)}>
                      <Demo id={t.demo} query={q} paused={hover !== t.id} />
                      <div className="guide-card-body">
                        <div className="guide-card-head">
                          <h4>{t.title}</h4>
                          {on
                            ? <span className="guide-tag seen"><Check size={12} strokeWidth={3} aria-hidden="true" />Hecho</span>
                            : <span className="guide-tag">Sin hacer</span>}
                        </div>
                        <p>{t.line}</p>
                        <div className="guide-card-foot">
                          <small className="muted">{t.steps.length} pasos{on ? ` · hecho el ${fmt(on)}` : ''}</small>
                          <button type="button" className="btn-link" onClick={(e) => { e.stopPropagation(); g.start(t.id) }}>{on ? 'Repetir' : 'Empezar'}</button>
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}
