import { useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useStatPrefs, useTopMerchants } from '../components/Insights/useLifeStats'
import MainLayout from '../components/Layout/MainLayout'
import Icon from '../components/ui/Icon'
import { useBudgetStore } from '../store/budgetStore'
import { useTransactionStore } from '../store/transactionStore'
import { useAccountStore } from '../store/accountStore'
import {
  spendingByCategory,
  incomeVsExpense,
  monthlyTrend,
  netWorthByMonth,
  currentNetWorth,
  formatMonthLabel,
  monthBounds,
  shiftMonth,
} from '../lib/reportMath'
import {
  downloadJson,
  exportTransactionsCsv,
  exportBudgetCsv,
  exportReportSummaryCsv,
} from '../lib/exportData'
import { getLeafCategories } from '../lib/categories'
import { formatMoney } from '../lib/money'

function money(n) {
  return formatMoney(n)
}

function RangeBar({ value, max, tone = 'primary' }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0
  const color =
    tone === 'income'
      ? 'bg-primary'
      : tone === 'expense'
        ? 'bg-on-surface/70'
        : tone === 'net-pos'
          ? 'bg-sage-accent'
          : tone === 'net-neg'
            ? 'bg-status-error'
            : 'bg-primary'
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-container">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
    </div>
  )
}

const TABS = [
  { id: 'spending', label: 'Spending' },
  { id: 'merchants', label: 'Merchants' },
  { id: 'income', label: 'Income vs Expense' },
  { id: 'trends', label: 'Trends' },
  { id: 'networth', label: 'Net Worth' },
  { id: 'export', label: 'Export' },
]

