import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import MainLayout from '../components/Layout/MainLayout'
import Icon from '../components/ui/Icon'
import Amount from '../components/ui/Amount'
import { useAccountStore } from '../store/accountStore'
import { useInsightData } from '../components/Insights/useInsights'
import RecurringSuggestions from '../components/Insights/RecurringSuggestions'
import { calendarWeeks, cashForecast, monthEnd, occurrencesBetween } from '../lib/cashFlow'
import { yearlyCost } from '../lib/recurringDetect'
import { currentMonthKey, formatMonthLabel, money, shiftMonth, todayLocal } from '../lib/money'
import { formatShortDate } from '../components/Transactions/RecurringPanel'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** A small line of the cash balance over the forecast, with zero marked. */
function ForecastLine({ days }) {
  if (days.length < 2) return null
  const w = 600
  const h = 90
  const values = days.map((d) => d.balance)
  const max = Math.max(...values, 0)
  const min = Math.min(...values, 0)
  const span = max - min || 1
  const x = (i) => (i / (days.length - 1)) * w
  const y = (v) => h - 6 - ((v - min) / span) * (h - 12)
  const path = days.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d.balance).toFixed(1)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="mt-3 h-24 w-full" preserveAspectRatio="none" aria-hidden="true">
      {min < 0 && (
        <line x1="0" x2={w} y1={y(0)} y2={y(0)} stroke="currentColor" strokeDasharray="4 4" className="text-status-error/50" />
      )}
      <path d={path} fill="none" stroke="currentColor" strokeWidth="2.5" vectorEffect="non-scaling-stroke" className="text-primary" />
    </svg>
  )
}

function EventChip({ e }) {
  return (
    <li
      className={`truncate rounded px-1 text-[11px] leading-5 ${
        e.inflow ? 'bg-primary/15 text-primary' : 'bg-surface-container text-on-surface'
      }`}
      title={`${e.payee} ${e.inflow ? '+' : '−'}${money(e.amount)}`}
    >
      {e.inflow ? '+' : ''}
      {money(e.amount, { cents: false })} {e.payee}
    </li>
  )
}

