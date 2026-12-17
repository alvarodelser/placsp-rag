// search-ui/src/components/profile/structure.jsx — what the public registers (DIR3, INVENTE) add to the
// profile pages, from /api/graph/structure (search-api/structure_shape.py), plus the small network around
// the page's node:
//   Crumbs        an órgano's chain of units, root first; those that are órganos in the graph link to them
//   OrgTree       «Jerarquía», beside an órgano's KPIs: the órgano it depends on, it, its dependents, as a
//                 tree; its switch sums the dependents into the page's figures
//   Dependencias  an órgano's tab: whom it depends on, who depends on it, the empresa it also is
//   PublicEntity  an empresa that is a public body: its INVENTE type, the órgano it also is, its NIF twins
//   Encargos      of what such an empresa wins, the encargos a medios propios, by administration
//   NearNet       an empresa's «Red cercana»: a read-only Red canvas with the nearest órganos and empresas
// The registers are optional: with no answer (404, or nothing registered) each piece draws nothing.
import { useEffect, useMemo, useState } from 'react'
import GraphCanvas from '../../red/GraphCanvas.jsx'
import Legend from '../../red/Legend.jsx'
import { nodeId } from '../../red/model.js'
import '../../red/red.css'
import { ArrowLeftRight, Waypoints } from '../../icons.js'
import { Card } from '../tender/ui.jsx'
import { RankList, ShareRows, eurShort, fmtValue, nf, pct } from './charts.jsx'
import { getRivals, getStructure } from './profileApi.js'
import { profileHref } from './route.js'

/** The registers' answer for the page, or null (none, or not yet). */
export function useStructure(kind, id) {
  const [s, setS] = useState(null)
  useEffect(() => {
    const ctrl = new AbortController()
    setS(null)
    getStructure(kind, id, ctrl.signal).then(setS).catch(() => {})
    return () => ctrl.abort()
  }, [kind, id])
  return s
}

const LEVEL = (reg) => [reg?.entity_type, reg?.level != null && `nivel ${reg.level}`].filter(Boolean).join(' · ')

/** An órgano's DIR3 chain above it, root first: «Junta de Andalucía › Consejería de Salud › …». */
export function Crumbs({ s }) {
  const up = (s?.ancestors || []).filter((a) => a.dir3 !== s?.register?.dir3)
  if (!up.length) return null
  return (
    <nav className="pf-crumbs" aria-label="Dentro de">
      <ol>
        {up.map((a) => (
          <li key={a.dir3}>
            {a.id && a.id !== s.id ? <a href={profileHref('authority', a.id)}>{a.name || a.dir3}</a> : <span>{a.name || a.dir3}</span>}
          </li>
        ))}
      </ol>
    </nav>
  )
}

/** The head's facts the registers add to an órgano: its type, the empresa it also is. */
export function authorityFacts(s) {
  if (!s) return []
  const reg = s.register || {}
  return [
    LEVEL(reg) && <>DIR3 <b className="mono">{reg.dir3}</b> · {LEVEL(reg)}</>,
  ]
}

/** The head's facts for an empresa that is a public body, or has its NIF written other ways. */
export function companyFacts(s) {
  if (!s) return []
  const reg = s.register || {}
  return [
    reg.invente && <span className="pf-pub">Entidad pública{reg.invente_type ? ` · ${reg.invente_type}` : ''}</span>,
    s.same_nif?.length > 0 && <>Mismo NIF escrito de otra forma: {s.same_nif.slice(0, 3).map((t, i) => (
      <span key={t.nif}>{i > 0 && ', '}<a href={profileHref('company', t.nif)} className="mono">{t.nif}</a></span>))}</>,
  ]
}

/** The head's swap to the other side of a public body: «Ver como empresa» on an órgano, «Ver como órgano»
 * on an empresa (SAME_ENTITY_AS), one link each, in the other side's colour. */
export function TwinSwap({ kind, s }) {
  const twins = (s?.same_entity || []).slice(0, 3)
  if (!twins.length) return null
  const other = kind === 'authority' ? 'company' : 'authority'
  return (
    <div className="pf-twins">
      {twins.map((t) => {
        const id = other === 'company' ? t.nif : t.id
        return (
          <a key={id} className={`pf-twin pf-twin-${other}`} href={profileHref(other, id)}>
            <ArrowLeftRight size={16} aria-hidden="true" />
            <b>{other === 'company' ? 'Ver como empresa' : 'Ver como órgano'}</b>
            <span>{t.name}</span>
            <em>{other === 'company' ? 'La misma entidad también gana contratos' : 'La misma entidad también compra'}</em>
          </a>
        )
      })}
    </div>
  )
}

