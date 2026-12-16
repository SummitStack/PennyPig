import { useMemo, useState } from 'react'
import { useTransactionStore } from '../../store/transactionStore'
import {
  canBeReimbursable,
  canBeReimbursement,
  openReimbursables,
  suggestMatch,
} from '../../lib/reimbursements'
import { dayKeyOf } from '../../lib/statDates'
import { money } from '../../lib/money'
import { ModalBackdrop, modalPanel } from '../ui/Modal'
import Icon from '../ui/Icon'
import { formatShortDate } from './RecurringPanel'

const round = (n) => Math.round((Number(n) || 0) * 100) / 100

function shortDate(date) {
  return formatShortDate(dayKeyOf(date))
}

/** Sources already typed on other reimbursable spending, for the "who pays" box. */
export function useReimburseSources() {
  const transactions = useTransactionStore((s) => s.transactions)
  return useMemo(() => {
    const seen = new Map()
    for (const t of transactions) {
      const from = String(t.reimburseFrom || '').trim()
      if (t.reimbursable && from && !seen.has(from.toLowerCase())) seen.set(from.toLowerCase(), from)
    }
    return [...seen.values()].sort((a, b) => a.localeCompare(b))
  }, [transactions])
}

/** The label in the Category column for reimbursable spending or a payback deposit. */
export function ReimburseChip({ txn, onOpen, compact = false }) {
  if (txn.reimbursable) {
    const paid = txn.owed <= 0.004
    const partial = !paid && txn.reimbursed > 0
    const tone = paid
      ? 'border-primary/40 bg-primary/10 text-primary'
      : 'border-status-warning/40 bg-status-warning/10 text-on-surface'
    // Beside a category picker there's room only for what's still owed.
    const label = paid
      ? 'Paid back'
      : compact
        ? `${money(txn.owed)} owed`
        : partial
          ? `${money(txn.reimbursed)} of ${money(txn.amount)} back`
          : `Reimbursable · ${money(txn.owed)} owed`
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          onOpen(txn)
        }}
        className={`flex min-w-0 max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-label-sm font-medium ${compact ? 'shrink-0' : ''} ${tone}`}
        title={txn.reimburseFrom ? `Reimbursable, owed by ${txn.reimburseFrom}` : 'Reimbursable: spending you expect back. Click to edit.'}
        data-testid="reimbursable-chip"
      >
        <Icon name={paid ? 'check_circle' : 'work'} className="text-[13px]" />
        <span className="truncate">
          {label}
          {txn.reimburseFrom && !compact ? ` · ${txn.reimburseFrom}` : ''}
        </span>
      </button>
    )
  }
  if ((txn.reimbursementOf || []).length) {
    const n = txn.reimbursementOf.length
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          onOpen(txn)
        }}
        className="flex min-w-0 max-w-full shrink-0 items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-label-sm font-medium text-primary"
        title="Money paying back reimbursable spending. Click to change."
        data-testid="reimbursement-chip"
      >
        <Icon name="reimburse" className="text-[13px]" />
        <span className="truncate">
          Pays back {n === 1 ? '1 expense' : `${n} expenses`}
          {txn.excludeFromBudget ? '' : ` · ${money(txn.reimbursedIn)}`}
        </span>
      </button>
    )
  }
  return null
}

/**
 * Row button: on spending, marks it reimbursable; on money coming in, opens the
 * match dialog when there is reimbursable spending waiting.
 */
