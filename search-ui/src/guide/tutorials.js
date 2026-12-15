// search-ui/src/guide/tutorials.js — the tutorials: the copy of docs/TUTORIALS.md (edit both together) and
// how each step knows it is done. A step reads `c`, the app's state as App.jsx shares it (useGuideBridge):
//   page ('search' | 'red' | 'account' | 'pilot'), term, status, total, totalExact, nResults, savedCount,
//   filters, filtersOpen, saveSearchOpen, suggestions, actions { search, openFilters, setFilters,
//   applyFilters, openSaveSearch }
// and `s`, a snapshot of it taken when the step began. Step fields:
//   target    what to light up: selector, function or list (the first visible wins)
//   title, body, task   copy (strings or functions of c)
//   gesture { kind: 'click' | 'type' | 'hover', at }   the hand drawn where the task is done (at: a target;
//             default the lit one)
//   busy(c)   a line with a spinner while the app works on what the reader asked (null when idle)
//   parts     a short tour inside the step: [{ label, title, body, task, target, gesture, before }], walked
//             with «Siguiente» or by its links; the step ends with «Terminar»
//   marks     what the final screen says was done ('filtered' | 'saved')
//   done(c, s)          true when the reader has done it (checked on every change and every 300 ms)
//   event { type, selector, count }   …or done when that DOM event happens there (count times)
//   ack       label of a button that is the action (reading steps)
//   doIt(c), canDoIt(c), doItLabel    «Hazlo por mí»
//   chip(c)   the suggested search: the step's «Buscar» runs it ({ text, why })
//   optional, skip      may be skipped, with that label
//   before(c)           run once when the step begins (open the panel it needs, say)
import { EMPTY_GROUP } from '../filters.js'
import { exists, find, click, byText, typeInto } from './dom.js'

export const GENERIC_SEARCH = 'software de gestión de nóminas'
const GENERIC_EXAMPLES = ['obras en plazo en Madrid', 'limpieza adjudicada en 2025 de más de 100.000 €']
const RED_EXAMPLE = 'empresas que ganaron obras en Andalucía'

/** Types a sentence into the phrase box and asks for it to be interpreted. */
function runNl(text) {
  typeInto(`${NL_BOX} input`, text)
  setTimeout(() => click(`${NL_BOX} .ss-go`), 60)
}

const nf = (x) => Number(x).toLocaleString('es-ES')
export const suggested = (c) => c?.suggestions?.searches?.[0]?.text || GENERIC_SEARCH
export const examples = (c) => (c?.suggestions?.filter_examples?.length ? c.suggestions.filter_examples : GENERIC_EXAMPLES)
const province = (c) => c?.suggestions?.province || null
const key = (f) => JSON.stringify(f)
const MADRID = { nuts: 'ES300', name: 'Madrid' }   // «Hazlo por mí» without a province of the user's own

/** The filtro being shown with this criterion set (the first one; criteria are per filtro). */
function withNuts(f, nuts) {
  const groups = f.groups.length ? f.groups : [EMPTY_GROUP]
  return { ...f, groups: groups.map((g, i) => (i === 0 ? { ...g, nuts: [nuts] } : g)) }
}
const nCriteria = (g) => Object.entries(g).filter(([k, v]) => !['labels', 'soft', 'negate', 'updated_months'].includes(k)
  && (Array.isArray(v) ? v.length : v != null && v !== '')).length
const anySoft = (f) => f.groups.some((g) => Object.keys(g.soft || {}).length > 0)

const SAVE_DIALOG = '.modal[aria-label="Guardar búsqueda"]'
const SEARCHING = (c) => (c.status === 'loading' ? 'Buscando licitaciones…' : null)

