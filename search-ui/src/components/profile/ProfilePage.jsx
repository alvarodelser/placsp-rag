// An órgano de contratación (#/organo/<id>) or an empresa (#/empresa/<nif>) on its own page, over everything
// the graph holds of it (search-api/profile_shape.py). The licitación page's look: a head, a few figures,
// then underlined tabs. One measure for the whole page: the KPI tiles «Importe» and «Contratos» are also the
// switch, and every chart below counts by the one picked (remembered in localStorage).
//   Órgano   Beside the KPIs, «Jerarquía»: the órgano it depends on, it, and its dependents, as a tree; its
//            switch «Sumar sus dependientes» puts the figures over the whole branch (scope=tree)
//            Resumen       A quién adjudica · Qué compra (CPV sunburst) · Cómo adjudica (procedure, offers
//                          per lot, pymes: one question each)
//            Dependencias  whom it depends on and who depends on it (public registers), when known
//            Licitaciones  its licitaciones from the search index, open ones or all
//   Empresa  Resumen       De quién depende · Qué vende (CPV sunburst, with its success in each sector) ·
//                          Encargos a medios propios (a public body) · Red cercana
//            Competencia   by offers in the same lots, by CPV sectors, by similar contracts
//            Licitaciones  what it won and what it bid on without winning
// The registers (structure.jsx) add the chain of units above an órgano, the empresa an órgano also is and
// back, and NIF twins; with no answer from them the page is as before.
// Cards that list companies are tinted green and those that list authorities blue, as in the Red.
import { useEffect, useState } from 'react'
import { facets, search } from '../../api.js'
import { useAuth } from '../../AuthContext.jsx'
import { EMPTY_GROUP, EXPLORE, OPEN_STATUSES, narrowTo, stateToParams } from '../../filters.js'
import { ArrowLeft, BellPlus, Waypoints, Search } from '../../icons.js'
import procedureMap from '../../codelists/procedure.json'
import { redHref } from '../../red/model.js'
import AppHeader from '../AppHeader.jsx'
import ResultCard from '../ResultCard.jsx'
import SaveSearchModal from '../account/SaveSearchModal.jsx'
import { goSearch } from '../account/route.js'
import { licitacionHref } from '../licitacion/facts.js'
import { Card, ErrorNote, Loading, Seg, TabPanel, Tabs } from '../tender/ui.jsx'
import { dmy } from '../tender/codes.jsx'
import '../tender/tender.css'
import './profile.css'
import { RankList, ShareRows, Sunburst, divisionColors, eurShort, fmtValue, nf, pct } from './charts.jsx'
import { getProfile, getRivals, getSimilarRivals } from './profileApi.js'
import { Crumbs, Dependencias, Encargos, NearNet, OrgTree, TwinSwap, authorityFacts, companyFacts, dependsCount, useStructure } from './structure.jsx'
import { profileHref } from './route.js'

const param = (k) => new URLSearchParams(window.location.hash.split('?')[1] || '').get(k)

// The page's measure, 'eur' | 'n': one for every chart, kept across pages.
function useMode() {
  const [mode, set] = useState(() => { try { return localStorage.getItem('profile.mode') === 'n' ? 'n' : 'eur' } catch { return 'eur' } })
  const setMode = (m) => { set(m); try { localStorage.setItem('profile.mode', m) } catch { /* no storage */ } }
  return [mode, setMode]
}

