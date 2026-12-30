/**
 * Kinds of transactions that move money without being income or spending.
 *
 * - Starting balance: what an account held before PennyPig started tracking
 *   it. It's money to assign the first time around, never income.
 * - Transfer: money moving between your own accounts (transferAccountId).
 * - Reimbursable spending and the deposits that pay it back (see
 *   reimbursements.js): the budget still sees them, reports don't.
 */

import { shiftMonth } from './money'

export const STARTING_BALANCE = 'Starting balance'

/** A "Starting balance" row, from a bank link or a new manual account. */
export function isStartingBalance(txn) {
  if (!txn) return false
  if (typeof txn.isStartingBalance === 'boolean') return txn.isStartingBalance
  return txn.payee === STARTING_BALANCE || txn.merchant === STARTING_BALANCE
}

/** Money moving between your own accounts with no category on it. */
export function isPureTransfer(txn) {
  return Boolean(txn?.transferAccountId) && !txn.categoryId && !txn.isSplit
}

/**
 * Left out of income and spending reports and stats (Money in, Money out,
 * trends, top merchants and the like), though the budget may still use it.
 */
export function offReport(txn) {
  if (!txn) return false
  return isStartingBalance(txn) || Boolean(txn.offReport)
}

/** What month 0 is called on screen. */
export const INITIAL_BUDGET = 'Initial budget'

/**
 * Month 0, the Initial budget: a page just before the budget's start month
 * where the money the accounts already held on the start date gets assigned,
 * and nothing else happens. What's assigned there is each category's
 * Available going into the start month. It's never income or spending, and
 * never feeds the default budget. Null without a start date.
 */
export function openingMonth(startMonth) {
  return startMonth ? shiftMonth(startMonth, -1) : null
}

/** True when `month` (YYYY-MM) is the Initial budget for this start month. */
export function isOpeningMonth(month, startMonth) {
  return Boolean(startMonth) && month === openingMonth(startMonth)
}

/** Where month 0's assignments are saved (budgets.month_year), so they never mix with a real month. */
export function openingKey(startMonth) {
  return startMonth ? `opening:${startMonth}` : null
}

/** The budgets.month_year key for a month on screen. */
export function budgetKey(month, startMonth = null) {
  if (startMonth && month === openingMonth(startMonth)) return openingKey(startMonth)
  return month
}

const PAIR_WINDOW_DAYS = 7

function dayNumber(date) {
  const d = date instanceof Date ? date : new Date(`${String(date || '').slice(0, 10)}T12:00:00`)
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000)
}

/**
 * Accounts a row can be marked as a transfer to: the other open accounts in
 * the budget. Money moving to an investment or other off-budget account
 * leaves the budget, so it keeps a category (a savings goal, say).
 */
export function transferTargets(txn, accounts) {
  return (accounts || []).filter(
    (a) => a.id !== txn?.accountId && !a.closed && a.onBudget !== false && a.type !== 'investment'
  )
}

/**
 * The other side of a transfer in `toAccountId`: same amount the other way,
 * within a week, not already a full transfer, split or reimbursable. A row
 * already marked as a one-sided transfer back to this account counts.
 * Closest date wins. Returns null when there's no such row yet.
 */
export function findTransferPair(txn, toAccountId, transactions) {
  const amt = Number(txn?.amount) || 0
  if (!amt) return null
  const day = dayNumber(txn.date)
  let best = null
  for (const t of transactions || []) {
    if (t.id === txn.id || t.accountId !== toAccountId) continue
    if (Math.abs((Number(t.amount) || 0) + amt) > 0.004) continue
    if (t.isSplit || t.reimbursable || isStartingBalance(t)) continue
    if (t.transferTransactionId) continue
    if (t.transferAccountId && t.transferAccountId !== txn.accountId) continue
    const gap = Math.abs(dayNumber(t.date) - day)
    if (gap > PAIR_WINDOW_DAYS) continue
    if (!best || gap < best.gap) best = { txn: t, gap }
  }
  return best?.txn || null
}
