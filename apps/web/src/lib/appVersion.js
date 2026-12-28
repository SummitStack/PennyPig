/**
 * Tells whether this tab runs an older deploy than the one that's live.
 * PennyPig is a single-page app, so a tab that stays open (signing out and
 * back in included) keeps the code it first loaded until it reloads.
 */

export const LOADED_BUILD = process.env.NEXT_PUBLIC_BUILD_ID || 'dev'

/** True when both builds are known and differ. 'dev' never counts as stale. */
export function buildIsStale(loaded, live) {
  if (!loaded || !live || loaded === 'dev' || live === 'dev') return false
  return loaded !== live
}

export async function isAppStale() {
  if (typeof window === 'undefined') return false
  try {
    const res = await fetch('/api/version', { cache: 'no-store' })
    if (!res.ok) return false
    const { build } = await res.json()
    return buildIsStale(LOADED_BUILD, build)
  } catch {
    return false
  }
}
