/**
 * Guess leaf (final) budget categories for imports and repair group-level tags.
 */

import { getLeafCategories, isParentCategory } from './categories'

type CategoryLike = {
  id: string
  name: string
  parentId?: string | null
  type?: string
  sortOrder?: number
  emoji?: string
}

const PLAID_PRIMARY_TO_LEAF: Record<string, string[]> = {
  food_and_drink: ['Dining', 'Coffee', 'Groceries'],
  restaurants: ['Dining'],
  coffee: ['Coffee'],
  groceries: ['Groceries'],
  transportation: ['Transit', 'Gas'],
  medical: ['Medical', 'Prescriptions'],
  personal_care: ['Personal Care', 'Hair & Grooming'],
  home_improvement: ['Home Repairs', 'Household'],
  government_and_non_profit: ['Taxes', 'Charity'],
  travel: ['Transit', 'Vacation'],
  general_merchandise: ['Clothes', 'Household', 'Shopping'],
  merchandise: ['Clothes', 'Household'],
  entertainment: ['Movies & Events', 'Games'],
  recreation: ['Movies & Events', 'Games'],
  rent_and_utilities: ['Rent & Mortgage', 'Rent & Housing', 'Electric', 'Other Utilities', 'Utilities', 'Internet'],
  rent: ['Rent & Mortgage', 'Rent & Housing'],
  utilities: ['Electric', 'Other Utilities', 'Utilities', 'Internet'],
  transfer_in: [],
  transfer_out: [],
  loan_payments: ['Plaid Credit Card'],
  bank_fees: ['Bank Fees'],
  interest: ['Interest', 'Other Income'],
  income: ['Salary'],
  paycheck: ['Salary'],
}

// Card payments and transfers move money between the user's own accounts.
// Filing them under a spending category counts them as spending twice, so
// leave them uncategorized for the user to mark as a transfer.
const TRANSFER_LIKE =
  /automatic payment|autopay|payment\s*-\s*thank|credit card .*payment|card payment|online transfer|transfer (to|from)/i

