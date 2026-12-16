import { useMemo, useState } from 'react'
import { useTransactionStore } from '../../store/transactionStore'
import { likelyReimbursements, openReimbursables, owedBySource } from '../../lib/reimbursements'
import { dayKeyOf } from '../../lib/statDates'
import { money } from '../../lib/money'
import Icon from '../ui/Icon'
import Amount from '../ui/Amount'
import { formatShortDate } from './RecurringPanel'
import { useReimburseDialogs } from './ReimburseControls'

function waited(days) {
  if (days <= 0) return 'today'
  if (days === 1) return '1 day'
  return `${days} days`
}

/**
 * What you're owed back: reimbursable spending not yet paid back, grouped by
 * who owes it, plus deposits that look like paybacks (exact-amount fits) with
 * a one-tap match. `compact` is the dashboard version.
 */
export default function ReimbursementsPanel({ compact = false }) {
  const transactions = useTransactionStore((s) => s.transactions)
  const ready = useTransactionStore((s) => s.reimbursementsReady)
  const save = useTransactionStore((s) => s.saveReimbursementMatch)
  const { openFor, dialogs } = useReimburseDialogs()
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState(null)
  const [showAll, setShowAll] = useState(false)

  const open = useMemo(() => openReimbursables(transactions), [transactions])
  const groups = useMemo(() => owedBySource(open), [open])
  const likely = useMemo(() => likelyReimbursements(transactions), [transactions])
  const anyEver = useMemo(() => transactions.some((t) => t.reimbursable), [transactions])
  const byId = useMemo(() => new Map(transactions.map((t) => [t.id, t])), [transactions])

  if (!ready || !anyEver) return null
  if (compact && open.length === 0) return null

  const owed = Math.round(open.reduce((s, o) => s + o.owed, 0) * 100) / 100
  const named = groups.filter((g) => g.from)

  const accept = async ({ inflow, lines }) => {
    setBusy(true)
    const result = await save(inflow.id, lines)
    setBusy(false)
    setNote(
      result?.success
        ? `Matched ${money(-inflow.amount)} from ${inflow.payee}.`
        : result?.error || 'Could not match it.'
    )
  }

  const shown = showAll || compact ? open.slice(0, compact ? 3 : open.length) : open.slice(0, 6)

  return (
    <section className="card p-4 sm:p-5" data-testid="reimbursements-panel">
      {dialogs}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-headline-sm text-on-surface">
            {compact ? 'Owed to you' : 'Reimbursements'}
          </h2>
          <p className="text-label-md text-on-surface-variant">
            {open.length === 0
              ? 'Everything you marked reimbursable has been paid back.'
              : `${open.length} waiting to be paid back. Each payback covers the category its expense sits in; ones with no category come out of Ready to assign until then.`}
          </p>
        </div>
        {open.length > 0 && (
          <Amount value={money(owed)} className="shrink-0 text-headline-sm font-semibold text-status-warning" />
        )}
      </div>

      {named.length > 0 && !compact && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {groups.map((g) => (
            <span
              key={g.from || '_'}
              className="rounded-full border border-border-hairline px-2.5 py-1 text-label-md text-on-surface"
            >
              {g.from || 'Not named'} · <span className="num font-semibold">{money(g.owed)}</span>
              <span className="text-on-surface-variant"> · oldest {waited(g.oldestDays)}</span>
            </span>
          ))}
        </div>
      )}

      {likely.length > 0 && (
        <ul className="mt-3 space-y-2" aria-label="Deposits that look like paybacks">
          {likely.slice(0, compact ? 1 : 3).map((item) => {
            const names = item.lines.map((l) => byId.get(l.expenseId)?.payee || 'expense')
            return (
              <li
                key={item.inflow.id}
                className="flex flex-wrap items-center gap-2 rounded-xl bg-primary/10 px-3 py-2"
                data-testid="likely-reimbursement"
              >
                <Icon name="reimburse" className="text-[18px] text-primary" />
                <p className="min-w-0 flex-1 text-body-sm text-on-surface">
                  <span className="num font-semibold text-primary">+{money(-item.inflow.amount)}</span> from{' '}
                  {item.inflow.payee} on {formatShortDate(dayKeyOf(item.inflow.date))} matches{' '}
                  {names.length === 1 ? names[0] : `${names.length} expenses (${names.slice(0, 3).join(', ')}${names.length > 3 ? '…' : ''})`}.
                </p>
                <div className="flex shrink-0 gap-1">
                  <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => accept(item)}>
                    Match
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => openFor(item.inflow)}>
                    Review
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {open.length > 0 && (
        <ul className="mt-2 divide-y divide-border-hairline">
          {shown.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                className="flex w-full items-center gap-3 py-2.5 text-left"
                onClick={() => openFor(byId.get(o.id))}
                data-testid="owed-item"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-status-warning/15 text-status-warning">
                  <Icon name="work" className="text-[18px]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body-sm font-medium text-on-surface">{o.payee}</span>
                  <span className="block truncate text-label-md text-on-surface-variant">
                    {formatShortDate(dayKeyOf(o.date))}
                    {o.from ? ` · ${o.from}` : ''} · waiting {waited(o.days)}
                    {o.pending ? ' · pending' : ''}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="num block text-body-sm font-semibold text-on-surface">{money(o.owed)}</span>
                  {o.reimbursed > 0 && (
                    <span className="num block text-label-sm text-on-surface-variant">of {money(o.amount)}</span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {!compact && !showAll && open.length > 6 && (
        <button type="button" className="btn btn-ghost btn-sm mt-1" onClick={() => setShowAll(true)}>
          Show all {open.length}
        </button>
      )}

      {note && (
        <p role="status" className="mt-2 text-label-md text-primary">
          {note}
        </p>
      )}
    </section>
  )
}
