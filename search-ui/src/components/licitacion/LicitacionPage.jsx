// One licitación on its own page (#/licitacion/<id>[?tab=…]): where a result's title, a saved licitación,
// the network's contract panel and the links in our emails lead. Drawn with the document pilot's tender
// pieces (../tender), so a tender looks the same in both: the head, then tabs.
//   Resumen     the object, the award, guarantees and conditions, the timeline; the record's facts beside.
//   Lotes       each lot: amount, winners and offers (graph), solvency and award criteria (platform pliego).
//   Documentos  the pliegos and the licitación's documents, each shown beside the list as published.
//   Similares   the licitaciones closest in meaning (the stored vectors), all or only those still open, as
//               the search's result cards with how alike each is, in a list that scrolls and loads on.
// Only what the platform and the graph publish: nothing that needs the documents to be read by AI.
// The documents are shown as the Plataforma serves them, in a frame; we keep no copy.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { getLicitacion, getSimilar } from '../../api.js'
import { useAuth } from '../../AuthContext.jsx'
import { money } from '../../format.js'
import { ArrowLeft, Bookmark, ExternalLink, Waypoints, Trophy } from '../../icons.js'
import { redHref } from '../../red/model.js'
import { profileHref } from '../profile/route.js'
import AppHeader from '../AppHeader.jsx'
import ResultCard from '../ResultCard.jsx'
import { goSearch } from '../account/route.js'
import TenderHead, { daysLeft } from '../tender/Head.jsx'
import Criteria, { sortCriteria } from '../tender/Criteria.jsx'
import OriginalPane, { extOf } from '../tender/OriginalPane.jsx'
import { Card, DocCard, ErrorNote, ExtLink, Facts, Loading, ReqGroups, Seg, TabPanel, Tabs } from '../tender/ui.jsx'
import { CpvCodes, Money, dmy, nutsLabel, tenderState } from '../tender/codes.jsx'
import '../tender/tender.css'
import { docName, lotNumber, statusLabel } from './facts.js'
import { flyToProfile } from '../../flyToProfile.js'

const nif = (s) => (s ? s.replace(/[\s.-]/g, '').toUpperCase() : null)   // as the graph spells it
const DESC_CUT = 600
const KIND = { 'Juicio de valor': 'JUDGEMENT', 'Evaluable mediante fórmulas': 'FORMULA' }
const ROLE = [[/administrativas|PCAP/i, 'PCAP'], [/prescripciones técnicas|PPT/i, 'PPT'], [/adicional/i, 'Adicional']]

const param = (k) => new URLSearchParams(window.location.hash.split('?')[1] || '').get(k)
const tabOf = () => param('tab') || 'resumen'

// A company, an authority: its own page when the graph knows it.
const Net = ({ kind, id, children }) => (id ? <a href={profileHref(kind, id)}>{children}</a> : children)

export default function LicitacionPage({ id }) {
  const { savedIds, toggleSave } = useAuth()
  const [state, setState] = useState({ loading: true })
  const [tab, setTabState] = useState(tabOf)

  useEffect(() => {
    setState({ loading: true })
    window.scrollTo(0, 0)
    getLicitacion(id).then((d) => setState({ data: d })).catch((e) => setState({ error: e.message }))
  }, [id])

  // The tab is in the address, so a reload or "Volver" from a company keeps it; no new history entry.
  const setTab = (k) => {
    setTabState(k)
    const base = window.location.hash.split('?')[0]
    window.history.replaceState(window.history.state, '', k === 'resumen' ? base : `${base}?tab=${k}`)
  }
  const back = () => (window.history.length > 1 ? window.history.back() : goSearch())
  const { doc, pliego, award } = state.data || {}

  return (
    <>
      <AppHeader />
      <main className="tsheet lic-page">
        <div className="wrap tv">
          <div><button type="button" className="pnav-back" onClick={back}><ArrowLeft size={15} /> Volver</button></div>
          {state.loading && <Loading size={26} />}
          {state.error && <ErrorNote>No encontramos esta licitación: {state.error}</ErrorNote>}
          {doc && <Licitacion doc={doc} pliego={pliego} award={award} tab={tab} setTab={setTab}
            saved={savedIds.has(doc._id)} onSave={() => toggleSave(doc)} />}
        </div>
      </main>
    </>
  )
}

