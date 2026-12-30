import { useMemo } from 'react'
import { useBudgetStore } from '../../store/budgetStore'
import { useTransactionStore } from '../../store/transactionStore'
import { openingFunds } from '../../lib/budgetMath'
import { formatMonthLabel, money } from '../../lib/money'
import Amount from '../ui/Amount'

function firstOfMonth(month) {
  return new Date(`${month}-01T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

/**
 * Initial budget side panel: what each budget account held on the start
 * date. That total is the first money to assign, and none of it counts as
 * income or spending.
 */
export default function StartingBalancesPanel({ onContinue }) {
  const startMonth = useBudgetStore((s) => s.budgetStartMonth)
  const setEditingDefaults = useBudgetStore((s) => s.setEditingDefaults)
  const accounts = useTransactionStore((s) => s.accounts)
  const transactions = useTransactionStore((s) => s.transactions)
  const funds = useMemo(
    () => (startMonth ? openingFunds({ accounts, transactions, month: startMonth }) : null),
    [startMonth, accounts, transactions]
  )
  if (!funds) return null
  const rows = accounts.filter((a) => funds.byAccount[a.id] !== undefined)

  return (
    <section className="card p-4" data-testid="starting-balances-panel">
      <h2 className="font-display text-headline-sm text-on-surface">Money you already had</h2>
      <p className="mt-1 text-body-sm text-on-surface-variant">
        What your budget accounts held on {firstOfMonth(startMonth)}. Assign it to categories here, savings goals
        first. It carries into {formatMonthLabel(startMonth)} as Available.
      </p>
      <dl className="mt-3 flex flex-col">
        {rows.map((a) => (
          <div key={a.id} className="flex items-center justify-between gap-3 border-b border-border-hairline py-1.5 text-body-sm">
            <dt className="truncate text-on-surface">{a.name}</dt>
            <dd>
              <Amount value={money(funds.byAccount[a.id])} className="text-body-sm text-on-surface" />
            </dd>
          </div>
        ))}
        <div className="flex items-center justify-between gap-3 pt-2 text-body-sm font-semibold">
          <dt className="text-on-surface">To assign</dt>
          <dd>
            <Amount
              value={money(funds.total)}
              className={`text-body-sm font-semibold ${funds.total < 0 ? 'text-status-error' : 'text-primary'}`}
            />
          </dd>
        </div>
      </dl>
      <button
        type="button"
        className="btn btn-primary btn-sm mt-3 w-full"
        onClick={() => setEditingDefaults(true)}
        data-testid="starting-balances-defaults"
      >
        Next: set your default budget
      </button>
      {onContinue && (
        <button type="button" className="btn btn-secondary btn-sm mt-2 w-full" onClick={onContinue} data-testid="starting-balances-continue">
          Go to {formatMonthLabel(startMonth)}
        </button>
      )}
    </section>
  )
}
