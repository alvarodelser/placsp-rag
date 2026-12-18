const BASE = (import.meta.env.VITE_API_BASE || '/placsprag').replace(/\/$/, '')

export function buildQuery(params) {
  const parts = []
  for (const [key, value] of Object.entries(params)) {
    if (value == null || value === '') continue
    if (Array.isArray(value)) {
      for (const v of value) {
        if (v == null || v === '') continue
        parts.push(`${key}=${encodeURIComponent(v)}`)
      }
    } else {
      parts.push(`${key}=${encodeURIComponent(value)}`)
    }
  }
  return parts.join('&')
}

export async function search(params, signal) {
  const url = `${BASE}/api/search?${buildQuery(params)}`
  const r = await fetch(url, { credentials: 'include', signal })
  const data = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(data.detail || r.statusText || 'request failed')
  return data
}

/**
 * An órgano's or an empresa's licitaciones, `q` searched within them (search-api search_of): {total, total_exact,
 * offset, results}, each scored as any search's (`_score`, basis "query") when there are words, else newest first.
 * status: all | open | awarded; role (an empresa): any | won | lost; since: the last N years.
 */
export async function searchOf(kind, id, { q, status, role, since, k = 15, offset = 0 } = {}, signal) {
  const qs = buildQuery({ q: q || undefined, status: status !== 'all' ? status : undefined, role: role !== 'any' ? role : undefined,
    since, k, offset: offset || undefined })
  const r = await fetch(`${BASE}/api/search/of/${kind}/${encodeURIComponent(id)}?${qs}`, { credentials: 'include', signal })
  const data = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(data.detail || r.statusText || 'request failed')
  return data
}

export async function facets(params) {
  const url = `${BASE}/api/facets?${buildQuery(params)}`
  const r = await fetch(url, { credentials: 'include' })
  const data = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(data.detail || r.statusText || 'request failed')
  return data
}

/**
 * A sentence → a search filtro to review (search-api /api/search/nl): {kind: 'filter', group, query,
 * description, unresolved, message} | {kind: 'reject', message}. Errors carry `status` (503: the feature
 * is off on this server).
 */
export async function nlSearch(text, signal) {
  const r = await fetch(`${BASE}/api/search/nl`, {
    method: 'POST', credentials: 'include', signal,
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }),
  })
  const data = await r.json().catch(() => ({}))
  if (!r.ok) {
    const e = new Error(typeof data.detail === 'string' ? data.detail : r.statusText || 'request failed')
    e.status = r.status
    throw e
  }
  return data
}

function tabFetcher(path) {
  return async (params) => {
    const r = await fetch(`${BASE}${path}?${buildQuery(params)}`, { credentials: 'include' })
    const data = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(data.detail || r.statusText || 'request failed')
    return data
  }
}

export const budgetDist   = tabFetcher('/api/facets/budget')
export const datesDist    = tabFetcher('/api/facets/dates')
export const locationDist = tabFetcher('/api/facets/location')
export const statusDist   = tabFetcher('/api/facets/status')
export const resultDist   = tabFetcher('/api/facets/result')
export const typeDist     = tabFetcher('/api/facets/type')
export const procedureDist= tabFetcher('/api/facets/procedure')
export const cpvDist      = tabFetcher('/api/facets/cpv')
export const updatedDist  = tabFetcher('/api/facets/updated')