export default function ProfilePage({ kind, id, onShowTenders }) {
  const [state, setState] = useState({ loading: true })
  const [tab, setTabState] = useState(() => param('tab') || 'resumen')
  const [alertOpen, setAlertOpen] = useState(false)
  const [scope, setScope] = useState('self')   // an órgano: 'tree' adds those that depend on it
  const [mode, setMode] = useMode()
  const structure = useStructure(kind, id)

  useEffect(() => { setScope('self'); window.scrollTo(0, 0) }, [kind, id])
  useEffect(() => {
    const ctrl = new AbortController()
    // Another scope keeps the page on screen while the figures change.
    setState((st) => (st.data?.id === id && st.data?.kind === kind ? { ...st, busy: true } : { loading: true }))
    getProfile(kind, id, ctrl.signal, scope).then((d) => setState({ data: d }))
      .catch((e) => e.name !== 'AbortError' && setState({ error: e.message }))
    return () => ctrl.abort()
  }, [kind, id, scope])

  // The tab is in the address (a reload keeps it), with no new history entry.
  const setTab = (k) => {
    setTabState(k)
    const base = window.location.hash.split('?')[0]
    window.history.replaceState(window.history.state, '', k === 'resumen' ? base : `${base}?tab=${k}`)
  }
  const back = () => (window.history.length > 1 ? window.history.back() : goSearch())
  const p = state.data
  const org = p && { kind, id, name: p.name }

  return (
    <>
      <AppHeader />
      <main className={`tsheet pf-page-${kind}`}>
        <div className="wrap tv pf">
          <div><button type="button" className="pnav-back" onClick={back}><ArrowLeft size={15} /> Volver</button></div>
          {state.loading && <Loading size={26} />}
          {state.error && <ErrorNote>No encontramos {kind === 'authority' ? 'este órgano' : 'esta empresa'}: {state.error}</ErrorNote>}
          {p && (kind === 'authority'
            ? <Authority p={p} s={structure} mode={mode} setMode={setMode} scope={scope} setScope={setScope} busy={state.busy} tab={tab} setTab={setTab}
              onAlert={() => setAlertOpen(true)} onShowTenders={onShowTenders && (() => onShowTenders(org))} />
            : <Company p={p} s={structure} mode={mode} setMode={setMode} tab={tab} setTab={setTab} onAlert={() => setAlertOpen(true)} onShowTenders={onShowTenders && (() => onShowTenders(org))} />)}
        </div>
      </main>
      {alertOpen && org && <SaveSearchModal filters={narrowTo(EXPLORE, org)} terms={[{ text: '', target: 'all' }]} onClose={() => setAlertOpen(false)} />}
    </>
  )
}

// ── Shared pieces ───────────────────────────────────────────────────────────

// The head, with its actions down the right edge as on the licitación page (TenderHead's side gutter).
function Head({ kind, kicker, name, facts, crumbs, swap, side }) {
  return (
    <div className="tv-headwrap pf-headwrap">
      <header className={`pf-head pf-${kind}`}>
        <div className="pf-kicker"><i aria-hidden="true" />{kicker}</div>
        {crumbs}
        <h2>{name}</h2>
        {facts.filter(Boolean).length > 0 && <div className="pf-facts">{facts.filter(Boolean).map((f, i) => <span key={i}>{f}</span>)}</div>}
        {swap}
      </header>
      <div className="card-side tv-side">{side}</div>
    </div>
  )
}

// The gutter's buttons: the Red, an alert, the search. `alert`: what the alert does, on hover.
function HeadSide({ kind, id, alert, onAlert, onShowTenders, searchTitle }) {
  return (
    <>
      <a className="relgutter" href={redHref(kind, id)} aria-label="Ver en la red" title="Ver en la red: con quién contrata y cómo se relaciona">
        <Waypoints size={20} aria-hidden="true" /><span>Red</span>
      </a>
      <button type="button" className="relgutter" onClick={onAlert} title={alert}>
        <BellPlus size={20} aria-hidden="true" /><span>Avisarme</span>
      </button>
      {onShowTenders && (
        <button type="button" className="relgutter" onClick={onShowTenders} title={searchTitle}>
          <Search size={20} aria-hidden="true" /><span>Buscador</span>
        </button>
      )}
    </>
  )
}

