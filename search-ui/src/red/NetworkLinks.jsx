// search-ui/src/red/NetworkLinks.jsx — a search result's ways into the contracting network: the contract
// itself (only once awarded: the graph holds awarded contracts), its authority and its winner.
import { Network } from '../icons.js'
import { redHref } from './model.js'
import './red.css'

const nif = (s) => (s ? s.replace(/[\s.-]/g, '').toUpperCase() : null)   // as the graph spells it (graph_ops.normalize_nif)

export default function NetworkLinks({ r }) {
  const awarded = !!(r.adjudicatario_nif || r.adjudicatario || r.award_date)
  const links = [
    awarded && r.syndication_id && ['contract', r.syndication_id, 'Contrato', 'la red de este contrato: sus lotes, la adjudicataria y los licitadores'],
    r.contracting_authority_id && ['authority', r.contracting_authority_id, 'Órgano', `la red de ${r.contracting_authority || 'el órgano de contratación'}`],
    nif(r.adjudicatario_nif) && ['company', nif(r.adjudicatario_nif), 'Adjudicataria', `la red de ${r.adjudicatario || 'la empresa adjudicataria'}`],
  ].filter(Boolean)
  if (!links.length) return null
  return (
    <div className="netlinks">
      <span className="netlinks-label"><Network size={14} aria-hidden="true" /> Ver red:</span>
      {links.map(([kind, id, text, what]) => (
        <a key={kind} href={redHref(kind, id)} className={`netlink k-${kind}`} aria-label={`Ver ${what}`}>
          <i className={`kind-mark k-${kind}`} aria-hidden="true" />{text}
        </a>
      ))}
    </div>
  )
}
