// search-ui/src/guide/tutorials.js — the tutorials: the copy of docs/TUTORIALS.md (edit both together) and
// how each step knows it is done. A step reads `c`, the app's state as App.jsx shares it (useGuideBridge):
//   page ('search' | 'red' | 'account' | 'pilot'), term, status, total, totalExact, nResults, savedCount,
//   filters, filtersOpen, saveSearchOpen, suggestions, actions { search, openFilters, setFilters,
//   applyFilters, openSaveSearch }
// and `s`, a snapshot of it taken when the step began. Step fields:
//   target    what to light up: selector, function or list (the first visible wins)
//   title, body, task   copy (strings or functions of c)
//   done(c, s)          true when the reader has done it (checked on every change and every 300 ms)
//   event { type, selector, count }   …or done when that DOM event happens there (count times)
//   ack       label of a button that is the action (reading steps)
//   doIt(c), canDoIt(c), doItLabel    «Hazlo por mí»
//   chip(c)   a suggestion to run with one click: { text, why }
//   optional, skip      may be skipped, with that label
//   before(c)           run once when the step begins (open the panel it needs, say)
import { EMPTY_GROUP } from '../filters.js'
import { exists, find, click, typeInto } from './dom.js'

export const GENERIC_SEARCH = 'software de gestión de nóminas'
const GENERIC_EXAMPLES = ['obras en plazo en Madrid', 'limpieza adjudicada en 2025 de más de 100.000 €']
const RED_EXAMPLE = 'empresas que ganaron obras en Andalucía'

const nf = (x) => Number(x).toLocaleString('es-ES')
export const suggested = (c) => c?.suggestions?.searches?.[0]?.text || GENERIC_SEARCH
export const examples = (c) => (c?.suggestions?.filter_examples?.length ? c.suggestions.filter_examples : GENERIC_EXAMPLES)
const province = (c) => c?.suggestions?.province || null
const key = (f) => JSON.stringify(f)

/** The filtro being shown with this criterion set (the first one; criteria are per filtro). */
function withNuts(f, nuts) {
  const groups = f.groups.length ? f.groups : [EMPTY_GROUP]
  return { ...f, groups: groups.map((g, i) => (i === 0 ? { ...g, nuts: [nuts] } : g)) }
}
const nCriteria = (g) => Object.entries(g).filter(([k, v]) => !['labels', 'soft', 'negate', 'updated_months'].includes(k)
  && (Array.isArray(v) ? v.length : v != null && v !== '')).length
const anySoft = (f) => f.groups.some((g) => Object.keys(g.soft || {}).length > 0)

const SAVE_DIALOG = '.modal[aria-label="Guardar búsqueda"]'
const NL_BOX = '.rws-words .ss-bar'