function Licitacion({ doc, pliego, award, tab, setTab, saved, onSave }) {
  const lots = lotsOf(doc, award)
  const docs = documentsOf(doc, pliego)
  const tabs = [['resumen', 'Resumen'], ['lotes', lots.length > 1 ? `Lotes · ${lots.length}` : 'Lotes'],
    ['documentos', docs.length ? `Documentos · ${docs.length}` : 'Documentos'], ['similares', 'Similares']]
  const shown = tabs.some(([k]) => k === tab) ? tab : 'resumen'
  return (
    <>
      <TenderHead kicker={doc.contract_type} code={doc.expediente} title={doc.title || doc.expediente || 'Sin título'}
        ids={[['Expediente', doc.expediente], ['ID', doc.syndication_id]]}
        authority={doc.contracting_authority && {
          name: doc.contracting_authority, sub: doc.org_top_level !== doc.contracting_authority ? doc.org_top_level : null,
          href: doc.contracting_authority_id ? profileHref('authority', doc.contracting_authority_id) : null,
        }}
        money={[['Presupuesto base sin IVA', doc.budget_amount], ['Valor estimado', doc.estimated_value],
          ['Importe adjudicado', doc.awarded_amount ?? award?.awarded]]}
        period={period(doc, award)}
        side={<>
          {doc.source_url && (
            <a className="relgutter ext" href={doc.source_url} target="_blank" rel="noopener noreferrer" title="Abrir el anuncio original en PLACSP">
              <ExternalLink size={20} />
              <span>Original</span>
            </a>
          )}
          {doc.syndication_id && (
            <a className="relgutter red" aria-label="Ver en la red" href={redHref('contract', doc.syndication_id)} title="Ver en la red: quién la adjudica, quién la gana y quién licita">
              <Waypoints size={20} />
              <span>Red</span>
            </a>
          )}
          <button type="button" className={`relgutter save${saved ? ' on' : ''}`} aria-pressed={saved}
            title={saved ? 'En tus licitaciones guardadas: pulsa para quitarla' : 'Guardar en tus licitaciones guardadas'}
            onClick={(e) => { if (!saved) flyToProfile(e.currentTarget, 'licitacion'); onSave() }}>
            <Bookmark size={20} fill={saved ? 'currentColor' : 'none'} />
            <span>{saved ? 'Guardado' : 'Guardar'}</span>
          </button>
        </>} />

      <Tabs items={tabs} value={shown} onChange={setTab} />
      <TabPanel tab={shown} order={tabs.map(([k]) => k)}>
        {shown === 'resumen' && <Summary doc={doc} pliego={pliego} award={award} lots={lots} docs={docs} onLots={() => setTab('lotes')} />}
        {shown === 'lotes' && <Lots lots={lots} pliego={pliego} first={param('lote')} />}
        {shown === 'documentos' && <Documents docs={docs} />}
        {shown === 'similares' && <Similar id={doc._id} />}
      </TabPanel>
    </>
  )
}

// Awarded (publication → award), open (publication → deadline, days left), or its status over the span.
function period(doc, award) {
  const awarded = doc.award_date || (award?.lots || []).map((l) => l.award_date).filter(Boolean).sort()[0]
  const st = tenderState({ status: doc.status_label, deadline: doc.submission_deadline })
  const left = !awarded && st?.key === 'open' ? daysLeft(doc.submission_deadline) : null
  const end = awarded || doc.submission_deadline
  return {
    label: awarded ? 'Adjudicada' : left ? 'Abierta' : st?.es, cls: awarded ? 'st-done' : left ? 'st-open' : st?.cls,
    title: doc.status_label,
    from: doc.publication_date && dmy(doc.publication_date), fromTip: 'Publicación en la Plataforma de Contratación',
    to: end && dmy(end), toTip: awarded ? 'Fecha de adjudicación' : 'Fin del plazo de presentación de ofertas',
    left,
  }
}