// The page's figures. A tile with a `measure` ('eur' | 'n') is also the page's switch: pressed, every chart
// below counts by it. The line under them says so, and what the figures cover (`note`).
function Kpis({ items, busy, mode, setMode, note }) {
  const xs = items.filter(Boolean)
  const other = xs.find((x) => x.measure && x.measure !== mode)
  return (
    <div className="pf-figs">
      <div className={`pf-kpis${busy ? ' stale' : ''}`} aria-busy={busy || undefined}>
        {xs.map(({ label, value, title, measure }) => (measure
          ? <button key={label} type="button" className="pf-kpi pf-kpi-m" aria-pressed={mode === measure} title={title}
            onClick={() => setMode(measure)}><span>{label}</span><b>{value}</b></button>
          : <div key={label} className="pf-kpi" title={title}><span>{label}</span><b>{value}</b></div>))}
      </div>
      <p className="pf-measure">
        Los gráficos cuentan <b>{mode === 'eur' ? 'por importe' : 'por número de contratos'}</b>
        {other && <>; pulsa «{other.label}» para contar {other.measure === 'eur' ? 'por importe' : 'por número'}</>}.
        {note && <> {note}</>}
      </p>
    </div>
  )
}

// ── Órgano de contratación ──────────────────────────────────────────────────

function Authority({ p, s, mode, setMode, scope, setScope, busy, tab, setTab, onAlert, onShowTenders }) {
  const [open, setOpen] = useState(null)
  // How many of its licitaciones are open now: from the search index, as the Licitaciones tab lists them.
  useEffect(() => {
    let live = true
    facets(stateToParams(tendersState(p.id, true))).then((d) => live && setOpen(d.total ?? null)).catch(() => {})
    return () => { live = false }
  }, [p.id])
  const k = p.kpis
  const deps = dependsCount(s)
  const tree = scope === 'tree'
  const tabs = [['resumen', 'Resumen'], deps > 0 && ['dependencias', `Dependencias · ${nf(deps)}`],
    ['licitaciones', open ? `Licitaciones · ${nf(open)} abiertas` : 'Licitaciones']].filter(Boolean)
  const shown = tabs.some(([x]) => x === tab) ? tab : 'resumen'
  const chained = s?.ancestors?.some((a) => a.dir3 !== s.register?.dir3)
  return (
    <>
      <Head kind="authority" kicker="Órgano de contratación" name={p.name} crumbs={<Crumbs s={s} />} swap={<TwinSwap kind="authority" s={s} />}
        facts={[<>Id <b className="mono">{p.id}</b></>, !chained && p.org_top_level && p.org_top_level !== p.name && <>Dentro de <b>{p.org_top_level}</b></>,
          ...authorityFacts(s)]}
        side={<HeadSide kind="authority" id={p.id} alert="Avisarme de sus nuevas licitaciones" onAlert={onAlert}
          onShowTenders={onShowTenders} searchTitle="Sus licitaciones en el buscador" />} />
      <div className="pf-top">
        <Kpis busy={busy} mode={mode} setMode={setMode} items={[
          { label: 'Importe adjudicado', value: eurShort(k.awarded), title: `${Math.round(k.awarded).toLocaleString('es-ES')} €`, measure: 'eur' },
          { label: 'Contratos adjudicados', value: nf(k.contracts), measure: 'n' },
          { label: 'Empresas adjudicatarias', value: nf(k.companies) },
          !tree && open != null && { label: 'Abiertas ahora', value: nf(open) },
        ]} note={tree && p.scope?.tree && <>Suman {nf(p.scope.authorities)} órganos que han adjudicado contratos (este y sus dependientes); cada contrato cuenta una vez.</>} />
        <OrgTree id={p.id} name={p.name} s={s} tree={tree} busy={busy} onTree={(on) => setScope(on ? 'tree' : 'self')}
          onMore={() => setTab('dependencias')} />
      </div>
      <Tabs items={tabs} value={shown} onChange={setTab} />
      <TabPanel tab={shown} order={tabs.map(([k]) => k)}>
        {shown === 'resumen' && <AuthoritySummary p={p} mode={mode} />}
        {shown === 'dependencias' && <Dependencias s={s} />}
        {shown === 'licitaciones' && <AuthorityTenders id={p.id} onShowTenders={onShowTenders} />}
      </TabPanel>
    </>
  )
}

