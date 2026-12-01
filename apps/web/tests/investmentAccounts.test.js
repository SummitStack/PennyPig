import { describe, expect, it } from 'vitest'
import { mapPlaidAccountType, plaidAccountOnBudget } from '../src/lib/supabaseServer'
import { startingBalanceEntry } from '../src/lib/startingBalance'
import { excludedFromBudget, isTrackingOnly } from '../src/lib/trackingAccounts'
import { computeReadyToAssign } from '../src/lib/budgetMath'
import { reviewQueue } from '../src/lib/weeklyReview'
import { currentNetWorth } from '../src/lib/reportMath'

describe('Plaid investment accounts', () => {
  it('maps brokerage and retirement accounts to Investment', () => {
    for (const subtype of ['401k', 'ira', 'roth', 'brokerage', 'hsa', '529', 'stock plan', 'other']) {
      expect(mapPlaidAccountType('investment', subtype)).toBe('investment')
    }
    expect(mapPlaidAccountType('brokerage', 'brokerage')).toBe('investment')
    expect(mapPlaidAccountType(undefined, '401k')).toBe('investment')
  })
  it('leaves bank, card and loan accounts as they were', () => {
    expect(mapPlaidAccountType('depository', 'checking')).toBe('checking')
    expect(mapPlaidAccountType('depository', 'hsa')).toBe('other')
    expect(mapPlaidAccountType('credit', 'credit card')).toBe('credit')
    expect(mapPlaidAccountType('loan', 'mortgage')).toBe('loan')
    expect(mapPlaidAccountType('loan', 'student')).toBe('loan')
  })
  it('links investment accounts off budget', () => {
    expect(plaidAccountOnBudget('investment')).toBe(false)
    expect(plaidAccountOnBudget('brokerage')).toBe(false)
    expect(plaidAccountOnBudget('depository')).toBe(true)
  })
})

describe('starting balance for an investment account', () => {
  it('never reaches Ready to Assign', () => {
    expect(startingBalanceEntry({ type: 'investment', balance: 25000, importedSum: 0 })).toEqual({
      amount: 25000,
      inflow: true,
      excludeFromBudget: true,
    })
  })
})

describe('tracking-only accounts', () => {
  const brokerage = { id: 'brk', type: 'investment', balance: 25000, onBudget: false }
  const checking = { id: 'chk', type: 'checking', balance: 1000, onBudget: true }
  const card = { id: 'card', type: 'credit', balance: 300, onBudget: true }
  const categories = [
    { id: 'inc', name: 'Other Income', type: 'income', parentId: null },
    { id: 'living', name: 'Living', type: 'expense', parentId: null },
    { id: 'food', name: 'Groceries', type: 'expense', parentId: 'living' },
  ]
  const byId = { brk: brokerage, chk: checking }
  // Rows as the store maps them: a dividend Plaid guessed as income, and a buy.
  const raw = [
    { id: 'pay', account_id: 'chk', date: '2026-11-02', amount: -2000, category_id: 'inc' },
    { id: 'div', account_id: 'brk', date: '2026-11-05', amount: -120, category_id: 'inc' },
    { id: 'buy', account_id: 'brk', date: '2026-11-06', amount: 500, category_id: null },
  ]
  const transactions = raw.map((r) => ({
    id: r.id,
    accountId: r.account_id,
    date: r.date,
    amount: r.amount,
    categoryId: r.category_id,
    cleared: true,
    excludeFromBudget: excludedFromBudget(r, byId[r.account_id]),
  }))

  it('marks only rows in off-budget accounts', () => {
    expect(isTrackingOnly(brokerage)).toBe(true)
    expect(isTrackingOnly(checking)).toBe(false)
    expect(transactions.map((t) => t.excludeFromBudget)).toEqual([false, true, true])
    expect(excludedFromBudget({ exclude_from_budget: true }, checking)).toBe(true)
  })

  it('keeps dividends out of Ready to Assign', () => {
    const rta = computeReadyToAssign({ categories, transactions, budgetsByMonth: {}, month: '2026-11' })
    expect(rta).toBe(2000)
  })

  it('keeps investment activity out of the weekly review', () => {
    const q = reviewQueue({ transactions, reviewedThrough: '2026-11-01', today: '2026-11-30' })
    expect(q.map((t) => t.id)).toEqual(['pay'])
  })

  it('counts the investment balance as an asset in net worth', () => {
    expect(currentNetWorth([checking, card, brokerage])).toBe(1000 - 300 + 25000)
  })
})
