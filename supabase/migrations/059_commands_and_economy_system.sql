-- =============================================================================
-- Migration 059: Independent Command Settings & Server Economy System
-- Safe & idempotent: never drops or overwrites existing user data.
-- Security: RLS enabled on all tables, anon revoked completely.
-- =============================================================================

-- 1. Independent per-group Slash Command settings (/ban, /kick, /help, /announce, /poll)
CREATE TABLE IF NOT EXISTS public.group_command_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  command_name text NOT NULL CHECK (command_name IN ('ban', 'kick', 'help', 'announce', 'poll')),
  enabled boolean NOT NULL DEFAULT true,
  required_permission text NOT NULL DEFAULT '',
  allowed_role_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  restricted_channel_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  custom_response text NOT NULL DEFAULT '',
  logging_channel_id uuid REFERENCES public.group_channels(id) ON DELETE SET NULL,
  require_confirmation boolean NOT NULL DEFAULT true,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conversation_id, command_name)
);

CREATE INDEX IF NOT EXISTS idx_group_command_settings_conv
  ON public.group_command_settings (conversation_id);

-- 2. Server-specific Economy configuration (prefix: ?)
CREATE TABLE IF NOT EXISTS public.group_economy_settings (
  conversation_id uuid PRIMARY KEY REFERENCES public.conversations(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  currency_name text NOT NULL DEFAULT 'Credits',
  currency_symbol text NOT NULL DEFAULT '✦',
  starting_balance bigint NOT NULL DEFAULT 0 CHECK (starting_balance >= 0),
  daily_reward bigint NOT NULL DEFAULT 250 CHECK (daily_reward >= 0),
  weekly_reward bigint NOT NULL DEFAULT 1200 CHECK (weekly_reward >= 0),
  work_reward_min bigint NOT NULL DEFAULT 80 CHECK (work_reward_min >= 0),
  work_reward_max bigint NOT NULL DEFAULT 220 CHECK (work_reward_max >= work_reward_min),
  beg_reward_min bigint NOT NULL DEFAULT 10 CHECK (beg_reward_min >= 0),
  beg_reward_max bigint NOT NULL DEFAULT 60 CHECK (beg_reward_max >= beg_reward_min),
  crime_reward_min bigint NOT NULL DEFAULT 120 CHECK (crime_reward_min >= 0),
  crime_reward_max bigint NOT NULL DEFAULT 350 CHECK (crime_reward_max >= crime_reward_min),
  daily_cooldown_seconds integer NOT NULL DEFAULT 86400 CHECK (daily_cooldown_seconds >= 60),
  weekly_cooldown_seconds integer NOT NULL DEFAULT 604800 CHECK (weekly_cooldown_seconds >= 60),
  work_cooldown_seconds integer NOT NULL DEFAULT 3600 CHECK (work_cooldown_seconds >= 10),
  beg_cooldown_seconds integer NOT NULL DEFAULT 900 CHECK (beg_cooldown_seconds >= 10),
  rob_cooldown_seconds integer NOT NULL DEFAULT 3600 CHECK (rob_cooldown_seconds >= 60),
  crime_cooldown_seconds integer NOT NULL DEFAULT 1800 CHECK (crime_cooldown_seconds >= 60),
  gamble_cooldown_seconds integer NOT NULL DEFAULT 30 CHECK (gamble_cooldown_seconds >= 0),
  min_balance bigint NOT NULL DEFAULT 0,
  max_balance bigint NOT NULL DEFAULT 100000000 CHECK (max_balance >= 100),
  transfers_enabled boolean NOT NULL DEFAULT true,
  transfer_tax_percent integer NOT NULL DEFAULT 0 CHECK (transfer_tax_percent BETWEEN 0 AND 50),
  max_transfer_amount bigint NOT NULL DEFAULT 50000 CHECK (max_transfer_amount >= 1),
  shop_enabled boolean NOT NULL DEFAULT true,
  leaderboard_enabled boolean NOT NULL DEFAULT true,
  rob_enabled boolean NOT NULL DEFAULT false,
  crime_enabled boolean NOT NULL DEFAULT true,
  gamble_enabled boolean NOT NULL DEFAULT false,
  gamble_max_bet bigint NOT NULL DEFAULT 5000 CHECK (gamble_max_bet >= 1),
  enabled_commands text[] NOT NULL DEFAULT ARRAY[
    'balance','daily','weekly','work','beg','deposit','withdraw',
    'pay','leaderboard','shop','inventory','crime','rob','gamble'
  ]::text[],
  allowed_role_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  admin_role_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  restricted_channel_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Server-specific user balances (wallet + bank; prevents negative balance)
CREATE TABLE IF NOT EXISTS public.group_economy_balances (
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  wallet bigint NOT NULL DEFAULT 0 CHECK (wallet >= 0),
  bank bigint NOT NULL DEFAULT 0 CHECK (bank >= 0),
  last_daily_at timestamptz,
  last_weekly_at timestamptz,
  last_work_at timestamptz,
  last_beg_at timestamptz,
  last_rob_at timestamptz,
  last_crime_at timestamptz,
  last_gamble_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_group_economy_balances_leaderboard
  ON public.group_economy_balances (conversation_id, wallet DESC, bank DESC);

-- 4. Server Economy immutable transaction ledger (with optional idempotency key)
CREATE TABLE IF NOT EXISTS public.group_economy_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  counterparty_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  tx_type text NOT NULL,
  amount bigint NOT NULL,
  wallet_after bigint NOT NULL DEFAULT 0,
  bank_after bigint NOT NULL DEFAULT 0,
  note text NOT NULL DEFAULT '',
  idempotency_key text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_group_economy_tx_conv_created
  ON public.group_economy_transactions (conversation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_group_economy_tx_user
  ON public.group_economy_transactions (conversation_id, user_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_group_economy_tx_idempotency
  ON public.group_economy_transactions (conversation_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 5. Server Economy shop items & user inventory
CREATE TABLE IF NOT EXISTS public.group_economy_shop_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  price bigint NOT NULL CHECK (price >= 1),
  icon_emoji text NOT NULL DEFAULT '🎁',
  stock integer CHECK (stock IS NULL OR stock >= 0),
  role_id uuid REFERENCES public.group_roles(id) ON DELETE SET NULL,
  enabled boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_group_economy_shop_conv
  ON public.group_economy_shop_items (conversation_id, enabled, price ASC);

CREATE TABLE IF NOT EXISTS public.group_economy_inventory (
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES public.group_economy_shop_items(id) ON DELETE CASCADE,
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id, item_id)
);

-- 6. Strict RLS: revoke anon completely; backend service role performs validated operations
ALTER TABLE public.group_command_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_economy_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_economy_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_economy_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_economy_shop_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_economy_inventory ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.group_command_settings FROM anon;
REVOKE ALL ON public.group_economy_settings FROM anon;
REVOKE ALL ON public.group_economy_balances FROM anon;
REVOKE ALL ON public.group_economy_transactions FROM anon;
REVOKE ALL ON public.group_economy_shop_items FROM anon;
REVOKE ALL ON public.group_economy_inventory FROM anon;

GRANT SELECT ON public.group_command_settings TO authenticated;
GRANT SELECT ON public.group_economy_settings TO authenticated;
GRANT SELECT ON public.group_economy_balances TO authenticated;
GRANT SELECT ON public.group_economy_transactions TO authenticated;
GRANT SELECT ON public.group_economy_shop_items TO authenticated;
GRANT SELECT ON public.group_economy_inventory TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='group_command_settings' AND policyname='members_read_command_settings'
  ) THEN
    CREATE POLICY members_read_command_settings ON public.group_command_settings
      FOR SELECT TO authenticated
      USING (EXISTS (
        SELECT 1 FROM public.conversation_members cm
        JOIN public.profiles p ON p.id = cm.user_id
        WHERE cm.conversation_id = group_command_settings.conversation_id
          AND p.firebase_uid = (auth.jwt() ->> 'sub')
      ));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='group_economy_settings' AND policyname='members_read_economy_settings'
  ) THEN
    CREATE POLICY members_read_economy_settings ON public.group_economy_settings
      FOR SELECT TO authenticated
      USING (EXISTS (
        SELECT 1 FROM public.conversation_members cm
        JOIN public.profiles p ON p.id = cm.user_id
        WHERE cm.conversation_id = group_economy_settings.conversation_id
          AND p.firebase_uid = (auth.jwt() ->> 'sub')
      ));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='group_economy_balances' AND policyname='members_read_economy_balances'
  ) THEN
    CREATE POLICY members_read_economy_balances ON public.group_economy_balances
      FOR SELECT TO authenticated
      USING (EXISTS (
        SELECT 1 FROM public.conversation_members cm
        JOIN public.profiles p ON p.id = cm.user_id
        WHERE cm.conversation_id = group_economy_balances.conversation_id
          AND p.firebase_uid = (auth.jwt() ->> 'sub')
      ));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='group_economy_transactions' AND policyname='self_read_economy_transactions'
  ) THEN
    CREATE POLICY self_read_economy_transactions ON public.group_economy_transactions
      FOR SELECT TO authenticated
      USING (EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = group_economy_transactions.user_id
          AND p.firebase_uid = (auth.jwt() ->> 'sub')
      ));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='group_economy_shop_items' AND policyname='members_read_shop_items'
  ) THEN
    CREATE POLICY members_read_shop_items ON public.group_economy_shop_items
      FOR SELECT TO authenticated
      USING (EXISTS (
        SELECT 1 FROM public.conversation_members cm
        JOIN public.profiles p ON p.id = cm.user_id
        WHERE cm.conversation_id = group_economy_shop_items.conversation_id
          AND p.firebase_uid = (auth.jwt() ->> 'sub')
      ));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='group_economy_inventory' AND policyname='self_read_economy_inventory'
  ) THEN
    CREATE POLICY self_read_economy_inventory ON public.group_economy_inventory
      FOR SELECT TO authenticated
      USING (EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = group_economy_inventory.user_id
          AND p.firebase_uid = (auth.jwt() ->> 'sub')
      ));
  END IF;
END $$;
