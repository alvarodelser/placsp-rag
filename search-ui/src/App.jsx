import { useEffect, useRef, useState } from 'react'
import { search, facets } from './api.js'
import {
  EMPTY, EXPLORE, EMPTY_GROUP, stateToParams, termsToParams, countActive, removeFromGroup,
} from './filters.js'
import FilterWorkspace from './components/FilterWorkspace.jsx'
import ActiveFilters from './components/ActiveFilters.jsx'
import ResultCard from './components/ResultCard.jsx'
import AuthPage from './components/AuthPage.jsx'
import UserMenu from './components/UserMenu.jsx'
import AccountApp from './components/account/AccountApp.jsx'
import SaveSearchModal from './components/account/SaveSearchModal.jsx'
import { isAccount, accountTab, goSearch } from './components/account/route.js'
import { useAuth } from './AuthContext.jsx'
import { SlidersHorizontal, LoaderCircle, Plus, X, BellPlus } from './icons.js'
import PilotApp from './pilot/PilotApp.jsx'
import { isPilot, useHash } from './pilot/route.js'

const K = 15

// Where a search term looks (search-api filters.TERM_TARGETS).
const TARGETS = [
  ['all', 'Todo'],
  ['company', 'Empresa adjudicataria'],
  ['authority', 'Órgano de contratación'],
]
const NEW_TERM = { text: '', target: 'all' }

const resultId = (r) => r._id || r.syndication_id

export default function App() {
  const [terms, setTerms] = useState([NEW_TERM])
  const [filters, setFilters] = useState(EXPLORE)
  const [groupIndex, setGroupIndex] = useState(0)
  const [filtersOpen, setFiltersOpen] = useState(null)  // null | the tab to open on
  const [facetsData, setFacetsData] = useState({ total: null })
  const [state, setState] = useState({ status: 'idle' })
  const { user, savedIds, toggleSave } = useAuth()
  const [saveSearchOpen, setSaveSearchOpen] = useState(false)
  const didRun = useRef(false)
  const hash = useHash()

  const liveTerms = terms.filter((t) => t.text.trim())

  async function run(offset = 0, f = filters, ts = terms) {
    setState({ status: 'loading' })
    try {
      const data = await search({ mode: 'hybrid', k: K, offset, ...stateToParams(f), ...termsToParams(ts) })
      setState({ status: 'done', data })
    } catch (err) {
      setState({ status: 'error', message: err.message })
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
  function setTerm(i, p) { setTerms((ts) => ts.map((t, j) => (j === i ? { ...t, ...p } : t))) }
  function removeTerm(i) {
    const next = terms.filter((_, j) => j !== i)
    setTerms(next); run(0, filters, next)
  }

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
          const ts = sub.state?.terms?.length ? sub.state.terms : [NEW_TERM]
          setFilters(f); setTerms(ts); setGroupIndex(0)
          goSearch(); run(0, f, ts)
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
          <form onSubmit={(e) => { e.preventDefault(); run(0) }}>
            <div className="terms">
              {terms.map((t, i) => (
                <div className="term-row" key={i}>
                  {i > 0 && <span className="term-plus" aria-hidden="true">+</span>}
                  <select aria-label={`Buscar en (término ${i + 1})`} value={t.target}
                    onChange={(e) => setTerm(i, { target: e.target.value })}>
                    {TARGETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                  <input type="search" value={t.text} aria-label={`Término ${i + 1}`}
                    onChange={(e) => setTerm(i, { text: e.target.value })}
                    placeholder={i === 0 ? 'p. ej. servicios de limpieza (o deja vacío y filtra)'
                      : t.target === 'company' ? 'nombre o NIF de la empresa' : t.target === 'authority' ? 'nombre del órgano' : 'otro término'}
                    autoFocus={i === 0} />
                  {i > 0 && (
                    <button type="button" className="term-x" aria-label={`Quitar término ${i + 1}`}
                      onClick={() => removeTerm(i)}><X size={14} /></button>
                  )}
                </div>
              ))}
            </div>
            <div className="search-actions">
              <button type="submit" disabled={state.status === 'loading'}>
                {state.status === 'loading' ? 'Buscando…' : 'Buscar'}
              </button>
              <button type="button" className="term-add" disabled={terms.length >= 5}
                onClick={() => setTerms((ts) => [...ts, { ...NEW_TERM }])}
                title="Añade otro término; las puntuaciones se suman">
                <Plus size={16} /> Término
              </button>
              <button type="button" className="filtros-btn" onClick={() => setFiltersOpen('cpv')}>
                <SlidersHorizontal size={18} /> Filtros
                {nActive > 0 && <span className="filtros-badge">{nActive}</span>}
              </button>
              <button type="button" className="filtros-btn save-search-btn" onClick={() => setSaveSearchOpen(true)}
                title="Guarda estos términos y filtros y recibe por email las licitaciones nuevas">
                <BellPlus size={17} /> Guardar búsqueda
              </button>
            </div>
          </form>
          {liveTerms.length > 1 && (
            <p className="terms-explain">
              Varios términos <b>no</b> son un «o»: cada contrato recibe la <b>media</b> de su relevancia para cada término
              ({liveTerms.map((t) => `«${t.text.trim()}» en ${TARGETS.find(([v]) => v === t.target)[1].toLowerCase()}`).join(' + ')}).
              Arriba quedan los que encajan con todos; los que solo encajan con uno aparecen más abajo.
            </p>
          )}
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
                  {data.total != null ? `${data.total.toLocaleString('es-ES')} contratos` : `${results.length} resultado(s)`}
                  {data.mode && data.mode !== 'browse' ? ` · ${data.mode}` : ''}
                  {data.ranked && (
                    <span className="meta-ranked" title={`Se toman los ${data.pool} mejores candidatos de cada consulta y se reordenan`}>
                      {' '}· ordenados por puntuación combinada
                      {filters.groups.some((g) => Object.keys(g.soft || {}).length) && ' (criterios flexibles penalizan)'}
                    </span>
                  )}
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
            <SaveSearchModal filters={filters} terms={terms} onClose={() => setSaveSearchOpen(false)} />
          )}
        </div>
      </main>
    </>
  )
}
