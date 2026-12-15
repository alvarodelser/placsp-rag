// Emails: how every email looks (subscriptions and saved-licitación alerts): compact or detailed,
// where the title links go, which facts each licitación shows. Changes save at once; the preview
// beside them follows.
import { useEffect, useRef, useState } from 'react'
import { getEmailSettings, updateEmailSettings, fetchEmailPreview } from '../../api.js'
import { LoaderCircle, Check } from '../../icons.js'

const LAYOUTS = [['compact', 'Compacto'], ['detailed', 'Detallado']]
const LINKS = [['app', 'Nuestra web'], ['placsp', 'PLACSP']]
const FIELDS = [
  ['status', 'Estado'], ['type', 'Tipo'], ['authority', 'Órgano'], ['amount', 'Importe'],
  ['deadline', 'Plazo'], ['place', 'Lugar'], ['procedure', 'Procedimiento'], ['award', 'Adjudicación'],
]
const KINDS = [['search', 'Suscripción'], ['saved', 'Guardadas']]

function Segmented({ label, options, value, onChange }) {
  return (
    <div className="sched-freq" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => (
        <button type="button" key={v} role="radio" aria-checked={value === v}
          className={`seg${value === v ? ' on' : ''}`} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  )
}

function Preview({ prefs }) {
  const [kind, setKind] = useState('search')
  const [state, setState] = useState({ loading: true })
  useEffect(() => {
    let alive = true
    const t = setTimeout(() => {
      fetchEmailPreview(kind, prefs)
        .then((d) => alive && setState(d))
        .catch((e) => alive && setState({ error: e.message }))
    }, 200)
    return () => { alive = false; clearTimeout(t) }
  }, [kind, prefs])
  return (
    <section className="em-preview">
      <div className="em-preview-head">
        <Segmented label="Email" options={KINDS} value={kind} onChange={setKind} />
        {state.sample && <span className="muted">Con datos de ejemplo</span>}
      </div>
      {state.error
        ? <div className="err small">{state.error}</div>
        : <iframe title="Vista previa del email" srcDoc={state.html || ''} className={state.html ? '' : 'loading'}
            onLoad={(e) => { const d = e.currentTarget.contentDocument; if (d?.body) e.currentTarget.style.height = `${d.documentElement.scrollHeight}px` }} />}
    </section>
  )
}

export default function EmailsPage() {
  const [prefs, setPrefs] = useState(null)
  const [error, setError] = useState(null)
  const [saved, setSaved] = useState(false)
  const timer = useRef(null)

  useEffect(() => { getEmailSettings().then((d) => setPrefs(d.prefs)).catch((e) => setError(e.message)) }, [])

  function change(patch) {
    const next = { ...prefs, ...patch }
    setPrefs(next); setSaved(false); setError(null)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      updateEmailSettings({ prefs: next }).then(() => setSaved(true)).catch((e) => setError(e.message))
    }, 300)
  }
  const toggleField = (f) => change({ fields: prefs.fields.includes(f) ? prefs.fields.filter((x) => x !== f) : [...prefs.fields, f] })

  if (!prefs) return error ? <div className="err">{error}</div> : <div className="acc-loading"><LoaderCircle size={26} className="spinner" /> Cargando…</div>

  return (
    <div className="acc-page">
      <div className="acc-page-head">
        <div>
          <h2>Emails</h2>
          <p className="muted">Cómo se ven los emails de tus suscripciones y licitaciones guardadas</p>
        </div>
        {saved && <span className="ok-msg"><Check size={14} /> Guardado</span>}
      </div>
      {error && <div className="err small">{error}</div>}

      <section className="em-settings">
        <div className="em-row">
          <span className="em-label">Formato</span>
          <Segmented label="Formato" options={LAYOUTS} value={prefs.layout} onChange={(layout) => change({ layout })} />
        </div>
        <div className="em-row">
          <span className="em-label">Enlaces a</span>
          <Segmented label="Enlaces a" options={LINKS} value={prefs.links} onChange={(links) => change({ links })} />
        </div>
        <div className="em-row top">
          <span className="em-label">Mostrar</span>
          <div className="em-chips">
            {FIELDS.map(([f, l]) => (
              <button type="button" key={f} aria-pressed={prefs.fields.includes(f)}
                className={`em-chip${prefs.fields.includes(f) ? ' on' : ''}`} onClick={() => toggleField(f)}>{l}</button>
            ))}
          </div>
        </div>
        <label className="em-row em-check">
          <span className="em-label" />
          <span><input type="checkbox" checked={prefs.criteria} onChange={(e) => change({ criteria: e.target.checked })} /> Incluir los criterios de la búsqueda</span>
        </label>
      </section>

      <Preview prefs={prefs} />
    </div>
  )
}
