/**
 * Tracking-only accounts (investments, loans, anything with "Use in my budget"
 * off) count toward net worth but never toward the budget.
 */

export function isTrackingOnly(account) {
  return account?.onBudget === false
}

/**
 * A transaction stays out of the budget when it was marked that way or when it
 * sits in a tracking-only account. Without the second part, a dividend or a
 * buy inside a brokerage account landed in Ready to Assign and the review queue.
 * The on-budget side of a transfer into a tracking account still counts.
 */
export function excludedFromBudget(row, account) {
  return Boolean(row?.exclude_from_budget ?? row?.excludeFromBudget) || isTrackingOnly(account)
}
