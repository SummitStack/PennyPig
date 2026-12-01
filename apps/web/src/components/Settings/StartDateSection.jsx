import { useState } from 'react'
import { useBudgetStore } from '../../store/budgetStore'
import { StartModal } from '../Budget/BudgetStartPanel'
import { currentMonthKey } from '../../lib/money'
import { startDateOf } from '../../lib/startDate'
import Icon from '../ui/Icon'

function longDate(month) {
  return new Date(`${startDateOf(month)}T12:00:00`).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  })
}

/** Settings card for the start date: PennyPig ignores everything before it. */
export default function StartDateSection() {
  const startMonth = useBudgetStore((s) => s.budgetStartMonth)
  const [open, setOpen] = useState(false)
  return (
    <section className="card p-5 sm:p-6" data-testid="start-date-settings">
      <div className="mb-3 flex items-center gap-2.5">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-container text-on-surface-variant">
          <Icon name="flag" className="text-[18px]" />
        </span>
        <h2 className="font-display text-headline-sm text-on-surface">Start date</h2>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-body-sm text-on-surface-variant">
          {startMonth ? (
            <>
              <span className="font-semibold text-on-surface">{longDate(startMonth)}.</span> Everything before it is
              left out of your budget, reports, stats and transaction list. Banks you link from now on send history
              back to this date.
            </>
          ) : (
            'None set, so PennyPig uses all the history it has.'
          )}
        </p>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(true)} data-testid="start-date-change">
          {startMonth ? 'Change' : 'Pick a date'}
        </button>
      </div>
      {open && <StartModal initial={startMonth || currentMonthKey()} onClose={() => setOpen(false)} />}
    </section>
  )
}
