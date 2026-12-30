/**
 * YNAB-lite budget math.
 *
 * Amounts: positive = outflow, negative = inflow (Plaid convention).
 * Available(cat, month) = carryover + assigned - activity
 * Carryover = max(0, prior Available)
 * Cash overspend (negative Available at month end) reduces next month's RTA.
 * RTA(month) = incomeInflows(month) + max(0, priorRTA) - priorCashOverspend - assigned(month)
 *              - reimbursable spending still owed at the end of the month
 *              (+ starting balances dated in the month, which are never income)
 *
 * With a start month, month 0 is the month before it: Ready to assign there is
 * what the budget accounts held on the start date, to be assigned before
 * month 1 begins. Its assignments are saved under budgetKey(month 0).
 */

import { getLeafCategories } from './categories'
import {
  absAmount,
  earliestMonth,
  monthKeyFromDate,
  shiftMonth,
} from './money'
import { incomePart, owedAt } from './reimbursements'
import { budgetKey, isStartingBalance, openingMonth } from './txnKinds'

let lastCategories = null
let lastById = {}
function categoryById(categories) {
  if (categories === lastCategories) return lastById
  lastCategories = categories
  lastById = Object.fromEntries(categories.map((c) => [c.id, c]))
  return lastById
}

function expenseLeaves(categories) {
  return getLeafCategories(categories, 'expense')
}

/**
 * Activity for a leaf expense category in a month = sum of outflows
 * (and split lines) attributed to it. Transfers excluded from budget
 * unless categorized. Income categories return 0 activity here.
 */
export function leafActivity({
  categoryId,
  month,
  transactions,
  splitsByTxn = {},
  categories,
}) {
  const byId = categoryById(categories)
  const cat = byId[categoryId]
  if (!cat || cat.type === 'income') return 0
  return monthOutflowByCategory({ month, transactions, splitsByTxn })[categoryId] || 0
}

// One pass over a month's transactions gives every category's outflow, so the
// budget page's rows don't each walk every transaction. Kept for the last
// transactions and splits, per month (see the note on computeAvailability).
let outflowCache = null

function monthOutflowByCategory({ month, transactions, splitsByTxn }) {
  if (!outflowCache || outflowCache.transactions !== transactions || outflowCache.splitsByTxn !== splitsByTxn) {
    outflowCache = { transactions, splitsByTxn, byMonth: new Map() }
  }
  const hit = outflowCache.byMonth.get(month)
  if (hit) return hit

  const total = {}
  const add = (id, v) => {
    total[id] = (total[id] || 0) + v
  }
  for (const txn of transactions) {
    // A payback on reimbursable spending filed under a category offsets it.
    const credits = txn.reimbursementCredits
    if (credits && credits.length > 0 && txn.cleared !== false && monthKeyFromDate(txn.date) === month) {
      for (const c of credits) add(c.categoryId, -(Number(c.amount) || 0))
    }
    if (txn.excludeFromBudget) continue
    // Cleared = confirmed for budget (category reviewed)
    if (txn.cleared === false) continue
    // Pure transfers between accounts don't hit expense activity
    if (txn.transferAccountId && !txn.categoryId && !txn.isSplit) continue

    if (monthKeyFromDate(txn.date) !== month) continue

    if (txn.isSplit && splitsByTxn[txn.id]) {
      for (const split of splitsByTxn[txn.id]) {
        // Split amounts stored as signed contribution matching parent sign
        add(split.categoryId, Math.max(0, Number(split.amount) || 0))
      }
      continue
    }

    const amt = Number(txn.amount) || 0
    if (amt > 0) add(txn.categoryId, amt)
  }
  outflowCache.byMonth.set(month, total)
  return total
}

/**
 * Dollars of a payback deposit that go back to `categoryId` in `month`: the
 * part that repays reimbursable spending filed under that category.
 */
