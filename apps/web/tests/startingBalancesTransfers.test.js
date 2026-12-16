import { describe, expect, it } from 'vitest'
import {
  computeAvailability,
  computeReadyToAssign,
  incomeForMonth,
  monthSpending,
  openingFunds,
} from '../src/lib/budgetMath'
import { incomeVsExpense, monthlyTrend, spendingByCategory } from '../src/lib/reportMath'
import { applyReimbursements } from '../src/lib/reimbursements'
import {
  budgetKey,
  findTransferPair,
  isStartingBalance,
  offReport,
  openingKey,
  openingMonth,
  transferTargets,
} from '../src/lib/txnKinds'
import { seedGroupRows, seedLeafRows } from '../src/lib/categorySeed'
import { DEFAULT_LEAVES_BY_GROUP } from '../src/lib/budgetCatalog'

const categories = [
  { id: 'inc', name: 'Salary', type: 'income', parentId: null },
  { id: 'other-inc', name: 'Other Income', type: 'income', parentId: null },
  { id: 'living', name: 'Living', type: 'expense', parentId: null },
  { id: 'food', name: 'Groceries', type: 'expense', parentId: 'living' },
  { id: 'savings', name: 'Savings Goals', type: 'expense', parentId: null },
  { id: 'ef', name: 'Emergency Fund', type: 'expense', parentId: 'savings' },
  { id: 'work', name: 'Work', type: 'expense', parentId: null },
  { id: 'workexp', name: 'Work Expenses', type: 'expense', parentId: 'work' },
]

describe('txnKinds', () => {
  it('knows month 0 and where its assignments are saved', () => {
    expect(openingMonth('2026-11')).toBe('2026-10')
    expect(openingKey('2026-11')).toBe('opening:2026-11')
    expect(budgetKey('2026-10', '2026-11')).toBe('opening:2026-11')
    expect(budgetKey('2026-11', '2026-11')).toBe('2026-11')
    expect(budgetKey('2026-10', null)).toBe('2026-10')
  })

  it('spots starting balances and rows left out of reports', () => {
    expect(isStartingBalance({ payee: 'Starting balance' })).toBe(true)
    expect(isStartingBalance({ payee: 'Paycheck' })).toBe(false)
    expect(offReport({ payee: 'Starting balance' })).toBe(true)
    expect(offReport({ payee: 'X', offReport: true })).toBe(true)
  })
})

describe('starting balances are money to assign, not income', () => {
  const accounts = [{ id: 'chk', type: 'checking', balance: 1500, onBudget: true }]
  const transactions = [
    // An old-style starting balance still filed under Other Income.
    { id: 'sb', accountId: 'chk', date: '2026-11-03', amount: -1000, payee: 'Starting balance', categoryId: 'other-inc', cleared: true },
    { id: 'pay', accountId: 'chk', date: '2026-11-15', amount: -600, categoryId: 'inc', cleared: true },
    { id: 'g', accountId: 'chk', date: '2026-11-20', amount: 100, categoryId: 'food', cleared: true },
  ]

  it('never counts as income or in reports', () => {
    expect(incomeForMonth(transactions, categories, '2026-11')).toBe(600)
    expect(incomeVsExpense({ transactions, categories, dateFrom: '2026-11-01', dateTo: '2026-11-30' })).toMatchObject({
      income: 600,
      expense: 100,
    })
    expect(monthlyTrend({ transactions, categories, startMonth: '2026-11', endMonth: '2026-11' })[0].income).toBe(600)
  })

  it('still reaches Ready to assign without a start date', () => {
    expect(computeReadyToAssign({ categories, transactions, budgetsByMonth: {}, month: '2026-11' })).toBe(1600)
  })

  it('lands in month 0 with a start date, whatever day the row is dated', () => {
    // Opening counts the starting balance even though it's dated after Nov 1.
    expect(openingFunds({ accounts, transactions, month: '2026-11' }).total).toBe(1000)
    const opening = computeReadyToAssign({ categories, transactions, accounts, budgetsByMonth: {}, month: '2026-10', startMonth: '2026-11' })
    expect(opening).toBe(1000)
    const nov = computeReadyToAssign({ categories, transactions, accounts, budgetsByMonth: {}, month: '2026-11', startMonth: '2026-11' })
    expect(nov).toBe(1600)
  })

  it('carries month 0 assignments into the first month', () => {
    const budgetsByMonth = { 'opening:2026-11': { ef: 700, food: 200 } }
    const args = { categories, transactions, accounts, budgetsByMonth, startMonth: '2026-11' }
    expect(computeReadyToAssign({ ...args, month: '2026-10' })).toBe(100)
    expect(computeReadyToAssign({ ...args, month: '2026-11' })).toBe(700)
    const { available } = computeAvailability({ ...args, endMonth: '2026-11' })
    expect(available['2026-10'].ef).toBe(700)
    expect(available['2026-11'].ef).toBe(700)
    expect(available['2026-11'].food).toBe(100)
  })

  it("ignores assignments saved under month 0's calendar month before it existed", () => {
    const budgetsByMonth = { '2026-10': { ef: 999 } }
    const rta = computeReadyToAssign({ categories, transactions, accounts, budgetsByMonth, month: '2026-11', startMonth: '2026-11' })
    expect(rta).toBe(1600)
  })
})

