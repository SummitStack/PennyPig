import { useNavigate } from 'react-router-dom'
import Amount from '../ui/Amount'
import Icon from '../ui/Icon'
import { money } from '../../lib/money'
import { useSafeToSpend } from './useInsights'
import { formatShortDate } from '../Transactions/RecurringPanel'

/**
 * The one number newer budget apps lead with: what you can spend today
 * without touching rent or the bills still due this month. It comes straight
 * from the budget, so it only counts money you've already assigned.
 */
export default function SafeToSpendCard({ compact = false }) {
  const navigate = useNavigate()
  const s = useSafeToSpend()
  const nextBill = s.bills[0]

  if (compact) {
    return (
      <section className="card p-4" data-testid="safe-to-spend-compact">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-headline-sm text-on-surface">Safe to spend</h2>
          <Amount value={money(s.total)} className="text-body-md font-semibold text-on-surface" />
        </div>
        <p className="mt-1 text-label-md text-on-surface-variant">
          {s.daysLeft === 1 ? 'Last day of the month' : `${money(s.perDay)} a day for ${s.daysLeft} days`}
          {s.reserved > 0 ? `, after ${money(s.reserved)} held for bills` : ''}.
        </p>
      </section>
    )
  }

  return (
    <section className="card p-5 sm:p-6" data-testid="safe-to-spend">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-body-sm text-on-surface-variant">
            <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true" />
            Safe to spend this month
          </div>
          <Amount
            value={money(s.total)}
            className="mt-1.5 block text-[32px] font-medium leading-9 tracking-[-0.03em] text-on-surface"
          />
          <p className="mt-1 text-body-sm text-on-surface-variant">
            {s.daysLeft === 1 ? (
              'Today is the last day of the month.'
            ) : (
              <>
                About <span className="num font-medium text-on-surface">{money(s.perDay)}</span> a day for the next{' '}
                {s.daysLeft} days.
              </>
            )}
          </p>
        </div>
        <button type="button" onClick={() => navigate('/calendar')} className="btn btn-ghost btn-sm">
          Bills
          <Icon name="chevron_right" className="text-[16px]" />
        </button>
      </div>
      <ul className="mt-4 flex flex-col gap-1.5 text-label-md text-on-surface-variant">
        <li className="flex items-center gap-2">
          <Icon name="lock" className="text-[14px]" />
          {s.reserved > 0
            ? `${money(s.reserved)} held back for ${s.bills.length} bill${s.bills.length === 1 ? '' : 's'} still due`
            : 'No bills left to hold back this month'}
          {nextBill ? ` · next: ${nextBill.payee} ${formatShortDate(nextBill.date)}` : ''}
        </li>
        <li className="flex items-center gap-2">
          <Icon name="savings" className="text-[14px]" />
          Savings goals and card payments aren't counted.
        </li>
        {s.uncovered.length > 0 && (
          <li className="flex items-center gap-2 text-status-error" data-testid="safe-uncovered">
            <Icon name="error" className="text-[14px]" />
            {s.nameOf(s.uncovered[0].categoryId)} is {money(s.uncovered[0].short)} short for a bill due this month.
          </li>
        )}
      </ul>
    </section>
  )
}