export function reimbursementCredit(txn, categoryId, month) {
  const credits = txn?.reimbursementCredits
  if (!credits || credits.length === 0) return 0
  if (txn.cleared === false) return 0
  if (monthKeyFromDate(txn.date) !== month) return 0
  let total = 0
  for (const c of credits) if (c.categoryId === categoryId) total += Number(c.amount) || 0
  return total
}

/**
 * Real money out in a month: cleared outflows that are not transfers or
 * income, including transactions nobody has categorized yet. Budget
 * "activity" for savings goals counts money you set aside, so it can't be
 * used as spending.
 */
export function monthSpending({ transactions, categories, month }) {
  const byId = categoryById(categories)
  let total = 0
  let uncategorized = 0
  for (const txn of transactions) {
    if (txn.excludeFromBudget) continue
    // Reimbursable spending and starting balances aren't spending.
    if (txn.offReport || isStartingBalance(txn)) continue
    if (txn.cleared === false) continue
    if (txn.transferAccountId && !txn.categoryId && !txn.isSplit) continue
    if (monthKeyFromDate(txn.date) !== month) continue
    const amt = Number(txn.amount) || 0
    if (amt <= 0) continue
    if (txn.categoryId && byId[txn.categoryId]?.type === 'income') continue
    total += amt
    if (!txn.categoryId && !txn.isSplit) uncategorized += amt
  }
  return { total, uncategorized }
}

/**
 * Cleared expense lines that make up Activity for one or more category ids
 * in a month (includes split contributions).
 */
export function listActivityLines({
  categoryIds,
  month,
  transactions,
  splitsByTxn = {},
  categories = [],
}) {
  const idSet = categoryIds instanceof Set ? categoryIds : new Set(categoryIds || [])
  const byId = categoryById(categories)
  const lines = []

  for (const txn of transactions) {
    for (const credit of txn.reimbursementCredits || []) {
      if (!idSet.has(credit.categoryId)) continue
      const amt = reimbursementCredit(txn, credit.categoryId, month)
      if (amt <= 0) continue
      lines.push({
        id: `${txn.id}:payback:${credit.categoryId}`,
        transactionId: txn.id,
        date: txn.date,
        payee: txn.payee || txn.merchant || 'Unknown',
        account: txn.account || '',
        amount: -amt,
        categoryId: credit.categoryId,
        categoryName: byId[credit.categoryId]?.name || 'Paid back',
        isSplit: false,
        isPayback: true,
      })
    }
    if (txn.excludeFromBudget) continue
    if (txn.cleared === false) continue
    if (txn.transferAccountId && !txn.categoryId && !txn.isSplit) continue
    const key = monthKeyFromDate(txn.date)
    if (key !== month) continue

    if (txn.isSplit && splitsByTxn[txn.id]) {
      for (const split of splitsByTxn[txn.id]) {
        if (!idSet.has(split.categoryId)) continue
        const amt = Math.max(0, Number(split.amount) || 0)
        if (amt <= 0) continue
        const cat = byId[split.categoryId]
        lines.push({
          id: `${txn.id}:${split.id || split.categoryId}`,
          transactionId: txn.id,
          date: txn.date,
          payee: txn.payee || txn.merchant || 'Unknown',
          account: txn.account || '',
          amount: amt,
          categoryId: split.categoryId,
          categoryName: cat?.name || 'Split',
          isSplit: true,
        })
      }
      continue
    }

    if (!idSet.has(txn.categoryId)) continue
    const amt = Number(txn.amount) || 0
    if (amt <= 0) continue
    const cat = byId[txn.categoryId]
    lines.push({
      id: txn.id,
      transactionId: txn.id,
      date: txn.date,
      payee: txn.payee || txn.merchant || 'Unknown',
      account: txn.account || '',
      amount: amt,
      categoryId: txn.categoryId,
      categoryName: cat?.name || txn.category || 'Uncategorized',
      isSplit: false,
    })
  }

  lines.sort((a, b) => {
    const byDate = new Date(b.date) - new Date(a.date)
    if (byDate !== 0) return byDate
    return String(a.payee).localeCompare(String(b.payee))
  })
  return lines
}

