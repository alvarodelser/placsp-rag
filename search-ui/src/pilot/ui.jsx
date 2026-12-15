// search-ui/src/pilot/ui.jsx — the pilot's small pieces: a tender's state, where a passage comes from.
// Loading, errors, tabs and links out are the shared tender pieces (../components/tender/ui.jsx).
import { tenderState, roleEs } from './labels.js'
export { ErrorNote, ExtLink, Loading, Tabs } from '../components/tender/ui.jsx'

// A tender's state as a coloured dot and a word; the feed's raw status on hover.
export function StatusBadge({ t, label }) {
  const s = label ? { cls: 'st-done', es: label } : tenderState(t)
  if (!s) return null
  return <span className={`status ${s.cls}`} title={t?.status || undefined}>{s.es}</span>
}

// Where a passage comes from — its document's role, number and page — drawn the same wherever a
// source is named: hover cards, the provenance window, the answer's citations, the panels.
export function SourceRef({ role, seq, page, pageTo, num, className = '', title }) {
  const pages = page ? `pág. ${page}${pageTo && pageTo !== page ? `–${pageTo}` : ''}` : null
  return (
    <span className={`src ${className}`} title={title}>
      {num != null && <span className="src-num">{num}</span>}
      <b>{role ? roleEs(role) : 'PLACSP'}</b>
      {seq != null && <span>doc {seq}</span>}
      {pages && <span>{pages}</span>}
    </span>
  )
}
// The same as a string, for places only text can go (a frame's tag drawn by CSS).
export const sourceText = (role, seq, page) =>
  [roleEs(role), seq != null ? `doc ${seq}` : null, page ? `pág. ${page}` : null].filter(Boolean).join(' · ')
