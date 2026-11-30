import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../ui/Icon'
import Amount from '../ui/Amount'
import { useBudgetStore } from '../../store/budgetStore'
import { useTransactionStore } from '../../store/transactionStore'
import { projectGoal } from '../../lib/goalProjection'
import { formatMonthLabel, money } from '../../lib/money'

const short = (m) => (m ? formatMonthLabel(m, { month: 'short', year: 'numeric' }) : '')

/** One line on when a goal finishes at the pace you've been saving. */
export function goalLine(p) {
  if (!p) return ''
  if (p.status === 'done') return 'Fully funded'
  if (p.status === 'no_pace') return `Nothing assigned lately, so no finish date yet`
  const at = `Done ${short(p.finishMonth)} at ${money(p.pace, { cents: false })}/mo`
  if (p.status === 'behind') return `${at}, after its ${short(p.dueMonth)} date`
  return at
}

/** The projection for one category, live from the budget store. */
export function useGoalProjection(categoryId, target) {
  const budgets = useBudgetStore((s) => s.budgets)
  const month = useBudgetStore((s) => s.currentMonth)
  return useMemo(() => {
    if (!categoryId || !target) return null
    const available = useBudgetStore.getState().getAvailableFor(categoryId, month)
    return projectGoal({ target, available, budgetsByMonth: budgets, categoryId, month })
  }, [categoryId, target, budgets, month])
}

/** Dashboard card: every dated goal with its progress and finish month. */
export default function GoalsCard() {
  const targets = useBudgetStore((s) => s.targets)
  const budgets = useBudgetStore((s) => s.budgets)
  const month = useBudgetStore((s) => s.currentMonth)
  const categories = useTransactionStore((s) => s.categories)

  const goals = useMemo(() => {
    const get = useBudgetStore.getState().getAvailableFor
    return Object.entries(targets || {})
      .map(([id, target]) => {
        const cat = categories.find((c) => c.id === id)
        if (!cat) return null
        const p = projectGoal({ target, available: get(id, month), budgetsByMonth: budgets, categoryId: id, month })
        return p ? { id, cat, p } : null
      })
      .filter(Boolean)
      .sort((a, b) => (a.p.status === 'behind' ? -1 : 0) - (b.p.status === 'behind' ? -1 : 0) || b.p.pct - a.p.pct)
  }, [targets, budgets, month, categories])

  if (goals.length === 0) return null

  return (
    <section className="card p-4" data-testid="goals-card">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 font-display text-headline-sm text-on-surface">
          <Icon name="target" className="text-[18px] text-on-surface-variant" />
          Goals
        </h2>
        <Link to="/budgets" className="text-label-md text-primary">
          Budget
        </Link>
      </div>
      <ul className="mt-3 flex flex-col gap-3">
        {goals.slice(0, 5).map(({ id, cat, p }) => (
          <li key={id} data-testid="goal-row">
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate text-body-sm font-medium text-on-surface">
                {cat.emoji ? `${cat.emoji} ` : ''}
                {cat.name}
              </span>
              <span className="num shrink-0 text-label-md text-on-surface-variant">
                <Amount value={money(p.saved, { cents: false })} cents={false} /> of{' '}
                <Amount value={money(p.goal, { cents: false })} cents={false} />
              </span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-container">
              <div
                className={`h-full rounded-full ${p.status === 'behind' ? 'bg-status-warning' : 'bg-primary'}`}
                style={{ width: `${p.pct}%` }}
              />
            </div>
            <p className={`mt-1 text-label-md ${p.status === 'behind' ? 'text-status-warning' : 'text-on-surface-variant'}`}>
              {goalLine(p)}
            </p>
          </li>
        ))}
      </ul>
    </section>
  )
}
