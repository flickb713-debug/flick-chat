-- ============================================================================
-- Migration 056 (FIXED): Poll Custom/Server Icons + Complete Server Boost Economy Rebuild
-- Safe & idempotent:
--   - Matches exact server/groupsRouter.ts RPC signature & parameter names
--   - Allows 'annual_subscription_monthly' in boost_credit_grants.source_type
--   - Safely upgrades existing tables created by earlier 052 / 055 / 056 runs
--   - Uses public.get_my_profile_id() for RLS
-- ============================================================================

-- 1. Extend polls & poll_options to persist custom uploaded icons and server emoji icons
DO $$
BEGIN
  IF to_regclass('public.polls') IS NOT NULL THEN
    ALTER TABLE public.polls
      ADD COLUMN IF NOT EXISTS icon_url text NULL,
      ADD COLUMN IF NOT EXISTS icon_kind text NOT NULL DEFAULT 'emoji',
      ADD COLUMN IF NOT EXISTS icon_server_id uuid NULL;
  END IF;

  IF to_regclass('public.poll_options') IS NOT NULL THEN
    ALTER TABLE public.poll_options
      ADD COLUMN IF NOT EXISTS icon_emoji text NULL,
      ADD COLUMN IF NOT EXISTS icon_url text NULL,
      ADD COLUMN IF NOT EXISTS icon_kind text NULL,
      ADD COLUMN IF NOT EXISTS icon_server_id uuid NULL;
  END IF;
END $$;

-- 2. Extend boost_transactions with coin cost, source classification, status & reference_id
DO $$
BEGIN
  IF to_regclass('public.boost_transactions') IS NOT NULL THEN
    ALTER TABLE public.boost_transactions
      ADD COLUMN IF NOT EXISTS amount_coins integer NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS boost_source text NOT NULL DEFAULT 'coins',
      ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'completed',
      ADD COLUMN IF NOT EXISTS reference_id text NULL,
      ADD COLUMN IF NOT EXISTS idempotency_key text NULL;

    -- Backfill any NULL status / boost_source before checking
    UPDATE public.boost_transactions
    SET status = COALESCE(NULLIF(trim(status), ''), 'completed'),
        boost_source = COALESCE(NULLIF(trim(boost_source), ''), 'coins')
    WHERE status IS NULL OR boost_source IS NULL;

    -- Ensure unique constraint/index exists for idempotency_key ON CONFLICT targets
    IF NOT EXISTS (
      SELECT 1
      FROM pg_indexes
      WHERE schemaname = 'public'
        AND tablename = 'boost_transactions'
        AND indexdef ILIKE '%UNIQUE%'
        AND indexdef ILIKE '%(idempotency_key)%'
    ) THEN
      CREATE UNIQUE INDEX IF NOT EXISTS idx_boost_transactions_idempotency_key_unique
        ON public.boost_transactions (idempotency_key);
    END IF;

    ALTER TABLE public.boost_transactions
      DROP CONSTRAINT IF EXISTS boost_transactions_tx_type_check;

    ALTER TABLE public.boost_transactions
      ADD CONSTRAINT boost_transactions_tx_type_check CHECK (
        tx_type IN (
          'purchase_coins',
          'shards_grant',
          'shards_plan_grant',
          'annual_monthly_grant',
          'admin_grant',
          'allocate',
          'remove',
          'reallocate_out',
          'reallocate_in',
          'level_activate',
          'level_downgrade',
          'expired',
          'failed_attempt'
        )
      );

    ALTER TABLE public.boost_transactions
      DROP CONSTRAINT IF EXISTS boost_transactions_status_check;

    ALTER TABLE public.boost_transactions
      ADD CONSTRAINT boost_transactions_status_check CHECK (
        status IN ('completed', 'pending', 'failed', 'reversed')
      );
  END IF;
END $$;