// The lots, one list from the document's (number, name, amount, CPV) and the graph's (award, offers),
// matched by number; one implicit lot when neither has any.
function lotsOf(doc, award) {
  const num = lotNumber
  const graph = (award?.lots || []).filter((l) => l.key)
  const byNum = Object.fromEntries(graph.map((l) => [num(l.key), l]))
  const listed = (doc.lots || []).map((l, i) => ({ number: l.lot_id || String(i + 1), name: l.name, amount: l.amount, cpv: l.cpv, ...pick(byNum[l.lot_id]) }))
  const seen = new Set(listed.map((l) => l.number))
  const extra = graph.filter((l) => !seen.has(num(l.key))).map((l) => ({ number: num(l.key), name: l.name, amount: l.amount, ...pick(l) }))
  const lots = [...listed, ...extra]
  if (lots.length) return lots
  return [{ implicit: true, amount: doc.budget_amount, cpv: doc.cpv, n_bids: doc.n_bids, sme_awarded: doc.sme_awarded, award_date: doc.award_date,
    winners: doc.adjudicatario ? [{ name: doc.adjudicatario, nif: doc.adjudicatario_nif, amount: doc.awarded_amount }] : [] }]
}
const pick = (g) => (g ? { winners: g.winners || [], n_bids: g.n_bids, sme_awarded: g.sme_awarded, award_date: g.award_date,
  lower: g.lower_tender_amount, higher: g.higher_tender_amount, graphName: g.name } : {})

// The pliego's documents first, then the licitación's own, each once.
function documentsOf(doc, pliego) {
  const seen = new Set()
  return [...(pliego?.pdf_links || []).map((d) => ({ url: d.url, name: d.nombre })), ...(doc.document_urls || []).map((url) => ({ url }))]
    .filter((d) => d.url && !seen.has(d.url) && seen.add(d.url))
    .map((d, i) => {
      const [head, ...rest] = (d.name || '').split(': ')
      const role = ROLE.find(([re]) => re.test(head))?.[1]
      return { ...d, seq: i + 1, role: role || 'Documento', title: (rest.join(': ') || (!role && d.name) || docName(d.url) || `Documento ${i + 1}`),
        ext: extOf(rest.join(': '), d.name, docName(d.url)) }
    })
}

function Summary({ doc, pliego, award, lots, docs, onLots }) {
  const [more, setMore] = useState(false)
  const text = doc.content || ''
  const long = text.length > DESC_CUT
  const place = [doc.nuts_label || (doc.nuts && nutsLabel(doc.nuts)), doc.city !== doc.nuts_label && doc.city].filter(Boolean).join(' · ')
  return (
    <div className="tv-sum">
      <Chronology doc={doc} lots={lots} />
      <div className="tv-sum-main">
        <section className="tv-card">
          <h3>Objeto</h3>
          <p className="tv-desc">{!text ? 'Sin descripción.' : long && !more ? `${text.slice(0, DESC_CUT).trimEnd()}…` : text}
            {long && <> <button type="button" className="linkish small" onClick={() => setMore(!more)}>{more ? 'Ver menos' : 'Ver todo'}</button></>}</p>
          <Facts rows={[
            ['CPV', (doc.cpv || []).length > 0 && <CpvCodes codes={doc.cpv} />],
            ['Lugar', place],
            ['Duración', pliego?.plazo_ejecucion],
          ]} />
        </section>
        <Awarded lots={lots} took={award?.n_bidders || doc.n_bids} onLots={onLots} />
        {pliego && <Conditions c={pliego} />}
      </div>
      <aside className="tv-card tv-ficha">
        <h3>Ficha</h3>
        <Facts rows={[
          ['Expediente', doc.expediente],
          ['Tipo de contrato', doc.contract_type],
          ['Procedimiento', doc.procedure],
          ['Anuncio', doc.notice_type],
          ['Regulación armonizada', pliego?.regulacion_armonizada == null ? null : pliego.regulacion_armonizada ? 'Sí' : 'No'],
          ['Legislación', pliego?.directiva_aplicacion],
          ['Financiación', doc.funding_program],
          ['Estado', doc.status_label && statusLabel(null, doc.status_label)],
          ['Resultado', doc.result_label],
          ['Lotes', lots.length > 1 ? lots.length : null],
          ['Documentos', docs.length || null],
          ['Actualizada', doc.updated && dmy(doc.updated)],
        ]} />
        <ExtLink href={doc.buyer_profile_url} className="small">Perfil del contratante</ExtLink>
        <ExtLink href={doc.source_url} className="small">Ver en PLACSP</ExtLink>
      </aside>
    </div>
  )
}

