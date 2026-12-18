// search-ui/src/graphNodes.js — what each kind of graph node is called and how it is coloured, shared by
// the network (Red), the profiles and the pilot.
export const NODE = {
  Tender:              { es: 'Expediente',           color: '#374151' },
  Organization:        { es: 'Organización',         color: '#16a34a' },
  Company:             { es: 'Empresa',              color: '#16a34a' },
  Authority:           { es: 'Órgano de contratación', color: '#2563eb' },
  JointVenture:        { es: 'UTE',                  color: '#16a34a' },
  Lot:                 { es: 'Lote',                 color: '#c47d0e' },
  AwardCriterion:      { es: 'Criterio',             color: '#8b5cf6' },
  Requirement:         { es: 'Requisito',            color: '#d14d72' },
  Qualification:       { es: 'Acreditación',         color: '#d14d72' },
  Guarantee:           { es: 'Garantía',             color: '#64748b' },
  ExecutionCondition:  { es: 'Condición ejecución',  color: '#64748b' },
  Bid:                 { es: 'Oferta',               color: '#1a7a4d' },
  Result:              { es: 'Resultado',            color: '#1a7a4d' },
  Contract:            { es: 'Contrato',             color: '#1a7a4d' },
  Modification:        { es: 'Modificación',         color: '#b45309' },
  Penalty:             { es: 'Penalidad',            color: '#64748b' },
  Deliverable:         { es: 'Entregable',           color: '#64748b' },
  TeamProfile:         { es: 'Perfil equipo',        color: '#64748b' },
  TechnicalRequirement:{ es: 'Requisito técnico',    color: '#64748b' },
  Document:            { es: 'Documento',            color: '#475569' },
  Notice:              { es: 'Anuncio',              color: '#94a3b8' },
  Sector:              { es: 'Sector (CPV)',         color: '#a3a3a3' },
}
// Never drawn on a graph: they are read in the tender's lists, and on a map they only crowd it.
export const NOT_DRAWN = new Set(['Requirement', 'TechnicalRequirement', 'Qualification', 'Sector'])

export const nodeInfo = (label) => NODE[label] || { es: label, color: '#94a3b8' }
