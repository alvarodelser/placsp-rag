// The "Formato de los emails" block of Búsquedas guardadas y suscripciones: how every email looks (subscriptions
// and saved-licitación alerts): compact or detailed, where the title links go, which facts each
// licitación shows. Changes save at once; the preview beside them follows. #/cuenta/suscripciones?formato
// (and the old #/cuenta/emails) scroll here.
import { useEffect, useRef, useState } from 'react'
import { getEmailSettings, updateEmailSettings, fetchEmailPreview } from '../../api.js'
import { useAuth } from '../../AuthContext.jsx'
import { LoaderCircle, Check, ChevronRight, Mail } from '../../icons.js'

const LAYOUTS = [['compact', 'Compacto'], ['detailed', 'Detallado']]
const LINKS = [['app', 'Nuestra web'], ['placsp', 'PLACSP']]
const FIELDS = [
  ['status', 'Estado'], ['type', 'Tipo'], ['authority', 'Órgano'], ['amount', 'Importe'],
  ['deadline', 'Plazo'], ['place', 'Lugar'], ['procedure', 'Procedimiento'], ['award', 'Adjudicación'],
]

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
  const { user } = useAuth()
  const [state, setState] = useState({ loading: true })
  useEffect(() => {
    let alive = true
    const t = setTimeout(() => {
      fetchEmailPreview('search', prefs)
        .then((d) => alive && setState(d))
        .catch((e) => alive && setState({ error: e.message }))
    }, 200)
    return () => { alive = false; clearTimeout(t) }
  }, [prefs])
  return (
    <section className="em-preview" aria-label="Vista previa del email">
      <div className="em-preview-cap"><Mail size={14} /> Así se verá el email{state.sample && <span className="muted"> · con licitaciones de ejemplo</span>}</div>
      <div className="em-window">
        <div className="em-window-bar" aria-hidden="true"><i /><i /><i /></div>
        <dl className="em-window-head">
          <div><dt>Para</dt><dd>{user?.email}</dd></div>
          <div><dt>Asunto</dt><dd className="em-subject">{state.subject || '…'}</dd></div>
        </dl>
        {state.error
          ? <div className="err small">{state.error}</div>
          : <iframe title="Vista previa del email" srcDoc={state.html || ''} className={state.html ? '' : 'loading'}
              onLoad={(e) => { const d = e.currentTarget.contentDocument; if (d?.body) e.currentTarget.style.height = `${d.documentElement.scrollHeight}px` }} />}
      </div>
    </section>
  )
}

export default function EmailFormat() {
  const [prefs, setPrefs] = useState(null)
  const [error, setError] = useState(null)
  const [saved, setSaved] = useState(false)
  const timer = useRef(null)
  const root = useRef(null)
  const linked = /[?&]formato\b|^#\/cuenta\/emails/.test(window.location.hash)
  const [open, setOpen] = useState(linked)

  useEffect(() => { getEmailSettings().then((d) => setPrefs(d.prefs)).catch((e) => setError(e.message)) }, [])
  const loaded = prefs !== null
  useEffect(() => {
    if (loaded && linked) root.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  }, [loaded, linked])

  function change(patch) {
    const next = { ...prefs, ...patch }
    setPrefs(next); setSaved(false); setError(null)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      updateEmailSettings({ prefs: next }).then(() => setSaved(true)).catch((e) => setError(e.message))
    }, 300)
  }
  const toggleField = (f) => change({ fields: prefs.fields.includes(f) ? prefs.fields.filter((x) => x !== f) : [...prefs.fields, f] })

  return (
    <div className={`em-format${open ? ' open' : ''}`} id="formato" ref={root}>
      <div className="em-format-head">
        <button type="button" className="em-format-toggle" aria-expanded={open} aria-controls="formato-body" onClick={() => setOpen(!open)}>
          <ChevronRight size={16} className="em-chev" />
          <span>
            <span className="em-format-title">Formato de los emails</span>
            <span className="muted">Compacto o detallado, a dónde llevan los enlaces y qué datos se muestran</span>
          </span>
        </button>
        {saved && <span className="ok-msg"><Check size={14} /> Guardado</span>}
      </div>
      {open && <div className="em-format-body" id="formato-body">
      {error && <div className="err small">{error}</div>}
      {!prefs ? (!error && <div className="acc-loading"><LoaderCircle size={22} className="spinner" /> Cargando…</div>) : <>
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
      </>}
      </div>}
    </div>
  )
}