-- 3. Ensure user_boost_balances exists (in case 052 wasn't run yet)
CREATE TABLE IF NOT EXISTS public.user_boost_balances (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  total_boosts integer NOT NULL DEFAULT 0 CHECK (total_boosts >= 0),
  spent_boosts integer NOT NULL DEFAULT 0 CHECK (spent_boosts >= 0),
  lifetime_acquired integer NOT NULL DEFAULT 0 CHECK (lifetime_acquired >= 0),
  shards_synced_tier text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_boost_balances_spent_le_total CHECK (spent_boosts <= total_boosts)
);

-- 4. Boost Credit Grants Ledger (prevents duplicate Shards Plan & Annual Monthly grants)
CREATE TABLE IF NOT EXISTS public.boost_credit_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  source_type text NOT NULL,
  source_ref text NOT NULL,
  plan_id text NULL,
  billing_month text NULL,
  credits_granted integer NOT NULL CHECK (credits_granted >= 0),
  credits_used integer NOT NULL DEFAULT 0 CHECK (credits_used >= 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'exhausted', 'expired', 'revoked')),
  granted_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, source_ref)
);

-- Safely upgrade source_type constraint if boost_credit_grants already existed from an earlier draft
ALTER TABLE public.boost_credit_grants
  DROP CONSTRAINT IF EXISTS boost_credit_grants_source_type_check;

ALTER TABLE public.boost_credit_grants
  ADD CONSTRAINT boost_credit_grants_source_type_check CHECK (
    source_type IN (
      'shards_plan',
      'annual_subscription_monthly',
      'annual_monthly',
      'coins',
      'admin'
    )
  );

-- Ensure UNIQUE (user_id, source_ref) exists even if table pre-existed without it
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'boost_credit_grants'
      AND indexdef ILIKE '%UNIQUE%'
      AND indexdef ILIKE '%(user_id, source_ref)%'
  ) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS idx_boost_credit_grants_user_source_ref_unique
      ON public.boost_credit_grants (user_id, source_ref);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_boost_credit_grants_user_granted
  ON public.boost_credit_grants (user_id, granted_at DESC);

CREATE INDEX IF NOT EXISTS idx_boost_credit_grants_source_month
  ON public.boost_credit_grants (source_type, billing_month)
  WHERE billing_month IS NOT NULL;

-- 5. Enable strict RLS on boost_credit_grants (uses Firebase Auth helper get_my_profile_id())
ALTER TABLE public.boost_credit_grants ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS boost_credit_grants_select_own ON public.boost_credit_grants;
CREATE POLICY boost_credit_grants_select_own ON public.boost_credit_grants
  FOR SELECT
  TO authenticated
  USING (user_id = public.get_my_profile_id());

-- 6. Enforce real server boost levels (clamp any stale elevated activated_boost_level)
DO $$
BEGIN
  IF to_regclass('public.conversations') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'conversations' AND column_name = 'activated_boost_level'
     )
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'conversations' AND column_name = 'boost_count'
     ) THEN
    UPDATE public.conversations
    SET activated_boost_level = LEAST(
      COALESCE(activated_boost_level, 0),
      CASE
        WHEN COALESCE(boost_count, 0) >= 7 THEN 3
        WHEN COALESCE(boost_count, 0) >= 5 THEN 2
        WHEN COALESCE(boost_count, 0) >= 2 THEN 1
        ELSE 0
      END
    )
    WHERE type = 'group'
      AND COALESCE(activated_boost_level, 0) > CASE
        WHEN COALESCE(boost_count, 0) >= 7 THEN 3
        WHEN COALESCE(boost_count, 0) >= 5 THEN 2
        WHEN COALESCE(boost_count, 0) >= 2 THEN 1
        ELSE 0
      END;
  END IF;
END $$;

