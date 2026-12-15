// search-ui/src/components/account/route.js — hash routes of the user space: #/cuenta/<tab>
export const ACCOUNT_TABS = [
  ['perfil', 'Mi perfil'],
  ['suscripciones', 'Búsquedas guardadas y suscripciones'],
  ['guardadas', 'Licitaciones guardadas'],
  ['guia', 'Guía y tutoriales'],
]

export const isAccount = (hash = window.location.hash) => hash.startsWith('#/cuenta')

export function accountTab(hash = window.location.hash) {
  let tab = hash.replace(/^#\/cuenta\/?/, '').split(/[/?]/)[0]
  if (tab === 'emails') tab = 'suscripciones' // the old Emails tab, now the format block of Suscripciones
  return ACCOUNT_TABS.some(([t]) => t === tab) ? tab : 'perfil'
}

export function goAccount(tab = 'perfil') {
  window.location.hash = `#/cuenta/${tab}`
}

export function goSearch() {
  window.location.hash = ''
}
