// The shared filter (filters.js) as the network's graph_filter (red/model.js, last section).
import { describe, it, expect } from 'vitest'
import { EMPTY, EMPTY_GROUP } from '../filters.js'
import { filterToGraphFilter, graphFilterToGroup, graphIgnored, groupToGraphFilter } from './model.js'

describe('filterToGraphFilter', () => {
  it('is flat for one filtro, without what the network does not have, flexible criteria strict', () => {
    const state = { ...EMPTY, updated_months: 4, groups: [{ ...EMPTY_GROUP, cpv: ['45000000'], status: ['PUB'], result: ['1'],
      deadline_from: '2026-12-20', pub_from: '2025-01-01', award_to: '2025-12-31', soft: { cpv: 0.3 } }] }
    expect(filterToGraphFilter(state)).toEqual({ cpv: ['45000000'], pub_from: '2025-01-01', award_to: '2025-12-31' })
    expect(graphIgnored(state)).toEqual(['status', 'result', 'deadline'])
    expect(filterToGraphFilter(EMPTY)).toEqual({})
  })

  it('is an OR of groups with exclusions when there are several filtros', () => {
    const state = { ...EMPTY, groups: [
      { ...EMPTY_GROUP, cpv: ['45'] }, { ...EMPTY_GROUP, nuts: ['ES30'], cypher: [{ label: 'Solo', where: 'true' }] },
      { ...EMPTY_GROUP, procedure: ['6'], negate: true }, { ...EMPTY_GROUP, status: ['PUB'], negate: true },   // nothing left: dropped
    ] }
    expect(filterToGraphFilter(state)).toEqual({ groups: [
      { cpv: ['45'] }, { nuts: ['ES30'], cypher: [{ label: 'Solo', where: 'true' }] }, { procedure: ['6'], negate: true },
    ] })
    expect(filterToGraphFilter({ ...EMPTY, groups: [{ ...EMPTY_GROUP, cpv: ['90'], negate: true }] }))
      .toEqual({ groups: [{ cpv: ['90'], negate: true }] })
  })

  it('reads the model\'s date_from/date_to as the award range, and publication as its own', () => {
    expect(graphFilterToGroup({ date_from: '2025-01-01', date_to: '2025-12-31', pub_from: '2024-06-01' }).group)
      .toMatchObject({ award_from: '2025-01-01', award_to: '2025-12-31', pub_from: '2024-06-01', pub_to: '' })
    expect(groupToGraphFilter({ award_from: '2025-01-01', pub_to: '2025-02-01' })).toEqual({ award_from: '2025-01-01', pub_to: '2025-02-01' })
  })
})