export default function Reports() {
  const currentMonth = useBudgetStore((s) => s.currentMonth)
  const budgets = useBudgetStore((s) => s.budgets)
  const getBudgetedFor = useBudgetStore((s) => s.getBudgetedFor)
  const getActivityFor = useBudgetStore((s) => s.getActivityFor)
  const getAvailableFor = useBudgetStore((s) => s.getAvailableFor)
  const loadBudgetHistory = useBudgetStore((s) => s.loadBudgetHistory)

  const transactions = useTransactionStore((s) => s.transactions)
  const categories = useTransactionStore((s) => s.categories)
  const splits = useTransactionStore((s) => s.splits)
  const loadData = useTransactionStore((s) => s.loadData)

  const accounts = useAccountStore((s) => s.linkedAccounts)
  const loadAccounts = useAccountStore((s) => s.loadAccounts)

  const location = useLocation()
  const [tab, setTab] = useState(() => {
    const want = new URLSearchParams(location.search).get('tab')
    return TABS.some((t) => t.id === want) ? want : 'spending'
  })
  // Default to the last 3 months: early in a month, "this month" is nearly empty.
  const [dateFrom, setDateFrom] = useState(() => monthBounds(shiftMonth(currentMonth, -2)).from)
  const [dateTo, setDateTo] = useState(() => monthBounds(currentMonth).to)
  const [preset, setPresetId] = useState('3m')

  useEffect(() => {
    loadData()
    loadAccounts()
    loadBudgetHistory()
  }, [loadData, loadAccounts, loadBudgetHistory])

  useEffect(() => {
    setDateFrom(monthBounds(shiftMonth(currentMonth, -2)).from)
    setDateTo(monthBounds(currentMonth).to)
    setPresetId('3m')
  }, [currentMonth])

  const splitsByTxn = useMemo(() => {
    const map = {}
    for (const s of splits || []) {
      if (!map[s.transactionId]) map[s.transactionId] = []
      map[s.transactionId].push(s)
    }
    return map
  }, [splits])

  const spending = useMemo(
    () =>
      spendingByCategory({
        transactions,
        categories,
        splitsByTxn,
        dateFrom,
        dateTo,
      }),
    [transactions, categories, splitsByTxn, dateFrom, dateTo]
  )

  const ive = useMemo(
    () =>
      incomeVsExpense({
        transactions,
        categories,
        splitsByTxn,
        dateFrom,
        dateTo,
      }),
    [transactions, categories, splitsByTxn, dateFrom, dateTo]
  )

  const trendStart = shiftMonth(currentMonth, -5)
  const trend = useMemo(
    () =>
      monthlyTrend({
        transactions,
        categories,
        splitsByTxn,
        startMonth: trendStart,
        endMonth: currentMonth,
      }),
    [transactions, categories, splitsByTxn, trendStart, currentMonth]
  )

  const netWorthSeries = useMemo(
    () =>
      netWorthByMonth({
        accounts,
        transactions,
        endMonth: currentMonth,
      }),
    [accounts, transactions, currentMonth]
  )

  const netNow = currentNetWorth(accounts)
  const maxSpend = spending.rows[0]?.amount || 0
  const maxTrend = Math.max(1, ...trend.map((t) => Math.max(t.income, t.expense)))
  const maxNw = Math.max(1, ...netWorthSeries.map((p) => Math.abs(p.netWorth)), Math.abs(netNow))

  const setPreset = (preset) => {
    setPresetId(preset)
    if (preset === '3m') {
      setDateFrom(monthBounds(shiftMonth(currentMonth, -2)).from)
      setDateTo(monthBounds(currentMonth).to)
      return
    }
    if (preset === 'this') {
      const b = monthBounds(currentMonth)
      setDateFrom(b.from)
      setDateTo(b.to)
      return
    }
    if (preset === 'last') {
      const last = shiftMonth(currentMonth, -1)
      const b = monthBounds(last)
      setDateFrom(b.from)
      setDateTo(b.to)
      return
    }
    if (preset === 'ytd') {
      const year = currentMonth.slice(0, 4)
      setDateFrom(`${year}-01-01`)
      setDateTo(monthBounds(currentMonth).to)
      return
    }
    if (preset === '12m') {
      const fromMonth = shiftMonth(currentMonth, -11)
      setDateFrom(monthBounds(fromMonth).from)
      setDateTo(monthBounds(currentMonth).to)
    }
  }

  const handleExportTransactions = () => {
    const filtered = transactions.filter((t) => {
      const d =
        t.date instanceof Date
          ? `${t.date.getFullYear()}-${String(t.date.getMonth() + 1).padStart(2, '0')}-${String(t.date.getDate()).padStart(2, '0')}`
          : String(t.date || '').slice(0, 10)
      if (dateFrom && d < dateFrom) return false
      if (dateTo && d > dateTo) return false
      return true
    })
    exportTransactionsCsv(filtered, `pennypig-transactions-${dateFrom}_to_${dateTo}.csv`)
  }

  const handleExportBudget = () => {
    const leaves = getLeafCategories(categories, 'expense')
    const rows = leaves.map((leaf) => ({
      name: leaf.name,
      assigned: getBudgetedFor(leaf.id, currentMonth),
      activity: getActivityFor(leaf.id, currentMonth),
      available: getAvailableFor(leaf.id, currentMonth),
    }))
    exportBudgetCsv(rows, currentMonth)
  }

  const handleExportSummary = () => {
    const rows = [
      { section: 'Range', label: 'From', amount: dateFrom },
      { section: 'Range', label: 'To', amount: dateTo },
      { section: 'Income vs Expense', label: 'Income', amount: ive.income },
      { section: 'Income vs Expense', label: 'Expense', amount: ive.expense },
      { section: 'Income vs Expense', label: 'Net', amount: ive.net },
      { section: 'Net Worth', label: 'Current', amount: netNow },
      ...spending.rows.map((r) => ({
        section: 'Spending',
        label: r.name,
        amount: r.amount,
      })),
    ]
    exportReportSummaryCsv(rows, `pennypig-report-${dateFrom}_to_${dateTo}.csv`)
  }

  const handleExportJson = () => {
    downloadJson(`pennypig-export-${dateFrom}_to_${dateTo}.json`, {
      exportedAt: new Date().toISOString(),
      range: { dateFrom, dateTo },
      currentMonth,
      incomeVsExpense: ive,
      spending: spending.rows,
      trend,
      netWorth: netWorthSeries,
      accounts: accounts.map((a) => ({
        id: a.id,
        name: a.name,
        type: a.type,
        balance: a.balance,
        onBudget: a.onBudget,
      })),
      budgets: budgets[currentMonth] || {},
      transactionCount: transactions.length,
    })
  }

  return (
    <MainLayout>
      <div className="mb-space-md flex flex-col gap-space-sm md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="font-display text-headline-lg text-on-surface">
            Reports
          </h1>
          <p className="text-body-sm text-on-surface-variant">
            Spending, cash flow, trends, and net worth for any date range.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-space-sm">
          <label className="flex flex-col gap-0.5 text-label-sm text-on-surface-variant">
            From
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value)
                setPresetId(null)
              }}
              className="field w-auto py-1.5 text-body-sm"
            />
          </label>
          <label className="flex flex-col gap-0.5 text-label-sm text-on-surface-variant">
            To
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value)
                setPresetId(null)
              }}
              className="field w-auto py-1.5 text-body-sm"
            />
          </label>
          <div className="mt-4 flex flex-wrap gap-0.5 rounded-lg bg-surface-container p-0.5" role="group" aria-label="Date range">
            {[
              ['this', 'This month'],
              ['last', 'Last month'],
              ['3m', '3 mo'],
              ['ytd', 'YTD'],
              ['12m', '12 mo'],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setPreset(id)}
                aria-pressed={preset === id}
                className={`rounded-md px-2.5 py-1 text-label-md transition-colors ${
                  preset === id
                    ? 'bg-surface-base font-medium text-on-surface shadow-[0_1px_2px_rgb(0_0_0/0.06)] ring-1 ring-border-hairline'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="mb-space-md flex gap-4 overflow-x-auto border-b border-border-hairline">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`-mb-px cursor-pointer whitespace-nowrap border-b-2 px-0.5 py-2.5 text-body-sm transition-colors ${
              tab === t.id
                ? 'border-on-surface font-medium text-on-surface'
                : 'border-transparent text-on-surface-variant hover:text-on-surface'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'spending' && (
        <div className="card p-4 sm:p-5">
          <div className="mb-space-md flex items-center justify-between">
            <div>
              <div className="font-headline-sm font-semibold text-on-surface">Spending by category</div>
              <div className="text-label-sm text-on-surface-variant">
                Total {money(spending.total)}
              </div>
            </div>
            <Icon name="pie_chart" className="text-[20px] text-on-surface-variant" />
          </div>
          {spending.rows.length === 0 ? (
            <p className="text-body-sm text-on-surface-variant">No spending in this range.</p>
          ) : (
            <ul className="flex flex-col gap-space-sm">
              {spending.rows.map((row) => (
                <li key={row.categoryId || 'uncategorized'} className="flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-space-sm">
                    <span className="text-body-sm text-on-surface">
                      {row.emoji ? `${row.emoji} ` : ''}
                      {row.name}
                    </span>
                    <span className="text-body-sm font-semibold text-on-surface">
                      {money(row.amount)}
                    </span>
                  </div>
                  <RangeBar value={row.amount} max={maxSpend} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === 'merchants' && <MerchantsTab from={dateFrom} to={dateTo} />}

      {tab === 'income' && (
        <div className="grid grid-cols-1 gap-space-md lg:grid-cols-3">
          {[
            { label: 'Income', value: ive.income, tone: 'income', icon: 'trending_up' },
            { label: 'Expense', value: ive.expense, tone: 'expense', icon: 'trending_down' },
            {
              label: 'Net',
              value: ive.net,
              tone: ive.net >= 0 ? 'net-pos' : 'net-neg',
              icon: 'account_balance',
            },
          ].map((card) => (
            <div
              key={card.label}
              className="card p-4 sm:p-5"
            >
              <div className="mb-space-sm flex items-center justify-between">
                <span className="text-label-md text-on-surface-variant">
                  {card.label}
                </span>
                <Icon name={card.icon} className="text-[20px] text-on-surface-variant" />
              </div>
              <div className="text-headline-md font-semibold text-on-surface">{money(card.value)}</div>
              <div className="mt-space-sm">
                <RangeBar
                  value={Math.abs(card.value)}
                  max={Math.max(ive.income, ive.expense, 1)}
                  tone={card.tone}
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'trends' && (
        <div className="card p-4 sm:p-5">
          <div className="mb-space-md font-headline-sm font-semibold text-on-surface">
            Last 6 months
          </div>
          <div className="flex flex-col gap-space-md">
            {trend.map((row) => (
              <div key={row.month} className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-body-sm font-medium text-on-surface">
                    {formatMonthLabel(row.month)}
                  </span>
                  <span
                    className={`text-label-sm font-semibold ${
                      row.net >= 0 ? 'text-status-success' : 'text-status-error'
                    }`}
                  >
                    Net {money(row.net)}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-space-sm">
                  <div>
                    <div className="mb-0.5 flex justify-between text-label-sm text-on-surface-variant">
                      <span>In</span>
                      <span>{money(row.income)}</span>
                    </div>
                    <RangeBar value={row.income} max={maxTrend} tone="income" />
                  </div>
                  <div>
                    <div className="mb-0.5 flex justify-between text-label-sm text-on-surface-variant">
                      <span>Out</span>
                      <span>{money(row.expense)}</span>
                    </div>
                    <RangeBar value={row.expense} max={maxTrend} tone="expense" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'networth' && (
        <div className="card p-4 sm:p-5">
          <div className="mb-space-md flex items-end justify-between gap-space-sm">
            <div>
              <div className="text-label-md text-on-surface-variant">
                Current net worth
              </div>
              <div className="text-headline-lg font-semibold text-on-surface">{money(netNow)}</div>
            </div>
            <p className="max-w-sm text-right text-label-sm text-on-surface-variant">
              Reconstructed from current balances and transaction history.
            </p>
          </div>
          {netWorthSeries.length === 0 ? (
            <p className="text-body-sm text-on-surface-variant">Add accounts to track net worth.</p>
          ) : (
            <ul className="flex flex-col gap-space-sm">
              {netWorthSeries.map((point) => (
                <li key={point.month} className="flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <span className="text-body-sm text-on-surface">
                      {formatMonthLabel(point.month)}
                    </span>
                    <span className="text-body-sm font-semibold text-on-surface">
                      {money(point.netWorth)}
                    </span>
                  </div>
                  <RangeBar
                    value={Math.abs(point.netWorth)}
                    max={maxNw}
                    tone={point.netWorth >= 0 ? 'net-pos' : 'net-neg'}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === 'export' && (
        <div className="grid grid-cols-1 gap-space-md md:grid-cols-2">
          {[
            {
              title: 'Transactions CSV',
              detail: `Rows in ${dateFrom} → ${dateTo}`,
              icon: 'table_rows',
              onClick: handleExportTransactions,
            },
            {
              title: 'Budget CSV',
              detail: `Assigned / activity / available for ${formatMonthLabel(currentMonth)}`,
              icon: 'account_balance_wallet',
              onClick: handleExportBudget,
            },
            {
              title: 'Report summary CSV',
              detail: 'Income, expense, spending breakdown, net worth',
              icon: 'summarize',
              onClick: handleExportSummary,
            },
            {
              title: 'Full JSON dump',
              detail: 'Accounts, budgets, report series for the range',
              icon: 'data_object',
              onClick: handleExportJson,
            },
          ].map((card) => (
            <button
              key={card.title}
              type="button"
              onClick={card.onClick}
              className="card flex items-start gap-space-md p-4 text-left transition-colors hover:border-outline-variant hover:bg-surface-container"
            >
              <Icon name={card.icon} className="text-[20px] text-on-surface-variant" />
              <span>
                <span className="block font-headline-sm font-semibold text-on-surface">
                  {card.title}
                </span>
                <span className="block text-label-sm text-on-surface-variant">{card.detail}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </MainLayout>
  )
}

/** Top merchants for the range, with bills left out and a way to hide or bring back a payee. */
function MerchantsTab({ from, to }) {
  const r = useTopMerchants({ from, to, limit: 25 })
  const prefs = useStatPrefs()
  const [showLeftOut, setShowLeftOut] = useState(false)
  const hide = (key) => prefs.save({ merchantsHidden: [...new Set([...prefs.merchantsHidden, key])] })
  const unhide = (key) => prefs.save({ merchantsHidden: prefs.merchantsHidden.filter((k) => k !== key) })
  const max = r.merchants[0]?.total || 0
  return (
    <div className="card p-5 sm:p-6" data-testid="merchants-tab">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="font-display text-headline-sm text-on-surface">Top merchants</h2>
          <p className="text-body-sm text-on-surface-variant">
            Stores and places, not bills. Rent, mortgage, loans, utilities, insurance, subscriptions, transfers and anything that repeats every month are left out.
          </p>
        </div>
        <span className="num text-body-sm text-on-surface-variant">Total {formatMoney(r.total)}</span>
      </div>
      {r.merchants.length === 0 ? (
        <p className="text-body-sm text-on-surface-variant">No store spending in this range.</p>
      ) : (
        <ul className="flex flex-col gap-space-sm">
          {r.merchants.map((m, i) => (
            <li key={m.key} className="group/m" data-testid="merchant-report-row">
              <div className="flex items-center justify-between gap-3">
                <span className="min-w-0 truncate text-body-sm text-on-surface">
                  <span className="num mr-2 text-on-surface-variant">{i + 1}</span>
                  {m.name}
                  <span className="ml-2 text-label-md text-on-surface-variant">
                    {m.count} visit{m.count === 1 ? '' : 's'} · avg {formatMoney(m.average)} · {m.category}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  {m.change != null && Math.abs(m.change) >= 1 && (
                    <span className={`num text-label-md ${m.change > 0 ? 'text-status-warning' : 'text-on-surface-variant'}`}>
                      {m.change > 0 ? '+' : '\u2212'}
                      {formatMoney(Math.abs(m.change))}
                    </span>
                  )}
                  <span className="num text-body-sm font-semibold text-on-surface">{formatMoney(m.total)}</span>
                  <button
                    type="button"
                    onClick={() => hide(m.key)}
                    className="rounded px-1.5 py-0.5 text-label-md text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
                    title="Not a merchant? Hide it from this list"
                  >
                    Hide
                  </button>
                </span>
              </div>
              <RangeBar value={m.total} max={max} />
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-label-md text-on-surface-variant">
        Change is against the same number of days before {from}.
      </p>
      {r.excluded.length > 0 && (
        <div className="mt-4 border-t border-border-hairline pt-3">
          <button type="button" className="btn btn-ghost btn-sm px-0" onClick={() => setShowLeftOut((v) => !v)} aria-expanded={showLeftOut}>
            {showLeftOut ? 'Hide' : 'Show'} what was left out ({r.excluded.length}, {formatMoney(r.excluded.reduce((s, e) => s + e.total, 0))})
          </button>
          {showLeftOut && (
            <ul className="mt-2" data-testid="merchants-left-out">
              {r.excluded.map((e) => (
                <li key={e.key} className="flex items-center justify-between gap-3 border-b border-border-hairline py-1.5 text-body-sm last:border-0">
                  <span className="min-w-0 truncate text-on-surface">
                    {e.name}
                    <span className="ml-2 text-label-md text-on-surface-variant">{e.reason}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <span className="num text-on-surface-variant">{formatMoney(e.total)}</span>
                    {e.reason === 'Hidden by you' && (
                      <button type="button" onClick={() => unhide(e.key)} className="text-label-md text-primary">
                        Show
                      </button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
