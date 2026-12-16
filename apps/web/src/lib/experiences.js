/**
 * Life well spent: money that went to experiences (trips, concerts,
 * climbing gyms, dinners out with friends, whatever the person counts).
 *
 * A transaction counts when its category is marked as an experience, or
 * the transaction itself is marked. A mark on the transaction wins either
 * way, so one dinner can count and the grocery run in the same category
 * can't. Marks live in users.preferences:
 *   experienceCategoryIds: [categoryId]
 *   experienceTxns: { [transactionId]: true | false }
 */
import { getLeafCategories } from './categories'
import { dayKeyOf, daysBetween } from './statDates'
import { shiftMonth } from './money'
import { offReport } from './txnKinds'

const EXPERIENCE_RE =
  /\b(travel|trips?|vacation|holiday|flights?|hotels?|lodging|camping|adventures?|experiences?|concerts?|shows?|events?|tickets?|movies?|theat(er|re)|museums?|festivals?|outdoors?|hiking|climbing|ski(ing)?|golf|lessons?|classes|hobbies|hobby|fun|entertainment|recreation|date night|going out)\b/i

/** Categories that sound like experiences, offered as a starting point. */
export function suggestExperienceCategoryIds(categories) {
  return getLeafCategories(categories || [], 'expense')
    .filter((c) => !c.isCcPayment && EXPERIENCE_RE.test(c.name))
    .map((c) => c.id)
}

/** Whether one transaction counts, after its own mark. */
export function isExperience(txn, { categoryIds = [], txnMarks = {} } = {}) {
  if (Object.prototype.hasOwnProperty.call(txnMarks, txn.id)) return Boolean(txnMarks[txn.id])
  return Boolean(txn.categoryId) && categoryIds.includes(txn.categoryId)
}

/** Can this transaction be marked at all: spending, not a transfer or income. */
export function canMarkExperience(txn) {
  return !txn.transferAccountId && Number(txn.amount) > 0 && txn.categoryType !== 'income'
}

/** Save-ready marks after toggling one transaction. Drops a mark that only repeats its category. */
export function toggleExperienceMark(txn, { categoryIds = [], txnMarks = {} } = {}) {
  const next = { ...txnMarks }
  const now = isExperience(txn, { categoryIds, txnMarks })
  const byCategory = Boolean(txn.categoryId) && categoryIds.includes(txn.categoryId)
  if (!now === byCategory) delete next[txn.id]
  else next[txn.id] = !now
  return next
}

function spendingOf(t) {
  if (t.excludeFromBudget || offReport(t) || t.cleared === false || t.transferAccountId) return 0
  const amt = Number(t.amount) || 0
  return amt > 0 ? amt : 0
}

/**
 * Returns { month, thisMonth, share, count, monthlyAverage, monthsInAverage,
 * lastDate, daysSinceLast, trend: [{ month, amount, share }], recent: [txn] }.
 * `share` = experiences ÷ all spending that month (card payments, transfers
 * and income left out).
 */
export function experienceSummary({ transactions, categories, categoryIds = [], txnMarks = {}, month, today, months = 12 }) {
  const income = new Set((categories || []).filter((c) => c.type !== 'expense').map((c) => c.id))
  // Spending from a savings goal (the trip itself) is real spending; card payments aren't.
  const notSpending = new Set((categories || []).filter((c) => c.isCcPayment).map((c) => c.id))
  const marks = { categoryIds, txnMarks }
  const byMonth = {} // month -> { exp, all, count }
  const hits = []
  for (const t of transactions || []) {
    const amt = spendingOf(t)
    if (!amt) continue
    if (t.categoryId && (income.has(t.categoryId) || notSpending.has(t.categoryId))) continue
    const key = dayKeyOf(t.date)
    if (today && key > today) continue
    const m = key.slice(0, 7)
    if (!byMonth[m]) byMonth[m] = { exp: 0, all: 0, count: 0 }
    byMonth[m].all += amt
    if (isExperience(t, marks)) {
      byMonth[m].exp += amt
      byMonth[m].count += 1
      hits.push({ ...t, key })
    }
  }
  const round = (v) => Math.round(v * 100) / 100
  const cur = byMonth[month] || { exp: 0, all: 0, count: 0 }
  const trend = []
  for (let i = months - 1; i >= 0; i -= 1) {
    const m = shiftMonth(month, -i)
    const b = byMonth[m] || { exp: 0, all: 0 }
    trend.push({ month: m, amount: round(b.exp), share: b.all > 0 ? b.exp / b.all : 0 })
  }
  // Average over the full months before this one that had any spending at all.
  const prior = trend.slice(0, -1).filter((p) => byMonth[p.month]?.all > 0)
  hits.sort((a, b) => b.key.localeCompare(a.key))
  const lastDate = hits[0]?.key || null
  return {
    month,
    thisMonth: round(cur.exp),
    share: cur.all > 0 ? cur.exp / cur.all : 0,
    count: cur.count,
    monthlyAverage: prior.length ? round(prior.reduce((s, p) => s + p.amount, 0) / prior.length) : null,
    monthsInAverage: prior.length,
    lastDate,
    daysSinceLast: lastDate && today ? daysBetween(lastDate, today) : null,
    trend,
    recent: hits.slice(0, 5),
  }
}
