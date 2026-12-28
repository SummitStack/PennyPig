import { shortEmail } from './activeAccount'

/**
 * The budgets this login can open: its own first, then each one shared with
 * it. Pure, so it's tested without a browser.
 */
export function budgetChoices(user, shares, activeOwnerId) {
  if (!user) return []
  const own = {
    ownerId: user.id,
    own: true,
    label: 'My budget',
    detail: user.email || '',
    active: !activeOwnerId || activeOwnerId === user.id,
  }
  const shared = (shares || [])
    .filter((s) => s.direction === 'incoming' && s.ownerId !== user.id)
    .map((s) => ({
      ownerId: s.ownerId,
      own: false,
      label: `${shortEmail(s.ownerEmail)}'s budget`,
      detail: s.ownerEmail,
      active: activeOwnerId === s.ownerId,
    }))
  return [own, ...shared]
}

/** The entry being viewed, or the user's own when nothing matches. */
export function activeChoice(choices) {
  return choices.find((c) => c.active) || choices[0] || null
}