/**
 * The month income counts toward. Income marked "for next month" (say, gig pay
 * that lands mid-month) funds the following month's budget.
 */
export function incomeMonthKey(txn) {
  const key = monthKeyFromDate(txn.date)
  return txn.forNextMonth ? shiftMonth(key, 1) : key
}

/** Cleared income (inflows) attributed to an income category in a month. */
export function incomeActivityForCategory({
  categoryId,
  month,
  transactions,
  categories,
}) {
  const byId = categoryById(categories)
  const cat = byId[categoryId]
  if (!cat || cat.type !== 'income') return 0

  let total = 0
  for (const txn of transactions) {
    if (txn.excludeFromBudget) continue
    if (txn.cleared === false) continue
    if (txn.transferAccountId && !txn.categoryId) continue
    if (isStartingBalance(txn)) continue
    const key = incomeMonthKey(txn)
    if (key !== month) continue
    if (txn.categoryId !== categoryId) continue
    // The part of a deposit that paid back reimbursable spending isn't income.
    total += incomePart(txn)
  }
  return total
}

/** Assigned to a leaf in a month. Month 0 reads its own key (see budgetKey). */
export function leafAssigned(budgetsByMonth, categoryId, month, startMonth = null) {
  return Number(budgetsByMonth[budgetKey(month, startMonth)]?.[categoryId] || 0)
}

/**
 * Credit cards on budget that have a payment category.
 * Returns { payCatByAccount, accountByPayCat }.
 */
export function cardLinks(categories, accounts) {
  const payCatByAccount = {}
  const accountByPayCat = {}
  if (!accounts) return { payCatByAccount, accountByPayCat }
  const byId = categoryById(categories)
  for (const a of accounts) {
    if (a.type !== 'credit' || a.onBudget === false || a.closed) continue
    let catId = a.creditCardCategoryId
    if (!catId || !byId[catId]) {
      catId = categories.find((c) => c.isCcPayment && c.linkedAccountId === a.id)?.id
    }
    if (!catId) continue
    payCatByAccount[a.id] = catId
    accountByPayCat[catId] = a.id
  }
  return { payCatByAccount, accountByPayCat }
}

/**
 * One pass over a month: expense activity per leaf, spending on each credit
 * card per leaf, and payments into each card's payment category.
 */
function monthLedger({ month, transactions, splitsByTxn, leafIds, links, fromMonth = null }) {
  const activity = {}
  const cardSpend = {} // leafId -> { accountId: amount }
  const payments = {} // payCatId -> amount
  const reimbMoved = {} // payCatId -> reimbursable card spending covered from Ready to assign
  const { payCatByAccount, accountByPayCat } = links
  const add = (obj, k, v) => {
    obj[k] = (obj[k] || 0) + v
  }
  const pairedToPayCat = new Set()
  for (const txn of transactions) {
    if (txn.categoryId && accountByPayCat[txn.categoryId] && txn.transferTransactionId) {
      pairedToPayCat.add(txn.transferTransactionId)
    }
  }

  // Nothing before the start date counts, so month 0 has no activity.
  if (fromMonth && month < fromMonth) return { activity, cardSpend, payments, reimbMoved }

  for (const txn of transactions) {
    // Paybacks on reimbursable spending that has a category go back to it.
    for (const credit of txn.reimbursementCredits || []) {
      const value = reimbursementCredit(txn, credit.categoryId, month)
      if (value > 0 && leafIds.has(credit.categoryId)) add(activity, credit.categoryId, -value)
    }
    // Reimbursable spending with no category on a card: nothing pays for it,
    // but the card still has to be paid, so it goes straight to the payment
    // category. Ready to assign covers it until the money comes back (see owedAt).
    // With a category, it's ordinary spending in that category.
    if (txn.reimbursable && !txn.categoryId) {
      if (txn.cleared === false || monthKeyFromDate(txn.date) !== month) continue
      const payCat = payCatByAccount[txn.accountId]
      const value = Number(txn.amount) || 0
      if (payCat && value > 0) add(reimbMoved, payCat, value)
      continue
    }
    if (txn.excludeFromBudget) continue
    if (txn.cleared === false) continue
    if (monthKeyFromDate(txn.date) !== month) continue
    const amt = Number(txn.amount) || 0
    const cardPayCat = payCatByAccount[txn.accountId]

    // A transfer into a card is a payment on it.
    if (txn.transferAccountId && !txn.categoryId && !txn.isSplit) {
      if (cardPayCat && amt < 0 && !pairedToPayCat.has(txn.id)) {
        add(payments, cardPayCat, -amt)
      }
      continue
    }

    const lines =
      txn.isSplit && splitsByTxn[txn.id]
        ? splitsByTxn[txn.id].map((s) => [s.categoryId, Math.max(0, Number(s.amount) || 0)])
        : [[txn.categoryId, amt > 0 ? amt : 0]]
    for (const [catId, value] of lines) {
      if (!value || !leafIds.has(catId)) continue
      add(activity, catId, value)
      if (cardPayCat && !accountByPayCat[catId]) {
        if (!cardSpend[catId]) cardSpend[catId] = {}
        add(cardSpend[catId], txn.accountId, value)
      }
    }
  }
  return { activity, cardSpend, payments, reimbMoved }
}