// Who won, lot by lot; more than a few lots are read in the Lotes tab.
function Awarded({ lots, took, onLots }) {
  const won = lots.filter((l) => (l.winners || []).length)
  if (!won.length) return null
  const few = won.slice(0, 4)
  return (
    <Card title="Adjudicación" aside={took ? <span className="muted small">{took} empresa{took === 1 ? '' : 's'} participaron</span> : null}>
      <ul className="plain">
        {few.map((l, i) => (
          <li key={l.number || i}>
            {!l.implicit && lots.length > 1 && <div className="tv-lbl">Lote {l.number}{l.name ? ` · ${l.name}` : ''}</div>}
            {l.winners.map((w) => <Winner key={w.nif || w.name} w={w} />)}
          </li>
        ))}
      </ul>
      {won.length > few.length && <button type="button" className="linkish small tv-more" onClick={onLots}>Ver los {won.length} lotes adjudicados</button>}
    </Card>
  )
}

const Winner = ({ w }) => (
  <div className="tv-winner">
    <Trophy size={14} className="ico ico-win" aria-label="Adjudicataria" />
    <Net kind="company" id={nif(w.nif)}>{w.name}</Net>
    {w.amount != null && <b>{money(w.amount)}</b>}
  </div>
)

// The feed calls the definitive guarantee "Final"; here as the pliego names them.
function Conditions({ c }) {
  const items = [
    ...[['provisional', c.garantia_provisional_pct], ['definitiva', c.garantia_definitiva_pct], ['complementaria', c.garantia_complementaria_pct]]
      .filter(([, v]) => v != null && v !== '').map(([l, v]) => `Garantía ${l} · ${v}%`),
    ...(c.condiciones_especiales || []),
    c.subcontratacion && (/^subcontrat/i.test(c.subcontratacion) ? c.subcontratacion : `Subcontratación: ${c.subcontratacion}`),
  ].filter(Boolean)
  return (
    <section className="tv-card">
      <h3>Garantías y condiciones</h3>
      <ul className="plain">
        {items.map((x, i) => <li key={i}>{x}</li>)}
        {!items.length && <li className="muted">Ninguna publicada.</li>}
      </ul>
    </section>
  )
}

// Publication, each change of state, the deadline and the award, in order and once each, as a line of steps
// (as the guide draws it). The steps stand apart in proportion to the time between them, within a floor (so
// the labels never meet) and a ceiling (so one long wait does not squash the rest); how long each stretch
// lasts sits above it (in the one we are in, how long is left). One line runs under the dots, grey, dashed
// towards an award with no date yet; over it a blue one runs in from the left, once, as far as today (past
// the last date, while the process is open, on into the wait for the award, never reaching it), and
// each dot fills with a pop as the blue reaches it. The dates read «12 mar», the year only on the first and
// where it changes; the whole date on hover. Just below the tabs, across the Resumen.
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const MES_LARGO = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const DAY = 864e5
const dayOf = (d) => Date.parse(`${String(d).slice(0, 10)}T00:00:00Z`)
// How wide a stretch is against the others: the square root of its days, between 1.5 (a day) and 8 (two
// months and more); a stretch to a step with no date yet, as long as it has lasted so far, 3 at least.
const stretchWeight = (a, b, now) => {
  if (b == null) return a <= now ? Math.min(8, Math.max(3, Math.sqrt((now - a) / DAY))) : 3
  return Math.min(8, Math.max(1.5, Math.sqrt(Math.max(0, b - a) / DAY)))
}
// How far the blue goes into a stretch towards a step with no date yet (an award still awaited), after
// `days` of waiting: further the longer the wait, never all the way (a month ≈ 0.34, six months ≈ 0.68).
const waitShare = (days) => 0.85 * (days / (days + 45))

