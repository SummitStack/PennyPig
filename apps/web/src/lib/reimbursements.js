/**
 * Reimbursable spending: money you put out for someone else (an employer, a
 * client, a friend) that you expect back.
 *
 * - With a category (say Work Expenses, or one of the Kids categories), a
 *   reimbursable outflow is spending in that category, and the deposit that
 *   pays it back goes back into the same category. Neither shows in reports or
 *   stats as spending or income.
 * - With no category, it stays out of every category. It still left your
 *   account, so Ready to assign is lower by whatever is still owed. Card
 *   spending moves into the card's payment category, the same as funded card
 *   spending, so the card bill is covered. Paid back, Ready to assign recovers it.
 * - Either way, an inflow matched to reimbursable spending is not income. Any
 *   unmatched part of the inflow (say a paycheck that carries an expense
 *   refund) stays income.
 *
 * Amounts are signed the Plaid way: positive = outflow, negative = inflow.
 */

import { dayKeyOf, daysBetween } from './statDates'
import { normalizePayeeKey } from './payee'

const round = (n) => Math.round((Number(n) || 0) * 100) / 100
const cents = (n) => Math.round((Number(n) || 0) * 100)

/** Can this transaction be marked reimbursable? Spending in an account you budget from. */
export function canBeReimbursable(txn) {
  if (!txn) return false
  if (txn.transferAccountId || txn.isSplit) return false
  if (txn.inTrackingAccount) return false
  return (Number(txn.amount) || 0) > 0
}

/** Reimbursable spending that sits in a spending category (it offsets there when paid back). */
export function hasReimburseCategory(txn) {
  return Boolean(txn?.reimbursable && txn.categoryId && txn.categoryType !== 'income')
}

/** Can this inflow pay back reimbursable spending? */
export function canBeReimbursement(txn) {
  if (!txn) return false
  if (txn.transferAccountId || txn.isSplit) return false
  if (txn.inTrackingAccount) return false
  return (Number(txn.amount) || 0) < 0
}

export function mapMatchRow(row) {
  return {
    id: row.id,
    expenseId: row.expense_id,
    inflowId: row.inflow_id,
    amount: round(row.amount),
  }
}

/**
 * Adds the reimbursement fields to each transaction and works out whether it
 * counts toward the budget. Safe to call again after any change: it reads
 * `excludeFromBudgetBase`, the user's own "not in budget" choice, and never
 * the derived flag.
 *
 * Expense fields: reimbursable, reimburseFrom, reimbursements [{ inflowId,
 * amount, date, cleared }], reimbursed, owed.
 * Inflow fields: reimbursementOf [{ expenseId, amount }], reimbursedIn,
 * reimbursementCredits [{ categoryId, amount }] for the part going back to a
 * category. offReport marks rows that reports and stats leave out.
 */
export function applyReimbursements(transactions, matches = []) {
  const byId = new Map(transactions.map((t) => [t.id, t]))
  const byExpense = new Map()
  const byInflow = new Map()
  for (const m of matches || []) {
    const expense = byId.get(m.expenseId)
    const inflow = byId.get(m.inflowId)
    if (!expense || !inflow) continue
    if (!byExpense.has(m.expenseId)) byExpense.set(m.expenseId, [])
    if (!byInflow.has(m.inflowId)) byInflow.set(m.inflowId, [])
    byExpense.get(m.expenseId).push({
      matchId: m.id,
      inflowId: m.inflowId,
      amount: round(m.amount),
      date: inflow.date,
      cleared: inflow.cleared !== false,
      payee: inflow.payee || inflow.merchant || '',
    })
    byInflow.get(m.inflowId).push({ matchId: m.id, expenseId: m.expenseId, amount: round(m.amount) })
  }

  return transactions.map((t) => {
    const base = Boolean(t.excludeFromBudgetBase ?? t.excludeFromBudget)
    const out = { ...t, excludeFromBudgetBase: base }
    const amt = Number(t.amount) || 0

    if (t.reimbursable && canBeReimbursable(t)) {
      const reimbursements = byExpense.get(t.id) || []
      const reimbursed = round(reimbursements.reduce((s, r) => s + r.amount, 0))
      out.reimbursable = true
      out.reimbursements = reimbursements
      out.reimbursed = reimbursed
      out.owed = round(Math.max(0, amt - reimbursed))
      out.reimbursementOf = []
      out.reimbursedIn = 0
      out.reimbursementCredits = []
      out.offReport = true
      // With a category it's budgeted there; with none it stays out (owedAt).
      out.excludeFromBudget = hasReimburseCategory(t) ? base : true
      return out
    }

    out.reimbursable = false
    out.reimbursements = []
    out.reimbursed = 0
    out.owed = 0
    const links = canBeReimbursement(t) ? byInflow.get(t.id) || [] : []
    const reimbursedIn = round(Math.min(-amt, links.reduce((s, l) => s + l.amount, 0)))
    out.reimbursementOf = links
    out.reimbursedIn = links.length ? reimbursedIn : 0
    const credits = new Map()
    for (const l of links) {
      const expense = byId.get(l.expenseId)
      if (!hasReimburseCategory(expense) || !canBeReimbursable(expense)) continue
      credits.set(expense.categoryId, round((credits.get(expense.categoryId) || 0) + l.amount))
    }
    out.reimbursementCredits = [...credits.entries()].map(([categoryId, amount]) => ({ categoryId, amount }))
    // An inflow that is all reimbursement isn't income and needs no category.
    const allPayback = links.length > 0 && cents(reimbursedIn) >= cents(-amt)
    out.excludeFromBudget = base || allPayback
    out.offReport = allPayback
    return out
  })
}

