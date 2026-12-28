import { create } from 'zustand'
import { supabase, isSupabaseConfigured } from '../lib/supabase'
import { useAccountStore } from './accountStore'
import { useTransactionStore } from './transactionStore'
import { useBudgetStore } from './budgetStore'
import {
  getActiveOwnerId,
  mapShare,
  resolveActiveOwner,
  saveOwnerFor,
  savedOwnerFor,
  setActiveOwnerId,
} from '../lib/activeAccount'

async function ensureProfile() {
  if (!supabase) return
  const { error } = await supabase.rpc('ensure_user_defaults')
  if (error) throw error
}

/**
 * Budgets shared with or by this user. `available` is false until the
 * sharing migration is applied, so the app hides sharing instead of erroring.
 */
async function loadShares() {
  if (!supabase) return { shares: [], available: false }
  try {
    const { data, error } = await supabase.rpc('list_budget_shares')
    if (error) return { shares: [], available: false }
    return { shares: (data || []).map(mapShare), available: true }
  } catch {
    return { shares: [], available: false }
  }
}

/**
 * Before any data loads, decide whose budget this browser works on: the one
 * last switched to on this device if it's still shared, else the user's own.
 */
async function prepareActiveBudget(user) {
  const { shares, available } = await loadShares()
  const incoming = shares.filter((s) => s.direction === 'incoming')
  const owner = resolveActiveOwner(user.id, savedOwnerFor(user.id), incoming)
  setActiveOwnerId(owner)
  if (!owner) saveOwnerFor(user.id, null)
  useAuthStore.setState({ shares, sharingAvailable: available, activeOwnerId: owner })
}

// Pages render as soon as the user is known, before their data arrives.
// dataReady stays false until every store has loaded once, so pages can show
// a skeleton instead of a false "no transactions" or a $0 budget. A later
// reload (a token refresh) doesn't reset it, so the page never blanks again.
async function hydrateAppData() {
  try {
    await useTransactionStore.getState().loadData()
    await Promise.all([
      useAccountStore.getState().loadAccounts(),
      useBudgetStore.getState().loadBudgets(),
      useBudgetStore.getState().loadBudgetStart(),
    ])
    await useBudgetStore.getState().loadBudgetHistory()
  } finally {
    useAuthStore.setState({ dataReady: true })
  }
}

export const useAuthStore = create((set) => ({
  user: null,
  loading: true,
  dataReady: false,
  error: null,
  configured: isSupabaseConfigured,

  initAuth: async () => {
    if (!supabase) {
      set({ user: null, loading: false, error: 'Supabase is not configured' })
      return
    }

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession()

      if (session?.user) {
        await ensureProfile()
        await prepareActiveBudget(session.user)
        set({ user: session.user, loading: false, error: null })
        await hydrateAppData()
      } else {
        set({ user: null, loading: false, error: null })
      }

      supabase.auth.onAuthStateChange(async (_event, nextSession) => {
        if (nextSession?.user) {
          await ensureProfile()
          await prepareActiveBudget(nextSession.user)
          set({ user: nextSession.user, loading: false })
          await hydrateAppData()
        } else {
          setActiveOwnerId(null)
          set({ user: null, loading: false, dataReady: false, shares: [], activeOwnerId: null })
          useTransactionStore.setState({
            transactions: [],
            reimbursementMatches: [],
            categories: [],
            accounts: [],
            hydrated: false,
          })
          useAccountStore.setState({ linkedAccounts: [], hydrated: false })
          useBudgetStore.setState({ budgets: {}, budgetIds: {}, hydrated: false, budgetStartMonth: null, startChosen: false })
        }
      })
    } catch (err) {
      set({ error: err.message, loading: false })
    }
  },

  signUp: async (email, password) => {
    if (!supabase) {
      const message = 'Supabase is not configured'
      set({ error: message, loading: false })
      return { success: false, error: message }
    }

    set({ loading: true, error: null })
    try {
      const { data, error } = await supabase.auth.signUp({ email, password })
      if (error) throw error
      // With email confirmation on, Supabase returns a user but no session.
      // Profile defaults need an authenticated session, so wait for sign-in.
      if (!data.session) {
        set({ user: null, loading: false })
        return { success: true, needsConfirmation: true }
      }
      await ensureProfile()
      await prepareActiveBudget(data.user)
      await hydrateAppData()
      set({ user: data.user, loading: false })
      return { success: true }
    } catch (err) {
      set({ error: err.message, loading: false })
      return { success: false, error: err.message }
    }
  },

  signIn: async (email, password) => {
    if (!supabase) {
      const message = 'Supabase is not configured'
      set({ error: message, loading: false })
      return { success: false, error: message }
    }

    set({ loading: true, error: null })
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) throw error
      await ensureProfile()
      await prepareActiveBudget(data.user)
      await hydrateAppData()
      set({ user: data.user, loading: false })
      return { success: true }
    } catch (err) {
      set({ error: err.message, loading: false })
      return { success: false, error: err.message }
    }
  },

  signOut: async () => {
    if (!supabase) {
      set({ user: null, loading: false })
      return { success: true }
    }

    set({ loading: true, error: null })
    try {
      const { error } = await supabase.auth.signOut()
      if (error) throw error
      setActiveOwnerId(null)
      set({ user: null, loading: false, dataReady: false, shares: [], activeOwnerId: null })
      return { success: true }
    } catch (err) {
      set({ error: err.message, loading: false })
      return { success: false, error: err.message }
    }
  },

  clearError: () => set({ error: null }),

  // ---- Sharing -----------------------------------------------------------

  /** Shares this user is part of (outgoing: you gave access; incoming: you have access). */
  shares: [],
  sharingAvailable: false,
  /** Owner of the budget being viewed, or null for your own. */
  activeOwnerId: null,

  refreshShares: async () => {
    const { shares, available } = await loadShares()
    set({ shares, sharingAvailable: available })
    return shares
  },

  /** Gives the person with this email access to your budget. */
  shareBudget: async (email) => {
    if (!supabase) return { success: false, error: 'Supabase is not configured' }
    const { data, error } = await supabase.rpc('share_my_budget', { p_email: email })
    if (error) return { success: false, error: error.message }
    await useAuthStore.getState().refreshShares()
    return { success: true, share: data }
  },

  /** Takes access away. Only the budget's owner can. */
  revokeShare: async (shareId) => {
    if (!supabase) return { success: false, error: 'Supabase is not configured' }
    const { data, error } = await supabase.rpc('revoke_budget_share', { p_share_id: shareId })
    if (error) return { success: false, error: error.message }
    await useAuthStore.getState().refreshShares()
    return { success: Boolean(data), error: data ? null : 'That access was already removed.' }
  },

  /**
   * Opens another budget: null or your own id for yours, or an owner who
   * shared with you. Reloads the app so nothing from the last budget lingers
   * in any screen.
   */
  switchBudget: (ownerId) => {
    const user = useAuthStore.getState().user
    if (!user) return
    const next = ownerId && ownerId !== user.id ? ownerId : null
    if (next === getActiveOwnerId()) return
    saveOwnerFor(user.id, next)
    if (typeof window !== 'undefined') window.location.assign('/')
  },
}))
