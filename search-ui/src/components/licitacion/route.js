// search-ui/src/components/licitacion/route.js — #/licitacion/<id>: one licitación, where email links land.
const PREFIX = '#/licitacion/'

export const isLicitacion = (hash = window.location.hash) => hash.startsWith(PREFIX)

export const licitacionId = (hash = window.location.hash) =>
  decodeURIComponent(hash.slice(PREFIX.length).split(/[/?]/)[0] || '')