function AuthoritySummary({ p, mode }) {
  const colors = divisionColors(p.cpv.divisions)
  const top3 = shareOfTop(p.companies, 'eur', 3, p.kpis.awarded)
  return (
    <div className="pf-body">
      <div className="pf-pair pf-pair-fill">
        <Card className="pf-company" title={<>A quién adjudica <span className="muted">· {nf(p.n_companies)} empresas</span></>}>
          {p.companies.length ? <>
            {p.n_companies > 3 && <p className="pf-why">Las 3 primeras se llevan el <b>{pct(top3)}</b> del importe.</p>}
            <div className="pf-scroll"><RankList rows={p.companies} mode={mode} kind="company" /></div>
          </> : <p className="muted small">Ningún contrato adjudicado en el grafo.</p>}
        </Card>
        <Card title="Qué compra">
          <p className="pf-why">Por código CPV: división en el centro, y hacia fuera grupo, clase y categoría; cada anillo suma lo que tiene fuera. Pulsa un sector para abrirlo; el centro vuelve atrás. Un contrato con varios CPV cuenta en cada uno; el total del centro lo cuenta una vez.</p>
          <Sunburst data={p.cpv} mode={mode} colors={colors} totalLabel={(m) => (m === 'eur' ? 'adjudicados' : 'contratos')} />
        </Card>
      </div>
      <HowItAwards how={p.how} mode={mode} />
    </div>
  )
}

// The share of the whole the first `k` rows take, by `mode`.
function shareOfTop(rows, mode, k, total) {
  const all = total ?? rows.reduce((a, r) => a + r[mode], 0)
  if (!all) return 0
  return [...rows].sort((a, b) => b[mode] - a[mode]).slice(0, k).reduce((a, r) => a + r[mode], 0) / all
}

// Three questions, each with its own unit and nothing else on the same scale: by what procedure (its
// contracts), how many offers its lots draw (its lots), and how much goes to pymes (its lots).
function HowItAwards({ how, mode }) {
  const share = mode === 'eur' ? 'share_eur' : 'share_n'
  const procs = how.procedures.slice(0, 5)
  const rest = how.procedures.slice(5).reduce((a, x) => a + x[share], 0)
  const procRows = [
    ...procs.map((x) => ({ key: x.code || 'none', label: procedureMap[x.code] || (x.code ? `Procedimiento ${x.code}` : 'Sin dato'), share: x[share],
      title: `${nf(x.n)} contratos · ${eurShort(x.eur)}` })),
    ...(rest > 0 ? [{ key: 'rest', label: 'Otros', share: rest }] : []),
  ]
  const comp = how.competition
  const sme = how.sme
  const smeShare = sme.known[mode] ? sme.yes[mode] / sme.known[mode] : null
  const unit = mode === 'eur' ? 'del importe' : 'de los'
  return (
    <Card title="Cómo adjudica">
      <div className="pf-how">
        <section>
          <h4>¿Por qué procedimiento?</h4>
          <p className="pf-why">Parte {unit} {mode === 'eur' ? 'adjudicado' : 'contratos'} por cada procedimiento.</p>
          {procRows.length ? <ShareRows rows={procRows} /> : <p className="muted small">Sin dato.</p>}
        </section>
        <section>
          <h4>¿Cuánta competencia tienen sus lotes?</h4>
          {comp.known.n ? <>
            <p className="pf-why">Mediana: <b>{nf(comp.median)} {comp.median === 1 ? 'oferta' : 'ofertas'}</b> por lote. Parte {unit} {mode === 'eur' ? 'adjudicado' : 'lotes'} según las ofertas recibidas.</p>
            <ShareRows rows={comp.buckets.map((b) => ({ key: b.key, label: b.label, share: b[share], title: `${nf(b.n)} lotes · ${eurShort(b.eur)}` }))} />
            <p className="muted small">De {nf(comp.known.n)} lotes con el número de ofertas publicado.</p>
          </> : <p className="muted small">Sus adjudicaciones no publican el número de ofertas.</p>}
        </section>
        <section>
          <h4>¿Cuánto va a pymes?</h4>
          {smeShare != null ? <>
            <div className="pf-big">{pct(smeShare)}</div>
            <p className="pf-why">{mode === 'eur' ? 'del importe adjudicado' : 'de los lotes'} fue a una pyme.</p>
            <span className="pf-bar pf-bar-lg" aria-hidden="true"><i style={{ width: `${smeShare * 100}%` }} /></span>
            <p className="muted small">De {nf(sme.known.n)} lotes en los que consta.</p>
          </> : <p className="muted small">Sus adjudicaciones no dicen si la adjudicataria es pyme.</p>}
        </section>
      </div>
    </Card>
  )
}

