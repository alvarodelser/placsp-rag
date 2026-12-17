/**
 * ProcedureAxis — Procedimiento facet laid out along a concurrence axis
 * (más concurrencia → más directo). On-axis groups render in order down a
 * gradient bar, its two ends labelled; off-axis groups (e.g. Otros) sit on a separate row below.
 */
import GroupCard from './GroupCard.jsx'

function Card({ group, value, counts, onChange }) {
  return <GroupCard group={group} value={value} counts={counts} onChange={onChange} />
}

export default function ProcedureAxis({ groups, value = [], counts = {}, onChange }) {
  const onAxis = groups.filter((g) => g.axis !== false)
  const offAxis = groups.filter((g) => g.axis === false)

  return (
    <div className="pa-wrap">
      <span className="pa-end top">▲ más concurrencia</span>
      <div className="pa-strip">
        {onAxis.map((g) => (
          <Card key={g.key} group={g} value={value} counts={counts} onChange={onChange} />
        ))}
      </div>
      <span className="pa-end bottom">▼ más directo</span>
      {offAxis.length > 0 && (
        <div className="pa-offaxis">
          {offAxis.map((g) => (
            <Card key={g.key} group={g} value={value} counts={counts} onChange={onChange} />
          ))}
        </div>
      )}
    </div>
  )
}
