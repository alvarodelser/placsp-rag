// search-ui/src/pilot/TenderView.jsx — the unified tender: summary, lots, documents in order, questions.
// The head reads title (id on hover), authority and money (figures on hover), state and dates; the summary the object (what, where,
// how long), guarantees, the timeline (each document previewed on hover) and the record's details.
import { useEffect, useMemo, useState } from 'react'
import { getTender } from './pilotApi.js'
import { CHANNEL, dmy, docDateTip, nodeInfo, roleEs, shortTitle, tenderState } from './labels.js'
import Tip from '../components/tender/Tip.jsx'
import { money } from '../format.js'
import { Trophy } from '../icons.js'
import { DocCard, ErrorNote, ExtLink, Facts, Loading, Seg, Tabs, Timeline } from '../components/tender/ui.jsx'
import TenderHead, { daysLeft } from '../components/tender/Head.jsx'
import Criteria, { sortCriteria } from '../components/tender/Criteria.jsx'
import { CpvCodes, CpvList, Money, fmtDuration, fmtNum, nutsLabel, placeName } from '../components/tender/codes.jsx'
import AskView from './AskView.jsx'
import DocHover from './DocHover.jsx'
import SourceHover from './SourceHover.jsx'
import FormulaView, { Tex, freeSymbols, parseModel, startValues } from './FormulaView.jsx'
import { evaluate, guessModel, symbolTex } from './formula.js'
import { go, replace, TENDER_TABS } from './route.js'
import { useNavName } from './Nav.jsx'


// `tab` comes from the address (?tab=), so it is in the trail and kept when coming back.
export default function TenderView({ id, tab: asked }) {
  const [state, setState] = useState({ status: 'loading' })
  const tab = TENDER_TABS.some(([k]) => k === asked) ? asked : 'resumen'
  const setTab = (k) => replace(`/t/${id}${k === 'resumen' ? '' : `?tab=${k}`}`)
  useNavName(`t:${id}`, state.t && { name: shortTitle(state.t) })

  useEffect(() => {
    let live = true
    setState({ status: 'loading' })
    getTender(id).then((t) => live && setState({ status: 'done', t })).catch((e) => live && setState({ status: 'error', e: e.message }))
    return () => { live = false }
  }, [id])

  if (state.status === 'loading') return <Loading size={26} />
  if (state.status === 'error') return <ErrorNote>{state.e}</ErrorNote>
  const t = state.t

  return (
    <div className="tv">
      <TenderHead kicker={CHANNEL[t.channel] || t.channel || 'Expediente'} code={t.expediente || t.folder_id}
        title={shortTitle(t)} fullName={t.name} ids={[['ID', t.tender_id], ['Expediente', t.expediente || t.folder_id]]}
        authority={t.authority && { name: t.authority.name, onClick: () => go(`/c/${encodeURIComponent(t.authority.id)}`) }}
        money={[['Presupuesto base sin IVA', typeof t.budget === 'object' ? t.budget?.amount_tax_excl : t.budget], ['Valor estimado', t.value]]}
        period={period(t)} />

      <Tabs items={TENDER_TABS} value={tab} onChange={setTab} extra={<ExtLink href={t.source_url}>Ver en PLACSP</ExtLink>} />

      {tab === 'resumen' && <Summary t={t} />}
      {tab === 'lotes' && <Lots t={t} />}
      {tab === 'documentos' && <Documents t={t} />}
      {tab === 'preguntar' && <AskView t={t} />}
    </div>
  )
}

const STAGE = ['preparación', 'anuncio previo', 'anuncio de licitación', 'pliegos', 'aclaraciones',
  'evaluación', 'propuesta', 'adjudicación', 'formalización', 'ejecución']

