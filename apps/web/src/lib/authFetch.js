import { supabase } from './supabase'
import { accountHeaders } from './activeAccount'

/**
 * Authenticated fetch that attaches the current Supabase session JWT when
 * available, and names the shared budget being viewed (server routes check
 * the share before acting on it).
 */
export async function authFetch(url, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...accountHeaders(),
    ...(options.headers || {}),
  }

  if (supabase) {
    const {
      data: { session },
    } = await supabase.auth.getSession()
    if (session?.access_token) {
      headers.Authorization = `Bearer ${session.access_token}`
    }
  }

  return fetch(url, {
    ...options,
    headers,
  })
}
