/**
 * Finds charges and deposits that repeat on a schedule (subscriptions, bills,
 * paychecks) in the transaction history, so they can be added as recurring
 * with one tap instead of typed in by hand.
 *
 * Amounts follow the app's convention: positive = money out, negative = in.
 */
import { advanceDate } from './recurring'
import { offReport } from './txnKinds'

const DAY = 24 * 60 * 60 * 1000

/** "NETFLIX.COM #1234" and "Netflix" group together. */
export function payeeKey(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/\.(com|net|org|io)\b/g, '')
    .replace(/[#*]\s*\w*\d\w*/g, '')
    .replace(/\d+/g, '')
    .replace(/[^a-z& ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function dayKey(date) {
  if (date instanceof Date) {
    const m = String(date.getMonth() + 1).padStart(2, '0')
    const d = String(date.getDate()).padStart(2, '0')
    return `${date.getFullYear()}-${m}-${d}`
  }
  return String(date || '').slice(0, 10)
}

function toTime(key) {
  return new Date(`${key}T12:00:00`).getTime()
}

function median(values) {
  const s = [...values].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

const SCHEDULES = [
  { frequency: 'weekly', days: 7, tolerance: 1 },
  { frequency: 'biweekly', days: 14, tolerance: 2 },
  { frequency: 'monthly', days: 30.4, tolerance: 4 },
  { frequency: 'yearly', days: 365, tolerance: 8 },
]

function scheduleFor(gaps) {
  const typical = median(gaps)
  for (const s of SCHEDULES) {
    if (Math.abs(typical - s.days) > s.tolerance) continue
    const fits = gaps.filter((g) => Math.abs(g - s.days) <= s.tolerance + 1).length
    if (fits / gaps.length >= 0.75) return s
  }
  return null
}

/**
 * Returns suggestions, most confident first:
 * { key, payee, amount, inflow, frequency, nextDate, lastDate, count,
 *   accountId, categoryId, varies }
 * - at least 3 occurrences (2 for yearly)
 * - amounts within 35% of the typical one (`varies` when not near-identical)
 * - still active: the last one wasn't missed by more than one cycle
 * - not already set up as a recurring item
 */
export function detectRecurring({ transactions, existing = [], today }) {
  const taken = new Set(existing.map((r) => payeeKey(r.payee)))
  const groups = {}
  for (const t of transactions || []) {
    if (t.transferAccountId || t.excludeFromBudget || offReport(t)) continue
    const amt = Number(t.amount) || 0
    if (!amt) continue
    const key = payeeKey(t.payee || t.merchant)
    if (!key || key === 'unknown') continue
    const dir = amt > 0 ? 'out' : 'in'
    const gk = `${dir}:${key}`
    if (!groups[gk]) groups[gk] = []
    groups[gk].push({ ...t, day: dayKey(t.date), abs: Math.abs(amt) })
  }

  const out = []
  for (const [gk, rows] of Object.entries(groups)) {
    const key = gk.slice(gk.indexOf(':') + 1)
    if (taken.has(key)) continue
    rows.sort((a, b) => a.day.localeCompare(b.day))
    // One charge per day at most (refund + recharge noise).
    const byDay = []
    for (const r of rows) if (!byDay.length || byDay[byDay.length - 1].day !== r.day) byDay.push(r)
    if (byDay.length < 2) continue
    const gaps = []
    for (let i = 1; i < byDay.length; i += 1) gaps.push((toTime(byDay[i].day) - toTime(byDay[i - 1].day)) / DAY)
    const schedule = scheduleFor(gaps)
    if (!schedule) continue
    const minCount = schedule.frequency === 'yearly' ? 2 : 3
    if (byDay.length < minCount) continue

    const recent = byDay.slice(-6)
    const typical = median(recent.map((r) => r.abs))
    const spread = Math.max(...recent.map((r) => Math.abs(r.abs - typical) / typical))
    if (spread > 0.35) continue

    const last = byDay[byDay.length - 1]
    // Missed more than one cycle: probably cancelled.
    if (toTime(today) - toTime(last.day) > schedule.days * 1.6 * DAY + 3 * DAY) continue

    let nextDate = last.day
    const anchor = schedule.frequency === 'monthly' || schedule.frequency === 'yearly'
      ? Number(last.day.slice(8, 10))
      : null
    for (let guard = 0; guard < 60 && nextDate < today; guard += 1) {
      nextDate = advanceDate(nextDate, schedule.frequency, anchor)
    }
    if (nextDate === last.day) nextDate = advanceDate(nextDate, schedule.frequency, anchor)

    // Latest category the user gave it, and the account it usually hits.
    const categorized = [...byDay].reverse().find((r) => r.categoryId)
    out.push({
      key: gk,
      payee: last.payee || last.merchant,
      amount: Math.round(typical * 100) / 100,
      inflow: gk.startsWith('in:'),
      frequency: schedule.frequency,
      nextDate,
      lastDate: last.day,
      count: byDay.length,
      accountId: last.accountId,
      categoryId: categorized?.categoryId || null,
      varies: spread > 0.03,
    })
  }
  return out.sort((a, b) => b.count - a.count || a.nextDate.localeCompare(b.nextDate))
}

/** Yearly cost of a recurring item, for "subscriptions cost $X a year". */
export function yearlyCost(item) {
  const per = { weekly: 52, biweekly: 26, monthly: 12, yearly: 1 }[item.frequency] || 12
  return Math.round(Number(item.amount || 0) * per * 100) / 100
}
