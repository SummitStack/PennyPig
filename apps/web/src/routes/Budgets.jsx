import { useNavigate } from 'react-router-dom'
import { useEffect, useMemo, useState } from 'react'
import { useBudgetStore, useOwedBack, useReadyToAssign } from '../store/budgetStore'
import { useAccountStore } from '../store/accountStore'
import { useTransactionStore } from '../store/transactionStore'
import MainLayout from '../components/Layout/MainLayout'
import BudgetAllocationTable from '../components/Budget/BudgetAllocationTable'
import MonthClosePanel from '../components/Budget/MonthClosePanel'
import BudgetStartPanel from '../components/Budget/BudgetStartPanel'
import CardPaymentFixPanel from '../components/Budget/CardPaymentFixPanel'
import GigIncomePanel from '../components/Budget/GigIncomePanel'
import PaydayPlanPanel from '../components/Budget/PaydayPlan'
import SafeToSpendCard from '../components/Insights/SafeToSpendCard'
import StartingBalancesPanel from '../components/Budget/StartingBalancesPanel'
import DefaultBudgetPanel, { useDefaultTotals } from '../components/Budget/DefaultBudgetPanel'
import { BudgetViewTabs, MonthActionsMenu } from '../components/Budget/BudgetHeaderControls'
import { INITIAL_BUDGET, openingMonth } from '../lib/txnKinds'
import Icon from '../components/ui/Icon'
import Amount from '../components/ui/Amount'
import { formatMonthLabel, shiftMonth, money } from '../lib/money'
import { accountNetContribution } from '../lib/reportMath'
import { linkedPlaidAccounts, syncAllLinked } from '../lib/plaidSyncClient'

function accountIcon(type) {
  if (type === 'credit') return 'credit_card'
  if (type === 'savings') return 'savings'
  if (type === 'investment') return 'trending_up'
  if (type === 'loan') return 'real_estate_agent'
  return 'account_balance'
}

