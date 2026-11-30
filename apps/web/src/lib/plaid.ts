const PLAID_HOSTS: Record<string, string> = {
  sandbox: 'sandbox.plaid.com',
  development: 'development.plaid.com',
  production: 'production.plaid.com',
}

export function getPlaidConfig() {
  const clientId = process.env.PLAID_CLIENT_ID
  const secret = process.env.PLAID_SECRET
  const env = process.env.PLAID_ENV || 'sandbox'

  if (!clientId || !secret) {
    throw new Error('Missing PLAID_CLIENT_ID or PLAID_SECRET environment variables')
  }

  const host = PLAID_HOSTS[env] || PLAID_HOSTS.sandbox

  return { clientId, secret, env, host }
}

/**
 * Which Plaid environment an access token belongs to, from its prefix
 * (access-sandbox-…, access-production-…), or null when it can't tell.
 */
export function plaidTokenEnv(accessToken: string | null | undefined): string | null {
  const match = /^access-(sandbox|development|production)-/.exec(accessToken || '')
  return match ? match[1] : null
}

/**
 * A token made in another Plaid environment (a sandbox test bank once the app
 * runs on production keys) can never sync. Throws a plain error for it instead
 * of calling Plaid.
 */
export function assertTokenMatchesEnv(accessToken: string | null | undefined): void {
  const tokenEnv = plaidTokenEnv(accessToken)
  const env = process.env.PLAID_ENV || 'sandbox'
  if (tokenEnv && tokenEnv !== env) {
    throw new PlaidApiError(
      'ENVIRONMENT_MISMATCH',
      tokenEnv === 'sandbox'
        ? "This was Plaid's test bank, so it can't sync. Remove it and connect your real bank."
        : `This bank was linked in Plaid ${tokenEnv} and can't sync here.`
    )
  }
}

export async function plaidRequest(path: string, body: Record<string, unknown>) {
  const { clientId, secret, host } = getPlaidConfig()

  const response = await fetch(`https://${host}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: clientId,
      secret,
      ...body,
    }),
  })

  const data = await response.json()
  return { response, data }
}

/**
 * Plaid errors that mean the bank connection itself needs the user: they have
 * to sign in to their bank again through Plaid Link (update mode). Retrying a
 * sync can't fix these.
 */
const RECONNECT_CODES = new Set([
  'ITEM_LOGIN_REQUIRED',
  'PENDING_EXPIRATION',
  'PENDING_DISCONNECT',
  'INVALID_UPDATED_USERNAME',
  'USER_PERMISSION_REVOKED',
  'ACCESS_NOT_GRANTED',
])

export class PlaidApiError extends Error {
  code: string | null
  needsReconnect: boolean

  constructor(code: string | null, message: string) {
    super(message)
    this.name = 'PlaidApiError'
    this.code = code
    this.needsReconnect = Boolean(code && RECONNECT_CODES.has(code))
  }
}

/** Plain-language text for a Plaid error, instead of Plaid's own wording. */
export function friendlyPlaidMessage(code: string | null, fallback: string): string {
  if (code && RECONNECT_CODES.has(code)) {
    return 'Your bank needs you to sign in again before PennyPig can sync. Tap Reconnect.'
  }
  switch (code) {
    case 'INSTITUTION_DOWN':
    case 'INSTITUTION_NOT_RESPONDING':
    case 'INSTITUTION_NO_LONGER_SUPPORTED':
      return 'Your bank is not responding right now. Try again later.'
    case 'PRODUCT_NOT_READY':
      return 'Your bank is still preparing transactions. Try again in a few minutes.'
    case 'RATE_LIMIT_EXCEEDED':
      return 'Too many sync requests. Wait a minute and try again.'
    default:
      return fallback
  }
}

/** Throws a PlaidApiError when a Plaid response failed. */
export function assertPlaidOk(
  response: Response,
  data: { error_code?: string; error_message?: string },
  fallback: string
): void {
  if (response.ok) return
  const code = data?.error_code || null
  throw new PlaidApiError(code, friendlyPlaidMessage(code, data?.error_message || fallback))
}
