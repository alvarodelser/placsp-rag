// search-ui/src/guide/tutorials.js — the tutorials: their copy, and
// how each step knows it is done. A step reads `c`, the app's state as App.jsx shares it (useGuideBridge):
//   page ('search' | 'red' | 'account' | 'pilot' | 'licitacion' | 'organo' | 'empresa'), term,
//   (a tutorial's own `page` may also be 'any', or 'fichas': stays on a licitación, órgano or empresa page), status, total, totalExact, nResults, savedCount,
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
//   free      with parts: not walked; the card explains whichever criterion tab is open (part.tab) and its
//             links open them. The step's own target and action stay
//   stage(c, s), stages   what the step asks changes as the reader goes: stages[stage(c, s)] overrides
//             task, gesture and target (s, the snapshot, may keep what the stage function needs)
//   pulse { watch, also }  when the text of `watch` changes (a count), it and `also` glow
//   ring      true: keep the ring even round a big target (a result card); else only small targets get it
//   glow      what glows softly while the step (or stage) is on: the figure the card talks about (a target)
//   stages may also be a function (key, c) → stage, for stages built from the page (the open filter tab)
//   links     [{ label, act(c) }] shortcuts named in the card (the filter tabs)
//   dim       dim the page around the target (only the welcome's first step: nothing else is held)
// The last step of every tutorial ends with «Finalizar»: nothing in it is required.
//   marks     what the final screen says was done ('filtered' | 'saved')
//   done(c, s)          true when the reader has done it (checked on every change and every 300 ms)
//   event { type, selector, count }   …or done when that DOM event happens there (count times)
//   ack       label of a button that is the action (reading steps)
//   doIt(c), canDoIt(c), doItLabel    «Hazlo por mí»
//   chip(c)   the suggested search: the step's «Buscar» runs it ({ text, why })
//   optional, skip      may be skipped, with that label; skipDo() runs when it is (closes what it opened)
//   before(c)           run once when the step begins (open the panel it needs, say)
// A tutorial's `line` is the practical case that motivates it, in the reader's words (a problem they have),
// not a list of features; its demo's caption names the feature in a word or two.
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
].map(([label, tabLabel, title, body]) => ({ label, tab: tabLabel, title, body, before: tab(tabLabel) }))
const NL_BOX = '.rws-words .ss-bar'
const LIC_LINK = '.results .card h2 a'
const PF_AUTH_LINK = '.results .card .netname.k-authority'
const PF_COMP_LINK = '.results .card .netname.k-company'

// ── The result being read: whichever card crosses the reading line as the reader scrolls ──
const READ_LINE = 0.38   // of the window's height, below the sticky header
/** The result card the reader is looking at: the one across the reading line, else the nearest to it. */
export function focusCard() {
  const cards = [...document.querySelectorAll('.results .card')]
  if (!cards.length) return null
  const header = document.querySelector('.app-header, header')?.getBoundingClientRect().bottom || 0
  const line = Math.max(header + 40, window.innerHeight * READ_LINE)
  let best = null
  let bestD = Infinity
  for (const el of cards) {
    const r = el.getBoundingClientRect()
    if (r.bottom < header || r.top > window.innerHeight) continue
    const d = r.top <= line && r.bottom >= line ? 0 : Math.min(Math.abs(r.top - line), Math.abs(r.bottom - line))
    if (d < bestD) { bestD = d; best = el }
  }
  return best
}
/** A sector of the profile's circle whose middle is on the shape itself (a ring's box can be mostly empty). */
const SECTOR = () => {
  const paths = [...document.querySelectorAll('.pf-pair svg[role="img"] path[aria-label]')]
  for (const el of paths) {
    try {
      const b = el.getBBox()
      const pt = el.ownerSVGElement.createSVGPoint()
      pt.x = b.x + b.width / 2; pt.y = b.y + b.height / 2
      if (b.width > 8 && el.isPointInFill(pt)) return el
    } catch { /* not an SVG geometry here */ }
  }
  return paths[0] || null
}
/** How many nodes the Red's trail holds (the Historial button's count). */
const trailCount = () => Number((find('.red-hist-btn')?.textContent || '').replace(/\D+/g, '')) || 0
const inFocus = (sel) => () => focusCard()?.querySelector(sel) || null

