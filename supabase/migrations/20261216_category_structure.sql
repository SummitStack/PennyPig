-- Round 10 category structure: Living becomes Home, Utilities becomes a group
-- (Electric, Internet, and more added by the app), and the default seed
-- follows the new shape. Every existing category keeps its id, so
-- transactions, budgets, targets and rules stay attached.
-- Safe to run more than once.

-- 1. Living -> Home (only where the user has no Home already).
UPDATE public.categories c
SET name = 'Home',
    icon = CASE WHEN COALESCE(c.icon, '') IN ('', '🏠') THEN '🏠' ELSE c.icon END
WHERE c.name = 'Living'
  AND NOT EXISTS (SELECT 1 FROM public.categories h WHERE h.user_id = c.user_id AND h.name = 'Home');

-- 2. Rent & Housing -> Rent & Mortgage.
UPDATE public.categories c
SET name = 'Rent & Mortgage'
WHERE c.name = 'Rent & Housing'
  AND NOT EXISTS (SELECT 1 FROM public.categories r WHERE r.user_id = c.user_id AND r.name = 'Rent & Mortgage');

-- 3. The old Utilities leaf keeps its transactions as "Other Utilities", so
--    the name Utilities is free for the new group.
UPDATE public.categories c
SET name = 'Other Utilities'
WHERE c.name = 'Utilities'
  AND NOT EXISTS (SELECT 1 FROM public.categories k WHERE k.parent_id = c.id)
  AND NOT EXISTS (SELECT 1 FROM public.categories o WHERE o.user_id = c.user_id AND o.name = 'Other Utilities');

-- 4. A Utilities group under Needs for everyone who has Needs.
INSERT INTO public.categories (user_id, name, type, color, icon, custom, sort_order, parent_id, is_system)
SELECT n.user_id, 'Utilities', 'expense', '#fbbf24', '💡', false, 12, n.id, false
FROM public.categories n
WHERE n.name = 'Needs' AND n.parent_id IS NULL
ON CONFLICT (user_id, name) DO NOTHING;

-- 5. Internet and Other Utilities move into it.
UPDATE public.categories c
SET parent_id = u.id
FROM public.categories u
WHERE u.user_id = c.user_id
  AND u.name = 'Utilities'
  AND u.parent_id IS NOT NULL
  AND u.id <> c.id
  AND c.name IN ('Internet', 'Other Utilities');

