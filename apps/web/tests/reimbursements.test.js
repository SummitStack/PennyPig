import { describe, expect, it } from 'vitest'
import {
  applyReimbursements,
  canBeReimbursable,
  incomePart,
  likelyReimbursements,
  openReimbursables,
  owedAt,
  owedBySource,
  suggestMatch,
  validateMatch,
} from '../src/lib/reimbursements'
import { computeAvailability, computeReadyToAssign, incomeForMonth, monthSpending } from '../src/lib/budgetMath'
import { topMerchants } from '../src/lib/merchants'
import { foodCostPerPerson } from '../src/lib/foodCost'
import { reviewQueue } from '../src/lib/weeklyReview'
import { incomeVsExpense } from '../src/lib/reportMath'

const d = (s) => new Date(s + 'T00:00:00')
const tx = (id, date, amount, payee, extra = {}) => ({
  id,
  date: d(date),
  amount,
  payee,
  accountId: 'chk',
  cleared: true,
  ...extra,
})

const categories = [
  { id: 'inc', name: 'Paycheck', type: 'income', parentId: null },
  { id: 'g', name: 'Everyday', type: 'expense', parentId: null },
  { id: 'groc', name: 'Groceries', type: 'expense', parentId: 'g' },
  { id: 'dine', name: 'Dining', type: 'expense', parentId: 'g' },
  { id: 'ccg', name: 'Credit Card Payments', type: 'expense', parentId: null },
  { id: 'pay', name: 'Visa', type: 'expense', parentId: 'ccg', isCcPayment: true, linkedAccountId: 'visa' },
]

