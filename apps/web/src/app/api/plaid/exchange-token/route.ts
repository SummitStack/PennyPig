import { NextRequest, NextResponse } from 'next/server'
import { plaidRequest } from '../../../../lib/plaid'
import { recordStartingBalances, syncTransactionsForAccounts } from '../../../../lib/plaidSync'
import {
  ensureUserProfile,
  mapPlaidAccountType,
  plaidAccountOnBudget,
  requireAuthedClient,
  serviceRoleClient,
} from '../../../../lib/supabaseServer'

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuthedClient(request)
    if (auth.error) return auth.error

    const { user, supabase, ownerId } = auth
    await ensureUserProfile(supabase, user)

    const { public_token } = await request.json()
    if (!public_token) {
      return NextResponse.json({ error: 'Missing public_token' }, { status: 400 })
    }

    const { response, data } = await plaidRequest('/item/public_token/exchange', {
      public_token,
    })

    if (!response.ok) {
      throw new Error(data.error_message || 'Token exchange failed')
    }

    const accessToken = data.access_token as string
    const itemId = data.item_id as string

    const { data: itemRow, error: itemError } = await supabase.rpc('upsert_plaid_item', {
      p_item_id: itemId,
      p_access_token: accessToken,
      p_institution_id: null,
      p_institution_name: 'Plaid Connected',
    })

    if (itemError) throw new Error(itemError.message)
    if (!itemRow?.id) throw new Error('Failed to save Plaid item')

    const accountsResult = await plaidRequest('/accounts/get', {
      access_token: accessToken,
    })

    if (!accountsResult.response.ok) {
      throw new Error(accountsResult.data.error_message || 'Failed to fetch accounts')
    }

    const plaidAccounts = accountsResult.data.accounts || []
    const accountRows = plaidAccounts.map((account: any) => ({
      user_id: ownerId,
      plaid_item_id: itemRow.id,
      plaid_account_id: account.account_id,
      name: account.name || account.official_name || 'Account',
      account_type: mapPlaidAccountType(account.type, account.subtype),
      balance: account.balances?.current ?? 0,
      mask: account.mask || null,
      institution_name: itemRow.institution_name,
      is_manual: false,
      on_budget: plaidAccountOnBudget(account.type),
      last_synced: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }))

    const { data: savedAccounts, error: accountsError } = await supabase
      .from('accounts')
      .upsert(accountRows, { onConflict: 'plaid_account_id' })
      .select('*')

    if (accountsError) throw new Error(accountsError.message)

    let syncedTransactions = 0
    let historyReady = false
    try {
      const result = await syncTransactionsForAccounts(
        supabase,
        ownerId,
        accessToken,
        savedAccounts || [],
        { plaidItemId: itemRow.id, stateClient: serviceRoleClient() }
      )
      syncedTransactions = result.synced
      historyReady = result.historyReady
    } catch (syncErr) {
      console.error('Initial sync warning:', syncErr)
    }

    // Balance from before the imported window becomes a "Starting balance"
    // entry, so existing cash reaches Ready to Assign. Plaid often hasn't
    // pulled the history yet right after linking; then the next sync (or the
    // daily one) records it, so the history isn't counted twice.
    if (historyReady) {
      try {
        await recordStartingBalances(
          supabase,
          ownerId,
          (savedAccounts || []).map((a: { id: string }) => a.id)
        )
      } catch (startErr) {
        console.error('Starting balance warning:', startErr)
      }
    }

    return NextResponse.json({
      success: true,
      item_id: itemId,
      accounts: savedAccounts || [],
      synced_transactions: syncedTransactions,
    })
  } catch (err) {
    console.error('Token exchange error:', err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Token exchange failed' },
      { status: 500 }
    )
  }
}