// The authority's licitaciones in the search index: open ones (still taking offers) or all, newest first.
export const tendersState = (id, open) => ({
  sort: 'publication_date desc',
  groups: [{ ...EMPTY_GROUP, authority: [id], status: open ? OPEN_STATUSES : [], updated_months: 0 }],
})

const PAGE = 15

function AuthorityTenders({ id, onShowTenders }) {
  const { savedIds, toggleSave } = useAuth()
  const [open, setOpen] = useState(true)
  const [st, setSt] = useState({ items: [], loading: true })
  const load = (offset, only, ctrl) => {
    setSt((s) => ({ ...s, loading: true, error: null }))
    search({ mode: 'hybrid', k: PAGE, offset, ...stateToParams(tendersState(id, only)) }, ctrl?.signal)
      .then((d) => setSt((s) => ({ items: offset ? [...s.items, ...(d.results || [])] : d.results || [], total: d.total, loading: false })))
      .catch((e) => e.name !== 'AbortError' && setSt((s) => ({ ...s, loading: false, error: e.message })))
  }
  useEffect(() => {
    const ctrl = new AbortController()
    load(0, open, ctrl)
    return () => ctrl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, open])
  const more = st.total != null && st.items.length < st.total
  return (
    <div className="lv">
      <div className="pf-listhead">
        <Seg label="Licitaciones" value={open} onChange={setOpen} items={[[true, 'Abiertas'], [false, 'Todas']]} />
        {onShowTenders && <button type="button" className="linkish small" onClick={onShowTenders}><Search size={14} aria-hidden="true" /> Abrir en el buscador</button>}
      </div>
      {st.error && <ErrorNote>{st.error}</ErrorNote>}
      {!st.items.length && (st.loading ? <Loading /> : <p className="empty">{open ? 'Ninguna abierta ahora.' : 'Ninguna en el buscador.'}</p>)}
      {st.items.length > 0 && (
        <div className="results">
          {st.items.map((r) => <ResultCard key={r._id} r={r} saved={savedIds.has(r._id)} onToggleSave={() => toggleSave(r)} />)}
          {more && <button type="button" className="more" disabled={st.loading} onClick={() => load(st.items.length, open)}>Mostrar más</button>}
        </div>
      )}
    </div>
  )
}

// ── Empresa ─────────────────────────────────────────────────────────────────

