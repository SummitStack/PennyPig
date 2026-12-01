import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../ui/Icon'
import Amount from '../ui/Amount'
import MiniBars from './MiniBars'
import { formatMonthLabel, money } from '../../lib/money'
import { suggestExperienceCategoryIds } from '../../lib/experiences'
import { useTransactionStore } from '../../store/transactionStore'
import { useExperiences } from './useLifeStats'

function sinceLine(days) {
  if (days == null) return null
  if (days === 0) return 'Your last one was today.'
  if (days === 1) return 'Your last one was yesterday.'
  return `Your last one was ${days} days ago.`
}

/** First run: tap the categories that count as experiences. */
function PickCategories({ onSave }) {
  const categories = useTransactionStore((s) => s.categories)
  const suggested = useMemo(() => suggestExperienceCategoryIds(categories), [categories])
  const [picked, setPicked] = useState(suggested)
  const options = categories.filter((c) => suggested.includes(c.id))
  return (
    <div className="mt-2" data-testid="experience-setup">
      <p className="text-body-sm text-on-surface-variant">
        Mark what counts as living: trips, concerts, a climbing day, dinner with friends. Then see how much of your money goes there.
      </p>
      {options.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {options.map((c) => {
            const on = picked.includes(c.id)
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={on}
                onClick={() => setPicked(on ? picked.filter((id) => id !== c.id) : [...picked, c.id])}
                className={`rounded-full border px-2.5 py-1 text-label-md transition-colors ${
                  on ? 'border-primary/40 bg-primary/10 text-primary' : 'border-border-hairline text-on-surface-variant'
                }`}
              >
                {c.emoji ? `${c.emoji} ` : ''}
                {c.name}
              </button>
            )
          })}
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {options.length > 0 && (
          <button type="button" className="btn btn-primary btn-sm" disabled={picked.length === 0} onClick={() => onSave(picked)}>
            Count these
          </button>
        )}
        <Link to="/settings#experiences" className="text-label-md text-primary">
          Pick other categories
        </Link>
      </div>
      <p className="mt-2 text-label-md text-on-surface-variant">
        You can also mark single transactions with the mountain on the Transactions page.
      </p>
    </div>
  )
}

/** Life well spent: money that went to experiences, and how long since the last one. */
export default function ExperiencesCard() {
  const e = useExperiences()
  const marked = e.prefs.experienceCategoryIds.length > 0 || Object.values(e.prefs.experienceTxns).some(Boolean)
  const pct = Math.round(e.share * 100)

  return (
    <section className="card p-4 sm:p-5" data-testid="experiences">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-display text-headline-sm text-on-surface">
          <Icon name="landscape" className="text-[18px] text-on-surface-variant" />
          Life well spent
        </h2>
        {marked && (
          <Link to="/settings#experiences" className="text-label-md text-primary">
            What counts
          </Link>
        )}
      </div>

      {!e.prefs.loaded ? null : !marked ? (
        <PickCategories onSave={(ids) => e.prefs.save({ experienceCategoryIds: ids })} />
      ) : (
        <>
          <div className="mt-1.5 flex items-baseline gap-2">
            <Amount
              value={money(e.thisMonth, { cents: false })}
              cents={false}
              className="block text-[28px] font-medium leading-8 tracking-[-0.02em] text-on-surface"
            />
            <span className="text-body-sm text-on-surface-variant">on experiences this month</span>
          </div>
          <p className="mt-0.5 text-body-sm text-on-surface-variant" data-testid="experience-share">
            {e.count > 0
              ? `${pct}% of your spending, across ${e.count} experience${e.count === 1 ? '' : 's'}.`
              : 'Nothing yet this month.'}{' '}
            {sinceLine(e.daysSinceLast)}
          </p>
          <div className="mt-3">
            <MiniBars
              points={e.trend}
              value={(p) => p.amount}
              label={(p) => formatMonthLabel(p.month, { month: 'short', year: 'numeric' })}
              testid="experience-trend"
            />
            <div className="mt-1 flex justify-between text-label-sm text-on-surface-variant">
              <span>{formatMonthLabel(e.trend[0].month, { month: 'short', year: 'numeric' })}</span>
              <span>
                {e.monthlyAverage != null ? `Average ${money(e.monthlyAverage, { cents: false })}/mo` : ''}
              </span>
            </div>
          </div>
          {e.recent.length > 0 && (
            <ul className="mt-3 border-t border-border-hairline pt-2">
              {e.recent.slice(0, 3).map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-2 py-1 text-body-sm">
                  <span className="truncate text-on-surface">{t.payee}</span>
                  <span className="num shrink-0 text-on-surface-variant">{money(t.amount, { cents: false })}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  )
}
