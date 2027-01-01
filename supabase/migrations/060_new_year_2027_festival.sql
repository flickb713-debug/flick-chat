-- =============================================================================
-- Migration 060: Flick Chat New Year 2027 Mega Event & Festival System
-- Self-contained, safe & idempotent:
--   - Creates public.avatar_decorations, public.user_decorations,
--     public.profile_effects, and public.user_profile_effects if missing
--     (fixes ERROR 42P01 when running 060 before migrations 016/018).
--   - Adds image_url column & 'exclusive' rarity check safely on existing DBs.
--   - Preserves all existing coins, inventories, & profiles.
--   - Strict RLS enabled on all tables; anon revoked completely.
-- =============================================================================

-- 0. Create base catalog & inventory tables if they do not exist yet
CREATE TABLE IF NOT EXISTS public.avatar_decorations (
  id text PRIMARY KEY,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 80),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 400),
  category text NOT NULL DEFAULT 'Avatar Decoration',
  price_coins integer NOT NULL CHECK (price_coins >= 0),
  rarity text NOT NULL DEFAULT 'epic' CHECK (rarity IN ('common', 'rare', 'epic', 'legendary', 'mythic', 'exclusive')),
  is_trending boolean NOT NULL DEFAULT false,
  is_available boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  accent_color text NOT NULL DEFAULT '#DC2626',
  image_url text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_decorations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  decoration_id text NOT NULL REFERENCES public.avatar_decorations(id) ON DELETE CASCADE,
  purchase_price integer NOT NULL CHECK (purchase_price >= 0),
  purchased_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, decoration_id)
);

CREATE INDEX IF NOT EXISTS idx_user_decorations_user_purchased
  ON public.user_decorations (user_id, purchased_at DESC);

CREATE TABLE IF NOT EXISTS public.profile_effects (
  id text PRIMARY KEY,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 80),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 400),
  category text NOT NULL DEFAULT 'Profile Effect',
  price_coins integer NOT NULL CHECK (price_coins >= 0),
  rarity text NOT NULL DEFAULT 'legendary' CHECK (rarity IN ('common', 'rare', 'epic', 'legendary', 'mythic', 'exclusive')),
  badge text,
  accent_color text NOT NULL DEFAULT '#DC2626',
  preview_key text NOT NULL,
  is_available boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_profile_effects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  effect_id text NOT NULL REFERENCES public.profile_effects(id) ON DELETE CASCADE,
  purchase_price integer NOT NULL CHECK (purchase_price >= 0),
  purchased_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, effect_id)
);

CREATE INDEX IF NOT EXISTS idx_user_profile_effects_user_purchased
  ON public.user_profile_effects (user_id, purchased_at DESC);

-- Ensure base catalog/inventory RLS & grants are safely applied
ALTER TABLE public.avatar_decorations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_decorations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profile_effects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_profile_effects ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.avatar_decorations FROM public, anon;
REVOKE ALL ON public.user_decorations FROM public, anon;
REVOKE ALL ON public.profile_effects FROM public, anon;
REVOKE ALL ON public.user_profile_effects FROM public, anon;

GRANT SELECT ON public.avatar_decorations TO authenticated;
GRANT SELECT ON public.user_decorations TO authenticated;
GRANT SELECT ON public.profile_effects TO authenticated;
GRANT SELECT ON public.user_profile_effects TO authenticated;

GRANT ALL ON public.avatar_decorations TO service_role;
GRANT ALL ON public.user_decorations TO service_role;
GRANT ALL ON public.profile_effects TO service_role;
GRANT ALL ON public.user_profile_effects TO service_role;

DROP POLICY IF EXISTS "avatar_decorations_select_authenticated" ON public.avatar_decorations;
CREATE POLICY "avatar_decorations_select_authenticated"
  ON public.avatar_decorations FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "user_decorations_select_own" ON public.user_decorations;
CREATE POLICY "user_decorations_select_own"
  ON public.user_decorations FOR SELECT TO authenticated
  USING (user_id = public.get_my_profile_id());

DROP POLICY IF EXISTS "profile_effects_select_authenticated" ON public.profile_effects;
CREATE POLICY "profile_effects_select_authenticated"
  ON public.profile_effects FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "user_profile_effects_select_own" ON public.user_profile_effects;
CREATE POLICY "user_profile_effects_select_own"
  ON public.user_profile_effects FOR SELECT TO authenticated
  USING (user_id = public.get_my_profile_id());

-- 1. Upgrade pre-existing avatar_decorations / profile_effects schemas safely
--    (adds image_url if missing and allows 'exclusive' rarity on pre-020 DBs).
DO $$
DECLARE
  v_con record;
