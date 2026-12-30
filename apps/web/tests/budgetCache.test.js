import { describe, expect, it } from 'vitest'
import { computeAvailability, computeReadyToAssign, leafActivity } from '../src/lib/budgetMath'

const categories = [
  { id: 'needs', name: 'Needs', type: 'expense', parentId: null, isSystem: true },
  { id: 'food', name: 'Groceries', type: 'expense', parentId: 'needs' },
  { id: 'gas', name: 'Gas', type: 'expense', parentId: 'needs' },
  { id: 'pay', name: 'Paycheck', type: 'income', parentId: null },
]
const transactions = [
  { id: 'i', accountId: 'a', date: '2027-01-02', amount: -1000, categoryId: 'pay', cleared: true },
  { id: 't1', accountId: 'a', date: '2027-01-05', amount: 120, categoryId: 'food', cleared: true },
  { id: 't2', accountId: 'a', date: '2027-01-06', amount: 50, categoryId: 'gas', cleared: false },
  { id: 's', accountId: 'a', date: '2027-01-07', amount: 80, isSplit: true, cleared: true },
  {
    id: 'r', accountId: 'a', date: '2027-01-09', amount: -30, categoryId: null, cleared: true,
    reimbursementCredits: [{ categoryId: 'food', amount: 20 }],
  },
]
const splitsByTxn = { s: [{ transactionId: 's', categoryId: 'food', amount: 30 }, { transactionId: 's', categoryId: 'gas', amount: 50 }] }

describe('cached budget math', () => {
  it('adds up every category in one pass the same way as before', () => {
    const args = { month: '2027-01', transactions, splitsByTxn, categories }
    expect(leafActivity({ ...args, categoryId: 'food' })).toBe(120 + 30 - 20)
    expect(leafActivity({ ...args, categoryId: 'gas' })).toBe(50) // uncleared gas left out
    expect(leafActivity({ ...args, categoryId: 'pay' })).toBe(0)
    expect(leafActivity({ ...args, categoryId: 'missing' })).toBe(0)
  })

  it('reuses a result for the same inputs and recomputes when an input changes', () => {
    const budgetsByMonth = { '2027-01': { food: 200, gas: 100 } }
    const base = { categories, transactions, budgetsByMonth, splitsByTxn, endMonth: '2027-01' }
    const first = computeAvailability(base)
    expect(computeAvailability({ ...base })).toBe(first)
    expect(first.available['2027-01'].food).toBe(200 - 130)

    const changed = computeAvailability({ ...base, budgetsByMonth: { '2027-01': { food: 300, gas: 100 } } })
    expect(changed).not.toBe(first)
    expect(changed.available['2027-01'].food).toBe(300 - 130)

    const moreSpend = computeAvailability({
      ...base,
      transactions: [...transactions, { id: 't3', accountId: 'a', date: '2027-01-10', amount: 70, categoryId: 'food', cleared: true }],
    })
    expect(moreSpend.available['2027-01'].food).toBe(200 - 200)
  })

  it('recomputes Ready to assign when budgets change', () => {
    const base = { categories, transactions, budgetsByMonth: { '2027-01': { food: 200 } }, splitsByTxn, month: '2027-01' }
    const before = computeReadyToAssign(base)
    const after = computeReadyToAssign({ ...base, budgetsByMonth: { '2027-01': { food: 250 } } })
    expect(after).toBe(before - 50)
  })
})
