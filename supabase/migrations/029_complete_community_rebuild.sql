-- ============================================================================
-- FLICK CHAT: Migration 029 — Complete Community Schema Repair & Upgrade
--
-- SELF-CONTAINED, NON-DESTRUCTIVE & IDEMPOTENT:
--   Solves ERROR: 42P01: relation "public.group_channels" does not exist and
--   ERROR: 42P01: relation "public.group_categories" does not exist cleanly
--   by creating ALL prerequisite community tables from Migrations 009, 027,
--   and 028 in strict dependency order (if not already present), then adding
--   the new Overview, Inactive Channel, System Messages, Boost Progress Bar,
--   Role Display/Mention, and Channel Creator columns.
--
-- SAFETY:
--   - Does NOT drop, truncate, or overwrite existing tables or chat history.
--   - Preserves Firebase Auth, DMs, Friends, Shards, Shop, and GIF/Stickers.
--   - Never uses auth.uid(); binds identity via public.get_my_profile_id().
--   - Safe to execute multiple times in Supabase SQL Editor.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 0. Ensure helper functions exist (fallback if 005/014 were partially applied)
-- ----------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'get_my_profile_id'
  ) then
    execute $fn$
      create or replace function public.get_my_profile_id()
      returns uuid
      language sql
      stable
      security definer
      set search_path = public
      as $body$
        select id from public.profiles
        where firebase_uid = coalesce(
          nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub',
          nullif(current_setting('request.jwt.claim.sub', true), '')
        )
        limit 1;
      $body$;
    $fn$;
  end if;

  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'is_conversation_member'
  ) then
    execute $fn$
      create or replace function public.is_conversation_member(conv_id uuid, uid uuid)
      returns boolean
      language sql
      stable
      security definer
      set search_path = public
      as $body$
        select exists (
          select 1 from public.conversation_members cm
          where cm.conversation_id = conv_id and cm.user_id = uid
        );
      $body$;
    $fn$;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 1. Extend public.conversations with all Community & Overview columns
-- ----------------------------------------------------------------------------
alter table public.conversations
  add column if not exists category text not null default 'Gaming',
  add column if not exists is_verified boolean not null default false,
  add column if not exists is_featured boolean not null default false,
  add column if not exists require_approval boolean not null default false,
  add column if not exists discoverable boolean not null default true,
  add column if not exists accent_color text not null default '#FFFFFF',
  add column if not exists icon_emoji text,
  add column if not exists privacy_level text not null default 'open',
  add column if not exists default_notifications text not null default 'all',
  add column if not exists slowmode_seconds integer not null default 0,
  add column if not exists community_type text default 'custom_community',
  add column if not exists server_tag text,
  add column if not exists member_visibility text not null default 'members',
  add column if not exists server_template text not null default 'custom_community',
  add column if not exists theme_preset text not null default 'monochrome',
  add column if not exists welcome_message text not null default '',
  add column if not exists member_rules text not null default '',
  add column if not exists allow_direct_messages boolean not null default true,
  add column if not exists allow_message_requests boolean not null default true,
  add column if not exists filter_unknown_members boolean not null default false,
  add column if not exists hide_muted_channels boolean not null default false,
  add column if not exists automod_enabled boolean not null default false,
  add column if not exists automod_blocked_words text[] not null default '{}'::text[],
  add column if not exists automod_anti_spam boolean not null default false,
  add column if not exists security_verification_level text not null default 'none',
  add column if not exists security_join_protection boolean not null default false,
  add column if not exists security_suspicious_alerts boolean not null default true,
  add column if not exists boost_count integer not null default 0,
  add column if not exists boost_level integer not null default 0,
  add column if not exists community_enabled boolean not null default true,
  add column if not exists inactive_timeout_seconds integer not null default 300,
  add column if not exists system_welcome_messages boolean not null default true,
  add column if not exists system_welcome_stickers boolean not null default true,
  add column if not exists system_boost_messages boolean not null default true,
  add column if not exists system_setup_tips boolean not null default true,
  add column if not exists show_boost_progress_bar boolean not null default true;

-- ----------------------------------------------------------------------------
-- 2. Base Group Roles (from 009 + 028 + 029)
-- ----------------------------------------------------------------------------
create table if not exists public.group_roles (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 32),
  slug text not null check (slug ~ '^[a-z0-9_-]{2,32}$'),
  color text not null default '#FFFFFF',
  position integer not null default 10,
  is_system boolean not null default false,
  permissions jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (conversation_id, slug)
);