export default function BudgetsPage() {
  const navigate = useNavigate()
  const currentMonth = useBudgetStore((state) => state.currentMonth)
  const setCurrentMonth = useBudgetStore((state) => state.setCurrentMonth)
  const loadBudgets = useBudgetStore((state) => state.loadBudgets)
  const loadBudgetHistory = useBudgetStore((state) => state.loadBudgetHistory)
  const allAccounts = useAccountStore((state) => state.linkedAccounts)
  const accounts = useMemo(() => allAccounts.filter((a) => !a.closed), [allAccounts])
  const loadAccounts = useAccountStore((state) => state.loadAccounts)
  const loadData = useTransactionStore((state) => state.loadData)
  const [syncLoading, setSyncLoading] = useState(false)
  const [syncMessage, setSyncMessage] = useState(null)
  const readyToAssign = useReadyToAssign()
  const owedBack = useOwedBack()
  const hasLinked = linkedPlaidAccounts(accounts).length > 0
  const startMonth = useBudgetStore((state) => state.budgetStartMonth)
  // Month 0, the Initial budget, sits just before the start month: you only
  // assign the money your accounts already held on the start date there.
  const monthZero = startMonth ? openingMonth(startMonth) : null
  const isMonthZero = Boolean(monthZero) && currentMonth === monthZero
  // The Default budget page: the plan every month starts from, not a month.
  const editingDefaults = useBudgetStore((state) => state.editingDefaults)
  const defaultTotals = useDefaultTotals()

  useEffect(() => {
    loadBudgetHistory()
  }, [loadBudgetHistory])

  useEffect(() => {
    if (!syncMessage) return undefined
    const t = setTimeout(() => setSyncMessage(null), 5000)
    return () => clearTimeout(t)
  }, [syncMessage])

  const monthName = formatMonthLabel(currentMonth)

  const goToMonth = async (next) => {
    setCurrentMonth(next)
    await loadBudgets(next)
  }

  const changeMonth = (delta) => goToMonth(shiftMonth(currentMonth, delta))

  const handleSync = async () => {
    setSyncLoading(true)
    setSyncMessage(null)
    try {
      const result = await syncAllLinked(accounts)
      await Promise.all([loadAccounts(), loadData(), loadBudgets(currentMonth)])
      setSyncMessage(
        result.errors.length
          ? `Some banks didn't sync. ${result.errors.join(' ')}`
          : `Synced ${result.synced} new transaction${result.synced === 1 ? '' : 's'}.`
      )
    } finally {
      setSyncLoading(false)
    }
  }

  const negative = readyToAssign < 0
  const zero = Math.abs(readyToAssign) < 0.005

  return (
    <MainLayout>
      {/* Month and Ready to assign stay in view while you scroll the budget. */}
      <div
        className="sticky top-14 z-30 -mx-4 mb-5 flex flex-col gap-3 border-b border-border-hairline bg-surface/90 px-4 py-2.5 backdrop-blur-md sm:-mx-6 sm:px-6 md:flex-row md:items-center md:justify-between lg:top-0 lg:-mx-10 lg:px-10"
        data-testid="budget-header"
      >
        {editingDefaults ? (
          <div>
            <h1 className="font-display text-headline-lg text-on-surface" data-testid="budget-month-title">
              Default budget
            </h1>
            <p className="text-label-md text-on-surface-variant">Your plan for a normal month</p>
            <BudgetViewTabs onGoToMonth={goToMonth} />
          </div>
        ) : (
        <div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => changeMonth(-1)}
              className="btn btn-ghost h-9 w-9 p-0 disabled:opacity-30"
              aria-label="Previous month"
              disabled={Boolean(monthZero) && currentMonth <= monthZero}
            >
              <Icon name="chevron_left" className="text-[22px]" />
            </button>
            <h1 className="min-w-[10.5rem] text-center font-display text-headline-lg text-on-surface" data-testid="budget-month-title">
              {isMonthZero ? INITIAL_BUDGET : monthName}
            </h1>
            <button
              type="button"
              onClick={() => changeMonth(1)}
              className="btn btn-ghost h-9 w-9 p-0"
              aria-label="Next month"
            >
              <Icon name="chevron_right" className="text-[22px]" />
            </button>
            <MonthActionsMenu />
          </div>
          {isMonthZero && (
            <p className="text-center text-label-md text-on-surface-variant" data-testid="initial-budget-subtitle">
              Before {formatMonthLabel(startMonth)}
            </p>
          )}
          <BudgetViewTabs onGoToMonth={goToMonth} />
        </div>
        )}

        {editingDefaults ? (
          <div
            className="flex items-center justify-between gap-6 rounded-xl border border-border-hairline bg-surface-base px-4 py-2.5 md:min-w-[20rem]"
            data-testid="default-left-to-plan"
          >
            <div>
              <div className="text-body-sm font-medium text-on-surface">Left to plan</div>
              <div className="text-label-md text-on-surface-variant">Expected income minus planned amounts</div>
            </div>
            <Amount
              value={money(defaultTotals.left)}
              className={`text-[26px] font-medium leading-8 tracking-[-0.025em] ${
                defaultTotals.left < 0 ? 'text-status-error' : 'text-primary'
              }`}
            />
          </div>
        ) : (
        <div
          className={`flex items-center justify-between gap-6 rounded-xl border bg-surface-base px-4 py-2.5 md:min-w-[20rem] ${
            negative ? 'border-status-error/40' : 'border-border-hairline'
          }`}
          data-testid="ready-to-assign"
        >
          <div>
            <div
              className={`flex items-center gap-2 text-body-sm font-medium ${
                negative ? 'text-status-error' : 'text-on-surface'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${negative ? 'bg-status-error' : zero ? 'bg-outline-variant' : 'bg-primary'}`}
                aria-hidden="true"
              />
              Ready to assign
            </div>
            <div className="text-label-md text-on-surface-variant">
              {negative
                ? 'You assigned more than you have'
                : zero
                  ? 'Every dollar has a job'
                  : isMonthZero
                    ? 'Give the money you already had a job'
                    : 'Give these dollars a job'}
            </div>
            {owedBack > 0 && (
              <div className="text-label-md text-status-warning" data-testid="rta-owed-note">
                {money(owedBack)} held back until you're paid back
              </div>
            )}
          </div>
          <Amount
            value={money(readyToAssign)}
            className={`text-[26px] font-medium leading-8 tracking-[-0.025em] ${
              negative ? 'text-status-error' : zero ? 'text-on-surface' : 'text-primary'
            }`}
          />
        </div>
        )}
      </div>

      {!editingDefaults && <BudgetStartPanel onGoToMonth={goToMonth} />}
      <CardPaymentFixPanel />

      <div id="budget-allocation" className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
        <div className="min-w-0 xl:col-span-8">
          <BudgetAllocationTable />
        </div>

        <div className="flex flex-col gap-4 xl:col-span-4">
          {editingDefaults ? (
            <DefaultBudgetPanel />
          ) : isMonthZero ? (
            <StartingBalancesPanel onContinue={() => goToMonth(startMonth)} />
          ) : (
            <>
              <PaydayPlanPanel />
              <SafeToSpendCard compact />
              <GigIncomePanel />
            </>
          )}
          <section className="card p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-headline-sm text-on-surface">Accounts</h2>
              {hasLinked && (
                <button
                  type="button"
                  onClick={handleSync}
                  disabled={syncLoading}
                  className="btn btn-ghost btn-sm"
                >
                  <Icon name="sync" className={`text-[16px] ${syncLoading ? 'animate-spin' : ''}`} />
                  {syncLoading ? 'Syncing…' : 'Sync banks'}
                </button>
              )}
            </div>
            {syncMessage && (
              <p className="mb-2 rounded-lg bg-surface-container px-3 py-2 text-label-md text-on-surface-variant">
                {syncMessage}
              </p>
            )}
            <div className="flex flex-col">
              {accounts.length === 0 && (
                <button
                  type="button"
                  onClick={() => navigate('/accounts')}
                  className="rounded-lg border border-dashed border-outline-variant px-3 py-4 text-body-sm text-on-surface-variant hover:bg-surface-container"
                >
                  Add your first account
                </button>
              )}
              {accounts.map((account) => (
                <div
                  key={account.id}
                  className="flex items-center justify-between gap-3 border-b border-border-hairline py-2.5 last:border-0"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-container text-on-surface-variant">
                      <Icon name={accountIcon(account.type)} className="text-[16px]" />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-body-sm font-medium text-on-surface">
                        {account.name}
                      </div>
                      <div className="truncate text-label-sm text-on-surface-variant">
                        {account.isManual
                          ? 'Manual'
                          : [account.institution, account.accountNumber]
                              .filter(Boolean)
                              .join(' ')}
                      </div>
                    </div>
                  </div>
                  <Amount
                    value={money(accountNetContribution(account))}
                    className="text-body-sm font-medium text-on-surface"
                    cents={false}
                  />
                </div>
              ))}
            </div>
          </section>

          {!isMonthZero && !editingDefaults && <MonthClosePanel />}

          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => navigate('/transactions')} className="btn btn-secondary py-2">
              <Icon name="add" className="text-[16px]" />
              Transaction
            </button>
            <button type="button" onClick={() => navigate('/reports')} className="btn btn-secondary py-2">
              <Icon name="insights" className="text-[16px]" />
              Reports
            </button>
          </div>
        </div>
      </div>
    </MainLayout>
  )
}