export async function authRegister({ email, password, display_name, code }) {
  const r = await fetch(`${BASE}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ email, password, display_name, ...(code ? { code } : {}) }),
  })
  const data = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(data.detail || r.statusText || 'registration failed')
  return data
}

export async function authLogin(email, password) {
  const body = new URLSearchParams({ username: email, password })
  const r = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    credentials: 'include',
    body,
  })
  const data = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(data.detail || r.statusText || 'login failed')
  return data
}

export async function authLogout() {
  const r = await fetch(`${BASE}/api/auth/logout`, {
    method: 'POST',
    credentials: 'include',
  })
  const data = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(data.detail || r.statusText || 'logout failed')
  return data
}

export async function authMe() {
  const r = await fetch(`${BASE}/api/auth/me`, { credentials: 'include' })
  const data = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(data.detail || r.statusText || 'not authenticated')
  return data
}

export async function authRefresh() {
  const r = await fetch(`${BASE}/api/auth/refresh`, {
    method: 'POST',
    credentials: 'include',
  })
  return r.ok
}


// ── User saved items ────────────────────────────────────────────────────────

export async function saveItem({ item_id, syndication_id, title, snapshot }) {
  const r = await fetch(`${BASE}/api/users/me/saved`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ item_id, syndication_id, title, snapshot }),
  })
  const data = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(data.detail || r.statusText || 'save failed')
  return data
}

export async function unsaveItem(itemId) {
  const r = await fetch(`${BASE}/api/users/me/saved/${encodeURIComponent(itemId)}`, {
    method: 'DELETE',
    credentials: 'include',
  })
  const data = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(data.detail || r.statusText || 'unsave failed')
  return data
}

export async function listSaved({ offset = 0, limit = 50 } = {}) {
  const r = await fetch(
    `${BASE}/api/users/me/saved?${buildQuery({ offset, limit })}`,
    { credentials: 'include' },
  )
  const data = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(data.detail || r.statusText || 'list failed')
  return data
}

export async function getSavedIds() {
  const r = await fetch(`${BASE}/api/users/me/saved/ids`, {
    credentials: 'include',
  })
  const data = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(data.detail || r.statusText || 'fetch ids failed')
  return data
}




// ── Account (Mi perfil) ─────────────────────────────────────────────────────

async function call(method, path, body) {
  const init = { method, credentials: 'include' }
  if (body !== undefined) {
    init.headers = { 'Content-Type': 'application/json' }
    init.body = JSON.stringify(body)
  }
  const r = await fetch(`${BASE}${path}`, init)
  const data = await r.json().catch(() => ({}))
  if (!r.ok) {
    const d = data.detail
    throw new Error(typeof d === 'string' ? d : (d && JSON.stringify(d)) || r.statusText || 'request failed')
  }
  return data
}

export const updateProfile = (patch) => call('PATCH', '/api/users/me', patch)
export const changePassword = (current_password, new_password) =>
  call('POST', '/api/users/me/password', { current_password, new_password })
export const logoutAll = () => call('POST', '/api/users/me/logout-all')
export const deleteAccount = (password) => call('POST', '/api/users/me/delete', { password })
export const exportUrl = () => `${BASE}/api/users/me/export`


// ── Saved searches / subscriptions ──────────────────────────────────────────

export const listSearches = () => call('GET', '/api/users/me/searches')
export const createSearch = (body) => call('POST', '/api/users/me/searches', body)
export const updateSearch = (id, patch) => call('PATCH', `/api/users/me/searches/${id}`, patch)
export const deleteSearch = (id) => call('DELETE', `/api/users/me/searches/${id}`)
export const previewSearch = (id) => call('GET', `/api/users/me/searches/${id}/preview`)
export const sendSearchNow = (id) => call('POST', `/api/users/me/searches/${id}/send`)
export const emailPreviewUrl = (id) => `${BASE}/api/users/me/searches/${id}/email`
/** A saved search's next email, as it would go now: {html, subject, total, since}. */
export async function fetchSearchEmail(id) {
  const r = await fetch(`${BASE}/api/users/me/searches/${id}/email?only_new=1`, { credentials: 'include' })
  if (!r.ok) throw new Error(r.statusText || 'preview failed')
  const subject = r.headers.get('X-Email-Subject')
  return { html: await r.text(), subject: subject ? decodeURIComponent(subject) : '',
    total: Number(r.headers.get('X-Email-Total') || 0), since: r.headers.get('X-Email-Since') || null }
}

/** Searches to suggest to the signed-in user, from their company (search-api/suggestions.py):
 *  {status: 'ready'|'pending', generic, company, searches: [{text, why}], filter_examples, province}. */
export const mySuggestions = () => call('GET', '/api/users/me/suggestions')
// What the user has seen of the guide (tutorials) and its settings: search-ui/src/guide.
export const getGuide = () => call('GET', '/api/users/me/guide')
export const putGuide = (state) => call('PUT', '/api/users/me/guide', { state })

/** Whether an invite link's code (…/?invitacion=CODE) can still be used: {ok, reason}. */
export async function checkInvite(code) {
  const r = await fetch(`${BASE}/api/auth/invite/${encodeURIComponent(code)}`, { credentials: 'include' })
  if (!r.ok) throw new Error(r.statusText || 'request failed')
  return r.json()
}


// ── Emails: how they look, and the saved-licitaciones alert ────────────────

export const getEmailSettings = () => call('GET', '/api/users/me/emails')
export const updateEmailSettings = (patch) => call('PATCH', '/api/users/me/emails', patch)
export const sendSavedAlertNow = () => call('POST', '/api/users/me/saved-alert/send')

/** An email as it looks with these preferences (and, for the saved alert, these alert settings):
 *  {html, sample, subject} (sample: its content is an example). */
export async function fetchEmailPreview(kind, prefs, alert) {
  const q = buildQuery({ kind, prefs: prefs ? JSON.stringify(prefs) : undefined, alert: alert ? JSON.stringify(alert) : undefined })
  const r = await fetch(`${BASE}/api/users/me/emails/preview?${q}`, { credentials: 'include' })
  if (!r.ok) throw new Error(r.statusText || 'preview failed')
  const subject = r.headers.get('X-Email-Subject')
  return { html: await r.text(), sample: r.headers.get('X-Email-Sample') === '1', subject: subject ? decodeURIComponent(subject) : '' }
}

// ── One licitación (#/licitacion/<id>, where email links land) ─────────────

/** {doc, pliego, award, pilot}: id is the index id or the syndication_id. */
export const getLicitacion = (id) => call('GET', `/api/licitacion/${encodeURIComponent(id)}`)
/** {results, more}: the nearest first, each with `_score` (0–1, basis "document"); `offset` for the next page. */
export const getSimilar = (id, { open = false, limit = 6, offset = 0 } = {}) =>
  call('GET', `/api/licitacion/${encodeURIComponent(id)}/similar?${buildQuery({ open: open || undefined, limit, offset: offset || undefined })}`)
