/**
 * Payday plan: a saved split for each paycheck (rent $800, groceries $250,
 * emergency fund $200 …). When a paycheck lands, one tap assigns it. What the
 * plan doesn't cover stays in Ready to assign.
 */
import { incomeMonthKey } from './budgetMath'
import { isStartingBalance } from './txnKinds'

/** Income deposits in `month` that the plan hasn't been applied to yet, oldest first. */
export function newPaychecks({ transactions, categories, month, appliedIds = [], minAmount = 0 }) {
  const income = new Set(categories.filter((c) => c.type === 'income').map((c) => c.id))
  const done = new Set(appliedIds)
  return (transactions || [])
    .filter(
      (t) =>
        income.has(t.categoryId) &&
        Number(t.amount) < 0 &&
        !t.excludeFromBudget &&
        !isStartingBalance(t) &&
        t.cleared !== false &&
        !done.has(t.id) &&
        incomeMonthKey(t) === month &&
        -Number(t.amount) >= minAmount
    )
    .sort((a, b) => new Date(a.date) - new Date(b.date))
}

/**
 * Splits `amount` across the plan lines in order. A line gets its full amount
 * while money lasts, then what's left; later lines get nothing.
 * Returns { allocations: [{ categoryId, amount }], leftover, short }.
 */
export function allocatePaycheck(lines, amount) {
  let left = Math.round(Math.max(0, Number(amount) || 0) * 100) / 100
  const allocations = []
  let wanted = 0
  for (const line of lines || []) {
    const want = Math.max(0, Number(line.amount) || 0)
    if (!line.categoryId || want <= 0) continue
    wanted += want
    const give = Math.min(want, left)
    if (give > 0) allocations.push({ categoryId: line.categoryId, amount: Math.round(give * 100) / 100 })
    left = Math.round((left - give) * 100) / 100
  }
  return { allocations, leftover: left, short: Math.round(Math.max(0, wanted - Number(amount || 0)) * 100) / 100 }
}

/** Total the plan asks for per paycheck. */
export function planTotal(lines) {
  return Math.round((lines || []).reduce((s, l) => s + Math.max(0, Number(l.amount) || 0), 0) * 100) / 100
}

/** Keeps the applied-id list short: the plan only needs recent paychecks. */
export function rememberApplied(appliedIds, ids, keep = 40) {
  return [...(appliedIds || []), ...ids].slice(-keep)
}