// ── The filter panel: a hint of its own for each criterion tab ─────────────
// What to do there, the hand where to do it (click, drag, type) and the figure that answers (the count).
const inView = (sel, pick) => () => {
  const all = [...document.querySelectorAll(`.ws-view ${sel}`)]
  return (pick ? all.find(pick) : all[0]) || null
}
const COUNT = '.ws-foot-count'
/** The region of the map nearest its middle (Madrid, on the full map): a sure place to press. */
const MAP_MIDDLE = () => {
  const map = find('.ws-view .sm-svg')
  if (!map) return null
  const m = map.getBoundingClientRect()
  const cx = m.left + m.width * 0.5
  const cy = m.top + m.height * 0.45
  let best = null
  let bestD = Infinity
  for (const el of map.querySelectorAll('.sm-region:not(.sm-city)')) {
    const r = el.getBoundingClientRect()
    if (!r.width) continue
    const d = Math.hypot(r.left + r.width / 2 - cx, r.top + r.height / 2 - cy)
    if (d < bestD) { bestD = d; best = el }
  }
  return best
}
const TAB_HINTS = [
  ['Estado', { task: 'pulsa una fase del ciclo para sumarla o quitarla.', gesture: { kind: 'click', at: inView('g[role="button"][aria-pressed="false"]') }, glow: COUNT }],
  ['Presupuesto', { task: 'arrastra un extremo de la barra: la curva dice cuántas hay en cada importe.', gesture: { kind: 'drag', at: inView('.ds-thumb-handle') }, glow: COUNT }],
  ['CPV', { task: 'pulsa + junto a un sector, o escribe uno en el buscador.', gesture: { kind: 'click', at: inView('.cm-add-btn') }, glow: COUNT }],
  ['Publicación', { task: 'elige un periodo, o arrastra los extremos sobre las barras.', gesture: { kind: 'click', at: inView('.preset', (b) => !b.classList.contains('on')) }, glow: COUNT }],
  ['Presentación', { task: 'elige hasta cuándo se puede presentar, o arrastra los extremos.', gesture: { kind: 'drag', at: inView('.ds-thumb-handle') }, glow: COUNT }],
  ['Adjudicación', { task: 'elige un periodo de adjudicación, o arrastra los extremos.', gesture: { kind: 'drag', at: inView('.ds-thumb-handle') }, glow: COUNT }],
  ['Última actualización', { task: 'elige cuántos meses sin cambios dejas fuera.', gesture: { kind: 'click', at: inView('.preset', (b) => !b.classList.contains('on')) }, glow: COUNT }],
  ['Órgano', { task: 'escribe el nombre de un órgano y elige uno de la lista.', gesture: { kind: 'type', at: inView('input:not([type="checkbox"])') }, glow: COUNT }],
  ['Ubicación', { task: 'pulsa una comunidad en el mapa. En «Provincias», afinas más.', gesture: { kind: 'click', at: MAP_MIDDLE }, glow: COUNT }],
  ['Empresa', { task: 'escribe el nombre o el NIF de una empresa.', gesture: { kind: 'type', at: inView('input:not([type="checkbox"])') }, glow: COUNT }],
  ['Resultado', { task: 'marca cómo terminó: adjudicado, desierto…', gesture: { kind: 'click', at: inView('.mci-card') }, glow: COUNT }],
  ['Tipo', { task: 'marca uno o varios tipos de contrato.', gesture: { kind: 'click', at: inView('.mci-card') }, glow: COUNT }],
  ['Procedimiento', { task: 'marca cómo se adjudica: abierto, negociado, menor…', gesture: { kind: 'click', at: inView('.mci-card') }, glow: COUNT }],
  ['Avanzado', { task: 'empieza por un ejemplo y cámbialo a tu medida.', gesture: { kind: 'click', at: inView('button') }, glow: COUNT }],
]
const ANY_TAB = { task: 'elige lo que quieras: el recuento de abajo te dice cuántas quedan.', gesture: null, glow: COUNT }
/** The hint for the tab open now (the first whose name the tab's label starts with). */
function tabHint() {
  const t = (find('.ws-cat.on')?.textContent || '').trim()
  return (TAB_HINTS.find(([label]) => t.startsWith(label)) || [null, ANY_TAB])[1]
}
/** A step's stages with the open tab's hint for `own` (and whatever `extra` says for the rest). */
const tabStages = (extra) => (key) => (key === 'own' ? tabHint() : extra[key])