describe('reimbursable job expense in a category', () => {
  const transactions = applyReimbursements(
    [
      { id: 'pay', accountId: 'chk', date: '2026-11-01', amount: -2000, categoryId: 'inc', cleared: true },
      { id: 'hotel', accountId: 'chk', date: '2026-11-05', amount: 300, payee: 'Marriott', categoryId: 'workexp', reimbursable: true, cleared: true },
      { id: 'back', accountId: 'chk', date: '2026-11-20', amount: -300, payee: 'ACME expense', cleared: true },
    ],
    [{ id: 'm', expenseId: 'hotel', inflowId: 'back', amount: 300 }]
  )

  it('nets to zero in its category once paid back', () => {
    const { available } = computeAvailability({ categories, transactions, budgetsByMonth: {}, endMonth: '2026-11' })
    expect(available['2026-11'].workexp).toBe(0)
    expect(computeReadyToAssign({ categories, transactions, budgetsByMonth: {}, month: '2026-11' })).toBe(2000)
  })

  it('is neither income nor spending in reports', () => {
    expect(incomeForMonth(transactions, categories, '2026-11')).toBe(2000)
    expect(monthSpending({ transactions, categories, month: '2026-11' }).total).toBe(0)
    const byCat = spendingByCategory({ transactions, categories, month: '2026-11' })
    expect(byCat.total).toBe(0)
    expect(monthlyTrend({ transactions, categories, startMonth: '2026-11', endMonth: '2026-11' })[0]).toMatchObject({
      income: 2000,
      expense: 0,
    })
  })
})

describe('transfers', () => {
  const accounts = [
    { id: 'chk', name: 'Checking', type: 'checking', onBudget: true },
    { id: 'sav', name: 'Savings', type: 'savings', onBudget: true },
    { id: 'inv', name: 'Brokerage', type: 'investment', onBudget: false },
    { id: 'old', name: 'Old', type: 'checking', onBudget: true, closed: true },
  ]
  const out = { id: 'o', accountId: 'chk', date: '2026-11-10', amount: 500 }

  it('offers the other open budget accounts', () => {
    expect(transferTargets(out, accounts).map((a) => a.id)).toEqual(['sav'])
  })

  it('pairs with the same amount going the other way, closest date first', () => {
    const rows = [
      out,
      { id: 'far', accountId: 'sav', date: '2026-11-16', amount: -500 },
      { id: 'near', accountId: 'sav', date: '2026-11-11', amount: -500 },
      { id: 'wrongAmt', accountId: 'sav', date: '2026-11-10', amount: -50 },
      { id: 'tooLate', accountId: 'sav', date: '2026-11-30', amount: -500 },
    ]
    expect(findTransferPair(out, 'sav', rows).id).toBe('near')
  })

  it('links up with a one-sided transfer already pointing back', () => {
    const rows = [out, { id: 'half', accountId: 'sav', date: '2026-11-12', amount: -500, transferAccountId: 'chk' }]
    expect(findTransferPair(out, 'sav', rows).id).toBe('half')
    const linked = [out, { id: 'done', accountId: 'sav', date: '2026-11-12', amount: -500, transferAccountId: 'chk', transferTransactionId: 'x' }]
    expect(findTransferPair(out, 'sav', linked)).toBeNull()
  })

  it('keeps a transfer out of income and spending', () => {
    const transactions = [
      { id: 'pay', accountId: 'chk', date: '2026-11-01', amount: -1000, categoryId: 'inc', cleared: true },
      { ...out, cleared: true, transferAccountId: 'sav', transferTransactionId: 'in' },
      { id: 'in', accountId: 'sav', date: '2026-11-10', amount: -500, cleared: true, transferAccountId: 'chk', transferTransactionId: 'o' },
    ]
    expect(incomeForMonth(transactions, categories, '2026-11')).toBe(1000)
    expect(monthSpending({ transactions, categories, month: '2026-11' }).total).toBe(0)
  })
})

