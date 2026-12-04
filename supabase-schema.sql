-- PennyPig schema mirror (live project: fnlejvzgcrnwcsxelnqz)
-- Applied via Supabase migrations; keep in sync when changing DDL.

CREATE TABLE IF NOT EXISTS public.users (
  id uuid PRIMARY KEY REFERENCES auth.users ON DELETE CASCADE,
  email text UNIQUE NOT NULL,
  created_at timestamptz DEFAULT now(),
  preferences jsonb DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.plaid_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  item_id text NOT NULL UNIQUE,
  access_token text NOT NULL,
  institution_id text,
  institution_name text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  account_type text NOT NULL CHECK (
    account_type = ANY (ARRAY['credit','debit','checking','savings','cash','loan','investment','other'])
  ),
  name text NOT NULL,
  plaid_account_id text UNIQUE,
  plaid_item_id uuid REFERENCES public.plaid_items(id) ON DELETE SET NULL,
  balance numeric(15,2) DEFAULT 0,
  mask text,
  institution_name text,
  last_synced timestamptz,
  is_manual boolean NOT NULL DEFAULT false,
  on_budget boolean NOT NULL DEFAULT true,
  closed boolean NOT NULL DEFAULT false,
  note text,
  credit_card_category_id uuid,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  type text NOT NULL CHECK (type = ANY (ARRAY['expense','income','transfer'])),
  color text DEFAULT '#10b981',
  icon text,
  custom boolean DEFAULT false,
  parent_id uuid REFERENCES public.categories(id) ON DELETE CASCADE,
  sort_order integer NOT NULL DEFAULT 0,
  is_cc_payment boolean NOT NULL DEFAULT false,
  linked_account_id uuid REFERENCES public.accounts(id) ON DELETE SET NULL,
  is_system boolean NOT NULL DEFAULT false,
  created_at timestamptz DEFAULT now(),
  UNIQUE(user_id, name)
);

-- FK from accounts.credit_card_category_id added after categories exist
DO $$ BEGIN
  ALTER TABLE public.accounts
    ADD CONSTRAINT accounts_credit_card_category_id_fkey
    FOREIGN KEY (credit_card_category_id) REFERENCES public.categories(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  plaid_transaction_id text UNIQUE,
  date date NOT NULL,
  -- Signed: positive = outflow, negative = inflow (Plaid convention)
  amount numeric(15,2) NOT NULL,
  merchant text,
  payee text,
  memo text,
  category_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  description text,
  status text DEFAULT 'posted' CHECK (status = ANY (ARRAY['posted','pending','hold'])),
  cleared boolean NOT NULL DEFAULT true,
  user_hold boolean DEFAULT false,
  transfer_account_id uuid REFERENCES public.accounts(id) ON DELETE SET NULL,
  transfer_transaction_id uuid,
  is_split boolean NOT NULL DEFAULT false,
  exclude_from_budget boolean NOT NULL DEFAULT false,
  -- Spending you expect back (see migrations/20261204_reimbursements.sql)
  reimbursable boolean NOT NULL DEFAULT false,
  reimburse_from text,
  last_sync_check timestamptz,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.transaction_splits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  transaction_id uuid NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  category_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  amount numeric(15,2) NOT NULL,
  memo text,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.payee_rename_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  match_key text NOT NULL,
  match_merchant text NOT NULL,
  rename_to text NOT NULL,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  UNIQUE (user_id, match_key)
);

CREATE TABLE IF NOT EXISTS public.payee_category_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  match_key text NOT NULL,
  match_payee text NOT NULL,
  category_id uuid NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  UNIQUE (user_id, match_key)
);

CREATE TABLE IF NOT EXISTS public.budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
  amount numeric(15,2) NOT NULL,
  period text DEFAULT 'monthly' CHECK (period = ANY (ARRAY['monthly','quarterly','yearly'])),
  month_year text NOT NULL,
  notes text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  UNIQUE(user_id, category_id, month_year)
);

CREATE TABLE IF NOT EXISTS public.category_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
  target_type text NOT NULL CHECK (target_type = ANY (ARRAY['monthly'::text, 'by_date'::text])),
  amount numeric(15,2) NOT NULL DEFAULT 0,
  target_date date,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  UNIQUE (user_id, category_id)
);