-- 7. Atomic Boost Purchase RPC updated to standard 10,000 Coins default price
CREATE OR REPLACE FUNCTION public.boost_acquire_with_coins(
  p_user_id uuid,
  p_quantity integer,
  p_coin_cost_per_boost integer DEFAULT 10000,
  p_idempotency_key text DEFAULT NULL
)
RETURNS TABLE (
  total_boosts integer,
  spent_boosts integer,
  available_boosts integer,
  coins_remaining integer,
  already_processed boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing_tx record;
  v_prof record;
  v_bal record;
  v_total_cost integer;
  v_coins_before integer;
  v_coins_after integer;
  v_total_after integer;
  v_spent_after integer;
  v_avail_after integer;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'User ID is required' USING errcode = '22023';
  END IF;
  IF p_quantity IS NULL OR p_quantity < 1 OR p_quantity > 10 THEN
    RAISE EXCEPTION 'Quantity must be between 1 and 10 boosts' USING errcode = '22023';
  END IF;
  IF p_coin_cost_per_boost IS NULL OR p_coin_cost_per_boost <= 0 THEN
    RAISE EXCEPTION 'Invalid coin price' USING errcode = '22023';
  END IF;

  IF p_idempotency_key IS NOT NULL AND length(trim(p_idempotency_key)) > 0 THEN
    SELECT * INTO v_existing_tx
    FROM public.boost_transactions
    WHERE idempotency_key = trim(p_idempotency_key)
    LIMIT 1;

    IF FOUND THEN
      SELECT coins INTO v_coins_after FROM public.profiles WHERE id = p_user_id;
      RETURN QUERY
      SELECT
        v_existing_tx.balance_total_after,
        v_existing_tx.balance_spent_after,
        v_existing_tx.balance_available_after,
        COALESCE(v_coins_after, 0),
        true;
      RETURN;
    END IF;
  END IF;

  PERFORM set_config('app.economy_bypass', 'on', true);

  SELECT id, coins INTO v_prof
  FROM public.profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found' USING errcode = 'P0002';
  END IF;

  v_total_cost := p_quantity * p_coin_cost_per_boost;
  v_coins_before := COALESCE(v_prof.coins, 0);

  IF v_coins_before < v_total_cost THEN
    RAISE EXCEPTION 'Insufficient FLICK Coins: need %, available %', v_total_cost, v_coins_before
      USING errcode = '22023';
  END IF;

  v_coins_after := v_coins_before - v_total_cost;

  UPDATE public.profiles
  SET coins = v_coins_after,
      updated_at = now()
  WHERE id = p_user_id;

  INSERT INTO public.user_boost_balances (user_id, total_boosts, spent_boosts, lifetime_acquired)
  VALUES (p_user_id, 0, 0, 0)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO v_bal
  FROM public.user_boost_balances
  WHERE user_id = p_user_id
  FOR UPDATE;

  v_total_after := COALESCE(v_bal.total_boosts, 0) + p_quantity;
  v_spent_after := COALESCE(v_bal.spent_boosts, 0);
  v_avail_after := GREATEST(0, v_total_after - v_spent_after);

  UPDATE public.user_boost_balances
  SET total_boosts = v_total_after,
      lifetime_acquired = COALESCE(v_bal.lifetime_acquired, 0) + p_quantity,
      updated_at = now()
  WHERE user_id = p_user_id;

  INSERT INTO public.boost_transactions (
    user_id,
    conversation_id,
    tx_type,
    boost_delta,
    amount_coins,
    boost_source,
    status,
    balance_available_after,
    balance_spent_after,
    balance_total_after,
    idempotency_key,
    metadata
  ) VALUES (
    p_user_id,
    NULL,
    'purchase_coins',
    p_quantity,
    v_total_cost,
    'coins',
    'completed',
    v_avail_after,
    v_spent_after,
    v_total_after,
    NULLIF(trim(COALESCE(p_idempotency_key, '')), ''),
    jsonb_build_object(
      'quantity', p_quantity,
      'coins_spent', v_total_cost,
      'unit_price', p_coin_cost_per_boost
    )
  );

  RETURN QUERY SELECT v_total_after, v_spent_after, v_avail_after, v_coins_after, false;
END;
$$;

REVOKE ALL ON FUNCTION public.boost_acquire_with_coins(uuid, integer, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.boost_acquire_with_coins(uuid, integer, integer, text) TO service_role;

-- 8. Atomic Idempotent Plan / Annual Monthly Credit Grant RPC
-- Drop any old mismatched overload so PostgREST resolves cleanly
DROP FUNCTION IF EXISTS public.boost_grant_entitlement_credits(uuid, text, text, integer, text, text, timestamptz, jsonb);
DROP FUNCTION IF EXISTS public.boost_grant_entitlement_credits(uuid, text, text, text, integer, text, jsonb);

CREATE OR REPLACE FUNCTION public.boost_grant_entitlement_credits(
  p_user_id uuid,
  p_source_type text,
  p_source_ref text,
  p_billing_month text DEFAULT NULL,
  p_credits integer DEFAULT 2,
  p_tx_type text DEFAULT 'shards_grant',
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS TABLE (
  granted boolean,
  total_boosts integer,
  spent_boosts integer,
  available_boosts integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_grant_id uuid;
  v_bal record;
  v_total_after integer;
  v_spent_after integer;
  v_avail_after integer;
  v_clean_source text;
  v_tx_type text;
  v_plan_id text;
BEGIN
  IF p_user_id IS NULL OR p_credits IS NULL OR p_credits <= 0 OR COALESCE(trim(p_source_ref), '') = '' THEN
    RAISE EXCEPTION 'Invalid grant parameters' USING errcode = '22023';
  END IF;

  -- Normalize source_type safely
  v_clean_source := CASE
    WHEN lower(trim(COALESCE(p_source_type, ''))) IN ('annual_subscription_monthly', 'annual_monthly') THEN 'annual_subscription_monthly'
    WHEN lower(trim(COALESCE(p_source_type, ''))) = 'shards_plan' THEN 'shards_plan'
    WHEN lower(trim(COALESCE(p_source_type, ''))) = 'coins' THEN 'coins'
    ELSE 'admin'
  END;

  v_plan_id := NULLIF(trim(COALESCE(p_metadata->>'tier', p_metadata->>'plan_id', '')), '');

  INSERT INTO public.boost_credit_grants (
    user_id,
    source_type,
    source_ref,
    plan_id,
    billing_month,
    credits_granted,
    metadata
  ) VALUES (
    p_user_id,
    v_clean_source,
    trim(p_source_ref),
    v_plan_id,
    NULLIF(trim(COALESCE(p_billing_month, '')), ''),
    p_credits,
    COALESCE(p_metadata, '{}'::jsonb)
  )
  ON CONFLICT (user_id, source_ref) DO NOTHING
  RETURNING id INTO v_grant_id;

  INSERT INTO public.user_boost_balances (user_id, total_boosts, spent_boosts, lifetime_acquired)
  VALUES (p_user_id, 0, 0, 0)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO v_bal
  FROM public.user_boost_balances
  WHERE user_id = p_user_id
  FOR UPDATE;

  IF v_grant_id IS NULL THEN
    -- Already granted for this exact source_ref (idempotent no-op)
    RETURN QUERY
    SELECT
      false,
      COALESCE(v_bal.total_boosts, 0),
      COALESCE(v_bal.spent_boosts, 0),
      GREATEST(0, COALESCE(v_bal.total_boosts, 0) - COALESCE(v_bal.spent_boosts, 0));
    RETURN;
  END IF;

  v_total_after := COALESCE(v_bal.total_boosts, 0) + p_credits;
  v_spent_after := COALESCE(v_bal.spent_boosts, 0);
  v_avail_after := GREATEST(0, v_total_after - v_spent_after);

  UPDATE public.user_boost_balances
  SET total_boosts = v_total_after,
      lifetime_acquired = COALESCE(v_bal.lifetime_acquired, 0) + p_credits,
      updated_at = now()
  WHERE user_id = p_user_id;

  v_tx_type := CASE
    WHEN p_tx_type IN ('shards_grant', 'shards_plan_grant', 'annual_monthly_grant', 'admin_grant') THEN p_tx_type
    WHEN v_clean_source = 'annual_subscription_monthly' THEN 'annual_monthly_grant'
    WHEN v_clean_source = 'shards_plan' THEN 'shards_grant'
    ELSE 'admin_grant'
  END;

  INSERT INTO public.boost_transactions (
    user_id,
    conversation_id,
    tx_type,
    boost_delta,
    amount_coins,
    boost_source,
    status,
    balance_available_after,
    balance_spent_after,
    balance_total_after,
    idempotency_key,
    reference_id,
    metadata
  ) VALUES (
    p_user_id,
    NULL,
    v_tx_type,
    p_credits,
    0,
    v_clean_source,
    'completed',
    v_avail_after,
    v_spent_after,
    v_total_after,
    trim(p_source_ref),
    trim(p_source_ref),
    COALESCE(p_metadata, '{}'::jsonb) || jsonb_build_object(
      'source_type', v_clean_source,
      'billing_month', NULLIF(trim(COALESCE(p_billing_month, '')), ''),
      'credits_granted', p_credits
    )
  )
  ON CONFLICT (idempotency_key) DO NOTHING;

  RETURN QUERY SELECT true, v_total_after, v_spent_after, v_avail_after;
END;
$$;

REVOKE ALL ON FUNCTION public.boost_grant_entitlement_credits(uuid, text, text, text, integer, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.boost_grant_entitlement_credits(uuid, text, text, text, integer, text, jsonb) TO service_role;

-- Refresh PostgREST schema cache
NOTIFY pgrst, 'reload schema';