// A length of time in days, as one reads it: «12 días», «3 meses», «2 años»; nothing within the day.
function spanEs(days) {
  const d = Math.round(days)
  if (d < 1) return ''
  if (d < 45) return d === 1 ? '1 día' : `${d} días`
  const m = Math.round(d / 30.44)
  if (m < 24) return m === 1 ? '1 mes' : `${m} meses`
  return `${String(Math.round((d / 365.25) * 2) / 2).replace('.', ',')} años`
}

// Lays the grey line, the dashed bit and the blue one over the dots where the browser put them (across, or
// down on a phone), and runs the blue in. `reach`: the last step behind us and how far (0–1) into the next.
function useChronoLine(ref, reach, lastDated, sig) {
  useLayoutEffect(() => {
    const box = ref.current
    if (!box) return undefined
    const dots = [...box.querySelectorAll('.tl-steps > li:not(.tl-gap) > i')]
    const [track, wait, fill] = ['.tl-track', '.tl-wait', '.tl-fill'].map((q) => box.querySelector(q))
    const measure = () => {
      const o = box.getBoundingClientRect()
      const c = dots.map((d) => { const r = d.getBoundingClientRect(); return [r.left + r.width / 2 - o.left, r.top + r.height / 2 - o.top] })
      const down = c.length > 1 && Math.abs(c[1][1] - c[0][1]) > Math.abs(c[1][0] - c[0][0])
      const at = c.map((p) => (down ? p[1] - c[0][1] : p[0] - c[0][0]))
      const put = (el, from, to) => Object.assign(el.style, down
        ? { left: `${c[0][0] - 1}px`, top: `${c[0][1] + from}px`, width: '2px', height: `${Math.max(0, to - from)}px` }
        : { top: `${c[0][1] - 1}px`, left: `${c[0][0] + from}px`, height: '2px', width: `${Math.max(0, to - from)}px` })
      const { k, p } = reach
      const end = k < 0 ? 0 : k + 1 < at.length && p > 0 ? at[k] + (at[k + 1] - at[k]) * p : at[k]
      put(track, 0, at[Math.max(0, lastDated)])
      put(wait, at[Math.max(0, lastDated)], at[at.length - 1])
      return { at, end, put }
    }
    const show = (g, x) => {
      g.put(fill, 0, x)
      dots.forEach((d, i) => d.classList.toggle('hit', i <= reach.k && g.at[i] <= x + 0.5))
    }
    let raf = 0
    const still = typeof requestAnimationFrame !== 'function' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const g0 = measure()
    if (still || g0.end <= 0) show(g0, g0.end)
    else {
      // Ease out, quick at first; about 1.6 ms a pixel, between 0.45 and 1.1 s.
      const dur = Math.min(1100, Math.max(450, g0.end * 1.6))
      let t0 = null
      show(g0, 0)
      const step = (t) => {
        t0 ??= t
        const u = Math.min(1, (t - t0) / dur)
        show(g0, g0.end * (1 - (1 - u) ** 3))
        if (u < 1) raf = requestAnimationFrame(step)
      }
      raf = requestAnimationFrame(step)
    }
    // A new width (a phone turned, a window resized): the lines where the dots now are, at once.
    let first = true
    const ro = typeof ResizeObserver === 'function' && new ResizeObserver(() => {
      if (first) { first = false; return }
      cancelAnimationFrame(raf)
      const g = measure()
      show(g, g.end)
    })
    if (ro) ro.observe(box)
    return () => { cancelAnimationFrame(raf); if (ro) ro.disconnect() }
  }, [sig]) // eslint-disable-line react-hooks/exhaustive-deps
}