alter table public.group_roles
  add column if not exists icon_emoji text,
  add column if not exists display_separately boolean not null default false,
  add column if not exists allow_mention boolean not null default true;

create index if not exists idx_group_roles_conv
  on public.group_roles (conversation_id, position asc);

-- Extend conversation_members safely
do $$
declare
  con_rec record;
begin
  for con_rec in
    select conname from pg_constraint
    where conrelid = 'public.conversation_members'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format('alter table public.conversation_members drop constraint if exists %I', con_rec.conname);
  end loop;
end $$;

alter table public.conversation_members
  add constraint conversation_members_role_check
  check (role in ('owner', 'admin', 'moderator', 'staff', 'member'));

alter table public.conversation_members
  add column if not exists custom_role_id uuid references public.group_roles(id) on delete set null,
  add column if not exists muted_until timestamptz,
  add column if not exists muted_reason text,
  add column if not exists notify_level text not null default 'all',
  add column if not exists hide_muted_channels boolean not null default false;

-- ----------------------------------------------------------------------------
-- 3. Group Categories (from 027 + 028)
-- ----------------------------------------------------------------------------
create table if not exists public.group_categories (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 60),
  position integer not null default 0,
  is_collapsed_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.group_categories
  add column if not exists is_private boolean not null default false,
  add column if not exists description text not null default '',
  add column if not exists permissions jsonb not null default '{}'::jsonb;

create index if not exists idx_group_categories_conv_pos
  on public.group_categories (conversation_id, position, created_at);

-- ----------------------------------------------------------------------------
-- 4. Group Channels & Reads (from 009 + 027 + 028 + 029)
-- ----------------------------------------------------------------------------
create table if not exists public.group_channels (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 48),
  slug text not null check (slug ~ '^[a-z0-9_-]{1,48}$'),
  description text not null default '' check (char_length(description) <= 240),
  channel_type text not null default 'text',
  position integer not null default 0,
  is_private boolean not null default false,
  allowed_roles text[] not null default array['owner', 'admin', 'moderator', 'staff', 'member']::text[],
  is_readonly boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (conversation_id, slug)
);

alter table public.group_channels
  add column if not exists category_id uuid references public.group_categories(id) on delete set null,
  add column if not exists slowmode_seconds integer not null default 0,
  add column if not exists permissions jsonb not null default '{}'::jsonb,
  add column if not exists notify_default text not null default 'all',
  add column if not exists sync_permissions boolean not null default false,
  add column if not exists creator_id uuid references public.profiles(id) on delete set null;

do $$
begin
  if exists (
    select 1 from pg_constraint
    where conname = 'group_channels_channel_type_check'
      and conrelid = 'public.group_channels'::regclass
  ) then
    alter table public.group_channels drop constraint group_channels_channel_type_check;
  end if;
  alter table public.group_channels
    add constraint group_channels_channel_type_check
    check (channel_type in ('general', 'text', 'announcement', 'media', 'memes', 'staff', 'voice'));

  if not exists (
    select 1 from pg_constraint
    where conname = 'group_channels_notify_default_check'
      and conrelid = 'public.group_channels'::regclass
  ) then
    alter table public.group_channels
      add constraint group_channels_notify_default_check
      check (notify_default in ('all', 'mentions', 'none'));
  end if;
end $$;

create index if not exists idx_group_channels_conv
  on public.group_channels (conversation_id, position asc);
create index if not exists idx_group_channels_category
  on public.group_channels (category_id, position);

-- Link conversations inactive/system channels now that group_channels exists
alter table public.conversations
  add column if not exists inactive_channel_id uuid references public.group_channels(id) on delete set null,
  add column if not exists system_channel_id uuid references public.group_channels(id) on delete set null;

-- Extend messages safely
alter table public.messages
  add column if not exists channel_id uuid references public.group_channels(id) on delete set null,
  add column if not exists pinned_at timestamptz,
  add column if not exists pinned_by uuid references public.profiles(id) on delete set null,
  add column if not exists forwarded_from_id uuid references public.messages(id) on delete set null,
  add column if not exists forwarded_from_name text;

create index if not exists idx_messages_channel_created
  on public.messages (conversation_id, channel_id, created_at desc);

