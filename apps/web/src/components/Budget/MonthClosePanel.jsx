import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useBudgetStore } from '../../store/budgetStore'
import { useTransactionStore } from '../../store/transactionStore'
import { useAccountStore } from '../../store/accountStore'
import { useAuthStore } from '../../store/authStore'
import {
  buildMonthCloseChecklist,
  isMonthMarkedClosed,
  markMonthClosed,
  shiftMonth,
} from '../../lib/monthClose'
import Icon from '../ui/Icon'

export default function MonthClosePanel() {
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  // Closed months are remembered per budget, so a shared budget keeps its own.
  const budgetOwnerId = useAuthStore((s) => s.activeOwnerId) || user?.id
  const currentMonth = useBudgetStore((s) => s.currentMonth)
  const setCurrentMonth = useBudgetStore((s) => s.setCurrentMonth)
  const loadBudgets = useBudgetStore((s) => s.loadBudgets)
  const copyFromLastMonth = useBudgetStore((s) => s.copyFromLastMonth)
  const applyDefaultsToMonth = useBudgetStore((s) => s.applyDefaultsToMonth)
  const getReadyToAssign = useBudgetStore((s) => s.getReadyToAssign)
  const budgets = useBudgetStore((s) => s.budgets)
  const transactions = useTransactionStore((s) => s.transactions)
  const categories = useTransactionStore((s) => s.categories)
  const splits = useTransactionStore((s) => s.splits)
  const accounts = useAccountStore((s) => s.linkedAccounts)

  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)
  const [closedTick, setClosedTick] = useState(0)

  const splitsByTxn = useMemo(() => {
    const map = {}
    for (const s of splits || []) {
      if (!map[s.transactionId]) map[s.transactionId] = []
      map[s.transactionId].push(s)
    }
    return map
  }, [splits])

  const budgetStartMonth = useBudgetStore((s) => s.budgetStartMonth)
  const readyToAssign = getReadyToAssign()

  const checklist = useMemo(
    () =>
      buildMonthCloseChecklist({
        month: currentMonth,
        readyToAssign,
        transactions,
        categories,
        budgetsByMonth: budgets,
        splitsByTxn,
        accounts,
        startMonth: budgetStartMonth,
      }),
    [currentMonth, readyToAssign, transactions, categories, budgets, splitsByTxn, accounts, closedTick, budgetStartMonth]
  )

  const doneCount = checklist.filter((c) => c.done).length
  const allDone = doneCount === checklist.length
  const markedClosed = isMonthMarkedClosed(budgetOwnerId, currentMonth)

  const nextMonth = shiftMonth(currentMonth, 1)
  const nextLabel = new Date(`${nextMonth}-01T00:00:00`).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  })

  const handleAdvance = async ({ copyForward }) => {
    setBusy(true)
    setMessage(null)
    try {
      markMonthClosed(budgetOwnerId, currentMonth, true)
      setCurrentMonth(nextMonth)
      await loadBudgets(nextMonth)
      let note = `Moved to ${nextLabel}.`
      if (copyForward) {
        // Start the next month from the default budget, not from this month's
        // adjustments. Categories already set next month keep their amounts.
        const result = await applyDefaultsToMonth({ onlyEmpty: true })
        if (result.success) {
          note = `Moved to ${nextLabel}, starting from your default budget.`
        } else {
          const copied = await copyFromLastMonth()
          if (!copied.success) throw new Error(copied.error || 'Copy failed')
          note = `Moved to ${nextLabel} and copied last month’s assigned amounts (no default budget yet).`
        }
      }
      setClosedTick((n) => n + 1)
      setMessage(note)
    } catch (err) {
      setMessage(err.message || 'Could not advance month')
    } finally {
      setBusy(false)
    }
  }

  const handleUnmark = () => {
    markMonthClosed(budgetOwnerId, currentMonth, false)
    setClosedTick((n) => n + 1)
  }

  return (
    <div className="card flex flex-col gap-space-sm p-4 sm:p-5">
      <div className="flex items-start justify-between gap-space-sm border-b border-border-hairline pb-1.5">
        <div>
          <div className="font-headline-sm font-semibold text-on-surface">Month close</div>
          <div className="text-label-sm text-on-surface-variant">
            {doneCount}/{checklist.length} checklist items ready
          </div>
        </div>
        {markedClosed ? (
          <span className="rounded-md border border-sage-accent/30 bg-sage-accent/10 px-2 py-0.5 text-label-sm font-semibold text-sage-accent">
            Closed
          </span>
        ) : (
          <span className="rounded-md border border-border-hairline bg-surface-container px-2 py-0.5 text-label-sm text-on-surface-variant">
            Open
          </span>
        )}
      </div>

      <ul className="flex flex-col gap-1.5">
        {checklist.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => item.href && navigate(item.href)}
              className="flex w-full items-start gap-space-sm rounded-lg px-1 py-1 text-left transition-colors hover:bg-surface-container"
            >
              <Icon
                name={item.done ? 'check_circle' : 'radio_button_unchecked'}
                className={`mt-0.5 text-[18px] ${
                  item.done ? 'text-status-success' : 'text-on-surface-variant'
                }`}
              />
              <span className="min-w-0 flex-1">
                <span className="block text-body-sm font-medium text-on-surface">
                  {item.label}
                </span>
                <span className="block text-label-sm text-on-surface-variant">{item.detail}</span>
              </span>
              {item.href && (
                <Icon name="chevron_right" className="mt-0.5 text-[16px] text-on-surface-variant" />
              )}
            </button>
          </li>
        ))}
      </ul>

      <div className="flex flex-col gap-1.5 pt-1">
        <button
          type="button"
          disabled={busy}
          onClick={() => handleAdvance({ copyForward: true })}
          className="flex w-full items-center justify-center gap-space-sm rounded-lg bg-primary px-space-md py-2 text-label-md font-semibold text-on-primary disabled:opacity-50"
        >
          <Icon name="content_copy" className="text-[16px]" />
          Close &amp; start {nextLabel} from defaults
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => handleAdvance({ copyForward: false })}
          className="flex w-full items-center justify-center gap-space-sm rounded-lg border border-border-hairline bg-surface-container px-space-md py-2 text-label-md font-semibold text-on-surface hover:bg-surface-container-high disabled:opacity-50"
        >
          <Icon name="arrow_forward" className="text-[16px]" />
          Advance to {nextLabel}
        </button>
        {!allDone && (
          <p className="text-label-sm text-on-surface-variant">
            You can advance anytime — unfinished items stay visible when you return.
          </p>
        )}
        {markedClosed && (
          <button
            type="button"
            onClick={handleUnmark}
            className="text-label-sm text-primary hover:underline"
          >
            Unmark this month as closed
          </button>
        )}
        {message && <p className="text-label-sm text-on-surface-variant">{message}</p>}
      </div>
    </div>
  )
}