BEGIN
  ALTER TABLE public.avatar_decorations
    ADD COLUMN IF NOT EXISTS image_url text;

  FOR v_con IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.avatar_decorations'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%rarity%'
  LOOP
    EXECUTE format('ALTER TABLE public.avatar_decorations DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;

  ALTER TABLE public.avatar_decorations
    ADD CONSTRAINT avatar_decorations_rarity_check
    CHECK (rarity IN ('common', 'rare', 'epic', 'legendary', 'mythic', 'exclusive'));

  FOR v_con IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.profile_effects'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%rarity%'
  LOOP
    EXECUTE format('ALTER TABLE public.profile_effects DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;

  ALTER TABLE public.profile_effects
    ADD CONSTRAINT profile_effects_rarity_check
    CHECK (rarity IN ('common', 'rare', 'epic', 'legendary', 'mythic', 'exclusive'));
END $$;

-- 2. Seed the 4 New Year 2027 Avatar Decorations (non-destructive, idempotent)
--    Preserves any admin-customized price_coins / is_available values on re-run.
INSERT INTO public.avatar_decorations (
  id, name, description, category, price_coins, rarity, is_trending, is_available, sort_order, accent_color, image_url
)
VALUES
  (
    'ny2027_golden_fireworks',
    'Golden Fireworks 2027',
    'Cinematic 3D HDR molten-gold fireworks burst halo with warm champagne reflections and shimmering 2027 ember particles.',
    'New Year 2027 Collection',
    4800,
    'legendary',
    true,
    true,
    201,
    '#F59E0B',
    '/assets/decorations/ny2027_golden_fireworks.svg'
  ),
  (
    'ny2027_diamond_blue',
    'Diamond Blue 2027',
    'Precision-faceted 3D HDR sapphire crystal bezel with glacial refraction sweeps and arctic diamond stardust.',
    'New Year 2027 Collection',
    4600,
    'exclusive',
    true,
    true,
    202,
    '#38BDF8',
    '/assets/decorations/ny2027_diamond_blue.svg'
  ),
  (
    'ny2027_purple_galaxy',
    'Purple Galaxy 2027',
    'Deep nebula vortex ring with iridescent violet-magenta HDR rims and orbiting celestial starlight particles.',
    'New Year 2027 Collection',
    4700,
    'mythic',
    true,
    true,
    203,
    '#A855F7',
    '/assets/decorations/ny2027_purple_galaxy.svg'
  ),
  (
    'ny2027_royal_crown',
    'Royal Golden Crown 2027',
    'Sovereign 24K brushed gold crown arch studded with ruby and sapphire cabochons and specular light glints.',
    'New Year 2027 Collection',
    5200,
    'exclusive',
    true,
    true,
    204,
    '#FACC15',
    '/assets/decorations/ny2027_royal_crown.svg'
  )
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  category = EXCLUDED.category,
  rarity = EXCLUDED.rarity,
  is_trending = EXCLUDED.is_trending,
  sort_order = EXCLUDED.sort_order,
  accent_color = EXCLUDED.accent_color,
  image_url = EXCLUDED.image_url;

-- 3. Seed the 4 New Year 2027 Animated Profile Effects (non-destructive, idempotent)
--    Synced with the redesigned photorealistic HDR effect catalog names.
INSERT INTO public.profile_effects (
  id, name, description, category, price_coins, rarity, badge, accent_color, preview_key, is_available, sort_order
)
VALUES
  (
    'ny2027_fx_fireworks',
    'Golden Fireworks',
    'Photorealistic golden willow and chrysanthemum fireworks bursting around your profile with cinematic lighting and trails.',
    'New Year 2027 Effects',
    1200,
    'legendary',
    'New Year 2027',
    '#F59E0B',
    'ny2027_fx_fireworks',
    true,
    201
  ),
  (
    'ny2027_fx_starfall',
    'Golden Starfall',
    'Realistic glowing golden stars and meteors streaking diagonally with depth parallax and anamorphic HDR shimmer.',
    'New Year 2027 Effects',
    1100,
    'epic',
    'New Year 2027',
    '#FBBF24',
    'ny2027_fx_starfall',
    true,
    202
  ),
  (
    'ny2027_fx_neon_galaxy',
    'Neon Galaxy',
    'Ultra-realistic 3D blue and violet cosmic energy rings orbiting behind your avatar with volumetric nebula lighting.',
    'New Year 2027 Effects',
    1300,
    'mythic',
    'New Year 2027',
    '#A855F7',
    'ny2027_fx_neon_galaxy',
    true,
    203
  ),
  (
    'ny2027_fx_royal_sparkle',
    'Royal Celebration',
    'Tumbling 3D metallic golden confetti ribbons, a floating 24K royal crown, and warm cinematic god-rays.',
    'New Year 2027 Effects',
    1500,
    'exclusive',
    'New Year 2027',
    '#FDE047',
    'ny2027_fx_royal_sparkle',
    true,
    204
  )
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  category = EXCLUDED.category,
  rarity = EXCLUDED.rarity,
  badge = EXCLUDED.badge,
  accent_color = EXCLUDED.accent_color,
  preview_key = EXCLUDED.preview_key,
  sort_order = EXCLUDED.sort_order;

-- 4. New Year Festival Event Configuration (singleton row managed via Owner Panel)
CREATE TABLE IF NOT EXISTS public.new_year_festival_config (
  id text PRIMARY KEY DEFAULT 'ny_2027',
  enabled boolean NOT NULL DEFAULT true,
  event_name text NOT NULL DEFAULT 'Flick Chat New Year Festival 2027',
  start_date timestamptz NOT NULL DEFAULT '2027-01-01T00:00:00.000Z',
  end_date timestamptz NOT NULL DEFAULT '2027-01-03T23:59:59.999Z',
  popup_enabled boolean NOT NULL DEFAULT true,
  popup_start_date timestamptz NOT NULL DEFAULT '2027-01-01T00:00:00.000Z',
  popup_end_date timestamptz NOT NULL DEFAULT '2027-01-06T23:59:59.999Z',
  force_show_popup boolean NOT NULL DEFAULT false,
  profile_opening_fireworks_enabled boolean NOT NULL DEFAULT true,
  daily_bonus_coins integer NOT NULL DEFAULT 150 CHECK (daily_bonus_coins >= 0 AND daily_bonus_coins <= 50000),
  mission_reward_coins jsonb NOT NULL DEFAULT '{"1":300,"2":400,"3":550}'::jsonb,
  item_overrides jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.new_year_festival_config (id)
VALUES ('ny_2027')
ON CONFLICT (id) DO NOTHING;

-- 5. Per-user Festival Progress, Mission Timers, & Persistent Popup Dismissal
CREATE TABLE IF NOT EXISTS public.new_year_festival_progress (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  popup_dismissed_at timestamptz,
  last_daily_bonus_date date,
  missions jsonb NOT NULL DEFAULT '{}'::jsonb,
  festival_coins_earned integer NOT NULL DEFAULT 0 CHECK (festival_coins_earned >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 6. Immutable Festival Reward History Ledger
--    transaction_id FK is attached conditionally so this migration succeeds
--    even if public.coin_transactions has not been created yet.
CREATE TABLE IF NOT EXISTS public.new_year_reward_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reward_type text NOT NULL CHECK (reward_type IN ('mission_reward', 'daily_bonus', 'decoration_unlock', 'effect_unlock')),
  mission_day integer CHECK (mission_day IS NULL OR mission_day IN (1, 2, 3)),
  coins_awarded integer NOT NULL DEFAULT 0 CHECK (coins_awarded >= 0),
  unlocked_item_type text CHECK (unlocked_item_type IS NULL OR unlocked_item_type IN ('decoration', 'effect')),
  unlocked_item_id text,
  transaction_id uuid,
  idempotency_key text NOT NULL UNIQUE,
  title text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF to_regclass('public.coin_transactions') IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM pg_constraint
      WHERE conname = 'new_year_reward_history_transaction_id_fkey'
        AND conrelid = 'public.new_year_reward_history'::regclass
    )
  THEN
    ALTER TABLE public.new_year_reward_history
      ADD CONSTRAINT new_year_reward_history_transaction_id_fkey
      FOREIGN KEY (transaction_id)
      REFERENCES public.coin_transactions(id)
      ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_ny_reward_history_user_created
  ON public.new_year_reward_history (user_id, created_at DESC);

-- 7. Strict RLS Policies (anon completely revoked)
ALTER TABLE public.new_year_festival_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.new_year_festival_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.new_year_reward_history ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.new_year_festival_config FROM public, anon;
REVOKE ALL ON public.new_year_festival_progress FROM public, anon;
REVOKE ALL ON public.new_year_reward_history FROM public, anon;

GRANT SELECT ON public.new_year_festival_config TO authenticated;
GRANT SELECT ON public.new_year_festival_progress TO authenticated;
GRANT SELECT ON public.new_year_reward_history TO authenticated;

GRANT ALL ON public.new_year_festival_config TO service_role;
GRANT ALL ON public.new_year_festival_progress TO service_role;
GRANT ALL ON public.new_year_reward_history TO service_role;

DROP POLICY IF EXISTS "ny_festival_config_select_auth" ON public.new_year_festival_config;
CREATE POLICY "ny_festival_config_select_auth"
  ON public.new_year_festival_config FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "ny_festival_progress_select_own" ON public.new_year_festival_progress;
CREATE POLICY "ny_festival_progress_select_own"
  ON public.new_year_festival_progress FOR SELECT TO authenticated
  USING (user_id = public.get_my_profile_id());

DROP POLICY IF EXISTS "ny_reward_history_select_own" ON public.new_year_reward_history;
CREATE POLICY "ny_reward_history_select_own"
  ON public.new_year_reward_history FOR SELECT TO authenticated
  USING (user_id = public.get_my_profile_id());

NOTIFY pgrst, 'reload schema';