function Company({ p, s, mode, setMode, tab, setTab, onAlert, onShowTenders }) {
  const k = p.kpis
  const c = p.contracts
  const tabs = [['resumen', 'Resumen'], ['competencia', 'Competencia'], ['licitaciones', `Licitaciones · ${nf(c.n_won + c.n_lost)}`]]
  const shown = tabs.some(([x]) => x === tab) ? tab : 'resumen'
  return (
    <>
      <Head kind="company" swap={<TwinSwap kind="company" s={s} />} kicker={p.is_ute ? 'Empresa · UTE' : publicBody(p, s) ? 'Empresa · Entidad pública' : 'Empresa'} name={p.name}
        facts={[<>NIF <b className="mono">{p.id}</b></>, p.aliases?.length > 0 && <>También como «{p.aliases.slice(0, 2).join('», «')}»</>,
          ...companyFacts(s)]}
        side={<HeadSide kind="company" id={p.id} alert="Avisarme cuando gane un contrato" onAlert={onAlert}
          onShowTenders={onShowTenders} searchTitle="Sus adjudicaciones en el buscador" />} />
      <Kpis mode={mode} setMode={setMode} items={[
        { label: 'Importe ganado', value: eurShort(k.awarded), title: `${Math.round(k.awarded).toLocaleString('es-ES')} €`, measure: 'eur' },
        { label: 'Contratos ganados', value: nf(k.won), measure: 'n' },
        k.took_part ? { label: 'Tasa de éxito', value: pct(k.won / k.took_part), title: `Ganó ${nf(k.won)} de los ${nf(k.took_part)} contratos en los que participó` } : null,
        { label: 'Órganos clientes', value: nf(k.authorities) },
      ]} />
      <Tabs items={tabs} value={shown} onChange={setTab} />
      <TabPanel tab={shown} order={tabs.map(([k]) => k)}>
        {shown === 'resumen' && <CompanySummary p={p} s={s} mode={mode} />}
        {shown === 'competencia' && <Competition id={p.id} />}
        {shown === 'licitaciones' && <CompanyTenders c={c} />}
      </TabPanel>
    </>
  )
}

const publicBody = (p, s) => !!(p.register?.invente || s?.register?.invente)

function CompanySummary({ p, s, mode }) {
  const cli = mode
  const colors = divisionColors(p.cpv.divisions)
  const first = shareOfTop(p.authorities, cli, 1, cli === 'eur' ? p.kpis.awarded : p.kpis.won)
  return (
    <div className="pf-body">
      <div className="pf-pair pf-pair-fill">
        <Card className="pf-authority" title={<>De quién depende <span className="muted">· {nf(p.n_authorities)} órganos</span></>}>
          {p.authorities.length ? <>
            {p.n_authorities > 1 && <p className="pf-why">Su primer cliente le da el <b>{pct(first)}</b> {cli === 'eur' ? 'del importe' : 'de los contratos'}.</p>}
            <div className="pf-scroll"><RankList rows={p.authorities} mode={cli} kind="authority" /></div>
          </> : <p className="muted small">Ningún contrato ganado en el grafo.</p>}
        </Card>
        <Card title="Qué vende">
          <p className="pf-why">
            Lo que gana, por código CPV: división en el centro, y hacia fuera grupo, clase y categoría. Pulsa un sector para abrirlo; el centro vuelve atrás.
            {p.bid_data && ' Al lado, cuántos de los contratos en los que participó en ese sector ganó.'}
          </p>
          <Sunburst data={p.cpv} mode={mode} colors={colors} totalLabel={(m) => (m === 'eur' ? 'ganados' : 'contratos')}
            note={p.bid_data ? (d) => (d.took_part ? `${pct(d.n / d.took_part)} éxito` : null) : null} />
        </Card>
      </div>
      {(p.encargos || publicBody(p, s)) && <Encargos e={p.encargos} mode={mode} />}
      <NearNet p={p} s={s} />
    </div>
  )
}

const RIVALS = [
  ['bids', 'Por ofertas', 'Lotes en los que ambas ofertaron (actas de adjudicación) y quién ganó.'],
  ['cpv', 'Por sectores', 'Empresas que ganan lotes con los mismos códigos CPV, aunque no hayan coincidido en un lote.'],
  ['similar', 'Por contratos parecidos', 'Quién gana licitaciones que se parecen, por su texto, a las últimas que ganó esta.'],
]

