import { useEffect, useRef, useState } from 'react'

const BLEND = 0.45          // seconds to morph between the wave and the real data
const WAVE_POINTS = 48      // points to draw while there is no data yet to size the wave on
const SPEED = 9             // points per second the random volume scrolls by

const norm = (values) => {
  const max = Math.max(...values, 1)
  return values.map((v) => v / max)
}

// Read `from` at the length of the target, so a morph works when the point count changes.
const resample = (from, n) => {
  if (from.length === n) return from
  if (!from.length) return new Array(n).fill(0)
  return Array.from({ length: n }, (_, i) => from[Math.round((i * (from.length - 1)) / Math.max(1, n - 1))])
}

const ease = (k) => 1 - (1 - k) ** 3

// A random volume that scrolls right to left: a smoothed random walk under a slow swell, new
// every time a load starts, so the placeholder never looks like real data.
function makeWave(n) {
  const len = n * 3
  const walk = []
  let v = 0.5
  for (let i = 0; i < len; i++) {
    v += (Math.random() - 0.5) * 0.35
    v = Math.max(0.12, Math.min(0.92, v))
    walk.push(v)
  }
  const smooth = walk.map((_, i) => (walk[(i - 1 + len) % len] + 2 * walk[i] + walk[(i + 1) % len]) / 4)
  const phase = Math.random() * Math.PI * 2
  return (t) => Array.from({ length: n }, (_, i) => {
    const x = i + t * SPEED
    const a = Math.floor(x), f = x - a
    const base = smooth[a % len] * (1 - f) + smooth[(a + 1) % len] * f
    const swell = 0.8 + 0.2 * Math.sin((i / n) * Math.PI * 2 - t * 1.6 + phase)
    return base * swell
  })
}

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

const frame = (fn) => (typeof requestAnimationFrame === 'function'
  ? requestAnimationFrame(fn) : setTimeout(() => fn(Date.now()), 16))
const cancelFrame = (id) => (typeof cancelAnimationFrame === 'function'
  ? cancelAnimationFrame(id) : clearTimeout(id))
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

/**
 * The values to draw for a density: the real counts, or while `loading` a random volume
 * that sweeps across, morphing into the real counts when they arrive. Values are 0..1.
 */
export default function useLoadingDensity(density, loading) {
  const target = norm(density)
  const [shown, setShown] = useState(target)
  const current = useRef(target)
  const key = density.join(',')

  useEffect(() => {
    if (reducedMotion()) {
      const still = loading ? (current.current.length ? current.current : makeWave(WAVE_POINTS)(0)) : norm(density)
      current.current = still
      setShown(still)
      return
    }
    const n = loading ? (density.length || current.current.length || WAVE_POINTS) : density.length
    const goal = loading ? makeWave(n) : () => norm(density)
    const from = resample(current.current, n)
    const t0 = now()
    let id
    const step = (ts) => {
      const t = Math.max(0, ((ts ?? now()) - t0) / 1000)
      const e = ease(Math.min(1, t / BLEND))
      const g = goal(t)
      const next = g.map((v, i) => from[i] * (1 - e) + v * e)
      current.current = next
      setShown(next)
      if (loading || t < BLEND) id = frame(step)
    }
    id = frame(step)
    return () => cancelFrame(id)
  }, [loading, key]) // eslint-disable-line react-hooks/exhaustive-deps

  return shown
}