function Chronology({ doc, lots }) {
  const ref = useRef(null)
  const now = dayOf(new Date().toISOString())
  const awarded = doc.award_date || lots.map((l) => l.award_date).filter(Boolean).sort()[0]
  const events = [
    [doc.publication_date, 'Publicación'],
    ...(doc.status_history || []).filter((x) => x.code && x.date && x.code !== 'PUB').map((x) => [x.date, statusLabel(x.code)]),
    [doc.submission_deadline, 'Fin de ofertas'],
    [awarded, 'Adjudicación'],
  ].filter(([d]) => d && !Number.isNaN(dayOf(d))).sort(([a], [b]) => String(a).localeCompare(String(b)))
  const seen = new Set()
  const xs = events.filter(([d, e]) => { const k = `${String(d).slice(0, 10)}|${e}`; return !seen.has(k) && seen.add(k) })
    .map(([d, label]) => ({ t: dayOf(d), label }))
  // Still open to offers, or awaiting the award: the award is the step to come.
  const closed = /adjudic|formaliz|resuel|anulad|desist|renunc|desiert/i.test(`${doc.status_label || ''} ${doc.result_label || ''}`)
  if (!awarded && !closed && xs.length) xs.push({ t: null, label: 'Adjudicación' })

  // How far today has got: the last step behind us (k) and how far into the next (p).
  const k = xs.reduce((m, x, i) => (x.t != null && x.t <= now ? i : m), -1)
  const nx = xs[k + 1]
  // Past the last date with the process still open, the blue goes on into the wait for the award.
  const p = k < 0 || !nx ? 0 : nx.t == null ? waitShare((now - xs[k].t) / DAY)
    : nx.t === xs[k].t ? 1 : Math.min(1, (now - xs[k].t) / (nx.t - xs[k].t))
  const lastDated = xs.length && xs[xs.length - 1].t == null ? xs.length - 2 : xs.length - 1
  useChronoLine(ref, { k, p }, lastDated, `${xs.map((x) => x.t).join(',')}|${now}`)
  if (!xs.length) return null

  // What to say above the stretch from step i to the next.
  const say = (i) => {
    const a = xs[i].t, b = xs[i + 1].t
    if (b == null) return a <= now ? `${spanEs((now - a) / DAY) || 'hoy'} en espera` : ''
    if (a <= now && now < b) return `quedan ${spanEs((b - now) / DAY)}`
    return spanEs((b - a) / DAY)
  }
  const n = xs.length
  const cols = n > 1 ? xs.slice(1).map((x, i) => `minmax(96px, ${stretchWeight(xs[i].t, x.t, now).toFixed(2)}fr)`).join(' ') : '0px'
  let year = null
  return (
    <section className="tv-card tv-chrono">
      <h3>Cronología</h3>
      <div className="tl-box" ref={ref}>
        <span className="tl-track" aria-hidden="true" /><span className="tl-wait" aria-hidden="true" /><span className="tl-fill" aria-hidden="true" />
        <ol className="tl-steps" style={{ gridTemplateColumns: cols }}>
          {xs.map((x, i) => {
            const dt = x.t != null && new Date(x.t)
            const y = dt && dt.getUTCFullYear()
            const showYear = dt && y !== year
            if (dt) year = y
            const done = x.t != null && x.t <= now
            const gap = i < n - 1 && say(i)
            return [
              <li key={i} className={done ? 'done' : 'next'} title={done ? undefined : 'Todavía no'} style={{ gridColumn: Math.max(1, Math.min(i + 1, n - 1)) }}>
                <i aria-hidden="true" />
                {dt
                  ? <b><time dateTime={dt.toISOString().slice(0, 10)} title={`${dt.getUTCDate()} de ${MES_LARGO[dt.getUTCMonth()]} de ${y}`}>
                      {dt.getUTCDate()} {MES[dt.getUTCMonth()]}{showYear && <small> {y}</small>}</time></b>
                  : <b>—</b>}
                <span>{x.label}</span>
              </li>,
              i < n - 1 && (
                <li key={`g${i}`} className={`tl-gap${xs[i].t <= now && now < (xs[i + 1].t ?? Infinity) ? ' now' : ''}`} aria-hidden="true"
                  style={{ gridColumn: i + 1, '--w': stretchWeight(xs[i].t, xs[i + 1].t, now) }}>{gap}</li>
              ),
            ]
          })}
        </ol>
      </div>
    </section>
  )
}

