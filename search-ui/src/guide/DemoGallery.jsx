// search-ui/src/guide/DemoGallery.jsx — every minidemo on one page, to look at and edit them (npm run demos →
// demos.html). Dev only: not part of the app's build, no backend, no sign-in. Edits to demos.jsx and
// guide.css show at once (hot reload).
import { useState } from 'react'
import Demo, { DEMOS } from './demos.jsx'
import { TUTORIALS } from './tutorials.js'
import { HINTS } from './hints.js'

const WHERE = Object.fromEntries(Object.keys(DEMOS).map((id) => [id, [
  ...TUTORIALS.filter((t) => t.demo === id).map((t) => `Tutorial «${t.title}»`),
  ...HINTS.filter((h) => h.demo === id).map((h) => `Pista «${h.title}»`),
]]))

function Row({ id, query, width }) {
  const d = DEMOS[id]
  const [scrub, setScrub] = useState(false)
  const [at, setAt] = useState(0)
  return (
    <section className="dg-row">
      <div style={{ width }}><Demo id={id} query={query} at={scrub ? at : null} /></div>
      <div className="dg-info">
        <h2>{id} · {d.caption}</h2>
        <p className="dg-label">{d.label}</p>
        <p className="dg-where">{WHERE[id].join(' · ') || 'Sin usar'}</p>
        <label className="dg-scrub">
          <input type="checkbox" checked={scrub} onChange={(e) => setScrub(e.target.checked)} /> Fotograma a fotograma
        </label>
        {scrub && (
          <label className="dg-time">
            <input type="range" min={0} max={d.T} step={0.05} value={at} onChange={(e) => setAt(Number(e.target.value))} />
            <code>{at.toFixed(2)} s / {d.T} s</code>
          </label>
        )}
        <p className="dg-src">Código: <code>src/guide/demos.jsx</code> → <code>function {id}</code> · estilos <code>.gd-*</code> en <code>guide.css</code></p>
      </div>
    </section>
  )
}

export default function DemoGallery() {
  const [query, setQuery] = useState('limpieza de colegios públicos')
  const [width, setWidth] = useState(480)
  return (
    <main className="dg">
      <header className="dg-head">
        <h1>Minidemos</h1>
        <label>Búsqueda del usuario (M1, M5) <input value={query} onChange={(e) => setQuery(e.target.value)} /></label>
        <label>Ancho
          <select value={width} onChange={(e) => setWidth(Number(e.target.value))}>
            <option value={240}>240 px (perfil, bienvenida)</option>
            <option value={320}>320 px (pista, escaparate)</option>
            <option value={480}>480 px (tamaño de diseño)</option>
            <option value={720}>720 px</option>
          </select>
        </label>
      </header>
      {Object.keys(DEMOS).map((id) => <Row key={id} id={id} query={query} width={width} />)}
    </main>
  )
}
