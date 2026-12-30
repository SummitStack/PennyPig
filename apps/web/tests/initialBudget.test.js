import { describe, expect, it } from 'vitest'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { computeAvailability, computeReadyToAssign } from '../src/lib/budgetMath'
import { INITIAL_BUDGET, isOpeningMonth } from '../src/lib/txnKinds'
import { useBudgetStore } from '../src/store/budgetStore'
import { useTransactionStore } from '../src/store/transactionStore'
import BudgetStartPanel from '../src/components/Budget/BudgetStartPanel'
import BudgetAllocationTable from '../src/components/Budget/BudgetAllocationTable'
import { BudgetViewTabs, MonthActionsMenu, monthActionIds } from '../src/components/Budget/BudgetHeaderControls'

const categories = [
  { id: 'inc', name: 'Salary', type: 'income', parentId: null },
  { id: 'living', name: 'Living', type: 'expense', parentId: null },
  { id: 'food', name: 'Groceries', type: 'expense', parentId: 'living' },
  { id: 'savings', name: 'Savings Goals', type: 'expense', parentId: null },
  { id: 'ef', name: 'Emergency Fund', type: 'expense', parentId: 'savings' },
  { id: 'college', name: 'College Savings', type: 'expense', parentId: 'savings' },
]
// $5,000 in checking on Jan 1, then a $3,000 paycheck and $400 of groceries in January.
const accounts = [{ id: 'chk', name: 'Checking', type: 'checking', balance: 7600, onBudget: true }]
const transactions = [
  { id: 'pay', accountId: 'chk', date: '2027-01-15', amount: -3000, categoryId: 'inc', cleared: true },
  { id: 'g', accountId: 'chk', date: '2027-01-20', amount: 400, categoryId: 'food', cleared: true },
]
const start = '2027-01'

describe('Initial budget', () => {
  it('is the page just before the start month', () => {
    expect(INITIAL_BUDGET).toBe('Initial budget')
    expect(isOpeningMonth('2026-12', start)).toBe(true)
    expect(isOpeningMonth('2027-01', start)).toBe(false)
    expect(isOpeningMonth('2026-12', null)).toBe(false)
  })

  it('only holds the money you already had, and what you assign carries into the first month', () => {
    const budgetsByMonth = {
      'opening:2027-01': { ef: 3000, college: 1500 },
      '2027-01': { food: 500, college: 200 },
    }
    const ctx = { categories, transactions, budgetsByMonth, accounts, startMonth: start }
    // Ready to assign in the Initial budget: $5,000 held on Jan 1 minus $4,500 assigned.
    expect(computeReadyToAssign({ ...ctx, month: '2026-12' })).toBe(500)
    // January: the $500 left over + the $3,000 paycheck - $700 assigned in January.
    expect(computeReadyToAssign({ ...ctx, month: '2027-01' })).toBe(2800)
    const { available, carryover } = computeAvailability({ ...ctx, endMonth: '2027-01' })
    expect(carryover['2027-01'].ef).toBe(3000)
    expect(available['2027-01'].college).toBe(1700)
    expect(available['2027-01'].food).toBe(100)
  })

  it('has no underfunded targets', () => {
    useTransactionStore.setState({ categories, transactions, accounts, splits: [] })
    useBudgetStore.setState({
      budgetStartMonth: start,
      budgets: {},
      targets: { college: { targetType: 'monthly', amount: 250 } },
    })
    expect(useBudgetStore.getState().getUnderfundedFor('college', '2026-12')).toBe(0)
    expect(useBudgetStore.getState().getUnderfundedFor('college', '2027-01')).toBe(250)
  })
})

// Server rendering reads a zustand store's initial state, so copy the test state onto it.
function seed(budget, txn = {}) {
  useTransactionStore.setState({ categories, transactions, accounts, splits: [], ...txn })
  Object.assign(useTransactionStore.getInitialState(), useTransactionStore.getState())
  useBudgetStore.setState({ budgetStartMonth: start, targets: {}, ...budget })
  Object.assign(useBudgetStore.getInitialState(), useBudgetStore.getState())
}