export default function Calendar() {
  const { recurring } = useInsightData()
  const accounts = useAccountStore((s) => s.linkedAccounts)
  const today = todayLocal()
  const [month, setMonth] = useState(currentMonthKey())
  const items = recurring.items

  // Late in a month with nothing left to pay, open on next month instead.
  const opened = useRef(false)
  useEffect(() => {
    if (opened.current || !recurring.loaded) return
    opened.current = true
    const end = monthEnd(today)
    const left = items.some((i) => occurrencesBetween(i, today, end).length > 0)
    if (!left && items.length > 0) setMonth(shiftMonth(currentMonthKey(), 1))
  }, [recurring.loaded, items, today])

  const forecast = useMemo(() => cashForecast({ accounts, recurring: items, today, days: 35 }), [accounts, items, today])

  const byDate = useMemo(() => {
    const from = `${month}-01`
    const to = monthEnd(from)
    const start = from < today ? today : from
    const map = {}
    for (const item of items) {
      for (const date of occurrencesBetween(item, start, to)) (map[date] ||= []).push({ ...item, date })
    }
    return map
  }, [items, month, today])

  const monthTotals = useMemo(() => {
    let out = 0
    let inn = 0
    for (const list of Object.values(byDate)) for (const e of list) e.inflow ? (inn += e.amount) : (out += e.amount)
    return { out, inn }
  }, [byDate])

  const subscriptions = useMemo(
    () => items.filter((i) => !i.inflow).reduce((s, i) => s + yearlyCost(i), 0),
    [items]
  )

  const weeks = calendarWeeks(month)
  const agenda = Object.keys(byDate).sort()
  const lowWarn = forecast.low.balance < 0

  return (
    <MainLayout>
    <div className="flex flex-col gap-space-md">
      <header>
        <p className="eyebrow">Look ahead</p>
        <h1 className="mt-0.5 font-display text-headline-lg text-on-surface">Bills &amp; cash flow</h1>
        <p className="text-body-sm text-on-surface-variant">
          Your recurring bills and paychecks on a calendar, and what your checking will hold day by day.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-space-md lg:grid-cols-3">
        <section className="card p-4 lg:col-span-2" data-testid="cash-forecast">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-headline-sm text-on-surface">Next 5 weeks in checking</h2>
            <span className="text-label-md text-on-surface-variant">
              From <Amount value={money(forecast.start)} /> today
            </span>
          </div>
          <p className={`mt-1 text-body-sm ${lowWarn ? 'text-status-error' : 'text-on-surface-variant'}`}>
            {lowWarn ? (
              <>
                Checking dips to <Amount value={money(forecast.low.balance)} /> on {formatShortDate(forecast.low.date)}.
                Move money or shift a bill before then.
              </>
            ) : (
              <>
                Lowest point: <Amount value={money(forecast.low.balance)} /> on {formatShortDate(forecast.low.date)}.
              </>
            )}
          </p>
          <ForecastLine days={forecast.days} />
          {items.length === 0 && (
            <p className="mt-2 text-label-md text-on-surface-variant">
              Add recurring bills and paychecks to see the forecast move.
            </p>
          )}
        </section>

        <section className="card flex flex-col gap-3 p-4" data-testid="calendar-totals">
          <div>
            <p className="text-label-md text-on-surface-variant">{month === currentMonthKey() ? 'Bills left in' : 'Bills in'} {formatMonthLabel(month, { month: 'long' })}</p>
            <p className="num font-display text-headline-sm text-on-surface">
              <Amount value={money(monthTotals.out)} />
            </p>
          </div>
          <div>
            <p className="text-label-md text-on-surface-variant">{month === currentMonthKey() ? 'Pay still coming' : 'Pay coming in'}</p>
            <p className="num font-display text-headline-sm text-primary">
              <Amount value={money(monthTotals.inn)} />
            </p>
          </div>
          <div>
            <p className="text-label-md text-on-surface-variant">Recurring bills per year</p>
            <p className="num font-display text-headline-sm text-on-surface">
              <Amount value={money(subscriptions, { cents: false })} cents={false} />
            </p>
          </div>
          <Link to="/transactions" className="btn btn-ghost btn-sm self-start px-1 text-primary">
            Manage recurring
          </Link>
        </section>
      </div>

      <section className="card p-4" data-testid="bills-calendar">
        <div className="mb-3 flex items-center justify-between">
          <button
            type="button"
            className="btn btn-ghost h-8 w-8 p-0"
            onClick={() => setMonth((m) => shiftMonth(m, -1))}
            aria-label="Previous month"
          >
            <Icon name="chevron_left" className="text-[18px]" />
          </button>
          <h2 className="font-display text-headline-sm text-on-surface">{formatMonthLabel(month)}</h2>
          <button
            type="button"
            className="btn btn-ghost h-8 w-8 p-0"
            onClick={() => setMonth((m) => shiftMonth(m, 1))}
            aria-label="Next month"
          >
            <Icon name="chevron_right" className="text-[18px]" />
          </button>
        </div>

        <div className="hidden md:block">
          <div className="grid grid-cols-7 gap-1 pb-1 text-center text-label-md text-on-surface-variant">
            {WEEKDAYS.map((d) => (
              <div key={d}>{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {weeks.flat().map((date) => {
              const inMonth = date.startsWith(month)
              const events = inMonth ? byDate[date] || [] : []
              const isToday = date === today
              return (
                <div
                  key={date}
                  className={`min-h-[84px] rounded-lg border p-1 ${
                    isToday ? 'border-primary' : 'border-border-hairline'
                  } ${inMonth ? '' : 'opacity-40'} ${date < today ? 'bg-surface-container/40' : ''}`}
                >
                  <p className={`text-right text-label-md ${isToday ? 'font-semibold text-primary' : 'text-on-surface-variant'}`}>
                    {Number(date.slice(8))}
                  </p>
                  <ul className="flex flex-col gap-0.5">
                    {events.slice(0, 3).map((e) => (
                      <EventChip key={`${e.id}-${date}`} e={e} />
                    ))}
                    {events.length > 3 && <li className="text-[11px] text-on-surface-variant">+{events.length - 3} more</li>}
                  </ul>
                </div>
              )
            })}
          </div>
        </div>

        <ul className="divide-y divide-border-hairline md:hidden">
          {agenda.length === 0 && <li className="py-3 text-body-sm text-on-surface-variant">Nothing due this month.</li>}
          {agenda.map((date) => (
            <li key={date} className="py-2">
              <p className={`text-label-md ${date === today ? 'font-semibold text-primary' : 'text-on-surface-variant'}`}>
                {formatShortDate(date)}
              </p>
              {byDate[date].map((e) => (
                <div key={e.id} className="flex items-center justify-between text-body-sm">
                  <span className="truncate text-on-surface">{e.payee}</span>
                  <span className={`num ${e.inflow ? 'text-primary' : 'text-on-surface'}`}>
                    {e.inflow ? '+' : ''}
                    <Amount value={money(e.amount)} />
                  </span>
                </div>
              ))}
            </li>
          ))}
        </ul>
      </section>

      <RecurringSuggestions limit={8} />
    </div>
    </MainLayout>
  )
}
