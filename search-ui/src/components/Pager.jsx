// Pages of search results: numbered when the total is known, Anterior / Siguiente otherwise.
import { useEffect, useRef } from 'react'
import { ChevronLeft, ChevronRight } from '../icons.js'

// How long the pointer rests on a page before it is fetched ahead: a sweep across the numbers asks for none.
const HOVER_INTENT_MS = 80

/** The page numbers to show around the current one, with null for a gap: 1 … 4 5 6 … 20. */
export function pageList(page, last) {
  const want = new Set([1, last, page - 1, page, page + 1].filter((p) => p >= 1 && p <= last))
  if (page <= 3) [2, 3, 4].forEach((p) => p <= last && want.add(p))
  if (page >= last - 2) [last - 3, last - 2, last - 1].forEach((p) => p >= 1 && want.add(p))
  const sorted = [...want].sort((a, b) => a - b)
  const out = []
  sorted.forEach((p, i) => {
    if (i && p - sorted[i - 1] > 1) out.push(null)
    out.push(p)
  })
  return out
}

/**
 * page: 1-based current page. last: the last page when known, else null. hasNext: whether a
 * next page exists (used when last is unknown, or to show "…" past the known pages).
 * onPreview(p): the reader is about to go to page p (pointer resting on it, or focus): fetch it ahead.
 */
export default function Pager({ page, last, hasNext, onPage, onPreview, busy = false }) {
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  if (page === 1 && !hasNext && (last == null || last <= 1)) return null
  const ahead = (p) => onPreview ? {
    onPointerEnter: () => { clearTimeout(timer.current); timer.current = setTimeout(() => onPreview(p), HOVER_INTENT_MS) },
    onPointerLeave: () => clearTimeout(timer.current),
    onFocus: () => onPreview(p),
  } : {}
  const known = last != null
  const pages = known ? pageList(page, last) : []
  return (
    <nav className="pager" aria-label="Páginas de resultados">
      <button type="button" className="pager-step" disabled={busy || page <= 1}
        {...(page > 1 ? ahead(page - 1) : {})} onClick={() => onPage(page - 1)}>
        <ChevronLeft size={16} /> Anterior
      </button>
      <span className="pager-pages">
        {known ? pages.map((p, i) => (p == null
          ? <span key={`gap${i}`} className="pager-gap">…</span>
          : <button type="button" key={p} className={`pager-num${p === page ? ' on' : ''}`}
              aria-current={p === page ? 'page' : undefined} disabled={busy}
              {...(p !== page ? ahead(p) : {})}
              onClick={() => p !== page && onPage(p)}>{p}</button>))
          : <span className="pager-here">Página {page}</span>}
        {known && hasNext && page >= last && <span className="pager-gap">…</span>}
      </span>
      <button type="button" className="pager-step" disabled={busy || !hasNext}
        {...(hasNext ? ahead(page + 1) : {})} onClick={() => onPage(page + 1)}>
        Siguiente <ChevronRight size={16} />
      </button>
    </nav>
  )
}
