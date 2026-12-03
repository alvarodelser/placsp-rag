import { useEffect, useRef, useState } from 'react'
import { search, facets } from './api.js'
import {
  EMPTY, EXPLORE, EMPTY_GROUP, stateToParams, termsToParams, countActive, removeFromGroup,
  activeFilterList, groupColor, groupName,
} from './filters.js'
import SearchBar from './components/SearchBar.jsx'
import FilterWorkspace from './components/FilterWorkspace.jsx'
import ActiveFilters from './components/ActiveFilters.jsx'
import ResultCard from './components/ResultCard.jsx'
import Pager from './components/Pager.jsx'
import AuthPage from './components/AuthPage.jsx'
import UserMenu from './components/UserMenu.jsx'
import AccountApp from './components/account/AccountApp.jsx'
import SaveSearchModal from './components/account/SaveSearchModal.jsx'
import { isAccount, accountTab, goSearch } from './components/account/route.js'
import { useAuth } from './AuthContext.jsx'
import { SlidersHorizontal, LoaderCircle, BellPlus } from './icons.js'
import PilotApp from './pilot/PilotApp.jsx'
import { isPilot, useHash } from './pilot/route.js'
import RedApp from './red/RedApp.jsx'
import { isRed } from './red/model.js'

const K = 15

const NEW_TERM = { text: '', target: 'all' }

const resultId = (r) => r._id || r.syndication_id

const n = (x) => x.toLocaleString('es-ES')

/** The filters without the condiciones left with no criteria (one empty one stays if all are). */
export function pruneEmpty(f) {
  const groups = f.groups.filter((g) => activeFilterList(g).length > 0)
  return { ...f, groups: groups.length ? groups : [EMPTY_GROUP] }
}

/** The page bar's inputs from a /api/search answer. */
export function paging(data, shown, k) {
  const offset = data.offset || 0
  const page = Math.floor(offset / k) + 1
  const reachable = data.total != null ? Math.min(data.total, data.page_limit || Infinity) : null
  const last = reachable != null ? Math.max(1, Math.ceil(reachable / k)) : null
  // Known, exact total: pages up to it. Otherwise (no total, or a ranked search with more
  // candidates than it scored) there is a next page while pages come back full.
  const hasNext = reachable != null && data.total_exact !== false
    ? offset + k < reachable
    : shown === k
  return { page, last, hasNext }
}

/** "1.234 contratos", "Más de 200 contratos", … with the range shown. */
export function countText(data, shown, k) {
  const offset = data.offset || 0
  const range = shown ? ` · ${n(offset + 1)}–${n(offset + shown)}` : ''
  if (data.total == null) return shown ? `Resultados ${n(offset + 1)}–${n(offset + shown)}` : 'Sin resultados'
  if (data.total_exact === false) return `Más de ${n(data.total)} contratos${range}`
  if (data.total_kind === 'scope') return `${n(data.total)} contratos con estos filtros, por relevancia${range}`
  return `${n(data.total)} contrato${data.total === 1 ? '' : 's'}${range}`
}