// ── Tutorial 1, step 3: the filters, following the reader ──────────────────
const activeTab = () => find('.ws-cat.on')?.textContent || ''
/** What the panel shows the reader has chosen: the criteria badges and the count (null while it counts). */
function panelSig() {
  const count = find('.ws-foot-count')?.textContent || ''   // empty in the Red's panel: its badges say it
  if (!find('.ws-panel') || count.includes('Calculando')) return null
  return [...document.querySelectorAll('.ws-panel .ws-badge')].map((b) => b.textContent).join(',') + '|' + count
}
/** closed → own (the open tab's own hint) → picked («Ver resultados»); `open` while no tab shows yet. */
function filterStage(c, s) {
  if (!c.filtersOpen) { s.sig = undefined; s.picked = false; return 'closed' }
  const sig = panelSig()
  if (sig != null) {
    if (s.sig === undefined) s.sig = sig
    else if (sig !== s.sig) s.picked = true
  }
  if (s.picked) return 'picked'
  return activeTab() ? 'own' : 'open'
}
/** Tutorial «Varios filtros»: closed → one (pulsa +) → empty (elige) → ready (Ver resultados). */
function twoStage(c, s) {
  if (!c.filtersOpen || document.querySelectorAll('.ws-gtab').length < 2) {
    s.sig2 = undefined; s.two = false; s.twoAt = undefined
    return c.filtersOpen ? 'one' : 'closed'
  }
  // The second filter is there: anything chosen after it settled makes it ready. It settles for a moment
  // first (its badge, the new count), so that is not taken for a choice.
  const sig = panelSig()
  const now = Date.now()
  s.twoAt ??= now
  if (sig != null) {
    if (s.sig2 === undefined || now - s.twoAt < 900) s.sig2 = sig
    else if (sig !== s.sig2) s.two = true
  }
  return s.two ? 'ready' : 'empty'
}
/** Tutorial «Filtrar la red»: closed → open → picked (Aplicar) → applied (the «Red filtrada por» line). */
function redFilterStage(c, s) {
  if (!exists('.ws-panel')) { s.rsig = undefined; s.rpicked = false; return exists('.red-active') ? 'applied' : 'closed' }
  const sig = panelSig()
  if (sig != null) {
    if (s.rsig === undefined) s.rsig = sig
    else if (sig !== s.rsig) s.rpicked = true
  }
  return s.rpicked ? 'picked' : activeTab() ? 'own' : 'open'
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
    line: 'Limpias colegios, pero el pliego dice «higienización de centros educativos»: encuéntralo igual.',
    demo: 'M1',
    minutes: 1,
    page: 'search',
    showcase: true,
    steps: [
      {
        target: '.ss-bar',
        dim: true,   // the only dimmed step of all: an empty page, one thing to do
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
        // A reading step: the result being read is lit, whichever it is as the reader scrolls, and its
        // similarity glows. Nothing is asked of it: the reader may open one or not.
        target: focusCard,
        ring: true,   // a card, not a container: the one being read keeps its ring as the reader scrolls
        title: 'Resultados',
        body: (c) => (c.total == null ? 'Ordenadas por similitud semántica a tu búsqueda.'
          : `${c.totalExact ? '' : 'Más de '}${nf(c.total)} licitaciones encajan con «${c.term}», ordenadas por similitud semántica a tu búsqueda.`),
        task: 'baja por la lista: el porcentaje dice cuánto se parece cada una a lo que buscas.',
        glow: inFocus('.simscore'),
        busy: SEARCHING,
        ack: 'Siguiente',
      },
      {
        // Three stages, the hand following the reader: the Filtros button, then Ubicación (or any criterion they
        // pick from the links), then «Ver resultados» once something changed. The count and the tab's own
        // figures pulse as they update.
        target: ['.ws-panel', '.filtros-btn'],
        optional: true,
        skip: 'Así está bien',
        skipDo: () => click('.ws-close'),
        title: 'Filtros',
        body: 'Ya te hemos filtrado las licitaciones en plazo. Puedes cambiarlo o afinar por:',
        links: FILTER_LINKS,
        stage: filterStage,
        stages: tabStages({
          closed: { task: 'abre el panel de filtros.', gesture: { kind: 'click', at: '.filtros-btn' } },
          open: { task: 'elige un criterio a la izquierda.', gesture: null },
          picked: { task: 'el recuento ya cuenta tu filtro. Pulsa «Ver resultados».', gesture: { kind: 'click', at: '.ws-apply' }, glow: COUNT },
        }),
        pulse: { watch: COUNT },
        marks: 'filtered',
        busy: SEARCHING,
        done: (c, s) => !c.filtersOpen && key(c.filters) !== s.filtersKey,
        canDoIt: (c) => !!province(c),
        doItLabel: (c) => `Filtrar por ${province(c)?.name}`,
        doIt: (c) => c.actions.applyFilters(withNuts(c.filters, province(c).nuts)),
      },
      {
        // Never forced: the bookmark of the result being read is lit (it follows the scroll), the page stays as
        // it is, and «Finalizar» ends the tour either way.
        target: [inFocus('.relgutter.save'), '.results .card .relgutter.save'],
        busy: SEARCHING,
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
    line: 'Buscas servicios, pero algunos órganos los publican por error como obras: no quieres perder el que te encaja perfecto.',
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
        // Free to wander: the card explains whichever criterion is open (its links open them), the hand shows
        // where to go only until the reader has chosen something, and the count pulses as they do.
        target: '.ws-panel',
        before: (c) => { if (!c.filtersOpen) c.actions.openFilters('cpv') },
        title: 'Elige y mira cuántas quedan',
        body: 'Varias opciones de un criterio suman (Madrid o Toledo); criterios distintos se exigen a la vez.',
        parts: CRITERIA,
        free: true,
        stage: filterStage,
        stages: tabStages({
          closed: { task: 'abre los filtros.', gesture: { kind: 'click', at: '.filtros-btn' } },
          open: { task: 'elige un criterio a la izquierda.', gesture: null },
          picked: { task: 'el recuento ya cuenta tu elección. Prueba otra pestaña, o sigue cuando quieras.', gesture: null, glow: COUNT },
        }),
        pulse: { watch: COUNT },
        ack: 'Siguiente',
        doItLabel: (c) => `Ubicación: ${(province(c) || MADRID).name}`,
        doIt: (c) => c.actions.setFilters(withNuts(c.filters, (province(c) || MADRID).nuts)),
      },
      {
        // Shown, not required: the reader may want every criterion strict.
        target: ['.ws-panel', '.filtros-btn'],
        title: 'Exigir o solo preferir',
        body: 'Un criterio flexible no deja fuera lo que no lo cumple: lo baja en la lista según la penalización que elijas.',
        stage: () => (exists('.strict-btn') ? 'can' : 'none'),
        stages: {
          can: { task: 'si quieres, pulsa «Flexibilizar» en un criterio elegido.', gesture: { kind: 'click', at: '.strict-btn' }, glow: '.strict-btn' },
          none: { task: 'elige antes un criterio: «Flexibilizar» aparece junto a él.', gesture: null },
        },
        pulse: { watch: COUNT },
        done: (c) => anySoft(c.filters),
      },
    ],
    final: { text: 'Busca varias cosas en una sola lista.', next: 'varios-filtros' },
  },
  {
    id: 'varios-filtros',
    title: 'Varios filtros a la vez',
    line: 'Licitas limpieza en Madrid y jardinería en Toledo: síguelo todo en una sola lista.',
    demo: 'M3',
    minutes: 0.5,
    page: 'search',
    steps: [
      {
        // closed → «+» → the second filter's criteria → «Ver resultados», the hand following the reader.
        target: ['.ws-panel', '.filtros-btn'],
        title: 'Dos búsquedas en una sola lista',
        body: 'Cada filtro es un conjunto de criterios. Con dos, ves lo que cumpla cualquiera de ellos, sin repetir búsquedas.',
        stage: twoStage,
        stages: {
          closed: { task: 'abre los filtros.', gesture: { kind: 'click', at: '.filtros-btn' } },
          one: { task: 'pulsa + para añadir un segundo filtro.', gesture: { kind: 'click', at: '.ws-gadd' } },
          empty: { task: 'elige algún criterio para este segundo filtro.', gesture: null, glow: '.ws-gtab.on' },
          ready: { task: 'pulsa «Ver resultados».', gesture: { kind: 'click', at: '.ws-apply' }, glow: COUNT },
        },
        pulse: { watch: COUNT },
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
        target: focusCard,
        ring: true,
        glow: inFocus('.card-bands'),
        title: 'El color dice de dónde viene',
        body: 'Cada licitación lleva el color del filtro que cumple; si cumple varios, todos. Pasa el ratón por una marca para ver cuál.',
      },
    ],
  },
  {
    id: 'autofiltros',
    title: 'Autofiltros',
    line: 'Quieres «obras en plazo en Madrid de más de un millón» sin recorrer cinco pestañas de filtros.',
    demo: 'M4',
    minutes: 0.75,
    page: 'any',
    steps: [
      {
        // The phrase box lives in the filter panel: opened for the reader when the page is ready, else asked for.
        target: [NL_BOX, '.filtros-btn'],
        before: () => setTimeout(() => { if (!exists(NL_BOX)) click('.filtros-btn') }, 400),
        title: 'Dilo en una frase',
        body: 'Lo que escribes se convierte en criterios: tipo, lugar, estado, fechas, importe, órganos o empresas.',
        stage: () => (exists(NL_BOX) ? 'open' : 'closed'),
        stages: {
          closed: { target: '.filtros-btn', task: 'abre los filtros: la frase se escribe arriba del todo.', gesture: { kind: 'click', at: '.filtros-btn' } },
          open: { task: 'escribe una frase y pulsa «Interpretar», o usa un ejemplo.', gesture: { kind: 'type', at: `${NL_BOX} input` } },
        },
        busy: () => (exists('.rws-words .ss-go:disabled') ? 'Interpretando tu frase…' : null),
        doItLabel: 'Probar un ejemplo',
        doIt: (c) => runNl((c.page === 'red' ? [RED_EXAMPLE] : examples(c))[0]),
        examples: (c) => (c.page === 'red' ? [RED_EXAMPLE] : examples(c).slice(0, 2)),
        runExample: (text) => runNl(text),
        done: () => exists('.rws-msg:not(.err)') && !exists('.rws-msg.warn b'),
        retry: () => (exists('.rws-msg.warn b') ? 'No vemos un filtro en esa frase. Prueba con qué, dónde o cuándo.' : null),
      },
      {
        // The criteria went to their tabs: the whole panel is the reader's to check, retouch and apply.
        target: '.ws-panel',
        title: 'Un filtro normal, listo para retocar',
        body: 'Cada etiqueta es un criterio entendido, y ya está en su pestaña. Nada se aplica sin tu visto bueno.',
        task: 'revisa o cambia lo que quieras y pulsa «Ver resultados».',
        gesture: { kind: 'click', at: '.ws-apply' },
        pulse: { watch: COUNT },
        done: () => !exists('.ws-panel'),
      },
    ],
  },
  {
    id: 'avisos',
    title: 'Búsquedas y avisos',
    line: 'No puedes mirar la plataforma cada mañana: que te escriban cuando salga algo tuyo o adjudiquen lo que sigues.',
    demo: 'M5',
    minutes: 0.5,
    page: 'search',
    steps: [
      {
        // No search is run behind the reader's back: without one, the card asks for it (or «Hazlo por mí»).
        target: [SAVE_DIALOG, '.save-search-link', '.ss-bar'],
        title: 'Que las licitaciones te encuentren',
        body: 'Guardamos el texto y los filtros. Cuando se publique o actualice algo que encaje, te escribimos.',
        stage: (c) => (c.filtersOpen ? 'panel' : c.term ? 'term' : 'none'),
        stages: {
          panel: { target: '.ws-apply', task: 'aplica antes los filtros: «Guardar búsqueda» está arriba, junto a ellos.', gesture: { kind: 'click', at: '.ws-apply' } },
          none: { target: '.ss-bar', task: 'busca primero lo que quieres seguir.', gesture: { kind: 'type', at: '.ss-bar input' } },
          term: { task: 'pulsa «Guardar búsqueda».', gesture: { kind: 'click', at: '.save-search-link' } },
        },
        busy: SEARCHING,
        done: (c) => c.saveSearchOpen,
        doItLabel: (c) => (c.term ? 'Hazlo por mí' : `Buscar «${suggested(c)}»`),
        doIt: (c) => (c.term ? c.actions.openSaveSearch() : c.actions.search(suggested(c))),
      },
      {
        target: SAVE_DIALOG,
        title: 'Solo lo nuevo, al ritmo que elijas',
        body: 'Cada email trae lo publicado o actualizado desde el anterior. Frecuencias, pausas y bajas, en Perfil › Suscripciones.',
        task: 'si quieres, elige la frecuencia y guarda.',
        done: (c) => exists(`${SAVE_DIALOG} .modal-body.done`) || !c.saveSearchOpen,
      },
    ],
  },
  {
    id: 'red',
    title: 'Red de contratación',
    line: 'Vas a licitar en un ayuntamiento: ¿quién gana allí siempre, y por cuánto?',
    demo: 'M6',
    minutes: 0.5,
    page: 'red',
    steps: [
      {
        target: '.ss-bar',
        title: 'Quién gana con quién',
        body: 'Parte de una empresa (nombre o NIF) o de un órgano de contratación y ve sus adjudicaciones como una red.',
        task: 'busca una empresa o un órgano.',
        gesture: { kind: 'type', at: '.ss-bar input' },
        busy: () => (exists('.red-loading') ? 'Cargando la red…' : null),
        done: () => exists('.red-hist li'),
        canDoIt: (c) => !!c?.suggestions?.company?.nif,
        doItLabel: (c) => `Cargar ${c.suggestions.company.name}`,
        doIt: (c) => { window.location.hash = `#/red/company/${encodeURIComponent(c.suggestions.company.nif)}` },
      },
      {
        // One step to look around: the graph is theirs; the card says what they can do in it, nothing is required.
        target: ['.red-graph'],
        title: 'Toda la relación de un vistazo',
        body: 'Empresas, órganos y contratos, unidos por quién adjudicó, ganó u ofertó. Pulsar un nodo carga sus vecinos: la red crece desde él, y arriba queda el camino para volver.',
        // The panel on the right shows the node in focus from the start: what tells a node was opened is the
        // trail growing (the Historial count).
        stage: (c, s) => {
          if (s.trail0 === undefined) s.trail0 = trailCount()
          return trailCount() > s.trail0 ? 'grown' : 'graph'
        },
        stages: {
          graph: { task: 'si quieres, pulsa un nodo de la red.', gesture: { kind: 'hover', at: '.rg-canvas' } },
          grown: { task: 'la red creció. A la derecha, quién es; en «Historial», el camino de vuelta.', gesture: null, glow: '.red-hist-btn' },
        },
        busy: () => (exists('#red-panel .spinner') ? 'Cargando vecinos…' : null),
        ack: 'Siguiente',
      },
    ],
  },
  {
    id: 'red-filtros',
    title: 'Filtrar la red',
    line: 'La red de un órgano grande es un ovillo: quédate con lo que importa y no pierdas el camino.',
    demo: 'M7',
    minutes: 0.75,
    page: 'red',
    steps: [
      {
        // Without a network there is nothing to show: then (only then) the step asks for one.
        target: ['.rg-legend', '.red-graph'],
        title: 'Vista y leyenda',
        body: 'Elige qué dibujar: cada contrato, o solo quién trató con quién y cuántas veces.',
        stage: () => (!exists('.red-graph') ? 'empty' : exists('.rg-legend-body') ? 'open' : 'folded'),
        stages: {
          empty: { target: '.ss-bar', task: 'carga primero una empresa o un órgano.', gesture: { kind: 'type', at: '.ss-bar input' } },
          folded: { task: 'abre «Vista y leyenda».', gesture: { kind: 'click', at: '.rg-legend-head' } },
          open: { task: 'si quieres, pasa a «Organizaciones» y mira cómo se redibuja.', gesture: { kind: 'click', at: '.rg-ltabs [role="tab"][aria-selected="false"]' } },
        },
        busy: () => (exists('.red-loading') ? 'Cargando la red…' : null),
        pulse: { watch: '.red-status' },
        ack: 'Siguiente',
        canDoIt: (c) => !exists('.red-graph') && !!c?.suggestions?.company?.nif,
        doItLabel: (c) => `Cargar ${c.suggestions.company.name}`,
        doIt: (c) => { window.location.hash = `#/red/company/${encodeURIComponent(c.suggestions.company.nif)}` },
      },
      {
        target: ['.rg-legend', '.red-graph'],
        before: () => { if (!exists('.rg-legend-body')) click('.rg-legend-head') },
        title: 'Oculta lo que sobra',
        body: 'Cada tipo de la leyenda es un interruptor: lo quita del mapa y de las listas, sin perder lo cargado.',
        stage: () => (!exists('.rg-legend-body') ? 'folded' : exists('.rg-kind[aria-pressed="false"]') ? 'hidden' : 'all'),
        stages: {
          folded: { task: 'abre «Vista y leyenda».', gesture: { kind: 'click', at: '.rg-legend-head' } },
          all: { task: 'si quieres, pulsa un tipo para ocultarlo.', gesture: { kind: 'click', at: '.rg-kind' } },
          hidden: { task: 'debajo del mapa ves lo oculto. Púlsalo otra vez para traerlo de vuelta.', gesture: { kind: 'click', at: '.rg-kind[aria-pressed="false"]' } },
        },
        pulse: { watch: '.red-status' },
        ack: 'Siguiente',
      },
      {
        // The panel, the reader's to use or not: closed → open → something chosen → applied.
        target: ['.ws-panel', '.red-active', '.ss-tools .filtros-btn'],
        title: 'Lo que un filtro normal no puede',
        body: 'Dibuja solo los contratos que cumplen: adjudicación, importe, CPV o ubicación. En Avanzado, condiciones propias: «contratos con una sola oferta».',
        stage: redFilterStage,
        stages: tabStages({
          closed: { target: '.ss-tools .filtros-btn', task: 'si quieres, abre los filtros de la red.', gesture: { kind: 'click', at: '.ss-tools .filtros-btn' } },
          open: { task: 'elige lo que quieras, o escríbelo en una frase arriba.', gesture: null },
          picked: { task: 'pulsa «Aplicar a la red».', gesture: { kind: 'click', at: '.ws-apply' } },
          applied: { target: '.red-active', task: 'la red queda filtrada. Desde aquí quitas un criterio o lo editas.', gesture: null },
        }),
        ack: 'Siguiente',
      },
      {
        target: ['.red-hist-btn', '.red-graph'],
        title: 'Historial',
        body: 'Cada nodo que cargas se suma al historial, en orden; su camino queda dibujado y su nombre se queda en el mapa. Señala un paso para verlo en la red; púlsalo para volver a él.',
        stage: () => (!exists('.red-hist.open') ? 'closed' : document.querySelectorAll('.red-hist li').length < 2 ? 'one' : 'more'),
        stages: {
          closed: { target: '.red-hist-btn', task: 'abre el historial.', gesture: { kind: 'click', at: '.red-hist-btn' } },
          one: { target: ['.red-hist', '.red-graph'], task: 'si quieres, carga los vecinos de otro nodo y míralo sumarse al historial.', gesture: null },
          more: { target: '.red-hist', task: 'pasa el ratón por un paso del historial.', gesture: { kind: 'hover', at: '.red-hist li:first-child button' } },
        },
        pulse: { watch: '.red-hist ol', also: '.red-hist' },
      },
    ],
  },
  {
    id: 'licitacion',
    title: 'Página de una licitación',
    line: 'Has encontrado una licitación que te interesa: quieres ver sus lotes, qué piden para presentarse y sus pliegos.',
    demo: 'M8',
    minutes: 0.75,
    page: 'fichas',
    steps: [
      {
        // Only asks while there is no licitación on screen: a result's title opens it.
        target: ['.tv-headwrap', LIC_LINK, '.ss-bar'],
        title: 'Una licitación, en una página',
        body: 'Todo lo publicado sobre una licitación: sus importes y plazos, sus lotes, sus pliegos y otras parecidas.',
        stage: (c) => (c.page === 'licitacion' ? 'here' : exists(LIC_LINK) ? 'list' : 'none'),
        stages: {
          list: { target: LIC_LINK, task: 'pulsa el título de una licitación.', gesture: { kind: 'click' } },
          none: { target: '.ss-bar', task: 'busca algo: el título de cada licitación abre su página.', gesture: { kind: 'type', at: '.ss-bar input' } },
          here: { target: '.tv-headwrap', task: null, gesture: null },
        },
        done: (c) => c.page === 'licitacion',
        canDoIt: () => exists(LIC_LINK),
        doItLabel: 'Abrir la primera',
        doIt: () => click(LIC_LINK),
      },
      {
        target: '.tv-headwrap',
        glow: '.tv-headwrap .tv-money',
        title: 'Lo esencial, arriba',
        body: 'Quién la convoca, cuánto vale y cuánto queda de plazo. El nombre del órgano abre su ficha; a la derecha, guardarla, verla en la red o abrir el anuncio original.',
        ack: 'Siguiente',
      },
      {
        target: '.tsheet .tabs',
        title: 'Sus pestañas',
        body: 'Resumen con la cronología; Lotes, con los criterios de adjudicación y la solvencia que piden; Documentos, los pliegos y anuncios.',
        task: 'si quieres, pulsa «Lotes».',
        gesture: { kind: 'click', at: byText('.tsheet .tabs button', 'Lotes') },
        ack: 'Siguiente',
      },
      {
        target: ['.tv-sim-head', '.tsheet .tabs'],
        title: 'Otras parecidas',
        body: 'Similares ordena las licitaciones por parecido con el objeto de esta: todas, o solo las que siguen en plazo.',
        stage: () => (exists('.tv-sim-head') ? 'open' : 'closed'),
        stages: {
          closed: { target: '.tsheet .tabs', task: 'pulsa «Similares».', gesture: { kind: 'click', at: byText('.tsheet .tabs button', 'Similares') } },
          open: { target: '.tv-sim-head', task: 'si quieres, cambia a «En plazo».', gesture: { kind: 'click', at: 'nav.seg[aria-label="Similares"] button:last-child' } },
        },
        ack: 'Finalizar',
      },
    ],
  },
  {
    id: 'organo',
    title: 'Ficha de un órgano',
    line: 'Antes de licitar en un ayuntamiento quieres saber a quién adjudica, qué compra y si suele haber competencia.',
    demo: 'M9',
    minutes: 0.75,
    page: 'fichas',
    steps: [
      {
        // Only asks while there is no ficha on screen: from a result, its órgano's name opens it.
        target: ['.pf-head', '.results .card .netname.k-authority', '.ss-bar'],
        title: 'Un órgano, en una página',
        body: 'Todo lo que ha adjudicado un órgano de contratación: cifras, empresas, sectores y cómo adjudica.',
        stage: (c) => (c.page === 'organo' ? 'here' : exists('.results .card .netname.k-authority') ? 'list' : 'none'),
        stages: {
          list: { target: '.results .card .netname.k-authority', task: 'pulsa el nombre del órgano en una licitación.', gesture: { kind: 'click' } },
          none: { target: '.ss-bar', task: 'busca algo: en cada licitación, el nombre del órgano abre su ficha.', gesture: { kind: 'type', at: '.ss-bar input' } },
          here: { target: '.pf-head', task: null, gesture: null },
        },
        done: (c) => c.page === 'organo',
        canDoIt: () => exists(PF_AUTH_LINK),
        doItLabel: 'Abrir el primero',
        doIt: () => click(PF_AUTH_LINK),
      },
      {
        target: '.pf-kpis',
        title: 'Su actividad en cuatro cifras',
        body: 'Importe adjudicado, contratos, a cuántas empresas, y cuántas licitaciones tiene abiertas ahora. Las dos primeras deciden cómo cuentan los gráficos de abajo.',
        task: 'si quieres, pulsa «Contratos adjudicados» para contar por número.',
        gesture: { kind: 'click', at: '.pf-kpis .pf-kpi-m[aria-pressed="false"]' },
        ack: 'Siguiente',
      },
      {
        target: '.pf-pair',
        title: 'A quién adjudica y qué compra',
        body: 'Sus empresas, de más a menos; en el círculo, cada color es un sector. Cuentan por importe o por número, según la cifra que elegiste arriba.',
        task: 'si quieres, pulsa un sector del círculo para ver sus grupos.',
        gesture: { kind: 'click', at: SECTOR },
        ack: 'Siguiente',
      },
      {
        target: () => find('.pf-how')?.closest('.tv-card'),
        title: 'Cómo adjudica',
        body: 'Tres preguntas, cada una con su medida: por qué procedimiento, cuántas ofertas reciben sus lotes y cuánto va a pymes.',
        ack: 'Siguiente',
      },
      {
        target: ['.pf-listhead', '.tsheet .tabs'],
        title: 'Sus licitaciones, y avisos',
        body: 'En Licitaciones, las que tiene abiertas ahora o todas. Con «Avisarme de sus licitaciones» te escribimos cuando publique una.',
        stage: () => (exists('.pf-listhead') ? 'open' : 'closed'),
        stages: {
          closed: { target: '.tsheet .tabs', task: 'pulsa «Licitaciones».', gesture: { kind: 'click', at: byText('.tsheet .tabs button', 'Licitaciones') } },
          open: { target: ['.pf-listhead', '.pf-actions'], task: 'si quieres, pulsa «Avisarme de sus licitaciones», arriba.', gesture: { kind: 'click', at: byText('.pf-actions button', 'Avisarme') } },
        },
        ack: 'Finalizar',
      },
    ],
  },
  {
    id: 'empresa',
    title: 'Ficha de una empresa',
    line: 'Te cruzas siempre con la misma competidora: qué gana, para quién y cuántas veces te ha ganado.',
    demo: 'M10',
    minutes: 0.75,
    page: 'fichas',
    steps: [
      {
        target: ['.pf-head', '.results .card .netname.k-company', '.ss-bar'],
        title: 'Una empresa, en una página',
        body: 'Lo que gana una empresa, para qué órganos, en qué sectores y frente a quién.',
        stage: (c) => (c.page === 'empresa' ? 'here' : exists(PF_COMP_LINK) ? 'list' : 'none'),
        stages: {
          list: { target: PF_COMP_LINK, task: 'pulsa el nombre de la adjudicataria en una licitación.', gesture: { kind: 'click' } },
          none: { target: '.ss-bar', task: 'busca algo adjudicado: el nombre de la empresa abre su ficha.', gesture: { kind: 'type', at: '.ss-bar input' } },
          here: { target: '.pf-head', task: null, gesture: null },
        },
        done: (c) => c.page === 'empresa',
        // The reader's own company, when we know it; else the first adjudicataria on screen.
        canDoIt: (c) => !!c?.suggestions?.company?.nif || exists(PF_COMP_LINK),
        doItLabel: (c) => (c?.suggestions?.company?.nif ? `Ver la ficha de ${c.suggestions.company.name}` : 'Abrir la primera'),
        doIt: (c) => {
          if (c?.suggestions?.company?.nif) window.location.hash = `#/empresa/${encodeURIComponent(c.suggestions.company.nif)}`
          else click(PF_COMP_LINK)
        },
      },
      {
        target: '.pf-kpis',
        title: 'Su actividad en cuatro cifras',
        body: 'Contratos ganados, su importe, la tasa de éxito (de los contratos en los que ofertó, cuántos ganó) y cuántos órganos son sus clientes.',
        task: 'si quieres, pulsa «Contratos» para que los gráficos cuenten por número.',
        gesture: { kind: 'click', at: '.pf-kpis .pf-kpi-m[aria-pressed="false"]' },
        ack: 'Siguiente',
      },
      {
        target: '.pf-pair',
        title: 'De quién depende y qué vende',
        body: 'Sus órganos clientes y los sectores en los que gana. Junto a cada sector, qué parte de lo que ofertó allí acabó ganando.',
        ack: 'Siguiente',
      },
      {
        target: [() => find('nav.seg[aria-label="Competencia"]')?.closest('.tv-card'), '.tsheet .tabs'],
        title: 'Competencia',
        body: 'Sus rivales por ofertas en los mismos lotes (quién ganó cada vez), por sectores, o por contratos parecidos al texto de los suyos.',
        stage: () => (exists('nav.seg[aria-label="Competencia"]') ? 'open' : 'closed'),
        stages: {
          closed: { target: '.tsheet .tabs', task: 'pulsa «Competencia».', gesture: { kind: 'click', at: byText('.tsheet .tabs button', 'Competencia') } },
          open: { task: 'si quieres, cambia entre ofertas, sectores y contratos parecidos.', gesture: { kind: 'click', at: 'nav.seg[aria-label="Competencia"] button:last-child' } },
        },
        ack: 'Finalizar',
      },
    ],
  },
]

