// search-ui/src/components/profile/route.js — #/organo/<id> and #/empresa/<nif>[?tab=…]: an órgano de
// contratación's or an empresa's own page.
const PREFIX = { authority: '#/organo/', company: '#/empresa/' }

/** {kind, id} of the profile the address names, or null. */
export function profileOf(hash = window.location.hash) {
  for (const [kind, p] of Object.entries(PREFIX)) {
    if (hash.startsWith(p)) {
      const id = decodeURIComponent(hash.slice(p.length).split(/[/?]/)[0] || '')
      return id ? { kind, id } : null
    }
  }
  return null
}

export const isProfile = (hash = window.location.hash) => profileOf(hash) !== null

/** The page of an authority (by its graph id) or a company (by NIF); null without an id. */
export const profileHref = (kind, id) => (id && PREFIX[kind] ? `${PREFIX[kind]}${encodeURIComponent(id)}` : null)