/** The part of an inflow that counts as income: what's left after reimbursements. */
export function incomePart(txn) {
  const amt = Number(txn?.amount) || 0
  if (amt >= 0) return 0
  return Math.max(0, -amt - (Number(txn.reimbursedIn) || 0))
}

function monthEndKey(month) {
  const [y, m] = month.split('-').map(Number)
  const last = new Date(y, m, 0).getDate()
  return `${month}-${String(last).padStart(2, '0')}`
}

/**
 * Reimbursable spending still owed to you at the end of `month` (YYYY-MM), or
 * today when month is null. Only cleared spending and cleared paybacks count,
 * the same as everywhere else in the budget.
 */
export function owedAt(transactions, month = null, { fromMonth = null } = {}) {
  const end = month ? monthEndKey(month) : null
  const from = fromMonth ? `${fromMonth}-01` : null
  let total = 0
  for (const t of transactions || []) {
    if (!t.reimbursable || t.cleared === false) continue
    // With a category, the category carries it, not Ready to assign.
    if (hasReimburseCategory(t)) continue
    const key = dayKeyOf(t.date)
    if (end && key > end) continue
    if (from && key < from) continue
    let paid = 0
    for (const r of t.reimbursements || []) {
      if (r.cleared === false) continue
      if (end && dayKeyOf(r.date) > end) continue
      paid += Number(r.amount) || 0
    }
    total += Math.max(0, (Number(t.amount) || 0) - paid)
  }
  return round(total)
}

/**
 * Reimbursable spending not yet fully paid back, oldest first, with how many
 * days it has been waiting.
 */
export function openReimbursables(transactions, today = new Date()) {
  const todayKey = dayKeyOf(today)
  return (transactions || [])
    .filter((t) => t.reimbursable && t.owed > 0.004)
    .map((t) => ({
      id: t.id,
      date: t.date,
      payee: t.payee || t.merchant || 'Unknown',
      account: t.account || '',
      from: t.reimburseFrom || '',
      amount: round(t.amount),
      owed: round(t.owed),
      reimbursed: round(t.reimbursed),
      pending: t.cleared === false,
      days: Math.max(0, daysBetween(dayKeyOf(t.date), todayKey)),
    }))
    .sort((a, b) => dayKeyOf(a.date).localeCompare(dayKeyOf(b.date)) || a.payee.localeCompare(b.payee))
}

/** Totals of what's owed, grouped by who owes it. Unnamed sources share one row. */
export function owedBySource(open) {
  const groups = new Map()
  for (const item of open || []) {
    const key = item.from.trim().toLowerCase()
    if (!groups.has(key)) groups.set(key, { from: item.from.trim(), owed: 0, count: 0, oldestDays: 0 })
    const g = groups.get(key)
    g.owed = round(g.owed + item.owed)
    g.count += 1
    g.oldestDays = Math.max(g.oldestDays, item.days)
  }
  return [...groups.values()].sort((a, b) => b.owed - a.owed)
}

/**
 * Smallest set of open items whose owed amounts add up exactly to `target`
 * dollars, preferring the oldest. Searches up to `limit` items.
 */
