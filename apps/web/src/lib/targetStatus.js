/**
 * Budget-page status pills for a category's Available amount, like YNAB's.
 *
 * tone:
 * - funded      green, with a check: the target is covered this month
 * - available   green: money left, no target (or the target asks for nothing)
 * - spent       grey, with a check: the target was covered and it's all spent
 * - zero        grey: nothing left, no target
 * - underfunded yellow: the target isn't covered yet
 * - overspent   red: spent more than the category had, in cash
 * - credit      orange: overspent, but only on a credit card
 */

const EPS = 0.005

/**
 * How much of a target this month counts as covered.
 * Monthly spending targets count money left over from last month too ("refill
 * up to"), so a category that still holds enough needs nothing new. Savings
 * goals, by-date and percent-of-income targets count only this month's
 * assignment, since they ask for a contribution each month.
 */
export function targetFunded({ target, assigned = 0, carryover = 0, isSavingsGoal = false }) {
  const a = Number(assigned) || 0
  if (!target) return a
  const countsLeftover = target.targetType === 'monthly' && !isSavingsGoal
  if (!countsLeftover) return a
  return a + Math.max(0, Number(carryover) || 0)
}

/** What's still missing from a target this month (0 when covered). */
export function targetShortfall({ needed, funded }) {
  const n = Number(needed) || 0
  if (n <= 0) return 0
  const gap = n - (Number(funded) || 0)
  return gap > EPS ? Math.round(gap * 100) / 100 : 0
}

export function availableStatus({ available, needed = 0, funded = 0, hasTarget = false, creditOnly = false }) {
  const avail = Number(available) || 0
  if (avail < -EPS) {
    return creditOnly
      ? { tone: 'credit', check: false, label: 'Overspent on a credit card' }
      : { tone: 'overspent', check: false, label: 'Overspent' }
  }
  const need = Number(needed) || 0
  if (hasTarget && need > 0) {
    const short = targetShortfall({ needed: need, funded })
    if (short > 0) {
      return { tone: 'underfunded', check: false, label: `Target underfunded by $${short.toFixed(2)}` }
    }
    return avail > EPS
      ? { tone: 'funded', check: true, label: 'Target funded' }
      : { tone: 'spent', check: true, label: 'Target funded and fully spent' }
  }
  return avail > EPS
    ? { tone: 'available', check: false, label: 'Money available' }
    : { tone: 'zero', check: false, label: 'Nothing available' }
}

/** Tailwind classes for each pill tone. */
export const PILL_CLASSES = {
  funded: 'bg-status-success/15 text-status-success',
  available: 'bg-status-success/15 text-status-success',
  spent: 'bg-surface-container-high text-on-surface-variant',
  zero: 'bg-surface-container-high text-on-surface-variant',
  underfunded: 'bg-status-caution/20 text-status-caution',
  overspent: 'bg-status-error/10 text-status-error hover:bg-status-error/15',
  credit: 'bg-status-warning/10 text-status-warning hover:bg-status-warning/15',
}
