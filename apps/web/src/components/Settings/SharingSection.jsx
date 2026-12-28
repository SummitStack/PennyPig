import { useEffect, useState } from 'react'
import { useAuthStore } from '../../store/authStore'
import { useBudgetChoices } from '../Sharing/BudgetSwitcher'
import Icon from '../ui/Icon'

/**
 * Settings card for sharing. You can give someone access to view and edit
 * your budget. It's one way: they don't share theirs with you by doing so.
 * Budgets shared with you are listed too, to open from here.
 */
export default function SharingSection() {
  const user = useAuthStore((s) => s.user)
  const shares = useAuthStore((s) => s.shares)
  const available = useAuthStore((s) => s.sharingAvailable)
  const refreshShares = useAuthStore((s) => s.refreshShares)
  const shareBudget = useAuthStore((s) => s.shareBudget)
  const revokeShare = useAuthStore((s) => s.revokeShare)
  const switchBudget = useAuthStore((s) => s.switchBudget)
  const { current, viewingShared } = useBudgetChoices()

  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)
  const [confirmId, setConfirmId] = useState(null)

  useEffect(() => {
    refreshShares()
  }, [refreshShares])

  if (!available) return null

  const outgoing = shares.filter((s) => s.direction === 'outgoing')
  const incoming = shares.filter((s) => s.direction === 'incoming')

  const submit = async (e) => {
    e.preventDefault()
    const value = email.trim()
    if (!value) return
    setBusy(true)
    setMessage(null)
    const res = await shareBudget(value)
    setBusy(false)
    if (res.success) {
      setEmail('')
      setMessage({ tone: 'success', text: `${res.share?.member_email || value} can now open your budget.` })
    } else {
      setMessage({ tone: 'error', text: res.error })
    }
  }

  const remove = async (share) => {
    setBusy(true)
    const res = await revokeShare(share.id)
    setBusy(false)
    setConfirmId(null)
    setMessage(
      res.success
        ? { tone: 'success', text: `${share.memberEmail} can no longer open your budget.` }
        : { tone: 'error', text: res.error }
    )
  }

  return (
    <section className="card p-5 sm:p-6" data-testid="sharing-settings">
      <div className="mb-3 flex items-center gap-2.5">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-container text-on-surface-variant">
          <Icon name="group" className="text-[18px]" />
        </span>
        <h2 className="font-display text-headline-sm text-on-surface">Sharing</h2>
      </div>

      {viewingShared ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-body-sm text-on-surface-variant">
            You're in <span className="font-semibold text-on-surface">{current?.detail}</span>'s budget. Only they can
            change who has access to it.
          </p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => switchBudget(user?.id)}>
            Back to my budget
          </button>
        </div>
      ) : (
        <>
          <p className="mb-3 text-body-sm text-on-surface-variant">
            Give someone access to view and edit your budget: accounts, transactions, categories and settings. It's one
            way, so you don't get access to theirs. They need a PennyPig account with this email.
          </p>
          <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row">
            <label htmlFor="share-email" className="sr-only">
              Their email
            </label>
            <input
              id="share-email"
              type="email"
              autoComplete="off"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="their@email.com"
              className="field sm:flex-1"
              data-testid="share-email"
            />
            <button type="submit" className="btn btn-primary" disabled={busy || !email.trim()} data-testid="share-submit">
              <Icon name="person_add" className="text-[18px]" />
              Give access
            </button>
          </form>
          {message && (
            <p
              className={`mt-2 text-body-sm ${message.tone === 'error' ? 'text-status-error' : 'text-status-success'}`}
              role={message.tone === 'error' ? 'alert' : 'status'}
            >
              {message.text}
            </p>
          )}

          {outgoing.length > 0 && (
            <div className="mt-4">
              <p className="mb-1.5 text-label-md text-on-surface-variant">Can open your budget</p>
              <ul data-testid="share-outgoing">
                {outgoing.map((s) => (
                  <li
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-2 border-b border-border-hairline py-2 text-body-sm last:border-0"
                  >
                    <span className="min-w-0 truncate text-on-surface">{s.memberEmail}</span>
                    {confirmId === s.id ? (
                      <span className="flex items-center gap-2">
                        <span className="text-label-md text-on-surface-variant">Remove access?</span>
                        <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={() => remove(s)}>
                          Remove
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmId(null)}>
                          Cancel
                        </button>
                      </span>
                    ) : (
                      <button type="button" className="text-label-md text-status-error" onClick={() => setConfirmId(s.id)}>
                        Remove
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {incoming.length > 0 && (
        <div className="mt-4">
          <p className="mb-1.5 text-label-md text-on-surface-variant">Shared with you</p>
          <ul data-testid="share-incoming">
            {incoming.map((s) => {
              const active = current?.ownerId === s.ownerId
              return (
                <li
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-2 border-b border-border-hairline py-2 text-body-sm last:border-0"
                >
                  <span className="min-w-0 truncate text-on-surface">{s.ownerEmail}</span>
                  {active ? (
                    <span className="text-label-md text-on-surface-variant">Open now</span>
                  ) : (
                    <button type="button" className="text-label-md font-semibold text-primary" onClick={() => switchBudget(s.ownerId)}>
                      Open
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </section>
  )
}