const TREE_KIDS = 5

/**
 * «Jerarquía»: where an órgano sits, as a small tree — the órgano it depends on, then it, then its first
 * dependents by contracts (the rest in the Dependencias tab, `onMore`). Its switch (`tree`, `onTree`) sums
 * the dependents into the page's figures, and the branch it sums is boxed. Nothing when it has neither.
 */
export function OrgTree({ id, name, s, tree, busy, onTree, onMore }) {
  const parent = (s?.parents?.length ? s.parents : (s?.ancestors || []).filter((a) => a.id && a.id !== id).slice(-1))[0]
  const total = s?.children_total || 0
  if (!parent && !total) return null
  const kids = (s.children || []).slice(0, TREE_KIDS)
  const rest = total - kids.length
  const self = (
    <li className={`pf-tn pf-tn-self${tree ? ' sum' : ''}`}>
      <div className="pf-tn-row"><i aria-hidden="true" /><b title={name}>{name}</b><small>este órgano</small></div>
      {total > 0 && (
        <ul aria-label="Dependen de él">
          {kids.map((c) => (
            <li key={c.id} className="pf-tn">
              <div className="pf-tn-row"><i aria-hidden="true" /><a href={profileHref('authority', c.id)} title={c.name}>{c.name || c.id}</a>
                {c.contracts > 0 && <small title="Contratos adjudicados">{nf(c.contracts)}</small>}</div>
            </li>
          ))}
          {rest > 0 && <li className="pf-tn pf-tn-more"><div className="pf-tn-row"><i aria-hidden="true" />
            <button type="button" className="linkish" onClick={onMore}>y {nf(rest)} más</button></div></li>}
        </ul>
      )}
    </li>
  )
  return (
    <section className="tv-card pf-tree" aria-label="Jerarquía">
      <div className="pf-tree-head">
        <h3>Jerarquía</h3>
        <a href={`#/red/authority/${encodeURIComponent(id)}?view=structure`}><Waypoints size={14} aria-hidden="true" /> Ver en la red</a>
      </div>
      <ul className="pf-tree-root">
        {parent ? (
          <li className="pf-tn pf-tn-up">
            <div className="pf-tn-row"><i aria-hidden="true" />{parent.id
              ? <a href={profileHref('authority', parent.id)} title={parent.name}>{parent.name || parent.id}</a>
              : <span>{parent.name}</span>}</div>
            <ul>{self}</ul>
          </li>
        ) : self}
      </ul>
      {total > 0 && (
        <label className="pf-tree-sum">
          <input type="checkbox" role="switch" className="switch sm" checked={tree} disabled={busy} onChange={(e) => onTree(e.target.checked)} />
          <span>Sumar {total === 1 ? 'su dependiente' : `sus ${nf(total)} dependientes`} a las cifras</span>
        </label>
      )}
    </section>
  )
}

/** How many órganos the Dependencias tab lists, 0 when it has nothing to show. */
export const dependsCount = (s) => (s ? (s.parents?.length || 0) + (s.children_total || 0) : 0)

/** An órgano's tab: whom it depends on and who depends on it, by contracts. */
export function Dependencias({ s }) {
  const rows = (xs) => xs.map((x) => ({ id: x.id, name: x.name || x.id, n: x.contracts || 0, eur: 0 }))
  return (
    <div className="pf-body">
      <div className="pf-pair">
        <Card className="pf-authority" title="Depende de">
          {s.parents?.length
            ? <RankList rows={rows(s.parents)} mode="n" kind="authority" />
            : <p className="muted small">De ningún otro órgano que compre en la Plataforma{s.register?.root_name ? `: es la cabeza de ${s.register.root_name}` : ''}.</p>}
        </Card>
        <Card className="pf-authority" title={<>Dependen de él <span className="muted">· {nf(s.children_total)} órganos</span></>}>
          {s.children?.length
            ? <>
              <p className="pf-why">Por contratos adjudicados en el grafo. «Sumar sus dependientes», en Jerarquía, suma los suyos a los de este órgano.</p>
              <div className="pf-scroll"><RankList rows={rows(s.children)} mode="n" kind="authority" /></div>
              {s.children_total > s.children.length && <p className="muted small">Y {nf(s.children_total - s.children.length)} más.</p>}
            </>
            : <p className="muted small">Ninguno.</p>}
        </Card>
      </div>
      <p className="muted small">Según el Directorio Común de unidades (DIR3) y el inventario de entes del sector público (INVENTE).</p>
    </div>
  )
}

