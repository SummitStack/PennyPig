import { useMemo, useState } from 'react'
import MainLayout from '../components/Layout/MainLayout'
import Icon from '../components/ui/Icon'
import Amount from '../components/ui/Amount'
import { useTransactionStore } from '../store/transactionStore'
import { usePrefsStore } from '../store/prefsStore'
import { useInsightData } from '../components/Insights/useInsights'
import { getLeafCategories } from '../lib/categories'
import { reviewQueue, weekRecap } from '../lib/weeklyReview'
import { money, todayLocal } from '../lib/money'
import { formatShortDate } from '../components/Transactions/RecurringPanel'

const PAGE = 25

function dayKey(date) {
  return todayLocal(date instanceof Date ? date : new Date(date))
}

function Recap({ recap, nameOf }) {
  const up = recap.change > 0
  return (
    <section className="card p-4" data-testid="week-recap">
      <p className="text-label-md text-on-surface-variant">
        {formatShortDate(recap.from)} to {formatShortDate(recap.to)}
      </p>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-3">
        <p className="num font-display text-headline-lg text-on-surface">
          <Amount value={money(recap.total)} />
        </p>
        <p className={`text-body-sm ${up ? 'text-status-warning' : 'text-primary'}`}>
          {recap.previous === 0 && recap.total === 0
            ? 'No spending either week'
            : `${up ? 'Up' : 'Down'} ${money(Math.abs(recap.change))} on the week before`}
        </p>
      </div>
      <p className="text-body-sm text-on-surface-variant">
        spent across {recap.count} {recap.count === 1 ? 'purchase' : 'purchases'} this week
      </p>
      {recap.top.length > 0 && (
        <ul className="mt-3 flex flex-col gap-1">
          {recap.top.map((t) => (
            <li key={t.categoryId} className="flex justify-between text-body-sm">
              <span className="truncate text-on-surface">{nameOf(t.categoryId)}</span>
              <Amount value={money(t.amount)} className="num text-on-surface" />
            </li>
          ))}
        </ul>
      )}
      {recap.biggest && (
        <p className="mt-2 text-label-md text-on-surface-variant">
          Biggest: {recap.biggest.payee}, <Amount value={money(recap.biggest.amount)} /> on{' '}
          {formatShortDate(recap.biggest.date)}
        </p>
      )}
    </section>
  )
}

/**
 * Weekly review: the week's recap, then every new transaction in a short
 * queue to confirm or recategorize. "Done" moves the review point to today.
 */
