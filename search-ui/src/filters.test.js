import { describe, it, expect } from 'vitest'
import {
  EMPTY, EMPTY_GROUP, EXPLORE, todayISO, presetRange, presetDeadlineRange, activeFilterList, budgetToPos,
  posToBudget, removeValues, stateToParams, groupParams, termsToParams, updatedFrom, removeFromGroup,
  countActive, isOpenOnly, freshnessLabel, notApplicable, applyNote, inapplicable, naShort, cleanGroup,
  criteriaOf, narrowTo,
} from './filters.js'

const ref = new Date('2025-06-23T00:00:00Z')

describe('EXPLORE preset', () => {
  it('is one condición with PUB+PRE, by relevance, freshness 4 months', () => {
    expect(EXPLORE.groups).toHaveLength(1)
    expect(EXPLORE.groups[0].status).toEqual(['PUB', 'PRE'])
    expect(EXPLORE.sort).toBe('')
    expect(EXPLORE.groups[0].updated_months).toBe(4)
  })
})

describe('stateToParams', () => {
  it('gives each filtro its own freshness, an older state’s one value to all, none to an exclusion', () => {
    const own = JSON.parse(stateToParams({ ...EMPTY, groups: [{ ...EMPTY_GROUP, updated_months: 1 }, { ...EMPTY_GROUP, updated_months: 0 }] }, ref).filter)
    expect(own.groups).toEqual([{ updated_from: '2025-05-23' }, {}])
    const old = { groups: [{ status: ['PUB'] }, { cpv: ['45'], negate: true }], updated_months: 1 }
    expect(JSON.parse(stateToParams(old, ref).filter).groups).toEqual([{ status: ['PUB'], updated_from: '2025-05-23' }, { cpv: ['45'], negate: true }])
  })
  it('sends the whole expression as one JSON filter', () => {
    const p = stateToParams(EXPLORE, ref)
    expect(p.sort).toBeUndefined()
    expect(stateToParams({ ...EXPLORE, sort: 'updated desc' }, ref).sort).toBe('updated desc')
    expect(JSON.parse(p.filter)).toEqual({
      groups: [{ status: ['PUB', 'PRE'], updated_from: '2025-02-23' }],
    })
  })
  it('keeps several groups and their soft criteria, dropping soft flags on empty criteria', () => {
    const g1 = { ...EMPTY_GROUP, cpv: ['45'], soft: { cpv: 0.3, nuts: 0.5 }, updated_months: 0 }
    const g2 = { ...EMPTY_GROUP, budget_min: '1000', updated_months: 0 }
    const f = JSON.parse(stateToParams({ ...EMPTY, groups: [g1, g2] }, ref).filter)
    expect(f).toEqual({ groups: [{ cpv: ['45'], soft: { cpv: 0.3 } }, { budget_min: '1000' }] })
  })
})

describe('groupParams', () => {
  it('flattens strict criteria only, plus freshness', () => {
    const g = { ...EMPTY_GROUP, cpv: ['45'], status: ['PUB'], soft: { cpv: 0.3 } }
    expect(groupParams(g, 1, ref)).toEqual({ status: ['PUB'], updated_from: '2025-05-23' })
  })
})

describe('termsToParams', () => {
  it('drops blank terms', () => {
    expect(termsToParams([{ text: '  ', target: 'all' }])).toEqual({})
    expect(JSON.parse(termsToParams([{ text: ' obras ', target: 'all' }, { text: 'acme', target: 'company' }]).terms))
      .toEqual([{ text: 'obras', target: 'all' }, { text: 'acme', target: 'company' }])
  })
})

describe('updatedFrom', () => {
  it('is empty for no limit', () => {
    expect(updatedFrom(0, ref)).toBe('')
    expect(updatedFrom(12, ref)).toBe('2024-06-23')
  })
  it('labels the presets', () => {
    expect([1, 4, 12, 24, 0].map(freshnessLabel)).toEqual(['1 mes', '4 meses', '1 año', '2 años', 'Sin límite'])
  })
})

describe('presetRange', () => {
  it('computes day/week/month/year windows in UTC', () => {
    expect(presetRange('day', ref)).toEqual({ pub_from: '2025-06-22', pub_to: '2025-06-23' })
    expect(presetRange('week', ref)).toEqual({ pub_from: '2025-06-16', pub_to: '2025-06-23' })
    expect(presetRange('year', ref)).toEqual({ pub_from: '2024-06-23', pub_to: '2025-06-23' })
    expect(presetRange('month', ref)).toEqual({ pub_from: '2025-05-23', pub_to: '2025-06-23' })
  })
  it('clears the range for "all"', () => {
    expect(presetRange('all', ref)).toEqual({ pub_from: '', pub_to: '' })
  })
})

