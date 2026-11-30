import { useMemo, useState } from 'react'
import { ModalBackdrop, modalPanel } from '../ui/Modal'
import Icon from '../ui/Icon'
import Amount from '../ui/Amount'
import { useTransactionStore } from '../../store/transactionStore'
import { useBudgetStore } from '../../store/budgetStore'
import { usePrefsStore } from '../../store/prefsStore'
import { getLeafCategories } from '../../lib/categories'
import { allocatePaycheck, newPaychecks, planTotal, rememberApplied } from '../../lib/paydayPlan'
import { money } from '../../lib/money'
import { useInsightData } from '../Insights/useInsights'

function shortDate(date) {
  return new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

/** Edit the split each paycheck gets. Saved in the user's preferences. */
export function PaydayPlanModal({ onClose }) {
  const categories = useTransactionStore((s) => s.categories)
  const prefs = usePrefsStore((s) => s.prefs)
  const save = usePrefsStore((s) => s.save)
  const leaves = useMemo(
    () => getLeafCategories(categories, 'expense').filter((c) => !c.isCcPayment),
    [categories]
  )
  const [lines, setLines] = useState(() => {
    const saved = prefs.paydayPlan?.lines || []
    return saved.length ? saved.map((l) => ({ ...l, amount: String(l.amount) })) : [{ categoryId: '', amount: '' }]
  })
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)

  const update = (i, patch) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)))
  const clean = lines
    .map((l) => ({ categoryId: l.categoryId, amount: Math.round((parseFloat(l.amount) || 0) * 100) / 100 }))
    .filter((l) => l.categoryId && l.amount > 0)

  const handleSave = async () => {
    setSaving(true)
    const result = await save({ paydayPlan: { ...(prefs.paydayPlan || {}), lines: clean } })
    setSaving(false)
    if (result.success) onClose()
    else setError(result.error || 'Could not save the plan')
  }

  return (
    <ModalBackdrop onClose={onClose}>
      <div className={`w-full max-w-lg ${modalPanel} p-5`} role="dialog" aria-labelledby="payday-plan-title">
        <div className="mb-1 flex items-center justify-between">
          <h3 id="payday-plan-title" className="font-display text-headline-sm text-on-surface">
            Payday plan
          </h3>
          <button type="button" onClick={onClose} className="btn btn-ghost h-8 w-8 p-0" aria-label="Close">
            <Icon name="close" className="text-[18px]" />
          </button>
        </div>
        <p className="mb-4 text-body-sm text-on-surface-variant">
          What each paycheck should fund, in order. When pay lands, one tap assigns it. Anything left stays in Ready to
          assign.
        </p>
        <ul className="flex flex-col gap-2">
          {lines.map((line, i) => (
            <li key={i} className="flex items-center gap-2" data-testid="plan-line">
              <select
                className="field min-w-0 flex-1"
                value={line.categoryId}
                onChange={(e) => update(i, { categoryId: e.target.value })}
                aria-label={`Category ${i + 1}`}
              >
                <option value="">Pick a category…</option>
                {leaves.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.emoji ? `${c.emoji} ` : ''}
                    {c.name}
                  </option>
                ))}
              </select>
              <div className="relative w-32">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-body-sm text-on-surface-variant">$</span>
                <input
                  className="field num w-full pl-6 text-right"
                  inputMode="decimal"
                  value={line.amount}
                  onChange={(e) => update(i, { amount: e.target.value.replace(/[^0-9.]/g, '') })}
                  placeholder="0.00"
                  aria-label={`Amount ${i + 1}`}
                />
              </div>
              <button
                type="button"
                className="btn btn-ghost h-9 w-9 p-0 text-on-surface-variant"
                onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}
                aria-label={`Remove line ${i + 1}`}
              >
                <Icon name="close" className="text-[16px]" />
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="btn btn-ghost btn-sm mt-2 px-1 text-primary"
          onClick={() => setLines((ls) => [...ls, { categoryId: '', amount: '' }])}
        >
          <Icon name="add" className="text-[16px]" />
          Add a line
        </button>
        <div className="mt-4 flex items-center justify-between border-t border-border-hairline pt-4">
          <p className="text-body-sm text-on-surface-variant">
            Each paycheck funds <span className="num font-semibold text-on-surface">{money(planTotal(clean))}</span>
          </p>
          <div className="flex gap-2">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={handleSave} disabled={saving}>
              {saving ? 'Saving…' : 'Save plan'}
            </button>
          </div>
        </div>
        {error && <p className="mt-2 text-label-md text-status-error">{error}</p>}
      </div>
    </ModalBackdrop>
  )
}

