import { create } from 'zustand'
import { supabase } from '../lib/supabase'

/**
 * Settings kept in users.preferences (jsonb), so new features need no
 * migration: payday plan, weekly review progress, privacy mode.
 * Writes re-read the row first and merge, so keys other screens own
 * (budgetStartMonth) are kept.
 */
export const usePrefsStore = create((set, get) => ({
  prefs: {},
  loaded: false,

  load: async () => {
    if (!supabase) return set({ loaded: true })
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) return set({ loaded: true })
    const { data } = await supabase.from('users').select('preferences').eq('id', user.id).maybeSingle()
    set({ prefs: data?.preferences || {}, loaded: true })
  },

  /** Merge `patch` into the saved preferences. A key set to undefined is removed. */
  save: async (patch) => {
    const next = { ...get().prefs, ...patch }
    for (const [k, v] of Object.entries(patch)) if (v === undefined) delete next[k]
    set({ prefs: next })
    if (!supabase) return { success: true }
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) return { success: false, error: 'Not signed in' }
    const { data } = await supabase.from('users').select('preferences').eq('id', user.id).maybeSingle()
    const merged = { ...(data?.preferences || {}), ...patch }
    for (const [k, v] of Object.entries(patch)) if (v === undefined) delete merged[k]
    const { error } = await supabase.from('users').update({ preferences: merged }).eq('id', user.id)
    if (error) return { success: false, error: error.message }
    set({ prefs: merged })
    return { success: true }
  },
}))