export function ReimburseButton({ txn, compact = false, onOpen }) {
  const ready = useTransactionStore((s) => s.reimbursementsReady)
  const setReimbursable = useTransactionStore((s) => s.setReimbursable)
  const transactions = useTransactionStore((s) => s.transactions)
  if (!ready || txn.reimbursable || (txn.reimbursementOf || []).length) return null
  const isSpend = canBeReimbursable(txn)
  const isInflow = canBeReimbursement(txn) && !txn.excludeFromBudgetBase
  if (!isSpend && !isInflow) return null
  if (isInflow && !transactions.some((t) => t.reimbursable && t.owed > 0)) return null

  const label = isSpend ? 'Mark reimbursable (you expect this money back)' : 'This pays back reimbursable spending'
  const onClick = async (e) => {
    e.stopPropagation()
    if (isSpend) {
      const result = await setReimbursable([txn.id], true)
      if (result?.success) onOpen?.({ ...txn, reimbursable: true })
    } else {
      onOpen?.(txn)
    }
  }
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      data-testid="reimburse-button"
      className={
        compact
          ? 'btn btn-ghost h-8 w-8 shrink-0 p-0 text-on-surface-variant'
          : 'rounded p-1 text-on-surface-variant opacity-0 transition-opacity hover:bg-surface-container-high hover:text-on-surface focus-visible:opacity-100 group-hover/row:opacity-100'
      }
    >
      <Icon name={isSpend ? 'work' : 'reimburse'} className="text-[16px]" />
    </button>
  )
}

