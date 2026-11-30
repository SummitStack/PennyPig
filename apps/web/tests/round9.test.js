import { describe, it, expect } from 'vitest'
import { detectRecurring, payeeKey, yearlyCost } from '../src/lib/recurringDetect'
import { safeToSpend, cashForecast, occurrencesBetween, billsBetween, calendarWeeks, monthEnd } from '../src/lib/cashFlow'
import { newPaychecks, allocatePaycheck, planTotal, rememberApplied } from '../src/lib/paydayPlan'
import { reviewQueue, weekRecap } from '../src/lib/weeklyReview'
import { averageAssigned, projectGoal } from '../src/lib/goalProjection'

const d = (s) => new Date(`${s}T00:00:00`)
const tx = (id, date, amount, payee, extra = {}) => ({ id, date: d(date), amount, payee, accountId: 'chk', ...extra })

describe('payeeKey', () => {
  it('groups store numbers and domains', () => {
    expect(payeeKey('NETFLIX.COM #1234')).toBe(payeeKey('Netflix'))
    expect(payeeKey('Shell 00412')).toBe('shell')
  })
})

describe('detectRecurring', () => {
  const monthly = ['2026-08-12', '2026-09-12', '2026-10-12', '2026-11-12'].map((x, i) =>
    tx(`n${i}`, x, 15.49, 'Netflix', { categoryId: 'streaming' })
  )
  it('finds a monthly subscription and its next date', () => {
    const [s] = detectRecurring({ transactions: monthly, today: '2026-11-30' })
    expect(s.payee).toBe('Netflix')
    expect(s.frequency).toBe('monthly')
    expect(s.amount).toBe(15.49)
    expect(s.nextDate).toBe('2026-12-12')
    expect(s.categoryId).toBe('streaming')
    expect(s.varies).toBe(false)
  })
  it('finds a biweekly paycheck as income', () => {
    const pay = ['2026-10-02', '2026-10-16', '2026-10-30', '2026-11-13', '2026-11-27'].map((x, i) =>
      tx(`p${i}`, x, -2450, 'Northwind Payroll')
    )
    const [s] = detectRecurring({ transactions: pay, today: '2026-11-30' })
    expect(s.frequency).toBe('biweekly')
    expect(s.inflow).toBe(true)
    expect(s.nextDate).toBe('2026-12-11')
  })
  it('skips ones already set up, irregular ones and cancelled ones', () => {
    expect(detectRecurring({ transactions: monthly, existing: [{ payee: 'NETFLIX' }], today: '2026-11-30' })).toEqual([])
    const coffee = ['2026-11-01', '2026-11-03', '2026-11-11', '2026-11-12', '2026-11-25'].map((x, i) => tx(`c${i}`, x, 5, 'Dunkin'))
    expect(detectRecurring({ transactions: coffee, today: '2026-11-30' })).toEqual([])
    expect(detectRecurring({ transactions: monthly, today: '2027-03-01' })).toEqual([])
  })
  it('allows a varying bill but not wildly different amounts', () => {
    const util = [['2026-08-15', 100], ['2026-09-15', 120], ['2026-10-15', 95], ['2026-11-15', 130]].map(([x, a], i) =>
      tx(`u${i}`, x, a, 'Eversource Energy')
    )
    const [s] = detectRecurring({ transactions: util, today: '2026-11-30' })
    expect(s.varies).toBe(true)
    const groceries = [['2026-11-07', 40], ['2026-11-14', 140], ['2026-11-21', 70], ['2026-11-28', 120]].map(([x, a], i) =>
      tx(`g${i}`, x, a, 'Market Basket')
    )
    expect(detectRecurring({ transactions: groceries, today: '2026-11-30' })).toEqual([])
  })
  it('ignores transfers', () => {
    const t = monthly.map((x) => ({ ...x, transferAccountId: 'sav' }))
    expect(detectRecurring({ transactions: t, today: '2026-11-30' })).toEqual([])
  })
  it('prices a year', () => {
    expect(yearlyCost({ amount: 10, frequency: 'monthly' })).toBe(120)
    expect(yearlyCost({ amount: 10, frequency: 'biweekly' })).toBe(260)
  })
})

