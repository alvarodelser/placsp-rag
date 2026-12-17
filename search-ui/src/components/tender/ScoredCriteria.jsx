// search-ui/src/components/tender/ScoredCriteria.jsx — the award criteria table (./Criteria.jsx) with
// what can be worked out of them: each criterion's formula, from the pilot's pipeline (`formula_model`)
// or found in its text (`formulaText`, see guessModel), opened under it; and the calculator, which holds
// the values of every formula (the same ones an opened formula shows) and an estimate for each judged one.
// The pilot's (the licitación page shows the plain table); `wrapName` as in Criteria.
import { useMemo, useState } from 'react'
import Criteria from './Criteria.jsx'
import { fmtNum } from './codes.jsx'
import FormulaView, { Tex, freeSymbols, parseModel, startValues } from '../../pilot/FormulaView.jsx'
import { evaluate, guessModel, symbolTex } from '../../pilot/formula.js'

// `cs`: as Criteria takes them, already sorted, each optionally with `formula_model` and `formulaText`.
export default function ScoredCriteria({ cs, wrapName }) {
  const models = useMemo(() => cs.map((c) => {
    const model = c.formula_model || guessModel(c.formulaText || '')
    const parsed = model && parseModel(model)
    return model && !parsed.error ? { model, parsed } : model ? { model } : null
  }), [cs])
  const [open, setOpen] = useState(null)
  const [calc, setCalc] = useState(false)
  const [vals, setVals] = useState({})
  const valuesOf = (k) => vals[k] || (models[k]?.parsed ? startValues(models[k].model, models[k].parsed, cs[k].points) : {})
  const setValuesOf = (k) => (v) => setVals((x) => ({ ...x, [k]: v }))
  const total = cs.reduce((n, c) => n + (c.points || 0), 0)
  return (
    <Criteria cs={cs} wrapName={wrapName}
      headExtra={<button type="button" className="linkish small" onClick={() => setCalc(!calc)}>{calc ? 'Cerrar calculadora' : 'Calcular una puntuación'}</button>}
      before={calc && <Calculator cs={cs} models={models} valuesOf={valuesOf} setValuesOf={setValuesOf} total={total} />}
      action={(c, k) => models[k]?.model && (
        <button type="button" className="linkish small" onClick={() => setOpen(open === k ? null : k)}>{open === k ? 'Ocultar' : 'Ver fórmula'}</button>
      )}
      below={(c, k) => open === k && models[k]?.model && (
        <FormulaView model={models[k].model} points={c.points} values={models[k]?.parsed ? valuesOf(k) : undefined} onValues={setValuesOf(k)} />
      )} />
  )
}

// One row per criterion: the symbols of its formula that the text leaves open (what the bidder
// offers, the other offers), or for a judged one the points expected; its score capped to
// [0, points]; the total at the foot.
function Calculator({ cs, models, valuesOf, setValuesOf, total }) {
  let sum = 0, missing = 0
  const rows = cs.map((c, k) => {
    const m = models[k]
    const vs = valuesOf(k)
    let score = null, open = []
    if (m?.parsed) {
      open = freeSymbols(m.model, m.parsed).filter((v) => v.kind !== 'constant' && v.kind !== 'output' && !(v.value != null && v.kind === 'parameter'))
      try { score = evaluate(m.parsed.ast, vs) } catch { score = null }
    } else score = vs.estimate ?? null
    if (score != null && Number.isFinite(score)) score = Math.max(0, c.points ? Math.min(c.points, score) : score)
    else score = null
    if (score == null) missing++
    else sum += score
    return { c, k, m, vs, score, open }
  })
  const set = (k, vs, sym) => (e) => setValuesOf(k)({ ...vs, [sym]: e.target.value === '' ? null : Number(e.target.value) })
  return (
    <div className="cr-calc">
      {rows.map(({ c, k, m, vs, score, open }) => (
        <div key={k} className="cr-calc-row">
          <div className="cr-calc-name">{c.name}</div>
          <div className="cr-calc-in">
            {m?.parsed ? open.map((v) => (
              <label key={v.symbol} title={v.meaning || v.symbol}>
                <Tex>{symbolTex(v.symbol)}</Tex>
                <span className="cr-calc-mean">{v.meaning || ''}{v.unit ? ` (${v.unit})` : ''}</span>
                <input type="number" step="any" className="fx-in" value={vs[v.symbol] ?? ''} min={v.min ?? undefined} max={v.max ?? undefined} onChange={set(k, vs, v.symbol)} />
              </label>
            )) : (
              <label><span className="cr-calc-mean muted">{c.subtype === 'JUDGEMENT' ? 'Puntos que esperas del comité' : 'Puntos estimados (sin fórmula leída)'}</span>
                <input type="number" step="any" className="fx-in" value={vs.estimate ?? ''} min={0} max={c.points ?? undefined} onChange={set(k, vs, 'estimate')} />
              </label>
            )}
          </div>
          <b className="cr-calc-score">{score != null ? fmtNum(score) : '—'}<span className="muted"> / {c.points != null ? fmtNum(c.points) : '—'}</span></b>
        </div>
      ))}
      <div className="cr-calc-row cr-calc-total">
        <div className="cr-calc-name">Total{missing ? <span className="muted small"> · faltan {missing} {missing === 1 ? 'criterio' : 'criterios'}</span> : null}</div>
        <div />
        <b className="cr-calc-score">{fmtNum(sum)}<span className="muted"> / {fmtNum(total)}</span></b>
      </div>
    </div>
  )
}

