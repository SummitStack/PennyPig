import { useMemo } from 'react'
import { useBudgetStore } from '../../store/budgetStore'
import { useTransactionStore } from '../../store/transactionStore'
import { getLeafCategories } from '../../lib/categories'
import { formatMonthLabel, money } from '../../lib/money'
import Amount from '../ui/Amount'

/**
 * Side panel on the Default budget page: what the plan adds up to, and the
 * way back to the month.
 */
export function useDefaultTotals() {
  const defaults = useBudgetStore((s) => s.defaults)
  const categories = useTransactionStore((s) => s.categories)
  return useMemo(() => {
    const sum = (type) =>
      getLeafCategories(categories, type).reduce((total, c) => total + Number(defaults[c.id] || 0), 0)
    const income = sum('income')
    const assigned = sum('expense')
    return { income, assigned, left: Math.round((income - assigned) * 100) / 100 }
  }, [defaults, categories])
}

export default function DefaultBudgetPanel() {
  const setEditingDefaults = useBudgetStore((s) => s.setEditingDefaults)
  const currentMonth = useBudgetStore((s) => s.currentMonth)
  const startMonth = useBudgetStore((s) => s.budgetStartMonth)
  const { income, assigned, left } = useDefaultTotals()
  // Opened from the Initial budget, Done carries on into the first month.
  const nextMonth = startMonth && currentMonth < startMonth ? startMonth : currentMonth

  return (
    <section className="card p-4" data-testid="default-budget-panel">
      <h2 className="font-display text-headline-sm text-on-surface">How it works</h2>
      <ol className="mt-1 flex list-decimal flex-col gap-1 pl-5 text-body-sm text-on-surface-variant">
        <li>The Initial budget gives the money you already had a job.</li>
        <li>Every month starts with these amounts as Assigned, the first month too.</li>
        <li>As the month happens, adjust Assigned until every dollar has a job. Those changes stay in that month.</li>
      </ol>
      <dl className="mt-3 flex flex-col text-body-sm">
        <div className="flex items-center justify-between border-b border-border-hairline py-1.5">
          <dt className="text-on-surface">Expected income</dt>
          <dd><Amount value={money(income)} className="text-body-sm text-on-surface" /></dd>
        </div>
        <div className="flex items-center justify-between border-b border-border-hairline py-1.5">
          <dt className="text-on-surface">Planned spending and saving</dt>
          <dd><Amount value={money(assigned)} className="text-body-sm text-on-surface" /></dd>
        </div>
        <div className="flex items-center justify-between pt-2 font-semibold">
          <dt className="text-on-surface">Left to plan</dt>
          <dd>
            <Amount
              value={money(left)}
              className={`text-body-sm font-semibold ${left < 0 ? 'text-status-error' : 'text-primary'}`}
            />
          </dd>
        </div>
      </dl>
      <button
        type="button"
        className="btn btn-primary btn-sm mt-3 w-full"
        onClick={() => setEditingDefaults(false)}
        data-testid="default-budget-done"
      >
        Done, go to {formatMonthLabel(nextMonth)}
      </button>
    </section>
  )
}