function exactSubset(items, target, limit = 24) {
  const goal = cents(target)
  if (goal <= 0) return null
  const pool = items.slice(0, limit)
  // reach[sum] = indices that make that sum with the fewest items
  const reach = new Map([[0, []]])
  for (let i = 0; i < pool.length; i += 1) {
    const value = cents(pool[i].owed)
    if (value <= 0) continue
    const entries = [...reach.entries()]
    for (const [sum, picks] of entries) {
      const next = sum + value
      if (next > goal) continue
      const have = reach.get(next)
      if (!have || have.length > picks.length + 1) reach.set(next, [...picks, i])
    }
    if (reach.has(goal) && reach.get(goal).length === 1) break
  }
  const picks = reach.get(goal)
  return picks ? picks.map((i) => pool[i]) : null
}

function sourceMatches(from, inflow) {
  const key = normalizePayeeKey(from)
  if (!key) return false
  const hay = `${normalizePayeeKey(inflow.payee)} ${normalizePayeeKey(inflow.merchant)}`
  return hay.includes(key)
}

/**
 * Suggests which open reimbursable items an inflow pays back: the items whose
 * owed amounts add up exactly to the inflow, spent on or before it. Items whose
 * source appears in the inflow's payee are tried first. Returns lines
 * [{ expenseId, amount }] or null.
 */
export function suggestMatch(inflow, open) {
  if (!canBeReimbursement(inflow)) return null
  const amount = -Number(inflow.amount)
  const inflowKey = dayKeyOf(inflow.date)
  const eligible = (open || []).filter((o) => o.owed > 0 && dayKeyOf(o.date) <= inflowKey)
  if (eligible.length === 0) return null
  const named = eligible.filter((o) => sourceMatches(o.from, inflow))
  const tries = named.length ? [named, eligible] : [eligible]
  for (const pool of tries) {
    const single = pool.find((o) => cents(o.owed) === cents(amount))
    if (single) return [{ expenseId: single.id, amount: single.owed }]
    const subset = exactSubset(pool, amount)
    if (subset) return subset.map((o) => ({ expenseId: o.id, amount: o.owed }))
  }
  return null
}

/**
 * Recent inflows that look like they pay back open reimbursable spending:
 * unmatched, not a transfer, and an exact fit for some of what's owed.
 */
export function likelyReimbursements(transactions, { withinDays = 120 } = {}) {
  const open = openReimbursables(transactions)
  if (open.length === 0) return []
  const oldest = dayKeyOf(open[0].date)
  const out = []
  for (const t of transactions || []) {
    if (!canBeReimbursement(t)) continue
    if ((t.reimbursementOf || []).length) continue
    if (t.excludeFromBudgetBase) continue
    const key = dayKeyOf(t.date)
    if (key < oldest) continue
    const lines = suggestMatch(t, open)
    if (!lines) continue
    const firstSpent = Math.min(
      ...lines.map((l) => {
        const item = open.find((o) => o.id === l.expenseId)
        return item ? daysBetween(dayKeyOf(item.date), key) : 0
      })
    )
    if (firstSpent > withinDays) continue
    out.push({ inflow: t, lines })
  }
  return out.sort((a, b) => dayKeyOf(b.inflow.date).localeCompare(dayKeyOf(a.inflow.date)))
}

/**
 * Checks a set of match lines for one inflow. Each line pays back at most what
 * the expense still owes (not counting this inflow's own earlier lines), and
 * the lines together can't be more than the inflow.
 * Returns an error message or null.
 */
export function validateMatch(inflow, lines, transactions) {
  if (!canBeReimbursement(inflow)) return 'Only money coming in can pay back an expense.'
  const byId = new Map((transactions || []).map((t) => [t.id, t]))
  let total = 0
  const seen = new Set()
  for (const line of lines || []) {
    const expense = byId.get(line.expenseId)
    if (!expense || !expense.reimbursable) return 'That expense is not marked reimbursable.'
    if (seen.has(line.expenseId)) return 'Each expense can be listed once.'
    seen.add(line.expenseId)
    const amount = cents(line.amount)
    if (amount <= 0) return 'Amounts must be more than zero.'
    const fromOthers = (expense.reimbursements || [])
      .filter((r) => r.inflowId !== inflow.id)
      .reduce((s, r) => s + cents(r.amount), 0)
    const room = cents(expense.amount) - fromOthers
    if (amount > room) {
      return `${expense.payee || 'That expense'} only has ${(room / 100).toFixed(2)} left to pay back.`
    }
    total += amount
  }
  if (total > cents(-Number(inflow.amount))) return 'The amounts add up to more than this deposit.'
  return null
}
