// search-ui/src/guide/hints.js — help in context: a blue dot the first time the reader meets something
// complex; it opens a card with its minidemo. Copy from docs/TUTORIALS.md («Ayuda en contexto»).
//   target    what the dot sits on (selector, function or list)
//   when(c)   only then (optional)
import { byText } from './dom.js'

export const HINTS = [
  {
    id: 'red',
    target: '.red-graph, .ss-bar',
    when: (c) => c.page === 'red',
    title: 'Quién gana con quién',
    text: 'Parte de una empresa o un órgano y ve sus adjudicaciones como una red.',
    demo: 'M6',
    tutorial: 'red',
  },
  {
    id: 'palabras',
    target: '.rws-words .ss-bar',
    title: 'Dilo en una frase',
    text: 'La IA monta el filtro; tú lo revisas antes de aplicarlo.',
    demo: 'M4',
    tutorial: 'autofiltros',
  },
  {
    id: 'flexible',
    target: '.strict-btn',
    title: 'Exigir o solo preferir',
    text: 'Lo que no lo cumple baja en la lista, no desaparece.',
    demo: 'M2',
    tutorial: 'filtros',
  },
  {
    id: 'avanzado',
    target: byText('.ws-cat', 'Avanzado'),
    title: 'Condiciones a medida',
    text: 'Describe un patrón, como «contratos con una sola oferta». Empieza por un ejemplo y cámbialo.',
  },
  {
    id: 'puntuacion',
    target: '.results .card .score',
    when: (c) => c.page === 'search' && !!c.term,
    title: 'Por qué está aquí',
    text: 'Cuánto encaja con cada término de tu búsqueda. Pasa el ratón por la línea de debajo para ver el detalle.',
  },
  {
    id: 'dos-filtros',
    target: '.results .card .match-group, .filtros-btn',
    when: (c) => c.page === 'search' && c.filters?.groups?.length > 1,
    title: 'Dos búsquedas, una lista',
    text: 'El color de cada resultado dice qué filtro cumple.',
    demo: 'M3',
    tutorial: 'varios-filtros',
  },
]
