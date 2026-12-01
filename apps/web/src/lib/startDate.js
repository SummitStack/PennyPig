import { earliestMonth, shiftMonth } from './money'

/** Plaid's longest history for a new bank link. */
export const PLAID_MAX_DAYS = 730

const MONTH_RE = /^\d{4}-\d{2}$/

/** 'YYYY-MM' → 'YYYY-MM-01', or null when no start is set. */
export function startDateOf(month) {
  return month && MONTH_RE.test(month) ? `${month}-01` : null
}

function dayIndex(key) {
  const [y, m, d] = key.split('-').map(Number)
  return Math.round(Date.UTC(y, m - 1, d) / 86400000)
}

/**
 * Days of history to ask Plaid for when linking a bank: back to the 1st of
 * the start month, capped at Plaid's 730. No start month means all history,
 * so the most Plaid allows.
 */
export function historyDaysFor(month, today) {
  const start = startDateOf(month)
  if (!start) return PLAID_MAX_DAYS
  const days = dayIndex(today) - dayIndex(start) + 1
  return Math.min(PLAID_MAX_DAYS, Math.max(1, days))
}

/**
 * Months a start can be picked from, newest first: this month back two years
 * (what a new bank link can fill), or further when older history is already
 * loaded.
 */
export function startMonthChoices(today, transactions = []) {
  const thisMonth = today.slice(0, 7)
  let from = shiftMonth(thisMonth, -24)
  if (transactions.length) {
    const oldest = earliestMonth(transactions)
    if (oldest < from) from = oldest
  }
  const out = []
  for (let m = from, guard = 0; m <= thisMonth && guard < 600; m = shiftMonth(m, 1), guard += 1) out.push(m)
  return out.reverse()
}

/** True when a start month cuts off what Plaid could send for a link today. */
export function startIsBeyondPlaid(month, today) {
  const start = startDateOf(month)
  return Boolean(start) && dayIndex(today) - dayIndex(start) + 1 > PLAID_MAX_DAYS
}
