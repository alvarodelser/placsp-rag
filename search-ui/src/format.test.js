import { describe, expect, it } from 'vitest'
import { compact, dateShort, dmy, money, num, pct } from './format.js'

describe('format', () => {
  it('money', () => {
    expect(money(null)).toBe(null)
    expect(money('')).toBe(null)
    expect(money(1234567)).toMatch(/1\.234\.567\s€/)
  })
  it('compact', () => {
    expect(compact(null)).toBe(null)
    expect(compact(0)).toBe('0')
    expect(compact(950)).toBe('950')
    expect(compact(1234)).toBe('1.2k')
    expect(compact(12345)).toBe('12k')
    expect(compact(2_500_000)).toBe('2.5M')
  })
  it('num and pct', () => {
    expect(num(1234.56)).toMatch(/^1\.?234,6$/)
    expect(num(null)).toBe('0')
    expect(pct(0.423)).toBe('42 %')
  })
  it('dmy', () => {
    expect(dmy('2026-03-04')).toBe('04/03/2026')
    expect(dmy({ date: '2026-03-04T10:00:00' })).toBe('04/03/2026')
    expect(dmy('sin fecha')).toBe('sin fecha')
    expect(dmy(null)).toBe('')
  })
  it('dateShort', () => {
    expect(dateShort(null)).toBe(null)
    expect(dateShort('2026-03-04')).toMatch(/2026/)
    expect(dateShort('not a date')).toBe('not a date')
  })
})