describe('applyReimbursements', () => {
  const base = [
    tx('hotel', '2026-11-05', 300, 'Marriott', { reimbursable: true, reimburseFrom: 'Acme', categoryId: 'dine' }),
    tx('lunch', '2026-11-06', 40, 'Panera', { reimbursable: true }),
    tx('dep', '2026-11-20', -300, 'ACME CORP EXPENSE'),
    tx('pay', '2026-11-28', -1540, 'ACME PAYROLL', { categoryId: 'inc' }),
  ]

  it('takes reimbursable spending out of the budget and tracks what is owed', () => {
    const rows = applyReimbursements(base, [])
    const hotel = rows.find((t) => t.id === 'hotel')
    expect(hotel).toMatchObject({ reimbursable: true, excludeFromBudget: false, offReport: true, owed: 300, reimbursed: 0 })
    const lunch = rows.find((t) => t.id === 'lunch')
    expect(lunch).toMatchObject({ excludeFromBudget: true, offReport: true, owed: 40 })
    expect(rows.find((t) => t.id === 'dep').excludeFromBudget).toBe(false)
  })

  it('credits the payback to the category the expense sits in', () => {
    const rows = applyReimbursements(base, [{ id: 'm1', expenseId: 'hotel', inflowId: 'dep', amount: 300 }])
    const dep = rows.find((t) => t.id === 'dep')
    expect(dep.reimbursementCredits).toEqual([{ categoryId: 'dine', amount: 300 }])
    expect(dep.offReport).toBe(true)
    const { available } = computeAvailability({ categories, transactions: rows, budgetsByMonth: {}, endMonth: '2026-11' })
    expect(available['2026-11'].dine).toBe(0)
  })

  it('shows a job expense in its category until the payback comes in', () => {
    const rows = applyReimbursements(base, [])
    const { available } = computeAvailability({ categories, transactions: rows, budgetsByMonth: {}, endMonth: '2026-11' })
    expect(available['2026-11'].dine).toBe(-300)
    // Only the uncategorized lunch is held back from Ready to assign.
    expect(owedAt(rows, '2026-11')).toBe(40)
  })

  it('makes a fully matched deposit not income', () => {
    const rows = applyReimbursements(base, [{ id: 'm1', expenseId: 'hotel', inflowId: 'dep', amount: 300 }])
    const hotel = rows.find((t) => t.id === 'hotel')
    const dep = rows.find((t) => t.id === 'dep')
    expect(hotel).toMatchObject({ owed: 0, reimbursed: 300 })
    expect(hotel.reimbursements[0]).toMatchObject({ inflowId: 'dep', amount: 300 })
    expect(dep).toMatchObject({ excludeFromBudget: true, reimbursedIn: 300 })
    expect(incomePart(dep)).toBe(0)
  })

  it('keeps the rest of a paycheck that carries a refund as income', () => {
    const rows = applyReimbursements(base, [{ id: 'm2', expenseId: 'lunch', inflowId: 'pay', amount: 40 }])
    const pay = rows.find((t) => t.id === 'pay')
    expect(pay.excludeFromBudget).toBe(false)
    expect(pay.reimbursedIn).toBe(40)
    expect(incomePart(pay)).toBe(1500)
    expect(incomeForMonth(rows, categories, '2026-11')).toBe(1500)
  })

  it('records a partial payback and leaves the rest owed', () => {
    const rows = applyReimbursements(base, [{ id: 'm3', expenseId: 'hotel', inflowId: 'dep', amount: 250 }])
    expect(rows.find((t) => t.id === 'hotel')).toMatchObject({ reimbursed: 250, owed: 50 })
  })

  it("keeps the user's own not-in-budget choice when the flag comes off", () => {
    const once = applyReimbursements([tx('x', '2026-11-01', 10, 'X', { excludeFromBudget: true, reimbursable: true })], [])
    expect(once[0].excludeFromBudgetBase).toBe(true)
    const off = applyReimbursements(once.map((t) => ({ ...t, reimbursable: false })), [])
    expect(off[0].excludeFromBudget).toBe(true)
    const plain = applyReimbursements([tx('y', '2026-11-01', 10, 'Y', { reimbursable: true })], [])
    const back = applyReimbursements(plain.map((t) => ({ ...t, reimbursable: false })), [])
    expect(back[0].excludeFromBudget).toBe(false)
  })

  it('ignores matches to missing transactions and inflows that cannot pay back', () => {
    const rows = applyReimbursements(base, [{ id: 'm4', expenseId: 'hotel', inflowId: 'gone', amount: 300 }])
    expect(rows.find((t) => t.id === 'hotel').owed).toBe(300)
    expect(canBeReimbursable(tx('t', '2026-11-01', 50, 'T', { transferAccountId: 'sav' }))).toBe(false)
    expect(canBeReimbursable(tx('r', '2026-11-01', -50, 'Refund'))).toBe(false)
  })
})

describe('owedAt', () => {
  const rows = applyReimbursements(
    [
      tx('e1', '2026-10-20', 120, 'Uber', { reimbursable: true }),
      tx('e2', '2026-11-03', 80, 'Staples', { reimbursable: true }),
      tx('e3', '2026-11-25', 50, 'Pending', { reimbursable: true, cleared: false }),
      tx('back', '2026-11-15', -120, 'Acme'),
    ],
    [{ id: 'm', expenseId: 'e1', inflowId: 'back', amount: 120 }]
  )

  it('counts what was still owed at each month end, cleared only', () => {
    expect(owedAt(rows, '2026-10')).toBe(120)
    expect(owedAt(rows, '2026-11')).toBe(80)
    expect(owedAt(rows)).toBe(80)
  })

  it('skips spending before the start month', () => {
    expect(owedAt(rows, '2026-10', { fromMonth: '2026-11' })).toBe(0)
  })
})

