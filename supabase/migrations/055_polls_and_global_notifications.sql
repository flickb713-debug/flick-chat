-- Migration 055: Complete Poll System + Global Notification Extensions
-- Normalized tables, atomic vote counting RPC, RLS policies, indexes, and realtime publication.

-- 1. Extend notifications_type_check constraint to support poll & announcement types
DO $$
DECLARE
  v_con record;
  v_types text[];
  v_list text;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.notifications'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%type%'
  LOOP
    EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;

  SELECT array_agg(DISTINCT t ORDER BY t) INTO v_types
  FROM (
    SELECT unnest(ARRAY[
      'dm_message',
      'friend_request',
      'friend_accepted',
      'group_invite',
      'mention',
      'group_role',
      'voice_started',
      'system',
      'gift_received',
      'poll',
      'poll_announcement',
      'announcement'
    ]) AS t
    UNION
    SELECT DISTINCT type AS t
    FROM public.notifications
    WHERE type IS NOT NULL
  ) s;

  SELECT string_agg(quote_literal(t), ', ') INTO v_list FROM unnest(v_types) AS t;
  EXECUTE format(
    'ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check CHECK (type IN (%s))',
    v_list
  );
END $$;

-- 2. Extend messages_message_type_check constraint to support 'announcement' & 'poll'
DO $$
DECLARE
  v_con record;
  v_types text[];
  v_list text;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.messages'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%message_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.messages DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;

  SELECT array_agg(DISTINCT t ORDER BY t) INTO v_types
  FROM (
    SELECT unnest(ARRAY[
      'text',
      'image',
      'video',
      'voice',
      'audio',
      'file',
      'document',
      'gif',
      'sticker',
      'announcement',
      'system',
      'call',
      'poll'
    ]) AS t
    UNION
    SELECT DISTINCT message_type AS t
    FROM public.messages
    WHERE message_type IS NOT NULL
  ) s;

  SELECT string_agg(quote_literal(t), ', ') INTO v_list FROM unnest(v_types) AS t;
  EXECUTE format(
    'ALTER TABLE public.messages ADD CONSTRAINT messages_message_type_check CHECK (message_type IN (%s))',
    v_list
  );
END $$;

