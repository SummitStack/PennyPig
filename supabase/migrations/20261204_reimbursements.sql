-- Reimbursable spending: money you front for an employer, a client or a friend
-- and expect back.
-- - transactions.reimbursable marks the spending; it then stays out of
--   categories and spending stats until it's paid back.
-- - transactions.reimburse_from says who owes it (optional).
-- - reimbursement_matches links a deposit to the spending it pays back, with
--   the amount, so one deposit can cover several expenses and one expense can
--   be paid back in parts.
-- Apply BEFORE merging the PR that adds reimbursements. The app hides the
-- feature until this is applied, and nothing else depends on it.

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS reimbursable boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS reimburse_from text;

CREATE INDEX IF NOT EXISTS transactions_user_reimbursable_idx
  ON public.transactions (user_id)
  WHERE reimbursable;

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
