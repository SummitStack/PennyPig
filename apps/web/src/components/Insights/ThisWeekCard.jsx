import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../ui/Icon'
import { useTransactionStore } from '../../store/transactionStore'
import { reviewQueue } from '../../lib/weeklyReview'
import { todayLocal } from '../../lib/money'
import { useInsightData } from './useInsights'
import { useRecurringSuggestions } from './RecurringSuggestions'

/** Two small to-dos: the weekly review and recurring charges spotted. */
export default function ThisWeekCard() {
  const transactions = useTransactionStore((s) => s.transactions)
  const { prefs } = useInsightData()
  const review = prefs.prefs.review || {}
  const suggestions = useRecurringSuggestions()
  const toReview = useMemo(
    () =>
      reviewQueue({
        transactions,
        reviewedThrough: review.reviewedThrough,
        reviewedIds: review.reviewedIds,
        today: todayLocal(),
      }).length,
    [transactions, review.reviewedThrough, review.reviewedIds]
  )

  const rows = [
    {
      to: '/review',
      icon: 'inbox',
      title: 'Weekly review',
      text: toReview ? `${toReview} transaction${toReview === 1 ? '' : 's'} to check` : 'All caught up',
      testid: 'nudge-review',
    },
    suggestions.length > 0 && {
      to: '/calendar',
      icon: 'auto_awesome',
      title: 'Looks recurring',
      text: `${suggestions.length} repeating charge${suggestions.length === 1 ? '' : 's'} to add`,
      testid: 'nudge-recurring',
    },
  ].filter(Boolean)

  return (
    <section className="card p-5 sm:p-6" data-testid="this-week">
      <h2 className="font-display text-headline-sm text-on-surface">This week</h2>
      <ul className="mt-2 divide-y divide-border-hairline">
        {rows.map((r) => (
          <li key={r.to}>
            <Link to={r.to} className="group flex items-center gap-3 py-2.5" data-testid={r.testid}>
              <Icon name={r.icon} className="text-[18px] text-on-surface-variant" />
              <span className="min-w-0 flex-1">
                <span className="block text-body-sm font-medium text-on-surface">{r.title}</span>
                <span className="block text-label-md text-on-surface-variant">{r.text}</span>
              </span>
              <Icon name="chevron_right" className="text-[16px] text-on-surface-variant group-hover:text-on-surface" />
            </Link>
          </li>
        ))}
        <li>
          <Link to="/calendar" className="group flex items-center gap-3 py-2.5" data-testid="nudge-calendar">
            <Icon name="calendar_month" className="text-[18px] text-on-surface-variant" />
            <span className="min-w-0 flex-1">
              <span className="block text-body-sm font-medium text-on-surface">Bills &amp; cash flow</span>
              <span className="block text-label-md text-on-surface-variant">Calendar and 5-week forecast</span>
            </span>
            <Icon name="chevron_right" className="text-[16px] text-on-surface-variant group-hover:text-on-surface" />
          </Link>
        </li>
      </ul>
    </section>
  )
}
