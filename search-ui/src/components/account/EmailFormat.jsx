// The "Formato de los emails" block: how each kind of email looks — the saved-search digests
// (Alertas) and the alert of the saved licitaciones, each with its own format — compact or detailed,
// where the title links go, which facts each licitación shows. Changes save at once; the preview beside
// them follows. In Alertas both kinds are offered (#/cuenta/suscripciones?formato, ?formato=guardadas
// opens the alert's); in Licitaciones guardadas only the alert's (#/cuenta/guardadas?formato).
import { useEffect, useRef, useState } from 'react'
import { getEmailSettings, updateEmailSettings, fetchEmailPreview } from '../../api.js'
import { useAuth } from '../../AuthContext.jsx'
import { AlertFields, announceAlert, pickAlert } from './SavedAlert.jsx'
import { LoaderCircle, Check, ChevronRight, Mail, Archive, Trash2, Reply, Forward, Star, Inbox } from '../../icons.js'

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

/** A mail client on a tinted desk, so an email reads as an email and not as part of this page. `tools` are
 *  the buttons of its title bar (decorative ones when none are given); `when` the time beside the sender. */
export function MailWindow({ subject, html, error, when = 'lun 08:00', tools }) {
  const { user } = useAuth()
  return (
    <div className="em-desk">
      <div className="em-window">
        <div className="em-titlebar">
          <span className="em-lights" aria-hidden="true"><i /><i /><i /></span>
          <span className="em-titlebar-name" aria-hidden="true"><Inbox size={13} /> Bandeja de entrada</span>
          {tools
            ? <span className="em-tools live">{tools}</span>
            : <span className="em-tools" aria-hidden="true"><Archive size={15} /><Trash2 size={15} /><Reply size={15} /><Forward size={15} /></span>}
        </div>
        <div className="em-msg-head">
          <div className="em-subject">{subject || '…'}</div>
          <div className="em-from">
            <span className="em-avatar" aria-hidden="true">L</span>
            <span className="em-from-text">
              <span><b>Licitaciones PLACSP</b></span>
              <span className="muted">para {user?.email || 'ti'}</span>
            </span>
            <span className="em-when muted">{when} <Star size={14} /></span>
          </div>
        </div>
        {error
          ? <div className="err small em-msg-err">{error}</div>
          : <iframe title="Vista previa del email" srcDoc={html || ''} className={html ? '' : 'loading'}
              sandbox="allow-same-origin" tabIndex={-1}
              onLoad={(e) => {
                // Only for show: nothing inside the email can be clicked, focused or followed.
                const d = e.currentTarget.contentDocument
                if (!d?.body) return
                d.body.inert = true
                e.currentTarget.style.height = `${d.documentElement.scrollHeight}px`
              }} />}
      </div>
    </div>
  )
}

const KINDS = [['search', 'Búsquedas guardadas'], ['saved', 'Licitaciones guardadas']]
const KIND_NOTE = {
  search: 'Las novedades de tus búsquedas guardadas, a su frecuencia.',
  saved: 'Los cambios de tus licitaciones guardadas y los cierres próximos.',
}

function Preview({ kind, prefs, alert }) {
  const [state, setState] = useState({ loading: true })
  useEffect(() => {
    let alive = true
    const t = setTimeout(() => {
      fetchEmailPreview(kind, prefs, kind === 'saved' ? alert : undefined)
        .then((d) => alive && setState(d))
        .catch((e) => alive && setState({ error: e.message }))
    }, 200)
    return () => { alive = false; clearTimeout(t) }
  }, [kind, prefs, alert])
  return (
    <section className="em-preview" aria-label="Vista previa del email">
      <div className="em-preview-cap"><Mail size={14} /> Así se verá el email{state.sample && <span className="muted"> · con licitaciones de ejemplo</span>}</div>
      <MailWindow subject={state.subject} html={state.html} error={state.error} />
    </section>
  )
}

/** The kind the link asked for: ?formato=guardadas opens the saved alert's format. */
const linkedKind = (hash) => (/[?&]formato=guardadas\b/.test(hash) ? 'saved' : 'search')
const isLinked = (hash) => /[?&]formato\b|^#\/cuenta\/emails/.test(hash)

