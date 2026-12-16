// search-ui/src/guide/DemoGallery.jsx — every minidemo on one page, to look at and edit them (npm run demos →
// demos.html). Dev only: not part of the app's build, no backend, no sign-in. Edits to demos.jsx and
// guide.css show at once (hot reload).
import { useState } from 'react'
import Demo, { COMPACT_BELOW, DEMOS } from './demos.jsx'
import Select from '../components/Select.jsx'
import { TUTORIALS } from './tutorials.js'

const WHERE = Object.fromEntries(Object.keys(DEMOS).map((id) => [id, [
  ...TUTORIALS.filter((t) => t.demo === id).map((t) => `Tutorial «${t.title}»`),
]]))

function Row({ id, query, width }) {
  const d = DEMOS[id]
  const [scrub, setScrub] = useState(false)
  const [at, setAt] = useState(0)
  const [compact, setCompact] = useState(null)   // null: as the width chooses
  const T = (compact ?? width < COMPACT_BELOW) && d.compact ? d.compact.T : d.T
  return (
    <section className="dg-row">
      <div style={{ width }}><Demo id={id} query={query} at={scrub ? Math.min(at, T) : null} compact={compact} /></div>
      <div className="dg-info">
        <h2>{id} · {d.caption}</h2>
        <p className="dg-label">{d.label}</p>
        <p className="dg-where">{WHERE[id].join(' · ') || 'Sin usar'}</p>
        {d.compact && (
          <span className="dg-scrub">Versión
            <Select label="Versión" size="sm" value={compact == null ? 'auto' : compact ? 'compact' : 'full'}
              onChange={(v) => setCompact(v === 'auto' ? null : v === 'compact')}
              options={[['auto', `Según el ancho (compacta bajo ${COMPACT_BELOW} px)`], ['full', 'Completa'], ['compact', 'Compacta']]} />
          </span>
        )}
        <label className="dg-scrub">
          <input type="checkbox" checked={scrub} onChange={(e) => setScrub(e.target.checked)} /> Fotograma a fotograma
        </label>
        {scrub && (
          <label className="dg-time">
            <input type="range" min={0} max={T} step={0.05} value={Math.min(at, T)} onChange={(e) => setAt(Number(e.target.value))} />
            <code>{Math.min(at, T).toFixed(2)} s / {T} s</code>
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
        <span className="dg-width">Ancho
          <Select label="Ancho" value={width} onChange={setWidth} options={[
            [240, '240 px (perfil, bienvenida)'], [320, '320 px (pista, escaparate)'],
            [480, '480 px (tamaño de diseño)'], [720, '720 px']]} />
        </span>
      </header>
      {Object.keys(DEMOS).map((id) => <Row key={id} id={id} query={query} width={width} />)}
    </main>
  )
}