export const tutorialById = (id) => TUTORIALS.find((t) => t.id === id) || null

/** The tutorials by topic, from the basics to the advanced: Perfil › Guía
 * lists them so, and each one's «hecho» card offers the next in this order. */
export const LEVELS = [
  { id: 'empezar', title: 'Empezar', line: 'Buscar, decir en una frase lo que quieres y enterarte de lo nuevo.', ids: ['primeros-pasos', 'autofiltros', 'avisos'] },
  { id: 'filtros', title: 'Filtros', line: 'Criterios exactos o flexibles, y varias búsquedas en una lista.', ids: ['filtros', 'varios-filtros'] },
  { id: 'red', title: 'Red de contratación', line: 'Quién gana con qué órgano, y por cuánto.', ids: ['red', 'red-filtros'] },
  { id: 'fichas', title: 'Fichas', line: 'Una licitación, un órgano o una empresa, en una página.', ids: ['licitacion', 'organo', 'empresa'] },
]
const ORDER = LEVELS.flatMap((l) => l.ids)
/** The tutorial after this one, by topic; null after the last. */
export const nextTutorial = (id) => tutorialById(ORDER[ORDER.indexOf(id) + 1])

/**
 * The tutorial the header's «?» starts, from where the reader is and what they have open: the page's own
 * (an órgano, an empresa, the Red), then what is open on it (the filter panel, several filtros, the save
 * dialog), else the welcome tour on the search. null where none fits (the profile, the pilot):
 * the «?» then opens Perfil › Guía y tutoriales.
 */
export function tutorialFor(c) {
  if (!c) return null
  if (c.page === 'licitacion') return 'licitacion'
  if (c.page === 'organo') return 'organo'
  if (c.page === 'empresa') return 'empresa'
  if (c.page === 'red') return exists('.ws-panel') || exists('.red-active') ? 'red-filtros' : 'red'
  if (c.page !== 'search') return null
  if (c.saveSearchOpen) return 'avisos'
  if (c.filtersOpen) return (c.filters?.groups?.length || 0) > 1 ? 'varios-filtros' : 'filtros'
  return 'primeros-pasos'
}

/** What a step compares against: the state when it began. */
export function snapshot(c) {
  return {
    term: c?.term || '',
    savedCount: c?.savedCount || 0,
    filtersKey: key(c?.filters),
    trail: document.querySelectorAll('.red-hist li').length,
    redActive: exists('.red-active'),
  }
}

export { find }