// Names are tried in order, so a budget without the newer categories
// (Rideshare, Fitness and the like) falls back to the older ones.
const PAYEE_KEYWORD_LEAVES: Array<{ re: RegExp; names: string[] }> = [
  { re: /starbucks|dunkin|coffee|cafe|espresso/i, names: ['Coffee'] },
  { re: /doordash|ubereats|uber\s*eats|grubhub|postmates|instacart/i, names: ['Takeout & Delivery', 'Dining'] },
  { re: /mcdonald|kfc|wendy|chipotle|restaurant|dining/i, names: ['Dining'] },
  { re: /whole\s*foods|trader\s*joe|grocery|safeway|kroger|costco|walmart/i, names: ['Groceries'] },
  { re: /cvs|walgreens|rite\s*aid|pharmacy|\brx\b/i, names: ['Prescriptions', 'Medical'] },
  { re: /dental|dentist|orthodont|optometr|eye\s*care|\bvision\b/i, names: ['Dental & Vision', 'Medical'] },
  { re: /hospital|clinic|urgent\s*care|medical|physician|pediatric/i, names: ['Medical'] },
  { re: /salon|barber|haircut|great\s*clips|supercuts|\bnails\b/i, names: ['Hair & Grooming', 'Personal Care'] },
  { re: /daycare|day\s*care|childcare|preschool|kindercare/i, names: ['Childcare'] },
  { re: /petco|petsmart|chewy/i, names: ['Pet Supplies', 'Pet Food'] },
  { re: /veterinar|animal\s*hospital|\bvet\b/i, names: ['Vet'] },
  { re: /geico|progressive\s*(ins|direct)|allstate/i, names: ['Car Insurance'] },
  { re: /parking|\btolls?\b|e-?z\s*pass|fastrak/i, names: ['Parking & Tolls', 'Transit'] },
  { re: /jiffy\s*lube|autozone|car\s*wash|\btires?\b|midas|valvoline/i, names: ['Car Repairs'] },
  { re: /\buber\b|\blyft\b/i, names: ['Rideshare', 'Transit'] },
  { re: /transit|metro|amtrak/i, names: ['Transit'] },
  { re: /shell|chevron|exxon|gas\b|fuel|bp\b/i, names: ['Gas'] },
  { re: /netflix|hulu|spotify|disney\+|youtube\s*premium/i, names: ['Streaming'] },
  { re: /united|delta|american airlines|airline|airfare/i, names: ['Vacation', 'Transit'] },
  { re: /climbing|gym|fitness|yoga|peloton/i, names: ['Gym', 'Games', 'Movies & Events'] },
  { re: /home\s*depot|lowe'?s|ace\s*hardware|plumb|electrician/i, names: ['Home Repairs', 'Household'] },
  { re: /verizon|t-mobile|at&t|mint\s*mobile|cricket/i, names: ['Cell Phone', 'Other Utilities', 'Utilities'] },
  { re: /water\s*(dept|utility|district)|city\s*of .*water|sewer/i, names: ['Water', 'Other Utilities', 'Utilities'] },
  { re: /electric(?!ian)|power\s*(co|company)|edison|duke\s*energy|pg&e|eversource|national\s*grid/i, names: ['Electric', 'Other Utilities', 'Utilities'] },
  { re: /mortgage|rocket\s*mortgage|loan\s*servic/i, names: ['Rent & Mortgage', 'Rent & Housing'] },
  { re: /\birs\b|us\s*treasury|tax\s*payment|franchise\s*tax/i, names: ['Taxes'] },
  { re: /overdraft|monthly\s*service\s*fee|atm\s*fee|maintenance\s*fee/i, names: ['Bank Fees'] },
  { re: /bicycle|bike/i, names: ['Transit', 'Household'] },
  { re: /interest|intrst/i, names: ['Interest', 'Other Income'] },
  { re: /payroll|direct dep|salary|paycheck/i, names: ['Salary'] },
]

function byNameMap(categories: CategoryLike[]) {
  const map = new Map<string, CategoryLike>()
  for (const c of categories || []) {
    map.set(String(c.name || '').toLowerCase(), c)
  }
  return map
}

function firstLeafUnder(categories: CategoryLike[], categoryId: string): string | null {
  if (!categoryId) return null
  if (!isParentCategory(categories, categoryId)) return categoryId
  const children = categories
    .filter((c) => c.parentId === categoryId)
    .sort(
      (a, b) =>
        (a.sortOrder || 0) - (b.sortOrder || 0) || a.name.localeCompare(b.name)
    )
  for (const child of children) {
    const leaf = firstLeafUnder(categories, child.id)
    if (leaf) return leaf
  }
  return null
}

/** If id is a group/parent, descend to a leaf; leaves pass through. */
export function resolveToLeafCategoryId(
  categories: CategoryLike[],
  categoryId: string | null | undefined
): string | null {
  if (!categoryId) return null
  const exists = (categories || []).some((c) => c.id === categoryId)
  if (!exists) return null
  return firstLeafUnder(categories, categoryId)
}

function pickLeafByNames(categories: CategoryLike[], names: string[]) {
  const map = byNameMap(categories)
  const leaves = new Set(getLeafCategories(categories).map((c: CategoryLike) => c.id))
  for (const name of names || []) {
    const cat = map.get(String(name).toLowerCase())
    if (!cat) continue
    if (leaves.has(cat.id)) return cat.id
    const leaf = firstLeafUnder(categories, cat.id)
    if (leaf) return leaf
  }
  return null
}

/**
 * Guess a leaf category from Plaid PFC + payee text + optional payee rule.
 */
export function suggestLeafCategoryId({
  categories,
  payee = '',
  merchant = '',
  plaidPrimary = '',
  plaidDetailed = '',
  ruleCategoryId = null,
}: {
  categories: CategoryLike[]
  payee?: string
  merchant?: string
  plaidPrimary?: string
  plaidDetailed?: string
  ruleCategoryId?: string | null
}): string | null {
  if (ruleCategoryId) {
    const fromRule = resolveToLeafCategoryId(categories, ruleCategoryId)
    if (fromRule) return fromRule
  }

  const hay = `${payee} ${merchant}`
  if (TRANSFER_LIKE.test(hay)) return null
  for (const rule of PAYEE_KEYWORD_LEAVES) {
    if (rule.re.test(hay)) {
      const id = pickLeafByNames(categories, rule.names)
      if (id) return id
    }
  }

  const detailed = String(plaidDetailed || '')
    .toLowerCase()
    .replace(/_/g, ' ')
  if (detailed) {
    const prettyParts = detailed.split(/\s+/).filter(Boolean)
    const id = pickLeafByNames(categories, [
      prettyParts.slice(-2).join(' '),
      prettyParts[prettyParts.length - 1],
    ])
    if (id) return id
  }

  const primaryKey = String(plaidPrimary || '')
    .toLowerCase()
    .replace(/\s+/g, '_')
  if (primaryKey && PLAID_PRIMARY_TO_LEAF[primaryKey]) {
    const id = pickLeafByNames(categories, PLAID_PRIMARY_TO_LEAF[primaryKey])
    if (id) return id
  }

  const pretty = String(plaidPrimary || '')
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((p) => p.charAt(0) + p.slice(1).toLowerCase())
    .join(' ')
  if (pretty) {
    const id = pickLeafByNames(categories, [pretty])
    if (id) return id
  }

  // No confident match: leave it uncategorized so it shows up for review
  // instead of quietly landing in Household.
  return null
}

/** Group expense leaves under "Parent › Group" labels for <select> optgroups. */
export function leafExpenseOptgroups(categories: CategoryLike[]) {
  const leaves = getLeafCategories(categories, 'expense') as CategoryLike[]
  const byId = Object.fromEntries((categories || []).map((c) => [c.id, c]))
  const groups = new Map<string, { order: number[]; items: CategoryLike[] }>()

  for (const leaf of leaves) {
    const parent = leaf.parentId ? byId[leaf.parentId] : null
    const grand = parent?.parentId ? byId[parent.parentId] : null
    // Needs, Wants and the like sort the budget and feed reports; picking a
    // category only needs the group (Home, Kids…), so they stay out of the label.
    const label = parent ? `${parent.emoji ? `${parent.emoji} ` : ''}${parent.name}` : 'Categories'
    if (!groups.has(label)) {
      const order = grand
        ? [grand.sortOrder || 0, parent!.sortOrder || 0]
        : parent
          ? [parent.sortOrder || 0, -1]
          : [9999, 0]
      groups.set(label, { order, items: [] })
    }
    groups.get(label)!.items.push(leaf)
  }

  return [...groups.entries()]
    .sort(([, a], [, b]) => a.order[0] - b.order[0] || a.order[1] - b.order[1])
    .map(([label, { items }]) => ({
      label,
      items: items.sort(
        (a, b) =>
          (a.sortOrder || 0) - (b.sortOrder || 0) || a.name.localeCompare(b.name)
      ),
    }))
}
