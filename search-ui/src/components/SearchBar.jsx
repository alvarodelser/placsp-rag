import { useEffect, useState } from 'react'
import { Search, X } from '../icons.js'

/**
 * The contract search bar, in the document pilot's style: one box, the input borderless inside,
 * the action on the right. Whatever is passed as children sits to the right of the bar.
 * Organisations are not searched here: they are filters (Filtros › Órgano de contratación).
 */
export default function SearchBar({ value, onSearch, busy, children }) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  return (
    <div className="ss">
      <div className="ss-row">
        <form className="ss-bar" onSubmit={(e) => { e.preventDefault(); onSearch(text) }}>
          <Search size={16} className="ss-icon" aria-hidden="true" />
          <input type="search" value={text} onChange={(e) => setText(e.target.value)} aria-label="Buscar contratos" autoFocus
            placeholder="Buscar contratos: «servicios de limpieza», «mantenimiento de ascensores»… (o deja vacío y filtra)" />
          {text && (
            <button type="button" className="ss-x" aria-label="Borrar"
              onClick={() => { setText(''); onSearch('') }}><X size={16} /></button>
          )}
          <button type="submit" className="ss-go" disabled={busy}>Buscar</button>
        </form>
        {children}
      </div>
    </div>
  )
}
