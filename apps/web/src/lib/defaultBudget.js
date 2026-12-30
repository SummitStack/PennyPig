/**
 * The default budget: one amount per category that each new month starts
 * from. It lives in the budgets table under month_year 'default', so it never
 * mixes with a real month and needs no new table.
 *
 * - First built from the first real month's budget (the start month, or the first month
 *   with assignments when the budget uses all history).
 * - A month from the current calendar month on, opened with nothing assigned
 *   yet, is filled from it.
 * - Changes made inside a month stay in that month unless they're saved as
 *   the default.
 */

export const DEFAULT_BUDGET_KEY = 'default'

const MONTH_RE = /^\d{4}-\d{2}$/

/** True for a real calendar month key (not month 0's 'opening:' key or 'default'). */
export function isMonthKey(key) {
  return MONTH_RE.test(String(key || ''))
}

/** Rows that belong to the default budget, split from the rest. */
export function splitDefaultRows(rows) {
  const defaults = []
  const months = []
  for (const row of rows || []) {
    if (row?.month_year === DEFAULT_BUDGET_KEY) defaults.push(row)
    else months.push(row)
  }
  return { defaults, months }
}

/**
 * The first real month of the budget: the start month when one is
 * chosen, otherwise the first calendar month that has assignments.
 */
export function firstBudgetMonth(budgetsByMonth, startMonth = null) {
  if (startMonth && MONTH_RE.test(startMonth)) return startMonth
  const months = Object.keys(budgetsByMonth || {})
    .filter((key) => isMonthKey(key))
    .filter((key) => Object.values(budgetsByMonth[key] || {}).some((v) => Number(v) !== 0))
    .sort()
  return months[0] || null
}

/** The non-zero amounts of a month, as a default budget. */
export function defaultsFromMonth(amounts) {
  const out = {}
  for (const [id, value] of Object.entries(amounts || {})) {
    const n = Number(value) || 0
    if (n !== 0) out[id] = n
  }
  return out
}

/** True when the default budget has at least one amount. */
export function hasDefaults(defaults) {
  return Object.values(defaults || {}).some((v) => Number(v) !== 0)
}

/**
 * Whether a month should be filled from the default budget when it's opened.
 * Only months from the current calendar month on, so past months keep what
 * was assigned; only months with no saved assignments, so a filled or edited
 * month is never touched again; never month 0.
 */
export function shouldFillFromDefaults({ month, todayMonth, monthHasRows, isMonthZero = false, defaults }) {
  if (!isMonthKey(month) || isMonthZero) return false
  if (monthHasRows) return false
  if (todayMonth && month < todayMonth) return false
  return hasDefaults(defaults)
}

/** budgets rows for a month from the default budget, limited to categories that still exist. */
export function defaultRowsFor({ defaults, monthKey, userId, categoryIds }) {
  const allowed = categoryIds ? new Set(categoryIds) : null
  const now = new Date().toISOString()
  return Object.entries(defaults || {})
    .filter(([id, value]) => Number(value) !== 0 && (!allowed || allowed.has(id)))
    .map(([id, value]) => ({
      user_id: userId,
      category_id: id,
      amount: Number(value) || 0,
      period: 'monthly',
      month_year: monthKey,
      updated_at: now,
    }))
}
