import { useEffect, useState } from 'react'

const WAVE_POINTS = 64      // points in the random plot, whatever the real bucket count (6 months would look flat)
export const SWEEP_TRAIL = 0.55   // the fading tail behind the sweep, as a share of the width
const PASS = 1.5            // seconds for the sweep to cross, tail included

const norm = (values) => {
  const max = Math.max(...values, 1)
  return values.map((v) => v / max)
}

// A random plot: a smoothed random walk, new on every pass, so it never looks like real data.
function randomPlot(n) {
  const walk = []
  let v = 0.3 + Math.random() * 0.4
  for (let i = 0; i < n; i++) {
    v += (Math.random() - 0.5) * 0.45
    v = Math.max(0.12, Math.min(0.92, v))
    walk.push(v)
  }
  return walk.map((_, i) => (walk[Math.max(0, i - 1)] + 2 * walk[i] + walk[Math.min(n - 1, i + 1)]) / 4)
}

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

const frame = (fn) => (typeof requestAnimationFrame === 'function'
  ? requestAnimationFrame(fn) : setTimeout(() => fn(Date.now()), 16))
const cancelFrame = (id) => (typeof cancelAnimationFrame === 'function'
  ? cancelAnimationFrame(id) : clearTimeout(id))
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

/**
 * What to draw for a density. Not loading: the real counts, 0..1, and `sweep` null.
 * Loading: a random plot and `sweep`, the position (0..1+SWEEP_TRAIL) of a front that crosses it
 * left to right; the slider shows the plot only just behind the front, fading out along its tail.
 * Each pass draws a new random plot. With reduced motion: a still random plot, `sweep` null.
 */
export default function useLoadingDensity(density, loading) {
  const n = WAVE_POINTS
  const [anim, setAnim] = useState(null) // { values, sweep } while loading

  useEffect(() => {
    if (!loading) { setAnim(null); return }
    if (reducedMotion()) { setAnim({ values: randomPlot(n), sweep: null }); return }
    let values = randomPlot(n)
    let pass = 0
    const t0 = now()
    let id
    const step = (ts) => {
      const t = Math.max(0, ((ts ?? now()) - t0) / 1000) / PASS
      const p = Math.floor(t)
      if (p !== pass) { pass = p; values = randomPlot(n) }
      setAnim({ values, sweep: (t - p) * (1 + SWEEP_TRAIL) })
      id = frame(step)
    }
    id = frame(step)
    return () => cancelFrame(id)
  }, [loading, n])

  if (!loading || !anim) return { values: loading ? randomPlot(0) : norm(density), sweep: loading ? 0 : null }
  return anim
}