describe('Ready to assign with reimbursables', () => {
  const raw = [
    tx('inc1', '2026-11-01', -1000, 'Payroll', { categoryId: 'inc' }),
    tx('trip', '2026-11-05', 200, 'Delta', { reimbursable: true }),
    tx('back', '2026-12-03', -200, 'Acme reimbursement'),
  ]

  it('holds back what is owed and gives it back when it is paid', () => {
    const unmatched = applyReimbursements(raw, [])
    const rtaNov = computeReadyToAssign({ categories, transactions: unmatched, budgetsByMonth: {}, month: '2026-11' })
    expect(rtaNov).toBe(800)

    const matched = applyReimbursements(raw, [{ id: 'm', expenseId: 'trip', inflowId: 'back', amount: 200 }])
    expect(computeReadyToAssign({ categories, transactions: matched, budgetsByMonth: {}, month: '2026-11' })).toBe(800)
    expect(computeReadyToAssign({ categories, transactions: matched, budgetsByMonth: {}, month: '2026-12' })).toBe(1000)
  })

  it('does not count the payback as income or the spending as overspending', () => {
    const matched = applyReimbursements(raw, [{ id: 'm', expenseId: 'trip', inflowId: 'back', amount: 200 }])
    expect(incomeForMonth(matched, categories, '2026-12')).toBe(0)
    const { overspend } = computeAvailability({
      categories,
      transactions: matched,
      budgetsByMonth: {},
      endMonth: '2026-12',
    })
    expect(overspend['2026-11']).toBe(0)
  })

  it('keeps holding the money back until the deposit is matched', () => {
    const unmatched = applyReimbursements(raw, [])
    // An uncategorized deposit isn't income yet, and the trip is still owed.
    expect(computeReadyToAssign({ categories, transactions: unmatched, budgetsByMonth: {}, month: '2026-12' })).toBe(800)
  })
})

describe('reimbursable card spending', () => {
  const accounts = [
    { id: 'chk', type: 'checking', balance: 1000, onBudget: true },
    { id: 'visa', type: 'credit', balance: 0, onBudget: true, creditCardCategoryId: 'pay' },
  ]
  it('moves straight into the card payment category so the bill is covered', () => {
    const transactions = applyReimbursements(
      [
        tx('inc1', '2026-11-01', -1000, 'Payroll', { categoryId: 'inc' }),
        tx('flight', '2026-11-04', 60, 'United', { accountId: 'visa', reimbursable: true }),
      ],
      []
    )
    const { available, overspend } = computeAvailability({
      categories,
      transactions,
      budgetsByMonth: {},
      endMonth: '2026-11',
      accounts,
    })
    expect(available['2026-11'].pay).toBe(60)
    expect(available['2026-11'].dine).toBe(0)
    expect(overspend['2026-11']).toBe(0)
    const rta = computeReadyToAssign({ categories, transactions, budgetsByMonth: {}, month: '2026-11', accounts })
    expect(rta).toBe(940)
  })
})

