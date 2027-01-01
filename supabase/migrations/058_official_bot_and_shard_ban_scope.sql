-- ============================================================================
-- Migration 058: Official FLICK CHAT Bot Logs & Account-Scoped Shard Bans
-- Safe, idempotent, non-destructive migration.
-- Run in Supabase SQL Editor.
-- ============================================================================

-- 1. Optional metadata columns on public.messages for Official Bot messages
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'messages'
  ) THEN
    ALTER TABLE public.messages
      ADD COLUMN IF NOT EXISTS is_official_bot boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS bot_event_type text,
      ADD COLUMN IF NOT EXISTS bot_metadata jsonb;
  END IF;
END $$;

-- 2. Official Bot Event Logs (immutable history of every system event)
CREATE TABLE IF NOT EXISTS public.bot_event_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type text NOT NULL CHECK (
    event_type IN (
      'server_created',
      'member_joined',
      'member_left',
      'member_banned',
      'member_unbanned',
      'member_boosted',
      'shard_plan_gifted',
      'shard_plan_activated'
    )
  ),
  conversation_id uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
  channel_id uuid,
  actor_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  target_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  target_username text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bot_event_logs_created_at
  ON public.bot_event_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bot_event_logs_event_type
  ON public.bot_event_logs (event_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bot_event_logs_conversation_id
  ON public.bot_event_logs (conversation_id, created_at DESC);

-- 3. Official Bot Message Delivery Logs (tracks per-delivery status + safe retries)
CREATE TABLE IF NOT EXISTS public.bot_delivery_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_log_id uuid REFERENCES public.bot_event_logs(id) ON DELETE SET NULL,
  conversation_id uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
  channel_id uuid,
  message_id uuid,
  event_type text NOT NULL CHECK (
    event_type IN (
      'server_created',
      'member_joined',
      'member_left',
      'member_banned',
      'member_unbanned',
      'member_boosted',
      'shard_plan_gifted',
      'shard_plan_activated'
    )
  ),
  status text NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'sent', 'failed', 'retrying')
  ),
  attempt_count integer NOT NULL DEFAULT 1 CHECK (attempt_count >= 0),
  content text NOT NULL DEFAULT '',
  error_reason text,
  bot_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_attempt_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bot_delivery_logs_created_at
  ON public.bot_delivery_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bot_delivery_logs_status
  ON public.bot_delivery_logs (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bot_delivery_logs_event_type
  ON public.bot_delivery_logs (event_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bot_delivery_logs_conversation_id
  ON public.bot_delivery_logs (conversation_id, created_at DESC);

-- 4. Account-Scoped Shard Restrictions (STRICTLY keyed by exact user_id UUID)
CREATE TABLE IF NOT EXISTS public.account_shard_restrictions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  scope text NOT NULL DEFAULT 'account' CHECK (scope = 'account'),
  reason text NOT NULL DEFAULT '',
  issued_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  is_active boolean NOT NULL DEFAULT true,
  expires_at timestamptz,
  revoked_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  revoked_at timestamptz,
  revoke_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_account_shard_restrictions_active_user
  ON public.account_shard_restrictions (user_id)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_account_shard_restrictions_created_at
  ON public.account_shard_restrictions (created_at DESC);

-- 5. Enable strict RLS (backend service_role manages reads/writes via owner RBAC)
ALTER TABLE public.bot_event_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bot_delivery_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_shard_restrictions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.bot_event_logs FROM anon, authenticated;
REVOKE ALL ON TABLE public.bot_delivery_logs FROM anon, authenticated;
REVOKE ALL ON TABLE public.account_shard_restrictions FROM anon, authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'bot_event_logs'
      AND policyname = 'service_role_all_bot_event_logs'
  ) THEN
    CREATE POLICY service_role_all_bot_event_logs
      ON public.bot_event_logs FOR ALL TO service_role USING (true) WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'bot_delivery_logs'
      AND policyname = 'service_role_all_bot_delivery_logs'
  ) THEN
    CREATE POLICY service_role_all_bot_delivery_logs
      ON public.bot_delivery_logs FOR ALL TO service_role USING (true) WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'account_shard_restrictions'
      AND policyname = 'service_role_all_account_shard_restrictions'
  ) THEN
    CREATE POLICY service_role_all_account_shard_restrictions
      ON public.account_shard_restrictions FOR ALL TO service_role USING (true) WITH CHECK (true);
  END IF;
END $$;

-- 6. Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';