create table if not exists public.channel_reads (
  channel_id uuid not null references public.group_channels(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (channel_id, user_id)
);

-- ----------------------------------------------------------------------------
-- 5. Invites, Bans, Join Requests, Audit Logs (from 009)
-- ----------------------------------------------------------------------------
create table if not exists public.group_invites (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  token text not null unique check (char_length(trim(token)) between 4 and 32),
  created_by uuid references public.profiles(id) on delete set null,
  max_uses integer check (max_uses is null or max_uses > 0),
  uses_count integer not null default 0 check (uses_count >= 0),
  expires_at timestamptz,
  is_revoked boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists idx_group_invites_conv on public.group_invites (conversation_id, created_at desc);

create table if not exists public.group_bans (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  banned_by uuid references public.profiles(id) on delete set null,
  reason text not null default '' check (char_length(reason) <= 300),
  created_at timestamptz not null default now(),
  unique (conversation_id, user_id)
);
create index if not exists idx_group_bans_conv on public.group_bans (conversation_id);

create table if not exists public.group_join_requests (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  message text not null default '' check (char_length(message) <= 300),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (conversation_id, user_id)
);
create index if not exists idx_group_join_requests_conv on public.group_join_requests (conversation_id, status, created_at desc);

create table if not exists public.group_audit_logs (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null check (char_length(trim(action)) between 2 and 64),
  target_type text not null default 'group',
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_group_audit_logs_conv on public.group_audit_logs (conversation_id, created_at desc);

-- ----------------------------------------------------------------------------
-- 6. Events, Boosts, Expressions, Polls (from 027)
-- ----------------------------------------------------------------------------
create table if not exists public.community_events (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  creator_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 2 and 120),
  description text not null default '' check (char_length(description) <= 1000),
  location_label text not null default '' check (char_length(location_label) <= 120),
  starts_at timestamptz not null,
  ends_at timestamptz,
  status text not null default 'scheduled' check (status in ('scheduled', 'cancelled', 'completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.community_event_rsvps (
  event_id uuid not null references public.community_events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'going' check (status in ('going', 'interested')),
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

create table if not exists public.community_boosts (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.community_expressions (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  created_by uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('emoji', 'sticker', 'icon')),
  name text not null check (char_length(trim(name)) between 1 and 40),
  url text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.community_polls (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  channel_id uuid references public.group_channels(id) on delete set null,
  created_by uuid not null references public.profiles(id) on delete cascade,
  question text not null check (char_length(trim(question)) between 2 and 200),
  options jsonb not null default '[]'::jsonb,
  votes jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 7. Channel & Category Permission Overrides (from 028)
-- ----------------------------------------------------------------------------
create table if not exists public.channel_permission_overrides (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  target_type text not null check (target_type in ('category', 'channel')),
  target_id uuid not null,
  subject_type text not null check (subject_type in ('role', 'member')),
  subject_id text not null check (char_length(trim(subject_id)) between 1 and 80),
  overrides jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (conversation_id, target_type, target_id, subject_type, subject_id)
);

create index if not exists idx_channel_perm_overrides_conv
  on public.channel_permission_overrides (conversation_id);
create index if not exists idx_channel_perm_overrides_target
  on public.channel_permission_overrides (conversation_id, target_type, target_id);
create index if not exists idx_channel_perm_overrides_subject
  on public.channel_permission_overrides (conversation_id, subject_type, subject_id);

-- ----------------------------------------------------------------------------
-- 8. Row Level Security (Firebase JWT via public.get_my_profile_id())
-- ----------------------------------------------------------------------------
alter table public.group_roles enable row level security;
alter table public.group_categories enable row level security;
alter table public.group_channels enable row level security;
alter table public.channel_reads enable row level security;
alter table public.group_invites enable row level security;
alter table public.group_bans enable row level security;
alter table public.group_join_requests enable row level security;
alter table public.group_audit_logs enable row level security;
alter table public.community_events enable row level security;
alter table public.community_event_rsvps enable row level security;
alter table public.community_boosts enable row level security;
alter table public.community_expressions enable row level security;
alter table public.community_polls enable row level security;
alter table public.channel_permission_overrides enable row level security;

drop policy if exists "group_roles_select_member" on public.group_roles;
create policy "group_roles_select_member" on public.group_roles for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

drop policy if exists "group_categories_select_member" on public.group_categories;
create policy "group_categories_select_member" on public.group_categories for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

drop policy if exists "group_categories_manage_staff" on public.group_categories;
create policy "group_categories_manage_staff" on public.group_categories for all to authenticated
  using (
    exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = group_categories.conversation_id
        and cm.user_id = public.get_my_profile_id()
        and cm.role in ('owner', 'admin')
    )
    or exists (
      select 1 from public.conversations c
      where c.id = group_categories.conversation_id
        and c.created_by = public.get_my_profile_id()
    )
  )
  with check (
    exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = group_categories.conversation_id
        and cm.user_id = public.get_my_profile_id()
        and cm.role in ('owner', 'admin')
    )
    or exists (
      select 1 from public.conversations c
      where c.id = group_categories.conversation_id
        and c.created_by = public.get_my_profile_id()
    )
  );

drop policy if exists "group_channels_select_member" on public.group_channels;
create policy "group_channels_select_member" on public.group_channels for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

drop policy if exists "channel_reads_manage_own" on public.channel_reads;
create policy "channel_reads_manage_own" on public.channel_reads for all to authenticated
  using (user_id = public.get_my_profile_id())
  with check (user_id = public.get_my_profile_id());

drop policy if exists "group_invites_select_member" on public.group_invites;
create policy "group_invites_select_member" on public.group_invites for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

drop policy if exists "group_bans_select_staff" on public.group_bans;
create policy "group_bans_select_staff" on public.group_bans for select to authenticated
  using (
    exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = group_bans.conversation_id
        and cm.user_id = public.get_my_profile_id()
        and cm.role in ('owner', 'admin', 'moderator')
    )
  );

drop policy if exists "group_join_requests_select_own_or_staff" on public.group_join_requests;
create policy "group_join_requests_select_own_or_staff" on public.group_join_requests for select to authenticated
  using (
    user_id = public.get_my_profile_id()
    or exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = group_join_requests.conversation_id
        and cm.user_id = public.get_my_profile_id()
        and cm.role in ('owner', 'admin', 'moderator')
    )
  );

drop policy if exists "group_audit_logs_select_staff" on public.group_audit_logs;
create policy "group_audit_logs_select_staff" on public.group_audit_logs for select to authenticated
  using (
    exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = group_audit_logs.conversation_id
        and cm.user_id = public.get_my_profile_id()
        and cm.role in ('owner', 'admin', 'moderator')
    )
  );

drop policy if exists "community_events_select_member" on public.community_events;
create policy "community_events_select_member" on public.community_events for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

drop policy if exists "community_event_rsvps_select_member" on public.community_event_rsvps;
create policy "community_event_rsvps_select_member" on public.community_event_rsvps for select to authenticated
  using (
    exists (
      select 1 from public.community_events e
      where e.id = event_id
        and public.is_conversation_member(e.conversation_id, public.get_my_profile_id())
    )
  );

drop policy if exists "community_event_rsvps_manage_own" on public.community_event_rsvps;
create policy "community_event_rsvps_manage_own" on public.community_event_rsvps for all to authenticated
  using (user_id = public.get_my_profile_id())
  with check (user_id = public.get_my_profile_id());

drop policy if exists "community_boosts_select_member" on public.community_boosts;
create policy "community_boosts_select_member" on public.community_boosts for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

drop policy if exists "community_expressions_select_member" on public.community_expressions;
create policy "community_expressions_select_member" on public.community_expressions for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

drop policy if exists "community_polls_select_member" on public.community_polls;
create policy "community_polls_select_member" on public.community_polls for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

drop policy if exists "channel_perm_overrides_select_member" on public.channel_permission_overrides;
create policy "channel_perm_overrides_select_member" on public.channel_permission_overrides for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

drop policy if exists "channel_perm_overrides_manage_staff" on public.channel_permission_overrides;
create policy "channel_perm_overrides_manage_staff" on public.channel_permission_overrides for all to authenticated
  using (
    exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = channel_permission_overrides.conversation_id
        and cm.user_id = public.get_my_profile_id()
        and cm.role in ('owner', 'admin')
    )
    or exists (
      select 1 from public.conversations c
      where c.id = channel_permission_overrides.conversation_id
        and c.created_by = public.get_my_profile_id()
    )
  )
  with check (
    exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = channel_permission_overrides.conversation_id
        and cm.user_id = public.get_my_profile_id()
        and cm.role in ('owner', 'admin')
    )
    or exists (
      select 1 from public.conversations c
      where c.id = channel_permission_overrides.conversation_id
        and c.created_by = public.get_my_profile_id()
    )
  );

-- ----------------------------------------------------------------------------
-- 9. Register Community Tables in Supabase Realtime safely
-- ----------------------------------------------------------------------------
do $$
declare
  tbl text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach tbl in array array[
      'group_roles',
      'group_categories',
      'group_channels',
      'channel_permission_overrides',
      'community_events',
      'community_event_rsvps',
      'community_boosts',
      'community_expressions',
      'community_polls'
    ] loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = tbl
      ) then
        execute format('alter publication supabase_realtime add table public.%I', tbl);
      end if;
    end loop;
  end if;
end $$;