/** Tutorial 2, step 2: each criterion of the filter panel, its tab opened and its view lit. */
const tab = (label) => () => click(byText('.ws-cat', label))
const CRITERIA = [
  ['CPV', 'CPV', 'CPV por niveles', 'Baja del grupo a la clase o al código exacto. Cada nivel dice cuántas licitaciones tiene con lo que ya has elegido.'],
  ['Ubicación', 'Ubicación', 'Sobre el mapa', 'Marca comunidades o provincias. Cada zona muestra cuántas licitaciones tiene.'],
  ['Órgano', 'Órgano', 'Órganos de contratación', 'Añade uno o varios por nombre o identificador: ves los contratos de cualquiera de ellos.'],
  ['Empresa', 'Empresa', 'Lo que ganó otra empresa', 'Por nombre o NIF, las licitaciones que ganó. Sirve para seguir a tu competencia.'],
  ['Fechas', 'Publicación', 'Tres fechas, tres pestañas', 'Publicación, adjudicación y fin de presentación. Las barras muestran cuántas caen cada mes.'],
  ['Presupuesto', 'Presupuesto', 'Dónde está el dinero', 'Arrastra los extremos. La forma de la barra dice cuántas licitaciones hay en cada tramo de importe.'],
  ['Estado', 'Estado', 'En qué punto está', 'Por defecto, lo que aún acepta ofertas. En Resultado eliges cómo terminó: adjudicado, desierto o cancelado.'],
  ['Tipo', 'Tipo', 'Tipo y procedimiento', 'Obras, servicios o suministros. En Procedimiento, cómo se adjudica: abierto, negociado, contrato menor…'],
  ['Actualización', 'Última actualización', 'Fuera lo abandonado', 'Descarta expedientes que nadie ha tocado en PLACSP en meses. Por defecto, 4.'],
  ['Avanzado', 'Avanzado', 'Condiciones a medida', 'Describe un patrón, como «contratos con una sola oferta». Empieza por un ejemplo y cámbialo.'],
].map(([label, tabLabel, title, body]) => ({ label, title, body, target: '.ws-body', before: tab(tabLabel) }))
const NL_BOX = '.rws-words .ss-bar'

// ── Tutorial 1, step 3: the filters, following the reader ──────────────────
const activeTab = () => find('.ws-cat.on')?.textContent || ''
/** Where the hand goes while the panel is open and nothing has changed: Ubicación first, then its map. */
const UBICACION_TAB = () => (activeTab().includes('Ubicación') ? find(['.ws-view .spain-map', '.ws-view']) : byText('.ws-cat', 'Ubicación')())
/** The figures each tab redraws as the reader chooses: the CPV counts, the map, the budget and date plots… */
const DYNAMIC = '.ws-view .cm-count-pill, .ws-view .spain-map, .ws-view .density-svg, .ws-view .date-range svg, .ws-view .checks, .ws-view .sd-wrap, .ws-view .pa-wrap'
/** What the panel shows the reader has chosen: the criteria badges and the count (null while it counts). */
function panelSig() {
  const count = find('.ws-foot-count')?.textContent || ''
  if (!count || count.includes('Calculando')) return null
  return [...document.querySelectorAll('.ws-panel .ws-badge')].map((b) => b.textContent).join(',') + '|' + count
}
/** closed → open (Ubicación) → picked («Ver resultados»); `own` when the reader went to a criterion of their own. */
function filterStage(c, s) {
  if (!c.filtersOpen) { s.sig = undefined; s.picked = false; return 'closed' }
  const sig = panelSig()
  if (sig != null) {
    if (s.sig === undefined) s.sig = sig
    else if (sig !== s.sig) s.picked = true
  }
  if (s.picked) return 'picked'
  const tabNow = activeTab()
  return tabNow.includes('CPV') || tabNow.includes('Ubicación') || !tabNow ? 'open' : 'own'
}
/** The criteria the card names, each a link that opens its tab (in the panel if open, else opening it). */
const openTab = (id, label) => (c) => {
  if (c.filtersOpen) click(byText('.ws-cat', label))
  else c.actions.openFilters(id)
}
const FILTER_LINKS = [['nuts', 'Ubicación'], ['cpv', 'CPV'], ['budget', 'Presupuesto'], ['pub', 'Publicación'], ['status', 'Estado']]
  .map(([id, label]) => ({ label: label === 'Publicación' ? 'Fechas' : label, act: openTab(id, label) }))

