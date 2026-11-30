import { useEffect, useMemo } from 'react'
import { useTransactionStore } from '../../store/transactionStore'
import { useBudgetStore } from '../../store/budgetStore'
import { useRecurringStore } from '../../store/recurringStore'
import { usePrefsStore } from '../../store/prefsStore'
import { getLeafCategories, isUnderSavingsGoals } from '../../lib/categories'
import { safeToSpend } from '../../lib/cashFlow'
import { currentMonthKey, todayLocal } from '../../lib/money'

/** Loads recurring items and saved preferences once, for the cards that need them. */
export function useInsightData() {
  const recurring = useRecurringStore()
  const prefs = usePrefsStore()
  useEffect(() => {
    if (!recurring.loaded) recurring.load()
  }, [recurring.loaded]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!prefs.loaded) prefs.load()
  }, [prefs.loaded]) // eslint-disable-line react-hooks/exhaustive-deps
  return { recurring, prefs }
}

/** Everyday spending categories: not savings goals, not card payments. */
export function spendingLeaves(categories) {
  return getLeafCategories(categories, 'expense').filter(
    (c) => !isUnderSavingsGoals(categories, c) && !c.isCcPayment
  )
}

/** Safe to spend for the rest of this month, recomputed when the budget changes. */
export function useSafeToSpend() {
  const categories = useTransactionStore((s) => s.categories)
  const transactions = useTransactionStore((s) => s.transactions)
  const budgets = useBudgetStore((s) => s.budgets)
  const { recurring } = useInsightData()
  const items = recurring.items
  return useMemo(() => {
    const leaves = spendingLeaves(categories)
    const month = currentMonthKey()
    const get = useBudgetStore.getState().getAvailableFor
    const result = safeToSpend({
      spendingIds: leaves.map((c) => c.id),
      availableFor: (id) => get(id, month),
      recurring: items,
      today: todayLocal(),
    })
    return { ...result, nameOf: (id) => categories.find((c) => c.id === id)?.name || 'a category' }
  }, [categories, transactions, budgets, items])
}