export default function Review() {
  const transactions = useTransactionStore((s) => s.transactions)
  const categories = useTransactionStore((s) => s.categories)
  const categorize = useTransactionStore((s) => s.categorizeTransaction)
  const { prefs } = useInsightData()
  const review = prefs.prefs.review || {}
  const save = usePrefsStore((s) => s.save)
  const today = todayLocal()
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)

  const leaves = useMemo(
    () => [...getLeafCategories(categories, 'expense'), ...getLeafCategories(categories, 'income')],
    [categories]
  )
  const nameOf = (id) => {
    if (id === 'uncategorized') return 'Uncategorized'
    const c = categories.find((x) => x.id === id)
    return c ? `${c.emoji ? `${c.emoji} ` : ''}${c.name}` : 'Uncategorized'
  }
  const recap = useMemo(() => weekRecap({ transactions, categories, today }), [transactions, categories, today])
  const queue = useMemo(
    () =>
      reviewQueue({
        transactions,
        reviewedThrough: review.reviewedThrough,
        reviewedIds: review.reviewedIds,
        today,
      }),
    [transactions, review.reviewedThrough, review.reviewedIds, today]
  )
  const shown = queue.slice(0, PAGE)

  const markReviewed = (ids) =>
    save({ review: { ...review, reviewedIds: [...(review.reviewedIds || []), ...ids].slice(-500) } })

  const confirm = async (t) => {
    setBusy(t.id)
    await markReviewed([t.id])
    setBusy(null)
  }
  const recategorize = async (t, categoryId) => {
    if (!categoryId) return
    setBusy(t.id)
    setError(null)
    const result = await categorize(t.id, categoryId)
    if (!result.success) setError(result.error || 'Could not change the category')
    else await markReviewed([t.id])
    setBusy(null)
  }
  const finish = () => save({ review: { reviewedThrough: today, reviewedIds: [], lastReviewed: today } })
  const uncategorized = queue.filter((t) => !t.categoryId && !t.isSplit).length

  return (
    <MainLayout>
      <div className="flex flex-col gap-space-md">
        <header className="flex flex-wrap items-end justify-between gap-space-sm">
          <div>
            <p className="eyebrow">Weekly review</p>
            <h1 className="mt-0.5 font-display text-headline-lg text-on-surface">Your week in money</h1>
            <p className="text-body-sm text-on-surface-variant">
              {review.lastReviewed ? `Last review ${formatShortDate(review.lastReviewed)}. ` : ''}A few minutes a week keeps
              the budget true.
            </p>
          </div>
          {queue.length > 0 && (
            <button type="button" className="btn btn-primary" onClick={finish} data-testid="review-done">
              <Icon name="check" className="text-[16px]" />
              Mark all reviewed
            </button>
          )}
        </header>

        <div className="grid grid-cols-1 items-start gap-space-md lg:grid-cols-3">
          <Recap recap={recap} nameOf={nameOf} />

          <section className="card p-4 lg:col-span-2" data-testid="review-queue">
            <h2 className="flex items-center gap-2 font-display text-headline-sm text-on-surface">
              <Icon name="inbox" className="text-[18px] text-on-surface-variant" />
              {queue.length === 0 ? 'All caught up' : `${queue.length} to check`}
            </h2>
            <p className="mt-1 text-label-md text-on-surface-variant">
              {queue.length === 0
                ? 'Nothing new since your last review.'
                : uncategorized > 0
                  ? `${uncategorized} still need a category. Confirm the rest or change their category.`
                  : 'Confirm each one, or change its category.'}
            </p>
            {shown.length > 0 && (
              <ul className="mt-3 divide-y divide-border-hairline">
                {shown.map((t) => {
                  const missing = !t.categoryId && !t.isSplit
                  return (
                    <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2" data-testid="review-row">
                      <div className="min-w-0 flex-1 basis-40">
                        <p className="truncate text-body-sm font-medium text-on-surface">{t.payee}</p>
                        <p className="truncate text-label-md text-on-surface-variant">
                          {formatShortDate(dayKey(t.date))} · {t.account}
                        </p>
                      </div>
                      <span className={`num text-body-sm ${Number(t.amount) < 0 ? 'text-primary' : 'text-on-surface'}`}>
                        {Number(t.amount) < 0 ? '+' : ''}
                        <Amount value={money(Math.abs(Number(t.amount)))} />
                      </span>
                      {t.isSplit ? (
                        <span className="chip">Split</span>
                      ) : (
                        <select
                          className={`field w-44 py-1 text-body-sm ${missing ? 'border-status-warning' : ''}`}
                          value={t.categoryId || ''}
                          disabled={busy === t.id}
                          onChange={(e) => recategorize(t, e.target.value)}
                          aria-label={`Category for ${t.payee}`}
                        >
                          <option value="">Pick a category…</option>
                          {leaves.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.emoji ? `${c.emoji} ` : ''}
                              {c.name}
                            </option>
                          ))}
                        </select>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={busy === t.id || missing}
                        onClick={() => confirm(t)}
                        aria-label={`Looks right: ${t.payee}`}
                      >
                        <Icon name="check" className="text-[16px]" />
                        OK
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
            {queue.length > shown.length && (
              <p className="mt-2 text-label-md text-on-surface-variant">
                {queue.length - shown.length} more after these.
              </p>
            )}
            {error && <p className="mt-2 text-label-md text-status-error">{error}</p>}
          </section>
        </div>
      </div>
    </MainLayout>
  )
}