-- 6. The sign-in seed, in the new shape. It runs at every sign-in and puts
--    these back if deleted, so it holds only the core set; the app adds the
--    rest (Personal, Kids, Pets, Giving, Work and more) once, and those stay
--    deleted if the user deletes them.
CREATE OR REPLACE FUNCTION public.ensure_user_defaults()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  uemail text;
  needs_id uuid;
  wants_id uuid;
  savings_parent_id uuid;
  other_id uuid;
  home_id uuid;
  utilities_id uuid;
  food_id uuid;
  transport_id uuid;
  entertainment_id uuid;
  shopping_id uuid;
  subscriptions_id uuid;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT email INTO uemail FROM auth.users WHERE id = uid;

  INSERT INTO public.users (id, email)
  VALUES (uid, COALESCE(uemail, ''))
  ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email;

  INSERT INTO public.categories (user_id, name, type, color, icon, custom, sort_order, parent_id, is_system)
  VALUES
    (uid, 'Needs', 'expense', '#34d399', '📌', false, 10, NULL, true),
    (uid, 'Wants', 'expense', '#f472b6', '✨', false, 20, NULL, true),
    (uid, 'Savings Goals', 'expense', '#4ade80', '🎯', false, 30, NULL, true),
    (uid, 'Other', 'expense', '#94a3b8', '📦', false, 40, NULL, true)
  ON CONFLICT (user_id, name) DO UPDATE
    SET is_system = true,
        parent_id = NULL,
        icon = COALESCE(NULLIF(public.categories.icon, ''), EXCLUDED.icon),
        sort_order = EXCLUDED.sort_order,
        type = 'expense';

  SELECT id INTO needs_id FROM public.categories WHERE user_id = uid AND name = 'Needs';
  SELECT id INTO wants_id FROM public.categories WHERE user_id = uid AND name = 'Wants';
  SELECT id INTO savings_parent_id FROM public.categories WHERE user_id = uid AND name = 'Savings Goals' AND is_system = true;
  IF savings_parent_id IS NULL THEN
    SELECT id INTO savings_parent_id FROM public.categories WHERE user_id = uid AND name = 'Savings Goals';
  END IF;
  SELECT id INTO other_id FROM public.categories WHERE user_id = uid AND name = 'Other';

  INSERT INTO public.categories (user_id, name, type, color, icon, custom, sort_order, parent_id, is_system)
  VALUES
    (uid, 'Home', 'expense', '#34d399', '🏠', false, 11, needs_id, false),
    (uid, 'Utilities', 'expense', '#fbbf24', '💡', false, 12, needs_id, false),
    (uid, 'Transportation', 'expense', '#60a5fa', '🚗', false, 13, needs_id, false),
    (uid, 'Subscriptions', 'expense', '#c084fc', '📱', false, 14, needs_id, false),
    (uid, 'Food & Dining', 'expense', '#f472b6', '🍽️', false, 21, wants_id, false),
    (uid, 'Entertainment', 'expense', '#a78bfa', '🎬', false, 22, wants_id, false),
    (uid, 'Shopping', 'expense', '#fbbf24', '🛍️', false, 23, wants_id, false),
    (uid, 'Salary', 'income', '#4ade80', '💰', false, 100, NULL, false),
    (uid, 'Freelance', 'income', '#86efac', '💼', false, 101, NULL, false),
    (uid, 'Interest', 'income', '#bbf7d0', '📈', false, 102, NULL, false),
    (uid, 'Other Income', 'income', '#d9f99d', '🪙', false, 103, NULL, false)
  ON CONFLICT (user_id, name) DO UPDATE
    SET icon = COALESCE(NULLIF(public.categories.icon, ''), EXCLUDED.icon),
        sort_order = EXCLUDED.sort_order,
        type = EXCLUDED.type,
        parent_id = CASE
          WHEN public.categories.name IN ('Home', 'Utilities', 'Transportation', 'Subscriptions')
            THEN needs_id
          WHEN public.categories.name IN ('Food & Dining', 'Entertainment', 'Shopping')
            THEN wants_id
          WHEN public.categories.type = 'income'
            THEN NULL
          ELSE public.categories.parent_id
        END;

  SELECT id INTO home_id FROM public.categories WHERE user_id = uid AND name = 'Home';
  SELECT id INTO utilities_id FROM public.categories WHERE user_id = uid AND name = 'Utilities';
  SELECT id INTO food_id FROM public.categories WHERE user_id = uid AND name = 'Food & Dining';
  SELECT id INTO transport_id FROM public.categories WHERE user_id = uid AND name = 'Transportation';
  SELECT id INTO entertainment_id FROM public.categories WHERE user_id = uid AND name = 'Entertainment';
  SELECT id INTO shopping_id FROM public.categories WHERE user_id = uid AND name = 'Shopping';
  SELECT id INTO subscriptions_id FROM public.categories WHERE user_id = uid AND name = 'Subscriptions';

  INSERT INTO public.categories (user_id, name, type, color, icon, custom, sort_order, parent_id, is_system)
  VALUES
    (uid, 'Rent & Mortgage', 'expense', '#f87171', '🏡', false, 111, home_id, false),
    (uid, 'Electric', 'expense', '#fbbf24', '⚡', false, 121, utilities_id, false),
    (uid, 'Internet', 'expense', '#38bdf8', '📶', false, 122, utilities_id, false),
    (uid, 'Gas', 'expense', '#fb923c', '⛽', false, 131, transport_id, false),
    (uid, 'Transit', 'expense', '#60a5fa', '🚌', false, 132, transport_id, false),
    (uid, 'Streaming', 'expense', '#c084fc', '📺', false, 141, subscriptions_id, false),
    (uid, 'Software', 'expense', '#60a5fa', '💻', false, 142, subscriptions_id, false),
    (uid, 'Groceries', 'expense', '#4ade80', '🛒', false, 211, food_id, false),
    (uid, 'Dining', 'expense', '#f472b6', '🍝', false, 212, food_id, false),
    (uid, 'Coffee', 'expense', '#7bd0ff', '☕', false, 213, food_id, false),
    (uid, 'Movies & Events', 'expense', '#a78bfa', '🎟️', false, 221, entertainment_id, false),
    (uid, 'Games', 'expense', '#c084fc', '🎮', false, 222, entertainment_id, false),
    (uid, 'Clothes', 'expense', '#fbbf24', '👕', false, 231, shopping_id, false),
    (uid, 'Household', 'expense', '#34d399', '🧹', false, 232, shopping_id, false),
    (uid, 'Emergency Fund', 'expense', '#4ade80', '🛟', false, 311, savings_parent_id, false),
    (uid, 'Vacation', 'expense', '#38bdf8', '✈️', false, 312, savings_parent_id, false)
  ON CONFLICT (user_id, name) DO UPDATE
    SET parent_id = EXCLUDED.parent_id,
        icon = COALESCE(NULLIF(public.categories.icon, ''), EXCLUDED.icon),
        sort_order = EXCLUDED.sort_order;

  UPDATE public.categories
  SET parent_id = other_id
  WHERE user_id = uid
    AND type = 'expense'
    AND parent_id IS NULL
    AND is_system = false
    AND name NOT IN ('Needs', 'Wants', 'Savings Goals', 'Other');

  UPDATE public.categories
  SET parent_id = NULL, is_system = true
  WHERE user_id = uid
    AND name IN ('Needs', 'Wants', 'Savings Goals', 'Other');
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_user_defaults() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_user_defaults() TO authenticated;