describe('category seed', () => {
  const existing = [
    { id: 'n', name: 'Needs', type: 'expense', parentId: null },
    { id: 'w', name: 'Wants', type: 'expense', parentId: null },
    { id: 's', name: 'Savings Goals', type: 'expense', parentId: null },
    { id: 'o', name: 'Other', type: 'expense', parentId: null },
    { id: 'home', name: 'Home', type: 'expense', parentId: 'n' },
    { id: 'util', name: 'Utilities', type: 'expense', parentId: 'n' },
    { id: 'mine', name: 'medical', type: 'expense', parentId: 'home' },
  ]

  it('adds the new groups under their parents, once', () => {
    const groups = seedGroupRows(existing, 'u')
    expect(groups.map((g) => g.name)).toEqual(['Personal', 'Kids', 'Pets', 'Giving', 'Work', 'Taxes & Fees'])
    expect(groups.find((g) => g.name === 'Kids').parent_id).toBe('n')
    const withGroups = [...existing, ...groups.map((g, i) => ({ id: `g${i}`, name: g.name, type: 'expense', parentId: g.parent_id }))]
    expect(seedGroupRows(withGroups, 'u')).toEqual([])
  })

  it("adds leaves under the groups and skips names the user already has", () => {
    const groups = seedGroupRows(existing, 'u').map((g, i) => ({ id: `g${i}`, name: g.name, type: 'expense', parentId: g.parent_id }))
    const leaves = seedLeafRows([...existing, ...groups], 'u')
    const names = leaves.map((l) => l.name)
    expect(names).toContain('Prescriptions')
    expect(names).toContain('Childcare')
    expect(names).toContain('Work Expenses')
    expect(names).not.toContain('Medical')
    expect(leaves.find((l) => l.name === 'Cell Phone').parent_id).toBe('util')
    expect(leaves.find((l) => l.name === 'Home Repairs').parent_id).toBe('home')
    expect(names).toContain('Gym')
    expect(leaves.find((l) => l.name === 'Bonus')).toMatchObject({ type: 'income', parent_id: null })
    // No group for Transportation here, so its new leaves wait.
    expect(names).not.toContain('Rideshare')
  })

  it('matches the catalog the add-category form suggests', () => {
    for (const leaf of ['Prescriptions', 'Childcare', 'Pet Food', 'Charity', 'Work Expenses', 'Gym', 'Water', 'Car Repairs']) {
      expect(Object.values(DEFAULT_LEAVES_BY_GROUP).flat()).toContain(leaf)
    }
  })
})

describe('category picker', () => {
  it('groups by Home, Kids and the like, without Needs or Wants', async () => {
    const { leafExpenseOptgroups } = await import('../src/lib/categorySuggest')
    const cats = [
      { id: 'n', name: 'Needs', type: 'expense', parentId: null, sortOrder: 10 },
      { id: 'w', name: 'Wants', type: 'expense', parentId: null, sortOrder: 20 },
      { id: 's', name: 'Savings Goals', type: 'expense', parentId: null, sortOrder: 30 },
      { id: 'home', name: 'Home', type: 'expense', parentId: 'n', sortOrder: 11 },
      { id: 'food', name: 'Food & Dining', type: 'expense', parentId: 'w', sortOrder: 21 },
      { id: 'rent', name: 'Rent & Mortgage', type: 'expense', parentId: 'home', sortOrder: 111 },
      { id: 'groc', name: 'Groceries', type: 'expense', parentId: 'food', sortOrder: 211 },
      { id: 'ef', name: 'Emergency Fund', type: 'expense', parentId: 's', sortOrder: 311 },
    ]
    expect(leafExpenseOptgroups(cats).map((g) => g.label)).toEqual(['Home', 'Food & Dining', 'Savings Goals'])
  })
})
