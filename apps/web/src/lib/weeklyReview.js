/**
 * Weekly review: a short queue of new transactions to check (category right?
 * worth it?) and a recap of the week against the one before.
 */

function dayKey(date) {
  if (date instanceof Date) {
    const m = String(date.getMonth() + 1).padStart(2, '0')
    const d = String(date.getDate()).padStart(2, '0')
    return `${date.getFullYear()}-${m}-${d}`
  }
  return String(date || '').slice(0, 10)
}

export function addDays(key, n) {
  const d = new Date(`${key}T12:00:00`)
  d.setDate(d.getDate() + n)
  return dayKey(d)
}

function isStartingBalance(t) {
  return t.payee === 'Starting balance' || t.merchant === 'Starting balance'
}

/**
 * Transactions to review: everything dated after `reviewedThrough` that isn't
 * already marked reviewed, plus anything still uncategorized from before.
 * Transfers between your own accounts, starting balances and rows left out of
 * the budget are skipped, since none of them needs a category. Uncategorized
 * come first, then newest first.
 */
export function reviewQueue({ transactions, reviewedThrough, reviewedIds = [], today, defaultDays = 14 }) {
  const since = reviewedThrough || addDays(today, -defaultDays)
  const seen = new Set(reviewedIds)
  const rows = (transactions || []).filter((t) => {
    if (t.transferAccountId && !t.categoryId) return false
    if (isStartingBalance(t) || t.excludeFromBudget) return false
    if (seen.has(t.id)) return false
    const k = dayKey(t.date)
    if (k > today) return false
    const uncategorized = !t.categoryId && !t.isSplit
    return k > since || uncategorized
  })
  return rows.sort((a, b) => {
    const ua = !a.categoryId && !a.isSplit ? 0 : 1
    const ub = !b.categoryId && !b.isSplit ? 0 : 1
    if (ua !== ub) return ua - ub
    return dayKey(b.date).localeCompare(dayKey(a.date))
  })
}

function spendIn(transactions, categories, from, to) {
  const income = new Set(categories.filter((c) => c.type === 'income').map((c) => c.id))
  const byCat = {}
  let total = 0
  let biggest = null
  let count = 0
  for (const t of transactions || []) {
    const k = dayKey(t.date)
    if (k < from || k > to) continue
    if (t.transferAccountId && !t.categoryId) continue
    if (t.excludeFromBudget) continue
    const amt = Number(t.amount) || 0
    if (amt <= 0 || income.has(t.categoryId)) continue
    total += amt
    count += 1
    const cat = t.categoryId || 'uncategorized'
    byCat[cat] = (byCat[cat] || 0) + amt
    if (!biggest || amt > biggest.amount) biggest = { id: t.id, payee: t.payee, amount: amt, date: k }
  }
  return { total: Math.round(total * 100) / 100, byCat, biggest, count }
}

/**
 * The last 7 days (through today) against the 7 before.
 * Returns { from, to, total, previous, change, count, top: [{ categoryId, amount }], biggest }.
 */
export function weekRecap({ transactions, categories, today }) {
  const from = addDays(today, -6)
  const prevTo = addDays(today, -7)
  const prevFrom = addDays(today, -13)
  const now = spendIn(transactions, categories, from, today)
  const prev = spendIn(transactions, categories, prevFrom, prevTo)
  const top = Object.entries(now.byCat)
    .map(([categoryId, amount]) => ({ categoryId, amount: Math.round(amount * 100) / 100 }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 3)
  return {
    from,
    to: today,
    total: now.total,
    previous: prev.total,
    change: Math.round((now.total - prev.total) * 100) / 100,
    count: now.count,
    top,
    biggest: now.biggest,
  }
}
