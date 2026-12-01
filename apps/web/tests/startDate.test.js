import { describe, expect, it } from 'vitest'
import { historyDaysFor, PLAID_MAX_DAYS, startDateOf, startIsBeyondPlaid, startMonthChoices } from '../src/lib/startDate'

describe('start date', () => {
  it('turns a month into its 1st', () => {
    expect(startDateOf('2026-03')).toBe('2026-03-01')
    expect(startDateOf(null)).toBeNull()
    expect(startDateOf('bad')).toBeNull()
  })

  it('asks Plaid for history back to the start, inclusive', () => {
    expect(historyDaysFor('2026-12', '2026-12-01')).toBe(1)
    expect(historyDaysFor('2026-11', '2026-12-01')).toBe(31)
    expect(historyDaysFor('2026-01', '2026-12-01')).toBe(335)
  })

  it('caps at 730 days and uses the max with no start', () => {
    expect(historyDaysFor('2020-01', '2026-12-01')).toBe(PLAID_MAX_DAYS)
    expect(historyDaysFor(null, '2026-12-01')).toBe(PLAID_MAX_DAYS)
    expect(startIsBeyondPlaid('2020-01', '2026-12-01')).toBe(true)
    expect(startIsBeyondPlaid('2025-01', '2026-12-01')).toBe(false)
  })

  it('offers two years of months, more when older history is loaded', () => {
    const plain = startMonthChoices('2026-12-01')
    expect(plain[0]).toBe('2026-12')
    expect(plain[plain.length - 1]).toBe('2024-12')
    expect(plain).toHaveLength(25)
    const older = startMonthChoices('2026-12-01', [{ date: '2023-05-10' }, { date: '2026-11-02' }])
    expect(older[older.length - 1]).toBe('2023-05')
  })
})