function Summary({ t }) {
  const docs = Object.fromEntries((t.documents || []).map((d) => [d.sha256, d]))
  return (
    <div className="tv-sum">
      <div className="tv-sum-main">
        <section className="tv-card">
          <h3>Objeto</h3>
          <p className="tv-desc">{t.description || 'Sin descripción consolidada.'}</p>
          <Facts rows={[
            ['CPV', (t.cpv || []).length > 0 && <CpvList codes={t.cpv} />],
            ['Lugar', t.nuts && <span title={t.nuts}>{nutsLabel(t.nuts)}</span>],
            ['Duración', t.duration && <>{fmtDuration(t.duration)}{t.extension && <div className="muted small">Prórrogas: {t.extension}</div>}</>],
          ]} />
          {t.analysable === false && <p className="row">No analizable: {t.skip_reason}</p>}
        </section>
        <section className="tv-card">
          <h3>Garantías y condiciones</h3>
          <ul className="plain">
            {(t.guarantees || []).map((g, i) => <li key={i}>{guaranteeName(g.name)}{g.pct != null && ` · ${g.pct}%`}{g.amount != null && ` · ${money(g.amount)}`}</li>)}
            {(t.execution_conditions || []).map((c, i) => <li key={`c${i}`}>{c.name || c.text}{c.text && c.text !== c.name && <div className="muted small">{c.text}</div>}</li>)}
            {(t.modifications || []).map((m, i) => <li key={`m${i}`}>Modificación {m.name || ''} {m.amount != null && money(m.amount)}</li>)}
            {!(t.guarantees || []).length && !(t.execution_conditions || []).length && !(t.modifications || []).length && <li className="muted">Ninguna publicada.</li>}
          </ul>
        </section>
        <section className="tv-card">
          <h3>Cronología</h3>
          <Timeline items={timeline(t).map((e) => {
            const d = e.sha256 && docs[e.sha256]
            return {
              date: dmy(e.date),
              children: d ? (
                <DocHover tenderId={t.tender_id} sha={d.sha256}>
                  <button type="button" className="linkish tl-doc" onClick={() => go(`/t/${t.tender_id}/d/${d.sha256}`)}>
                    <span className="chip">{roleEs(d.role)}</span><span>{d.filename || d.title}</span>
                  </button>
                </DocHover>
              ) : <span>{e.event}</span>,
            }
          })} />
        </section>
      </div>
      <aside className="tv-card tv-ficha">
        <h3>Ficha</h3>
        <Facts rows={[
            ['ID', t.tender_id], ['Expediente', t.expediente || t.folder_id], ['Canal', CHANNEL[t.channel] || t.channel],
            ['Tipo de contrato', t.contract_type], ['CPV', <CpvCodes codes={t.cpv} />], ['Procedimiento', t.procedure],
            ['Regulación armonizada', t.sara == null ? null : t.sara ? 'Sí' : 'No'],
            ['Legislación', t.terms?.national_legislation?.label], ['Financiación', t.terms?.funding?.label],
            ['Variantes', t.terms?.variants_allowed == null ? null : t.terms.variants_allowed ? 'Admitidas' : 'No admitidas'],
            ['Subcontratación', t.subcontracting?.rate_pct != null ? `hasta ${t.subcontracting.rate_pct}%` : t.subcontracting?.text ? 'Ver condiciones' : null],
            ['Lotes', t.counts?.lots], ['Documentos', t.counts?.documents], ['Anuncios', t.counts?.notices],
            ['Fragmentos', t.counts?.chunks?.toLocaleString('es-ES')], ['Entidades', t.counts?.entities],
          ].map(([k, v]) => [k, k === 'CPV' && !(t.cpv || []).length ? null : v])} />
        <ExtLink href={t.source_url} className="small">Ver en PLACSP</ExtLink>
      </aside>
    </div>
  )
}

// The feed calls the definitive guarantee "Final"; documents already say "Garantía …".
function guaranteeName(name) {
  const n = name === 'Final' ? 'definitiva' : name || ''
  return /^garant/i.test(n) ? n : `Garantía ${n}`
}

// Valor estimado: everything the contract can reach (extensions, modifications, options), no VAT.
// Presupuesto base: the most the authority pays for the base contract, no VAT; the bids' ceiling.
// A lot's amount: the figure alone; what each figure is, on hover.
const lotMoney = (l) => <Money rows={[['Presupuesto base sin IVA', l.budget], ['Valor estimado', l.value]]} />

// One line for where the tender stands: awarded (publication → award), open (publication → deadline,
// with the days left), or otherwise its status over the same span.
function period(t) {
  const deadline = typeof t.deadline === 'string' ? t.deadline : t.deadline?.date
  const award = (t.lots || []).map((l) => l.result?.date).filter(Boolean).sort()[0]
  const left = award ? null : daysLeft(deadline)
  const st = tenderState(t)
  return {
    label: award ? 'Adjudicada' : left ? 'Abierta' : st?.es,
    cls: award ? 'st-done' : left ? 'st-open' : st?.cls,
    title: t.status,
    from: t.published && dmy(t.published), fromTip: 'Publicación del primer anuncio en la Plataforma de Contratación',
    to: (award || deadline) && dmy(award || deadline), toTip: award ? 'Fecha de adjudicación' : 'Fin del plazo de presentación de ofertas',
    left,
  }
}