-- 3. Create normalized polls tables
CREATE TABLE IF NOT EXISTS public.polls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_type text NOT NULL CHECK (source_type IN ('owner', 'server', 'dm')),
  scope text NOT NULL CHECK (scope IN ('global', 'server', 'dm')),
  conversation_id uuid NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  channel_id uuid NULL REFERENCES public.group_channels(id) ON DELETE SET NULL,
  message_id uuid NULL REFERENCES public.messages(id) ON DELETE SET NULL,
  creator_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 180),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 1000),
  icon_emoji text NOT NULL DEFAULT '📊' CHECK (char_length(icon_emoji) <= 16),
  allow_multiple_choice boolean NOT NULL DEFAULT false,
  is_anonymous boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed', 'cancelled')),
  expires_at timestamptz NULL,
  total_votes integer NOT NULL DEFAULT 0 CHECK (total_votes >= 0),
  published_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.poll_options (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  poll_id uuid NOT NULL REFERENCES public.polls(id) ON DELETE CASCADE,
  label text NOT NULL CHECK (char_length(trim(label)) BETWEEN 1 AND 180),
  position integer NOT NULL DEFAULT 0,
  vote_count integer NOT NULL DEFAULT 0 CHECK (vote_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.poll_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  poll_id uuid NOT NULL REFERENCES public.polls(id) ON DELETE CASCADE,
  option_id uuid NOT NULL REFERENCES public.poll_options(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (poll_id, user_id, option_id)
);

CREATE TABLE IF NOT EXISTS public.poll_recipients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  poll_id uuid NOT NULL REFERENCES public.polls(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  notification_id uuid NULL REFERENCES public.notifications(id) ON DELETE SET NULL,
  notified_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz NULL,
  UNIQUE (poll_id, user_id)
);

-- Defensive column backfill in case legacy poll tables already exist without newer columns
ALTER TABLE public.polls
  ADD COLUMN IF NOT EXISTS source_type text NOT NULL DEFAULT 'server',
  ADD COLUMN IF NOT EXISTS scope text NOT NULL DEFAULT 'server',
  ADD COLUMN IF NOT EXISTS conversation_id uuid NULL,
  ADD COLUMN IF NOT EXISTS channel_id uuid NULL,
  ADD COLUMN IF NOT EXISTS message_id uuid NULL,
  ADD COLUMN IF NOT EXISTS creator_id uuid NULL,
  ADD COLUMN IF NOT EXISTS title text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS icon_emoji text NOT NULL DEFAULT '📊',
  ADD COLUMN IF NOT EXISTS allow_multiple_choice boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_anonymous boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS expires_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS total_votes integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS published_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.poll_options
  ADD COLUMN IF NOT EXISTS poll_id uuid,
  ADD COLUMN IF NOT EXISTS label text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS position integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS vote_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.poll_votes
  ADD COLUMN IF NOT EXISTS poll_id uuid,
  ADD COLUMN IF NOT EXISTS option_id uuid,
  ADD COLUMN IF NOT EXISTS user_id uuid,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.poll_recipients
  ADD COLUMN IF NOT EXISTS poll_id uuid,
  ADD COLUMN IF NOT EXISTS user_id uuid,
  ADD COLUMN IF NOT EXISTS notification_id uuid NULL,
  ADD COLUMN IF NOT EXISTS notified_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS completed_at timestamptz NULL;

-- Link messages -> polls (nullable FK)
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS poll_id uuid NULL REFERENCES public.polls(id) ON DELETE SET NULL;

-- 4. Indexes for fast queries & dedupe
CREATE INDEX IF NOT EXISTS idx_polls_scope_status_published
  ON public.polls (scope, status, published_at DESC);

CREATE INDEX IF NOT EXISTS idx_polls_conversation_channel
  ON public.polls (conversation_id, channel_id, published_at DESC)
  WHERE conversation_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_polls_creator
  ON public.polls (creator_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_poll_options_poll_position
  ON public.poll_options (poll_id, position ASC);

CREATE INDEX IF NOT EXISTS idx_poll_votes_poll_user
  ON public.poll_votes (poll_id, user_id);

CREATE INDEX IF NOT EXISTS idx_poll_votes_option
  ON public.poll_votes (option_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_poll_votes_poll_user_option
  ON public.poll_votes (poll_id, user_id, option_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_poll_recipients_poll_user
  ON public.poll_recipients (poll_id, user_id);

CREATE INDEX IF NOT EXISTS idx_poll_recipients_user_completed
  ON public.poll_recipients (user_id, completed_at)
  WHERE completed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_messages_poll_id
  ON public.messages (poll_id)
  WHERE poll_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_user_type_entity
  ON public.notifications (user_id, type, entity_id)
  WHERE entity_id IS NOT NULL;

-- Partial unique index preventing duplicate poll notifications per user
CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_poll_dedupe
  ON public.notifications (user_id, type, entity_id)
  WHERE entity_id IS NOT NULL AND type IN ('poll', 'poll_announcement');

-- 5. Keep updated_at current on polls
CREATE OR REPLACE FUNCTION public.touch_polls_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_polls_updated_at ON public.polls;
CREATE TRIGGER trg_polls_updated_at
  BEFORE UPDATE ON public.polls
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_polls_updated_at();

-- 6. Atomic vote RPC (enforces active/unexpired, valid options, single vs multi-choice, exact counts)
CREATE OR REPLACE FUNCTION public.cast_poll_vote(
  p_poll_id uuid,
  p_option_ids uuid[],
  p_user_id uuid
)
RETURNS TABLE (
  poll_total_votes integer,
  option_id uuid,
  option_vote_count integer,
  already_voted boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_poll public.polls%ROWTYPE;
  v_distinct_ids uuid[];
  v_valid_count integer;
  v_existing_count integer;
  v_total integer;
  v_oid uuid;
BEGIN
  SELECT * INTO v_poll
  FROM public.polls
  WHERE id = p_poll_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'POLL_NOT_FOUND';
  END IF;

  IF v_poll.status <> 'active' THEN
    RAISE EXCEPTION 'POLL_CLOSED';
  END IF;

  IF v_poll.expires_at IS NOT NULL AND v_poll.expires_at <= now() THEN
    UPDATE public.polls SET status = 'closed', updated_at = now() WHERE id = p_poll_id;
    RAISE EXCEPTION 'POLL_EXPIRED';
  END IF;

  SELECT COALESCE(array_agg(DISTINCT x), '{}'::uuid[])
  INTO v_distinct_ids
  FROM unnest(COALESCE(p_option_ids, '{}'::uuid[])) AS x
  WHERE x IS NOT NULL;

  IF array_length(v_distinct_ids, 1) IS NULL OR array_length(v_distinct_ids, 1) = 0 THEN
    RAISE EXCEPTION 'NO_OPTIONS_SELECTED';
  END IF;

  IF NOT v_poll.allow_multiple_choice AND array_length(v_distinct_ids, 1) > 1 THEN
    RAISE EXCEPTION 'SINGLE_CHOICE_ONLY';
  END IF;

  SELECT count(*) INTO v_valid_count
  FROM public.poll_options
  WHERE poll_id = p_poll_id AND id = ANY(v_distinct_ids);

  IF v_valid_count <> array_length(v_distinct_ids, 1) THEN
    RAISE EXCEPTION 'INVALID_OPTION';
  END IF;

  SELECT count(*) INTO v_existing_count
  FROM public.poll_votes
  WHERE poll_id = p_poll_id AND user_id = p_user_id;

  IF v_existing_count > 0 THEN
    -- Prevent duplicate voting cleanly
    SELECT count(*) INTO v_total FROM public.poll_votes WHERE poll_id = p_poll_id;
    RETURN QUERY
      SELECT v_total, po.id, po.vote_count, true
      FROM public.poll_options po
      WHERE po.poll_id = p_poll_id
      ORDER BY po.position ASC;
    RETURN;
  END IF;

  FOREACH v_oid IN ARRAY v_distinct_ids LOOP
    INSERT INTO public.poll_votes (poll_id, option_id, user_id)
    VALUES (p_poll_id, v_oid, p_user_id)
    ON CONFLICT (poll_id, user_id, option_id) DO NOTHING;
  END LOOP;

  -- Recompute exact option vote counts and poll total votes atomically
  UPDATE public.poll_options po
  SET vote_count = sub.cnt
  FROM (
    SELECT po2.id, COALESCE(count(pv.id), 0)::integer AS cnt
    FROM public.poll_options po2
    LEFT JOIN public.poll_votes pv ON pv.option_id = po2.id
    WHERE po2.poll_id = p_poll_id
    GROUP BY po2.id
  ) sub
  WHERE po.id = sub.id;

  SELECT COALESCE(count(*), 0)::integer INTO v_total
  FROM public.poll_votes
  WHERE poll_id = p_poll_id;

  UPDATE public.polls
  SET total_votes = v_total, updated_at = now()
  WHERE id = p_poll_id;

  INSERT INTO public.poll_recipients (poll_id, user_id, completed_at)
  VALUES (p_poll_id, p_user_id, now())
  ON CONFLICT (poll_id, user_id) DO UPDATE
    SET completed_at = COALESCE(public.poll_recipients.completed_at, now());

  RETURN QUERY
    SELECT v_total, po.id, po.vote_count, false
    FROM public.poll_options po
    WHERE po.poll_id = p_poll_id
    ORDER BY po.position ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.cast_poll_vote(uuid, uuid[], uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cast_poll_vote(uuid, uuid[], uuid) TO service_role;

-- 7. Enable RLS on all poll tables
ALTER TABLE public.polls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.poll_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.poll_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.poll_recipients ENABLE ROW LEVEL SECURITY;

-- Readable polls: global polls for authenticated users; server/dm polls only for conversation members
DROP POLICY IF EXISTS polls_select_policy ON public.polls;
CREATE POLICY polls_select_policy ON public.polls
  FOR SELECT
  TO authenticated
  USING (
    scope = 'global'
    OR (
      conversation_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.conversation_members cm
        WHERE cm.conversation_id = polls.conversation_id
          AND cm.user_id = public.get_my_profile_id()
      )
    )
    OR creator_id = public.get_my_profile_id()
  );

DROP POLICY IF EXISTS poll_options_select_policy ON public.poll_options;
CREATE POLICY poll_options_select_policy ON public.poll_options
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.polls p
      WHERE p.id = poll_options.poll_id
        AND (
          p.scope = 'global'
          OR (
            p.conversation_id IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.conversation_members cm
              WHERE cm.conversation_id = p.conversation_id
                AND cm.user_id = public.get_my_profile_id()
            )
          )
          OR p.creator_id = public.get_my_profile_id()
        )
    )
  );

-- Direct client writes blocked (mutations go through verified Express backend routes with service_role)
DROP POLICY IF EXISTS poll_votes_select_policy ON public.poll_votes;
CREATE POLICY poll_votes_select_policy ON public.poll_votes
  FOR SELECT
  TO authenticated
  USING (
    user_id = public.get_my_profile_id()
    OR EXISTS (
      SELECT 1 FROM public.polls p
      WHERE p.id = poll_votes.poll_id
        AND p.is_anonymous = false
        AND (
          p.scope = 'global'
          OR (
            p.conversation_id IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.conversation_members cm
              WHERE cm.conversation_id = p.conversation_id
                AND cm.user_id = public.get_my_profile_id()
            )
          )
        )
    )
  );

DROP POLICY IF EXISTS poll_recipients_select_own ON public.poll_recipients;
CREATE POLICY poll_recipients_select_own ON public.poll_recipients
  FOR SELECT
  TO authenticated
  USING (user_id = public.get_my_profile_id());

-- 8. Realtime publication registration (idempotent)
DO $$
DECLARE
  v_table text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_table IN ARRAY ARRAY['polls', 'poll_options', 'poll_votes', 'notifications'] LOOP
      IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = v_table
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
      END IF;
    END LOOP;
  END IF;
END $$;

-- Refresh PostgREST schema cache
NOTIFY pgrst, 'reload schema';
