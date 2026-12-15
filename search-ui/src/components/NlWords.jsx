// The filter written in words, for both views: a box where the reader describes what to see and a model
// (search-api/nl_filter.py) turns it into criteria, or says why it cannot. `ask(text)` asks the server
// (red: /api/graph/nl, licitaciones: /api/search/nl) and resolves to {kind: 'filter', …} or {kind: 'reject',
// message}; `onResult` gets a filter. With `review`, what was understood stays under the box as «Entendido:»
// chips (and any name it could not find), so the reader checks it before applying; without it the caller
// shows it elsewhere. A 503 is the feature being off on this server: said once, plainly.
import { useState } from 'react'
import { ListFilterPlus, LoaderCircle } from '../icons.js'

export default function NlWords({ ask, onResult, review = false, placeholder, label = 'Describe con palabras lo que quieres ver' }) {
  const [text, setText] = useState('')
  const [st, setSt] = useState({ status: 'idle' })
  async function go(e) {
    e.preventDefault()
    if (text.trim().length < 3) return
    setSt({ status: 'loading' })
    try {
      const r = await ask(text.trim())
      if (r.kind === 'filter') {
        setSt(review ? { status: 'done', description: r.description || [], unresolved: r.unresolved || [], message: r.message } : { status: 'idle' })
        onResult(r)
      } else setSt({ status: 'reject', message: r.message })
    } catch (err) {
      setSt({ status: 'error', message: err.status === 503 ? 'El filtro en lenguaje natural no está disponible en este servidor.' : err.message })
    }
  }
  return (
    <div className="rws-words">
      <form className="ss-bar" role="search" onSubmit={go}>
        <ListFilterPlus size={16} className="ss-icon" aria-hidden="true" />
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} maxLength={400}
          aria-label={label} placeholder={placeholder} />
        <button type="submit" className="ss-go" disabled={st.status === 'loading'}>
          {st.status === 'loading' ? <LoaderCircle size={15} className="spinner" aria-hidden="true" /> : <ListFilterPlus size={15} aria-hidden="true" />} Interpretar
        </button>
      </form>
      <div role="status" aria-live="polite">
        {st.status === 'loading' && <p className="rws-msg">Interpretando…</p>}
        {st.status === 'error' && <p className="rws-msg err">{st.message}</p>}
        {st.status === 'reject' && <p className="rws-msg warn"><b>No es un filtro:</b> {st.message}</p>}
        {st.status === 'done' && (
          <>
            <p className="rws-msg">
              <b>Entendido:</b> {st.description.length
                ? st.description.map((d) => <span key={d} className="ss-chip term">{d}</span>)
                : st.message}
              {' '}<span className="rws-hint">Revisa los criterios y pulsa «Ver resultados» para aplicarlos.</span>
            </p>
            {st.unresolved.map((u) => <p key={u} className="rws-msg warn">{u}</p>)}
          </>
        )}
      </div>
    </div>
  )
}
