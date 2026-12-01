import { describe, it, expect } from 'vitest'
import { daysAhead, daysAheadNote } from '../src/lib/daysAhead'
import { topMerchants } from '../src/lib/merchants'
import { foodCostPerPerson, suggestFoodCategoryIds } from '../src/lib/foodCost'
import {
  experienceSummary,
  isExperience,
  toggleExperienceMark,
  suggestExperienceCategoryIds,
  canMarkExperience,
} from '../src/lib/experiences'

const d = (s) => new Date(`${s}T00:00:00`)
const tx = (id, date, amount, payee, extra = {}) => ({ id, date: d(date), amount, payee, accountId: 'chk', ...extra })

const accounts = [
  { id: 'chk', type: 'checking', onBudget: true },
  { id: 'card', type: 'credit', onBudget: true },
  { id: 'mort', type: 'loan', onBudget: false },
]
const categories = [
  { id: 'needs', name: 'Needs', type: 'expense', isSystem: true },
  { id: 'wants', name: 'Wants', type: 'expense', isSystem: true },
  { id: 'goals', name: 'Savings Goals', type: 'expense', isSystem: true },
  { id: 'living', name: 'Living', type: 'expense', parentId: 'needs' },
  { id: 'rent', name: 'Rent & Housing', type: 'expense', parentId: 'living' },
  { id: 'util', name: 'Utilities', type: 'expense', parentId: 'living' },
  { id: 'subs', name: 'Subscriptions', type: 'expense', parentId: 'needs' },
  { id: 'stream', name: 'Streaming', type: 'expense', parentId: 'subs' },
  { id: 'food', name: 'Food & Dining', type: 'expense', parentId: 'wants' },
  { id: 'groc', name: 'Groceries', type: 'expense', parentId: 'food' },
  { id: 'dine', name: 'Dining', type: 'expense', parentId: 'food' },
  { id: 'coffee', name: 'Coffee', type: 'expense', parentId: 'food' },
  { id: 'fun', name: 'Entertainment', type: 'expense', parentId: 'wants' },
  { id: 'events', name: 'Movies & Events', type: 'expense', parentId: 'fun' },
  { id: 'shop', name: 'Household', type: 'expense', parentId: 'wants' },
  { id: 'vac', name: 'Vacation', type: 'expense', parentId: 'goals' },
  { id: 'pay', name: 'Card payment', type: 'expense', isCcPayment: true },
  { id: 'salary', name: 'Salary', type: 'income' },
]

describe('daysAhead', () => {
  it('ages spending first in, first out', () => {
    const t = [
      tx('i1', '2026-09-01', -1000, 'Pay', { categoryId: 'salary' }),
      tx('o1', '2026-09-11', 400, 'Store', { categoryId: 'shop' }), // 10 days
      tx('i2', '2026-10-01', -1000, 'Pay', { categoryId: 'salary' }),
      tx('o2', '2026-10-21', 600, 'Store', { categoryId: 'shop' }), // 600 from Sep 1 pile = 50 days
      tx('o3', '2026-11-20', 500, 'Store', { categoryId: 'shop' }), // 500 from Oct 1 = 50 days
    ]
    const r = daysAhead({ transactions: t, accounts, categories, today: '2026-11-30' })
    expect(r.days).toBe(Math.round((400 * 10 + 600 * 50 + 500 * 50) / 1500))
    expect(r.early).toBe(false)
    expect(r.trend.at(-1).month).toBe('2026-11')
  })
  it('leaves out card payments, transfers, card credits and off-budget accounts', () => {
    const t = [
      tx('i1', '2026-09-01', -1000, 'Pay', { categoryId: 'salary' }),
      tx('o1', '2026-09-21', 100, 'Store', { categoryId: 'shop', accountId: 'card' }),
      tx('p1', '2026-09-25', 100, 'Card payment', { categoryId: 'pay' }),
      tx('p2', '2026-09-25', -100, 'Payment thank you', { accountId: 'card' }),
      tx('x1', '2026-09-26', 300, 'To savings', { transferAccountId: 'sav' }),
      tx('m1', '2026-09-27', 2000, 'Mortgage', { accountId: 'mort' }),
      tx('o2', '2026-11-30', 100, 'Store', { categoryId: 'shop' }),
    ]
    const r = daysAhead({ transactions: t, accounts, categories, today: '2026-11-30' })
    // Sep 1 pile pays both: 20 days and 90 days.
    expect(r.days).toBe(55)
  })
  it('flags an early figure when history starts too late', () => {
    const t = [tx('o1', '2026-11-05', 500, 'Store'), tx('i1', '2026-11-10', -100, 'Pay'), tx('o2', '2026-11-20', 100, 'Store')]
    const r = daysAhead({ transactions: t, accounts, categories, today: '2026-11-30' })
    expect(r.early).toBe(true)
    expect(daysAhead({ transactions: [], accounts, categories, today: '2026-11-30' })).toBe(null)
    expect(daysAheadNote(35)).toMatch(/last month/)
  })
})

