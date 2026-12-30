import { describe, expect, test } from 'vitest'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { availableStatus, targetFunded, targetShortfall } from '../src/lib/targetStatus'
import { CategoryRowContent } from '../src/components/Budget/BudgetAllocationTable'

const monthly = (amount) => ({ targetType: 'monthly', amount })

describe('targetFunded', () => {
  test('monthly spending target counts leftover from last month', () => {
    expect(targetFunded({ target: monthly(75), assigned: 0, carryover: 75 })).toBe(75)
    expect(targetFunded({ target: monthly(400), assigned: 350, carryover: 50 })).toBe(400)
  })
  test('savings goals and other target types count only this month', () => {
    expect(targetFunded({ target: monthly(200), assigned: 0, carryover: 1000, isSavingsGoal: true })).toBe(0)
    expect(targetFunded({ target: { targetType: 'by_date', amount: 1200 }, assigned: 100, carryover: 500 })).toBe(100)
    expect(targetFunded({ target: { targetType: 'percent_income', percent: 25 }, assigned: 50, carryover: 90 })).toBe(50)
  })
  test('negative carryover does not count against the target', () => {
    expect(targetFunded({ target: monthly(100), assigned: 100, carryover: -30 })).toBe(100)
  })
})

describe('targetShortfall', () => {
  test('gap to the target, or 0', () => {
    expect(targetShortfall({ needed: 400, funded: 350 })).toBe(50)
    expect(targetShortfall({ needed: 400, funded: 400 })).toBe(0)
    expect(targetShortfall({ needed: 0, funded: 0 })).toBe(0)
  })
})

describe('availableStatus (the YNAB example)', () => {
  const tone = (args) => {
    const s = availableStatus(args)
    return `${s.tone}${s.check ? '+check' : ''}`
  }
  test('Rent: funded and fully spent is grey with a check', () => {
    expect(tone({ available: 0, needed: 1600, funded: 1600, hasTarget: true })).toBe('spent+check')
  })
  test('Groceries: funded with money left is green with a check', () => {
    expect(tone({ available: 300, needed: 400, funded: 400, hasTarget: true })).toBe('funded+check')
  })
  test("Sam's Fun Money: met from leftover with $0 assigned", () => {
    const funded = targetFunded({ target: monthly(75), assigned: 0, carryover: 75 })
    expect(tone({ available: 75, needed: 75, funded, hasTarget: true })).toBe('funded+check')
  })
  test('money but no target is green without a check', () => {
    expect(tone({ available: 250.34 })).toBe('available')
  })
  test('nothing and no target is grey without a check', () => {
    expect(tone({ available: 0 })).toBe('zero')
  })
  test('underfunded target is yellow, with or without money in it', () => {
    expect(tone({ available: 30, needed: 100, funded: 30, hasTarget: true })).toBe('underfunded')
    expect(tone({ available: 0, needed: 100, funded: 0, hasTarget: true })).toBe('underfunded')
  })
  test('overspent is red, or orange when only on a credit card', () => {
    expect(tone({ available: -20, needed: 100, funded: 100, hasTarget: true })).toBe('overspent')
    expect(tone({ available: -20, creditOnly: true })).toBe('credit')
  })
  test('a target that asks for nothing this month gets no check', () => {
    expect(tone({ available: 40, needed: 0, funded: 0, hasTarget: true })).toBe('available')
  })
})

describe('budget row pill', () => {
  const row = (props) =>
    renderToStaticMarkup(
      h(CategoryRowContent, {
        category: { id: 'c', name: 'Groceries', type: 'expense' },
        depth: 1,
        role: 'category',
        isGroup: false,
        budgeted: 400,
        activity: 100,
        carryover: 0,
        hasTarget: true,
        editingCell: null,
        manageMode: false,
        ...props,
      })
    )
  const toneOf = (html) => html.match(/data-tone="([a-z]+)"/)?.[1]

  test('funded row shows a green pill with a check', () => {
    const html = row({ available: 300, funding: { needed: 400, funded: 400, hasTarget: true } })
    expect(toneOf(html)).toBe('funded')
    expect(html).toContain('Target funded')
    expect(html).toContain('bg-status-success/15')
  })
  test('underfunded row shows yellow and no check', () => {
    const html = row({ available: 100, funding: { needed: 400, funded: 100, hasTarget: true } })
    expect(toneOf(html)).toBe('underfunded')
    expect(html).not.toContain('sr-only')
  })
  test('overspent row keeps the cover button', () => {
    const html = row({ available: -12, funding: null, hasTarget: false })
    expect(toneOf(html)).toBe('overspent')
    expect(html).toContain('Cover overspending')
  })
  test('group rows and manage mode show no pill', () => {
    expect(row({ isGroup: true, available: 300 })).not.toContain('available-pill')
    expect(row({ manageMode: true, available: 300 })).not.toContain('available-pill')
  })
})
