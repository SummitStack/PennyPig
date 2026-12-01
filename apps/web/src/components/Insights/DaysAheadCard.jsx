import Icon from '../ui/Icon'
import MiniBars from './MiniBars'
import { daysAheadNote } from '../../lib/daysAhead'
import { formatMonthLabel } from '../../lib/money'
import { useDaysAhead } from './useLifeStats'

/**
 * Days ahead (YNAB's Age of Money): how many days old the money you spend
 * is. 30 or more means this month runs on last month's income.
 */
export default function DaysAheadCard() {
  const r = useDaysAhead()
  return (
    <section className="card p-4 sm:p-5" data-testid="days-ahead">
      <h2 className="flex items-center gap-2 font-display text-headline-sm text-on-surface">
        <Icon name="hourglass" className="text-[18px] text-on-surface-variant" />
        Days ahead
      </h2>
      {!r ? (
        <p className="mt-2 text-body-sm text-on-surface-variant">
          Not enough history yet. Once money has come in and gone out, this shows how many days old the money you spend is.
        </p>
      ) : (
        <>
          <p className="mt-1.5 flex items-baseline gap-1.5">
            <span className="num text-[28px] font-medium leading-8 tracking-[-0.02em] text-on-surface" data-testid="days-ahead-value">
              {r.days}
            </span>
            <span className="text-body-sm text-on-surface-variant">day{r.days === 1 ? '' : 's'}</span>
          </p>
          <p className="mt-0.5 text-body-sm text-on-surface-variant">
            The money you spend now came in about {r.days} day{r.days === 1 ? '' : 's'} ago. {daysAheadNote(r.days)}
          </p>
          {r.trend.length > 1 && (
            <div className="mt-3">
              <MiniBars points={r.trend} value={(p) => p.days} label={(p) => formatMonthLabel(p.month, { month: 'short' })} />
              <div className="mt-1 flex justify-between text-label-sm text-on-surface-variant">
                <span>{formatMonthLabel(r.trend[0].month, { month: 'short' })}</span>
                <span>Now</span>
              </div>
            </div>
          )}
          {r.early && (
            <p className="mt-2 text-label-md text-on-surface-variant" data-testid="days-ahead-early">
              Early estimate: there isn’t much history yet, so this will settle over the next few months.
            </p>
          )}
        </>
      )}
    </section>
  )
}
