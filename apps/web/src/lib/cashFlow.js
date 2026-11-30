/**
 * Looking ahead with recurring bills and paychecks: what's safe to spend for
 * the rest of the month, and what the cash accounts will hold day by day.
 * Dates are local YYYY-MM-DD strings.
 */
import { advanceDate } from './recurring'

function addDays(key, n) {
  const d = new Date(`${key}T12:00:00`)
  d.setDate(d.getDate() + n)
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

export function monthEnd(key) {
  const [y, m] = key.split('-').map(Number)
  const last = new Date(y, m, 0).getDate()
  return `${y}-${String(m).padStart(2, '0')}-${String(last).padStart(2, '0')}`
}

/** Every date a recurring item falls on between `from` and `to`, inclusive. */
export function occurrencesBetween(item, from, to) {
  const dates = []
  let d = String(item.nextDate).slice(0, 10)
  for (let guard = 0; guard < 400 && d <= to; guard += 1) {
    if (d >= from) dates.push(d)
    d = advanceDate(d, item.frequency, item.anchorDay)
  }
  return dates
}

/** Bills (money out) due from `from` to `to`, one row per occurrence, soonest first. */
export function billsBetween(items, from, to) {
  const rows = []
  for (const item of items || []) {
    if (item.inflow) continue
    for (const date of occurrencesBetween(item, from, to)) rows.push({ ...item, date })
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date) || String(a.payee).localeCompare(String(b.payee)))
}

/**
 * Safe to spend for the rest of the month: what's available in everyday
 * spending categories, less what's held back for bills still due this month
 * in those same categories. Savings goals and card payments aren't spending
 * money, so they're left out by the caller (`spendingIds`).
 *
 * Returns { total, perDay, daysLeft, reserved, uncovered } where `uncovered`
 * lists bills their category can't pay yet.
 */
export function safeToSpend({ spendingIds, availableFor, recurring, today }) {
  const end = monthEnd(today)
  const bills = billsBetween(recurring, today, end)
  const billsByCat = {}
  for (const b of bills) {
    if (!b.categoryId) continue
    billsByCat[b.categoryId] = (billsByCat[b.categoryId] || 0) + Number(b.amount || 0)
  }
  let total = 0
  let reserved = 0
  const uncovered = []
  for (const id of spendingIds) {
    const avail = Math.max(0, Number(availableFor(id)) || 0)
    const due = billsByCat[id] || 0
    const hold = Math.min(avail, due)
    reserved += hold
    total += avail - hold
    if (due - hold > 0.005) uncovered.push({ categoryId: id, short: Math.round((due - hold) * 100) / 100 })
  }
  const daysLeft = Math.round((new Date(`${end}T12:00:00`) - new Date(`${today}T12:00:00`)) / 86400000) + 1
  const round = (n) => Math.round(n * 100) / 100
  return {
    total: round(total),
    perDay: round(total / Math.max(1, daysLeft)),
    daysLeft,
    reserved: round(reserved),
    uncovered,
    bills: bills.filter((b) => spendingIds.includes(b.categoryId)),
  }
}

/** Account types whose balance is spendable cash. */
export function isCashAccount(a) {
  return ['checking', 'debit', 'cash'].includes(a?.type) && a.onBudget !== false && !a.closed
}

/**
 * Day-by-day cash forecast for checking and cash accounts from `today` for
 * `days` days, from recurring items on those accounts. Card bills don't move
 * cash until the card is paid, so items on other accounts are listed but
 * don't change the balance.
 *
 * Returns { start, days: [{ date, balance, events }], low: { date, balance } }.
 */
export function cashForecast({ accounts, recurring, today, days = 35 }) {
  const cash = (accounts || []).filter(isCashAccount)
  const cashIds = new Set(cash.map((a) => a.id))
  const start = Math.round(cash.reduce((s, a) => s + (Number(a.balance) || 0), 0) * 100) / 100
  const to = addDays(today, days - 1)
  const byDate = {}
  for (const item of recurring || []) {
    for (const date of occurrencesBetween(item, today, to)) {
      if (!byDate[date]) byDate[date] = []
      byDate[date].push({ ...item, date, movesCash: cashIds.has(item.accountId) })
    }
  }
  let balance = start
  const out = []
  let low = { date: today, balance: start }
  for (let i = 0; i < days; i += 1) {
    const date = addDays(today, i)
    const events = (byDate[date] || []).sort((a, b) => Number(b.inflow) - Number(a.inflow))
    for (const e of events) {
      if (!e.movesCash) continue
      balance += e.inflow ? Number(e.amount) : -Number(e.amount)
    }
    balance = Math.round(balance * 100) / 100
    out.push({ date, balance, events })
    if (balance < low.balance) low = { date, balance }
  }
  return { start, days: out, low }
}

/**
 * Weeks for a month calendar (Sunday first): arrays of 7 YYYY-MM-DD strings,
 * with days from the neighbouring months filling the first and last weeks.
 */
export function calendarWeeks(month) {
  const first = `${month}-01`
  const d = new Date(`${first}T12:00:00`)
  let cur = addDays(first, -d.getDay())
  const end = monthEnd(first)
  const weeks = []
  for (let guard = 0; guard < 7 && cur <= end; guard += 1) {
    const week = []
    for (let i = 0; i < 7; i += 1) {
      week.push(cur)
      cur = addDays(cur, 1)
    }
    weeks.push(week)
  }
  return weeks
}