describe('Initial budget on screen', () => {
  it('reminds you in the first month when money you already had is still unassigned', () => {
    seed({ currentMonth: '2027-01', budgets: { 'opening:2027-01': { ef: 3000 } } })
    const html = renderToStaticMarkup(h(BudgetStartPanel, { onGoToMonth: () => {} }))
    expect(html).toContain('data-testid="initial-budget-left"')
    expect(html).toContain('$2,000.00')
    expect(html).toContain('Initial budget')
  })

  it('just links to it once everything has a job', () => {
    seed({ currentMonth: '2027-01', budgets: { 'opening:2027-01': { ef: 5000 } } })
    const html = renderToStaticMarkup(h(BudgetStartPanel, { onGoToMonth: () => {} }))
    expect(html).not.toContain('initial-budget-left')
    expect(html).toContain('Initial budget')
  })

  it('shows only what assigning needs: no income, and only Move money in the month menu', () => {
    seed({ currentMonth: '2026-12', budgets: {} })
    const zero = renderToStaticMarkup(h(BudgetAllocationTable))
    expect(zero).not.toContain('Expected vs received')
    expect(zero).toContain('Carries into')
    expect(monthActionIds(true)).toEqual(['move'])

    seed({ currentMonth: '2027-01', budgets: {} })
    const jan = renderToStaticMarkup(h(BudgetAllocationTable))
    expect(jan).toContain('Expected vs received')
    expect(monthActionIds(false)).toEqual(['move', 'auto', 'use-default', 'save-default', 'copy'])
  })

  it('keeps no button row above the table; month tools sit in one menu by the month name', () => {
    seed({ currentMonth: '2027-01', budgets: {} })
    const table = renderToStaticMarkup(h(BudgetAllocationTable))
    for (const label of ['Use default budget', 'Save as default', 'Copy last month', 'Auto-Assign underfunded', 'Move money']) {
      expect(table).not.toContain(label)
    }
    expect(renderToStaticMarkup(h(MonthActionsMenu))).toContain('Month actions')
  })

  it('gives the month, the Initial budget and the Default budget one tab each', () => {
    seed({ currentMonth: '2027-01', budgets: {} })
    const tabs = renderToStaticMarkup(h(BudgetViewTabs, { onGoToMonth: () => {} }))
    expect(tabs).toContain('budget-view-month')
    expect(tabs).toContain('budget-view-initial')
    expect(tabs).toContain('budget-view-default')
    expect(tabs).toMatch(/aria-selected="true"[^>]*data-testid="budget-view-month"/)
    seed({ currentMonth: '2026-12', budgets: {} })
    expect(renderToStaticMarkup(h(BudgetViewTabs, { onGoToMonth: () => {} }))).toMatch(
      /aria-selected="true"[^>]*data-testid="budget-view-initial"/
    )
    seed({ currentMonth: '2027-01', budgets: {}, budgetStartMonth: null })
    expect(renderToStaticMarkup(h(BudgetViewTabs, { onGoToMonth: () => {} }))).not.toContain('budget-view-initial')
  })

  it('Default budget page shows only the plan, with income, and no month columns', () => {
    seed({
      currentMonth: '2026-12',
      budgets: { 'opening:2027-01': { ef: 3000 } },
      editingDefaults: true,
      defaults: { food: 600 },
    })
    const html = renderToStaticMarkup(h(BudgetAllocationTable))
    expect(html).toContain('default-budget-banner')
    expect(html).toContain('Expected vs received')
    expect(html).not.toContain('>Activity<')
    expect(html).not.toContain('available-pill')
    expect(html).toContain('$600.00')
    useBudgetStore.setState({ editingDefaults: false, defaults: {} })
    Object.assign(useBudgetStore.getInitialState(), useBudgetStore.getState())
  })
})
