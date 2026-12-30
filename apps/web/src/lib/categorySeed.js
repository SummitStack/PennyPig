/**
 * Adds the fuller category set (Personal, Kids, Pets, Giving, Work, Taxes &
 * Fees, and more under Home, Utilities and Transportation) to a budget, once. The database only creates the original set, at sign-in.
 *
 * Only names the user doesn't already have are added, so their own
 * categories, renames and moves stay as they are; after the one run, a new
 * category they delete stays deleted.
 */

export const CATEGORY_SEED_VERSION = 3

const C = {
  needs: '#34d399',
  wants: '#f472b6',
  savings: '#4ade80',
  other: '#94a3b8',
}

/** parent (system) name → groups added in version 2. */
export const SEED_GROUPS = [
  { parent: 'Needs', name: 'Personal', emoji: '🧴', color: '#2dd4bf', sort: 15 },
  { parent: 'Needs', name: 'Kids', emoji: '🧸', color: '#fb923c', sort: 16 },
  { parent: 'Needs', name: 'Pets', emoji: '🐾', color: '#fbbf24', sort: 17 },
  { parent: 'Wants', name: 'Giving', emoji: '🎁', color: '#f87171', sort: 24 },
  { parent: 'Other', name: 'Work', emoji: '💼', color: C.other, sort: 41 },
  { parent: 'Other', name: 'Taxes & Fees', emoji: '🧾', color: C.other, sort: 42 },
]

/**
 * Groups the database creates (20261216_category_structure.sql). Until they
 * exist the seed waits, so it doesn't mark itself done with leaves missing.
 */
export const REQUIRED_GROUPS = ['Home', 'Utilities', 'Transportation']

/**
 * group name (or 'Savings Goals', or 'Income') → leaves. The fifth value is
 * the seed version that added the leaf (2 when left out), so a budget that
 * already ran an older seed only gets the newer leaves, and a version 2
 * category the user deleted stays deleted.
 */
export const SEED_LEAVES = [
  ['Home', 'Home Repairs', '🔧', 112],
  ['Home', 'Home Insurance', '🛡️', 113],
  ['Utilities', 'Water', '🚰', 123],
  ['Utilities', 'Natural Gas', '🔥', 124],
  ['Utilities', 'Cell Phone', '📱', 125],
  ['Transportation', 'Car Payment', '🚙', 133],
  ['Transportation', 'Car Repairs', '🛞', 134],
  ['Transportation', 'Car Insurance', '🚘', 135],
  ['Transportation', 'Parking & Tolls', '🅿️', 136],
  ['Transportation', 'Rideshare', '🚕', 137],
  ['Personal', 'Medical', '🩺', 151],
  ['Personal', 'Prescriptions', '💊', 152],
  ['Personal', 'Dental & Vision', '🦷', 153],
  ['Personal', 'Health Insurance', '🏥', 154],
  ['Personal', 'Gym', '🏋️', 155],
  ['Personal', 'Hair & Grooming', '💇', 156],
  ['Personal', 'Personal Care', '🧼', 157],
  ['Personal', 'Life Insurance', '📄', 158],
  ['Kids', 'Childcare', '👶', 161],
  ['Kids', 'School & Tuition', '🎒', 162],
  ['Kids', 'Activities & Sports', '⚽', 163],
  ['Kids', 'Kids Clothes', '👟', 164],
  ['Kids', 'Kids Medical', '🩹', 165],
  ['Kids', 'Allowance', '🪙', 166],
  ['Kids', 'Toys & Gifts', '🪀', 167],
  ['Pets', 'Pet Food', '🦴', 171],
  ['Pets', 'Vet', '🐕', 172],
  ['Pets', 'Pet Supplies', '🧶', 173],
  ['Food & Dining', 'Takeout & Delivery', '🥡', 214],
  ['Food & Dining', 'Alcohol & Bars', '🍷', 215],
  ['Entertainment', 'Hobbies', '🎨', 223],
  ['Entertainment', 'Books & Music', '📚', 224],
  ['Shopping', 'Electronics', '🔌', 233],
  ['Giving', 'Gifts', '🎁', 241],
  ['Giving', 'Charity', '💝', 242],
  ['Giving', 'Holidays', '🎄', 243],
  ['Savings Goals', 'Investing', '📈', 313],
  ['Savings Goals', 'Next Car', '🚗', 314],
  ['Savings Goals', 'College Savings', '🎓', 315, 3],
  ['Work', 'Work Expenses', '🧳', 411],
  ['Taxes & Fees', 'Taxes', '🏛️', 421],
  ['Taxes & Fees', 'Bank Fees', '🏦', 422],
  ['Income', 'Bonus', '🎉', 104],
].map(([group, name, emoji, sort, since = 2]) => ({ group, name, emoji, sort, since }))