/**
 * Compute carryover + available for all expense leaves from startMonth..endMonth.
 *
 * With `accounts`, credit cards work the YNAB way: spending on a card that the
 * category could cover moves into that card's payment category; spending it
 * couldn't cover is credit overspending, which becomes debt rather than
 * coming out of next month's Ready to assign. Payments on the card come out of
 * the payment category. With a start month, each payment category starts with
 * what the card owed on the 1st, matching the Ready to assign opening amount.
 *
 * Returns { available, carryover, activity, overspend, creditOverspend }:
 * per-month maps of leaf -> amount; overspend[month] is cash overspending only.
 */
// The budget page asks for Available, Carryover and card overspend for every
// row, and each ask used to replay every month of every transaction from the
// start date. That ran on every keystroke in an Assigned box. The inputs come
// from the stores, which replace their arrays and objects on change, so recent
// runs are kept and reused while the same inputs come back. A few input sets
// are kept because the month-close panel passes its own splits and accounts.
const INPUT_KEYS = ['categories', 'transactions', 'budgetsByMonth', 'splitsByTxn', 'startMonth', 'accounts']

function memoByInputs(fn, monthKey, size = 4) {
  const entries = []
  return (args) => {
    let entry = entries.find((e) => INPUT_KEYS.every((k) => e.inputs[k] === args[k]))
    if (!entry) {
      entry = { inputs: Object.fromEntries(INPUT_KEYS.map((k) => [k, args[k]])), byMonth: new Map() }
      entries.unshift(entry)
      if (entries.length > size) entries.pop()
    }
    const key = args[monthKey]
    if (entry.byMonth.has(key)) return entry.byMonth.get(key)
    const result = fn(args)
    entry.byMonth.set(key, result)
    return result
  }
}

export const computeAvailability = memoByInputs(computeAvailabilityUncached, 'endMonth')