// `first`: the lot to open on (its number), as a link from a lot in the Red gives it.
function Lots({ lots, pliego, first }) {
  const [i, setI] = useState(() => Math.max(0, lots.findIndex((x) => first != null && String(x.number) === String(first))))
  const l = lots[Math.min(i, lots.length - 1)]
  const one = lots.length === 1
  const forLot = (x) => one || x.lote == null || String(x.lote) === String(l.number)
  const name = l.name || l.graphName
  // The pliego's criteria for this lot.
  const cs = useMemo(() => sortCriteria((pliego?.criterios_adjudicacion || []).filter(forLot).map((x) => ({
    name: x.nombre, points: x.ponderacion, subtype: KIND[x.tipo], description: x.subtipo, note: x.nota,
  }))), [pliego, l.number]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="lv">
      {!one && <Seg label="Lotes" value={i} onChange={setI} items={lots.map((x, k) => [k, `Lote ${x.number}`, x.name])} />}
      <section className="tv-card">
        <h3>{one ? 'Lote único' : `Lote ${l.number}`}{name && !/^lote\s*\d*$/i.test(name.trim()) && <span className="muted"> · {name}</span>}</h3>
        <Facts rows={[
          ['Importe', l.amount != null && <Money rows={[['Presupuesto base sin IVA', l.amount]]} />],
          ['CPV', (l.cpv || []).length > 0 && <CpvCodes codes={l.cpv} />],
          ['Adjudicataria', (l.winners || []).length > 0 && l.winners.map((w) => <Winner key={w.nif || w.name} w={w} />)],
          ['Ofertas recibidas', l.n_bids],
          ['Ofertas', l.lower != null && l.higher != null && l.lower !== l.higher && `de ${money(l.lower)} a ${money(l.higher)}`],
          ['Pyme', l.sme_awarded && 'Adjudicada a una pyme'],
          ['Adjudicación', l.award_date && dmy(l.award_date)],
        ]} />
        {!(l.winners || []).length && l.amount == null && !(l.cpv || []).length && <p className="muted small">Sin datos del lote todavía.</p>}
      </section>
      {pliego && <Requirements c={pliego} forLot={forLot} />}
      <Criteria cs={cs} />
    </div>
  )
}

function Requirements({ c, forLot }) {
  const solv = (xs) => (xs || []).filter(forLot).map((x) => (
    <>{x.tipo && <span className="req-name">{x.tipo}</span>}{x.umbral != null && <b> · {money(x.umbral)}</b>}
      {x.descripcion && <div className="muted small">{x.descripcion}</div>}</>
  ))
  const groups = [
    ['Clasificación empresarial', c.clasificacion_empresarial || []],
    ['Solvencia económica y financiera', solv(c.solvencia_economica)],
    ['Solvencia técnica o profesional', solv(c.solvencia_tecnica)],
    ['Plantilla y experiencia', [c.num_empleados_min && `Plantilla mínima: ${c.num_empleados_min} personas`,
      c.anos_experiencia_min && `Años de actividad: al menos ${c.anos_experiencia_min}`].filter(Boolean)],
    ['Condiciones de admisión', c.condiciones_admision || []],
    ['Motivos de exclusión', c.motivos_exclusion || []],
  ]
  if (!groups.some(([, xs]) => xs.length)) return null
  return <section className="tv-card"><ReqGroups title="Solvencia y requisitos de participación" groups={groups} /></section>
}

// The documents beside a viewer: each one card, the one picked shown in a frame as the Plataforma
// publishes it (we keep no copy), the first one at the start; the one shown is in the address (?doc=N).
function Documents({ docs }) {
  const [seq, setSeq] = useState(() => Number(param('doc')) || docs[0]?.seq)
  if (!docs.length) return <p className="empty">Sin documentos publicados.</p>
  const d = docs.find((x) => x.seq === seq) || docs[0]
  const pick = (x) => {
    setSeq(x.seq)
    const [base, q] = window.location.hash.split('?')
    const ps = new URLSearchParams(q || '')
    ps.set('tab', 'documentos')
    ps.set('doc', x.seq)
    window.history.replaceState(window.history.state, '', `${base}?${ps}`)
  }
  return (
    <div className="lic-docs">
      <ol className="docs">
        {docs.map((x) => (
          <DocCard key={x.url} seq={x.seq} on={x === d} onOpen={() => pick(x)}
            meta={<><span className="chip">{x.role}</span>{x.ext && <span className="muted">{x.ext.toUpperCase()}</span>}</>}
            title={<button type="button" className="linkish" onClick={() => pick(x)}>{x.title}</button>}
            links={<ExtLink href={x.url}>Original</ExtLink>} />
        ))}
      </ol>
      <section className="lic-viewer" aria-label="Documento">
        <div className="lic-viewer-head">
          <span className="chip">{d.role}</span>
          <b className="lic-viewer-title" title={d.title}>{d.title}</b>
          <ExtLink href={d.url}>Abrir en la Plataforma</ExtLink>
        </div>
        <OriginalPane url={d.url} ext={d.ext} title={d.title} />
        <p className="muted small">Tal como lo publica la Plataforma de Contratación. Si no se muestra aquí, ábrelo en la Plataforma.</p>
      </section>
    </div>
  )
}