describe('cash flow', () => {
  const rent = { id: 'r', payee: 'Rent', amount: 1650, inflow: false, frequency: 'monthly', nextDate: '2026-12-01', anchorDay: 1, categoryId: 'rent', accountId: 'chk' }
  const netflix = { id: 'n', payee: 'Netflix', amount: 15.49, inflow: false, frequency: 'monthly', nextDate: '2026-11-12', anchorDay: 12, categoryId: 'stream', accountId: 'card' }
  const pay = { id: 'p', payee: 'Payroll', amount: 2450, inflow: true, frequency: 'biweekly', nextDate: '2026-12-11', categoryId: 'salary', accountId: 'chk' }

  it('lists occurrences in a window', () => {
    expect(occurrencesBetween(pay, '2026-12-01', '2026-12-31')).toEqual(['2026-12-11', '2026-12-25'])
    expect(billsBetween([rent, pay], '2026-12-01', '2026-12-31').map((b) => b.payee)).toEqual(['Rent'])
    expect(monthEnd('2027-02-10')).toBe('2027-02-28')
  })

  it('holds back bills still due this month', () => {
    const avail = { groceries: 300, stream: 40, rent: 0, dining: -20 }
    const s = safeToSpend({
      spendingIds: ['groceries', 'stream', 'dining', 'rent'],
      availableFor: (id) => avail[id],
      recurring: [{ ...netflix, nextDate: '2026-12-12' }, rent],
      today: '2026-12-02',
    })
    // 300 + (40 - 15.49) ; rent already paid this month (next Jan 1); dining overspent counts 0
    expect(s.total).toBe(324.51)
    expect(s.reserved).toBe(15.49)
    expect(s.daysLeft).toBe(30)
    expect(s.perDay).toBe(10.82)
    expect(s.uncovered).toEqual([])
  })

  it('flags a bill its category cannot pay', () => {
    const s = safeToSpend({
      spendingIds: ['rent'],
      availableFor: () => 1000,
      recurring: [{ ...rent, nextDate: '2026-11-30' }],
      today: '2026-11-30',
    })
    expect(s.total).toBe(0)
    expect(s.uncovered).toEqual([{ categoryId: 'rent', short: 650 }])
  })

  it('forecasts checking day by day, card bills do not move cash', () => {
    const accounts = [
      { id: 'chk', type: 'checking', balance: 1000 },
      { id: 'sav', type: 'savings', balance: 9000 },
      { id: 'card', type: 'credit', balance: 300 },
    ]
    const f = cashForecast({ accounts, recurring: [rent, netflix, pay], today: '2026-11-30', days: 14 })
    expect(f.start).toBe(1000)
    expect(f.days[1].balance).toBe(-650)
    expect(f.low).toEqual({ date: '2026-12-01', balance: -650 })
    expect(f.days[11].balance).toBe(1800) // Dec 11 payday
    expect(f.days[12].events[0]).toMatchObject({ payee: 'Netflix', movesCash: false })
  })

  it('builds calendar weeks starting Sunday', () => {
    const w = calendarWeeks('2026-12')
    expect(w[0][0]).toBe('2026-11-29')
    expect(w[w.length - 1]).toContain('2026-12-31')
    expect(w.every((wk) => wk.length === 7)).toBe(true)
  })
})

describe('payday plan', () => {
  const categories = [{ id: 'salary', type: 'income' }, { id: 'rent', type: 'expense' }]
  const txns = [
    tx('a', '2026-11-13', -2450, 'Payroll', { categoryId: 'salary' }),
    tx('b', '2026-11-27', -2450, 'Payroll', { categoryId: 'salary' }),
    tx('c', '2026-11-20', 40, 'Store', { categoryId: 'rent' }),
    tx('e', '2026-10-30', -2450, 'Payroll', { categoryId: 'salary', forNextMonth: true }),
  ]
  it('finds paychecks the plan has not handled', () => {
    expect(newPaychecks({ transactions: txns, categories, month: '2026-11', appliedIds: ['a'] }).map((t) => t.id)).toEqual(['e', 'b'])
  })
  it('allocates in order and keeps the rest', () => {
    const lines = [{ categoryId: 'rent', amount: 825 }, { categoryId: 'food', amount: 250 }, { categoryId: 'fun', amount: 0 }]
    expect(allocatePaycheck(lines, 2450)).toEqual({
      allocations: [{ categoryId: 'rent', amount: 825 }, { categoryId: 'food', amount: 250 }],
      leftover: 1375,
      short: 0,
    })
    expect(allocatePaycheck(lines, 900)).toEqual({
      allocations: [{ categoryId: 'rent', amount: 825 }, { categoryId: 'food', amount: 75 }],
      leftover: 0,
      short: 175,
    })
    expect(planTotal(lines)).toBe(1075)
    expect(rememberApplied(['x', 'y'], ['z'], 2)).toEqual(['y', 'z'])
  })
})

