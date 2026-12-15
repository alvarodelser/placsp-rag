// search-ui/src/components/tender/codes.jsx — how a tender's codes and figures read: CPV codes named
// (and their sector), NUTS places, durations, points, and an amount whose meaning shows on hover.
import cpvMap from '../../codelists/cpv.json'
import nutsMap from '../../codelists/nuts.json'
import { money } from '../../format.js'
import Tip from './Tip.jsx'

const UNIT = { MON: 'meses', ANN: 'años', DAY: 'días', WEE: 'semanas' }
const UNIT1 = { MON: 'mes', ANN: 'año', DAY: 'día', WEE: 'semana' }

export const fmtNum = (x) => Number(x || 0).toLocaleString('es-ES', { maximumFractionDigits: 1 })

export function cpvLabel(code) {
  return (cpvMap[String(code).slice(0, 8)] || '').replace(/\.$/, '')
}
// The division (first two digits) names the sector in words.
export function cpvDivision(code) {
  const div = String(code).slice(0, 2).padEnd(8, '0')
  return div !== String(code).slice(0, 8) ? (cpvMap[div] || '').replace(/\.$/, '') : ''
}
export function nutsLabel(code) {
  const parent = code.length > 4 && nutsMap[code.slice(0, 4)]          // a province: say its region too
  return [nutsMap[code] || code, parent].filter(Boolean).join(', ')
}
export const placeName = (s) => s.replace(/\b([A-ZÁÉÍÓÚÑ'][A-ZÁÉÍÓÚÑ' ]+)\b/g, (w) => (w.length > 3 ? w.charAt(0) + w.slice(1).toLowerCase() : w))

export function fmtDuration(d) {
  if (typeof d !== 'object') return String(d)
  const n = d.amount ?? d.value
  const unit = (n === 1 ? UNIT1 : UNIT)[d.unit] || d.unit_label || d.unit
  const span = [d.start, d.end].filter(Boolean).map(dmy).join(' → ')
  return [n != null ? Number(n).toLocaleString('es-ES') : null, unit].filter((x) => x != null && x !== '').join(' ') + (span ? ` (${span})` : '')
}

// 2026-03-04 (or {date}) → 04/03/2026; anything else as it is.
export function dmy(d) {
  const x = typeof d === 'string' ? d : d?.date
  if (!x || !/^\d{4}-\d{2}-\d{2}/.test(x)) return x || ''
  return x.slice(0, 10).split('-').reverse().join('/')
}

// Where a tender stands, from its feed status and its deadline: open (offers can still be sent),
// in evaluation, closed (awarded, resolved…) or void. `cls` is the badge's class.
export function tenderState(t) {
  const x = (t?.status || '').toUpperCase()
  const deadline = typeof t?.deadline === 'string' ? t.deadline : t?.deadline?.date
  const past = deadline ? new Date(`${deadline.slice(0, 10)}T23:59:59`) < new Date() : false
  if (/ANULAD|DESIERT|DESIST|RENUNCIA/.test(x)) return { key: 'void', cls: 'st-void', es: x.includes('DESIERT') ? 'Desierto' : 'Anulado' }
  if (/PLAZO|PUBLICAD/.test(x)) return past ? { key: 'pending', cls: 'st-pending', es: 'Plazo cerrado' } : { key: 'open', cls: 'st-open', es: 'Abierto' }
  if (/PENDIENTE|EVALUACI/.test(x)) return { key: 'pending', cls: 'st-pending', es: 'En evaluación' }
  if (x.includes('ADJUDIC')) return { key: 'done', cls: 'st-done', es: 'Adjudicado' }
  if (x.includes('RESUEL')) return { key: 'done', cls: 'st-done', es: 'Resuelto' }
  return x ? { key: 'done', cls: 'st-done', es: x.charAt(0) + x.slice(1).toLowerCase() } : null
}

// The CPV codes named, each with its sector: the object's list.
export function CpvList({ codes }) {
  return (codes || []).map((c) => (
    <div key={c} title={c}>{cpvLabel(c) || c}{cpvDivision(c) && <span className="muted"> · {cpvDivision(c)}</span>}</div>
  ))
}

// The codes alone, each named (and its sector) on hover: the record's facts.
export function CpvCodes({ codes }) {
  if (!(codes || []).length) return null
  return (
    <span className="cpv-codes">
      {codes.map((c) => {
        const label = cpvLabel(c), div = cpvDivision(c)
        return <Tip key={c} tip={label ? <>{label}{div && <span className="muted"> · {div}</span>}</> : null}><span className="mono">{c}</span></Tip>
      })}
    </span>
  )
}

// An amount: the figure alone; what each figure is, on hover. `rows`: [label, amount], the first shown.
export function Money({ rows }) {
  const xs = rows.filter(([, v]) => v != null)
  if (!xs.length) return null
  return <Tip tip={<span className="tip-rows">{xs.map(([k, v]) => <span key={k}>{k} <b>{money(v)}</b></span>)}</span>}><b>{money(xs[0][1])}</b></Tip>
}
