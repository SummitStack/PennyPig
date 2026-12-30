/**
 * Canonical budget hierarchy labels (seed / locked structure).
 * Used for add-category dropdowns and suggestions.
 */

export const BUDGET_PARENT_OPTIONS = [
  'Needs',
  'Wants',
  'Savings Goals',
  'Other',
]

/** parent name → default groups (empty = categories hang directly under parent) */
export const DEFAULT_GROUPS_BY_PARENT = {
  Needs: ['Home', 'Utilities', 'Transportation', 'Subscriptions', 'Personal', 'Kids', 'Pets'],
  Wants: ['Food & Dining', 'Entertainment', 'Shopping', 'Giving'],
  'Savings Goals': [],
  Other: ['Work', 'Taxes & Fees', 'Credit Card Payments'],
}

/** group (or parent for savings) → default leaf category names */
export const DEFAULT_LEAVES_BY_GROUP = {
  Home: ['Rent & Mortgage', 'Home Repairs', 'Home Insurance'],
  Utilities: ['Electric', 'Water', 'Natural Gas', 'Internet', 'Cell Phone'],
  Transportation: ['Gas', 'Car Payment', 'Car Repairs', 'Car Insurance', 'Parking & Tolls', 'Transit', 'Rideshare'],
  Subscriptions: ['Streaming', 'Software'],
  Personal: ['Medical', 'Prescriptions', 'Dental & Vision', 'Health Insurance', 'Gym', 'Hair & Grooming', 'Personal Care', 'Life Insurance'],
  Kids: ['Childcare', 'School & Tuition', 'Activities & Sports', 'Kids Clothes', 'Kids Medical', 'Allowance', 'Toys & Gifts'],
  Pets: ['Pet Food', 'Vet', 'Pet Supplies'],
  'Food & Dining': ['Groceries', 'Dining', 'Coffee', 'Takeout & Delivery', 'Alcohol & Bars'],
  Entertainment: ['Movies & Events', 'Games', 'Hobbies', 'Books & Music'],
  Shopping: ['Clothes', 'Household', 'Electronics'],
  Giving: ['Gifts', 'Charity', 'Holidays'],
  Work: ['Work Expenses'],
  'Taxes & Fees': ['Taxes', 'Bank Fees'],
  'Credit Card Payments': [],
  'Savings Goals': ['Emergency Fund', 'Vacation', 'Investing', 'Next Car', 'College Savings'],
}

export const DEFAULT_INCOME_CATEGORIES = [
  'Salary',
  'Freelance',
  'Bonus',
  'Interest',
  'Other Income',
]

/** Sentinel parentId for the Income “group” in the add-category form. */
export const INCOME_GROUP_SENTINEL = '__income__'

export function suggestedGroupsForParent(parentName) {
  if (!parentName) return []
  return DEFAULT_GROUPS_BY_PARENT[parentName] || []
}

export function suggestedLeavesForGroupName(groupName) {
  if (!groupName) return []
  if (groupName === 'Income' || groupName === INCOME_GROUP_SENTINEL) {
    return [...DEFAULT_INCOME_CATEGORIES]
  }
  return DEFAULT_LEAVES_BY_GROUP[groupName] || []
}

export function suggestedLeavesForParent(categories, parentId) {
  if (!parentId) return []
  if (parentId === INCOME_GROUP_SENTINEL) return [...DEFAULT_INCOME_CATEGORIES]
  const parent = categories.find((c) => c.id === parentId)
  if (!parent) return []
  if (parent.type === 'income') return [...DEFAULT_INCOME_CATEGORIES]
  if (parent.name === 'Savings Goals') {
    return DEFAULT_LEAVES_BY_GROUP['Savings Goals'] || []
  }
  return DEFAULT_LEAVES_BY_GROUP[parent.name] || []
}
