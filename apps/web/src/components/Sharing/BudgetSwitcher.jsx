import { useEffect, useRef, useState } from 'react'
import { useAuthStore } from '../../store/authStore'
import { activeChoice, budgetChoices } from '../../lib/budgetChoices'
import Icon from '../ui/Icon'

export function useBudgetChoices() {
  const user = useAuthStore((s) => s.user)
  const shares = useAuthStore((s) => s.shares)
  const activeOwnerId = useAuthStore((s) => s.activeOwnerId)
  const choices = budgetChoices(user, shares, activeOwnerId)
  return { choices, current: activeChoice(choices), viewingShared: Boolean(activeOwnerId && activeOwnerId !== user?.id) }
}

/**
 * Switches between your own budget and any budget shared with you. Shown
 * only when something is shared with you. `compact` is the phone top bar.
 */
export default function BudgetSwitcher({ compact = false }) {
  const { choices, current, viewingShared } = useBudgetChoices()
  const switchBudget = useAuthStore((s) => s.switchBudget)
  const [open, setOpen] = useState(false)
  const [switching, setSwitching] = useState(null)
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

  if (choices.length < 2 || !current) return null

  const pick = (c) => {
    if (c.active) return setOpen(false)
    setSwitching(c.ownerId)
    switchBudget(c.ownerId)
  }

  return (
    <div className={`relative ${compact ? '' : 'mb-4'}`} ref={ref} data-testid="budget-switcher">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Budget: ${current.label}. Switch budget`}
        className={
          compact
            ? `flex max-w-[11rem] items-center gap-1.5 rounded-full border px-2.5 py-1 text-label-md font-medium ${
                viewingShared ? 'border-primary/40 bg-primary/10 text-primary' : 'border-border-hairline text-on-surface'
              }`
            : `flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors ${
                viewingShared
                  ? 'border-primary/40 bg-primary/10 hover:bg-primary/15'
                  : 'border-border-hairline bg-surface-base hover:bg-surface-container'
              }`
        }
      >
        <Icon name={current.own ? 'person' : 'group'} className={compact ? 'text-[15px]' : 'text-[18px] text-on-surface-variant'} />
        <span className="min-w-0 flex-1 truncate">
          {compact ? (
            current.label
          ) : (
            <>
              <span className="eyebrow block">Budget</span>
              <span className="block truncate text-body-sm font-medium text-on-surface">{current.label}</span>
            </>
          )}
        </span>
        <Icon name="unfold_more" className={compact ? 'text-[14px]' : 'text-[18px] text-on-surface-variant'} />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Budgets you can open"
          className={`absolute z-[70] ${
            compact ? 'right-0 top-full mt-2 w-72' : 'left-0 top-full mt-2 w-full min-w-[15rem]'
          } animate-pop-in overflow-hidden rounded-xl border border-border-hairline bg-surface-base p-1.5 shadow-pop`}
        >
          {choices.map((c) => (
            <button
              key={c.ownerId}
              type="button"
              role="option"
              aria-selected={c.active}
              onClick={() => pick(c)}
              disabled={Boolean(switching)}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-surface-container disabled:opacity-60"
              data-testid={c.own ? 'switch-own' : 'switch-shared'}
            >
              <Icon name={c.own ? 'person' : 'group'} className="text-[18px] text-on-surface-variant" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body-sm font-medium text-on-surface">{c.label}</span>
                <span className="block truncate text-label-md text-on-surface-variant">{c.detail}</span>
              </span>
              {switching === c.ownerId ? (
                <Icon name="sync" className="animate-spin text-[16px] text-on-surface-variant" />
              ) : (
                c.active && <Icon name="check" className="text-[16px] text-primary" />
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** Strip across the top of every page while you're in someone else's budget. */
export function SharedBudgetBanner() {
  const { choices, current, viewingShared } = useBudgetChoices()
  const switchBudget = useAuthStore((s) => s.switchBudget)
  const [leaving, setLeaving] = useState(false)
  if (!viewingShared || !current) return null
  const own = choices.find((c) => c.own)
  return (
    <div
      className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/10 px-3.5 py-2.5"
      role="status"
      data-testid="shared-budget-banner"
    >
      <p className="flex items-center gap-2 text-body-sm text-on-surface">
        <Icon name="group" className="text-[18px] text-primary" />
        <span>
          You're working in <span className="font-semibold">{current.detail}</span>'s budget. Changes you make save to it.
        </span>
      </p>
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        disabled={leaving}
        onClick={() => {
          setLeaving(true)
          switchBudget(own?.ownerId || null)
        }}
        data-testid="switch-back"
      >
        {leaving ? 'Switching…' : 'Back to my budget'}
      </button>
    </div>
  )
}