describe('presetDeadlineRange', () => {
  it('sets a minimum plazo left, or clears it', () => {
    expect(presetDeadlineRange('week', ref)).toEqual({ deadline_from: '2025-06-30', deadline_to: '' })
    expect(presetDeadlineRange('quarter', ref)).toEqual({ deadline_from: '2025-09-23', deadline_to: '' })
    expect(presetDeadlineRange('all', ref)).toEqual({ deadline_from: '', deadline_to: '' })
  })
  it('recognises the open-only status condition', () => {
    expect(isOpenOnly(EXPLORE.groups[0])).toBe(true)
    expect(isOpenOnly({ ...EMPTY_GROUP, status: ['PUB'] })).toBe(false)
  })
})

describe('activeFilterList', () => {
  it('is empty for an empty group', () => {
    expect(activeFilterList(EMPTY_GROUP)).toEqual([])
    expect(countActive(EMPTY)).toBe(0)
  })
  it('lists each status value', () => {
    expect(activeFilterList(EXPLORE.groups[0])).toEqual([
      { field: 'status', value: 'PUB' },
      { field: 'status', value: 'PRE' },
    ])
  })
  it('includes dates and budget entries', () => {
    const list = activeFilterList({ ...EMPTY_GROUP, pub_from: '2024-01-01', budget_min: '1000' })
    expect(list.map((e) => e.field)).toEqual(['pub', 'budget'])
  })
})

describe('removeFromGroup', () => {
  it('drops the soft flag when a criterion empties', () => {
    const g = { ...EMPTY_GROUP, cpv: ['45'], budget_min: '5', soft: { cpv: 0.3, budget: 0.2 } }
    expect(removeFromGroup(g, 'cpv', '45').soft).toEqual({ budget: 0.2 })
    const b = removeFromGroup(g, 'budget', 'x')
    expect([b.budget_min, b.budget_max, b.soft]).toEqual(['', '', { cpv: 0.3 }])
  })
})

describe('removeValues', () => {
  it('removes a single value', () => {
    expect(removeValues(['1', '2', '3'], '2')).toEqual(['1', '3'])
  })
  it('removes a whole set of values (grouped chip)', () => {
    expect(removeValues(['1', '2', '8', '3'], ['1', '2', '8'])).toEqual(['3'])
  })
  it('ignores values not present and tolerates empty input', () => {
    expect(removeValues(['1'], ['9'])).toEqual(['1'])
    expect(removeValues(undefined, '1')).toEqual([])
  })
})

describe('budget log scale', () => {
  it('maps endpoints to 0 and 1', () => {
    expect(budgetToPos(1000)).toBeCloseTo(0)
    expect(budgetToPos(100000000)).toBeCloseTo(1)
  })
  it('clamps out-of-range inputs', () => {
    expect(budgetToPos(100)).toBeCloseTo(0)
    expect(budgetToPos(1e12)).toBeCloseTo(1)
  })
  it('round-trips within 1%', () => {
    for (const v of [5000, 50000, 1000000, 20000000]) {
      const back = posToBudget(budgetToPos(v))
      expect(Math.abs(back - v) / v).toBeLessThan(0.01)
    }
  })
})

describe('day-precise date helpers', () => {
  it('counts days, finds month ends and spans months', async () => {
    const { addDays, daysBetween, monthEnd, monthSpan, fmtDay } = await import('./filters.js')
    expect(addDays('2026-02-27', 2)).toBe('2026-03-01')
    expect(daysBetween('2026-01-01', '2026-12-31')).toBe(364)
    expect(monthEnd('2024-02')).toBe('2024-02-29')
    expect(monthEnd('2026-12')).toBe('2026-12-31')
    expect(monthSpan(-1, 3, new Date(Date.UTC(2026, 0, 15)))).toEqual(['2025-12', '2026-01', '2026-02'])
    expect(fmtDay('2026-12-02')).toBe('2 dic 2026')
  })
})

describe('date chips', () => {
  it('read as days, open ends in words', async () => {
    const { rangeLabel } = await import('./filters.js')
    expect(rangeLabel('2026-11-25', '2026-12-02')).toBe('25 nov 2026 – 2 dic 2026')
    expect(rangeLabel('2027-01-02', '')).toBe('desde 2 ene 2027')
    expect(rangeLabel('', '2026-12-02')).toBe('hasta 2 dic 2026')
  })
})

