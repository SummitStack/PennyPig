/**
 * Whose budget this browser is working on.
 *
 * Someone can give another PennyPig user access to their budget (one way).
 * While the person with access views that budget, every request to Supabase
 * and to our server routes carries ACCOUNT_HEADER with the owner's id, and the
 * database (public.acting_user_id) only honours it when that owner shared with
 * the signed-in user. With nothing set, requests act on the user's own budget
 * exactly as before, and no header is sent.
 */

export const ACCOUNT_HEADER = 'x-pennypig-account'
const STORAGE_KEY = 'pennypig.activeBudget'

let activeOwnerId = null

/** The owner's id while viewing a shared budget, or null for your own. */
export function getActiveOwnerId() {
  return activeOwnerId
}

export function setActiveOwnerId(ownerId) {
  activeOwnerId = ownerId || null
}

/** Headers to add to a request for the active budget. */
export function accountHeaders() {
  return activeOwnerId ? { [ACCOUNT_HEADER]: activeOwnerId } : {}
}

/** Adds the header to fetch init options (Headers, array or plain object). */
export function withAccountHeader(init = {}) {
  const headers = new Headers(init.headers || {})
  if (activeOwnerId) headers.set(ACCOUNT_HEADER, activeOwnerId)
  else headers.delete(ACCOUNT_HEADER)
  return { ...init, headers }
}

function readAll() {
  if (typeof window === 'undefined') return {}
  try {
    return JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}') || {}
  } catch {
    return {}
  }
}

/** The budget this login last switched to on this device, or null. */
export function savedOwnerFor(userId) {
  if (!userId) return null
  const id = readAll()[userId]
  return typeof id === 'string' && id !== userId ? id : null
}

/** Remembers the choice per login, so another person on the same device starts on their own. */
export function saveOwnerFor(userId, ownerId) {
  if (typeof window === 'undefined' || !userId) return
  const all = readAll()
  if (ownerId && ownerId !== userId) all[userId] = ownerId
  else delete all[userId]
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(all))
  } catch {
    // Private mode or full storage: the switch still works until reload.
  }
}

/**
 * Picks the budget to open: the saved one if its share still exists,
 * otherwise the user's own (null).
 */
export function resolveActiveOwner(userId, saved, incomingShares) {
  if (!saved || saved === userId) return null
  return (incomingShares || []).some((s) => s.ownerId === saved) ? saved : null
}

/** Maps a list_budget_shares() row. */
export function mapShare(row) {
  return {
    id: row.id,
    direction: row.direction,
    ownerId: row.owner_id,
    ownerEmail: row.owner_email || '',
    memberId: row.member_id,
    memberEmail: row.member_email || '',
    createdAt: row.created_at,
  }
}

/** "alison.gallup.ag@gmail.com" -> "alison.gallup.ag" for tight spaces. */
export function shortEmail(email) {
  return String(email || '').split('@')[0] || email || ''
}
