import { createClient, SupabaseClient, User } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'

export type AuthedRequest = {
  user: User
  token: string
  supabase: SupabaseClient
  /**
   * Whose budget the request acts on: the signed-in user, or the owner of a
   * budget shared with them when the browser names it in ACCOUNT_HEADER. Use
   * this, not user.id, for every row read or written.
   */
  ownerId: string
  error: null
}

export const ACCOUNT_HEADER = 'x-pennypig-account'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function requireAuthedClient(
  request: NextRequest
): Promise<AuthedRequest | { user: null; token: null; supabase: null; ownerId: null; error: NextResponse }> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  if (!supabaseUrl || !supabaseAnonKey) {
    return {
      user: null,
      token: null,
      supabase: null,
      ownerId: null,
      error: NextResponse.json(
        { error: 'Supabase is not configured on the server' },
        { status: 500 }
      ),
    }
  }

  const authHeader = request.headers.get('authorization')
  const token = authHeader?.startsWith('Bearer ')
    ? authHeader.slice('Bearer '.length)
    : null

  if (!token) {
    return {
      user: null,
      token: null,
      supabase: null,
      ownerId: null,
      error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
    }
  }

  const requested = request.headers.get(ACCOUNT_HEADER)?.trim() || null
  if (requested && !UUID_RE.test(requested)) {
    return {
      user: null,
      token: null,
      supabase: null,
      ownerId: null,
      error: NextResponse.json({ error: 'You no longer have access to that budget.' }, { status: 403 }),
    }
  }

  // The header goes on to Supabase too, so the database's row rules apply to
  // the same budget this route works on.
  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
        ...(requested ? { [ACCOUNT_HEADER]: requested } : {}),
      },
    },
  })

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser(token)

  if (error || !user) {
    return {
      user: null,
      token: null,
      supabase: null,
      ownerId: null,
      error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
    }
  }

  let ownerId = user.id
  if (requested && requested !== user.id) {
    // The database decides: acting_user_id() is the owner only when that
    // owner shared their budget with this user, and null otherwise.
    const { data: acting, error: actingError } = await supabase.rpc('acting_user_id')
    if (actingError || String(acting || '').toLowerCase() !== requested.toLowerCase()) {
      return {
        user: null,
        token: null,
        supabase: null,
        ownerId: null,
        error: NextResponse.json({ error: 'You no longer have access to that budget.' }, { status: 403 }),
      }
    }
    ownerId = requested
  }

  return { user, token, supabase, ownerId, error: null }
}

/**
 * A server-only client with the service role, or null when
 * SUPABASE_SERVICE_ROLE_KEY isn't set. Never import this into browser code.
 * Callers must filter by the signed-in user's id themselves.
 */
export function serviceRoleClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
}

/** Ensure public.users + default categories via security-definer RPC. */
export async function ensureUserProfile(supabase: SupabaseClient, _user?: User) {
  const { error } = await supabase.rpc('ensure_user_defaults')
  if (error) throw new Error(error.message)
}

// Plaid investment subtypes, for the rare account that arrives without its type.
const INVESTMENT_SUBTYPES =
  /^(401a|401k|403b|457b|529|brokerage|ira|roth|roth 401k|sep ira|simple ira|sarsep|keogh|retirement|pension|profit sharing plan|stock plan|mutual fund|non-taxable brokerage account|education savings account|ugma|utma|crypto exchange|variable annuity|fixed annuity|other annuity|isa|sipp|tfsa|rrsp|rrif|resp|rdsp|lira|lif|lrif|lrsp|prif|rlif|qshr|gic|trust)$/

export function mapPlaidAccountType(type?: string, subtype?: string) {
  const kind = String(type || '').toLowerCase()
  const value = (subtype || type || 'other').toLowerCase()
  // Brokerage and retirement accounts count toward net worth but aren't budgeted.
  // Before this they were saved as 'other'. An HSA with only a depository type
  // stays cash, since that's the money people spend from.
  if (kind === 'investment' || kind === 'brokerage') return 'investment'
  if (!kind && INVESTMENT_SUBTYPES.test(value)) return 'investment'
  // Mortgages, student, auto and other loans are debts. Before this they fell
  // through to 'other' and counted toward net worth as money the user has.
  if (kind === 'loan' || /mortgage|loan|student|auto|home equity|line of credit/.test(value)) {
    return value.includes('credit card') ? 'credit' : 'loan'
  }
  if (kind === 'credit' || value.includes('credit')) return 'credit'
  if (value.includes('saving')) return 'savings'
  if (value.includes('checking')) return 'checking'
  if (value.includes('debit') || value === 'depository') return 'debit'
  return 'other'
}

/** Loans and investments are tracked for net worth but kept out of the budget. */
export function plaidAccountOnBudget(type?: string) {
  const kind = String(type || '').toLowerCase()
  return kind !== 'loan' && kind !== 'investment' && kind !== 'brokerage'
}