describe('weekly review', () => {
  const categories = [{ id: 'salary', type: 'income' }, { id: 'food', type: 'expense' }]
  const txns = [
    tx('old', '2026-11-01', 10, 'A', { categoryId: 'food' }),
    tx('oldU', '2026-11-02', 12, 'B'),
    tx('new1', '2026-11-28', 30, 'C', { categoryId: 'food' }),
    tx('new2', '2026-11-29', 50, 'D', { categoryId: 'food' }),
    tx('xfer', '2026-11-29', 400, 'Card payment', { transferAccountId: 'card' }),
    tx('pay', '2026-11-27', -2450, 'Payroll', { categoryId: 'salary' }),
    tx('prev', '2026-11-20', 100, 'E', { categoryId: 'food' }),
  ]
  it('queues new and uncategorized, skips reviewed and transfers', () => {
    const q = reviewQueue({ transactions: txns, reviewedThrough: '2026-11-25', reviewedIds: ['new1'], today: '2026-11-30' })
    expect(q.map((t) => t.id)).toEqual(['oldU', 'new2', 'pay'])
  })
  it('skips starting balances and rows left out of the budget', () => {
    const extra = [
      tx('sbMort', '2026-11-27', 56302.06, 'Starting balance', { excludeFromBudget: true }),
      tx('sbChk', '2026-06-25', -6411.03, 'Starting balance'),
      tx('sbCard', '2026-11-28', 15363.6, 'Starting balance', { merchant: 'Starting balance' }),
      tx('left', '2026-11-29', 2078.5, 'AUTOMATIC PAYMENT', { excludeFromBudget: true }),
    ]
    const q = reviewQueue({ transactions: [...txns, ...extra], reviewedThrough: '2026-11-25', reviewedIds: ['new1'], today: '2026-11-30' })
    expect(q.map((t) => t.id)).toEqual(['oldU', 'new2', 'pay'])
  })
  it('recaps the week against the last', () => {
    const r = weekRecap({ transactions: txns, categories, today: '2026-11-30' })
    expect(r.total).toBe(80)
    expect(r.previous).toBe(100)
    expect(r.change).toBe(-20)
    expect(r.top).toEqual([{ categoryId: 'food', amount: 80 }])
    expect(r.biggest.id).toBe('new2')
  })
})

describe('goal projection', () => {
  const budgets = { '2026-09': { vac: 200 }, '2026-10': { vac: 250 }, '2026-11': { vac: 300 } }
  it('averages recent months', () => {
    expect(averageAssigned(budgets, 'vac', '2026-11')).toBe(250)
  })
  it('projects a finish month and compares it to the due date', () => {
    const target = { targetType: 'by_date', amount: 3000, targetDate: '2027-06-01' }
    const p = projectGoal({ target, available: 750, budgetsByMonth: budgets, categoryId: 'vac', month: '2026-11' })
    expect(p).toMatchObject({ remaining: 2250, pct: 25, pace: 250, finishMonth: '2027-08', dueMonth: '2027-06', status: 'behind' })
    const easy = projectGoal({ target: { ...target, targetDate: '2027-12-01' }, available: 750, budgetsByMonth: budgets, categoryId: 'vac', month: '2026-11' })
    expect(easy.status).toBe('on_track')
  })
  it('handles done, no pace and no goal', () => {
    const target = { targetType: 'by_date', amount: 500, targetDate: '2027-06-01' }
    expect(projectGoal({ target, available: 600, budgetsByMonth: budgets, categoryId: 'vac', month: '2026-11' }).status).toBe('done')
    expect(projectGoal({ target, available: 100, budgetsByMonth: {}, categoryId: 'vac', month: '2026-11' }).status).toBe('no_pace')
    expect(projectGoal({ target: { targetType: 'monthly', amount: 50 }, available: 0, budgetsByMonth: budgets, categoryId: 'vac', month: '2026-11' })).toBeNull()
  })
})
