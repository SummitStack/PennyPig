import { useMemo, useState } from 'react'
import { useBudgetStore, useInitialBudgetLeft } from '../../store/budgetStore'
import { useTransactionStore } from '../../store/transactionStore'
import { openingFunds } from '../../lib/budgetMath'
import { currentMonthKey, earliestMonth, formatMonthLabel, money, todayLocal } from '../../lib/money'
import { startIsBeyondPlaid, startMonthChoices } from '../../lib/startDate'
import { ModalBackdrop, modalPanel } from '../ui/Modal'
import Icon from '../ui/Icon'
import { INITIAL_BUDGET, openingMonth } from '../../lib/txnKinds'

function firstOfMonth(month) {
  return new Date(`${month}-01T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

/**
 * Picks the start date: the 1st of a month. Transactions before it are left
 * out of the budget, reports, stats and register, and a bank linked later is
 * asked for history back to it.
 */
export function StartModal({ initial, onClose, onSaved, intro = null }) {
  const transactions = useTransactionStore((s) => s.transactions)
  const accounts = useTransactionStore((s) => s.accounts)
  const loadedFrom = useTransactionStore((s) => s.startMonth)
  const setBudgetStart = useBudgetStore((s) => s.setBudgetStart)
  const today = todayLocal()
  const options = useMemo(() => startMonthChoices(today, transactions), [today, transactions])
  const [month, setMonth] = useState(initial || options[0] || currentMonthKey())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  // Before the loaded start, the transactions needed for the opening figures
  // aren't loaded yet, so the preview waits until after saving.
  const canPreview = month !== 'all' && accounts.length > 0 && !(loadedFrom && month < loadedFrom)
  const funds = useMemo(
    () => (canPreview ? openingFunds({ accounts, transactions, month }) : null),
    [canPreview, accounts, transactions, month]
  )

  const save = async () => {
    setBusy(true)
    setError(null)
    const result = await setBudgetStart(month === 'all' ? null : month)
    setBusy(false)
    if (result?.success === false) setError(result.error || 'Could not save')
    else {
      onSaved?.(month === 'all' ? null : month)
      onClose()
    }
  }

  return (
    <ModalBackdrop onClose={onClose}>
      <div role="dialog" aria-labelledby="bs-title" className={`${modalPanel} max-w-md p-5`} data-testid="budget-start-modal">
        <div className="flex items-start justify-between gap-3">
          <h3 id="bs-title" className="font-display text-headline-sm text-on-surface">
            Start date
          </h3>
          <button type="button" className="btn btn-ghost h-8 w-8 p-0" aria-label="Close" onClick={onClose}>
            <Icon name="close" className="text-[18px]" />
          </button>
        </div>
        {intro && <p className="mt-1 text-body-sm text-on-surface">{intro}</p>}
        <p className="mt-1 text-body-sm text-on-surface-variant">
          PennyPig ignores everything before this date: it stays out of your budget, reports, stats and transaction list.
          What your budget accounts hold that day goes in your {INITIAL_BUDGET}, to assign before the first month.
        </p>

        <label htmlFor="bs-month" className="mt-4 block text-label-md font-medium text-on-surface">
          Start on
        </label>
        <select id="bs-month" className="field mt-1 w-full" value={month} onChange={(e) => setMonth(e.target.value)}>
          {options.map((m) => (
            <option key={m} value={m}>
              {firstOfMonth(m)}
            </option>
          ))}
          <option value="all">Everything (no start date)</option>
        </select>
        {(month === 'all' || startIsBeyondPlaid(month, today)) && (
          <p className="mt-2 text-label-md text-on-surface-variant" data-testid="budget-start-plaid-cap">
            Banks only send the last 2 years when you link them, so anything older comes from imports.
          </p>
        )}
        {!canPreview && month !== 'all' && loadedFrom && month < loadedFrom && (
          <p className="mt-2 text-label-md text-on-surface-variant">
            Transactions back to {firstOfMonth(month)} come back once you save.
          </p>
        )}

        {funds && (
          <dl className="mt-4 space-y-1.5 rounded-xl bg-surface-container p-3 text-body-sm" data-testid="budget-start-preview">
            <div className="flex justify-between">
              <dt className="text-on-surface-variant">Cash on {firstOfMonth(month)}</dt>
              <dd className="num text-on-surface">{money(funds.cash)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-on-surface-variant">Owed on cards</dt>
              <dd className="num text-on-surface">{funds.owed > 0 ? `-${money(funds.owed)}` : money(0)}</dd>
            </div>
            <div className="flex justify-between border-t border-border-hairline pt-1.5 font-semibold">
              <dt className="text-on-surface">To assign</dt>
              <dd className={`num ${funds.total < 0 ? 'text-status-error' : 'text-primary'}`}>{money(funds.total)}</dd>
            </div>
          </dl>
        )}
        {funds && funds.total < 0 && (
          <p className="mt-2 text-label-md text-on-surface-variant">
            Your cards owe more than your cash holds, so you start below zero until income comes in.
          </p>
        )}

        {error && (
          <p role="alert" className="mt-3 text-label-md text-status-error">
            {error}
          </p>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={save} disabled={busy} data-testid="budget-start-save">
            Save
          </button>
        </div>
      </div>
    </ModalBackdrop>
  )
}

/**
 * Lets the user pick the month their budget starts. Without one, every month
 * back to the oldest imported transaction counts, and months nobody budgeted
 * show up as overspending that eats Ready to Assign.
 */
export default function BudgetStartPanel({ onGoToMonth = null }) {
  const startMonth = useBudgetStore((s) => s.budgetStartMonth)
  const viewing = useBudgetStore((s) => s.currentMonth)
  const transactions = useTransactionStore((s) => s.transactions)
  const [open, setOpen] = useState(false)
  const thisMonth = currentMonthKey()
  const hasOldHistory = transactions.length > 0 && earliestMonth(transactions) < thisMonth

  const monthZero = startMonth ? openingMonth(startMonth) : null
  const initialLeft = useInitialBudgetLeft()
  const hasInitialLeft = initialLeft !== null && initialLeft > 0.005
  let body = null
  let jump = null
  if (startMonth && viewing === monthZero) {
    body = (
      <p className="text-body-sm text-on-surface-variant">
        Only the money your accounts already held on {firstOfMonth(startMonth)}. What you assign here is each
        category&rsquo;s Available going into {formatMonthLabel(startMonth)}. It isn&rsquo;t income or spending, and it
        doesn&rsquo;t change your default budget.
      </p>
    )
    jump = { month: startMonth, label: `Go to ${formatMonthLabel(startMonth)}` }
  } else if (startMonth && viewing < startMonth) {
    body = (
      <p className="text-body-sm text-on-surface-variant">
        This month is before your start date, {firstOfMonth(startMonth)}, so nothing here counts.
      </p>
    )
  } else if (startMonth && viewing === startMonth && hasInitialLeft) {
    body = (
      <p className="text-body-sm text-on-surface" data-testid="initial-budget-left">
        {money(initialLeft)} you already had on {firstOfMonth(startMonth)} is still unassigned. Give it a job in your{' '}
        {INITIAL_BUDGET} or here.
      </p>
    )
    jump = { month: monthZero, label: INITIAL_BUDGET }
  } else if (startMonth) {
    body = (
      <p className="text-body-sm text-on-surface-variant">
        Starts {firstOfMonth(startMonth)}. Older transactions are ignored, and what your accounts held then is in your{' '}
        {INITIAL_BUDGET}.
      </p>
    )
    jump = { month: monthZero, label: INITIAL_BUDGET }
  } else if (hasOldHistory) {
    body = (
      <p className="text-body-sm text-on-surface">
        Months you never budgeted count as overspending and hold Ready to assign down. Start from{' '}
        {formatMonthLabel(thisMonth)} to budget what your accounts hold now.
      </p>
    )
  }
  if (!body) return null

  return (
    <div
      className={`mb-4 flex flex-col gap-3 rounded-xl px-4 py-2.5 ring-1 sm:flex-row sm:items-center sm:justify-between ${
        startMonth ? 'bg-surface-base ring-border-hairline' : 'bg-status-warning/[0.06] ring-status-warning/25'
      }`}
      data-testid="budget-start-panel"
    >
      <div className="flex items-start gap-2">
        <Icon name="flag" className="mt-0.5 text-[18px] text-on-surface-variant" />
        {body}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {jump && onGoToMonth && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onGoToMonth(jump.month)}
            data-testid="budget-start-jump"
          >
            {jump.label}
          </button>
        )}
        <button
          type="button"
          className={`btn btn-sm ${startMonth ? 'btn-ghost' : 'btn-primary'}`}
          onClick={() => setOpen(true)}
          data-testid="budget-start-open"
        >
          {startMonth ? 'Change' : 'Pick a start date'}
        </button>
      </div>
      {open && (
        <StartModal
          initial={startMonth || thisMonth}
          onClose={() => setOpen(false)}
          // A new start date opens its Initial budget, where the money you already had gets assigned.
          onSaved={(month) => month && onGoToMonth?.(openingMonth(month))}
        />
      )}
    </div>
  )
}