CREATE TABLE IF NOT EXISTS public.account_reconciliations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  statement_date date NOT NULL,
  statement_balance numeric(15,2) NOT NULL,
  cleared_balance numeric(15,2) NOT NULL,
  difference numeric(15,2) NOT NULL DEFAULT 0,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plaid_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transaction_splits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payee_rename_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payee_category_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.category_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_reconciliations ENABLE ROW LEVEL SECURITY;

-- Privileges: authenticated has INSERT/UPDATE/DELETE on plaid_items; SELECT only on
-- metadata columns (NOT access_token). Tokens are read via get_plaid_access_token(uuid).
-- Writes of new Items go through upsert_plaid_item(...) SECURITY DEFINER RPC.

-- RPCs (see migrations):
--   public.handle_new_user()          -- auth.users trigger
--   public.ensure_user_defaults()     -- client/server profile + category seed
--   public.get_plaid_access_token(uuid)  -- service_role only after 20261127_plaid_token_server_only.sql

-- ============================================================
-- Recurring transactions (see migrations/20261127_recurring_transactions.sql)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.recurring_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  payee text NOT NULL,
  -- Always positive; inflow says which way the money moves.
  amount numeric(15,2) NOT NULL CHECK (amount > 0),
  inflow boolean NOT NULL DEFAULT false,
  category_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  memo text,
  frequency text NOT NULL CHECK (frequency = ANY (ARRAY['weekly','biweekly','monthly','yearly'])),
  next_date date NOT NULL,
  -- Day of month for monthly/yearly items, so the 31st stays the 31st after February.
  anchor_day smallint CHECK (anchor_day BETWEEN 1 AND 31),
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS recurring_transactions_user_next_idx
  ON public.recurring_transactions (user_id, next_date);

ALTER TABLE public.recurring_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS recurring_transactions_select_own ON public.recurring_transactions;
CREATE POLICY recurring_transactions_select_own ON public.recurring_transactions
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS recurring_transactions_insert_own ON public.recurring_transactions;
CREATE POLICY recurring_transactions_insert_own ON public.recurring_transactions
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS recurring_transactions_update_own ON public.recurring_transactions;
CREATE POLICY recurring_transactions_update_own ON public.recurring_transactions
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS recurring_transactions_delete_own ON public.recurring_transactions;
CREATE POLICY recurring_transactions_delete_own ON public.recurring_transactions
  FOR DELETE USING (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.recurring_transactions TO authenticated;

-- ============================================================
-- Reimbursement matches (see migrations/20261204_reimbursements.sql)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.reimbursement_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  -- The reimbursable spending (an outflow).
  expense_id uuid NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  -- The deposit that paid it back (an inflow).
  inflow_id uuid NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  -- Dollars of the expense this deposit covers. Always positive.
  amount numeric(15,2) NOT NULL CHECK (amount > 0),
  created_at timestamptz DEFAULT now(),
  UNIQUE (expense_id, inflow_id),
  CHECK (expense_id <> inflow_id)
);

CREATE INDEX IF NOT EXISTS reimbursement_matches_user_idx
  ON public.reimbursement_matches (user_id);
CREATE INDEX IF NOT EXISTS reimbursement_matches_inflow_idx
  ON public.reimbursement_matches (inflow_id);

ALTER TABLE public.reimbursement_matches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS reimbursement_matches_select_own ON public.reimbursement_matches;
CREATE POLICY reimbursement_matches_select_own ON public.reimbursement_matches
  FOR SELECT USING (auth.uid() = user_id);

-- Both transactions must belong to the same user who owns the match.
DROP POLICY IF EXISTS reimbursement_matches_insert_own ON public.reimbursement_matches;
CREATE POLICY reimbursement_matches_insert_own ON public.reimbursement_matches
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.transactions t
      WHERE t.id = expense_id AND t.user_id = auth.uid()
    )
    AND EXISTS (
      SELECT 1 FROM public.transactions t
      WHERE t.id = inflow_id AND t.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS reimbursement_matches_update_own ON public.reimbursement_matches;
CREATE POLICY reimbursement_matches_update_own ON public.reimbursement_matches
  FOR UPDATE USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.transactions t
      WHERE t.id = expense_id AND t.user_id = auth.uid()
    )
    AND EXISTS (
      SELECT 1 FROM public.transactions t
      WHERE t.id = inflow_id AND t.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS reimbursement_matches_delete_own ON public.reimbursement_matches;
CREATE POLICY reimbursement_matches_delete_own ON public.reimbursement_matches
  FOR DELETE USING (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.reimbursement_matches TO authenticated;
GRANT ALL ON public.reimbursement_matches TO service_role;