function computeAvailabilityUncached({
  categories,
  transactions,
  budgetsByMonth,
  splitsByTxn = {},
  endMonth,
  startMonth = null,
  accounts = null,
}) {
  const leaves = expenseLeaves(categories)
  const leafIds = new Set(leaves.map((l) => l.id))
  const links = cardLinks(categories, accounts)
  const cardModel = Boolean(accounts)
  const start = startMonth ? openingMonth(startMonth) : earliestMonth(transactions)
  const available = {}
  const carryover = {}
  const activityOut = {}
  const overspend = {}
  const creditOverspend = {}

  const seed = {}
  if (cardModel && startMonth) {
    const { byAccount } = openingFunds({ accounts, transactions, month: startMonth })
    for (const [acctId, catId] of Object.entries(links.payCatByAccount)) {
      seed[catId] = Math.max(0, -(Number(byAccount[acctId]) || 0))
    }
  }

  const round = (n) => Math.round(n * 100) / 100
  let month = start
  for (let guard = 0; guard < 240; guard += 1) {
    available[month] = {}
    carryover[month] = {}
    activityOut[month] = {}
    creditOverspend[month] = {}
    let monthOverspend = 0
    const prev = shiftMonth(month, -1)
    const { activity, cardSpend, payments, reimbMoved } = monthLedger({
      month,
      transactions,
      splitsByTxn,
      leafIds,
      links,
      fromMonth: startMonth,
    })
    const moved = {} // payCatId -> funded card spending moved in

    const carryFor = (leafId) => {
      if (month === start) return Number(seed[leafId] || 0)
      const prevAvail = available[prev]?.[leafId]
      return Math.max(0, prevAvail !== undefined ? prevAvail : 0)
    }

    for (const leaf of leaves) {
      if (links.accountByPayCat[leaf.id]) continue
      const carry = carryFor(leaf.id)
      const assigned = leafAssigned(budgetsByMonth, leaf.id, month, startMonth)
      const spent = Number(activity[leaf.id] || 0)
      const avail = carry + assigned - spent
      carryover[month][leaf.id] = carry
      available[month][leaf.id] = avail
      activityOut[month][leaf.id] = spent

      const byCard = cardModel ? cardSpend[leaf.id] || {} : {}
      const cardTotal = Object.values(byCard).reduce((s, v) => s + v, 0)
      const over = avail < 0 ? -avail : 0
      const creditOver = Math.min(over, cardTotal)
      if (creditOver > 0) creditOverspend[month][leaf.id] = round(creditOver)
      if (!leaf.isCcPayment) monthOverspend += over - creditOver

      const funded = cardTotal - creditOver
      if (funded > 0 && cardTotal > 0) {
        for (const [acctId, value] of Object.entries(byCard)) {
          const payCat = links.payCatByAccount[acctId]
          moved[payCat] = (moved[payCat] || 0) + (funded * value) / cardTotal
        }
      }
    }

    for (const leaf of leaves) {
      if (!links.accountByPayCat[leaf.id]) continue
      const carry = carryFor(leaf.id)
      const assigned = leafAssigned(budgetsByMonth, leaf.id, month, startMonth)
      // Money in from funded spending counts against activity; payments out add.
      const net = round(
        Number(activity[leaf.id] || 0) +
          Number(payments[leaf.id] || 0) -
          Number(moved[leaf.id] || 0) -
          Number(reimbMoved[leaf.id] || 0)
      )
      const avail = round(carry + assigned - net)
      carryover[month][leaf.id] = carry
      available[month][leaf.id] = avail
      activityOut[month][leaf.id] = net
      if (avail < 0 && cardModel) monthOverspend += -avail
    }

    overspend[month] = round(monthOverspend)
    if (month === endMonth) break
    month = shiftMonth(month, 1)
    if (month > endMonth) break
  }

  return {
    available,
    carryover,
    activity: activityOut,
    overspend,
    creditOverspend,
  }
}

export function incomeForMonth(transactions, categories, month, { fromMonth = null } = {}) {
  const incomeIds = new Set(
    categories.filter((c) => c.type === 'income').map((c) => c.id)
  )
  let income = 0
  for (const txn of transactions) {
    if (txn.excludeFromBudget) continue
    if (txn.cleared === false) continue
    if (txn.transferAccountId && !txn.categoryId) continue
    // A starting balance is money to assign, never income (startingFundsForMonth).
    if (isStartingBalance(txn)) continue
    // Money that arrived before the budget start is already in the opening amount.
    if (fromMonth && monthKeyFromDate(txn.date) < fromMonth) continue
    const key = incomeMonthKey(txn)
    if (key !== month) continue
    if (!incomeIds.has(txn.categoryId)) continue
    // Inflows are negative; contribute positive dollars to RTA. A reimbursement
    // inside a deposit is left out here and comes back through owedAt.
    income += incomePart(txn)
  }
  return income
}

