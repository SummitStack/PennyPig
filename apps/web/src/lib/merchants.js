/**
 * Top merchants: where flexible spending goes, by payee. Bills and fixed
 * obligations are left out so the list shows real shopping, not the
 * mortgage company.
 *
 * Left out:
 * - transfers, card payments, income, rows off the budget
 * - categories (or their group) named like a fixed cost: rent, mortgage,
 *   housing, utilities, internet, phone, insurance, loans, alimony, child
 *   support, tuition, taxes, HOA, childcare, subscriptions
 * - payees named like one of those, or like a payment or transfer
 * - payees set up as recurring, and charges that repeat monthly or yearly
 *   at the same amount (found in the history)
 * - payees the user hid
 */
import { payeeKey, detectRecurring } from './recurringDetect'
import { dayKeyOf, daysBetween, addDaysKey } from './statDates'
import { offReport } from './txnKinds'

export const FIXED_CATEGORY_RE =
  /\b(rent|mortgage|housing|utilit(y|ies)|internet|phone|cell|wireless|insurance|loans?|alimony|child ?support|tuition|student|tax(es)?|hoa|condo fee|daycare|child ?care|subscriptions?|streaming|software|bills?)\b/i

export const FIXED_PAYEE_RE =
  /\b(mortgage|rent|rental pmt|loan|lending|servicing|alimony|child support|insurance|geico|state farm|progressive|allstate|irs|tax|hoa|payroll|zelle|venmo|cash app|paypal transfer|transfer|xfer|payment thank|autopay|auto pay|ach pmt|electric|eversource|national grid|comcast|xfinity|verizon|at&t|t-mobile|spectrum|water|sewer)\b/i

// Card and loan payments that the bank names in its own words, like
// "AUTOMATIC PAYMENT - THANK" or "CREDIT CARD 3333 PAYMENT".
export const CARD_PAYMENT_RE =
  /\b(automatic payment|payment\s*-?\s*thank|(credit card|card|cc)[^a-z]*payment|online payment|e-?payment|epay)\b/i

export function looksFixedPayee(name) {
  return FIXED_PAYEE_RE.test(name || '') || CARD_PAYMENT_RE.test(name || '')
}

function categoryInfo(categories) {
  const byId = Object.fromEntries((categories || []).map((c) => [c.id, c]))
  const fixed = new Set()
  const skip = new Set()
  for (const c of categories || []) {
    // Spending from a savings goal (the hotel on the trip) still counts.
    if (c.type !== 'expense' || c.isCcPayment) {
      skip.add(c.id)
      continue
    }
    let cur = c
    for (let guard = 0; cur && guard < 6; guard += 1) {
      if (FIXED_CATEGORY_RE.test(cur.name || '')) {
        fixed.add(c.id)
        break
      }
      cur = cur.parentId ? byId[cur.parentId] : null
    }
  }
  return { byId, fixed, skip }
}

function spendRows({ transactions, categories, from, to }) {
  const { byId, fixed, skip } = categoryInfo(categories)
  const rows = []
  for (const t of transactions || []) {
    if (t.excludeFromBudget || offReport(t) || t.cleared === false || t.transferAccountId || t.isSplit) continue
    const amt = Number(t.amount) || 0
    if (amt <= 0) continue
    const key = dayKeyOf(t.date)
    if (key < from || key > to) continue
    const why = !t.categoryId
      ? null
      : skip.has(t.categoryId)
        ? 'skip'
        : fixed.has(t.categoryId)
          ? 'bill'
          : null
    rows.push({ t, key, amt, why, category: t.categoryId ? byId[t.categoryId] : null })
  }
  return rows
}

/**
 * Returns { merchants, excluded, total, from, to, prevFrom, prevTo }.
 * merchants: [{ key, name, total, count, average, share, prevTotal, change, category }]
 * excluded: [{ key, name, total, reason }] — bills and hidden payees, so the
 * screen can say what was left out and let the user bring one back.
 */
export function topMerchants({
  transactions,
  categories,
  recurring = [],
  hidden = [],
  from,
  to,
  today,
  limit = 10,
}) {
  const hiddenSet = new Set(hidden)
  const setUp = new Set((recurring || []).filter((r) => !r.inflow).map((r) => payeeKey(r.payee)))
  const detected = new Set(
    detectRecurring({ transactions, existing: [], today: today || to })
      .filter((s) => !s.inflow && !s.varies && (s.frequency === 'monthly' || s.frequency === 'yearly'))
      .map((s) => payeeKey(s.payee))
  )

  const span = daysBetween(from, to) + 1
  const prevTo = addDaysKey(from, -1)
  const prevFrom = addDaysKey(from, -span)

  const reasonFor = (row, key) => {
    if (row.why === 'skip') return 'skip'
    if (hiddenSet.has(key)) return 'Hidden by you'
    if (row.why === 'bill') return `Bill category: ${row.category?.name}`
    if (looksFixedPayee(row.t.payee) || looksFixedPayee(row.t.merchant)) return 'Looks like a bill or transfer'
    if (setUp.has(key)) return 'Set up as recurring'
    if (detected.has(key)) return 'Repeats every month'
    return null
  }

  const groups = new Map()
  const excluded = new Map()
  for (const row of spendRows({ transactions, categories, from, to })) {
    const key = payeeKey(row.t.payee || row.t.merchant)
    if (!key) continue
    const reason = reasonFor(row, key)
    if (reason === 'skip') continue
    if (reason) {
      const e = excluded.get(key) || { key, name: row.t.payee, total: 0, reason }
      e.total += row.amt
      excluded.set(key, e)
      continue
    }
    const g = groups.get(key) || { key, name: row.t.payee, total: 0, count: 0, cats: {} }
    g.total += row.amt
    g.count += 1
    if (row.category) g.cats[row.category.name] = (g.cats[row.category.name] || 0) + row.amt
    groups.set(key, g)
  }

  const prev = {}
  for (const row of spendRows({ transactions, categories, from: prevFrom, to: prevTo })) {
    const key = payeeKey(row.t.payee || row.t.merchant)
    if (groups.has(key)) prev[key] = (prev[key] || 0) + row.amt
  }

  const total = [...groups.values()].reduce((s, g) => s + g.total, 0)
  const round = (n) => Math.round(n * 100) / 100
  const merchants = [...groups.values()]
    .sort((a, b) => b.total - a.total)
    .slice(0, limit)
    .map((g) => {
      const prevTotal = round(prev[g.key] || 0)
      const category = Object.entries(g.cats).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Uncategorized'
      return {
        key: g.key,
        name: g.name,
        total: round(g.total),
        count: g.count,
        average: round(g.total / g.count),
        share: total > 0 ? g.total / total : 0,
        prevTotal,
        change: prevTotal > 0 ? round(g.total - prevTotal) : null,
        category,
      }
    })

  return {
    merchants,
    excluded: [...excluded.values()].sort((a, b) => b.total - a.total).map((e) => ({ ...e, total: round(e.total) })),
    total: round(total),
    from,
    to,
    prevFrom,
    prevTo,
  }
}