/** *only*: show just that kind's format (Licitaciones guardadas: 'saved'); else a switch between both. */
export default function EmailFormat({ only }) {
  const [prefs, setPrefs] = useState(null)
  const [alert, setAlert] = useState(null)
  const [error, setError] = useState(null)
  const [saved, setSaved] = useState(false)
  const timer = useRef(null)
  const alertTimer = useRef(null)
  const alertPatch = useRef({})
  const root = useRef(null)
  const [linked, setLinked] = useState(() => isLinked(window.location.hash))
  const [open, setOpen] = useState(linked)
  const [kindPick, setKind] = useState(() => linkedKind(window.location.hash))
  const kind = only || kindPick

  useEffect(() => {
    getEmailSettings().then((d) => { setPrefs(d.prefs); setAlert(pickAlert(d.saved_alert)) }).catch((e) => setError(e.message))
  }, [])
  useEffect(() => {
    // The card on Licitaciones guardadas switched the alert on or off.
    const on = (e) => setAlert((a) => (a ? { ...a, ...pickAlert({ ...a, ...e.detail }) } : a))
    window.addEventListener('saved-alert', on)
    return () => window.removeEventListener('saved-alert', on)
  }, [])
  useEffect(() => {
    // A «Formato» link to the page already shown: open and scroll here again.
    const onHash = () => {
      if (!isLinked(window.location.hash)) return
      setOpen(true); setKind(linkedKind(window.location.hash)); setLinked((n) => (typeof n === 'number' ? n + 1 : 1))
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  const loaded = prefs !== null
  useEffect(() => {
    if (loaded && linked) root.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  }, [loaded, linked])

  function change(patch) {
    const next = kind === 'saved' ? { ...prefs, saved: { ...prefs.saved, ...patch } } : { ...prefs, ...patch }
    setPrefs(next); setSaved(false); setError(null)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      updateEmailSettings({ prefs: next }).then(() => setSaved(true)).catch((e) => setError(e.message))
    }, 300)
  }
  function changeAlert(patch) {
    setAlert((a) => ({ ...a, ...patch })); setSaved(false); setError(null)
    alertPatch.current = { ...alertPatch.current, ...patch }
    clearTimeout(alertTimer.current)
    alertTimer.current = setTimeout(() => {
      const body = alertPatch.current
      alertPatch.current = {}
      updateEmailSettings({ saved_alert: body })
        .then((d) => { setSaved(true); announceAlert(d.saved_alert) })
        .catch((e) => setError(e.message))
    }, 300)
  }
  // The format being edited: the subscriptions' one, or the saved alert's (the subscriptions' when never set).
  const p = prefs && (kind === 'saved' ? { ...prefs, ...prefs.saved } : prefs)
  const toggleField = (f) => change({ fields: p.fields.includes(f) ? p.fields.filter((x) => x !== f) : [...p.fields, f] })

  return (
    <div className={`em-format${open ? ' open' : ''}`} id="formato" ref={root}>
      <div className="em-format-head">
        <button type="button" className="em-format-toggle" aria-expanded={open} aria-controls="formato-body" onClick={() => setOpen(!open)}>
          <ChevronRight size={16} className="em-chev" />
          <span className="em-format-title">{only === 'saved' ? 'Avisos y formato' : 'Formato de los emails'}</span>
        </button>
        {saved && <span className="ok-msg"><Check size={14} /> Guardado</span>}
      </div>
      {open && <div className="em-format-body" id="formato-body">
      {error && <div className="err small">{error}</div>}
      {!p ? (!error && <div className="acc-loading"><LoaderCircle size={22} className="spinner" /> Cargando…</div>) : <>
        <section className="em-settings">
          {!only && (
            <div className="em-row">
              <span className="em-label">Emails de</span>
              <Segmented label="Emails de" options={KINDS} value={kind} onChange={setKind} />
            </div>
          )}
          {!only && <p className="em-kind-note muted">{KIND_NOTE[kind]}</p>}
          {kind === 'saved' && alert && <>
            <AlertFields value={alert} onChange={changeAlert} />
            <div className="em-sep" role="separator" />
          </>}
          <div className="em-row">
            <span className="em-label">Formato</span>
            <Segmented label="Formato" options={LAYOUTS} value={p.layout} onChange={(layout) => change({ layout })} />
          </div>
          <div className="em-row">
            <span className="em-label">Enlaces a</span>
            <Segmented label="Enlaces a" options={LINKS} value={p.links} onChange={(links) => change({ links })} />
          </div>
          <div className="em-row top">
            <span className="em-label">Mostrar</span>
            <div className="em-chips">
              {FIELDS.map(([f, l]) => (
                <button type="button" key={f} aria-pressed={p.fields.includes(f)}
                  className={`em-chip${p.fields.includes(f) ? ' on' : ''}`} onClick={() => toggleField(f)}>{l}</button>
              ))}
            </div>
          </div>
          {kind === 'search' && (
            <label className="em-row em-check">
              <span className="em-label" />
              <span><input type="checkbox" checked={p.criteria} onChange={(e) => change({ criteria: e.target.checked })} /> Incluir los criterios de la búsqueda</span>
            </label>
          )}
        </section>

        <Preview kind={kind} prefs={prefs} alert={alert} />
      </>}
      </div>}
    </div>
  )
}