/**
 * Starting balances dated in `month`: cash an account held before PennyPig
 * tracked it (a manual account added, or a bank linked after the start date).
 * It reaches Ready to assign whatever category it carries, and is never income.
 */
export function startingFundsForMonth(transactions, month, { fromMonth = null } = {}) {
  let total = 0
  for (const txn of transactions || []) {
    if (!isStartingBalance(txn)) continue
    if (txn.excludeFromBudget || txn.cleared === false) continue
    const key = monthKeyFromDate(txn.date)
    if (fromMonth && key < fromMonth) continue
    if (key !== month) continue
    const amt = Number(txn.amount) || 0
    if (amt < 0) total += -amt
  }
  return Math.round(total * 100) / 100
}

/**
 * RTA with rollover of unassigned dollars and deduction of prior cash overspend.
 */
export const computeReadyToAssign = memoByInputs(computeReadyToAssignUncached, 'month')

function computeReadyToAssignUncached({
  categories,
  transactions,
  budgetsByMonth,
  splitsByTxn = {},
  month,
  startMonth = null,
  accounts = null,
}) {
  const start = startMonth ? openingMonth(startMonth) : earliestMonth(transactions)
  const leaves = expenseLeaves(categories)
  // With a chosen start month, what the on-budget accounts held on the 1st of
  // it is the money to assign, in month 0; older months are left out entirely.
  const opening =
    startMonth && accounts ? openingFunds({ accounts, transactions, month: startMonth }).total : 0
  if (month < start) return 0
  const { overspend } = computeAvailability({
    categories,
    transactions,
    budgetsByMonth,
    splitsByTxn,
    endMonth: month,
    startMonth,
    accounts,
  })

  // Walk RTA month by month
  let rta = 0
  let cur = start
  for (let guard = 0; guard < 240; guard += 1) {
    // With a start date every starting balance is part of month 0's opening;
    // without one, each reaches Ready to assign in the month it's dated.
    const income =
      incomeForMonth(transactions, categories, cur, { fromMonth: startMonth }) +
      (startMonth ? 0 : startingFundsForMonth(transactions, cur))
    const assigned = leaves.reduce(
      (sum, leaf) => sum + leafAssigned(budgetsByMonth, leaf.id, cur, startMonth),
      0
    )
    const priorOverspend =
      cur === start ? 0 : Number(overspend[shiftMonth(cur, -1)] || 0)
    // Leftover positive RTA carries; negative is clamped after overspend hit.
    // Month 0 hands everything on, a negative opening included, as before it existed.
    const carried = startMonth && cur === startMonth ? rta : Math.max(0, rta)
    rta = carried + (cur === start ? opening : 0) + income - priorOverspend - assigned
    if (cur === month) break
    cur = shiftMonth(cur, 1)
    if (cur > month) break
  }
  // Reimbursable spending left your accounts without coming out of a category,
  // so what's still owed at the end of the month isn't there to assign. Paid
  // back, it's available again. Not carried month to month: it's a balance.
  return rta - owedAt(transactions, month, { fromMonth: startMonth })
}

function addMonthsToDate(dateStr, months) {
  const [y, m, d] = dateStr.split('-').map(Number)
  const next = new Date(y, m - 1 + months, 1)
  const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()
  const mm = String(next.getMonth() + 1).padStart(2, '0')
  const dd = String(Math.min(d, lastDay)).padStart(2, '0')
  return `${next.getFullYear()}-${mm}-${dd}`
}

/**
 * The date a by-date target is working toward in `month`. A repeating target
 * (every N months) starts over once its date has passed.
 */
export function targetDueDate(target, month) {
  if (!target?.targetDate) return null
  let due = String(target.targetDate).slice(0, 10)
  const repeat = Number(target.repeatMonths) || 0
  if (repeat > 0) {
    for (let guard = 0; guard < 600 && due.slice(0, 7) < month; guard += 1) {
      due = addMonthsToDate(due, repeat)
    }
  }
  return due
}