describe('topMerchants', () => {
  const base = [
    tx('a', '2026-11-02', 85, 'Market Basket', { categoryId: 'groc' }),
    tx('b', '2026-11-16', 115, 'Market Basket', { categoryId: 'groc' }),
    tx('c', '2026-11-05', 60, 'Target', { categoryId: 'shop' }),
    tx('d', '2026-11-01', 1800, 'Maple Apartments', { categoryId: 'rent' }),
    tx('e', '2026-11-03', 140, 'Eversource', { categoryId: 'util' }),
    tx('f', '2026-11-04', 400, 'Ex alimony', { categoryId: 'shop' }),
    tx('g', '2026-11-06', 15.49, 'Netflix', { categoryId: 'stream' }),
    tx('h', '2026-11-07', 900, 'Rocket Mortgage'),
    tx('i', '2026-11-08', 200, 'Card payment', { categoryId: 'pay' }),
    tx('j', '2026-11-09', 300, 'To savings', { transferAccountId: 'sav' }),
    tx('k', '2026-11-10', 45, 'Climbing gym', { categoryId: 'events' }),
    tx('k2', '2026-11-11', 30, 'Hotel', { categoryId: 'vac' }),
    tx('l', '2026-10-12', 120, 'Market Basket', { categoryId: 'groc' }),
  ]
  it('keeps real merchants and leaves out bills, rent, mortgages and alimony', () => {
    const r = topMerchants({ transactions: base, categories, from: '2026-11-01', to: '2026-11-30', today: '2026-11-30' })
    expect(r.merchants.map((m) => m.name)).toEqual(['Market Basket', 'Target', 'Climbing gym', 'Hotel'])
    const mb = r.merchants[0]
    expect(mb.total).toBe(200)
    expect(mb.count).toBe(2)
    expect(mb.average).toBe(100)
    expect(mb.prevTotal).toBe(120)
    expect(mb.change).toBe(80)
    const out = Object.fromEntries(r.excluded.map((e) => [e.name, e.reason]))
    expect(out['Maple Apartments']).toMatch(/Bill category/)
    expect(out['Eversource']).toMatch(/Bill category/)
    expect(out['Netflix']).toMatch(/Bill category/)
    expect(out['Ex alimony']).toMatch(/bill/)
    expect(out['Rocket Mortgage']).toMatch(/bill/)
    expect(out['Card payment']).toBeUndefined()
  })
  it('leaves out recurring and hidden payees', () => {
    const monthly = ['2026-08-20', '2026-09-20', '2026-10-20', '2026-11-20'].map((x, i) =>
      tx(`n${i}`, x, 49, 'Planet Fitness', { categoryId: 'shop' })
    )
    const r = topMerchants({
      transactions: [...base, ...monthly],
      categories,
      recurring: [{ payee: 'Target', amount: 60 }],
      hidden: ['climbing gym'],
      from: '2026-11-01',
      to: '2026-11-30',
      today: '2026-11-30',
    })
    expect(r.merchants.map((m) => m.name)).toEqual(['Market Basket', 'Hotel'])
    const out = Object.fromEntries(r.excluded.map((e) => [e.name, e.reason]))
    expect(out['Planet Fitness']).toBe('Repeats every month')
    expect(out['Target']).toBe('Set up as recurring')
    expect(out['Climbing gym']).toBe('Hidden by you')
  })
})

