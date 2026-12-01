-- Investment accounts (brokerage, 401(k), IRA, HSA investments and the like).
-- They count toward net worth but are tracked, not budgeted.
-- Existing Plaid investment accounts saved as 'other' are moved to
-- 'investment' on their next sync, since Plaid's own type isn't stored here.

ALTER TABLE public.accounts
  DROP CONSTRAINT IF EXISTS accounts_account_type_check;

ALTER TABLE public.accounts
  ADD CONSTRAINT accounts_account_type_check CHECK (
    account_type = ANY (ARRAY[
      'credit'::text,
      'debit'::text,
      'checking'::text,
      'savings'::text,
      'cash'::text,
      'loan'::text,
      'investment'::text,
      'other'::text
    ])
  );
