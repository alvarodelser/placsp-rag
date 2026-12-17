// search-ui/src/components/tender/ui.jsx — the small pieces a tender is drawn with, the same in the
// document pilot and on the licitación page: loading and errors, cards, label/value facts, tabs, the
// segmented control, links out, the timeline, requirement groups, a document card and a list item.
// Styles in ./tender.css, under .pilot or .tsheet.
import { useLayoutEffect, useRef, useState } from 'react'
import { LoaderCircle, ArrowUpRight } from '../../icons.js'

export function Loading({ size = 22 }) {
  return <div className="loading-state"><LoaderCircle size={size} className="spinner" /></div>
}

export function ErrorNote({ children }) {
  return <div className="err">{children}</div>
}

// A panel of content: a heading, something on its right (a count, a switch), the body.
export function Card({ title, aside, className = '', children }) {
  return (
    <section className={`tv-card ${className}`}>
      {(title || aside) && <div className="tv-card-head"><h3>{title}</h3>{aside}</div>}
      {children}
    </section>
  )
}

// Label / value rows; rows without a value are left out. `rows`: [label, value].
export function Facts({ rows }) {
  const xs = rows.filter(([, v]) => v != null && v !== '' && v !== false)
  if (!xs.length) return null
  return <dl className="tv-facts">{xs.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
}

// Underlined tabs: `items` is [key, label]; anything after them (a link out) goes in `extra`.
export function Tabs({ items, value, onChange, extra, className = '' }) {
  // The underline is one bar that slides to the tab picked (springy, see .tabs-ink in tender.css).
  const nav = useRef(null)
  const [ink, setInk] = useState(null)
  useLayoutEffect(() => {
    const on = nav.current?.querySelector('button.on')
    const place = () => on && setInk({ left: on.offsetLeft, width: on.offsetWidth })
    place()
    if (!on || typeof ResizeObserver !== 'function') return undefined
    const ro = new ResizeObserver(place)
    ro.observe(nav.current)
    return () => ro.disconnect()
  }, [value, items.length])
  return (
    <nav ref={nav} className={`tabs ${className}`} role="tablist">
      {items.map(([k, label]) => (
        <button key={k} type="button" role="tab" aria-selected={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>{label}</button>
      ))}
      {extra && <span className="tabs-extra">{extra}</span>}
      {ink && <i className="tabs-ink" aria-hidden="true" style={{ transform: `translateX(${ink.left}px)`, width: ink.width }} />}
    </nav>
  )
}

// What a tab shows: it slides in from the side of the tab picked, over the one before. `order` is the tabs' keys.
export function TabPanel({ tab, order, children }) {
  const prev = useRef(tab)
  const dir = order.indexOf(tab) < order.indexOf(prev.current) ? 'from-left' : 'from-right'
  const shownDir = useRef(null)
  if (prev.current !== tab) { shownDir.current = dir; prev.current = tab }
  return <div key={tab} role="tabpanel" className={`tab-panel ${shownDir.current || ''}`}>{children}</div>
}

// Pick one of a few: `items` is [key, label, title?].
export function Seg({ items, value, onChange, label }) {
  return (
    <nav className="seg" role="radiogroup" aria-label={label}>
      {items.map(([k, l, title]) => (
        <button key={String(k)} type="button" role="radio" aria-checked={value === k} className={value === k ? 'on' : ''}
          title={title || undefined} onClick={() => onChange(k)}>{l}</button>
      ))}
    </nav>
  )
}

// A link out (the Plataforma, an original): always with the same arrow.
export function ExtLink({ href, children, className = '' }) {
  if (!href) return null
  return <a className={`ext ${className}`} href={href} target="_blank" rel="noreferrer">{children} <ArrowUpRight size={13} className="ico" /></a>
}

// Dated events, oldest first: `items` is [{date, children}] with the date already written.
export function Timeline({ items }) {
  return (
    <ol className="timeline">
      {items.map((e, i) => <li key={i}><time>{e.date || '—'}</time>{e.children}</li>)}
    </ol>
  )
}

// Requirements under a heading, grouped by kind: `groups` is [kind, [node]].
export function ReqGroups({ title, groups }) {
  const gs = groups.filter(([, xs]) => xs.length)
  if (!gs.length) return null
  return (
    <>
      {title && <h4>{title}</h4>}
      {gs.map(([type, xs]) => (
        <div key={type} className="req-group">
          <div className="req-type">{type} <span className="muted">· {xs.length}</span></div>
          <ul className="plain">{xs.map((x, i) => <li key={i}>{x}</li>)}</ul>
        </div>
      ))}
    </>
  )
}

// A document as one card: its number, a line of tags and dates, its name, a summary, its links.
// Anywhere on the card opens it (`onOpen`); links and buttons inside keep their own action. `on`: the
// one shown beside the list.
export function DocCard({ seq, meta, title, summary, links, onOpen, on = false }) {
  return (
    <li className={`tv-card doc${onOpen ? ' is-link' : ''}${on ? ' on' : ''}`} tabIndex={onOpen ? 0 : undefined} aria-current={on || undefined}
      onClick={onOpen ? (e) => { if (!e.target.closest('a, button')) onOpen() } : undefined}
      onKeyDown={onOpen ? (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onOpen() } : undefined}>
      <div className="doc-seq">{seq}</div>
      <div className="doc-main">
        {meta && <div className="doc-meta">{meta}</div>}
        <div className="doc-title">{title}</div>
        {summary && <p className="doc-sum">{summary}</p>}
        {links && <div className="doc-links">{links}</div>}
      </div>
    </li>
  )
}

// A tender in a list, as a card to open: a top line (tags, date, state), its name, lines under it.
// A link with `href`, a button with `onClick`.
export function TenderItem({ href, onClick, on, top, name, nameTitle, sub, children }) {
  const body = (
    <>
      {top && <span className="pitem-top">{top}</span>}
      <span className="pitem-name" title={nameTitle || undefined}>{name}</span>
      {(sub || []).filter(Boolean).map((x, i) => <span key={i} className="pitem-sub">{x}</span>)}
      {children}
    </>
  )
  return href
    ? <a className={`pitem${on ? ' on' : ''}`} href={href}>{body}</a>
    : <button type="button" className={`pitem${on ? ' on' : ''}`} onClick={onClick}>{body}</button>
}