export const TUTORIALS = [
  {
    id: 'primeros-pasos',
    title: 'Recorrido de bienvenida',
    line: 'Buscar por significado, los pliegos ya leídos y lo que guardas.',
    demo: 'M1',
    minutes: 1,
    page: 'search',
    showcase: true,
    steps: [
      {
        target: '.ss-bar',
        title: 'Busca como lo dirías',
        body: 'Buscamos por significado, no por palabras exactas: entendemos sinónimos, otros idiomas y erratas.',
        task: 'escribe lo que ofrece tu empresa.',
        chip: (c) => ({ text: suggested(c), why: c?.suggestions?.generic === false ? c.suggestions.searches?.[0]?.why : null }),
        done: (c, s) => !!c.term && c.term !== s.term && c.status === 'done',
      },
      {
        target: ['.results .card .pliegos-btn', '.results .card'],
        before: () => window.scrollTo({ top: 0, behavior: 'smooth' }),
        title: (c) => (c.total == null ? 'Estas licitaciones encajan'
          : `${c.totalExact ? '' : 'Más de '}${nf(c.total)} licitaciones encajan con «${c.term}»`),
        body: 'Ordenadas por parecido con lo que buscas. Abre una: los pliegos ya están leídos, con criterios de adjudicación, solvencia y garantías, sin abrir el PDF.',
        task: 'abre los pliegos de la que más te interese.',
        done: () => exists('.pliegos-modal'),
        doIt: () => click('.results .card .pliegos-btn'),
        canDoIt: () => exists('.results .card .pliegos-btn'),
      },
      {
        target: ['.ws-panel', '.filtros-btn'],
        before: () => document.querySelector('.pliegos-modal-backdrop .close-btn')?.click(),
        optional: true,
        skip: 'Así está bien',
        title: 'Ya ves solo lo que está abierto',
        body: 'Partimos de licitaciones en plazo y anuncios previos, de la más reciente a la más antigua. Afina por ubicación, CPV, presupuesto o fechas.',
        task: (c) => (province(c) ? `si quieres, filtra por ${province(c).name}.` : 'si quieres, filtra por tu provincia.'),
        done: (c, s) => !c.filtersOpen && key(c.filters) !== s.filtersKey,
        canDoIt: (c) => !!province(c),
        doItLabel: (c) => `Filtrar por ${province(c)?.name}`,
        doIt: (c) => c.actions.applyFilters(withNuts(c.filters, province(c).nuts)),
      },
      {
        target: '.results .card .relgutter',
        optional: true,
        skip: 'Ahora no',
        title: 'Guarda las que vas a preparar',
        body: 'Quedan en tu perfil, en Guardadas.',
        task: 'guarda una.',
        done: (c, s) => c.savedCount > s.savedCount,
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
        title: 'Diez criterios en un solo panel',
        body: 'CPV, ubicación, órgano, fechas, presupuesto, estado, resultado, tipo y procedimiento. El recuento se actualiza mientras eliges.',
        task: 'abre los filtros.',
        done: (c) => c.filtersOpen,
        doIt: (c) => c.actions.openFilters('cpv'),
      },
      {
        target: ['.ws-cats', '.filtros-btn'],
        before: (c) => { if (!c.filtersOpen) c.actions.openFilters('cpv') },
        title: 'Elige y mira cuántas quedan',
        body: 'Varias opciones dentro de un criterio suman (Madrid o Toledo); criterios distintos se exigen a la vez.',
        task: 'elige un criterio.',
        done: (c, s) => key(c.filters) !== s.filtersKey && c.filters.groups.some((g) => nCriteria(g) > 0),
        canDoIt: (c) => !!province(c),
        doItLabel: (c) => `Ubicación: ${province(c)?.name}`,
        doIt: (c) => c.actions.setFilters(withNuts(c.filters, province(c).nuts)),
      },
      {
        target: ['.strict-btn', '.ws-cats'],
        optional: true,
        skip: 'Prefiero exigirlo',
        title: 'Exigir o solo preferir',
        body: 'Un criterio flexible no deja fuera lo que no lo cumple: lo baja en la lista según la penalización que elijas.',
        task: 'si quieres, hazlo flexible con el botón ≈.',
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
        task: 'añade un segundo filtro con algún criterio y pulsa «Ver resultados».',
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
        event: { type: 'mouseover', selector: '.match-group, .results .card' },
        ack: 'Entendido',
      },
    ],
  },
  {
    id: 'autofiltros',
    title: 'Autofiltros',
    line: 'Dilo en una frase; la IA monta el filtro.',
    demo: 'M4',
    minutes: 0.75,
    page: 'any',
    steps: [
      {
        target: [NL_BOX, '.filtros-btn'],
        before: () => { if (!exists(NL_BOX)) click('.filtros-btn') },
        title: 'Dilo en una frase',
        body: 'La IA convierte lo que escribes en criterios: tipo, lugar, estado, fechas, importe, órganos o empresas.',
        task: 'escribe una frase y pulsa «Interpretar», o usa un ejemplo.',
        examples: (c) => (c.page === 'red' ? [RED_EXAMPLE] : examples(c).slice(0, 2)),
        runExample: (text) => { typeInto(`${NL_BOX} input`, text); setTimeout(() => click(`${NL_BOX} .ss-go`), 60) },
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
        task: 'guarda esta búsqueda.',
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
        done: (c, s) => document.querySelectorAll('.red-trail li').length > s.trail,
      },
      {
        target: ['.ws-panel', '.ss-tools .filtros-btn'],
        optional: true,
        skip: 'Ahora no',
        title: 'Lo que un filtro normal no puede',
        body: 'Filtra por adjudicación, importe, CPV o ubicación. En Avanzado escribes condiciones propias: «contratos con una sola oferta».',
        task: 'si quieres, aplica un filtro.',
        done: (c, s) => exists('.red-active') && !s.redActive && !exists('.ws-panel'),
      },
    ],
  },
]

export const tutorialById = (id) => TUTORIALS.find((t) => t.id === id) || null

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
