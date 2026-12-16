/**
 * Food cost per person: groceries plus eating out, divided by the number
 * of people in the household (a saved setting).
 */
import { getLeafCategories, isUnderSavingsGoals } from './categories'
import { dayKeyOf } from './statDates'
import { shiftMonth } from './money'
import { offReport } from './txnKinds'

const FOOD_RE = /\b(food|grocer(y|ies)|supermarket|dining|restaurants?|take ?out|takeaway|coffee|cafe|meals?|lunch(es)?|dinners?|snacks?|delivery|fast food|bakery)\b/i
const GROCERY_RE = /\b(grocer(y|ies)|supermarket|market|food at home)\b/i

/** Food categories picked by name (the category or its group), used until the user picks their own. */
export function suggestFoodCategoryIds(categories) {
  const byId = Object.fromEntries((categories || []).map((c) => [c.id, c]))
  return getLeafCategories(categories || [], 'expense')
    .filter((c) => !c.isCcPayment && !isUnderSavingsGoals(categories, c))
    .filter((c) => FOOD_RE.test(c.name) || (c.parentId && FOOD_RE.test(byId[c.parentId]?.name || '')))
    .filter((c) => !/\b(pet|dog|cat)\b/i.test(c.name))
    .map((c) => c.id)
}

export function isGroceryCategory(cat) {
  return GROCERY_RE.test(cat?.name || '')
}

function foodByMonth({ transactions, categories, splitsByTxn = {}, foodIds }) {
  const ids = new Set(foodIds)
  const byId = Object.fromEntries((categories || []).map((c) => [c.id, c]))
  const out = {} // month -> { groceries, eatingOut }
  const add = (key, catId, amt) => {
    if (!ids.has(catId) || amt <= 0) return
    const m = key.slice(0, 7)
    if (!out[m]) out[m] = { groceries: 0, eatingOut: 0 }
    if (isGroceryCategory(byId[catId])) out[m].groceries += amt
    else out[m].eatingOut += amt
  }
  for (const t of transactions || []) {
    if (t.excludeFromBudget || offReport(t) || t.cleared === false) continue
    if (t.transferAccountId && !t.categoryId && !t.isSplit) continue
    const key = dayKeyOf(t.date)
    if (t.isSplit && splitsByTxn[t.id]) {
      for (const s of splitsByTxn[t.id]) add(key, s.categoryId, Number(s.amount) || 0)
      continue
    }
    add(key, t.categoryId, Number(t.amount) || 0)
  }
  return out
}

/**
 * Returns { people, month, thisMonth, perPerson, projectedPerPerson,
 * groceriesPerPerson, eatingOutPerPerson, lastMonthPerPerson,
 * averagePerPerson, monthsInAverage, trend: [{ month, perPerson }] }.
 * `month` is the month shown; `today` (YYYY-MM-DD) projects a month in progress.
 */
export function foodCostPerPerson({ transactions, categories, splitsByTxn = {}, foodIds, people, month, today, months = 6 }) {
  const n = Math.max(1, Math.round(Number(people) || 1))
  const data = foodByMonth({ transactions, categories, splitsByTxn, foodIds })
  const round = (v) => Math.round(v * 100) / 100
  const totalOf = (m) => (data[m] ? data[m].groceries + data[m].eatingOut : 0)
  const cur = data[month] || { groceries: 0, eatingOut: 0 }
  const thisMonth = totalOf(month)

  let projected = null
  if (today && today.slice(0, 7) === month) {
    const [y, mo] = month.split('-').map(Number)
    const days = new Date(y, mo, 0).getDate()
    const day = Number(today.slice(8, 10))
    if (day >= 5) projected = round((thisMonth / day) * days / n)
  }

  // Average of the full months before this one that have any food spending.
  const prior = []
  for (let i = 1; i <= 3; i += 1) {
    const m = shiftMonth(month, -i)
    if (data[m]) prior.push(totalOf(m))
  }
  const trend = []
  for (let i = months - 1; i >= 0; i -= 1) {
    const m = shiftMonth(month, -i)
    trend.push({ month: m, perPerson: round(totalOf(m) / n) })
  }

  return {
    people: n,
    month,
    thisMonth: round(thisMonth),
    perPerson: round(thisMonth / n),
    projectedPerPerson: projected,
    groceriesPerPerson: round(cur.groceries / n),
    eatingOutPerPerson: round(cur.eatingOut / n),
    lastMonthPerPerson: round(totalOf(shiftMonth(month, -1)) / n),
    averagePerPerson: prior.length ? round(prior.reduce((s, v) => s + v, 0) / prior.length / n) : null,
    monthsInAverage: prior.length,
    trend,
  }
}