function DialogShell({ title, subtitle, onClose, children }) {
  return (
    <ModalBackdrop onClose={onClose}>
      <div className={`w-full max-w-lg ${modalPanel} p-4 sm:p-5`} role="dialog" aria-label={title}>
        <div className="mb-3 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-body-md font-semibold text-on-surface">{title}</h3>
            {subtitle && <p className="truncate text-label-md text-on-surface-variant">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
            aria-label="Close"
          >
            <Icon name="close" className="text-[18px]" />
          </button>
        </div>
        {children}
      </div>
    </ModalBackdrop>
  )
}

/** Edit one piece of reimbursable spending: who owes it, what's come back, or unmark it. */
export function ReimbursableDialog({ txnId, onClose, onOpenInflow }) {
  const txn = useTransactionStore((s) => s.transactions.find((t) => t.id === txnId))
  const setReimburseFrom = useTransactionStore((s) => s.setReimburseFrom)
  const setReimbursable = useTransactionStore((s) => s.setReimbursable)
  const sources = useReimburseSources()
  const [from, setFrom] = useState(txn?.reimburseFrom || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  if (!txn) return null

  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    const result = await setReimburseFrom(txn.id, from)
    setBusy(false)
    if (result?.success) onClose()
    else setError(result?.error || 'Could not save')
  }

  const unmark = async () => {
    if (txn.reimbursements.length && !window.confirm('Unmark this? The deposits matched to it will count as income again.')) return
    setBusy(true)
    const result = await setReimbursable([txn.id], false)
    setBusy(false)
    if (result?.success) onClose()
    else setError(result?.error || 'Could not save')
  }

  return (
    <DialogShell
      title="Reimbursable spending"
      subtitle={`${txn.payee} · ${shortDate(txn.date)} · ${money(txn.amount)}`}
      onClose={onClose}
    >
      <p className="text-body-sm text-on-surface-variant">
        {txn.categoryId
          ? `Left out of income and spending reports. It shows in ${txn.category || 'its category'} until it's paid back, and the payback covers it there.`
          : "Left out of income and spending reports. Give it a category like Work Expenses or Kids and the payback covers it there. Without one, it comes out of Ready to assign until it's paid back."}
      </p>
      <form onSubmit={save} className="mt-3 space-y-3">
        <div>
          <label htmlFor="reimburse-from" className="field-label">
            Who pays you back? (optional)
          </label>
          <input
            id="reimburse-from"
            className="field"
            value={from}
            maxLength={80}
            list="reimburse-sources"
            placeholder="Employer, client or person"
            onChange={(e) => setFrom(e.target.value)}
          />
          <datalist id="reimburse-sources">
            {sources.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </div>

        <div className="rounded-xl border border-border-hairline p-3">
          <div className="flex items-baseline justify-between text-body-sm">
            <span className="text-on-surface-variant">Paid back</span>
            <span className="num font-semibold text-on-surface">
              {money(txn.reimbursed)} of {money(txn.amount)}
            </span>
          </div>
          {txn.reimbursements.length === 0 ? (
            <p className="mt-1 text-label-md text-on-surface-variant">
              Nothing yet. When the money comes in, tap the deposit's hand icon to match it here.
            </p>
          ) : (
            <ul className="mt-1 divide-y divide-border-hairline">
              {txn.reimbursements.map((r) => (
                <li key={r.inflowId} className="flex items-center gap-2 py-1.5 text-body-sm">
                  <span className="min-w-0 flex-1 truncate text-on-surface">{r.payee || 'Deposit'}</span>
                  <span className="text-on-surface-variant">{shortDate(r.date)}</span>
                  <span className="num text-primary">+{money(r.amount)}</span>
                  {onOpenInflow && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => onOpenInflow(r.inflowId)}
                    >
                      Change
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        {error && <p className="text-label-sm text-status-error">{error}</p>}
        <div className="flex flex-wrap justify-between gap-2">
          <button type="button" className="btn btn-ghost" onClick={unmark} disabled={busy}>
            Not reimbursable
          </button>
          <div className="flex gap-2">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      </form>
    </DialogShell>
  )
}

/**
 * Match a deposit to the reimbursable spending it pays back. Starts from what
 * it's matched to now, or from an exact-amount suggestion. Whatever part of the
 * deposit isn't matched stays income.
 */
export function MatchDialog({ inflowId, onClose }) {
  const transactions = useTransactionStore((s) => s.transactions)
  const save = useTransactionStore((s) => s.saveReimbursementMatch)
  const inflow = transactions.find((t) => t.id === inflowId)

  // Everything this deposit could pay back: open spending plus what it already covers.
  const candidates = useMemo(() => {
    if (!inflow) return []
    const mine = new Map((inflow.reimbursementOf || []).map((l) => [l.expenseId, l.amount]))
    return transactions
      .filter((t) => t.reimbursable && (t.owed > 0.004 || mine.has(t.id)))
      .map((t) => {
        const fromOthers = (t.reimbursements || [])
          .filter((r) => r.inflowId !== inflow.id)
          .reduce((s, r) => s + r.amount, 0)
        return {
          id: t.id,
          payee: t.payee || t.merchant || 'Unknown',
          date: t.date,
          from: t.reimburseFrom || '',
          amount: round(t.amount),
          room: round(Number(t.amount) - fromOthers),
        }
      })
      .filter((c) => c.room > 0.004)
      .sort((a, b) => dayKeyOf(b.date).localeCompare(dayKeyOf(a.date)))
  }, [transactions, inflow])

  const initial = useMemo(() => {
    if (!inflow) return {}
    if ((inflow.reimbursementOf || []).length) {
      return Object.fromEntries(inflow.reimbursementOf.map((l) => [l.expenseId, String(l.amount)]))
    }
    const lines = suggestMatch(inflow, openReimbursables(transactions)) || []
    return Object.fromEntries(lines.map((l) => [l.expenseId, String(l.amount)]))
    // Only on open: later edits come from the user.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inflowId])

  const [picked, setPicked] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  if (!inflow) return null

  const total = round(-Number(inflow.amount))
  const selected = round(Object.values(picked).reduce((s, v) => s + (Number(v) || 0), 0))
  const left = round(total - selected)
  const suggested = !(inflow.reimbursementOf || []).length && Object.keys(initial).length > 0

  const toggle = (c) => {
    setPicked((p) => {
      const next = { ...p }
      if (next[c.id] !== undefined) delete next[c.id]
      else {
        const used = Object.values(next).reduce((s, v) => s + (Number(v) || 0), 0)
        next[c.id] = String(round(Math.max(0, Math.min(c.room, total - used))) || c.room)
      }
      return next
    })
  }

  const submit = async (lines) => {
    setBusy(true)
    setError(null)
    const result = await save(inflow.id, lines)
    setBusy(false)
    if (result?.success) onClose()
    else setError(result?.error || 'Could not save')
  }

  return (
    <DialogShell
      title="What does this pay back?"
      subtitle={`${inflow.payee} · ${shortDate(inflow.date)} · +${money(total)}`}
      onClose={onClose}
    >
      {suggested && (
        <p className="mb-2 text-body-sm text-primary">These add up to this deposit exactly.</p>
      )}
      {candidates.length === 0 ? (
        <p className="text-body-sm text-on-surface-variant">
          Nothing is waiting to be paid back. Mark the spending as reimbursable first (the briefcase on its row).
        </p>
      ) : (
        <ul className="max-h-[50vh] divide-y divide-border-hairline overflow-y-auto rounded-xl border border-border-hairline">
          {candidates.map((c) => {
            const on = picked[c.id] !== undefined
            return (
              <li key={c.id} className="flex items-center gap-2 px-3 py-2" data-testid="match-candidate">
                <input
                  type="checkbox"
                  className="accent-primary"
                  checked={on}
                  onChange={() => toggle(c)}
                  aria-label={`Pays back ${c.payee}`}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-body-sm font-medium text-on-surface">{c.payee}</p>
                  <p className="truncate text-label-md text-on-surface-variant">
                    {shortDate(c.date)}
                    {c.from ? ` · ${c.from}` : ''}
                    {c.room < c.amount ? ` · ${money(c.room)} of ${money(c.amount)} left` : ''}
                  </p>
                </div>
                {on ? (
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    max={c.room}
                    value={picked[c.id]}
                    onChange={(e) => setPicked((p) => ({ ...p, [c.id]: e.target.value }))}
                    className="field num w-24 py-1 text-right"
                    aria-label={`Amount for ${c.payee}`}
                  />
                ) : (
                  <span className="num w-24 text-right text-body-sm text-on-surface-variant">{money(c.room)}</span>
                )}
              </li>
            )
          })}
        </ul>
      )}

      <div className="mt-3 space-y-0.5 text-body-sm">
        <p className="flex justify-between">
          <span className="text-on-surface-variant">Paying back</span>
          <span className="num font-semibold text-on-surface">{money(selected)}</span>
        </p>
        {left > 0.004 && selected > 0 && (
          <p className="text-label-md text-on-surface-variant">The other {money(left)} stays income.</p>
        )}
        {left < -0.004 && (
          <p className="text-label-md text-status-error">That's {money(-left)} more than this deposit.</p>
        )}
      </div>

      {error && <p className="mt-2 text-label-sm text-status-error">{error}</p>}
      <div className="mt-4 flex flex-wrap justify-between gap-2">
        {(inflow.reimbursementOf || []).length > 0 ? (
          <button type="button" className="btn btn-ghost" onClick={() => submit([])} disabled={busy}>
            Not a payback
          </button>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || selected <= 0 || left < -0.004}
            onClick={() =>
              submit(Object.entries(picked).map(([expenseId, amount]) => ({ expenseId, amount: Number(amount) })))
            }
          >
            {busy ? 'Saving…' : 'Match'}
          </button>
        </div>
      </div>
    </DialogShell>
  )
}

/**
 * One place to open either dialog: spending opens its reimbursable editor,
 * money in opens the match dialog.
 */
export function useReimburseDialogs() {
  const [open, setOpen] = useState(null) // { kind: 'expense' | 'inflow', id }
  const openFor = (txn) => {
    if (!txn) return
    if (txn.reimbursable) setOpen({ kind: 'expense', id: txn.id })
    else if (canBeReimbursement(txn)) setOpen({ kind: 'inflow', id: txn.id })
  }
  const dialogs =
    open?.kind === 'expense' ? (
      <ReimbursableDialog
        key={open.id}
        txnId={open.id}
        onClose={() => setOpen(null)}
        onOpenInflow={(id) => setOpen({ kind: 'inflow', id })}
      />
    ) : open?.kind === 'inflow' ? (
      <MatchDialog key={open.id} inflowId={open.id} onClose={() => setOpen(null)} />
    ) : null
  return { openFor, dialogs }
}
