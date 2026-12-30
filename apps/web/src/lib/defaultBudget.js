/**
 * The default budget: one amount per category that each new month starts
 * from. It lives in the budgets table under month_year 'default', so it never
 * mixes with a real month and needs no new table.
 *
 * - You set it yourself on the Default budget page (or save a month as it).
 *   It's never copied from a month: the first month gets adjusted to zero
 *   out too, so its amounts aren't the plan.
 * - Every month opened with nothing assigned yet starts from it: from the
 *   start month on when the budget has a start date (the first month too),
 *   otherwise from the current calendar month on.
 * - Changes made inside a month stay in that month unless they're saved as
 *   the default.
 * - The Initial budget (month 0) never uses it and never feeds it.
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

/** True when the default budget has at least one amount. */
export function hasDefaults(defaults) {
  return Object.values(defaults || {}).some((v) => Number(v) !== 0)
}

/**
 * Whether a month should be filled from the default budget when it's opened.
 * Only months with no saved assignments, so a filled or edited month is never
 * touched again; never month 0. With a start date, every month from the start
 * month on qualifies, the first one included. Without one, only months from
 * the current calendar month on, so old history keeps what was assigned.
 */
export function shouldFillFromDefaults({
  month,
  todayMonth,
  startMonth = null,
  monthHasRows,
  isMonthZero = false,
  defaults,
}) {
  if (!isMonthKey(month) || isMonthZero) return false
  if (monthHasRows) return false
  const from = startMonth && isMonthKey(startMonth) ? startMonth : todayMonth
  if (from && month < from) return false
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