export const TUTORIALS = [
  {
    id: 'primeros-pasos',
    title: 'Recorrido de bienvenida',
    line: 'Buscar por significado, ver los pliegos y guardar lo que preparas.',
    demo: 'M1',
    minutes: 1,
    page: 'search',
    showcase: true,
    steps: [
      {
        target: '.ss-bar',
        title: 'Búsqueda de contratos',
        body: 'Buscamos por significado: entendemos sinónimos, otros idiomas y erratas.',
        task: 'escribe lo que ofrece tu empresa.',
        gesture: { kind: 'type', at: '.ss-bar input' },
        busy: SEARCHING,
        // «Hazlo por mí» (gray) searches this; «Buscar» searches what the reader typed, and is blue only then.
        chip: (c) => ({ text: suggested(c), why: c?.suggestions?.generic === false ? c.suggestions.searches?.[0]?.why : null }),
        typed: () => find('.ss-bar input')?.value?.trim() || '',
        done: (c, s) => !!c.term && c.term !== s.term && c.status === 'done',
      },
      {
        // A reading step: the first result lit whole, nothing asked of it. The reader may open it or not.
        target: '.results .card',
        dim: false,
        before: () => window.scrollTo({ top: 0, behavior: 'smooth' }),
        title: 'Resultados',
        body: (c) => (c.total == null ? 'Ordenadas por similitud semántica a tu búsqueda.'
          : `${c.totalExact ? '' : 'Más de '}${nf(c.total)} licitaciones encajan con «${c.term}», ordenadas por similitud semántica a tu búsqueda.`),
        busy: SEARCHING,
        ack: 'Siguiente',
      },
      {
        // Three stages, the hand following the reader: the Filtros button, then Ubicación (or any criterion they
        // pick from the links), then «Ver resultados» once something changed. The count and the tab's own
        // figures pulse as they update.
        target: ['.ws-panel', '.filtros-btn'],
        dim: false,
        optional: true,
        skip: 'Así está bien',
        title: 'Filtros',
        body: 'Ya te hemos filtrado las licitaciones en plazo. Puedes cambiarlo o afinar por:',
        links: FILTER_LINKS,
        stage: filterStage,
        stages: {
          closed: { task: 'abre el panel de filtros.', gesture: { kind: 'click', at: '.filtros-btn' } },
          open: { task: 'elige una ubicación, o cualquier criterio de la izquierda.', gesture: { kind: 'click', at: UBICACION_TAB } },
          own: { task: 'elige lo que quieras: el recuento de abajo te dice cuántas quedan.', gesture: null },
          picked: { task: 'el recuento ya cuenta tu filtro. Pulsa «Ver resultados».', gesture: { kind: 'click', at: '.ws-apply' } },
        },
        pulse: { watch: '.ws-foot-count', also: DYNAMIC },
        marks: 'filtered',
        busy: SEARCHING,
        done: (c, s) => !c.filtersOpen && key(c.filters) !== s.filtersKey,
        canDoIt: (c) => !!province(c),
        doItLabel: (c) => `Filtrar por ${province(c)?.name}`,
        doIt: (c) => c.actions.applyFilters(withNuts(c.filters, province(c).nuts)),
      },
      {
        // Never forced: the bookmark is lit, the page stays as it is, and «Finalizar» ends the tour either way.
        target: '.results .card .relgutter.save',
        dim: false,
        title: 'Guardar',
        body: 'Guarda las que vas a preparar: quedan en tu perfil.',
        task: 'si quieres, pulsa el marcador de una.',
        gesture: { kind: 'click' },
        marks: 'saved',
        done: (c, s) => c.savedCount > s.savedCount,
        ack: 'Finalizar',
      },
    ],
  },
  {
    id: 'filtros',
    title: 'Filtros',
    line: 'Exige o solo prefiere: tú decides qué deja fuera.',
    demo: 'M2',
    minutes: 0.75,
    page: 'search',
    steps: [
      {
        target: ['.ws-panel', '.filtros-btn'],
        title: 'Todos los criterios en un panel',
        body: 'El recuento se actualiza mientras eliges, antes de ver un solo resultado.',
        task: 'abre los filtros.',
        gesture: { kind: 'click', at: '.filtros-btn' },
        done: (c) => c.filtersOpen,
        doIt: (c) => c.actions.openFilters('cpv'),
        doItLabel: 'Abrir los filtros',
      },
      {
        target: '.ws-body',
        before: (c) => { if (!c.filtersOpen) c.actions.openFilters('cpv') },
        optional: true,
        skip: 'Saltar el repaso',
        title: 'Un repaso, criterio a criterio',
        parts: CRITERIA,
      },
      {
        target: ['.ws-panel', '.filtros-btn'],
        before: (c) => { if (!c.filtersOpen) c.actions.openFilters('nuts') },
        title: 'Elige y mira cuántas quedan',
        body: 'Varias opciones de un criterio suman (Madrid o Toledo); criterios distintos se exigen a la vez. Abajo, el recuento.',
        task: 'marca una opción en cualquier criterio.',
        gesture: { kind: 'click', at: '.ws-view' },
        done: (c, s) => key(c.filters) !== s.filtersKey && c.filters.groups.some((g) => nCriteria(g) > 0),
        doItLabel: (c) => `Ubicación: ${(province(c) || MADRID).name}`,
        doIt: (c) => c.actions.setFilters(withNuts(c.filters, (province(c) || MADRID).nuts)),
      },
      {
        target: ['.strict-btn', '.ws-cats'],
        optional: true,
        skip: 'Prefiero exigirlo',
        title: 'Exigir o solo preferir',
        body: 'Un criterio flexible no deja fuera lo que no lo cumple: lo baja en la lista según la penalización que elijas.',
        task: 'pulsa «Flexibilizar» en el criterio que elegiste.',
        gesture: { kind: 'click', at: '.strict-btn' },
        done: (c) => anySoft(c.filters),
        doIt: () => click('.strict-btn'),
        canDoIt: () => exists('.strict-btn'),
      },
    ],
    final: { text: 'Busca varias cosas en una sola lista.', next: 'varios-filtros' },
  },
  {
    id: 'varios-filtros',
    title: 'Varios filtros a la vez',
    line: 'Dos búsquedas en una sola lista.',
    demo: 'M3',
    minutes: 0.5,
    page: 'search',
    steps: [
      {
        target: ['.ws-gadd', '.filtros-btn'],
        before: (c) => { if (!c.filtersOpen) c.actions.openFilters('nuts') },
        title: 'Dos búsquedas en una sola lista',
        body: 'Cada filtro es un conjunto de criterios. Con dos, ves lo que cumpla cualquiera de ellos, sin repetir búsquedas.',
        task: 'pulsa + para añadir un segundo filtro, elige algún criterio y pulsa «Ver resultados».',
        gesture: { kind: 'click', at: '.ws-gadd' },
        busy: SEARCHING,
        done: (c) => !c.filtersOpen && c.filters.groups.filter((g) => nCriteria(g) > 0).length >= 2,
        doIt: (c) => {
          const g0 = c.filters.groups[0] || EMPTY_GROUP
          const { nuts, ...rest } = g0
          const second = nuts?.length ? rest : { ...rest, nuts: ['ES300'] }
          c.actions.applyFilters({ ...c.filters, groups: [g0, nCriteria(second) ? second : { ...EMPTY_GROUP, nuts: ['ES300'] }] })
        },
      },
      {
        target: ['.results .card .match-group', '.results .card'],
        title: 'El color dice de dónde viene',
        body: 'Cada licitación lleva el color del filtro que cumple; si cumple varios, todos.',
        task: 'pasa el ratón por una marca de color.',
        gesture: { kind: 'hover', at: '.results .card .match-group' },
        event: { type: 'mouseover', selector: '.match-group, .results .card' },
        ack: 'Entendido',
      },
    ],
  },
  {
    id: 'autofiltros',
    title: 'Autofiltros',
    line: 'Dilo en una frase y el filtro se rellena.',
    demo: 'M4',
    minutes: 0.75,
    page: 'any',
    steps: [
      {
        target: [NL_BOX, '.filtros-btn'],
        before: () => { if (!exists(NL_BOX)) click('.filtros-btn') },
        title: 'Dilo en una frase',
        body: 'Lo que escribes se convierte en criterios: tipo, lugar, estado, fechas, importe, órganos o empresas.',
        task: 'escribe una frase y pulsa «Interpretar», o usa un ejemplo.',
        gesture: { kind: 'type', at: `${NL_BOX} input` },
        busy: () => (exists('.rws-words .ss-go:disabled') ? 'Interpretando tu frase…' : null),
        doItLabel: 'Probar un ejemplo',
        doIt: (c) => runNl((c.page === 'red' ? [RED_EXAMPLE] : examples(c))[0]),
        examples: (c) => (c.page === 'red' ? [RED_EXAMPLE] : examples(c).slice(0, 2)),
        runExample: (text) => runNl(text),
        done: () => exists('.rws-msg:not(.err)') && !exists('.rws-msg.warn b'),
        retry: () => (exists('.rws-msg.warn b') ? 'No vemos un filtro en esa frase. Prueba con qué, dónde o cuándo.' : null),
      },
      {
        target: ['.rws-words [role="status"]', NL_BOX],
        title: 'Nada se aplica sin tu visto bueno',
        body: 'Cada etiqueta es un criterio entendido. Si un nombre no está en nuestros datos, te lo decimos debajo.',
        ack: 'Lo he revisado',
      },
      {
        target: ['.ws-apply', '.ws-panel'],
        title: 'Un filtro normal, listo para retocar',
        body: 'Los criterios quedan en sus pestañas y sustituyen a los del filtro en el que estás.',
        task: 'ajusta lo que quieras y pulsa «Ver resultados».',
        gesture: { kind: 'click', at: '.ws-apply' },
        doItLabel: 'Ver resultados',
        done: () => !exists('.ws-panel'),
        doIt: () => click('.ws-apply'),
      },
    ],
  },
  {
    id: 'avisos',
    title: 'Búsquedas y avisos',
    line: 'Solo lo nuevo, en tu email.',
    demo: 'M5',
    minutes: 0.5,
    page: 'search',
    steps: [
      {
        target: [SAVE_DIALOG, '.save-search-link'],
        before: (c) => { if (!c.term) c.actions.search(suggested(c)) },
        title: 'Que las licitaciones te encuentren',
        body: 'Guardamos el texto y los filtros. Cuando se publique o actualice algo que encaje, te escribimos.',
        task: 'pulsa «Guardar búsqueda».',
        gesture: { kind: 'click', at: '.save-search-link' },
        busy: SEARCHING,
        done: (c) => c.saveSearchOpen,
        doIt: (c) => c.actions.openSaveSearch(),
      },
      {
        target: SAVE_DIALOG,
        optional: true,
        skip: 'No quiero guardarla',
        title: 'Solo lo nuevo, al ritmo que elijas',
        body: 'Cada email trae lo publicado o actualizado desde el anterior. Frecuencias, pausas y bajas, en Perfil › Suscripciones.',
        task: 'elige la frecuencia y guarda.',
        gesture: { kind: 'click', at: `${SAVE_DIALOG} select, ${SAVE_DIALOG}` },
        done: (c) => exists(`${SAVE_DIALOG} .modal-body.done`) || !c.saveSearchOpen,
      },
    ],
  },
  {
    id: 'red',
    title: 'Red de contratación',
    line: 'Quién gana con quién, y por cuánto.',
    demo: 'M6',
    minutes: 1,
    page: 'red',
    steps: [
      {
        target: '.ss-bar',
        title: 'Quién gana con quién',
        body: 'Parte de una empresa (nombre o NIF) o de un órgano de contratación y ve sus adjudicaciones como una red.',
        task: 'busca una empresa o un órgano.',
        gesture: { kind: 'type', at: '.ss-bar input' },
        busy: () => (exists('.red-loading') ? 'Cargando la red…' : null),
        done: () => exists('.red-trail li'),
        canDoIt: (c) => !!c?.suggestions?.company?.nif,
        doItLabel: (c) => `Cargar ${c.suggestions.company.name}`,
        doIt: (c) => { window.location.hash = `#/red/company/${encodeURIComponent(c.suggestions.company.nif)}` },
      },
      {
        target: ['.red-graph'],
        title: 'Toda la relación de un vistazo',
        body: 'Empresas, órganos y contratos, unidos por quién adjudicó, ganó u ofertó.',
        task: 'pasa el ratón por un nodo.',
        gesture: { kind: 'hover', at: '.rg-canvas' },
        event: { type: 'mousemove', selector: '.rg-canvas', count: 25 },
        ack: 'Entendido',
      },
      {
        target: ['#red-panel', '.red-graph'],
        optional: true,
        skip: 'Con esto me basta',
        title: 'Sigue el hilo',
        body: 'Cada nodo muestra sus vecinos agrupados por tipo. Amplía desde cualquiera; arriba queda el camino para volver.',
        task: 'abre un nodo y carga sus vecinos.',
        gesture: { kind: 'click', at: '#red-panel .btn' },
        busy: () => (exists('#red-panel .spinner') ? 'Cargando vecinos…' : null),
        done: (c, s) => document.querySelectorAll('.red-trail li').length > s.trail,
      },
      {
        target: ['.ws-panel', '.ss-tools .filtros-btn'],
        optional: true,
        skip: 'Ahora no',
        title: 'Lo que un filtro normal no puede',
        body: 'Filtra por adjudicación, importe, CPV o ubicación. En Avanzado escribes condiciones propias: «contratos con una sola oferta».',
        task: 'si quieres, aplica un filtro.',
        gesture: { kind: 'click', at: '.ss-tools .filtros-btn' },
        done: (c, s) => exists('.red-active') && !s.redActive && !exists('.ws-panel'),
      },
    ],
  },
]