// The same document can enter the timeline through several notices: each once, at its first date.
function timeline(t) {
  const seen = new Set()
  return (t.timeline || []).filter((e) => {
    const k = e.sha256 || `${e.date}|${e.event}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

function Lots({ t }) {
  const lots = t.lots || []
  const [i, setI] = useState(0)
  if (!lots.length) return <p className="empty">Sin lotes.</p>
  const l = lots[Math.min(i, lots.length - 1)]
  const reqs = l.requirements || []
  return (
    <div className="lv">
      {lots.length > 1 && (
        <Seg label="Lotes" value={i} onChange={setI} items={lots.map((x, k) => [k, `Lote ${x.number || k + 1}`, x.name])} />
      )}
      <section className="tv-card">
        <h3>{l.implicit || lots.length === 1 ? 'Lote único' : `Lote ${l.number}`}{l.name && !/^lote\s*\d*$/i.test(l.name.trim()) && <span className="muted"> · {l.name}</span>}</h3>
        {l.description && <p className="tv-desc">{l.description}</p>}
        <dl className="tv-facts">
          {(l.value != null || l.budget != null) && <div><dt>Importe</dt><dd>{lotMoney(l)}</dd></div>}
          {(l.cpv || []).length > 0 && <div><dt>CPV</dt><dd><CpvList codes={l.cpv} /></dd></div>}
          {(l.place || l.nuts) && <div><dt>Lugar</dt><dd title={l.nuts || ''}>{l.place ? placeName(l.place) : nutsLabel(l.nuts)}</dd></div>}
          {(l.awarded_to || []).length > 0 && <div><dt>Adjudicataria</dt><dd>{l.awarded_to.map((o) => (
            <button key={o.id} type="button" className="linkish" onClick={() => go(`/c/${encodeURIComponent(o.id)}`)}>{o.name}</button>))}</dd></div>}
          {l.result?.bids_received != null && <div><dt>Ofertas recibidas</dt><dd>{l.result.bids_received}</dd></div>}
        </dl>
        {(l.bids || []).length > 0 && (
          <ul className="plain lv-bids">
            {l.bids.map((b, k) => (
              <li key={k}>{b.winner && <Trophy size={14} className="ico ico-win" aria-label="Adjudicataria" />}{b.bidders.map((o) => (
                <button key={o.id} type="button" className="linkish" onClick={() => go(`/c/${encodeURIComponent(o.id)}`)}>{o.name}</button>
              ))}
              {b.price != null && <b> · {money(b.price)}</b>}{b.outcome && <span className="muted"> · {b.outcome}</span>}</li>
            ))}
          </ul>
        )}
      </section>
      {reqs.length > 0 && (
        <section className="tv-card">
          <Requirements reqs={reqs.filter((r) => r.label === 'Requirement')} title="Solvencia y requisitos de participación" />
          <Requirements reqs={reqs.filter((r) => r.label === 'TechnicalRequirement')} title="Requisitos técnicos de la prestación" />
          <Requirements reqs={reqs.filter((r) => !['Requirement', 'TechnicalRequirement'].includes(r.label))} title="Garantías y otras exigencias" />
        </section>
      )}
      <LotCriteria lot={l} />
    </div>
  )
}

// The shared criteria table, with what only the pilot has: where each criterion was found (on hover
// over its name), its formula (from the pipeline, or found in its text) opened under it, and the
// calculator, which holds the values of every formula (the same ones an opened formula shows) and an
// estimate for each judged one.
function LotCriteria({ lot }) {
  const cs = useMemo(() => sortCriteria(lot.award_criteria || []).map((c) => ({
    ...c,
    note: c.formula && !c.formula_model ? c.formula : null,
    warn: c.conflicts ? `Discrepancia: ${Object.entries(c.conflicts).map(([key, vs]) => `${key} ${vs.map((v) => v.value).join(' / ')}`).join('; ')}` : null,
  })), [lot])
  const [open, setOpen] = useState(null)
  const [calc, setCalc] = useState(false)
  const models = useMemo(() => cs.map((c) => {
    const model = c.formula_model || guessModel([c.detail?.formula, c.formula].filter(Boolean).join('\n'))
    const parsed = model && parseModel(model)
    return model && !parsed.error ? { model, parsed } : model ? { model } : null
  }), [cs])
  const [vals, setVals] = useState({})
  const valuesOf = (k) => vals[k] || (models[k]?.parsed ? startValues(models[k].model, models[k].parsed, cs[k].points) : {})
  const setValuesOf = (k) => (v) => setVals((x) => ({ ...x, [k]: v }))
  const total = cs.reduce((n, c) => n + (c.points || 0), 0)
  return (
    <Criteria cs={cs}
      headExtra={<button type="button" className="linkish small" onClick={() => setCalc(!calc)}>{calc ? 'Cerrar calculadora' : 'Calcular una puntuación'}</button>}
      before={calc && <Calculator cs={cs} models={models} valuesOf={valuesOf} setValuesOf={setValuesOf} total={total} />}
      wrapName={(c, name) => (c.id ? <SourceHover id={c.id} block>{name}</SourceHover> : name)}
      action={(c, k) => models[k]?.model && (
        <button type="button" className="linkish small" onClick={() => setOpen(open === k ? null : k)}>{open === k ? 'Ocultar' : 'Ver fórmula'}</button>
      )}
      below={(c, k) => open === k && models[k]?.model && (
        <FormulaView model={models[k].model} points={c.points} values={models[k]?.parsed ? valuesOf(k) : undefined} onValues={setValuesOf(k)} />
      )} />
  )
}

// One row per criterion: the symbols of its formula that the text leaves open (what the bidder
// offers, the other offers), or for a judged one the points expected; its score capped to
// [0, points]; the total at the foot.
function Calculator({ cs, models, valuesOf, setValuesOf, total }) {
  let sum = 0, missing = 0
  const rows = cs.map((c, k) => {
    const m = models[k]
    const vs = valuesOf(k)
    let score = null, open = []
    if (m?.parsed) {
      open = freeSymbols(m.model, m.parsed).filter((v) => v.kind !== 'constant' && v.kind !== 'output' && !(v.value != null && v.kind === 'parameter'))
      try { score = evaluate(m.parsed.ast, vs) } catch { score = null }
    } else score = vs.estimate ?? null
    if (score != null && Number.isFinite(score)) score = Math.max(0, c.points ? Math.min(c.points, score) : score)
    else score = null
    if (score == null) missing++
    else sum += score
    return { c, k, m, vs, score, open }
  })
  const set = (k, vs, sym) => (e) => setValuesOf(k)({ ...vs, [sym]: e.target.value === '' ? null : Number(e.target.value) })
  return (
    <div className="cr-calc">
      {rows.map(({ c, k, m, vs, score, open }) => (
        <div key={k} className="cr-calc-row">
          <div className="cr-calc-name">{c.name}</div>
          <div className="cr-calc-in">
            {m?.parsed ? open.map((v) => (
              <label key={v.symbol} title={v.meaning || v.symbol}>
                <Tex>{symbolTex(v.symbol)}</Tex>
                <span className="cr-calc-mean">{v.meaning || ''}{v.unit ? ` (${v.unit})` : ''}</span>
                <input type="number" step="any" className="fx-in" value={vs[v.symbol] ?? ''} min={v.min ?? undefined} max={v.max ?? undefined} onChange={set(k, vs, v.symbol)} />
              </label>
            )) : (
              <label><span className="cr-calc-mean muted">{c.subtype === 'JUDGEMENT' ? 'Puntos que esperas del comité' : 'Puntos estimados (sin fórmula leída)'}</span>
                <input type="number" step="any" className="fx-in" value={vs.estimate ?? ''} min={0} max={c.points ?? undefined} onChange={set(k, vs, 'estimate')} />
              </label>
            )}
          </div>
          <b className="cr-calc-score">{score != null ? fmtNum(score) : '—'}<span className="muted"> / {c.points != null ? fmtNum(c.points) : '—'}</span></b>
        </div>
      ))}
      <div className="cr-calc-row cr-calc-total">
        <div className="cr-calc-name">Total{missing ? <span className="muted small"> · faltan {missing} {missing === 1 ? 'criterio' : 'criterios'}</span> : null}</div>
        <div />
        <b className="cr-calc-score">{fmtNum(sum)}<span className="muted"> / {fmtNum(total)}</span></b>
      </div>
    </div>
  )
}

// Requirement types, in the order they are listed: the refinement's (entities.py REFINE_SCHEMAS)
// and the feed's (graph.py _feed_req_kind), which share a heading where they mean the same.
const REQ_TYPE = [
  ['CLASSIFICATION', 'Clasificación empresarial'],
  ['ECONOMIC_TURNOVER', 'Volumen anual de negocios'], ['TURNOVER', 'Volumen anual de negocios'],
  ['ECONOMIC_NET_WORTH', 'Patrimonio neto y ratios financieros'],
  ['INSURANCE', 'Seguro de responsabilidad'],
  ['SIMILAR_WORK', 'Trabajos similares ejecutados'], ['SIMILAR_SERVICES', 'Trabajos similares ejecutados'],
  ['STAFF_QUALIFICATION', 'Titulación y experiencia del personal'], ['TEAM', 'Titulación y experiencia del personal'],
  ['TEAM_MINIMUM', 'Equipo mínimo'],
  ['MATERIAL_MEANS', 'Medios materiales'],
  ['CERTIFICATION', 'Certificaciones y normas'], ['CREDENTIAL', 'Certificaciones y normas'],
  ['PROFESSIONAL_REGISTRATION', 'Habilitación profesional'],
  ['TECHNICAL_SPECIFICATION', 'Especificaciones técnicas'],
  ['COMMITMENT', 'Compromisos de adscripción de medios'],
]
const REQ_ES = Object.fromEntries(REQ_TYPE)
const REQ_RANK = Object.fromEntries([...new Set(REQ_TYPE.map(([, es]) => es))].map((es, i) => [es, i]))
const reqType = (r) => REQ_ES[r.detail?.subtype || r.subtype] || (r.label && !['Requirement', 'TechnicalRequirement'].includes(r.label) ? nodeInfo(r.label).es : 'Otros')

function Requirements({ reqs, title }) {
  if (!reqs.length) return null
  // Requirements a feed line points to ("según cláusula 8ª") are listed under that line.
  const byId = Object.fromEntries(reqs.map((r) => [r.id, r]))
  const nested = new Set(reqs.flatMap((r) => r.detailed_by || []))
  const item = (r, child = false) => (
    <li key={r.id || r.name} className={child ? 'req-child' : ''}>
      {r.id ? <SourceHover id={r.id}><span className="req-name">{r.name || r.text}</span></SourceHover>
        : <span className="req-name">{r.name || r.text}</span>}
      {r.amount != null && <b> · {money(r.amount)}</b>}
      {r.detail?.threshold_amount != null && <b> · {r.detail.threshold_amount} {r.detail.threshold_unit || ''}{r.detail.period_years ? ` (${r.detail.period_years} años)` : ''}</b>}
      {r.source === 'feed' && <span className="muted small"> · feed</span>}
      {(r.qualifications || []).length > 0 && <span className="muted"> · acredita: {r.qualifications.join(', ')}</span>}
      {r.description && <div className="muted small">{r.description}</div>}
      {(r.detailed_by || []).length > 0 && (
        <ul className="plain req-children">{r.detailed_by.map((id) => byId[id] && item(byId[id], true))}</ul>
      )}
    </li>
  )
  const groups = {}
  for (const r of reqs.filter((x) => !nested.has(x.id))) (groups[reqType(r)] ||= []).push(r)
  const order = Object.keys(groups).sort((x, y) => (REQ_RANK[x] ?? 98) - (REQ_RANK[y] ?? 98) || (x === 'Otros') - (y === 'Otros'))
  return (
    <>
      <h4>{title}</h4>
      {order.map((type) => (
        <div key={type} className="req-group">
          <div className="req-type">{type} <span className="muted">· {groups[type].length}</span></div>
          <ul className="plain">{groups[type].map((r) => item(r))}</ul>
        </div>
      ))}
    </>
  )
}

// A document is one card: anywhere on it opens its text; the one link out is to the original where
// it was published.
function Documents({ t }) {
  const read = (d) => go(`/t/${t.tender_id}/d/${d.sha256}`)
  return (
    <ol className="docs">
      {(t.documents || []).map((d) => (
        <DocCard key={d.sha256} seq={d.seq} onOpen={() => read(d)}
          meta={<>
            <span className="chip">{roleEs(d.role)}</span>
            <Tip tip={docDateTip(d)}><time>{dmy(d.effective_date) || 'sin fecha'}</time></Tip>
            <span className="muted">{STAGE[d.stage]}</span>
            {d.chars ? <span className="muted">{Math.round(d.chars / 1000)}k caracteres</span> : null}
            {d.ner_chunks ? <span className="muted">{d.ner_chunks} fragmentos</span> : null}
            {d.entities ? <span className="muted">{d.entities} entidades</span> : null}
          </>}
          title={<DocHover tenderId={t.tender_id} sha={d.sha256}>
            <button type="button" className="linkish" onClick={() => read(d)}>{d.filename || d.title}</button>
          </DocHover>}
          summary={d.summary}
          links={<ExtLink href={d.url}>Original</ExtLink>} />
      ))}
    </ol>
  )
}
