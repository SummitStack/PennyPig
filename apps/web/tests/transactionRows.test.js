import { describe, expect, test } from 'vitest'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import TransactionList from '../src/components/Transactions/TransactionList'
import { useTransactionStore } from '../src/store/transactionStore'
import { usePrefsStore } from '../src/store/prefsStore'

// Server rendering reads a zustand store's initial state, so copy the test
// state onto it before each render.
function seed(state) {
  useTransactionStore.setState(state)
  Object.assign(useTransactionStore.getInitialState(), useTransactionStore.getState())
  usePrefsStore.setState({ loaded: true, prefs: {} })
  Object.assign(usePrefsStore.getInitialState(), usePrefsStore.getState())
}

const accounts = [
  { id: 'a1', name: 'Checking', type: 'checking', balance: 4210.55 },
  { id: 'a2', name: 'Card', type: 'credit', balance: 812.4 },
]
const base = { cleared: false, categoryId: null, categoryType: 'expense', splits: [] }
const transactions = [
  { ...base, id: 't1', date: '2026-12-29', payee: 'Market Basket', amount: 86.12, accountId: 'a2', account: 'Card' },
  { ...base, id: 't2', date: '2026-12-28', payee: 'Shell', amount: 48.3, accountId: 'a2', account: 'Card', cleared: true },
  { ...base, id: 't3', date: '2026-12-27', payee: 'Payroll', amount: -3150, accountId: 'a1', account: 'Checking', categoryType: 'income' },
  { ...base, id: 't4', date: '2026-12-26', payee: 'Transfer', amount: 500, accountId: 'a1', account: 'Checking', transferAccountId: 'a2', transferTransactionId: 'x' },
]

function render(filter = {}) {
  seed({
    accounts,
    transactions,
    categories: [],
    reimbursementsReady: true,
    filter: { ...useTransactionStore.getState().filter, ...filter },
  })
  return renderToStaticMarkup(h(TransactionList))
}

const rowsOf = (html) => html.match(/<tr class="group\/row[\s\S]*?<\/tr>/g) || []
const cardsOf = (html) => html.match(/data-testid="txn-card"[\s\S]*?<\/li>/g) || []

describe('transaction rows', () => {
  test('every row has the same icon spots, so icons line up', () => {
    const html = render()
    const rows = rowsOf(html)
    expect(rows).toHaveLength(4)
    for (const r of rows) expect(r.match(/data-testid="icon-slot"/g)).toHaveLength(5)
    for (const c of cardsOf(html)) expect(c.match(/data-testid="icon-slot"/g)).toHaveLength(4)
  })

  test('clear toggle has its own column and is green while uncleared', () => {
    const html = render()
    const rows = rowsOf(html)
    const uncleared = rows.find((r) => r.includes('Select Market Basket'))
    const cleared = rows.find((r) => r.includes('Select Shell'))
    const toggleClass = (r) => r.match(/class="([^"]*)"[^>]*data-testid="cleared-toggle"/)[1]
    expect(toggleClass(uncleared)).toContain('text-status-success')
    expect(toggleClass(cleared)).not.toContain('text-status-success')
    for (const r of rows) expect(toggleClass(r)).not.toContain('status-warning')
    // Uncleared card on the phone layout is green too.
    const card = cardsOf(html).find((c) => c.includes('Select Market Basket'))
    expect(card.match(/class="([^"]*)"[^>]*data-testid="cleared-toggle"/)[1]).toContain('text-status-success')
  })

  test('table uses a fixed layout that does not force a sideways scroll', () => {
    const html = render()
    expect(html).toContain('table-fixed')
    expect(html).not.toContain('md:min-w-[44rem]')
  })

  test('one-account view adds the balance column and keeps column counts in step', () => {
    const html = render({ accountId: 'a1' })
    const rows = rowsOf(html)
    expect(rows.length).toBeGreaterThan(0)
    for (const r of rows) expect(r.match(/<td/g)).toHaveLength(10)
    expect(html.match(/<th/g)).toHaveLength(11) // thead + checkbox + 8 columns + actions
  })
})
