// search-ui/src/components/profile/structure.jsx — what the public registers (DIR3, INVENTE) add to the
// profile pages, from /api/graph/structure (search-api/structure_shape.py), plus the small network around
// the page's node:
//   Crumbs        an órgano's chain of units, root first; those that are órganos in the graph link to them
//   Dependencias  an órgano's tab: whom it depends on, who depends on it, the empresa it also is
//   PublicEntity  an empresa that is a public body: its INVENTE type, the órgano it also is, its NIF twins
//   Encargos      of what such an empresa wins, the encargos a medios propios, by administration
//   NearNet       «Red cercana»: a read-only Red canvas with the nearest órganos and empresas
// The registers are optional: with no answer (404, or nothing registered) each piece draws nothing.
import { useEffect, useMemo, useState } from 'react'
import GraphCanvas from '../../red/GraphCanvas.jsx'
import { nodeId } from '../../red/model.js'
import '../../red/red.css'
import { Network } from '../../icons.js'
import { Card, Seg } from '../tender/ui.jsx'
import { MODES, RankList, ShareRows, eurShort, fmtValue, nf, pct } from './charts.jsx'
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
    s.same_entity?.length > 0 && <>También gana contratos como {s.same_entity.slice(0, 2).map((c, i) => (
      <span key={c.nif}>{i > 0 && ', '}<a href={profileHref('company', c.nif)}>{c.name}</a></span>))}</>,
  ]
}

/** The head's facts for an empresa that is a public body, or has its NIF written other ways. */
export function companyFacts(s) {
  if (!s) return []
  const reg = s.register || {}
  return [
    reg.invente && <span className="pf-pub">Entidad pública{reg.invente_type ? ` · ${reg.invente_type}` : ''}</span>,
    s.same_entity?.length > 0 && <>También compra como {s.same_entity.slice(0, 2).map((a, i) => (
      <span key={a.id}>{i > 0 && ', '}<a href={profileHref('authority', a.id)}>{a.name}</a></span>))}</>,
    s.same_nif?.length > 0 && <>Mismo NIF escrito de otra forma: {s.same_nif.slice(0, 3).map((t, i) => (
      <span key={t.nif}>{i > 0 && ', '}<a href={profileHref('company', t.nif)} className="mono">{t.nif}</a></span>))}</>,
  ]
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
              <p className="pf-why">Por contratos adjudicados en el grafo. «Con sus dependientes», arriba, suma los suyos a los de este órgano.</p>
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
export function Encargos({ e }) {
  const [mode, setMode] = useState('eur')
  if (!e) {
    return (
      <Card className="pf-company" title="Encargos a medios propios">
        <p className="muted small">Ninguno en el grafo: lo que gana, lo gana compitiendo en licitaciones.</p>
      </Card>
    )
  }
  const share = mode === 'eur' ? e.share_eur : e.share_n
  return (
    <Card className="pf-company" title={<>Encargos a medios propios <span className="muted">· {nf(e.n)}</span></>}
      aside={<Seg label="Encargos" value={mode} onChange={setMode} items={MODES} />}>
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

const TOP = { children: 6, companies: 5, authorities: 5, rivals: 3 }

/**
 * The network around the page's node, in the Red's shape ({center, nodes, edges} and the dial's order).
 * Órgano: whom it depends on, its main dependents, its top empresas (DEALT, by importe), the empresa it also
 * is. Empresa: its top órganos, the órgano it also is, its NIF twins, its first rivals by shared lots.
 */
export function nearGraph(kind, p, s, rivals) {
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
  const center = node(kind, p.id, p.name)
  if (kind === 'authority') {
    const parents = s?.parents?.length ? s.parents : (s?.ancestors || []).filter((a) => a.id && a.id !== p.id).slice(-1)
    for (const a of parents) link(center, node('authority', a.id, a.name), 'PART_OF')
    for (const c of (s?.children || []).slice(0, TOP.children)) link(node('authority', c.id, c.name), center, 'PART_OF')
    for (const c of (s?.same_entity || []).slice(0, 2)) link(node('company', c.nif, c.name), center, 'SAME_ENTITY_AS')
    for (const c of p.companies.slice(0, TOP.companies)) link(center, node('company', c.id, c.name), 'DEALT', { contracts: c.n, won: c.n })
  } else {
    for (const a of (s?.same_entity || []).slice(0, 2)) link(center, node('authority', a.id, a.name), 'SAME_ENTITY_AS')
    for (const t of (s?.same_nif || []).slice(0, 3)) link(center, node('company', t.nif, t.name), 'SAME_NIF_AS')
    for (const a of p.authorities.slice(0, TOP.authorities)) link(node('authority', a.id, a.name), center, 'DEALT', { contracts: a.n, won: a.n })
    for (const r of (rivals || []).slice(0, TOP.rivals)) link(center, node('company', r.id, r.name), 'RIVAL')
  }
  return { graph: { center, nodes: [...nodes.values()], edges }, layout: { center, items } }
}

/** «Red cercana»: the canvas, read-only; a node opens its own page, the link the full Red. */
export function NearNet({ kind, p, s }) {
  const [rivals, setRivals] = useState(null)
  const [sel, setSel] = useState(null)   // arrows go through the nodes; a click or Enter opens one's page
  useEffect(() => {
    if (kind !== 'company') return undefined
    const ctrl = new AbortController()
    getRivals(p.id, 'bids', ctrl.signal).then((d) => setRivals(d.rivals || [])).catch(() => setRivals([]))
    return () => ctrl.abort()
  }, [kind, p.id])
  const { graph, layout } = useMemo(() => nearGraph(kind, p, s, rivals), [kind, p, s, rivals])
  if (graph.nodes.length < 2) return null
  const open = (n) => { if (n.kind === 'authority' || n.kind === 'company') window.location.hash = profileHref(n.kind, n.key) }
  return (
    <Card className="pf-near" title="Red cercana"
      aside={<a href={`#/red/${kind}/${encodeURIComponent(p.id)}?view=structure`}><Network size={15} aria-hidden="true" /> Abrir en la red</a>}>
      <p className="pf-why">
        {kind === 'authority'
          ? 'De quién depende, quién depende de él y sus principales adjudicatarias. Pulsa un nodo para abrir su ficha.'
          : 'Sus principales órganos clientes, sus rivales más frecuentes en los mismos lotes y, si es una entidad pública, el órgano que también es. Pulsa un nodo para abrir su ficha.'}
      </p>
      <GraphCanvas graph={graph} layout={layout} height={340} selected={sel} onSelect={setSel} onOpen={open}
        label={`Red cercana de ${p.name}`} />
    </Card>
  )
}
