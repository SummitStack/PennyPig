-- One-way budget sharing.
--
-- An owner gives another PennyPig user access to view and edit the owner's
-- budget. The grant is one way: the person who gets access does not share
-- their own budget back.
--
-- How access works: the app sends the header `x-pennypig-account: <owner id>`
-- while someone is viewing a budget shared with them. public.acting_user_id()
-- turns that into the owner's id only when a share from that owner to the
-- signed-in user exists. With no header (or the user's own id) it is the
-- signed-in user, as before. A header naming anyone else gives NULL, so the
-- request sees nothing and can write nothing.
--
-- Every row policy that said `auth.uid() = user_id` now says
-- `user_id = (select public.acting_user_id())`. With no header that is the
-- same thing as before, so nothing changes for anyone who isn't sharing.
--
-- Safe to apply before the app code ships: the current app never sends the
-- header, and no shares exist until someone creates one.

-- ---------------------------------------------------------------------------
-- Shares
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.account_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT account_shares_owner_member_key UNIQUE (owner_id, member_id),
  CONSTRAINT account_shares_not_self CHECK (owner_id <> member_id)
);

CREATE INDEX IF NOT EXISTS account_shares_member_idx ON public.account_shares (member_id);

ALTER TABLE public.account_shares ENABLE ROW LEVEL SECURITY;

-- Both sides can see a share; only the owner can remove it. Shares are created
-- only through share_my_budget(), which checks who is asking.
DROP POLICY IF EXISTS account_shares_select ON public.account_shares;
CREATE POLICY account_shares_select ON public.account_shares
  FOR SELECT USING (auth.uid() = owner_id OR auth.uid() = member_id);

DROP POLICY IF EXISTS account_shares_delete_owner ON public.account_shares;
CREATE POLICY account_shares_delete_owner ON public.account_shares
  FOR DELETE USING (auth.uid() = owner_id);

REVOKE ALL ON public.account_shares FROM anon;
REVOKE INSERT, UPDATE ON public.account_shares FROM authenticated;
GRANT SELECT, DELETE ON public.account_shares TO authenticated;

-- ---------------------------------------------------------------------------
-- Whose data this request acts on
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.acting_user_id()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  uid uuid := auth.uid();
  headers text := current_setting('request.headers', true);
  raw text;
  owner uuid;
BEGIN
  IF uid IS NULL THEN
    RETURN NULL;
  END IF;

  IF headers IS NOT NULL AND headers <> '' THEN
    raw := (headers::json) ->> 'x-pennypig-account';
  END IF;

  IF raw IS NULL OR raw = '' THEN
    RETURN uid;
  END IF;

  IF raw !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN NULL;
  END IF;

  owner := raw::uuid;
  IF owner = uid THEN
    RETURN uid;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.account_shares s
    WHERE s.owner_id = owner AND s.member_id = uid
  ) THEN
    RETURN owner;
  END IF;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.acting_user_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.acting_user_id() TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Share management (owner acts as themself only)
-- ---------------------------------------------------------------------------

