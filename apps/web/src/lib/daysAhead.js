/**
 * Days ahead: how old the money you spend is, in days. YNAB calls this
 * Age of Money. Money that came in on the 1st and went out on the 24th
 * is 23 days old; at 30+ you're living on last month's income.
 *
 * First in, first out across on-budget accounts: each inflow is a pile of
 * dollars with a date; each outflow takes from the oldest pile left. The
 * figure is the dollar-weighted age of the last 10 outflows.
 *
 * Left out, so money isn't counted twice: transfers, transfer and card
 * payment categories, inflows on cards and loans (payments and refunds to
 * a card aren't new money), and accounts off the budget.
 */
import { dayKeyOf, daysBetween } from './statDates'
import { incomePart } from './reimbursements'

const LAST_N = 10

function counts(txn, { accountsById, payCats, transferCats }) {
  const acct = accountsById[txn.accountId]
  if (!acct || acct.onBudget === false) return false
  if (txn.transferAccountId) return false
  // Money fronted for someone else, and its payback, aren't your spending or income.
  if (txn.reimbursable) return false
  if (txn.categoryId && (payCats.has(txn.categoryId) || transferCats.has(txn.categoryId))) return false
  const amt = Number(txn.amount) || 0
  if (amt === 0) return false
  const debt = acct.type === 'credit' || acct.type === 'loan'
  if (debt && amt < 0) return false
  if (acct.type === 'loan' || acct.type === 'investment') return false
  return true
}

/**
 * Returns { days, asOf, trend: [{ month, days }], early, matchedShare }
 * or null when there isn't enough spending to say.
 * `early` = under 60 days of history, or a tenth or more of recent spending
 * couldn't be matched to money coming in (history starts too late).
 */
export function daysAhead({ transactions, accounts, categories, today, months = 6 }) {
  const accountsById = Object.fromEntries((accounts || []).map((a) => [a.id, a]))
  const payCats = new Set((categories || []).filter((c) => c.isCcPayment).map((c) => c.id))
  const transferCats = new Set((categories || []).filter((c) => c.type === 'transfer').map((c) => c.id))
  const ctx = { accountsById, payCats, transferCats }

  const rows = (transactions || [])
    .filter((t) => counts(t, ctx))
    .map((t) => {
      const amt = Number(t.amount) || 0
      return { key: dayKeyOf(t.date), amount: amt < 0 ? -incomePart(t) : amt }
    })
    .filter((r) => r.amount !== 0)
    .filter((r) => !today || r.key <= today)
    // Same day: money in before money out.
    .sort((a, b) => a.key.localeCompare(b.key) || a.amount - b.amount)
  if (rows.length === 0) return null

  const piles = [] // { key, left }
  let head = 0
  const outflows = [] // { key, amount, age, matched }
  for (const r of rows) {
    if (r.amount < 0) {
      piles.push({ key: r.key, left: -r.amount })
      continue
    }
    let need = r.amount
    let weighted = 0
    let matched = 0
    while (need > 0.004 && head < piles.length) {
      const p = piles[head]
      const take = Math.min(need, p.left)
      weighted += take * daysBetween(p.key, r.key)
      matched += take
      need -= take
      p.left -= take
      if (p.left <= 0.004) head += 1
    }
    outflows.push({ key: r.key, amount: r.amount, age: matched > 0 ? weighted / matched : null, matched })
  }

  const figureAt = (cutoff) => {
    const upto = outflows.filter((o) => o.key <= cutoff)
    const last = upto.slice(-LAST_N)
    const dollars = last.reduce((s, o) => s + o.amount, 0)
    const matched = last.reduce((s, o) => s + o.matched, 0)
    if (last.length === 0 || matched <= 0) return null
    const weighted = last.reduce((s, o) => s + (o.age == null ? 0 : o.age * o.matched), 0)
    return { days: Math.round(weighted / matched), matchedShare: dollars > 0 ? matched / dollars : 0 }
  }

  const end = today || rows[rows.length - 1].key
  const now = figureAt(end)
  if (!now) return null
  const span = daysBetween(rows[0].key, end)

  const trend = []
  let [y, m] = end.slice(0, 7).split('-').map(Number)
  for (let i = 0; i < months; i += 1) {
    const last = new Date(y, m, 0).getDate()
    const monthKey = `${y}-${String(m).padStart(2, '0')}`
    const cutoff = i === 0 ? end : `${monthKey}-${String(last).padStart(2, '0')}`
    if (cutoff < rows[0].key) break
    const f = figureAt(cutoff)
    if (f) trend.unshift({ month: monthKey, days: f.days })
    m -= 1
    if (m === 0) {
      m = 12
      y -= 1
    }
  }

  return {
    days: now.days,
    asOf: end,
    trend,
    matchedShare: Math.round(now.matchedShare * 100) / 100,
    early: span < 60 || now.matchedShare < 0.9,
  }
}

/** One line on what the number means. */
export function daysAheadNote(days) {
  if (days == null) return ''
  if (days >= 30) return 'You’re living on last month’s income.'
  if (days >= 14) return 'Getting close to a month ahead.'
  return 'Money goes out soon after it comes in.'
}