function Competition({ id }) {
  const [by, setBy] = useState('bids')
  const [st, setSt] = useState({ loading: true })
  useEffect(() => {
    const ctrl = new AbortController()
    setSt({ loading: true })
    const q = by === 'similar' ? getSimilarRivals(id, ctrl.signal) : getRivals(id, by, ctrl.signal)
    q.then((d) => setSt({ rows: d.rivals || [] })).catch((e) => e.name !== 'AbortError' && setSt({ error: e.message }))
    return () => ctrl.abort()
  }, [id, by])
  const why = RIVALS.find(([k]) => k === by)[2]
  const name = (r) => <a href={profileHref('company', r.id)}>{r.name}</a>
  const cols = {
    bids: [['Lotes juntos', (r) => nf(r.together)], ['Gana esta / el rival', (r) => `${nf(r.me_won)} / ${nf(r.they_won)}`]],
    cpv: [['CPV en común', (r) => nf(r.shared)], ['Lotes ganados en ellos', (r) => nf(r.lots)], ['Importe', (r) => eurShort(r.amount)]],
    similar: [['Contratos parecidos', (r) => nf(r.contracts)], ['Parecido medio', (r) => pct(r.similarity)],
      ['Ejemplo', (r) => (r.example_id ? <a href={licitacionHref({ _id: r.example_id })}>{r.example}</a> : r.example)]],
  }[by]
  return (
    <Card className="pf-company">
      <div className="pf-listhead">
        <Seg label="Competencia" value={by} onChange={setBy} items={RIVALS.map(([k, l]) => [k, l])} />
      </div>
      <p className="pf-why">{why}</p>
      {st.loading && <Loading />}
      {st.error && <ErrorNote>{st.error}</ErrorNote>}
      {st.rows && (st.rows.length ? (
        <div className="pf-scroll pf-scroll-tall">
          <table className="pf-table">
            <thead><tr><th scope="col">Rival</th>{cols.map(([h]) => <th key={h} scope="col">{h}</th>)}</tr></thead>
            <tbody>{st.rows.map((r) => <tr key={r.id}><th scope="row">{name(r)}</th>{cols.map(([h, f]) => <td key={h}>{f(r)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : <p className="muted small">{by === 'bids' ? 'No hay actas con otras ofertas en sus lotes.' : 'Ninguna encontrada.'}</p>)}
    </Card>
  )
}

function CompanyTenders({ c }) {
  const [which, setWhich] = useState('won')
  const rows = c[which]
  const total = which === 'won' ? c.n_won : c.n_lost
  return (
    <div className="lv">
      <div className="pf-listhead">
        <Seg label="Licitaciones" value={which} onChange={setWhich} items={[['won', `Ganadas · ${nf(c.n_won)}`], ['lost', `Sin ganar · ${nf(c.n_lost)}`]]} />
        {rows.length < total && <span className="muted small">Las {nf(rows.length)} más recientes</span>}
      </div>
      {rows.length ? (
        <ul className="pf-contracts">
          {rows.map((x) => (
            <li key={x.id}>
              <a className="pf-ct-title" href={licitacionHref({ syndication_id: x.id })}>{x.title || x.id}</a>
              <span className="muted small">
                {x.authority_id ? <a href={profileHref('authority', x.authority_id)}>{x.authority_name || x.authority_id}</a> : null}
                {x.date && <> · {dmy(x.date)}</>}
                {x.eur ? <> · <b>{fmtValue('eur', x.eur)}</b></> : null}
              </span>
            </li>
          ))}
        </ul>
      ) : <p className="empty">{which === 'won' ? 'Ninguna ganada en el grafo.' : 'Ninguna oferta sin ganar en las actas.'}</p>}
    </div>
  )
}