const SIM_PAGE = 15

/**
 * The licitaciones closest in meaning (the stored vectors), all or only those still open: the search's own
 * result cards in one column that scrolls on its own, each with how alike it is; the next ones load as the
 * end of the list comes into view (or with «Mostrar más»).
 */
function Similar({ id }) {
  const { savedIds, toggleSave } = useAuth()
  const [open, setOpen] = useState(false)
  const [state, setState] = useState({ items: [], loading: true, more: false })
  const boxRef = useRef(null)
  const endRef = useRef(null)
  const seq = useRef(0)
  const load = useCallback((offset, only) => {
    const n = ++seq.current
    setState((s) => ({ ...s, loading: true, reset: !offset, error: null }))
    getSimilar(id, { open: only, limit: SIM_PAGE, offset })
      .then((d) => n === seq.current && setState((s) => ({
        items: offset ? [...s.items, ...d.results] : d.results, more: !!d.more, loading: false,
      })))
      .catch((e) => n === seq.current && setState((s) => ({ ...s, loading: false, error: e.message })))
  }, [id])
  useEffect(() => { boxRef.current?.scrollTo?.({ top: 0 }); load(0, open) }, [load, open])
  const { items, loading, reset, more, error } = state
  const next = () => { if (!loading && more) load(items.length, open) }
  const nextRef = useRef(next)
  nextRef.current = next
  // The list fills the window below where it starts (never less than a few cards), so its end is in view
  // and the page itself does not have to scroll.
  const hasItems = items.length > 0
  useEffect(() => {
    const box = boxRef.current
    if (!box) return
    const fit = () => {
      const room = window.innerHeight - (box.getBoundingClientRect().top + window.scrollY) - 16
      box.style.maxHeight = `${Math.max(420, room)}px`
      const over = document.documentElement.scrollHeight - window.innerHeight   // the page's own bottom space
      if (over > 0) box.style.maxHeight = `${Math.max(420, room - over)}px`
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [hasItems])
  useEffect(() => {
    const el = endRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) nextRef.current() },
      { root: boxRef.current, rootMargin: '0px 0px 400px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [hasItems])
  return (
    <div className="lv">
      <div className="tv-sim-head">
        <Seg label="Similares" value={open} onChange={setOpen} items={[[false, 'Todas'], [true, 'En plazo']]} />
        <span className="muted small">Ordenadas por parecido con el objeto de esta licitación, de más a menos</span>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
      {!error && !items.length && (loading ? <Loading /> : <p className="empty">Ninguna {open ? 'en plazo ' : ''}por ahora.</p>)}
      {items.length > 0 && (
        <div ref={boxRef} className={`tv-simlist results${loading && reset ? ' stale' : ''}`} role="list" aria-label="Licitaciones similares">
          {items.map((h, i) => (
            <div role="listitem" key={h._id}>
              <ResultCard r={h} rank={i + 1} saved={savedIds.has(h._id)} onToggleSave={() => toggleSave(h)} />
            </div>
          ))}
          <div ref={endRef} className="tv-simlist-end">
            {loading && !reset ? <Loading /> : more
              ? <button type="button" className="more" onClick={next}>Mostrar más</button>
              : <span className="muted small">{items.length} {items.length === 1 ? 'similar' : 'similares'}: no hay más cercanas.</span>}
          </div>
        </div>
      )}
    </div>
  )
}
