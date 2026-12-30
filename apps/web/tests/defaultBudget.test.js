import { describe, expect, it } from 'vitest'
import {
  DEFAULT_BUDGET_KEY,
  defaultRowsFor,
  defaultsFromMonth,
  initialBudgetMonth,
  isMonthKey,
  shouldFillFromDefaults,
  splitDefaultRows,
} from '../src/lib/defaultBudget'
import { CATEGORY_SEED_VERSION, seedLeafRows, seedGroupRows } from '../src/lib/categorySeed'
import { suggestedLeavesForGroupName } from '../src/lib/budgetCatalog'

describe('default budget', () => {
  it('keeps the default key apart from real months', () => {
    expect(isMonthKey('2026-12')).toBe(true)
    expect(isMonthKey(DEFAULT_BUDGET_KEY)).toBe(false)
    expect(isMonthKey('opening:2026-12')).toBe(false)
    const { defaults, months } = splitDefaultRows([
      { month_year: 'default', category_id: 'a', amount: 5 },
      { month_year: '2026-12', category_id: 'a', amount: 7 },
    ])
    expect(defaults).toHaveLength(1)
    expect(months).toHaveLength(1)
  })

  it('finds the initial budget month: the start month, else the first month with amounts', () => {
    const budgets = {
      'opening:2026-11': { a: 100 },
      '2026-10': { a: 0 },
      '2026-11': { a: 50 },
      '2026-12': { a: 60 },
      default: { a: 1 },
    }
    expect(initialBudgetMonth(budgets, '2026-12')).toBe('2026-12')
    expect(initialBudgetMonth(budgets, null)).toBe('2026-11')
    expect(initialBudgetMonth({}, null)).toBe(null)
  })

  it('builds defaults from the non-zero amounts of a month', () => {
    expect(defaultsFromMonth({ a: 100, b: 0, c: '25.5' })).toEqual({ a: 100, c: 25.5 })
  })

  it('fills only empty months from this month on, never month 0', () => {
    const defaults = { a: 100 }
    const base = { todayMonth: '2027-01', monthHasRows: false, defaults }
    expect(shouldFillFromDefaults({ ...base, month: '2027-01' })).toBe(true)
    expect(shouldFillFromDefaults({ ...base, month: '2027-02' })).toBe(true)
    // Past months keep what was assigned.
    expect(shouldFillFromDefaults({ ...base, month: '2026-12' })).toBe(false)
    // A month that already has amounts (edited or filled) is left alone.
    expect(shouldFillFromDefaults({ ...base, month: '2027-01', monthHasRows: true })).toBe(false)
    expect(shouldFillFromDefaults({ ...base, month: '2027-01', isMonthZero: true })).toBe(false)
    expect(shouldFillFromDefaults({ ...base, month: '2027-01', defaults: { a: 0 } })).toBe(false)
  })

  it('writes month rows only for categories that still exist', () => {
    const rows = defaultRowsFor({
      defaults: { a: 100, gone: 20, z: 0 },
      monthKey: '2027-01',
      userId: 'u',
      categoryIds: ['a', 'z'],
    })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ user_id: 'u', category_id: 'a', amount: 100, month_year: '2027-01' })
  })
})

describe('College Savings goal', () => {
  const existing = [
    { id: 'n', name: 'Needs', type: 'expense', parentId: null },
    { id: 's', name: 'Savings Goals', type: 'expense', parentId: null },
    { id: 'home', name: 'Home', type: 'expense', parentId: 'n' },
  ]

  it('is seeded under Savings Goals for new budgets', () => {
    const leaf = seedLeafRows(existing, 'u').find((l) => l.name === 'College Savings')
    expect(leaf).toMatchObject({ parent_id: 's', type: 'expense' })
  })

  it('is the only thing a budget that already ran the version 2 seed gets', () => {
    expect(CATEGORY_SEED_VERSION).toBe(3)
    expect(seedGroupRows(existing, 'u', 2)).toEqual([])
    expect(seedLeafRows(existing, 'u', 2).map((l) => l.name)).toEqual(['College Savings'])
    expect(seedLeafRows(existing, 'u', 3)).toEqual([])
  })

  it('is suggested when adding a savings goal', () => {
    expect(suggestedLeavesForGroupName('Savings Goals')).toContain('College Savings')
  })
})
