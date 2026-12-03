// A blob face generated from the user's name (Blobz). The same name always gives the same face
// and colour. We use the framework-free core because @blobz/react needs React 19.
import { useMemo } from 'react'
import { createAvatar, hashAvatarSeed } from '@blobz/avatar-core'

// Body colours, picked per name so different people don't all share one purple.
const BODIES = ['#4f46e5', '#7c6cf2', '#0ea5e9', '#14b8a6', '#22c55e', '#f59e0b', '#f97316', '#ec4899', '#ef4444', '#8b5cf6']
const BACKGROUND = '#eef0fe'

export default function Avatar({ name, size = 32, className = '' }) {
  const seed = (name || '?').trim().toLowerCase()
  const svg = useMemo(() => {
    const body = BODIES[Math.abs(hashAvatarSeed(seed, 7)) % BODIES.length]
    return createAvatar({ name: seed, palette: [BACKGROUND, body], frame: 'circle' }).svg
  }, [seed])

  return (
    <span
      className={`avatar ${className}`.trim()}
      style={{ width: size, height: size }}
      // The library escapes the name inside its SVG, so the markup is safe to inject.
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  )
}
