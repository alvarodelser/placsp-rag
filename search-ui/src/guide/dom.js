// search-ui/src/guide/dom.js — how the guide finds and drives what it points at. Tutorials name
// their targets with CSS selectors (or a function), never with refs: the guide stays out of the components
// it explains, which only need stable class names.

/** Shown on screen: laid out, not hidden by `hidden`/display:none, with some size. */
export function visible(el) {
  if (!el || !el.isConnected) return false
  if (el.closest('[hidden]')) return false
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0
}

/**
 * The element a target names: a selector, a function returning an element, or a list of either, the first
 * visible one winning (so a step can follow the reader from a button to the panel it opens).
 */
export function find(target) {
  if (!target) return null
  const list = Array.isArray(target) ? target : [target]
  for (const t of list) {
    if (typeof t === 'function') {
      const el = t()
      if (visible(el)) return el
      continue
    }
    for (const el of document.querySelectorAll(t)) if (visible(el)) return el
  }
  return null
}

export const exists = (target) => !!find(target)

/** The first visible element of `sel` whose text includes `text`. */
export function byText(sel, text) {
  return () => [...document.querySelectorAll(sel)].find((el) => visible(el) && el.textContent.includes(text)) || null
}

export function click(target) {
  const el = find(target)
  if (el) el.click()
  return !!el
}

/** Types into a React-controlled input: the native setter, then the input event React listens to. */
export function typeInto(target, text) {
  const el = find(target)
  if (!el) return false
  const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, text)
  el.dispatchEvent(new Event('input', { bubbles: true }))
  return true
}

/** Brings the element into view when it is not, without moving the page when it already is. Never for what
 * lives in a panel or modal over the page (it is on screen already: scrolling would move the page behind), nor
 * for a container taller than the window (the reader scrolls it themselves). */
export function reveal(el) {
  if (!el || el.closest('.ws-overlay, .modal')) return
  const r = el.getBoundingClientRect()
  if (r.height > window.innerHeight * 0.8) return
  if (r.top < 60 || r.bottom > window.innerHeight - 40) el.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
}
