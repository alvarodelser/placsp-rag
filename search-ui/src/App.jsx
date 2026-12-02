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
import AuthPage from './components/AuthPage.jsx'
import UserMenu from './components/UserMenu.jsx'
import AccountApp from './components/account/AccountApp.jsx'
import SaveSearchModal from './components/account/SaveSearchModal.jsx'
import { isAccount, accountTab, goSearch } from './components/account/route.js'
import { useAuth } from './AuthContext.jsx'
import { SlidersHorizontal, LoaderCircle, BellPlus } from './icons.js'
import PilotApp from './pilot/PilotApp.jsx'
import { isPilot, useHash } from './pilot/route.js'

const K = 15

const NEW_TERM = { text: '', target: 'all' }

const resultId = (r) => r._id || r.syndication_id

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
  if (isPilot(hash)) return <PilotApp />
  if (isAccount(hash)) {
    return (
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
    )
  }

  const nActive = countActive(filters)
  const data = state.data || {}
  const results = data.results || []
  const multiGroup = filters.groups.length > 1

  return (
    <>
      <header>
        <div className="wrap">
          <div className="header-top">
            <div className="brand">
              <h1>Búsqueda de licitaciones · PLACSP</h1>
              <div className="sub">Contratación del sector público — búsqueda y filtros</div>
            </div>
            <UserMenu />
          </div>
          <SearchBar value={term.text} onSearch={searchFor} busy={state.status === 'loading'}>
            <button type="button" className="filtros-btn" onClick={() => setFiltersOpen('cpv')}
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
            </button>
          </SearchBar>
        </div>
      </header>

      <main>
        <div className="wrap layout">
          <section className="results">
            <ActiveFilters
              state={filters}
              onRemove={(gi, field, value) => {
                const next = { ...filters, groups: filters.groups.map((g, i) => (i === gi ? removeFromGroup(g, field, value) : g)) }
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
                  {data.total != null ? `${data.total.toLocaleString('es-ES')} contratos` : `${results.length} resultado(s)`}
                  {data.mode && data.mode !== 'browse' ? ` · ${data.mode}` : ''}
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
                    {((data.total != null
                      ? (data.offset || 0) + results.length < data.total
                      : results.length === K)) && (
                      <button className="more" onClick={() => run((data.offset || 0) + K)}>Cargar más</button>
                    )}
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
              onClose={() => { setFiltersOpen(null); run(0) }}
              onClear={() => { setFilters(EMPTY); setGroupIndex(0) }}
            />
          )}

          {saveSearchOpen && (
            <SaveSearchModal filters={filters} terms={[term]} onClose={() => setSaveSearchOpen(false)} />
          )}
        </div>
      </main>
    </>
  )
}
