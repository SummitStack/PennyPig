/**
 * When will a savings goal be done? Projects from what's been assigned to it
 * lately, so "Vacation: $500 of $3,000, done by Jun 2027 at your pace".
 */
import { shiftMonth } from './money'
import { targetDueDate } from './budgetMath'

/** Average assigned per month over the last `months` months up to `month` (inclusive). */
export function averageAssigned(budgetsByMonth, categoryId, month, months = 3) {
  let sum = 0
  let seen = 0
  let m = month
  for (let i = 0; i < months; i += 1) {
    const row = budgetsByMonth?.[m]
    if (row && row[categoryId] !== undefined) {
      sum += Number(row[categoryId]) || 0
      seen += 1
    } else if (row) {
      seen += 1
    }
    m = shiftMonth(m, -1)
  }
  return seen ? Math.round((sum / seen) * 100) / 100 : 0
}

/**
 * Returns null without a goal amount, otherwise
 * { goal, saved, remaining, pct, pace, finishMonth, dueMonth, status }
 * status: 'done' | 'on_track' | 'behind' | 'no_pace'
 */
export function projectGoal({ target, available, budgetsByMonth, categoryId, month }) {
  if (!target || target.targetType !== 'by_date') return null
  const goal = Number(target.amount) || 0
  if (goal <= 0) return null
  const saved = Math.max(0, Number(available) || 0)
  const remaining = Math.max(0, Math.round((goal - saved) * 100) / 100)
  const pct = Math.min(100, Math.round((saved / goal) * 100))
  const due = targetDueDate(target, month)
  const dueMonth = due ? due.slice(0, 7) : null
  const pace = averageAssigned(budgetsByMonth, categoryId, month)
  if (remaining <= 0) return { goal, saved, remaining: 0, pct: 100, pace, finishMonth: month, dueMonth, status: 'done' }
  if (pace <= 0) return { goal, saved, remaining, pct, pace, finishMonth: null, dueMonth, status: 'no_pace' }
  const monthsNeeded = Math.ceil(remaining / pace)
  const finishMonth = shiftMonth(month, monthsNeeded)
  const status = dueMonth && finishMonth > dueMonth ? 'behind' : 'on_track'
  return { goal, saved, remaining, pct, pace, finishMonth, dueMonth, status }
}