describe('exclusion filtros', () => {
  it('send negate and drop their soft criteria', () => {
    const state = { ...EMPTY, groups: [
      { ...EMPTY_GROUP, status: ['PUB'], updated_months: 0 },
      { ...EMPTY_GROUP, cpv: ['45000000'], soft: { cpv: 0.3 }, negate: true },
    ] }
    const f = JSON.parse(stateToParams(state).filter)
    expect(f.groups).toEqual([{ status: ['PUB'] }, { cpv: ['45000000'], negate: true }])
  })
})

describe('one filter, two views', () => {
  it('says which criteria do not apply in the network or in licitaciones, and why', () => {
    const g = { ...EMPTY_GROUP, status: ['PUB'], cpv: ['45000000'], cypher: [{ label: 'x', where: 'true' }], company: ['B1'], company_role: 'bid' }
    expect(notApplicable('graph', 'status', g)).toMatch(/solo tiene contratos adjudicados/)
    expect(notApplicable('graph', 'updated')).toMatch(/última actualización no aplica/)
    expect(notApplicable('graph', 'cpv', g)).toBeNull()
    expect(notApplicable('search', 'cypher', g)).toMatch(/solo se aplican en la red/)
    expect(notApplicable('search', 'company', g)).toMatch(/Licitó/)
    expect(notApplicable('search', 'company', { ...g, company_role: 'won' })).toMatch(/solo hay ganadora/)   // PUB: no winner yet
    expect(notApplicable('search', 'company', { ...g, company_role: 'won', status: ['ADJ', 'RES'] })).toBeNull()
    expect(notApplicable('search', 'company', { ...g, company_role: 'won', status: [] })).toBeNull()
    expect(inapplicable('graph', g)).toEqual(['status'])
    expect(inapplicable('search', g)).toEqual(['company', 'cypher'])
    expect(naShort('graph')).toBe('no aplica en la red')
    expect(naShort('search')).toBe('no aplica en licitaciones')
  })

  it('notes what applies differently: flexible is strict in the network, any company is the adjudicataria', () => {
    const g = { ...EMPTY_GROUP, cpv: ['45'], company: ['B1'], soft: { cpv: 0.3 } }
    expect(applyNote('graph', 'cpv', g)).toMatch(/obligatorio/)
    expect(applyNote('search', 'cpv', g)).toBeNull()
    expect(applyNote('graph', 'cpv', { ...g, negate: true })).toBeNull()
    expect(applyNote('search', 'company', g)).toMatch(/adjudicataria/)
  })

  it('sends the search the award range and the adjudicataria, never Cypher or a bidder', () => {
    const g = { ...EMPTY_GROUP, award_from: '2025-01-01', company: ['B1'], company_role: 'won', cypher: [{ label: 'x', where: 'true' }] }
    expect(cleanGroup(g)).toEqual({ award_from: '2025-01-01', company: ['B1'] })
    expect(groupParams({ ...g, company_role: 'bid' })).toEqual({ award_from: '2025-01-01' })
    expect(activeFilterList(g)).toContainEqual({ field: 'award', value: 'desde 1 ene 2025' })
    expect(criteriaOf(g)).toEqual(['award', 'company', 'cypher'])
    expect(removeFromGroup(g, 'award', 'x').award_from).toBe('')
  })

  it('narrows to an authority keeping the rest, or to a company as adjudicataria without what cannot hold', () => {
    const state = { ...EMPTY, updated_months: 4, groups: [
      { ...EMPTY_GROUP, status: ['PUB'], authority: ['A0'], cpv: ['45'], deadline_from: '2026-12-20', soft: { status: 0.3, authority: 0.2 } },
      { ...EMPTY_GROUP, cpv: ['90'], negate: true },
    ] }
    const a = narrowTo(state, { kind: 'authority', id: 'L1', name: 'Ayto' })
    expect(a.groups[0]).toMatchObject({ authority: ['L1'], status: ['PUB'], cpv: ['45'], labels: { L1: 'Ayto' }, soft: { status: 0.3 } })
    expect(a.groups[1]).toBe(state.groups[1])
    expect(a.groups[0].updated_months).toBe(4)
    const c = narrowTo(state, { kind: 'company', id: 'B1', name: 'SA' })
    expect(c.groups[0]).toMatchObject({ company: ['B1'], company_role: 'won', status: [], deadline_from: '', cpv: ['45'], soft: { authority: 0.2 } })
    expect(c.groups[0].updated_months).toBe(0)
    const only = narrowTo({ ...EMPTY, groups: [{ ...EMPTY_GROUP, cpv: ['90'], negate: true }] }, { kind: 'authority', id: 'L1' })
    expect(only.groups[0]).toMatchObject({ authority: ['L1'], negate: false })
  })
})