export const tutorialById = (id) => TUTORIALS.find((t) => t.id === id) || null

/** The tutorials by topic, from the basics to the advanced (docs/TUTORIALS.md «Por temas»): Perfil › Guía
 * lists them so, and each one's «hecho» card offers the next in this order. */
export const LEVELS = [
  { id: 'empezar', title: 'Empezar', line: 'Buscar, decir en una frase lo que quieres y enterarte de lo nuevo.', ids: ['primeros-pasos', 'autofiltros', 'avisos'] },
  { id: 'filtros', title: 'Filtros', line: 'Criterios exactos o flexibles, y varias búsquedas en una lista.', ids: ['filtros', 'varios-filtros'] },
  { id: 'red', title: 'Red de contratación', line: 'Quién gana con qué órgano, y por cuánto.', ids: ['red'] },
]
const ORDER = LEVELS.flatMap((l) => l.ids)
/** The tutorial after this one, by topic; null after the last. */
export const nextTutorial = (id) => tutorialById(ORDER[ORDER.indexOf(id) + 1])

/** What a step compares against: the state when it began. */
export function snapshot(c) {
  return {
    term: c?.term || '',
    savedCount: c?.savedCount || 0,
    filtersKey: key(c?.filters),
    trail: document.querySelectorAll('.red-trail li').length,
    redActive: exists('.red-active'),
  }
}

export { find }
