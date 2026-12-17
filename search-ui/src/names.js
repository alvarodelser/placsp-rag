// search-ui/src/names.js — names in few words, by rules (no model): an organization's (`shortOrg`) and a
// contract's (`shortContract`). The full name stays where there is room (panels, titles, hovers); these are
// for the map, the history and anything else that has a line to give. Both are pure and cheap enough to run
// on every frame of the canvas.

const LOWER = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'e', 'o', 'u', 'para', 'en', 'a', 'al', 'con', 'por', 'sin', 'su', 'sus',
  'un', 'una', 'que', 'i', 'per', 'dels', 'les', 'da', 'do', 'das', 'dos'])
const clean = (s) => (s || '').replace(/&nbsp;|\u00a0/g, ' ').replace(/\s+/g, ' ').trim()

// Shouting is not a name: ESPUBLICO SERVICIOS → Espublico Servicios. Short words that are not particles
// (UTE, TIC) stay in capitals; `sentence` lowers all but the first word.
function unshout(s, sentence = false) {
  if (s !== s.toUpperCase() || !/[A-ZÁÉÍÓÚÑ]{4}/.test(s)) return s
  return s.toLowerCase().split(' ').map((w, i) => (i && LOWER.has(w) ? w
    : w.length <= 3 && !LOWER.has(w) && /^[a-záéíóúñ]+$/.test(w) ? w.toUpperCase()
      : i && sentence ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ')
}
const upperFirst = (s) => s.charAt(0).toUpperCase() + s.slice(1)

// Cut at a word, never after a particle ("Servicios para la…"), with an ellipsis.
function cutWords(s, max) {
  if (s.length <= max) return s
  let cut = s.slice(0, max - 1)
  if (cut.lastIndexOf(' ') > max / 2) cut = cut.slice(0, cut.lastIndexOf(' '))
  const words = cut.split(' ')
  while (words.length > 1 && LOWER.has(words[words.length - 1].toLowerCase().replace(/[^a-záéíóúñ]/g, ''))) words.pop()
  return `${words.join(' ').replace(/[\s,.;:(–-]+$/, '')}…`
}

// ── Organizations ──────────────────────────────────────────────────────────────────────────────────────
// Who signs for a body is not the body: "Alcaldía del Ayuntamiento de Coaña" is Coaña's council, "Concejal de
// Contratación del Ayuntamiento de Pinto" Pinto's. A name that starts with a role loses it up to the body
// it belongs to (`de`/`del`/`de la` before a word in capitals), as many times as roles are chained.
const ROLE = /^(alcald[ií]a|alcalde(sa)?|vicepresiden(cia|te|ta)|presiden(cia|te|ta)|pleno|junta de gobierno( local)?|mesa de contrataci[oó]n|[oó]rgano de contrataci[oó]n|geren(cia|te)|direcci[oó]n|director(a)?|subdirecci[oó]n|jefatura|concejal[ií]?a?|consejer[oa] delegad[oa]|consejo de administraci[oó]n|patronato|comisi[oó]n (ejecutiva|de gobierno)|secretar[ií]a|rector(ado)?)\b/i
const OF_BODY = /\s(?:del?|de la|de los|de las|d['’])\s*(?=[A-ZÁÉÍÓÚÑ])/
// A unit or a post ("Subdirección de Compras de la Sociedad…", "Concejal de Contratación del Ayuntamiento…")
// is named by what follows it: it goes only before a body.
const UNIT = /^(subdirecci[oó]n|jefatura|direcci[oó]n|director(a)?|secretar[ií]a|concejal[ií]?a?|consejer[oa])\b(?! (general )?gerencia)/i
const BODY = /\s(?:del?|de la|de los|de las|d['’])\s*(?=(Ayuntamiento|Ajuntament|Concello|Diputaci|Cabildo|Consell|Universi|Fundaci|Consorcio|Instituto|Sociedad|Empresa|Entidad|Agencia|Organismo|Mancomunidad|Comarca|Patronato|Servicio|Ente|Consejo|Puerto|Aeropuerto|Hospital|Comunidad|Mutua|Corporaci|Centro|Museo|Gobierno|Junta)\b)/
const KIND = /^(organismo aut[oó]nomo( local)?|entidad p[uú]blica empresarial( local)?|sociedad mercantil( local| estatal| p[uú]blica)?|sociedad estatal|empresa (p[uú]blica|municipal))\s+(de(l)?\s+)?/i
const HONOUR = /^(excmo\.?|excma\.?|excelent[ií]simo|excelent[ií]sima|ilmo\.?|ilma\.?|ilustr[ií]simo|ilustr[ií]sima)\s+/i
const ABBR = [
  [/^ayuntamiento\s+(de\s+|del\s+)?/i, 'Ayto. '],
  [/^ajuntament\s+(de\s+|d['’]\s*)?/i, 'Ajunt. '],
  [/^concello\s+(de\s+)?/i, 'Concello '],
  [/^diputaci[oó]n provincial\s+(de\s+)?/i, 'Dip. '],
  [/^diputaci[oó]n\s+(de\s+)?/i, 'Dip. '],
  [/^mancomunidad\s+(de\s+)?/i, 'Manc. '],
  [/^universidad\s+(de\s+)?/i, 'Univ. '],
  [/^universitat\s+(de\s+)?/i, 'Univ. '],
  [/^direcci[oó]n general\s+(de(l)?\s+)?(la\s+)?/i, 'DG '],
  [/^secretar[ií]a general\s+(de(l)?\s+)?(la\s+)?/i, 'SG '],
  [/^subdirecci[oó]n general\s+(de(l)?\s+)?(la\s+)?/i, 'SDG '],
  [/^delegaci[oó]n provincial\s+(de(l)?\s+)?(la\s+)?/i, 'Deleg. '],
  [/^(consejer[ií]a|conseller[ií]a|consellería|departament)\s+(de(l)?\s+|d['’]\s*)?/i, 'Cons. '],
  [/^ministerio\s+(de(l)?\s+)?/i, 'Min. '],
  [/^confederaci[oó]n hidrogr[aá]fica\s+(del?\s+)?/i, 'CH '],
  [/^hospital universitario\s+/i, 'H. U. '],
  [/^fundaci[oó]n\s+/i, 'Fund. '],
]
const LEGAL = /[\s,]+(s\.?\s?a\.?\s?u\.?|s\.?\s?l\.?\s?u\.?|s\.?\s?l\.?\s?l\.?|s\.?\s?l\.?\s?p\.?|s\.?\s?l\.?\s?n\.?\s?e\.?|s\.?\s?a\.?|s\.?\s?l\.?|s\.?\s?coop\.?( and\.?| v\.?)?|s\.?\s?c\.?\s?l\.?|s\.?\s?r\.?\s?l\.?|s\.?\s?m\.?\s?e\.?|m\.?\s?p\.?|sociedad (an[oó]nima|limitada|cooperativa)( unipersonal| laboral| profesional)?|sociedad unipersonal)\.?$/i
// An acronym a body goes by, if its name gives one: "Consellería de Sanidade - SERGAS", "Instituto Municipal
// de Deportes (IMD)". Used when the name does not fit.
const ACRONYM = /(\s[-–]\s*|\s?\()([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ0-9.]{1,9})\)?$/
// A legal form with more after it ("GENERALI ESPAÑA, S.A. DE SEGUROS Y REASEGUROS"): the rest goes too.
const MID_LEGAL = /,?\s+(s\.a\.u?|s\.l\.u?)\.?\s+de\s.*$/i
// "Manzanares. Reparaciones…", "Aena. Dirección del Aeropuerto…": one word before a full stop is a label.
const LABEL = /^[A-ZÁÉÍÓÚÑ][\wáéíóúñ-]{1,14}\.\s+(?=[A-ZÁÉÍÓÚÑa-záéíóúñ]\S*\s+\S)/

export function shortOrg(name, max = 30) {
  let s = clean(name).replace(/^uni[oó]n temporal de empresas\b\s*/i, 'UTE ').replace(MID_LEGAL, '')
  for (let i = 0; i < 4; i++) {                    // a legal form can be written twice ("S.A., Sociedad Unipersonal")
    const t = s.replace(LEGAL, '').replace(/[\s,.]+$/, '')
    if (t === s || !t) break
    s = t
  }
  s = unshout(s).replace(HONOUR, '').replace(LABEL, '')
  const a = s.match(ACRONYM)
  if (a) s = s.slice(0, a.index).trim()
  // An alias after a dash is what the body is called ("Consellería de Sanidade - SERGAS"); one in brackets
  // only when the name does not fit.
  if (a && a[1].trim().startsWith('-') || a && a[1].trim().startsWith('–')) return a[2]
  // "Jefatura de la Sección 16 - Cuartel General…": a role, then the body after a dash.
  const dash = s.split(/\s[-–]\s/)
  if (dash.length === 2 && ROLE.test(dash[0])) s = dash[1]
  s = s.replace(/\.\s+(direcci[oó]n|gerencia|secretar[ií]a)\b.*$/i, '')      // "Departamento de Salud Alcoy. Dirección…"
  for (let i = 0; i < 3; i++) {
    const r = s.match(ROLE)
    const m = r && s.slice(r[0].length).match(UNIT.test(s) ? BODY : OF_BODY)
    if (!m) break
    s = s.slice(r[0].length + m.index + m[0].length)
  }
  s = s.replace(KIND, '').replace(HONOUR, '')
  for (const [re, to] of ABBR) s = s.replace(re, to)
  s = upperFirst(s)
  if (s.length <= max) return s
  if (a && a[2].length >= 3) return a[2].replace(/\.$/, '')
  return cutWords(s, max)
}

// ── Contracts ──────────────────────────────────────────────────────────────────────────────────────────
// A contract's title says what is bought after a lot of words that say it is a contract: "Contrato menor de
// suministro de…", "Contratación del servicio de…". Those go, and so does the kind of contract (the map says
// it), a CPV code in front, the other language's half ("Obra X / Obra X" in Catalan, Galician, Basque).
// What is left is cut at a clause ("…en el municipio de…", ", a celebrar…", " para…") if one ends it short
// enough, else at a word. A lot keeps its number at the end.
const LEAD = [
  /^\d{8}(-\d)?\s*[-–:.]?\s*/,                                          // a CPV code
  /^\d{2,6}\s*[-–]\s*/,                                                  // a number of its own
  /^(expte\.?|exp\.?|expediente)\s*(n[º°o.]*\s*)?[\w/.-]*\d[\w/.-]*\s*[-–:.]?\s*/i,   // an expediente number
  /^contrato basado en (el )?acuerdo marco\s+[\w/.-]*\s*(para|de)\s+(la |el |los |las )?/i,
  /^(contrato|expediente)\s+(menor|mayor|administrativo|privado)?\s*(de|del|para)?\s*(la |el |los |las )?/i,
  /^acuerdo marco\s+(para|de)\s+(la |el |los |las )?/i,
  /^[A-ZÁÉÍÓÚÑ]{2,8}\s+(precisa|necesita|requiere|licita)\s+(la\s+)?contrataci[oó]n\s+(de(l)?\s+)?/,
  /^(el |l['’])?objec?te del contra(cte|cto)\s+(inclou|incluye|es|és|consiste en|ser[aá])\s+(la |el |l['’]|los |las )?/i,
  /^(contrataci[oó]n|contratar|adjudicaci[oó]n|licitaci[oó]n|instruido para contratar|propuesta de gasto|tramitaci[oó]n|prestaci[oó]n)\s+(de\s+|del\s+|de la\s+|para\s+|por parte de [^,]+?,? de\s+)?(la |el |los |las |un |una )?/i,
]
// The kind of contract, and the words that come with it. Kept when a word or none would be left.
const TYPE = /^((servicios?|suministros?|subministr(os?|aments?|aci[oó]n)|adquisici[oó]n|compra|obras?|obres|servei|serveis|servizos?|trabajos|treballs|ejecuci[oó]n|execuci[oó]|realizaci[oó]n|redacci[oó]n del proyecto y|gesti[oó]n del servicio p[uú]blico)(\s+(y|i|e)\s+(montaje|instalaci[oó]n|suministro|mantenimiento|colocaci[oó]n|transporte))?(\s+de\s+(los|las|les)\s+(obras|obres|trabajos|treballs|servicios))?)\s+(de\s+|del\s+|de la\s+|de los\s+|de las\s+|d['’]\s*|para\s+(la |el )?|per a\s+(la |el |l['’])?)(la |el |los |las |un |una |l['’])?/i
// Where a clause starts: what comes after it says where, when, for whom or how, not what.
const CLAUSE = /(?:\.\s|;\s|:\s|,\s|\s[-–]\s|\s\(|\s(?:en el|en la|en los|en las|en el municipio|en|para|con destino|destinad[oa]s?|dentro del?|a celebrar|que se|que|durante|el d[ií]a|los d[ií]as|incluso|mediante|ubicad[oa]|situad[oa]|sito|sita|del municipio|del t[ée]rmino|a trav[ée]s)\s)/gi

const GENERIC = /\b(proyecto|evento|material(es)?|servicios?|suministros?|obras?|trabajos|marco|adquisici[oó]n|alquiler|contrato|actuaci[oó]n(es)?|equipos?|diversos|varios|gastos|redacci[oó]n|ejecuci[oó]n|armonizada)$/i

export function shortContract(name, max = 40) {
  let s = clean(name).replace(/[«»“”"]/g, '').replace(/\s+([,.;:])/g, '$1').trim()
  const halves = s.split(/\s+\/\s+/).filter(Boolean)
  if (halves.length === 2) s = halves[0]
  let lot = ''
  s = s.replace(/[\s.,–-]*\(?\blote?s?\s*(n[º°o.]*\s*)?(\d+)\)?\.?$/i, (_, __, n) => { lot = ` · lote ${n}`; return '' })
  s = unshout(s, true)
  for (let i = 0; i < 4; i++) {
    const t = LEAD.reduce((acc, re) => acc.replace(re, ''), s.replace(LABEL, '')).replace(/^[\s,.;:–-]+/, '')
    if (t === s || t.split(' ').length < 2) break
    s = t
  }
  // The kind in capitals with no "de" ("Contrato menor SUMINISTRO productos…"), or as words.
  const typed = s.replace(TYPE, '').replace(/^(SUMINISTRO|SERVICIO|SERVICIOS|OBRAS?)\s+/, '')
    .replace(/^(suministro|adquisici[oó]n|compra)\s+(?!de\b|y\b|e\b|,)/i, '')
  if (typed.split(' ').length >= 2 || (typed && s.length > max)) s = typed
  s = upperFirst(s.replace(/[\s.,;:]+$/, ''))
  const room = max - lot.length
  if (s.length > room) {
    // the last clause start that leaves at least two words and a dozen letters, and fits
    let at = -1
    for (const m of s.matchAll(CLAUSE)) {
      if (m.index > room) break
      if (m.index >= 12 && s.slice(0, m.index).split(' ').length >= 2) at = m.index
    }
    // a clause that leaves only a generic head ("Redacción de proyecto") cuts too early
    if (at > 0 && GENERIC.test(s.slice(0, at).replace(/[\s.,;:]+$/, ''))) at = -1
    s = at > 0 ? s.slice(0, at).replace(/[\s.,;:]+$/, '') : cutWords(s, room)
  }
  return `${s}${lot}`
}
