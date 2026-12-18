import { useEffect, useRef, useState } from 'react'
import { search, facets, nlSearch } from './api.js'
import { createSearchCache } from './searchCache.js'
import {
  EMPTY, EXPLORE, EMPTY_GROUP, stateToParams, termsToParams,
  activeFilterList, conditionsOf, groupColor, groupName, narrowTo, SORTS,
} from './filters.js'
import SearchBar from './components/SearchBar.jsx'
import FilterWorkspace from './components/FilterWorkspace.jsx'
import FilterTally from './components/FilterTally.jsx'
import Select from './components/Select.jsx'
import NlWords from './components/NlWords.jsx'
import ResultCard from './components/ResultCard.jsx'
import Pager from './components/Pager.jsx'
import AuthPage from './components/AuthPage.jsx'
import AccountApp from './components/account/AccountApp.jsx'
import LicitacionPage from './components/licitacion/LicitacionPage.jsx'
import { isLicitacion, licitacionId } from './components/licitacion/route.js'
import ProfilePage from './components/profile/ProfilePage.jsx'
import { profileOf } from './components/profile/route.js'
import SaveSearchModal from './components/account/SaveSearchModal.jsx'
import { isAccount, accountTab, goSearch } from './components/account/route.js'
import { useAuth } from './AuthContext.jsx'
import useSuggestions from './components/useSuggestions.js'
import { SlidersHorizontal, LoaderCircle, BellPlus } from './icons.js'
import PilotApp from './pilot/PilotApp.jsx'
import { isPilot } from './pilot/route.js'
import useHash from './hooks/useHash.js'
import RedApp from './red/RedApp.jsx'
import { useGuideBridge } from './guide/GuideContext.jsx'
import AppHeader from './components/AppHeader.jsx'
import { isRed } from './red/model.js'

const K = 15

const NEW_TERM = { text: '', target: 'all' }

const resultId = (r) => r._id || r.syndication_id


/** The filters without the condiciones left with no criteria (one empty one stays if all are). */
export function pruneEmpty(f) {
  const groups = f.groups.filter((g) => activeFilterList(g).length > 0)
  return { ...f, groups: groups.length ? groups : [EMPTY_GROUP] }
}

/** The page bar's inputs from a /api/search answer. */
/** How many contracts the search found: «1.234 contratos», «Más de 200 contratos», '' when unknown. */
export function countText(data) {
  if (data.total == null) return ''
  const n = data.total.toLocaleString('es-ES')
  if (data.total_exact === false) return `Más de ${n} contratos`
  return `${n} contrato${data.total === 1 ? '' : 's'}`
}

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

