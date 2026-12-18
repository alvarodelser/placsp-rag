// search-ui/src/hooks/useHash.js — the address's hash (#/…), kept current: every view routes on it.
import { useEffect, useState } from 'react'

export default function useHash() {
  const [hash, setHash] = useState(window.location.hash)
  useEffect(() => {
    const on = () => setHash(window.location.hash)
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return hash
}
