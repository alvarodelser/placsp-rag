// search-ui/src/hooks/anchor.js — where a fixed hover card goes: under its trigger, or over it when the
// window has less than `room` px left below; its left edge kept `margin` px inside the window.
// Fixed to the window, so a scrolling panel never clips it.

/**
 * @param {Element} el     the trigger
 * @param {number} width   the card's width
 * @param {{ room?: number, gap?: number, margin?: number }} [opts]
 * @returns {{ left: number, top?: number, bottom?: number }} a style for a position: fixed card
 */
export function anchorPos(el, width, { room = 90, gap = 6, margin = 8 } = {}) {
  const r = el.getBoundingClientRect()
  const below = window.innerHeight - r.bottom > room
  return {
    left: Math.max(margin, Math.min(r.left, window.innerWidth - width - margin)),
    ...(below ? { top: r.bottom + gap } : { bottom: window.innerHeight - r.top + gap }),
  }
}