-- Gives the user with this email access to the signed-in user's budget.
-- Refused while the caller is viewing someone else's budget, so a person
-- with access can't pass the owner's budget on.
CREATE OR REPLACE FUNCTION public.share_my_budget(p_email text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  uid uuid := auth.uid();
  member uuid;
  member_email text;
  share_id uuid;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF public.acting_user_id() IS DISTINCT FROM uid THEN
    RAISE EXCEPTION 'Switch back to your own budget to share it.';
  END IF;
  IF p_email IS NULL OR length(trim(p_email)) = 0 THEN
    RAISE EXCEPTION 'Enter an email address.';
  END IF;

  SELECT u.id, u.email INTO member, member_email
  FROM auth.users u
  WHERE lower(u.email) = lower(trim(p_email))
  LIMIT 1;

  IF member IS NULL THEN
    RAISE EXCEPTION 'No PennyPig account uses that email yet. Ask them to sign up first.';
  END IF;
  IF member = uid THEN
    RAISE EXCEPTION 'That''s your own email.';
  END IF;

  INSERT INTO public.account_shares (owner_id, member_id)
  VALUES (uid, member)
  ON CONFLICT ON CONSTRAINT account_shares_owner_member_key DO NOTHING
  RETURNING id INTO share_id;

  IF share_id IS NULL THEN
    SELECT s.id INTO share_id FROM public.account_shares s
    WHERE s.owner_id = uid AND s.member_id = member;
  END IF;

  RETURN jsonb_build_object('id', share_id, 'member_id', member, 'member_email', member_email);
END;
$$;

-- Takes access away. Only the owner can.
CREATE OR REPLACE FUNCTION public.revoke_budget_share(p_share_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  uid uuid := auth.uid();
  n integer;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  DELETE FROM public.account_shares WHERE id = p_share_id AND owner_id = uid;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n > 0;
END;
$$;

-- Shares the signed-in user is part of, with the other person's email.
CREATE OR REPLACE FUNCTION public.list_budget_shares()
RETURNS TABLE (
  id uuid,
  direction text,
  owner_id uuid,
  owner_email text,
  member_id uuid,
  member_email text,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    s.id,
    CASE WHEN s.owner_id = auth.uid() THEN 'outgoing' ELSE 'incoming' END,
    s.owner_id,
    o.email::text,
    s.member_id,
    m.email::text,
    s.created_at
  FROM public.account_shares s
  JOIN auth.users o ON o.id = s.owner_id
  JOIN auth.users m ON m.id = s.member_id
  WHERE auth.uid() IS NOT NULL
    AND (s.owner_id = auth.uid() OR s.member_id = auth.uid())
  ORDER BY s.created_at;
$$;

REVOKE ALL ON FUNCTION public.share_my_budget(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.revoke_budget_share(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_budget_shares() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.share_my_budget(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_budget_share(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_budget_shares() TO authenticated;

-- ---------------------------------------------------------------------------
-- Row policies: own rows, or the owner's rows for someone they shared with
-- ---------------------------------------------------------------------------

DO $$
DECLARE
  t text;
  p record;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'accounts', 'budgets', 'categories', 'category_targets', 'payee_category_rules',
    'payee_rename_rules', 'plaid_items', 'recurring_transactions', 'transaction_splits',
    'transactions', 'account_reconciliations', 'reimbursement_matches'
  ]
  LOOP
    FOR p IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = t LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, t);
    END LOOP;

    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT USING (user_id = (SELECT public.acting_user_id()))',
      t || '_select', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR DELETE USING (user_id = (SELECT public.acting_user_id()))',
      t || '_delete', t);

    IF t <> 'reimbursement_matches' THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR INSERT WITH CHECK (user_id = (SELECT public.acting_user_id()))',
        t || '_insert', t);
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR UPDATE USING (user_id = (SELECT public.acting_user_id())) WITH CHECK (user_id = (SELECT public.acting_user_id()))',
        t || '_update', t);
    END IF;
  END LOOP;
END;
$$;

-- A match may only join two transactions of the same budget.
CREATE POLICY reimbursement_matches_insert ON public.reimbursement_matches
  FOR INSERT WITH CHECK (
    user_id = (SELECT public.acting_user_id())
    AND EXISTS (SELECT 1 FROM public.transactions t WHERE t.id = expense_id AND t.user_id = (SELECT public.acting_user_id()))
    AND EXISTS (SELECT 1 FROM public.transactions t WHERE t.id = inflow_id AND t.user_id = (SELECT public.acting_user_id()))
  );

CREATE POLICY reimbursement_matches_update ON public.reimbursement_matches
  FOR UPDATE USING (user_id = (SELECT public.acting_user_id()))
  WITH CHECK (
    user_id = (SELECT public.acting_user_id())
    AND EXISTS (SELECT 1 FROM public.transactions t WHERE t.id = expense_id AND t.user_id = (SELECT public.acting_user_id()))
    AND EXISTS (SELECT 1 FROM public.transactions t WHERE t.id = inflow_id AND t.user_id = (SELECT public.acting_user_id()))
  );

-- public.users holds the budget's settings (start month, household size and
-- the like), so the person with access reads and saves the owner's row.
-- Creating a profile row stays the signed-in user's own.
DO $$
DECLARE
  p record;
BEGIN
  FOR p IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'users' LOOP
    EXECUTE format('DROP POLICY %I ON public.users', p.policyname);
  END LOOP;
END;
$$;

CREATE POLICY users_select ON public.users
  FOR SELECT USING (id = (SELECT public.acting_user_id()));
CREATE POLICY users_insert_own ON public.users
  FOR INSERT WITH CHECK (id = auth.uid());
CREATE POLICY users_update ON public.users
  FOR UPDATE USING (id = (SELECT public.acting_user_id()))
  WITH CHECK (id = (SELECT public.acting_user_id()));

-- ---------------------------------------------------------------------------
-- Plaid RPCs follow the same rule, so a bank linked or synced while viewing a
-- shared budget belongs to that budget's owner.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_plaid_access_token(p_plaid_item_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  tok text;
  uid uuid := public.acting_user_id();
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT access_token INTO tok
  FROM public.plaid_items
  WHERE id = p_plaid_item_id
    AND user_id = uid;

  RETURN tok;
END;
$function$;

CREATE OR REPLACE FUNCTION public.upsert_plaid_item(
  p_item_id text,
  p_access_token text,
  p_institution_id text DEFAULT NULL::text,
  p_institution_name text DEFAULT 'Plaid Connected'::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  uid uuid := public.acting_user_id();
  v_id uuid;
  v_plaid_item_id text;
  v_institution_name text;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_item_id IS NULL OR length(trim(p_item_id)) = 0 THEN
    RAISE EXCEPTION 'item_id required';
  END IF;

  IF p_access_token IS NULL OR length(trim(p_access_token)) = 0 THEN
    RAISE EXCEPTION 'access_token required';
  END IF;

  INSERT INTO public.plaid_items AS pi (
    user_id,
    item_id,
    access_token,
    institution_id,
    institution_name,
    updated_at
  )
  VALUES (
    uid,
    p_item_id,
    p_access_token,
    p_institution_id,
    COALESCE(NULLIF(trim(p_institution_name), ''), 'Plaid Connected'),
    now()
  )
  ON CONFLICT ON CONSTRAINT plaid_items_item_id_key DO UPDATE SET
    access_token = EXCLUDED.access_token,
    institution_id = COALESCE(EXCLUDED.institution_id, pi.institution_id),
    institution_name = COALESCE(EXCLUDED.institution_name, pi.institution_name),
    updated_at = now()
  WHERE pi.user_id = uid
  RETURNING pi.id, pi.item_id, pi.institution_name
  INTO v_id, v_plaid_item_id, v_institution_name;

  IF v_id IS NULL THEN
    RAISE EXCEPTION 'Plaid item belongs to another user or could not be saved';
  END IF;

  RETURN jsonb_build_object(
    'id', v_id,
    'item_id', v_plaid_item_id,
    'institution_name', v_institution_name
  );
END;
$function$;