describe('food cost per person', () => {
  const t = [
    tx('g1', '2026-10-04', 300, 'Market Basket', { categoryId: 'groc' }),
    tx('d1', '2026-10-09', 100, 'Thai Place', { categoryId: 'dine' }),
    tx('g2', '2026-11-04', 240, 'Market Basket', { categoryId: 'groc' }),
    tx('c1', '2026-11-05', 60, 'Dunkin', { categoryId: 'coffee' }),
    tx('s1', '2026-11-06', 500, 'Target', { categoryId: 'shop' }),
  ]
  it('finds food categories by name', () => {
    expect(suggestFoodCategoryIds(categories).sort()).toEqual(['coffee', 'dine', 'groc'])
  })
  it('splits groceries and eating out per person', () => {
    const r = foodCostPerPerson({
      transactions: t,
      categories,
      foodIds: ['groc', 'dine', 'coffee'],
      people: 2,
      month: '2026-11',
      today: '2026-11-15',
    })
    expect(r.perPerson).toBe(150)
    expect(r.groceriesPerPerson).toBe(120)
    expect(r.eatingOutPerPerson).toBe(30)
    expect(r.lastMonthPerPerson).toBe(200)
    expect(r.averagePerPerson).toBe(200)
    expect(r.projectedPerPerson).toBe(300)
    expect(r.trend.at(-1)).toEqual({ month: '2026-11', perPerson: 150 })
  })
})

describe('experiences', () => {
  const t = [
    tx('e1', '2026-11-03', 120, 'Concert tickets', { categoryId: 'events' }),
    tx('e2', '2026-11-08', 80, 'Thai Place', { categoryId: 'dine' }),
    tx('e3', '2026-11-10', 200, 'Market Basket', { categoryId: 'groc' }),
    tx('e4', '2026-10-15', 300, 'Ski lift', { categoryId: 'events' }),
    tx('e5', '2026-10-16', 300, 'Target', { categoryId: 'shop' }),
    tx('v1', '2026-11-12', 500, 'Card payment', { categoryId: 'pay' }),
    tx('v2', '2026-11-13', 250, 'Hotel', { categoryId: 'vac' }),
  ]
  const marks = { categoryIds: ['events'], txnMarks: { e2: true } }
  it('counts marked categories and marked transactions; a transaction mark wins', () => {
    expect(isExperience(t[0], marks)).toBe(true)
    expect(isExperience(t[1], marks)).toBe(true)
    expect(isExperience(t[2], marks)).toBe(false)
    expect(isExperience(t[0], { categoryIds: ['events'], txnMarks: { e1: false } })).toBe(false)
  })
  it('toggling drops a mark that only repeats the category', () => {
    expect(toggleExperienceMark(t[0], { categoryIds: ['events'], txnMarks: {} })).toEqual({ e1: false })
    expect(toggleExperienceMark(t[0], { categoryIds: ['events'], txnMarks: { e1: false } })).toEqual({})
    expect(toggleExperienceMark(t[2], { categoryIds: [], txnMarks: {} })).toEqual({ e3: true })
    expect(canMarkExperience({ amount: -50, categoryType: 'income' })).toBe(false)
  })
  it('sums this month, its share of everyday spending and days since the last one', () => {
    const r = experienceSummary({ transactions: t, categories, ...marks, month: '2026-11', today: '2026-11-30' })
    expect(r.thisMonth).toBe(200)
    expect(r.count).toBe(2)
    expect(r.share).toBeCloseTo(200 / 650)
    expect(r.monthlyAverage).toBe(300)
    expect(r.daysSinceLast).toBe(22)
    expect(r.recent[0].id).toBe('e2')
    expect(r.trend).toHaveLength(12)
  })
  it('suggests experience-like categories', () => {
    expect(suggestExperienceCategoryIds(categories)).toContain('events')
    expect(suggestExperienceCategoryIds(categories)).toContain('vac')
    expect(suggestExperienceCategoryIds(categories)).not.toContain('groc')
  })
})
