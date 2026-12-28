import { afterEach, describe, expect, it } from 'vitest'
import {
  ACCOUNT_HEADER,
  accountHeaders,
  mapShare,
  resolveActiveOwner,
  setActiveOwnerId,
  shortEmail,
  withAccountHeader,
} from '../src/lib/activeAccount'
import { activeChoice, budgetChoices } from '../src/lib/budgetChoices'

const ALISON = 'aaaaaaaa-0000-0000-0000-000000000001'
const JEN = 'bbbbbbbb-0000-0000-0000-000000000002'

const incoming = [{ id: 's1', direction: 'incoming', ownerId: ALISON, ownerEmail: 'alison@x.com', memberId: JEN, memberEmail: 'jen@x.com' }]

afterEach(() => setActiveOwnerId(null))

describe('account header', () => {
  it('sends nothing for your own budget', () => {
    expect(accountHeaders()).toEqual({})
    const h = withAccountHeader({ headers: { Authorization: 'Bearer t' } }).headers
    expect(h.get(ACCOUNT_HEADER)).toBeNull()
    expect(h.get('Authorization')).toBe('Bearer t')
  })

  it("names the owner while viewing a shared budget, keeping other headers", () => {
    setActiveOwnerId(ALISON)
    expect(accountHeaders()).toEqual({ [ACCOUNT_HEADER]: ALISON })
    const h = withAccountHeader({ headers: new Headers({ apikey: 'k' }) }).headers
    expect(h.get(ACCOUNT_HEADER)).toBe(ALISON)
    expect(h.get('apikey')).toBe('k')
  })

  it('drops a stale header once you switch back', () => {
    setActiveOwnerId(null)
    const h = withAccountHeader({ headers: { [ACCOUNT_HEADER]: ALISON } }).headers
    expect(h.get(ACCOUNT_HEADER)).toBeNull()
  })
})

describe('resolveActiveOwner', () => {
  it('opens a saved shared budget only while the share exists', () => {
    expect(resolveActiveOwner(JEN, ALISON, incoming)).toBe(ALISON)
    expect(resolveActiveOwner(JEN, ALISON, [])).toBeNull()
  })
  it('falls back to your own budget', () => {
    expect(resolveActiveOwner(JEN, null, incoming)).toBeNull()
    expect(resolveActiveOwner(JEN, JEN, incoming)).toBeNull()
    expect(resolveActiveOwner(JEN, 'someone-else', incoming)).toBeNull()
  })
})

describe('budgetChoices', () => {
  const jen = { id: JEN, email: 'jen@x.com' }

  it('lists your own budget first, then shared ones', () => {
    const c = budgetChoices(jen, incoming, null)
    expect(c.map((x) => x.label)).toEqual(['My budget', "alison's budget"])
    expect(activeChoice(c).own).toBe(true)
  })

  it('marks the shared budget being viewed', () => {
    const c = budgetChoices(jen, incoming, ALISON)
    expect(activeChoice(c).ownerId).toBe(ALISON)
    expect(c[0].active).toBe(false)
  })

  it("leaves out budgets you shared out: one way, so they aren't yours to open", () => {
    const outgoing = [{ id: 's2', direction: 'outgoing', ownerId: JEN, ownerEmail: 'jen@x.com', memberId: ALISON, memberEmail: 'alison@x.com' }]
    expect(budgetChoices(jen, outgoing, null)).toHaveLength(1)
  })

  it('is empty when signed out', () => {
    expect(budgetChoices(null, incoming, null)).toEqual([])
  })
})

describe('helpers', () => {
  it('maps a list_budget_shares row', () => {
    expect(
      mapShare({ id: 's', direction: 'incoming', owner_id: ALISON, owner_email: 'a@x.com', member_id: JEN, member_email: 'j@x.com', created_at: 't' })
    ).toEqual({ id: 's', direction: 'incoming', ownerId: ALISON, ownerEmail: 'a@x.com', memberId: JEN, memberEmail: 'j@x.com', createdAt: 't' })
  })
  it('shortens an email for tight spaces', () => {
    expect(shortEmail('alison.gallup.ag@gmail.com')).toBe('alison.gallup.ag')
  })
})

import { buildIsStale } from '../src/lib/appVersion'

describe('buildIsStale', () => {
  it('flags a tab running an older deploy', () => {
    expect(buildIsStale('abc', 'def')).toBe(true)
    expect(buildIsStale('abc', 'abc')).toBe(false)
  })
  it('never flags local builds or unknown versions', () => {
    expect(buildIsStale('dev', 'def')).toBe(false)
    expect(buildIsStale('abc', 'dev')).toBe(false)
    expect(buildIsStale('abc', undefined)).toBe(false)
  })
})