export default function App() {
  const [term, setTerm] = useState(NEW_TERM)  // the API takes a list; the UI sends one for now
  const [filters, setFilters] = useState(EXPLORE)
  const [groupIndex, setGroupIndex] = useState(0)
  const [filtersOpen, setFiltersOpen] = useState(null)  // null | the tab to open on
  const [facetsData, setFacetsData] = useState({ total: null })
  const [state, setState] = useState({ status: 'idle' })
  const { user, savedIds, toggleSave } = useAuth()
  const [saveSearchOpen, setSaveSearchOpen] = useState(false)
  const didRun = useRef(false)
  const hash = useHash()

  // The contracting network (#/red) is a scope of the same search bar: picking "Empresas" or "Órganos" above
  // it keeps the header and the bar, and the page below becomes the network. The network stays mounted once
  // seen, hidden on the other pages, so its graph is still there when the reader comes back; the contract
  // results stay too, hidden while the network is open.
  const red = isRed(hash)
  const [orgScope, setOrgScope] = useState('all')
  const [seenRed, setSeenRed] = useState(red)
  const lastRed = useRef('#/red')
  const pickRef = useRef(null)
  const [toolsEl, setToolsEl] = useState(null)
  const [trailEl, setTrailEl] = useState(null)
  useEffect(() => { if (red) { lastRed.current = hash; setSeenRed(true) } }, [hash, red])
  function changeScope(k) {
    if (k === 'contract') { if (red) goSearch(); return }
    setOrgScope(k)
    if (!red) window.location.hash = lastRed.current
  }

  // Only the latest search may show its results: a slower earlier one (the default search at
  // sign-in, say) must not overwrite a saved search opened from an email link.
  const runSeq = useRef(0)
  async function run(offset = 0, f = filters, t = term) {
    const seq = ++runSeq.current
    setState({ status: 'loading' })
    try {
      const data = await search({ mode: 'hybrid', k: K, offset, ...stateToParams(f), ...termsToParams([t]) })
      if (seq === runSeq.current) setState({ status: 'done', data })
    } catch (err) {
      if (seq === runSeq.current) setState({ status: 'error', message: err.message })
    }
  }

  // Run the EXPLORE default once the session is confirmed — not before: a search sent while
  // the sign-in check is still pending fails with 401, and that error used to stay on screen
  // after signing in until the page was reloaded. Signing out arms it again.
  useEffect(() => {
    if (!user) { didRun.current = false; setState({ status: 'idle' }); return }
    if (didRun.current) return
    didRun.current = true
    run(0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user])

  // Debounced total for the whole expression — the live count in the filter workspace.
  const filterKey = JSON.stringify(stateToParams(filters))
  useEffect(() => {
    if (!user) return
    const id = setTimeout(async () => {
      try {
        setFacetsData(await facets(stateToParams(filters)))
      } catch (err) {
        console.warn('facets fetch failed:', err.message)  // degrade: the count stays blank
      }
    }, 250)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey, user])

  const setGroups = (fn) => setFilters((s) => ({ ...s, groups: fn(s.groups) }))

  function removeGroup(gi) {
    const next = { ...filters, groups: filters.groups.filter((_, i) => i !== gi) }
    if (next.groups.length === 0) next.groups = [EMPTY_GROUP]
    setFilters(next); setGroupIndex(0); run(0, next)
  }
  function addGroup() {
    // Never a second empty condición: with one already empty (no filters yet), open that one.
    const emptyAt = filters.groups.findIndex((g) => activeFilterList(g).length === 0)
    if (emptyAt >= 0) { setGroupIndex(emptyAt); setFiltersOpen('cpv'); return }
    setGroups((gs) => [...gs, { ...EMPTY_GROUP }])
    setGroupIndex(filters.groups.length)
    setFiltersOpen('cpv')
  }
  function editGroup(gi) { setGroupIndex(gi); setFiltersOpen('cpv') }
  function setFreshness(m) {
    const next = { ...filters, updated_months: m }
    setFilters(next); run(0, next)
  }
  function searchFor(text) { const t = { text, target: 'all' }; setTerm(t); run(0, filters, t) }

  if (user === undefined) {
    return (
      <div className="auth-page">
        <div style={{ margin: 'auto', display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <LoaderCircle size={24} className="spinner" /> Cargando…
        </div>
      </div>
    )
  }
  if (user === null) {
    return <AuthPage />
  }
  const page = isPilot(hash) ? 'pilot' : isAccount(hash) ? 'account' : 'search'
  const network = seenRed && (
    <div hidden={!red || page !== 'search'}>
      <RedApp host={{ active: red && page === 'search', toolsEl, trailEl, pickRef }} />
    </div>
  )
  if (page === 'pilot') return <><PilotApp />{network}</>
  if (page === 'account') {
    return <>
      <AccountApp
        tab={accountTab(hash)}
        onOpenSearch={(sub) => {
          // A saved search reopened: its filters and terms replace the current ones.
          const f = sub.state?.filters || EXPLORE
          const t = { text: sub.state?.terms?.[0]?.text || '', target: 'all' }
          setFilters(f); setTerm(t); setGroupIndex(0)
          goSearch(); run(0, f, t)
        }}
      />
      {network}
    </>
  }

  const nActive = countActive(filters)
  const data = state.data || {}
  const results = data.results || []
  const multiGroup = filters.groups.length > 1

  return (
    <>
      <>
      <header>
        <div className="wrap">
          <div className="header-top">
            <div className="brand">
              <h1>{red ? 'Red de contratación · PLACSP' : 'Búsqueda de licitaciones · PLACSP'}</h1>
              <div className="sub">{red ? 'Quién adjudica, quién gana y quién licita' : 'Contratación del sector público — búsqueda y filtros'}</div>
            </div>
            <UserMenu />
          </div>
          <SearchBar scope={red ? orgScope : 'contract'} onScope={changeScope}
            value={term.text} onSearch={searchFor} busy={state.status === 'loading'}
            onPick={(o) => pickRef.current?.(o)}>
            <span ref={setToolsEl} className="ss-tools" />
            {!red && <button type="button" className="filtros-btn" onClick={() => setFiltersOpen('cpv')}
              title={multiGroup
                ? filters.groups.map((g, i) => `${groupName(i)}: ${activeFilterList(g).length} criterio(s)`).join(' · ')
                : 'Filtros'}>
              <SlidersHorizontal size={18} /> Filtros
              {multiGroup
                ? filters.groups.map((g, i) => (
                  <span key={i} className="filtros-badge" style={{ background: groupColor(i) }}
                    aria-label={`${groupName(i)}: ${activeFilterList(g).length} criterios`}>{activeFilterList(g).length}</span>
                ))
                : nActive > 0 && <span className="filtros-badge">{nActive}</span>}
            </button>}
          </SearchBar>
          <div ref={setTrailEl} />
        </div>
      </header>

      <main hidden={red}>
        <div className="wrap layout">
          <section className="results">
            <ActiveFilters
              state={filters}
              onRemove={(gi, field, value) => {
                const next = pruneEmpty({ ...filters, groups: filters.groups.map((g, i) => (i === gi ? removeFromGroup(g, field, value) : g)) })
                if (next.groups.length !== filters.groups.length) setGroupIndex(0)
                setFilters(next); run(0, next)
              }}
              onEditGroup={editGroup}
              onRemoveGroup={removeGroup}
              onAddGroup={addGroup}
              onFreshness={() => setFiltersOpen('updated')}
              onClearFreshness={() => setFreshness(0)}
            />

            {state.status === 'error' && <div className="err">Error: {state.message}</div>}

            {state.status === 'loading' && (
              <div className="loading-state">
                <LoaderCircle size={32} className="spinner" />
                <span>Buscando…</span>
              </div>
            )}

            {state.status === 'done' && (
              <>
                <div className="meta">
                  <span>
                  {countText(data, results.length, K)}
                  {data.ranked && (
                    <span className="meta-ranked" title={`Se toman los ${data.pool} mejores candidatos de cada consulta y se reordenan`}>
                      {' '}· ordenados por puntuación combinada
                      {filters.groups.some((g) => Object.keys(g.soft || {}).length) && ' (criterios flexibles penalizan)'}
                    </span>
                  )}
                  </span>
                  <button type="button" className="btn-link save-search-link" onClick={() => setSaveSearchOpen(true)}
                    title="Guarda esta búsqueda y sus filtros y recibe por email las licitaciones nuevas">
                    <BellPlus size={15} /> Guardar búsqueda
                  </button>
                </div>
                {data.errors && <div className="err">Weaviate: {JSON.stringify(data.errors)}</div>}
                {results.length > 0 ? (
                  <>
                    {results.map((r) => (
                      <ResultCard
                        key={resultId(r)}
                        r={r}
                        showGroup={multiGroup}
                        saved={savedIds.has(resultId(r))}
                        onToggleSave={() => toggleSave(r)}
                      />
                    ))}
                    <Pager {...paging(data, results.length, K)} busy={state.status === 'loading'}
                      onPage={(p) => { window.scrollTo({ top: 0, behavior: 'smooth' }); run((p - 1) * K) }} />
                  </>
                ) : <div className="empty">Sin resultados.</div>}
              </>
            )}

            {state.status === 'idle' && (
              <div className="empty">Escribe una consulta o aplica un filtro.</div>
            )}
          </section>

          {filtersOpen && (
            <FilterWorkspace
              key={filtersOpen}
              initialTab={filtersOpen}
              state={filters} setState={setFilters}
              groupIndex={groupIndex} setGroupIndex={setGroupIndex}
              facetsData={facetsData}
              onClose={() => {
                // A condición left blank is dropped, not kept as "Sin criterios".
                const next = pruneEmpty(filters)
                if (next.groups.length !== filters.groups.length) { setFilters(next); setGroupIndex(0) }
                setFiltersOpen(null); run(0, next)
              }}
              onClear={() => { setFilters(EMPTY); setGroupIndex(0) }}
            />
          )}

          {saveSearchOpen && (
            <SaveSearchModal filters={filters} terms={[term]} onClose={() => setSaveSearchOpen(false)} />
          )}
        </div>
      </main>
      </>
      {network}
    </>
  )
}