describe('matching', () => {
  const rows = applyReimbursements(
    [
      tx('a', '2026-11-02', 45.5, 'Uber', { reimbursable: true, reimburseFrom: 'Acme' }),
      tx('b', '2026-11-04', 120, 'Hilton', { reimbursable: true, reimburseFrom: 'Acme' }),
      tx('c', '2026-11-06', 30, 'Pizza', { reimbursable: true, reimburseFrom: 'Sam' }),
      tx('late', '2026-12-10', 165.5, 'Later', { reimbursable: true }),
    ],
    []
  )
  const open = openReimbursables(rows, d('2026-12-15'))

  it('lists what is owed, oldest first, grouped by who owes it', () => {
    expect(open.map((o) => o.id)).toEqual(['a', 'b', 'c', 'late'])
    expect(open[0].days).toBe(43)
    const groups = owedBySource(open)
    expect(groups[0]).toMatchObject({ from: 'Acme', owed: 165.5, count: 2 })
  })

  it('suggests a single exact match first', () => {
    const lines = suggestMatch(tx('d1', '2026-11-20', -30, 'Venmo Sam'), open)
    expect(lines).toEqual([{ expenseId: 'c', amount: 30 }])
  })

  it('finds a set of expenses that adds up to the deposit, not spending after it', () => {
    const lines = suggestMatch(tx('d2', '2026-11-20', -165.5, 'ACME CORP'), open)
    expect(lines.map((l) => l.expenseId).sort()).toEqual(['a', 'b'])
    expect(suggestMatch(tx('d3', '2026-11-20', -999, 'Nobody'), open)).toBeNull()
  })

  it('flags recent deposits that fit', () => {
    const withDeposit = applyReimbursements(
      [...rows, tx('dep', '2026-11-21', -30, 'Venmo from Sam')],
      []
    )
    const likely = likelyReimbursements(withDeposit)
    expect(likely).toHaveLength(1)
    expect(likely[0].inflow.id).toBe('dep')
  })

  it('rejects matches that pay back too much or the wrong things', () => {
    const inflow = tx('d4', '2026-11-20', -100, 'ACME')
    const all = [...rows, inflow, tx('plain', '2026-11-01', 20, 'Shell')]
    expect(validateMatch(inflow, [{ expenseId: 'b', amount: 100 }], all)).toBeNull()
    expect(validateMatch(inflow, [{ expenseId: 'a', amount: 50 }], all)).toMatch(/only has 45.50/)
    expect(validateMatch(inflow, [{ expenseId: 'b', amount: 90 }, { expenseId: 'c', amount: 30 }], all)).toMatch(
      /more than this deposit/
    )
    expect(validateMatch(inflow, [{ expenseId: 'plain', amount: 10 }], all)).toMatch(/not marked reimbursable/)
    expect(validateMatch(tx('out', '2026-11-20', 10, 'X'), [], all)).toMatch(/Only money coming in/)
  })

  it('lets an inflow re-save its own lines without counting them twice', () => {
    const inflow = tx('d5', '2026-11-20', -120, 'ACME')
    const matched = applyReimbursements([...rows, inflow], [{ id: 'm', expenseId: 'b', inflowId: 'd5', amount: 120 }])
    expect(validateMatch(inflow, [{ expenseId: 'b', amount: 120 }], matched)).toBeNull()
    const other = tx('d6', '2026-11-22', -50, 'ACME')
    expect(validateMatch(other, [{ expenseId: 'b', amount: 1 }], [...matched, other])).toMatch(/only has 0.00/)
  })
})

describe('reimbursables stay out of spending stats', () => {
  const transactions = applyReimbursements(
    [
      tx('g1', '2026-11-03', 100, 'Market Basket', { categoryId: 'groc' }),
      tx('g2', '2026-11-04', 500, 'Costco', { categoryId: 'groc', reimbursable: true }),
      tx('dn', '2026-11-05', 250, 'Client dinner', { categoryId: 'dine', reimbursable: true }),
      tx('back', '2026-11-20', -250, 'Client'),
      tx('inc1', '2026-11-01', -2000, 'Payroll', { categoryId: 'inc' }),
    ],
    [{ id: 'm', expenseId: 'dn', inflowId: 'back', amount: 250 }]
  )

  it('Top merchants', () => {
    const r = topMerchants({ transactions, categories, from: '2026-11-01', to: '2026-11-30', today: '2026-11-30' })
    expect(r.merchants.map((m) => m.name)).toEqual(['Market Basket'])
  })

  it('food per person', () => {
    const r = foodCostPerPerson({
      transactions,
      categories,
      foodIds: ['groc', 'dine'],
      people: 1,
      month: '2026-11',
      today: '2026-11-30',
    })
    expect(r.perPerson).toBe(100)
  })

  it('month spending and income vs expense', () => {
    expect(monthSpending({ transactions, categories, month: '2026-11' }).total).toBe(100)
    const ive = incomeVsExpense({ transactions, categories, dateFrom: '2026-11-01', dateTo: '2026-11-30' })
    expect(ive).toMatchObject({ income: 2000, expense: 100 })
  })

  it('the weekly review list', () => {
    const q = reviewQueue({ transactions, reviewedThrough: '2026-10-31', today: '2026-11-30' })
    expect(q.map((t) => t.id).sort()).toEqual(['g1', 'inc1'])
  })
})
