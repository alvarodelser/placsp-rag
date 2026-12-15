// search-ui/src/guide/GuidePage.jsx — Perfil › Guía y tutoriales (#/cuenta/guia): the welcome tour again,
// each tutorial with its minidemo (still until hovered), and the hints switch. Copy: docs/TUTORIALS.md.
import { useState } from 'react'
import { useGuide } from './GuideContext.jsx'
import { suggested } from './tutorials.js'
import Demo from './demos.jsx'

const fmt = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })

export default function GuidePage() {
  const g = useGuide()
  const [hover, setHover] = useState(null)
  const [reset, setReset] = useState(false)
  if (!g) return null
  const done = g.state.done || {}
  const [welcome, ...rest] = g.tutorials
  const q = suggested(g.ctx)
  const hintsOn = g.state.hintsOn !== false

  return (
    <div className="acc-page guide-page">
      <section className="guide-hero" onMouseEnter={() => setHover(welcome.id)} onMouseLeave={() => setHover(null)}>
        <div className="guide-hero-demo"><Demo id={welcome.demo} query={q} paused={hover !== welcome.id} /></div>
        <div className="guide-hero-txt">
          <h2>{welcome.title}</h2>
          <p className="muted">
            {welcome.steps.length} pasos · 1 min · {done[welcome.id] ? `hecho el ${fmt(done[welcome.id])}` : 'sin hacer'}
          </p>
        </div>
        <button type="button" onClick={() => g.start(welcome.id)}>{done[welcome.id] ? 'Ver de nuevo' : 'Empezar'}</button>
      </section>

      <h3 className="guide-h">Tutoriales</h3>
      <div className="guide-grid">
        {rest.map((t) => (
          <article key={t.id} className="guide-card" onMouseEnter={() => setHover(t.id)} onMouseLeave={() => setHover(null)}
            onFocus={() => setHover(t.id)} onBlur={() => setHover(null)}>
            <Demo id={t.demo} query={q} paused={hover !== t.id} />
            <div className="guide-card-body">
              <div className="guide-card-head">
                <h4>{t.title}</h4>
                <span className={`guide-tag${done[t.id] ? ' seen' : ''}`}>{done[t.id] ? 'Visto' : 'Nuevo'}</span>
              </div>
              <p>{t.line}</p>
              <button type="button" className="btn-link" onClick={() => g.start(t.id)}>{done[t.id] ? 'Repetir' : 'Ver'}</button>
            </div>
          </article>
        ))}
      </div>

      <section className="guide-settings">
        <label className="switch-row">
          <span>
            <b>Pistas la primera vez que abro algo</b>
            <small className="muted">Un punto azul marca lo que aún no has visto.</small>
          </span>
          <input type="checkbox" className="switch" checked={hintsOn} onChange={(e) => g.setHintsOn(e.target.checked)} />
        </label>
        <div className="guide-reset">
          <span>
            <b>Reiniciar la guía</b>
            <small className="muted">Las pistas y los tutoriales vuelven a empezar.</small>
          </span>
          <button type="button" className="btn-ghost" onClick={() => { g.resetAll(); setReset(true) }}>{reset ? 'Hecho' : 'Reiniciar'}</button>
        </div>
      </section>
    </div>
  )
}
