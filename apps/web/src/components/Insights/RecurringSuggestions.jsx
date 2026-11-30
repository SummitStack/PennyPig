import { useMemo, useState } from 'react'
import Icon from '../ui/Icon'
import Amount from '../ui/Amount'
import { useTransactionStore } from '../../store/transactionStore'
import { usePrefsStore } from '../../store/prefsStore'
import { detectRecurring, yearlyCost } from '../../lib/recurringDetect'
import { money, todayLocal } from '../../lib/money'
import { formatShortDate } from '../Transactions/RecurringPanel'
import { FREQUENCIES } from '../../lib/recurring'
import { useInsightData } from './useInsights'

const freqLabel = (f) => FREQUENCIES.find((x) => x.value === f)?.label || f

/** Suggestions found in past transactions, not yet set up or dismissed. */
export function useRecurringSuggestions() {
  const transactions = useTransactionStore((s) => s.transactions)
  const { recurring, prefs } = useInsightData()
  const dismissed = prefs.prefs.recurringDismissed || []
  return useMemo(() => {
    const today = todayLocal()
    return detectRecurring({ transactions, existing: recurring.items, today }).filter(
      (s) => !dismissed.includes(s.key)
    )
  }, [transactions, recurring.items, dismissed])
}

/**
 * "Looks recurring": bills, subscriptions and paychecks spotted in past
 * transactions, each added as a recurring item in one tap.
 */
export default function RecurringSuggestions({ limit = 6, compact = false }) {
  const suggestions = useRecurringSuggestions()
  const categories = useTransactionStore((s) => s.categories)
  const { recurring, prefs } = useInsightData()
  const [busyKey, setBusyKey] = useState(null)
  const [error, setError] = useState(null)

  if (suggestions.length === 0) return null
  const shown = suggestions.slice(0, limit)
  const nameOf = (id) => categories.find((c) => c.id === id)?.name

  const add = async (s) => {
    setBusyKey(s.key)
    setError(null)
    const result = await recurring.create({
      accountId: s.accountId,
      payee: s.payee,
      amount: s.amount,
      inflow: s.inflow,
      categoryId: s.categoryId,
      memo: '',
      frequency: s.frequency,
      nextDate: s.nextDate,
    })
    setBusyKey(null)
    if (!result?.success) setError(result?.error || 'Could not add it')
  }
  const dismiss = (s) =>
    prefs.save({ recurringDismissed: [...(prefs.prefs.recurringDismissed || []), s.key].slice(-200) })

  return (
    <section className="card p-4" data-testid="recurring-suggestions">
      <h2 className="flex items-center gap-2 font-display text-headline-sm text-on-surface">
        <Icon name="auto_awesome" className="text-[18px] text-primary" />
        Looks recurring
      </h2>
      <p className="mt-1 text-label-md text-on-surface-variant">
        {suggestions.length} repeating {suggestions.length === 1 ? 'charge' : 'charges'} found in your history. Add them
        so they show on the calendar and safe to spend holds money back for them.
      </p>
      <ul className="mt-3 divide-y divide-border-hairline">
        {shown.map((s) => (
          <li key={s.key} className="flex items-center gap-3 py-2" data-testid="recurring-suggestion">
            <div className="min-w-0 flex-1">
              <p className="truncate text-body-sm font-medium text-on-surface">{s.payee}</p>
              <p className="truncate text-label-md text-on-surface-variant">
                {freqLabel(s.frequency)} · next {formatShortDate(s.nextDate)}
                {!compact && nameOf(s.categoryId) ? ` · ${nameOf(s.categoryId)}` : ''}
                {!s.inflow && s.frequency !== 'yearly' ? ` · ${money(yearlyCost(s), { cents: false })}/yr` : ''}
              </p>
            </div>
            <span className={`num text-body-sm ${s.inflow ? 'text-primary' : 'text-on-surface'}`}>
              {s.varies ? '~' : ''}
              {s.inflow ? '+' : ''}
              <Amount value={money(s.amount)} />
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={busyKey === s.key}
              onClick={() => add(s)}
            >
              Add
            </button>
            <button
              type="button"
              className="btn btn-ghost h-8 w-8 p-0 text-on-surface-variant"
              onClick={() => dismiss(s)}
              aria-label={`Not recurring: ${s.payee}`}
              title="Not recurring"
            >
              <Icon name="close" className="text-[16px]" />
            </button>
          </li>
        ))}
      </ul>
      {suggestions.length > shown.length && (
        <p className="mt-1 text-label-md text-on-surface-variant">and {suggestions.length - shown.length} more</p>
      )}
      {error && <p className="mt-2 text-label-md text-status-error">{error}</p>}
    </section>
  )
}
