import { createClient } from '@supabase/supabase-js'
import { getActiveOwnerId, withAccountHeader } from './activeAccount'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey)

if (!isSupabaseConfigured && typeof window !== 'undefined') {
  console.warn(
    'Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY. Auth will be unavailable.'
  )
}

// Every request names the budget being viewed when it's someone else's
// (see lib/activeAccount.js); the database checks that it was shared.
const accountFetch = (input, init) => fetch(input, withAccountHeader(init))

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, { global: { fetch: accountFetch } })
  : null

/**
 * Whose rows a write belongs to: the owner of a shared budget while viewing
 * it, otherwise the signed-in user. Returns { id } or null when signed out.
 */
export async function getActingUser() {
  if (!supabase) return null
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null
  const ownerId = getActiveOwnerId()
  return ownerId ? { id: ownerId, email: null, signedInAs: user } : user
}
