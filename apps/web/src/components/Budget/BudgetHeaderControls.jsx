import { useEffect, useRef, useState } from 'react'
import { useBudgetStore } from '../../store/budgetStore'
import { INITIAL_BUDGET, openingMonth } from '../../lib/txnKinds'
import Icon from '../ui/Icon'

/**
 * Where you are in the budget: the month, the Initial budget (with a start
 * date) or the Default budget. Each has one home here instead of buttons
 * above the table.
 */
export function BudgetViewTabs({ onGoToMonth }) {
  const currentMonth = useBudgetStore((s) => s.currentMonth)
  const startMonth = useBudgetStore((s) => s.budgetStartMonth)
  const editingDefaults = useBudgetStore((s) => s.editingDefaults)
  const setEditingDefaults = useBudgetStore((s) => s.setEditingDefaults)
  const monthZero = startMonth ? openingMonth(startMonth) : null
  const onInitial = Boolean(monthZero) && currentMonth === monthZero && !editingDefaults
  const view = editingDefaults ? 'default' : onInitial ? 'initial' : 'month'

  const goMonth = async () => {
    if (editingDefaults) {
      // Closing the Default budget fills an unbudgeted month, or carries on from the Initial budget into the first month.
      await setEditingDefaults(false)
      return
    }
    if (onInitial) await onGoToMonth(startMonth)
  }
  const goInitial = async () => {
    if (editingDefaults) useBudgetStore.setState({ editingDefaults: false })
    await onGoToMonth(monthZero)
  }
  const goDefault = () => setEditingDefaults(true)

  const tabs = [
    { id: 'month', label: 'Month', onClick: goMonth },
    ...(monthZero ? [{ id: 'initial', label: INITIAL_BUDGET, onClick: goInitial }] : []),
    { id: 'default', label: 'Default budget', onClick: goDefault },
  ]

  return (
    <div
      role="tablist"
      aria-label="Budget view"
      className="mt-1 inline-flex rounded-lg border border-border-hairline bg-surface-container p-0.5"
      data-testid="budget-view-tabs"
    >
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={view === t.id}
          onClick={view === t.id ? undefined : t.onClick}
          className={`rounded-md px-2.5 py-1 text-label-md font-medium transition-colors ${
            view === t.id
              ? 'bg-surface-base text-on-surface shadow-sm'
              : 'text-on-surface-variant hover:text-on-surface'
          }`}
          data-testid={`budget-view-${t.id}`}
        >
          {t.label}
        </button>
      ))}
    </div>
  )
}

/** Which month actions show: the Initial budget only moves money. */
export function monthActionIds(isMonthZero) {
  return isMonthZero ? ['move'] : ['move', 'auto', 'use-default', 'save-default', 'copy']
}

const ITEM = 'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-body-sm text-on-surface hover:bg-surface-container disabled:opacity-50'

/** One menu for the month's tools, beside the month name. */
export function MonthActionsMenu() {
  const currentMonth = useBudgetStore((s) => s.currentMonth)
  const startMonth = useBudgetStore((s) => s.budgetStartMonth)
  const copyFromLastMonth = useBudgetStore((s) => s.copyFromLastMonth)
  const autoAssignUnderfunded = useBudgetStore((s) => s.autoAssignUnderfunded)
  const saveMonthAsDefault = useBudgetStore((s) => s.saveMonthAsDefault)
  const applyDefaultsToMonth = useBudgetStore((s) => s.applyDefaultsToMonth)
  const isMonthZero = Boolean(startMonth) && currentMonth === openingMonth(startMonth)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const flash = (message) => useBudgetStore.setState({ budgetFlash: message })

  const run = async (action, ok, failed, confirmText = null) => {
    setOpen(false)
    if (confirmText && !window.confirm(confirmText)) return
    setBusy(true)
    const result = await action()
    setBusy(false)
    flash(result?.success ? ok : result?.error || failed)
  }

  const items = [
    {
      id: 'move',
      icon: 'swap_horiz',
      label: 'Move money',
      onClick: () => {
        setOpen(false)
        useBudgetStore.setState((s) => ({ moveMoneyRequest: s.moveMoneyRequest + 1 }))
      },
    },
    ...[
          {
            id: 'auto',
            icon: 'auto_fix_high',
            label: 'Auto-assign underfunded',
            onClick: () => run(autoAssignUnderfunded, 'Assigned underfunded categories', 'Assign failed'),
          },
          {
            id: 'use-default',
            icon: 'restart_alt',
            label: 'Reset month to default budget',
            onClick: () =>
              run(
                applyDefaultsToMonth,
                'This month now uses your default budget',
                'Could not apply defaults',
                'Set this month’s assigned amounts to your default budget? Amounts you changed this month are replaced.'
              ),
          },
          {
            id: 'save-default',
            icon: 'bookmark_add',
            label: 'Save month as default budget',
            onClick: () =>
              run(
                saveMonthAsDefault,
                'Saved this month as your default budget',
                'Save failed',
                'Make this month’s assigned amounts the default budget? New months start from it; months already started keep theirs.'
              ),
          },
          {
            id: 'copy',
            icon: 'content_copy',
            label: 'Copy last month',
            onClick: () => run(copyFromLastMonth, 'Copied from last month', 'Copy failed'),
          },
        ],
  ].filter((item) => monthActionIds(isMonthZero).includes(item.id))

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        disabled={busy}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Month actions"
        title="Month actions"
        className="btn btn-ghost h-9 w-9 p-0"
        data-testid="month-actions"
      >
        <Icon name="more_horiz" className="text-[22px]" />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute left-0 top-full z-[70] mt-1 w-64 animate-pop-in overflow-hidden rounded-xl border border-border-hairline bg-surface-base p-1.5 shadow-pop"
        >
          {items.map((item) => (
            <button key={item.id} type="button" role="menuitem" onClick={item.onClick} className={ITEM} data-testid={`month-action-${item.id}`}>
              <Icon name={item.icon} className="text-[18px] text-on-surface-variant" />
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
