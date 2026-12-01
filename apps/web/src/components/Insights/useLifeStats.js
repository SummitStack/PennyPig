import { useMemo } from 'react'
import { useTransactionStore } from '../../store/transactionStore'
import { useAccountStore } from '../../store/accountStore'
import { useBudgetStore } from '../../store/budgetStore'
import { useInsightData } from './useInsights'
import { daysAhead } from '../../lib/daysAhead'
import { topMerchants } from '../../lib/merchants'
import { foodCostPerPerson, suggestFoodCategoryIds } from '../../lib/foodCost'
import { experienceSummary } from '../../lib/experiences'
import { currentMonthKey, todayLocal } from '../../lib/money'
import { monthBounds } from '../../lib/reportMath'

/** Saved settings for the stat cards, with defaults filled in. */
export function useStatPrefs() {
  const { prefs } = useInsightData()
  const categories = useTransactionStore((s) => s.categories)
  const p = prefs.prefs || {}
  return useMemo(
    () => ({
      loaded: prefs.loaded,
      save: prefs.save,
      householdSize: p.householdSize ? Number(p.householdSize) : null,
      foodCategoryIds: Array.isArray(p.foodCategoryIds) ? p.foodCategoryIds : suggestFoodCategoryIds(categories),
      foodPicked: Array.isArray(p.foodCategoryIds),
      experienceCategoryIds: Array.isArray(p.experienceCategoryIds) ? p.experienceCategoryIds : [],
      experienceTxns: p.experienceTxns && typeof p.experienceTxns === 'object' ? p.experienceTxns : {},
      merchantsHidden: Array.isArray(p.merchantsHidden) ? p.merchantsHidden : [],
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [prefs.loaded, prefs.prefs, categories]
  )
}

export function useSplitsByTxn() {
  const splits = useTransactionStore((s) => s.splits)
  return useMemo(() => {
    const map = {}
    for (const s of splits || []) {
      if (!map[s.transactionId]) map[s.transactionId] = []
      map[s.transactionId].push(s)
    }
    return map
  }, [splits])
}

export function useDaysAhead() {
  const transactions = useTransactionStore((s) => s.transactions)
  const categories = useTransactionStore((s) => s.categories)
  const accounts = useAccountStore((s) => s.linkedAccounts)
  return useMemo(
    () => daysAhead({ transactions, accounts, categories, today: todayLocal() }),
    [transactions, accounts, categories]
  )
}

export function useTopMerchants({ from, to, limit = 10 } = {}) {
  const transactions = useTransactionStore((s) => s.transactions)
  const categories = useTransactionStore((s) => s.categories)
  const { recurring } = useInsightData()
  const prefs = useStatPrefs()
  // Default: this month so far, against the same number of days before it.
  const today = todayLocal()
  const range = from && to ? { from, to } : { from: monthBounds(currentMonthKey()).from, to: today }
  return useMemo(
    () =>
      topMerchants({
        transactions,
        categories,
        recurring: recurring.items,
        hidden: prefs.merchantsHidden,
        from: range.from,
        to: range.to,
        today: todayLocal(),
        limit,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [transactions, categories, recurring.items, prefs.merchantsHidden, range.from, range.to, limit]
  )
}

export function useFoodCost() {
  const transactions = useTransactionStore((s) => s.transactions)
  const categories = useTransactionStore((s) => s.categories)
  const splitsByTxn = useSplitsByTxn()
  const month = useBudgetStore((s) => s.currentMonth)
  const prefs = useStatPrefs()
  const data = useMemo(
    () =>
      foodCostPerPerson({
        transactions,
        categories,
        splitsByTxn,
        foodIds: prefs.foodCategoryIds,
        people: prefs.householdSize || 1,
        month,
        today: todayLocal(),
      }),
    [transactions, categories, splitsByTxn, prefs.foodCategoryIds, prefs.householdSize, month]
  )
  return { ...data, prefs }
}

export function useExperiences() {
  const transactions = useTransactionStore((s) => s.transactions)
  const categories = useTransactionStore((s) => s.categories)
  const month = useBudgetStore((s) => s.currentMonth)
  const prefs = useStatPrefs()
  const data = useMemo(
    () =>
      experienceSummary({
        transactions,
        categories,
        categoryIds: prefs.experienceCategoryIds,
        txnMarks: prefs.experienceTxns,
        month,
        today: todayLocal(),
      }),
    [transactions, categories, prefs.experienceCategoryIds, prefs.experienceTxns, month]
  )
  return { ...data, prefs }
}