const key = (name) => String(name || '').trim().toLowerCase()

/**
 * What to insert, in two passes: groups (need the system parents' ids), then
 * leaves (need the groups' ids). `categories` are rows as the app maps them
 * ({ id, name, type, parentId, isSystem }). Names already in use are skipped.
 */
export function seedGroupRows(categories, userId, fromVersion = 0) {
  // Every group came with version 2.
  if (fromVersion >= 2) return []
  const byName = new Map((categories || []).map((c) => [key(c.name), c]))
  const rows = []
  for (const g of SEED_GROUPS) {
    if (byName.has(key(g.name))) continue
    const parent = byName.get(key(g.parent))
    if (!parent) continue
    rows.push({
      user_id: userId,
      name: g.name,
      type: 'expense',
      color: g.color,
      icon: g.emoji,
      custom: false,
      sort_order: g.sort,
      parent_id: parent.id,
      is_system: false,
    })
  }
  return rows
}

export function seedLeafRows(categories, userId, fromVersion = 0) {
  const byName = new Map((categories || []).map((c) => [key(c.name), c]))
  const rows = []
  for (const leaf of SEED_LEAVES) {
    if (leaf.since <= fromVersion) continue
    if (byName.has(key(leaf.name))) continue
    const income = leaf.group === 'Income'
    const parent = income ? null : byName.get(key(leaf.group))
    if (!income && !parent) continue
    // A group the user turned into an income category isn't a place for spending.
    if (parent && parent.type !== 'expense') continue
    rows.push({
      user_id: userId,
      name: leaf.name,
      type: income ? 'income' : 'expense',
      color: income ? '#86efac' : parent.color || C.needs,
      icon: leaf.emoji,
      custom: false,
      sort_order: leaf.sort,
      parent_id: income ? null : parent.id,
      is_system: false,
    })
  }
  return rows
}

function mapRow(row) {
  return { id: row.id, name: row.name, type: row.type, parentId: row.parent_id, color: row.color }
}

/**
 * Runs the one-time seed for this user if their preferences say it hasn't
 * run. Best effort: a failure leaves the budget as it was and tries again
 * next load. Returns the number of categories added.
 */
export async function seedCategoryCatalog(supabase, userId, preferences) {
  if (!supabase || !userId) return 0
  const fromVersion = Number(preferences?.categorySeedVersion || 0)
  if (fromVersion >= CATEGORY_SEED_VERSION) return 0
  const read = async () => {
    const { data, error } = await supabase.from('categories').select('id, name, type, parent_id, color').eq('user_id', userId)
    if (error) throw error
    return (data || []).map(mapRow)
  }
  try {
    let added = 0
    const before = await read()
    const names = new Set(before.map((c) => key(c.name)))
    if (!REQUIRED_GROUPS.every((g) => names.has(key(g)))) return 0
    const groups = seedGroupRows(before, userId, fromVersion)
    if (groups.length) {
      const { error } = await supabase
        .from('categories')
        .upsert(groups, { onConflict: 'user_id,name', ignoreDuplicates: true })
      if (error) throw error
      added += groups.length
    }
    const leaves = seedLeafRows(await read(), userId, fromVersion)
    if (leaves.length) {
      const { error } = await supabase
        .from('categories')
        .upsert(leaves, { onConflict: 'user_id,name', ignoreDuplicates: true })
      if (error) throw error
      added += leaves.length
    }
    // Merge into the newest preferences so the start date isn't overwritten.
    const { data: fresh, error: prefsError } = await supabase
      .from('users')
      .select('preferences')
      .eq('id', userId)
      .maybeSingle()
    if (prefsError) throw prefsError
    const next = { ...(fresh?.preferences || {}), categorySeedVersion: CATEGORY_SEED_VERSION }
    const { error: saveError } = await supabase.from('users').update({ preferences: next }).eq('id', userId)
    if (saveError) throw saveError
    return added
  } catch {
    return 0
  }
}