/**
 * What a target asks for in `month`:
 * - monthly: the amount
 * - by_date: the amount spread over the months left until the date
 * - percent_income: a percent of the income budgeted this month, all of it or
 *   gig pay only (`ctx.income`, `ctx.gigIncome`)
 */
export function targetNeededForMonth(target, month, ctx = {}) {
  if (!target) return 0
  const amount = Number(target.amount) || 0
  if (target.targetType === 'monthly') return amount
  if (target.targetType === 'percent_income') {
    const pct = Number(target.percent) || 0
    const base = target.percentOf === 'gig' ? Number(ctx.gigIncome) || 0 : Number(ctx.income) || 0
    return Math.round(((pct / 100) * base) * 100) / 100
  }
  if (target.targetType === 'by_date' && target.targetDate) {
    const due = targetDueDate(target, month)
    const [y, m] = month.split('-').map(Number)
    const monthStart = new Date(y, m - 1, 1)
    const targetDate = new Date(due + 'T00:00:00')
    if (targetDate < monthStart) return 0
    // Months remaining inclusive of current
    const monthsLeft =
      (targetDate.getFullYear() - monthStart.getFullYear()) * 12 +
      (targetDate.getMonth() - monthStart.getMonth()) +
      1
    if (monthsLeft <= 0) return amount
    return amount / monthsLeft
  }
  return amount
}

export function underfundedAmount({
  target,
  month,
  assigned,
  available,
  income = 0,
  gigIncome = 0,
}) {
  const needed = targetNeededForMonth(target, month, { income, gigIncome })
  if (needed <= 0) return 0
  // Fund until available reaches the monthly need (YNAB Underfunded-ish)
  const gap = needed - assigned
  return Math.max(0, gap)
}

/** YYYY-MM-DD for a Date (local day, as the store keeps them) or a date string. */
function dayKey(date) {
  if (date instanceof Date) {
    const m = String(date.getMonth() + 1).padStart(2, '0')
    const d = String(date.getDate()).padStart(2, '0')
    return `${date.getFullYear()}-${m}-${d}`
  }
  return String(date || '').slice(0, 10)
}

function isDebtAccount(account) {
  return account?.type === 'credit' || account?.type === 'loan'
}

/**
 * What each on-budget account held at the start of `month` (YYYY-MM), worked
 * back from today's balance through the transactions dated on or after the 1st.
 * Cash counts as positive, card and loan balances as negative.
 * Returns { total, cash, owed, byAccount }.
 */
export function openingFunds({ accounts, transactions, month }) {
  const from = `${month}-01`
  const since = {}
  for (const t of transactions || []) {
    if (!t.accountId) continue
    if (dayKey(t.date) < from) continue
    // A starting balance is money the account held before tracking began,
    // whenever the row is dated, so it stays in the opening figure.
    if (isStartingBalance(t) && !t.excludeFromBudget) continue
    since[t.accountId] = (since[t.accountId] || 0) + (Number(t.amount) || 0)
  }
  let cash = 0
  let owed = 0
  const byAccount = {}
  for (const a of accounts || []) {
    if (a.onBudget === false || a.closed) continue
    const bal = Number(a.balance) || 0
    const now = isDebtAccount(a) ? -Math.abs(bal) : bal
    // Money out (positive) lowered the value since then, so add it back.
    const value = Math.round((now + (since[a.id] || 0)) * 100) / 100
    byAccount[a.id] = value
    if (value >= 0) cash += value
    else owed += -value
  }
  const round = (n) => Math.round(n * 100) / 100
  return { total: round(cash - owed), cash: round(cash), owed: round(owed), byAccount }
}

/** Months a budget can start from: earliest transaction month up to `upTo`. */
export function startMonthOptions(transactions, upTo) {
  const out = []
  let m = earliestMonth(transactions)
  for (let guard = 0; guard < 240 && m <= upTo; guard += 1) {
    out.push(m)
    m = shiftMonth(m, 1)
  }
  return out.reverse()
}
