import { beforeEach, describe, expect, it, vi } from 'vitest'

// A small in-memory stand-in for the budgets and category_targets tables.
const db = { budgets: [], category_targets: [] }
let nextId = 1

function query(table) {
  const filters = []
  let op = 'select'
  let payload = null
  let options = {}
  let single = false
  const run = () => {
    if (op === 'upsert') {
      for (const row of payload) {
        const found = db[table].find(
          (r) => r.user_id === row.user_id && r.category_id === row.category_id && r.month_year === row.month_year
        )
        if (found) {
          if (!options.ignoreDuplicates) Object.assign(found, row)
        } else {
          db[table].push({ id: `id${nextId++}`, ...row })
        }
      }
      const saved = db[table].find(
        (r) => r.user_id === payload[0].user_id && r.category_id === payload[0].category_id && r.month_year === payload[0].month_year
      )
      return { data: single ? saved : null, error: null }
    }
    const data = db[table].filter((r) => filters.every((f) => f(r))).map((r) => ({ ...r }))
    return { data, error: null }
  }
  const q = {
    select: () => q,
    eq: (col, val) => (filters.push((r) => r[col] === val), q),
    in: (col, vals) => (filters.push((r) => vals.includes(r[col])), q),
    upsert: (rows, opts = {}) => ((op = 'upsert'), (payload = Array.isArray(rows) ? rows : [rows]), (options = opts), q),
    single: () => ((single = true), q),
    then: (resolve, reject) => Promise.resolve(run()).then(resolve, reject),
  }
  return q
}

vi.mock('../src/lib/supabase', () => ({
  supabase: { from: (table) => query(table) },
  getActingUser: async () => ({ id: 'u' }),
}))

vi.mock('../src/lib/money', async (orig) => {
  const real = await orig()
  return { ...real, currentMonthKey: () => '2027-01' }
})

const { useBudgetStore } = await import('../src/store/budgetStore')
const { useTransactionStore } = await import('../src/store/transactionStore')

const categories = [
  { id: 'needs', name: 'Needs', type: 'expense', parentId: null, isSystem: true },
  { id: 'rent', name: 'Rent', type: 'expense', parentId: 'needs' },
  { id: 'food', name: 'Groceries', type: 'expense', parentId: 'needs' },
]

function row(month, category, amount) {
  return { id: `id${nextId++}`, user_id: 'u', category_id: category, month_year: month, amount }
}

beforeEach(() => {
  db.budgets = [row('2026-12', 'rent', 1500), row('2026-12', 'food', 600)]
  db.category_targets = []
  useTransactionStore.setState({ categories, transactions: [], splits: [], accounts: [] })
  useBudgetStore.setState({
    budgets: {},
    budgetIds: {},
    defaults: {},
    defaultIds: {},
    filledFromDefaults: {},
    editingDefaults: false,
    budgetStartMonth: '2026-12',
    currentMonth: '2027-01',
  })
})

const amounts = (month) =>
  Object.fromEntries(db.budgets.filter((r) => r.month_year === month).map((r) => [r.category_id, r.amount]))

describe('default budget in the store', () => {
  it("starts a new month from the first month's budget", async () => {
    await useBudgetStore.getState().loadBudgets('2027-01')
    expect(amounts('default')).toEqual({ rent: 1500, food: 600 })
    expect(amounts('2027-01')).toEqual({ rent: 1500, food: 600 })
    expect(useBudgetStore.getState().budgets['2027-01']).toMatchObject({ rent: 1500, food: 600 })
    expect(useBudgetStore.getState().filledFromDefaults['2027-01']).toBe(true)
  })

  it("doesn't carry a mid-month change into the next month", async () => {
    const store = useBudgetStore.getState()
    await store.loadBudgets('2027-01')
    await useBudgetStore.getState().updateBudget('food', 900)
    useBudgetStore.getState().setCurrentMonth('2027-02')
    await useBudgetStore.getState().loadBudgets('2027-02')
    expect(amounts('2027-01').food).toBe(900)
    expect(amounts('2027-02')).toEqual({ rent: 1500, food: 600 })
  })

  it('carries a change saved as the default', async () => {
    await useBudgetStore.getState().loadBudgets('2027-01')
    await useBudgetStore.getState().updateBudget('food', 900)
    await useBudgetStore.getState().saveMonthAsDefault()
    await useBudgetStore.getState().loadBudgets('2027-02')
    expect(amounts('default')).toEqual({ rent: 1500, food: 900 })
    expect(amounts('2027-02')).toEqual({ rent: 1500, food: 900 })
  })

  it('leaves a month that already has amounts alone, and past months too', async () => {
    db.budgets.push(row('2027-01', 'rent', 1400))
    await useBudgetStore.getState().loadBudgets('2027-01')
    expect(amounts('2027-01')).toEqual({ rent: 1400 })
    await useBudgetStore.getState().loadBudgets('2026-11')
    expect(amounts('2026-11')).toEqual({})
  })

  it('edits one default without touching the month', async () => {
    await useBudgetStore.getState().loadBudgets('2027-01')
    await useBudgetStore.getState().updateDefault('rent', 1600)
    expect(amounts('default').rent).toBe(1600)
    expect(amounts('2027-01').rent).toBe(1500)
    expect(useBudgetStore.getState().getDefaultFor('needs')).toBe(2200)
  })

  it('resets a month to the defaults on request', async () => {
    await useBudgetStore.getState().loadBudgets('2027-01')
    await useBudgetStore.getState().updateBudget('food', 900)
    const result = await useBudgetStore.getState().applyDefaultsToMonth()
    expect(result.success).toBe(true)
    expect(amounts('2027-01')).toEqual({ rent: 1500, food: 600 })
  })

  it("doesn't build defaults from the month being opened when it is the initial month", async () => {
    db.budgets = []
    useBudgetStore.setState({ budgetStartMonth: '2027-01' })
    await useBudgetStore.getState().loadBudgets('2027-01')
    expect(amounts('default')).toEqual({})
    expect(amounts('2027-01')).toEqual({})
  })
})