/** Of what a public body wins, the encargos a medios propios, by administration. `e`: profile.encargos. */
export function Encargos({ e, mode }) {
  if (!e) {
    return (
      <Card className="pf-company" title="Encargos a medios propios">
        <p className="muted small">Ninguno en el grafo: lo que gana, lo gana compitiendo en licitaciones.</p>
      </Card>
    )
  }
  const share = mode === 'eur' ? e.share_eur : e.share_n
  return (
    <Card className="pf-company" title={<>Encargos a medios propios <span className="muted">· {nf(e.n)}</span></>}>
      <p className="pf-why">
        El <b>{pct(share)}</b> {mode === 'eur' ? `del importe que gana (${eurShort(e.eur)})` : 'de sus contratos ganados'} son encargos
        de la administración de la que depende, sin licitación. Por administración:
      </p>
      <ShareRows rows={e.by_admin.map((a) => ({ key: a.name, label: a.name, share: mode === 'eur' ? a.share_eur : a.share_n,
        title: `${nf(a.n)} encargos · ${fmtValue('eur', a.eur)}` }))} />
    </Card>
  )
}

// ── Red cercana ─────────────────────────────────────────────────────────────

const TOP = { authorities: 5, rivals: 3 }

/**
 * The network around an empresa, in the Red's shape ({center, nodes, edges} and the dial's order): its top
 * órganos, the órgano it also is, its NIF twins, its first rivals by shared lots. (An órgano shows its
 * hierarchy instead: OrgTree.)
 */
export function nearGraph(p, s, rivals) {
  const nodes = new Map()
  const edges = []
  const items = []
  const node = (k, key, name, extra = {}) => {
    const id = nodeId(k, key)
    if (!nodes.has(id)) nodes.set(id, { id, kind: k, key, name: name || key, ...extra })
    return id
  }
  const link = (src, dst, rel, extra = {}) => {
    edges.push({ src, dst, rel, ...extra })
    for (const x of [src, dst]) if (x !== center && !items.includes(x)) items.push(x)
  }
  const center = node('company', p.id, p.name, { public: !!(s?.same_entity?.length || s?.register?.invente) || undefined })
  for (const a of (s?.same_entity || []).slice(0, 2)) link(center, node('authority', a.id, a.name, { public: true }), 'SAME_ENTITY_AS')
  for (const t of (s?.same_nif || []).slice(0, 3)) link(center, node('company', t.nif, t.name), 'SAME_NIF_AS')
  for (const a of p.authorities.slice(0, TOP.authorities)) link(node('authority', a.id, a.name), center, 'DEALT', { contracts: a.n, won: a.n })
  for (const r of (rivals || []).slice(0, TOP.rivals)) link(center, node('company', r.id, r.name), 'RIVAL')
  return { graph: { center, nodes: [...nodes.values()], edges }, layout: { center, items } }
}

/** «Red cercana»: the canvas, read-only; a node opens its own page, the link the full Red. */
const kindCounts = (g) => g.nodes.reduce((c, n) => { c[n.kind] = (c[n.kind] || 0) + 1; if (n.public) c.public = (c.public || 0) + 1; return c }, {})

export function NearNet({ p, s }) {
  const [rivals, setRivals] = useState(null)
  const [sel, setSel] = useState(null)   // arrows go through the nodes; a click or Enter opens one's page
  useEffect(() => {
    const ctrl = new AbortController()
    getRivals(p.id, 'bids', ctrl.signal).then((d) => setRivals(d.rivals || [])).catch(() => setRivals([]))
    return () => ctrl.abort()
  }, [p.id])
  const { graph, layout } = useMemo(() => nearGraph(p, s, rivals), [p, s, rivals])
  if (graph.nodes.length < 2) return null
  const open = (n) => { if (n.kind === 'authority' || n.kind === 'company') window.location.hash = profileHref(n.kind, n.key) }
  return (
    <Card className="pf-near" title="Red cercana"
      aside={<a href={`#/red/company/${encodeURIComponent(p.id)}?view=structure`}><Waypoints size={15} aria-hidden="true" /> Abrir en la red</a>}>
      <p className="pf-why">
        Sus principales órganos clientes, sus rivales más frecuentes en los mismos lotes y, si es una entidad pública, el órgano que también es. Pulsa un nodo para abrir su ficha.
      </p>
      <GraphCanvas graph={graph} layout={layout} height={340} selected={sel} onSelect={setSel} onOpen={open} view="orgs"
        label={`Red cercana de ${p.name}`}>
        <Legend view="orgs" compact counts={kindCounts(graph)} />
      </GraphCanvas>
    </Card>
  )
}
