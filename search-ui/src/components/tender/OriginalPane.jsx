// search-ui/src/components/tender/OriginalPane.jsx — the original where it was published (PLACSP), in a
// frame: we keep no copy. A PDF opens at `page` (the browser's viewer reads #page=N); a notice shows
// as published; other formats (.doc, .docx, .zip…) can only be downloaded from there, and a file that
// came inside an archive (`archive`) only as that archive. A format we do not know (no `ext`: the
// platform's links have none, and many documents no file name) is tried in the frame: nearly all of
// them are PDFs. The pilot's documents and the licitación page's.
import { ArrowUpRight } from '../../icons.js'

const FRAMED = new Set(['pdf', 'html', 'htm', 'txt', 'png', 'jpg', 'jpeg'])

export default function OriginalPane({ url, ext, page, title, archive = false }) {
  const kind = (ext || '').toLowerCase()
  if (!url) return <div className="op-empty"><p>Este documento no tiene enlace al original.</p></div>
  if (archive) {
    return (
      <div className="op-empty">
        <p>Este documento venía dentro de un archivo comprimido publicado en la Plataforma.</p>
        <a href={url} target="_blank" rel="noreferrer">Descargar el archivo <ArrowUpRight size={13} className="ico" /></a>
      </div>
    )
  }
  if (kind && !FRAMED.has(kind)) {
    return (
      <div className="op-empty">
        <p>Un documento <b>.{kind || '?'}</b> no se puede mostrar en el navegador.</p>
        <a href={url} target="_blank" rel="noreferrer">Descargarlo de la Plataforma <ArrowUpRight size={13} className="ico" /></a>
      </div>
    )
  }
  // Keyed by page: a new #page on the same URL does not move an already open PDF viewer.
  return <iframe key={page || 1} className="op-frame" title={title || 'Documento original'}
    src={kind === 'pdf' && page ? `${url}#page=${page}` : url} />
}

/** A document's format from its file name, else from its address: 'pdf', 'docx'…, or '' when neither says. */
export function extOf(...names) {
  for (const n of names) {
    const m = /\.([a-z0-9]{2,5})$/i.exec(String(n || '').split(/[?#]/)[0].trim())
    if (m && !/^\d+$/.test(m[1])) return m[1].toLowerCase()
  }
  return ''
}