/**
 * Paychecks this month the plan hasn't funded yet, each with "Assign" (runs
 * the plan) or "Skip". With no plan yet, an invitation to make one.
 */
export default function PaydayPlanPanel({ onlyPending = false }) {
  const { prefs } = useInsightData()
  const savePrefs = prefs.save
  const plan = prefs.prefs.paydayPlan || { lines: [], appliedIds: [] }
  const transactions = useTransactionStore((s) => s.transactions)
  const categories = useTransactionStore((s) => s.categories)
  const month = useBudgetStore((s) => s.currentMonth)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState(null)

  const pending = useMemo(
    () => newPaychecks({ transactions, categories, month, appliedIds: plan.appliedIds, minAmount: 50 }),
    [transactions, categories, month, plan.appliedIds]
  )
  const hasPlan = (plan.lines || []).length > 0
  const nameOf = (id) => categories.find((c) => c.id === id)?.name || 'Category'

  const apply = async (txn) => {
    setBusy(true)
    const { allocations, leftover } = allocatePaycheck(plan.lines, -Number(txn.amount))
    const store = useBudgetStore.getState()
    for (const a of allocations) {
      const current = store.getBudgetedFor(a.categoryId, month)
      const result = await useBudgetStore.getState().updateBudget(a.categoryId, Math.round((current + a.amount) * 100) / 100)
      if (!result.success) {
        setBusy(false)
        setNote(result.error || 'Could not assign')
        return
      }
    }
    await savePrefs({ paydayPlan: { ...plan, appliedIds: rememberApplied(plan.appliedIds, [txn.id]) } })
    setBusy(false)
    setNote(
      `Assigned ${money(-Number(txn.amount) - leftover)} across ${allocations.length} categor${allocations.length === 1 ? 'y' : 'ies'}` +
        (leftover > 0 ? `. ${money(leftover)} stays in Ready to assign.` : '.')
    )
  }

  const skip = async (txn) => {
    await savePrefs({ paydayPlan: { ...plan, appliedIds: rememberApplied(plan.appliedIds, [txn.id]) } })
  }

  if (onlyPending && (!hasPlan || pending.length === 0) && !note) return null

  return (
    <section className="card p-4" data-testid="payday-plan">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-display text-headline-sm text-on-surface">
          <Icon name="payments" className="text-[18px] text-on-surface-variant" />
          Payday plan
        </h2>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(true)}>
          {hasPlan ? 'Edit' : 'Set up'}
        </button>
      </div>
      {!hasPlan ? (
        <p className="mt-1 text-label-md text-on-surface-variant">
          Save how each paycheck splits (rent, groceries, savings) and assign it in one tap when it lands.
        </p>
      ) : (
        <>
          <p className="mt-1 text-label-md text-on-surface-variant">
            {money(planTotal(plan.lines))} per paycheck across {plan.lines.length} categor{plan.lines.length === 1 ? 'y' : 'ies'}:{' '}
            {plan.lines.slice(0, 3).map((l) => nameOf(l.categoryId)).join(', ')}
            {plan.lines.length > 3 ? '…' : ''}
          </p>
          {pending.length > 0 && (
            <ul className="mt-3 flex flex-col gap-2">
              {pending.map((t) => (
                <li
                  key={t.id}
                  className="flex items-center gap-3 rounded-lg bg-primary/10 px-3 py-2"
                  data-testid="paycheck-pending"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-body-sm font-medium text-on-surface">{t.payee}</p>
                    <p className="text-label-md text-on-surface-variant">
                      {shortDate(t.date)} · <Amount value={money(-Number(t.amount))} />
                    </p>
                  </div>
                  <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => apply(t)}>
                    Assign
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => skip(t)}>
                    Skip
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {note && (
        <p role="status" className="mt-2 text-label-md text-primary">
          {note}
        </p>
      )}
      {editing && <PaydayPlanModal onClose={() => setEditing(false)} />}
    </section>
  )
}