// The search and the network (RedApp) keep a filter each: one looks for licitaciones to bid on, the other
// for who awards, wins and bids, and a criterion that suits one seldom suits the other. `filters` is what the
// filter screen edits, live; `host.showTenders` comes back from the network to the search narrowed to an
// authority or a company.
export default function App() {
  const [term, setTerm] = useState(NEW_TERM)  // the API takes a list; the UI sends one for now
  const [filters, setFilters] = useState(EXPLORE)
  const [groupIndex, setGroupIndex] = useState(0)
  const [filtersOpen, setFiltersOpen] = useState(null)  // null | the tab to open on
  const [facetsData, setFacetsData] = useState({ total: null })
  const [state, setState] = useState({ status: 'idle' })
  const { user, savedIds, toggleSave } = useAuth()
  const suggestions = useSuggestions(user)
  const [saveSearchOpen, setSaveSearchOpen] = useState(false)
  const didRun = useRef(false)
  const hash = useHash()

  // The contracting network (#/red) is a scope of the same search bar: picking "Empresas" or "Órganos" above
  // it keeps the header and the bar, and the page below becomes the network. The network stays mounted once
  // seen, hidden on the other pages, so its graph is still there when the reader comes back; the contract
  // results stay too, hidden while the network is open.
  const red = isRed(hash)
  const [orgScope, setOrgScope] = useState('company')
  const [seenRed, setSeenRed] = useState(red)
  const lastRed = useRef('#/red')
  const pickRef = useRef(null)
  const [toolsEl, setToolsEl] = useState(null)
  useEffect(() => { if (red) { lastRed.current = hash; setSeenRed(true) } }, [hash, red])
  function changeScope(k) {
    if (k === 'contract') { if (red) goSearch(); return }
    setOrgScope(k)
    if (!red) window.location.hash = lastRed.current
  }

  // Only the latest search may show its results: a slower earlier one (the default search at
  // sign-in, say) must not overwrite a saved search opened from an email link.
  const runSeq = useRef(0)
  // Answers by their parameters (searchCache.js): a page seen or prefetched shows at once; a search
  // superseded by another is cancelled.
  const cache = useRef(null)
  if (!cache.current) cache.current = createSearchCache(search)
  const inFlight = useRef(null)
  const pageParams = (offset, f = filters, t = term) =>
    ({ mode: 'hybrid', k: K, offset, ...stateToParams(f), ...termsToParams([t]) })
  async function run(offset = 0, f = filters, t = term) {
    const seq = ++runSeq.current
    const params = pageParams(offset, f, t)
    inFlight.current?.abort()
    const ctrl = new AbortController()
    inFlight.current = ctrl
    const show = (data) => {
      setState((s) => ({ status: 'done', data, gen: (s.gen || 0) + 1 }))
      // The next page, while this one is read: «Siguiente» then shows at once.
      if (paging(data, (data.results || []).length, K).hasNext) cache.current.prefetch({ ...params, offset: offset + K })
    }
    const ready = cache.current.peek(params)
    if (ready) { show(ready); return }
    setState((s) => ({ ...s, status: 'loading' }))  // the results shown stay, barely faded, until these come
    try {
      const data = await cache.current.get(params, ctrl.signal)
      if (seq === runSeq.current) show(data)
    } catch (err) {
      if (err.name !== 'AbortError' && seq === runSeq.current) setState({ status: 'error', message: err.message })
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

  // The network's way back to the list: an organization's licitaciones, from the default filter (not the
  // search's own, which was set for something else).
  function showTenders(org) {
    const f = narrowTo(EXPLORE, org)
    setFilters(f); setTerm(NEW_TERM); setGroupIndex(0)
    goSearch(); run(0, f, NEW_TERM)
  }
  // A sentence read as a filtro fills the filtro being edited (it is applied with «Ver resultados»); its
  // free words, if any, go to the search bar.
  function fillFromWords(r) {
    setFilters((s) => {
      const at = Math.min(groupIndex, s.groups.length - 1)
      return { ...s, groups: s.groups.map((g, i) => (i === at ? { ...EMPTY_GROUP, ...r.group, labels: { ...(r.group.labels || {}) } } : g)) }
    })
    if (r.query) setTerm({ text: r.query, target: 'all' })
  }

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

  function editGroup(gi, tab = 'cpv') { setGroupIndex(gi); setFiltersOpen(tab) }

  function searchFor(text) { const t = { text, target: 'all' }; setTerm(t); run(0, filters, t) }

  // What the guide (guide/tutorials.js) reads to follow the reader through a tutorial, and does for them.
  useGuideBridge({
    page: isPilot(hash) ? 'pilot' : isAccount(hash) ? 'account' : isLicitacion(hash) ? 'licitacion' : profileOf(hash) ? (profileOf(hash).kind === 'authority' ? 'organo' : 'empresa') : red ? 'red' : 'search',
    term: term.text, status: state.status,
    total: state.data?.total ?? null, totalExact: state.data?.total_exact !== false,
    nResults: state.data?.results?.length || 0, savedCount: savedIds.size,
    filters, filtersOpen: !!filtersOpen, saveSearchOpen, suggestions,
    actions: {
      search: searchFor,
      openFilters: (tab = 'cpv') => setFiltersOpen(tab),
      setFilters,
      applyFilters: (f) => { setFilters(f); setFiltersOpen(null); run(0, f) },
      openSaveSearch: () => setSaveSearchOpen(true),
    },
  })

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
  if (isLicitacion(hash)) return <LicitacionPage id={licitacionId(hash)} />
  const prof = profileOf(hash)
  if (prof) return <ProfilePage key={`${prof.kind}:${prof.id}`} kind={prof.kind} id={prof.id} onShowTenders={showTenders} />
  const page = isPilot(hash) ? 'pilot' : isAccount(hash) ? 'account' : 'search'
  const network = seenRed && (
    <div hidden={!red || page !== 'search'}>
      <RedApp host={{ active: red && page === 'search', toolsEl, pickRef, showTenders }} />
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

  // The order of the list. By relevance only means something when the results are scored (terms, flexible
  // criteria); a plain browse is otherwise newest published first, and says so.
  const scored = !!(state.data?.ranked || state.data?.terms?.length)
  const sortShown = filters.sort || (scored ? '' : 'publication_date desc')
  function resort(sort) { const f = { ...filters, sort }; setFilters(f); run(0, f) }
  const nActive = filters.groups.reduce((n, g) => n + conditionsOf(g, filters).length, 0)
  const data = state.data || {}
  const results = data.results || []
  const multiGroup = filters.groups.length > 1

  return (
    <>
      <>
      <AppHeader onNav={() => { goSearch() }} busy={!red && state.status === 'loading' && !!state.data}>
          <SearchBar scope={red ? orgScope : 'contract'} onScope={changeScope}
            value={term.text} onSearch={searchFor} busy={state.status === 'loading'} suggestions={suggestions}
            onPick={(o) => pickRef.current?.(o)}>
            <span ref={setToolsEl} className="ss-tools" />
            {!red && <button type="button" className="filtros-btn" onClick={() => setFiltersOpen('cpv')} aria-label="Filtros"
              title={multiGroup
                ? filters.groups.map((g, i) => `${groupName(i)}${g.negate ? ' (excluye)' : ''}: ${conditionsOf(g, filters).length} condición(es)`).join(' · ')
                : 'Filtros'}>
              <SlidersHorizontal size={18} /> <span className="filtros-txt">Filtros</span>
              {multiGroup
                ? filters.groups.map((g, i) => (
                  <span key={i} className="filtros-badge" style={{ background: groupColor(i, filters.groups) }}
                    aria-label={`${groupName(i)}${g.negate ? ' (excluye)' : ''}: ${conditionsOf(g, filters).length} condiciones`}>{g.negate ? '−' : ''}{conditionsOf(g, filters).length}</span>
                ))
                : nActive > 0 && <span className="filtros-badge">{nActive}</span>}
            </button>}
            {!red && <button type="button" className="filtros-btn save-search-link" onClick={() => setSaveSearchOpen(true)}
              aria-label="Guardar búsqueda" title="Recibe por email las licitaciones nuevas de esta búsqueda">
              <BellPlus size={18} /> <span className="filtros-txt">Guardar búsqueda</span>
            </button>}
          </SearchBar>
      </AppHeader>

      <main hidden={red}>
        <div className="wrap layout">
          <section className="results">

            {state.status === 'error' && <div className="err">Error: {state.message}</div>}

            {state.status === 'loading' && !state.data && (
              <div className="loading-state">
                <LoaderCircle size={32} className="spinner" />
                <span>Buscando…</span>
              </div>
            )}

            {(state.status === 'done' || (state.status === 'loading' && state.data)) && (
              <div className={state.status === 'loading' ? 'results-body results-stale' : 'results-body'}
                aria-busy={state.status === 'loading'}>
                <div className="meta">
                  <span>
                    {state.status === 'loading'
                      ? <b className="meta-count meta-busy"><LoaderCircle size={13} className="spinner" aria-hidden="true" /> Buscando…</b>
                      : countText(data) && <b className="meta-count">{countText(data)}</b>}
                    <FilterTally state={filters} onEdit={editGroup}
                      lead={<span className="meta-lead">{state.status === 'loading' || countText(data) ? ' · ' : ''}Filtrado por </span>} />
                  </span>
                  <span className="meta-sort">Ordenar por
                    <Select label="Ordenar por" size="sm" align="right" value={sortShown}
                      options={scored ? SORTS : SORTS.filter(([v]) => v)} onChange={resort} />
                  </span>
                </div>
                {data.errors && <div className="err">Weaviate: {JSON.stringify(data.errors)}</div>}
                {results.length > 0 ? (
                  <>
                    {results.map((r, i) => (
                      <div key={`${state.gen}:${resultId(r)}`} className="result-in" style={{ '--i': Math.min(i, 8) }}>
                      <ResultCard
                        r={r}
                        rank={(data.offset || 0) + i + 1}
                        showGroup={multiGroup}
                        groups={filters.groups}
                        saved={savedIds.has(resultId(r))}
                        onToggleSave={() => toggleSave(r)}
                      />
                      </div>
                    ))}
                    <Pager {...paging(data, results.length, K)}
                      onPage={(p) => { window.scrollTo({ top: 0, behavior: 'smooth' }); run((p - 1) * K) }}
                      onPreview={(p) => cache.current.prefetch(pageParams((p - 1) * K))} />
                  </>
                ) : <div className="empty">Sin resultados.</div>}
              </div>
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
              intro={<NlWords review ask={(text) => nlSearch(text)} onResult={fillFromWords}
                placeholder="Escribe en una frase qué buscas…" />}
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
