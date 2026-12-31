-- ============================================================================
-- FLICK CHAT — Complete Consolidated Supabase PostgreSQL Schema
--
-- Features:
--   • Users & Profiles (+ security-invoker public view) with Firebase/Supabase Auth bridge
--   • Friends (friend requests, accepted friendships, blocking)
--   • Direct Messages & Group Chats (conversations, members, channels, roles, threads)
--   • Messaging (messages, replies, pins, forwards, reactions, read receipts, call sessions)
--   • Community (categories, channel overrides, invites, bans, join requests, templates)
--   • Notifications, Coin Economy Ledger, Moderation Reports & Platform Bans/Mutes
--   • Complete Foreign Keys, Composite/Partial Indexes & Strict Row Level Security (RLS)
--   • Atomic RPCs (DM creation, group creation/join/invite, daily 50-coin claim)
--   • Supabase Realtime publication configured for instant messaging
--
-- Safe & Idempotent:
--   Can be executed on a fresh Supabase project in the SQL Editor or safely
--   re-run against an existing database without destroying data.
--   Does NOT modify or replace existing incremental files in /supabase/migrations/.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. EXTENSIONS (gen_random_uuid() is built-in on PostgreSQL 13+)
-- ----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pgcrypto') then
    create extension if not exists pgcrypto;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 1. CORE TABLES
-- ----------------------------------------------------------------------------

-- 1.0 Users (canonical account & auth-provider registry, synced 1:1 with profiles)
create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  firebase_uid text,
  email text,
  auth_provider text not null default 'firebase'
    check (auth_provider in ('firebase', 'supabase', 'email', 'google', 'anonymous')),
  email_verified boolean not null default false,
  account_status text not null default 'active'
    check (account_status in ('active', 'restricted', 'suspended', 'banned')),
  last_sign_in_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 1.1 Profiles (1:1 extension of public.users with social, badge & economy state)
create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid() references public.users(id) on delete cascade,
  firebase_uid text,
  email text,
  username text,
  flick_id text not null unique check (flick_id ~ '^FLICK-[A-Z0-9]{4,12}$'),
  display_name text not null check (char_length(trim(display_name)) between 2 and 32),
  avatar_url text,
  banner_url text,
  bio text not null default '' check (char_length(bio) <= 240),
  gender text check (gender is null or gender in ('male', 'female', 'prefer_not_to_say')),
  date_of_birth date check (
    date_of_birth is null
    or (date_of_birth >= date '1900-01-01' and date_of_birth <= current_date)
  ),
  country text,
  country_code text,
  status text not null default 'online' check (status in ('online', 'away', 'dnd', 'offline')),
  favorite_games text[] not null default '{}',
  privacy_profile text not null default 'public' check (privacy_profile in ('public', 'friends', 'private')),
  show_online_status boolean not null default true,
  preferred_language text not null default 'en',
  theme_mode text not null default 'dark' check (theme_mode in ('dark', 'light')),
  notification_prefs jsonb not null default '{"dm": true, "mentions": true, "friends": true, "groups": true, "sound": true}'::jsonb,
  push_token text,
  -- Economy: newly created accounts always start at 0 coins / 0 shards
  coins integer not null default 0 check (coins >= 0),
  shards integer not null default 0 check (shards >= 0),
  equipped_decoration_id text,
  equipped_profile_effect_id text,
  equipped_official_badge_id uuid,
  equipped_official_badge_ref text,
  equipped_server_badge_id uuid,
  app_role text not null default 'user',
  account_status text not null default 'active'
    check (account_status in ('active', 'restricted', 'suspended', 'banned')),
  is_staff boolean not null default false,
  staff_badge_label text,
  display_tag_type text not null default 'none',
  display_tag_label text,
  display_tag_bg text,
  display_tag_color text,
  display_tag_icon text,
  display_tag_show_icon boolean not null default true,
  display_tag_color_mode text not null default 'default'
    check (display_tag_color_mode in ('default', 'custom')),
  display_tag_custom_bg text,
  display_tag_custom_text text,
  show_assigned_official_tag boolean not null default true,
  ban_type text check (ban_type is null or ban_type in ('permanent', 'temporary')),
  ban_reason text,
  ban_expires_at timestamptz,
  muted_until timestamptz,
  muted_reason text,
  last_coin_claim_at timestamptz,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Ensure pre-existing databases receive new profile columns & 0-coin defaults idempotently
alter table public.profiles
  add column if not exists preferred_language text not null default 'en',
  add column if not exists theme_mode text not null default 'dark',
  add column if not exists equipped_official_badge_id uuid,
  add column if not exists equipped_official_badge_ref text,
  add column if not exists equipped_server_badge_id uuid,
  add column if not exists app_role text not null default 'user',
  add column if not exists account_status text not null default 'active',
  add column if not exists is_staff boolean not null default false,
  add column if not exists staff_badge_label text,
  add column if not exists display_tag_type text not null default 'none',
  add column if not exists display_tag_label text,
  add column if not exists display_tag_bg text,
  add column if not exists display_tag_color text,
  add column if not exists display_tag_icon text,
  add column if not exists display_tag_show_icon boolean not null default true,
  add column if not exists display_tag_color_mode text not null default 'default',
  add column if not exists display_tag_custom_bg text,
  add column if not exists display_tag_custom_text text,
  add column if not exists show_assigned_official_tag boolean not null default true,
  add column if not exists ban_type text,
  add column if not exists ban_reason text,
  add column if not exists ban_expires_at timestamptz,
  add column if not exists muted_until timestamptz,
  add column if not exists muted_reason text;

alter table public.profiles alter column coins set default 0;
alter table public.profiles alter column shards set default 0;

-- Backfill public.users for any existing profiles and wire idempotent FK profiles(id) -> users(id)
insert into public.users (id, firebase_uid, email, created_at, updated_at)
select p.id, p.firebase_uid, p.email, p.created_at, p.updated_at
from public.profiles p
on conflict (id) do nothing;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_id_users_fk'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_id_users_fk
      foreign key (id) references public.users(id) on delete cascade;
  end if;
end $$;

-- Safe public projection (security_invoker + security_barrier; never exposes email, DOB, push_token, balances, or firebase_uid)
drop view if exists public.profiles_public;
create view public.profiles_public
with (security_barrier = true, security_invoker = true) as
select
  p.id,
  p.username,
  p.flick_id,
  p.display_name,
  p.avatar_url,
  p.banner_url,
  p.bio,
  p.country,
  p.country_code,
  case when p.show_online_status then p.status else 'offline' end as status,
  p.favorite_games,
  p.privacy_profile,
  p.show_online_status,
  p.equipped_decoration_id,
  p.equipped_profile_effect_id,
  p.equipped_official_badge_id,
  p.equipped_official_badge_ref,
  p.equipped_server_badge_id,
  coalesce(p.is_staff, false) as is_staff,
  case
    when coalesce(p.is_staff, false) then coalesce(nullif(trim(p.staff_badge_label), ''), 'STAFF TEAM')
    else null
  end as staff_badge_label,
  coalesce(nullif(trim(p.display_tag_type), ''), 'none') as display_tag_type,
  p.display_tag_label,
  p.display_tag_bg,
  p.display_tag_color,
  p.display_tag_icon,
  coalesce(p.display_tag_show_icon, true) as display_tag_show_icon,
  coalesce(p.display_tag_color_mode, 'default') as display_tag_color_mode,
  p.display_tag_custom_bg,
  p.display_tag_custom_text,
  coalesce(p.show_assigned_official_tag, true) as show_assigned_official_tag,
  p.last_seen_at,
  p.created_at
from public.profiles p;

-- 1.2 Friendships (pending, accepted, declined, blocked)
create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  addressee_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'blocked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint friendships_no_self check (requester_id <> addressee_id)
);

-- 1.3 Conversations (Direct Messages & Group Chats)
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('dm', 'group')),
  dm_pair_key text unique,
  name text check (name is null or char_length(trim(name)) between 1 and 60),
  description text not null default '' check (char_length(description) <= 300),
  icon_url text,
  banner_url text,
  invite_code text unique,
  is_public boolean not null default false,
  category text not null default 'Gaming',
  is_verified boolean not null default false,
  is_featured boolean not null default false,
  require_approval boolean not null default false,
  discoverable boolean not null default true,
  accent_color text not null default '#FFFFFF',
  icon_emoji text,
  community_type text default 'custom_community',
  server_tag text,
  server_tag_icon_key text check (server_tag_icon_key is null or server_tag_icon_key in ('shield', 'crown', 'zap', 'flame', 'star')),
  server_tag_icon_url text,
  server_tag_bg_color text check (server_tag_bg_color is null or server_tag_bg_color ~ '^#[0-9A-Fa-f]{6}$'),
  server_tag_text_color text check (server_tag_text_color is null or server_tag_text_color ~ '^#[0-9A-Fa-f]{6}$'),
  server_tag_size_config jsonb,
  voice_room_enabled boolean not null default false,
  announcements_only boolean not null default false,
  inactive_channel_id uuid,
  system_channel_id uuid,
  rules_channel_id uuid,
  announcements_channel_id uuid,
  community_activated_at timestamptz,
  welcome_message text not null default '',
  member_rules text not null default '',
  boost_count integer not null default 0 check (boost_count >= 0),
  boost_level integer not null default 0 check (boost_level >= 0),
  activated_boost_level integer not null default 0 check (activated_boost_level between 0 and 3),
  custom_invite_slug text check (custom_invite_slug is null or custom_invite_slug ~ '^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$'),
  invite_banner_url text,
  voice_bitrate_kbps integer not null default 64 check (voice_bitrate_kbps in (64, 128, 256, 384)),
  hd_streaming_enabled boolean not null default false,
  server_tag_badge_pack text,
  security_verification_level text not null default 'none'
    check (security_verification_level in ('none', 'low', 'medium', 'high', 'highest')),
  welcome_templates jsonb not null default '[]'::jsonb,
  welcome_random_enabled boolean not null default false,
  inactive_warning_seconds integer not null default 300,
  inactive_auto_archive boolean not null default false,
  automod_config jsonb not null default '{}'::jsonb,
  speech_alerts_config jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.conversations
  add column if not exists category text not null default 'Gaming',
  add column if not exists is_verified boolean not null default false,
  add column if not exists is_featured boolean not null default false,
  add column if not exists require_approval boolean not null default false,
  add column if not exists discoverable boolean not null default true,
  add column if not exists accent_color text not null default '#FFFFFF',
  add column if not exists icon_emoji text,
  add column if not exists community_type text default 'custom_community',
  add column if not exists server_tag text,
  add column if not exists server_tag_icon_key text,
  add column if not exists server_tag_icon_url text,
  add column if not exists server_tag_bg_color text,
  add column if not exists server_tag_text_color text,
  add column if not exists server_tag_size_config jsonb,
  add column if not exists rules_channel_id uuid,
  add column if not exists announcements_channel_id uuid,
  add column if not exists community_activated_at timestamptz,
  add column if not exists welcome_message text not null default '',
  add column if not exists member_rules text not null default '',
  add column if not exists boost_count integer not null default 0,
  add column if not exists boost_level integer not null default 0,
  add column if not exists activated_boost_level integer not null default 0,
  add column if not exists custom_invite_slug text,
  add column if not exists invite_banner_url text,
  add column if not exists voice_bitrate_kbps integer not null default 64,
  add column if not exists hd_streaming_enabled boolean not null default false,
  add column if not exists server_tag_badge_pack text;

-- 1.4 Group Roles (customizable RBAC roles inside group chats)
create table if not exists public.group_roles (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 40),
  slug text not null,
  color text not null default '#a1a1aa',
  position integer not null default 0,
  is_system boolean not null default false,
  permissions jsonb not null default '{}'::jsonb,
  icon_emoji text,
  icon_url text,
  is_booster_role boolean not null default false,
  booster_owner_id uuid references public.profiles(id) on delete set null,
  display_separately boolean not null default false,
  allow_mention boolean not null default true,
  description text not null default '' check (char_length(description) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (conversation_id, slug)
);

alter table public.group_roles
  add column if not exists icon_url text,
  add column if not exists is_booster_role boolean not null default false,
  add column if not exists booster_owner_id uuid references public.profiles(id) on delete set null;

-- 1.5 Group Categories (channel folders inside group chats)
create table if not exists public.group_categories (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 50),
  position integer not null default 0,
  is_collapsed_default boolean not null default false,
  is_private boolean not null default false,
  description text not null default '',
  permissions jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 1.6 Group Channels (text, announcement, media, memes, staff, voice)
create table if not exists public.group_channels (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  category_id uuid references public.group_categories(id) on delete set null,
  name text not null check (char_length(trim(name)) between 1 and 50),
  slug text not null,
  description text not null default '' check (char_length(description) <= 240),
  channel_type text not null default 'text'
    check (channel_type in ('general', 'text', 'announcement', 'media', 'memes', 'staff', 'voice')),
  position integer not null default 0,
  is_private boolean not null default false,
  allowed_roles text[] not null default array['owner', 'admin', 'moderator', 'staff', 'member']::text[],
  is_readonly boolean not null default false,
  slowmode_seconds integer not null default 0 check (slowmode_seconds >= 0),
  permissions jsonb not null default '{}'::jsonb,
  notify_default text not null default 'all' check (notify_default in ('all', 'mentions', 'none')),
  sync_permissions boolean not null default true,
  is_archived boolean not null default false,
  archived_at timestamptz,
  last_activity_at timestamptz not null default now(),
  creator_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (conversation_id, slug)
);

-- Wire deferred conversation -> channel foreign keys idempotently
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'conversations_inactive_channel_fk'
  ) then
    alter table public.conversations
      add constraint conversations_inactive_channel_fk
      foreign key (inactive_channel_id) references public.group_channels(id) on delete set null;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'conversations_system_channel_fk'
  ) then
    alter table public.conversations
      add constraint conversations_system_channel_fk
      foreign key (system_channel_id) references public.group_channels(id) on delete set null;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'conversations_rules_channel_fk'
  ) then
    alter table public.conversations
      add constraint conversations_rules_channel_fk
      foreign key (rules_channel_id) references public.group_channels(id) on delete set null;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'conversations_announcements_channel_fk'
  ) then
    alter table public.conversations
      add constraint conversations_announcements_channel_fk
      foreign key (announcements_channel_id) references public.group_channels(id) on delete set null;
  end if;
end $$;

-- 1.7 Conversation Members (DM participants & group chat members)
create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member'
    check (role in ('owner', 'admin', 'moderator', 'staff', 'member')),
  custom_role_id uuid references public.group_roles(id) on delete set null,
  additional_role_ids uuid[] not null default '{}'::uuid[],
  nickname text check (nickname is null or char_length(trim(nickname)) between 1 and 32),
  is_verified boolean not null default false,
  verified_by uuid references public.profiles(id) on delete set null,
  verified_at timestamptz,
  can_post_announcements boolean not null default false,
  joined_at timestamptz not null default now(),
  last_read_at timestamptz not null default now(),
  muted boolean not null default false,
  muted_until timestamptz,
  muted_reason text,
  notify_level text not null default 'all' check (notify_level in ('all', 'mentions', 'nothing', 'mute')),
  previous_notify_level text not null default 'all' check (previous_notify_level in ('all', 'mentions', 'nothing')),
  hide_muted_channels boolean not null default false,
  speech_alerts_enabled boolean not null default true,
  is_restricted boolean not null default false,
  primary key (conversation_id, user_id)
);

alter table public.conversation_members
  add column if not exists nickname text,
  add column if not exists is_verified boolean not null default false,
  add column if not exists verified_by uuid references public.profiles(id) on delete set null,
  add column if not exists verified_at timestamptz,
  add column if not exists additional_role_ids uuid[] not null default '{}'::uuid[];

-- 1.8 Messages (supports DM & group channels, replies, forwards, pins, GIFs, stickers, media)
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  channel_id uuid references public.group_channels(id) on delete set null,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  content text not null default '' check (char_length(content) <= 4000),
  message_type text not null default 'text'
    check (message_type in ('text', 'image', 'video', 'voice', 'file', 'gif', 'sticker', 'announcement', 'system')),
  attachment_url text,
  attachment_name text,
  attachment_mime text,
  attachment_size bigint check (attachment_size is null or attachment_size >= 0),
  duration_seconds integer check (duration_seconds is null or duration_seconds >= 0),
  reply_to_id uuid references public.messages(id) on delete set null,
  pinned_at timestamptz,
  pinned_by uuid references public.profiles(id) on delete set null,
  forwarded_from_id uuid references public.messages(id) on delete set null,
  forwarded_from_name text,
  client_nonce text,
  is_deleted boolean not null default false,
  deleted_by uuid references public.profiles(id) on delete set null,
  moderation_flag text,
  edited_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.messages
  add column if not exists client_nonce text,
  add column if not exists is_deleted boolean not null default false,
  add column if not exists deleted_by uuid references public.profiles(id) on delete set null,
  add column if not exists moderation_flag text;

-- 1.9 Message Reactions
create table if not exists public.message_reactions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  unique (message_id, user_id, emoji)
);

-- 1.10 Message Read Receipts
create table if not exists public.message_reads (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

-- 1.11 Voice Room Participants
create table if not exists public.voice_room_participants (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  is_muted boolean not null default false,
  is_deafened boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

-- 1.12 Notifications
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  type text not null,
  title text not null,
  body text not null default '',
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.notifications
  add column if not exists metadata jsonb not null default '{}'::jsonb;

-- 1.13 Coin Economy Balances & Immutable Ledger
create table if not exists public.user_coin_balances (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  balance integer not null default 0 check (balance >= 0),
  lifetime_earned integer not null default 0 check (lifetime_earned >= 0),
  lifetime_spent integer not null default 0 check (lifetime_spent >= 0),
  updated_at timestamptz not null default now()
);

alter table public.user_coin_balances alter column balance set default 0;

create table if not exists public.coin_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount integer not null check (amount <> 0),
  balance_before integer not null check (balance_before >= 0),
  balance_after integer not null check (balance_after >= 0),
  tx_type text not null,
  source_type text not null,
  source_id text,
  idempotency_key text unique,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- 1.14 Moderation Reports
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete cascade,
  target_user_id uuid references public.profiles(id) on delete set null,
  target_message_id uuid references public.messages(id) on delete set null,
  target_channel_id uuid references public.group_channels(id) on delete set null,
  target_type text not null default 'user' check (target_type in ('user', 'message', 'group', 'channel')),
  reason text not null check (char_length(trim(reason)) between 3 and 500),
  description text not null default '',
  evidence_url text,
  status text not null default 'open' check (status in ('open', 'pending', 'under_review', 'reviewed', 'resolved', 'rejected', 'dismissed')),
  resolution_note text,
  resolved_by uuid references public.profiles(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 1.15 Group Security Alerts
create table if not exists public.group_security_alerts (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  alert_type text not null,
  severity text not null default 'medium' check (severity in ('low', 'medium', 'high', 'critical')),
  title text not null,
  details jsonb not null default '{}'::jsonb,
  status text not null default 'open' check (status in ('open', 'acknowledged', 'resolved')),
  resolved_by uuid references public.profiles(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 1.16 Direct Message Requests
create table if not exists public.dm_message_requests (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  source_group_id uuid references public.conversations(id) on delete set null,
  conversation_id uuid references public.conversations(id) on delete set null,
  initial_message text not null default '',
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'blocked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint dm_message_requests_no_self check (sender_id <> recipient_id),
  unique (sender_id, recipient_id)
);

-- 1.17 Channel Reads, Threads, Notification Prefs & Permission Overrides
create table if not exists public.channel_reads (
  channel_id uuid not null references public.group_channels(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (channel_id, user_id)
);

create table if not exists public.channel_threads (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  channel_id uuid not null references public.group_channels(id) on delete cascade,
  starter_message_id uuid references public.messages(id) on delete set null,
  created_by uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 100),
  reply_count integer not null default 0 check (reply_count >= 0),
  last_message_at timestamptz not null default now(),
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.channel_notification_prefs (
  channel_id uuid not null references public.group_channels(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  notify_level text not null default 'all'
    check (notify_level in ('all', 'mentions', 'nothing', 'mute')),
  previous_notify_level text not null default 'all'
    check (previous_notify_level in ('all', 'mentions', 'nothing')),
  updated_at timestamptz not null default now(),
  primary key (channel_id, user_id)
);

create table if not exists public.channel_permission_overrides (
  id uuid primary key default gen_random_uuid(),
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

-- 1.18 Group Invites, Bans, Join Requests & Audit Logs
create table if not exists public.group_invites (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  token text not null unique check (char_length(trim(token)) between 4 and 64),
  created_by uuid references public.profiles(id) on delete set null,
  max_uses integer check (max_uses is null or max_uses > 0),
  uses_count integer not null default 0 check (uses_count >= 0),
  expires_at timestamptz,
  is_revoked boolean not null default false,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.group_bans (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  banned_by uuid references public.profiles(id) on delete set null,
  reason text not null default '' check (char_length(reason) <= 300),
  created_at timestamptz not null default now(),
  unique (conversation_id, user_id)
);

create table if not exists public.group_join_requests (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  message text not null default '' check (char_length(message) <= 300),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (conversation_id, user_id)
);

create table if not exists public.group_audit_logs (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null check (char_length(trim(action)) between 2 and 64),
  target_type text not null default 'group',
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- 1.19 Community Expressions & Shareable Server Templates
create table if not exists public.community_expressions (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  created_by uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('emoji', 'sticker', 'icon')),
  name text not null check (char_length(trim(name)) between 1 and 40),
  url text not null,
  original_url text,
  thumbnail_url text,
  is_animated boolean not null default false,
  mime_type text,
  created_at timestamptz not null default now()
);

create table if not exists public.server_templates (
  id uuid primary key default gen_random_uuid(),
  short_code text not null unique check (short_code ~ '^[A-Za-z0-9_-]{6,32}$'),
  creator_id uuid not null references public.profiles(id) on delete cascade,
  source_group_id uuid references public.conversations(id) on delete set null,
  name text not null check (char_length(trim(name)) between 2 and 64),
  description text not null default '' check (char_length(description) <= 500),
  category text not null default 'Custom' check (category in ('Gaming', 'Community', 'Friends', 'Anime', 'General', 'Custom')),
  structure jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  uses_count integer not null default 0 check (uses_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 1.20 Voice & Video Call Sessions
create table if not exists public.call_sessions (
  id uuid primary key default gen_random_uuid(),
  caller_id uuid not null references public.profiles(id) on delete cascade,
  callee_id uuid not null references public.profiles(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete set null,
  call_type text not null check (call_type in ('voice', 'video')),
  status text not null default 'ringing' check (status in ('ringing', 'accepted', 'declined', 'cancelled', 'missed', 'ended')),
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  ended_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  constraint call_sessions_no_self check (caller_id <> callee_id)
);

-- 1.21 Platform Moderation Bans & Mutes
create table if not exists public.platform_bans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  banned_by uuid references public.profiles(id) on delete set null,
  ban_type text not null check (ban_type in ('permanent', 'temporary')),
  reason text not null default '',
  expires_at timestamptz,
  is_active boolean not null default true,
  revoked_by uuid references public.profiles(id) on delete set null,
  revoked_at timestamptz,
  revoke_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.platform_mutes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  muted_by uuid references public.profiles(id) on delete set null,
  mute_type text not null default 'temporary' check (mute_type in ('permanent', 'temporary')),
  reason text not null default '',
  expires_at timestamptz,
  is_active boolean not null default true,
  revoked_by uuid references public.profiles(id) on delete set null,
  revoked_at timestamptz,
  revoke_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 1.22 Server Boost System & Soundboard
create table if not exists public.community_boosts (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  quantity integer not null default 1 check (quantity >= 1),
  status text not null default 'active' check (status in ('active', 'removed', 'expired')),
  source text not null default 'wallet',
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_boost_balances (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  total_boosts integer not null default 0 check (total_boosts >= 0),
  spent_boosts integer not null default 0 check (spent_boosts >= 0),
  lifetime_acquired integer not null default 0 check (lifetime_acquired >= 0),
  shards_synced_tier text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint user_boost_balances_spent_le_total check (spent_boosts <= total_boosts)
);

create table if not exists public.boost_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete set null,
  tx_type text not null check (
    tx_type in (
      'purchase_coins',
      'shards_grant',
      'admin_grant',
      'allocate',
      'remove',
      'reallocate_out',
      'reallocate_in',
      'level_activate',
      'level_downgrade'
    )
  ),
  boost_delta integer not null default 0,
  balance_available_after integer not null default 0 check (balance_available_after >= 0),
  balance_spent_after integer not null default 0 check (balance_spent_after >= 0),
  balance_total_after integer not null default 0 check (balance_total_after >= 0),
  level_affected integer check (level_affected is null or level_affected between 0 and 3),
  idempotency_key text unique,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.boost_level_activations (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  level integer not null check (level between 1 and 3),
  activated_by uuid references public.profiles(id) on delete set null,
  status text not null default 'active' check (status in ('active', 'deactivated')),
  activated_at timestamptz not null default now(),
  deactivated_at timestamptz,
  unique (conversation_id, level)
);

create table if not exists public.community_soundboard (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  created_by uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 40),
  emoji text not null default '🔊',
  audio_url text not null,
  mime_type text not null default 'audio/mpeg',
  duration_seconds numeric(5,2) not null default 2.5 check (duration_seconds > 0 and duration_seconds <= 15),
  volume integer not null default 85 check (volume between 10 and 100),
  created_at timestamptz not null default now()
);

-- 1.24 Shards Plans, Subscriptions, Reward Plans & Owner Plan Gifts
create table if not exists public.shards_plans (
  plan_id text primary key check (
    plan_id in (
      'shards_monthly',
      'shards_yearly',
      'shards_basic_monthly',
      'shards_basic_yearly'
    )
  ),
  tier text not null check (tier in ('basic', 'shards')),
  billing_cycle text not null check (billing_cycle in ('monthly', 'yearly')),
  name text not null,
  description text not null default '',
  upload_limit_bytes bigint not null check (upload_limit_bytes > 0),
  currency text not null default 'USD',
  amount_minor integer check (amount_minor is null or amount_minor >= 0),
  regional_prices jsonb not null default '{}'::jsonb,
  provider_price_id text,
  is_active boolean not null default true,
  shards_amount integer not null default 0 check (shards_amount >= 0),
  duration_days integer not null default 30 check (duration_days >= 1 and duration_days <= 3650),
  benefits jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.user_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  plan_id text references public.shards_plans(plan_id),
  tier text not null default 'free' check (tier in ('free', 'basic', 'shards')),
  billing_cycle text check (billing_cycle is null or billing_cycle in ('monthly', 'yearly')),
  status text not null default 'active' check (status in ('active', 'cancelled', 'expired', 'pending', 'gifted')),
  started_at timestamptz not null default now(),
  expires_at timestamptz,
  renew_at timestamptz,
  provider text not null default 'none',
  provider_subscription_id text,
  gifted_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.shard_reward_plans (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 80),
  description text not null default '' check (char_length(description) <= 400),
  shards_amount integer not null check (shards_amount > 0 and shards_amount <= 10000000),
  bonus_shards integer not null default 0 check (bonus_shards >= 0 and bonus_shards <= 10000000),
  duration_days integer check (duration_days is null or (duration_days >= 1 and duration_days <= 3650)),
  tier text not null default 'none' check (tier in ('none', 'basic', 'shards')),
  benefits jsonb not null default '[]'::jsonb,
  display_order integer not null default 0,
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.shard_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount integer not null check (amount <> 0),
  balance_before integer not null check (balance_before >= 0),
  balance_after integer not null check (balance_after >= 0),
  tx_type text not null check (
    tx_type in (
      'admin_adjustment',
      'plan_reward',
      'subscription_grant',
      'shop_purchase',
      'shop_gift',
      'refund'
    )
  ),
  source_type text not null default 'owner_panel',
  source_id text,
  plan_id uuid references public.shard_reward_plans(id) on delete set null,
  reason text not null default '' check (char_length(reason) <= 300),
  admin_user_id uuid references public.profiles(id) on delete set null,
  admin_uid text,
  status text not null default 'completed' check (status in ('completed', 'reversed', 'failed')),
  idempotency_key text not null unique,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.shards_plan_gifts (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  recipient_username text not null,
  gifted_by_user_id uuid references public.profiles(id) on delete set null,
  gifted_by_uid text not null,
  gifted_by_username text not null default 'Owner',
  plan_source text not null check (plan_source in ('subscription_plan', 'reward_plan')),
  plan_id text not null,
  plan_name text not null,
  tier text not null default 'none' check (tier in ('none', 'basic', 'shards')),
  shards_quantity integer not null default 0 check (shards_quantity >= 0),
  duration_days integer check (duration_days is null or duration_days > 0),
  benefits jsonb not null default '[]'::jsonb,
  gift_message text not null default '' check (char_length(gift_message) <= 500),
  transaction_id text not null,
  shard_tx_id uuid references public.shard_transactions(id) on delete set null,
  subscription_id uuid references public.user_subscriptions(id) on delete set null,
  status text not null default 'active' check (status in ('successfully_gifted', 'active', 'expired', 'revoked')),
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid references public.profiles(id) on delete set null,
  revoke_reason text,
  idempotency_key text not null unique,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 2. INDEXES
-- ----------------------------------------------------------------------------
create unique index if not exists idx_users_firebase_uid_unique
  on public.users (firebase_uid)
  where firebase_uid is not null;

create index if not exists idx_users_email_lower
  on public.users (lower(email))
  where email is not null;

create unique index if not exists idx_profiles_firebase_uid_unique
  on public.profiles (firebase_uid)
  where firebase_uid is not null;

create unique index if not exists idx_profiles_username_lower_unique
  on public.profiles (lower(username))
  where username is not null;

create index if not exists idx_profiles_email_lower
  on public.profiles (lower(email))
  where email is not null;

create index if not exists idx_profiles_flick_id
  on public.profiles (flick_id);

create index if not exists idx_profiles_last_seen_desc
  on public.profiles (last_seen_at desc);

create index if not exists idx_profiles_is_staff
  on public.profiles (is_staff)
  where is_staff = true;

create unique index if not exists idx_friendships_pair_unique
  on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));

create index if not exists idx_friendships_requester_status
  on public.friendships (requester_id, status);

create index if not exists idx_friendships_addressee_status
  on public.friendships (addressee_id, status);

create index if not exists idx_conversations_updated_at
  on public.conversations (updated_at desc);

create index if not exists idx_conversations_type_updated
  on public.conversations (type, updated_at desc);

create index if not exists idx_conversations_public_groups
  on public.conversations (type, is_public, updated_at desc)
  where type = 'group' and is_public = true;

create index if not exists idx_conversations_group_server_tag
  on public.conversations (id)
  where type = 'group' and server_tag is not null;

create unique index if not exists idx_conversations_custom_invite_slug_unique
  on public.conversations (lower(custom_invite_slug))
  where custom_invite_slug is not null;

create index if not exists idx_community_boosts_conv_status
  on public.community_boosts (conversation_id, status, created_at desc);

create index if not exists idx_community_boosts_user_status
  on public.community_boosts (user_id, status, created_at desc);

create index if not exists idx_boost_transactions_user_created
  on public.boost_transactions (user_id, created_at desc);

create index if not exists idx_boost_transactions_conv_created
  on public.boost_transactions (conversation_id, created_at desc);

create index if not exists idx_boost_level_activations_conv
  on public.boost_level_activations (conversation_id, level);

create index if not exists idx_community_soundboard_conv
  on public.community_soundboard (conversation_id, created_at desc);

create index if not exists idx_group_roles_conv_pos
  on public.group_roles (conversation_id, position);

create unique index if not exists idx_group_roles_booster_owner
  on public.group_roles (conversation_id, booster_owner_id)
  where is_booster_role = true and booster_owner_id is not null;

create unique index if not exists idx_user_subscriptions_user_unique
  on public.user_subscriptions (user_id);

create index if not exists idx_shards_plan_gifts_recipient_created
  on public.shards_plan_gifts (recipient_id, created_at desc);

create index if not exists idx_shards_plan_gifts_status_expires
  on public.shards_plan_gifts (status, expires_at);

create index if not exists idx_group_categories_conv_pos
  on public.group_categories (conversation_id, position);

create index if not exists idx_group_channels_conv_pos
  on public.group_channels (conversation_id, position);

create index if not exists idx_group_channels_activity
  on public.group_channels (conversation_id, is_archived, last_activity_at desc);

create index if not exists idx_conversation_members_user
  on public.conversation_members (user_id, conversation_id);

create index if not exists idx_conversation_members_verified
  on public.conversation_members (conversation_id, is_verified)
  where is_verified = true;

create index if not exists idx_conversation_members_custom_role
  on public.conversation_members (conversation_id, custom_role_id)
  where custom_role_id is not null;

create index if not exists idx_messages_conv_created
  on public.messages (conversation_id, created_at desc);

create index if not exists idx_messages_conv_created_active
  on public.messages (conversation_id, created_at desc)
  where deleted_at is null;

create index if not exists idx_messages_conv_channel_created
  on public.messages (conversation_id, channel_id, created_at desc);

create unique index if not exists idx_messages_conv_sender_nonce_unique
  on public.messages (conversation_id, sender_id, client_nonce)
  where client_nonce is not null;

create index if not exists idx_messages_pinned
  on public.messages (conversation_id, pinned_at desc)
  where pinned_at is not null and deleted_at is null;

create index if not exists idx_messages_sender
  on public.messages (sender_id, created_at desc);

create index if not exists idx_message_reactions_msg
  on public.message_reactions (message_id);

create index if not exists idx_message_reads_msg
  on public.message_reads (message_id);

create index if not exists idx_channel_threads_lookup
  on public.channel_threads (conversation_id, channel_id, last_message_at desc);

create index if not exists idx_channel_perm_overrides_target
  on public.channel_permission_overrides (conversation_id, target_type, target_id);

create index if not exists idx_group_invites_conv
  on public.group_invites (conversation_id, created_at desc);

create index if not exists idx_group_bans_conv
  on public.group_bans (conversation_id);

create index if not exists idx_group_join_requests_conv
  on public.group_join_requests (conversation_id, status, created_at desc);

create index if not exists idx_group_audit_logs_conv
  on public.group_audit_logs (conversation_id, created_at desc);

create index if not exists idx_community_expressions_conv_name
  on public.community_expressions (conversation_id, lower(name));

create index if not exists idx_server_templates_creator
  on public.server_templates (creator_id, created_at desc);

create index if not exists idx_server_templates_short_code
  on public.server_templates (short_code)
  where is_active = true;

create index if not exists idx_call_sessions_callee_status
  on public.call_sessions (callee_id, status, created_at desc);

create index if not exists idx_call_sessions_caller_status
  on public.call_sessions (caller_id, status, created_at desc);

create index if not exists idx_notifications_user_created
  on public.notifications (user_id, created_at desc);

create index if not exists idx_notifications_user_unread
  on public.notifications (user_id)
  where is_read = false;

create index if not exists idx_notifications_user_type_entity
  on public.notifications (user_id, type, entity_id, created_at desc);

create index if not exists idx_coin_transactions_user_created
  on public.coin_transactions (user_id, created_at desc);

create unique index if not exists idx_coin_transactions_daily_login_unique
  on public.coin_transactions (user_id, source_id)
  where tx_type = 'daily_bonus' and source_type = 'daily_login';

create unique index if not exists idx_reports_no_duplicate_active
  on public.reports (
    reporter_id,
    target_type,
    coalesce(
      target_message_id::text,
      target_user_id::text,
      target_channel_id::text,
      conversation_id::text,
      ''
    )
  )
  where status in ('open', 'pending', 'under_review');

create index if not exists idx_reports_conv_status_created
  on public.reports (conversation_id, status, created_at desc);

create index if not exists idx_group_security_alerts_lookup
  on public.group_security_alerts (conversation_id, status, created_at desc);

create index if not exists idx_dm_message_requests_recipient
  on public.dm_message_requests (recipient_id, status, updated_at desc);

create unique index if not exists idx_platform_bans_one_active_per_user
  on public.platform_bans (user_id)
  where is_active = true;

create unique index if not exists idx_platform_mutes_one_active_per_user
  on public.platform_mutes (user_id)
  where is_active = true;

-- ----------------------------------------------------------------------------
-- 3. AUTH IDENTITY & ACCESS HELPER FUNCTIONS
-- ----------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.generate_flick_id()
returns text
language plpgsql
as $$
declare
  chars constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  code text;
  i integer;
  candidate text;
begin
  loop
    code := '';
    for i in 1..6 loop
      code := code || substr(chars, 1 + floor(random() * length(chars))::integer, 1);
    end loop;
    candidate := 'FLICK-' || code;
    exit when not exists (select 1 from public.profiles where flick_id = candidate);
  end loop;
  return candidate;
end;
$$;

-- Extracts Firebase UID (preferred) or JWT sub safely across bridge & native auth
create or replace function public.get_my_firebase_uid()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  raw_claims text := nullif(current_setting('request.jwt.claims', true), '');
  claims jsonb := '{}'::jsonb;
  jwt_fb_uid text;
  jwt_sub text;
begin
  if raw_claims is not null and left(ltrim(raw_claims), 1) = '{' then
    begin
      claims := raw_claims::jsonb;
    exception when others then
      claims := '{}'::jsonb;
    end;
  end if;

  jwt_fb_uid := nullif(trim(coalesce(claims ->> 'firebase_uid', '')), '');
  if jwt_fb_uid is not null then
    return jwt_fb_uid;
  end if;

  jwt_sub := nullif(trim(coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(claims ->> 'sub', ''),
    ''
  )), '');

  return jwt_sub;
end;
$$;

-- Resolves current user's public.profiles.id (works for Firebase JWTs & Supabase Auth JWTs)
create or replace function public.get_my_profile_id()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  raw_claims text := nullif(current_setting('request.jwt.claims', true), '');
  claims jsonb := '{}'::jsonb;
  fb_uid text;
  jwt_sub text;
  prof_id uuid;
begin
  -- 1. Resolve via firebase_uid claim / sub
  fb_uid := public.get_my_firebase_uid();
  if fb_uid is not null then
    select p.id into prof_id
    from public.profiles p
    where p.firebase_uid = fb_uid
    limit 1;
    if prof_id is not null then
      return prof_id;
    end if;
  end if;

  -- 2. Parse claims defensively and resolve via profile UUID or firebase_uid
  if raw_claims is not null and left(ltrim(raw_claims), 1) = '{' then
    begin
      claims := raw_claims::jsonb;
    exception when others then
      claims := '{}'::jsonb;
    end;
  end if;

  jwt_sub := nullif(trim(coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(claims ->> 'sub', ''),
    ''
  )), '');

  if jwt_sub is not null then
    begin
      select p.id into prof_id
      from public.profiles p
      where p.id = jwt_sub::uuid
      limit 1;
      if prof_id is not null then
        return prof_id;
      end if;
    exception when others then
      -- sub is not a UUID literal (e.g. Firebase UID)
    end;

    select p.id into prof_id
    from public.profiles p
    where p.firebase_uid = jwt_sub
    limit 1;
    if prof_id is not null then
      return prof_id;
    end if;
  end if;

  return null;
end;
$$;

create or replace function public.is_conversation_member(conv_id uuid, uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.conversation_members cm
    where cm.conversation_id = conv_id and cm.user_id = uid
  );
$$;

create or replace function public.has_group_role(conv_id uuid, uid uuid, allowed_roles text[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.conversation_members cm
    where cm.conversation_id = conv_id
      and cm.user_id = uid
      and cm.role = any(allowed_roles)
  );
$$;

create or replace function public.are_friends(user_a uuid, user_b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and least(f.requester_id, f.addressee_id) = least(user_a, user_b)
      and greatest(f.requester_id, f.addressee_id) = greatest(user_a, user_b)
  );
$$;

create or replace function public.is_blocked(user_a uuid, user_b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.friendships f
    where f.status = 'blocked'
      and least(f.requester_id, f.addressee_id) = least(user_a, user_b)
      and greatest(f.requester_id, f.addressee_id) = greatest(user_a, user_b)
  );
$$;

-- Checks whether a member can access a specific group channel
create or replace function public.can_access_channel(p_channel_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.group_channels gc
    join public.conversation_members cm
      on cm.conversation_id = gc.conversation_id
     and cm.user_id = p_user_id
    where gc.id = p_channel_id
      and (
        gc.is_private = false
        or cm.role = any(array['owner', 'admin', 'moderator'])
        or cm.role = any(gc.allowed_roles)
      )
  );
$$;

-- ----------------------------------------------------------------------------
-- 4. TRIGGERS
-- ----------------------------------------------------------------------------

drop trigger if exists trg_users_updated_at on public.users;
create trigger trg_users_updated_at
  before update on public.users
  for each row execute function public.set_updated_at();

-- Auto-create/sync public.users 1:1 record whenever a profile is inserted or updated
create or replace function public.sync_user_from_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.users (id, firebase_uid, email, account_status, created_at, updated_at)
  values (
    new.id,
    new.firebase_uid,
    new.email,
    coalesce(new.account_status, 'active'),
    coalesce(new.created_at, now()),
    coalesce(new.updated_at, now())
  )
  on conflict (id) do update
    set firebase_uid = coalesce(excluded.firebase_uid, public.users.firebase_uid),
        email = coalesce(excluded.email, public.users.email),
        account_status = coalesce(excluded.account_status, public.users.account_status),
        updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_sync_user_from_profile on public.profiles;
create trigger trg_sync_user_from_profile
  before insert or update of firebase_uid, email, account_status on public.profiles
  for each row execute function public.sync_user_from_profile();

revoke all on function public.sync_user_from_profile() from public, anon, authenticated;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists trg_friendships_updated_at on public.friendships;
create trigger trg_friendships_updated_at
  before update on public.friendships
  for each row execute function public.set_updated_at();

drop trigger if exists trg_conversations_updated_at on public.conversations;
create trigger trg_conversations_updated_at
  before update on public.conversations
  for each row execute function public.set_updated_at();

drop trigger if exists trg_group_categories_updated_at on public.group_categories;
create trigger trg_group_categories_updated_at
  before update on public.group_categories
  for each row execute function public.set_updated_at();

drop trigger if exists trg_group_channels_updated_at on public.group_channels;
create trigger trg_group_channels_updated_at
  before update on public.group_channels
  for each row execute function public.set_updated_at();

drop trigger if exists trg_channel_threads_updated_at on public.channel_threads;
create trigger trg_channel_threads_updated_at
  before update on public.channel_threads
  for each row execute function public.set_updated_at();

drop trigger if exists trg_channel_notification_prefs_updated_at on public.channel_notification_prefs;
create trigger trg_channel_notification_prefs_updated_at
  before update on public.channel_notification_prefs
  for each row execute function public.set_updated_at();

drop trigger if exists trg_channel_perm_overrides_updated_at on public.channel_permission_overrides;
create trigger trg_channel_perm_overrides_updated_at
  before update on public.channel_permission_overrides
  for each row execute function public.set_updated_at();

drop trigger if exists trg_server_templates_updated_at on public.server_templates;
create trigger trg_server_templates_updated_at
  before update on public.server_templates
  for each row execute function public.set_updated_at();

drop trigger if exists trg_user_coin_balances_updated_at on public.user_coin_balances;
create trigger trg_user_coin_balances_updated_at
  before update on public.user_coin_balances
  for each row execute function public.set_updated_at();

drop trigger if exists trg_reports_updated_at on public.reports;
create trigger trg_reports_updated_at
  before update on public.reports
  for each row execute function public.set_updated_at();

drop trigger if exists trg_group_security_alerts_updated_at on public.group_security_alerts;
create trigger trg_group_security_alerts_updated_at
  before update on public.group_security_alerts
  for each row execute function public.set_updated_at();

drop trigger if exists trg_dm_message_requests_updated_at on public.dm_message_requests;
create trigger trg_dm_message_requests_updated_at
  before update on public.dm_message_requests
  for each row execute function public.set_updated_at();

drop trigger if exists trg_platform_bans_updated_at on public.platform_bans;
create trigger trg_platform_bans_updated_at
  before update on public.platform_bans
  for each row execute function public.set_updated_at();

drop trigger if exists trg_platform_mutes_updated_at on public.platform_mutes;
create trigger trg_platform_mutes_updated_at
  before update on public.platform_mutes
  for each row execute function public.set_updated_at();

drop trigger if exists trg_community_boosts_updated_at on public.community_boosts;
create trigger trg_community_boosts_updated_at
  before update on public.community_boosts
  for each row execute function public.set_updated_at();

drop trigger if exists trg_user_boost_balances_updated_at on public.user_boost_balances;
create trigger trg_user_boost_balances_updated_at
  before update on public.user_boost_balances
  for each row execute function public.set_updated_at();

-- Keep conversation updated_at fresh whenever a message is sent
create or replace function public.touch_conversation_on_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.conversations
  set updated_at = new.created_at
  where id = new.conversation_id;
  return new;
end;
$$;

drop trigger if exists trg_touch_conversation_on_message on public.messages;
create trigger trg_touch_conversation_on_message
  after insert on public.messages
  for each row execute function public.touch_conversation_on_message();

-- Notify on friend request / acceptance
create or replace function public.notify_on_friendship_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_name text;
begin
  if (tg_op = 'INSERT' and new.status = 'pending') then
    select display_name into actor_name from public.profiles where id = new.requester_id;
    insert into public.notifications (user_id, actor_id, type, title, body, entity_id)
    values (
      new.addressee_id,
      new.requester_id,
      'friend_request',
      'New Friend Request',
      coalesce(actor_name, 'A player') || ' sent you a friend request on FLICK CHAT.',
      new.id
    );
  elsif (tg_op = 'UPDATE' and old.status = 'pending' and new.status = 'accepted') then
    select display_name into actor_name from public.profiles where id = new.addressee_id;
    insert into public.notifications (user_id, actor_id, type, title, body, entity_id)
    values (
      new.requester_id,
      new.addressee_id,
      'friend_accepted',
      'Friend Request Accepted',
      coalesce(actor_name, 'Your friend') || ' accepted your friend request.',
      new.id
    );
  end if;
  return new;
end;
$$;

drop trigger if exists trg_notify_friendship on public.friendships;
create trigger trg_notify_friendship
  after insert or update on public.friendships
  for each row execute function public.notify_on_friendship_change();

-- Notify unmuted DM peers and @mentioned group members on new messages
create or replace function public.notify_on_new_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  conv_type text;
  conv_name text;
  sender_name text;
  member_rec record;
begin
  if new.message_type = 'system' then
    return new;
  end if;

  select type, name into conv_type, conv_name from public.conversations where id = new.conversation_id;
  select display_name into sender_name from public.profiles where id = new.sender_id;

  if conv_type = 'dm' then
    for member_rec in
      select user_id from public.conversation_members
      where conversation_id = new.conversation_id
        and user_id <> new.sender_id
        and muted = false
    loop
      insert into public.notifications (user_id, actor_id, type, title, body, entity_id)
      values (
        member_rec.user_id,
        new.sender_id,
        'dm_message',
        coalesce(sender_name, 'Direct Message'),
        left(coalesce(nullif(new.content, ''), 'Sent an attachment'), 140),
        new.conversation_id
      );
    end loop;
  elsif conv_type = 'group' then
    for member_rec in
      select cm.user_id, p.display_name, cm.muted, coalesce(cm.notify_level, 'all') as grp_level
      from public.conversation_members cm
      join public.profiles p on p.id = cm.user_id
      where cm.conversation_id = new.conversation_id
        and cm.user_id <> new.sender_id
        and cm.muted = false
        and coalesce(cm.notify_level, 'all') not in ('mute', 'nothing')
        and (
          coalesce(cm.notify_level, 'all') = 'all'
          or position('@' || lower(p.display_name) in lower(new.content)) > 0
        )
    loop
      insert into public.notifications (user_id, actor_id, type, title, body, entity_id)
      values (
        member_rec.user_id,
        new.sender_id,
        case when position('@' || lower(member_rec.display_name) in lower(new.content)) > 0 then 'mention' else 'system' end,
        case when position('@' || lower(member_rec.display_name) in lower(new.content)) > 0 then 'Mentioned in ' || coalesce(conv_name, 'Group') else coalesce(conv_name, 'Group') end,
        coalesce(sender_name, 'A member') || ': ' || left(new.content, 120),
        new.conversation_id
      );
    end loop;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_notify_new_message on public.messages;
create trigger trg_notify_new_message
  after insert on public.messages
  for each row execute function public.notify_on_new_message();

-- Keep user_coin_balances synchronized with profiles.coins (defaulting missing values to 0)
create or replace function public.sync_user_coin_balance_from_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance integer;
begin
  v_balance := greatest(0, coalesce(new.coins, 0));

  insert into public.user_coin_balances (user_id, balance, updated_at)
  values (new.id, v_balance, now())
  on conflict (user_id) do update
  set balance = v_balance,
      lifetime_earned = case
        when v_balance > public.user_coin_balances.balance
          then public.user_coin_balances.lifetime_earned + (v_balance - public.user_coin_balances.balance)
        else public.user_coin_balances.lifetime_earned
      end,
      lifetime_spent = case
        when v_balance < public.user_coin_balances.balance
          then public.user_coin_balances.lifetime_spent + (public.user_coin_balances.balance - v_balance)
        else public.user_coin_balances.lifetime_spent
      end,
      updated_at = now();

  return new;
end;
$$;

drop trigger if exists trg_sync_user_coin_balance on public.profiles;
create trigger trg_sync_user_coin_balance
  after insert or update of coins on public.profiles
  for each row execute function public.sync_user_coin_balance_from_profile();

-- Prevent direct client tampering with coin/shard balances and claim timestamps
create or replace function public.protect_profile_economy_fields()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  bypass text := current_setting('app.economy_bypass', true);
  raw_claims text := coalesce(current_setting('request.jwt.claims', true), '');
  jwt_role text := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    case
      when left(ltrim(raw_claims), 1) = '{'
        then raw_claims::jsonb ->> 'role'
      else ''
    end,
    ''
  );
  owns_decoration boolean := true;
begin
  if bypass = 'on'
    or jwt_role = 'service_role'
    or current_user in ('postgres', 'supabase_admin', 'service_role')
  then
    return new;
  end if;

  if new.coins is distinct from old.coins
    or new.shards is distinct from old.shards
    or new.last_coin_claim_at is distinct from old.last_coin_claim_at
  then
    raise exception 'Permission denied: coin and shard balances can only be modified by server transactions'
      using errcode = '42501';
  end if;

  if new.equipped_decoration_id is distinct from old.equipped_decoration_id
    and new.equipped_decoration_id is not null
    and to_regclass('public.user_decorations') is not null
  then
    execute
      'select exists (select 1 from public.user_decorations ud where ud.user_id = $1 and ud.decoration_id = $2)'
      into owns_decoration
      using new.id, new.equipped_decoration_id;

    if not owns_decoration then
      raise exception 'Permission denied: you must own an avatar decoration before equipping it'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_profile_economy_fields on public.profiles;
create trigger trg_protect_profile_economy_fields
  before update on public.profiles
  for each row execute function public.protect_profile_economy_fields();

-- Prevent direct client tampering with staff/role/moderation/tag privilege columns
create or replace function public.protect_profile_privileged_fields()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  raw_claims text := coalesce(current_setting('request.jwt.claims', true), '');
  jwt_role text := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    case
      when left(ltrim(raw_claims), 1) = '{'
        then raw_claims::jsonb ->> 'role'
      else ''
    end,
    ''
  );
begin
  if jwt_role = 'service_role'
    or current_user in ('postgres', 'supabase_admin', 'service_role')
  then
    return new;
  end if;

  if new.app_role is distinct from old.app_role
    or new.is_staff is distinct from old.is_staff
    or new.staff_badge_label is distinct from old.staff_badge_label
    or new.account_status is distinct from old.account_status
    or new.ban_type is distinct from old.ban_type
    or new.ban_reason is distinct from old.ban_reason
    or new.ban_expires_at is distinct from old.ban_expires_at
    or new.muted_until is distinct from old.muted_until
    or new.muted_reason is distinct from old.muted_reason
    or new.display_tag_type is distinct from old.display_tag_type
    or new.display_tag_label is distinct from old.display_tag_label
    or new.display_tag_bg is distinct from old.display_tag_bg
    or new.display_tag_color is distinct from old.display_tag_color
    or new.display_tag_icon is distinct from old.display_tag_icon
  then
    raise exception 'Permission denied: privileged profile, role, and moderation fields require server authorization'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_profile_privileged_fields on public.profiles;
create trigger trg_protect_profile_privileged_fields
  before update on public.profiles
  for each row execute function public.protect_profile_privileged_fields();

-- ----------------------------------------------------------------------------
-- 5. ATOMIC RPC WORKFLOWS
-- ----------------------------------------------------------------------------

-- 5.1 Create or retrieve a 1:1 Direct Message conversation (requires accepted friendship)
create or replace function public.create_or_get_dm(target_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public.get_my_profile_id();
  pair_key text;
  conv_id uuid;
begin
  if me is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if target_user_id is null or target_user_id = me then
    raise exception 'Cannot message yourself' using errcode = '22023';
  end if;
  if public.is_blocked(me, target_user_id) then
    raise exception 'Cannot message a blocked user' using errcode = '42501';
  end if;
  if not public.are_friends(me, target_user_id) then
    raise exception 'Friendship must be established before starting a direct message' using errcode = '42501';
  end if;

  pair_key := least(me::text, target_user_id::text) || ':' || greatest(me::text, target_user_id::text);
  select id into conv_id from public.conversations where dm_pair_key = pair_key;

  if conv_id is null then
    insert into public.conversations (type, dm_pair_key, created_by)
    values ('dm', pair_key, me)
    on conflict (dm_pair_key) do update set updated_at = now()
    returning id into conv_id;

    insert into public.conversation_members (conversation_id, user_id, role)
    values (conv_id, me, 'member'), (conv_id, target_user_id, 'member')
    on conflict do nothing;
  end if;

  return conv_id;
end;
$$;

-- 5.2 Create a Group Chat with owner membership, default #general channel, and system welcome
create or replace function public.create_group_chat(
  group_name text,
  group_description text default '',
  is_public_group boolean default false,
  group_icon_url text default null,
  group_banner_url text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public.get_my_profile_id();
  conv_id uuid;
  general_channel_id uuid;
  code text;
begin
  if me is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if group_name is null or char_length(trim(group_name)) = 0 then
    raise exception 'Group name is required' using errcode = '22023';
  end if;

  code := 'FLK-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  insert into public.conversations (
    type, name, description, is_public, icon_url, banner_url, invite_code, created_by
  )
  values (
    'group', trim(group_name), coalesce(trim(group_description), ''), is_public_group,
    group_icon_url, group_banner_url, code, me
  )
  returning id into conv_id;

  insert into public.conversation_members (conversation_id, user_id, role, can_post_announcements)
  values (conv_id, me, 'owner', true);

  insert into public.group_channels (
    conversation_id, name, slug, description, channel_type, position, creator_id
  )
  values (
    conv_id, 'general', 'general', 'General chat for everyone', 'general', 0, me
  )
  returning id into general_channel_id;

  update public.conversations
  set system_channel_id = general_channel_id
  where id = conv_id;

  insert into public.messages (conversation_id, channel_id, sender_id, content, message_type)
  values (conv_id, general_channel_id, me, 'Created the group.', 'system');

  return conv_id;
end;
$$;

-- 5.3 Join a group chat via invite code or public group ID
create or replace function public.join_group_chat(code_or_id text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public.get_my_profile_id();
  conv_id uuid;
begin
  if me is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select c.id into conv_id
  from public.conversations c
  where c.type = 'group'
    and (
      upper(c.invite_code) = upper(trim(code_or_id))
      or (c.is_public = true and c.id::text = trim(code_or_id))
    )
  limit 1;

  if conv_id is null then
    raise exception 'Invalid group invite code or private group' using errcode = 'P0002';
  end if;

  insert into public.conversation_members (conversation_id, user_id, role)
  values (conv_id, me, 'member')
  on conflict do nothing;

  return conv_id;
end;
$$;

-- 5.4 Invite an accepted friend into a group chat
create or replace function public.invite_friend_to_group(conv_id uuid, target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public.get_my_profile_id();
  g_name text;
  inviter_name text;
begin
  if me is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not public.is_conversation_member(conv_id, me) then
    raise exception 'Only group members can invite friends' using errcode = '42501';
  end if;
  if public.is_blocked(me, target_user_id) then
    raise exception 'Cannot invite a blocked user' using errcode = '42501';
  end if;
  if not public.are_friends(me, target_user_id) then
    raise exception 'You can only invite accepted friends' using errcode = '42501';
  end if;

  select name into g_name from public.conversations where id = conv_id and type = 'group';
  if not found then
    raise exception 'Group chat not found' using errcode = 'P0002';
  end if;

  select display_name into inviter_name from public.profiles where id = me;

  insert into public.conversation_members (conversation_id, user_id, role)
  values (conv_id, target_user_id, 'member')
  on conflict do nothing;

  insert into public.notifications (user_id, actor_id, type, title, body, entity_id)
  values (
    target_user_id,
    me,
    'group_invite',
    'Added to ' || coalesce(g_name, 'Group'),
    coalesce(inviter_name, 'A friend') || ' invited you to join ' || coalesce(g_name, 'a group') || '.',
    conv_id
  );
end;
$$;

-- 5.5 Atomic Daily Login Reward (50 coins, resets at 00:00 UTC, service-only executor)
create or replace function public.claim_daily_coins_for_user(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reward integer := 50;
  v_now timestamptz := now();
  v_utc_day date := (v_now at time zone 'UTC')::date;
  v_next_reset timestamptz := ((v_utc_day + 1)::timestamp at time zone 'UTC');
  v_idempotency_key text := format('daily_login:%s:%s', p_user_id::text, to_char(v_utc_day, 'YYYY-MM-DD'));
  v_balance_before integer;
  v_balance_after integer;
  v_last_claim timestamptz;
  v_tx_id uuid;
begin
  if p_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select greatest(0, coalesce(p.coins, 0)), p.last_coin_claim_at
  into v_balance_before, v_last_claim
  from public.profiles p
  where p.id = p_user_id
  for update;

  if not found then
    raise exception 'Profile not found' using errcode = 'P0002';
  end if;

  if v_last_claim is not null and (v_last_claim at time zone 'UTC')::date >= v_utc_day then
    raise exception 'Daily login reward already claimed. Next claim available at %',
      to_char(v_next_reset at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
      using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.coin_transactions ct
    where ct.idempotency_key = v_idempotency_key
  ) then
    raise exception 'Daily login reward already claimed. Next claim available at %',
      to_char(v_next_reset at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
      using errcode = 'P0001';
  end if;

  v_balance_after := v_balance_before + v_reward;

  perform set_config('app.economy_bypass', 'on', true);

  update public.profiles
  set coins = v_balance_after,
      last_coin_claim_at = v_now,
      updated_at = v_now
  where id = p_user_id;

  insert into public.coin_transactions (
    user_id, amount, balance_before, balance_after,
    tx_type, source_type, source_id, idempotency_key, metadata, created_at
  )
  values (
    p_user_id,
    v_reward,
    v_balance_before,
    v_balance_after,
    'daily_bonus',
    'daily_login',
    to_char(v_utc_day, 'YYYY-MM-DD'),
    v_idempotency_key,
    jsonb_build_object(
      'reward_type', 'daily_login',
      'utc_date', to_char(v_utc_day, 'YYYY-MM-DD'),
      'reset_at', to_char(v_next_reset at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ),
    v_now
  )
  returning id into v_tx_id;

  return jsonb_build_object(
    'coins', v_balance_after,
    'added', v_reward,
    'awarded', v_reward,
    'transaction_id', v_tx_id,
    'last_coin_claim_at', v_now,
    'next_claim_at', v_next_reset,
    'utc_date', to_char(v_utc_day, 'YYYY-MM-DD')
  );
end;
$$;

-- 5.6 Authenticated Daily Login Reward wrapper (never trusts caller-supplied user ID)
create or replace function public.claim_daily_coins()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := public.get_my_profile_id();
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  return public.claim_daily_coins_for_user(v_user_id);
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. ROW LEVEL SECURITY (RLS)
-- ----------------------------------------------------------------------------

alter table public.users enable row level security;
alter table public.profiles enable row level security;
alter table public.friendships enable row level security;
alter table public.conversations enable row level security;
alter table public.group_roles enable row level security;
alter table public.group_categories enable row level security;
alter table public.group_channels enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
alter table public.message_reactions enable row level security;
alter table public.message_reads enable row level security;
alter table public.voice_room_participants enable row level security;
alter table public.notifications enable row level security;
alter table public.user_coin_balances enable row level security;
alter table public.coin_transactions enable row level security;
alter table public.reports enable row level security;
alter table public.group_security_alerts enable row level security;
alter table public.dm_message_requests enable row level security;
alter table public.channel_reads enable row level security;
alter table public.channel_threads enable row level security;
alter table public.channel_notification_prefs enable row level security;
alter table public.channel_permission_overrides enable row level security;
alter table public.group_invites enable row level security;
alter table public.group_bans enable row level security;
alter table public.group_join_requests enable row level security;
alter table public.group_audit_logs enable row level security;
alter table public.community_expressions enable row level security;
alter table public.server_templates enable row level security;
alter table public.call_sessions enable row level security;
alter table public.platform_bans enable row level security;
alter table public.platform_mutes enable row level security;
alter table public.community_boosts enable row level security;
alter table public.user_boost_balances enable row level security;
alter table public.boost_transactions enable row level security;
alter table public.boost_level_activations enable row level security;
alter table public.community_soundboard enable row level security;
alter table public.shards_plans enable row level security;
alter table public.user_subscriptions enable row level security;
alter table public.shard_reward_plans enable row level security;
alter table public.shard_transactions enable row level security;
alter table public.shards_plan_gifts enable row level security;

-- 6.0 Users (strict self-only isolation)
drop policy if exists "users_select_own" on public.users;
create policy "users_select_own"
  on public.users for select to authenticated
  using (id = public.get_my_profile_id());

drop policy if exists "users_insert_own" on public.users;
create policy "users_insert_own"
  on public.users for insert to authenticated
  with check (
    id = public.get_my_profile_id()
    or (firebase_uid is not null and firebase_uid = public.get_my_firebase_uid())
  );

drop policy if exists "users_update_own" on public.users;
create policy "users_update_own"
  on public.users for update to authenticated
  using (id = public.get_my_profile_id())
  with check (id = public.get_my_profile_id());

-- 6.1 Profiles
drop policy if exists "profiles_select_privacy" on public.profiles;
create policy "profiles_select_privacy"
  on public.profiles for select to authenticated
  using (
    id = public.get_my_profile_id()
    or privacy_profile = 'public'
    or (privacy_profile = 'friends' and public.are_friends(public.get_my_profile_id(), id))
  );

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert to authenticated
  with check (
    (
      firebase_uid is not null
      and firebase_uid = public.get_my_firebase_uid()
    )
    or id = public.get_my_profile_id()
  );

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update to authenticated
  using (id = public.get_my_profile_id())
  with check (id = public.get_my_profile_id());

-- 6.2 Friendships
drop policy if exists "friendships_select_involved" on public.friendships;
create policy "friendships_select_involved"
  on public.friendships for select to authenticated
  using (
    requester_id = public.get_my_profile_id()
    or addressee_id = public.get_my_profile_id()
  );

drop policy if exists "friendships_insert_requester" on public.friendships;
create policy "friendships_insert_requester"
  on public.friendships for insert to authenticated
  with check (
    requester_id = public.get_my_profile_id()
    and status in ('pending', 'blocked')
  );

drop policy if exists "friendships_update_involved" on public.friendships;
create policy "friendships_update_involved"
  on public.friendships for update to authenticated
  using (
    requester_id = public.get_my_profile_id()
    or addressee_id = public.get_my_profile_id()
  )
  with check (
    requester_id = public.get_my_profile_id()
    or addressee_id = public.get_my_profile_id()
  );

drop policy if exists "friendships_delete_involved" on public.friendships;
create policy "friendships_delete_involved"
  on public.friendships for delete to authenticated
  using (
    requester_id = public.get_my_profile_id()
    or addressee_id = public.get_my_profile_id()
  );

-- 6.3 Conversations (Direct Messages & Group Chats)
drop policy if exists "conversations_select_member_or_public" on public.conversations;
create policy "conversations_select_member_or_public"
  on public.conversations for select to authenticated
  using (
    public.is_conversation_member(id, public.get_my_profile_id())
    or (type = 'group' and is_public = true)
  );

drop policy if exists "conversations_update_admin" on public.conversations;
create policy "conversations_update_admin"
  on public.conversations for update to authenticated
  using (public.has_group_role(id, public.get_my_profile_id(), array['owner', 'admin']))
  with check (public.has_group_role(id, public.get_my_profile_id(), array['owner', 'admin']));

drop policy if exists "conversations_delete_owner" on public.conversations;
create policy "conversations_delete_owner"
  on public.conversations for delete to authenticated
  using (public.has_group_role(id, public.get_my_profile_id(), array['owner']));

-- 6.4 Group Roles
drop policy if exists "group_roles_select_member" on public.group_roles;
create policy "group_roles_select_member"
  on public.group_roles for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

drop policy if exists "group_roles_manage_admin" on public.group_roles;
create policy "group_roles_manage_admin"
  on public.group_roles for all to authenticated
  using (public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin']))
  with check (public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin']));

-- 6.5 Group Categories
drop policy if exists "group_categories_select_member" on public.group_categories;
create policy "group_categories_select_member"
  on public.group_categories for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

drop policy if exists "group_categories_manage_admin" on public.group_categories;
create policy "group_categories_manage_admin"
  on public.group_categories for all to authenticated
  using (public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin']))
  with check (public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin']));

-- 6.6 Group Channels
drop policy if exists "group_channels_select_member" on public.group_channels;
create policy "group_channels_select_member"
  on public.group_channels for select to authenticated
  using (public.can_access_channel(id, public.get_my_profile_id()));

drop policy if exists "group_channels_manage_admin" on public.group_channels;
create policy "group_channels_manage_admin"
  on public.group_channels for all to authenticated
  using (public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin']))
  with check (public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin']));

-- 6.7 Conversation Members
drop policy if exists "members_select_same_conv" on public.conversation_members;
create policy "members_select_same_conv"
  on public.conversation_members for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

drop policy if exists "members_update_self_or_admin" on public.conversation_members;
create policy "members_update_self_or_admin"
  on public.conversation_members for update to authenticated
  using (
    user_id = public.get_my_profile_id()
    or public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin'])
  )
  with check (
    user_id = public.get_my_profile_id()
    or public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin'])
  );

drop policy if exists "members_delete_self_or_mod" on public.conversation_members;
create policy "members_delete_self_or_mod"
  on public.conversation_members for delete to authenticated
  using (
    user_id = public.get_my_profile_id()
    or public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin', 'moderator'])
  );

-- 6.8 Messages
drop policy if exists "messages_select_member" on public.messages;
create policy "messages_select_member"
  on public.messages for select to authenticated
  using (
    public.is_conversation_member(conversation_id, public.get_my_profile_id())
    and (
      channel_id is null
      or public.can_access_channel(channel_id, public.get_my_profile_id())
    )
  );

drop policy if exists "messages_insert_member" on public.messages;
create policy "messages_insert_member"
  on public.messages for insert to authenticated
  with check (
    sender_id = public.get_my_profile_id()
    and public.is_conversation_member(conversation_id, public.get_my_profile_id())
    and (
      channel_id is null
      or public.can_access_channel(channel_id, public.get_my_profile_id())
    )
    and (
      not exists (
        select 1 from public.group_channels gc
        where gc.id = channel_id and gc.is_readonly = true
      )
      or public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin', 'moderator'])
    )
    and (
      not exists (
        select 1 from public.conversations c
        where c.id = conversation_id and c.announcements_only = true
      )
      or public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin', 'moderator'])
    )
    and not exists (
      select 1
      from public.conversations c
      join public.conversation_members peer
        on peer.conversation_id = c.id
       and peer.user_id <> public.get_my_profile_id()
      where c.id = conversation_id
        and c.type = 'dm'
        and public.is_blocked(public.get_my_profile_id(), peer.user_id)
    )
  );

drop policy if exists "messages_update_sender_or_mod" on public.messages;
create policy "messages_update_sender_or_mod"
  on public.messages for update to authenticated
  using (
    sender_id = public.get_my_profile_id()
    or public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin', 'moderator'])
  )
  with check (
    sender_id = public.get_my_profile_id()
    or public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin', 'moderator'])
  );

drop policy if exists "messages_delete_sender_or_mod" on public.messages;
create policy "messages_delete_sender_or_mod"
  on public.messages for delete to authenticated
  using (
    sender_id = public.get_my_profile_id()
    or public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin', 'moderator'])
  );

-- 6.9 Message Reactions
drop policy if exists "reactions_select_member" on public.message_reactions;
create policy "reactions_select_member"
  on public.message_reactions for select to authenticated
  using (
    exists (
      select 1 from public.messages m
      where m.id = message_id
        and public.is_conversation_member(m.conversation_id, public.get_my_profile_id())
    )
  );

drop policy if exists "reactions_insert_own" on public.message_reactions;
create policy "reactions_insert_own"
  on public.message_reactions for insert to authenticated
  with check (
    user_id = public.get_my_profile_id()
    and exists (
      select 1 from public.messages m
      where m.id = message_id
        and public.is_conversation_member(m.conversation_id, public.get_my_profile_id())
    )
  );

drop policy if exists "reactions_delete_own" on public.message_reactions;
create policy "reactions_delete_own"
  on public.message_reactions for delete to authenticated
  using (user_id = public.get_my_profile_id());

-- 6.10 Message Read Receipts
drop policy if exists "reads_select_member" on public.message_reads;
create policy "reads_select_member"
  on public.message_reads for select to authenticated
  using (
    exists (
      select 1 from public.messages m
      where m.id = message_id
        and public.is_conversation_member(m.conversation_id, public.get_my_profile_id())
    )
  );

drop policy if exists "reads_insert_own" on public.message_reads;
create policy "reads_insert_own"
  on public.message_reads for insert to authenticated
  with check (
    user_id = public.get_my_profile_id()
    and exists (
      select 1 from public.messages m
      where m.id = message_id
        and public.is_conversation_member(m.conversation_id, public.get_my_profile_id())
    )
  );

-- 6.11 Voice Room Participants
drop policy if exists "voice_select_member" on public.voice_room_participants;
create policy "voice_select_member"
  on public.voice_room_participants for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

drop policy if exists "voice_manage_own" on public.voice_room_participants;
create policy "voice_manage_own"
  on public.voice_room_participants for all to authenticated
  using (
    user_id = public.get_my_profile_id()
    and public.is_conversation_member(conversation_id, public.get_my_profile_id())
  )
  with check (
    user_id = public.get_my_profile_id()
    and public.is_conversation_member(conversation_id, public.get_my_profile_id())
  );

-- 6.12 Notifications (server/trigger inserts only)
drop policy if exists "notifications_select_own" on public.notifications;
create policy "notifications_select_own"
  on public.notifications for select to authenticated
  using (user_id = public.get_my_profile_id());

drop policy if exists "notifications_update_own" on public.notifications;
create policy "notifications_update_own"
  on public.notifications for update to authenticated
  using (user_id = public.get_my_profile_id())
  with check (user_id = public.get_my_profile_id());

drop policy if exists "notifications_delete_own" on public.notifications;
create policy "notifications_delete_own"
  on public.notifications for delete to authenticated
  using (user_id = public.get_my_profile_id());

-- 6.13 Coin Balances & Immutable Transaction Ledger (read own; server/RPC writes only)
drop policy if exists "user_coin_balances_select_own" on public.user_coin_balances;
create policy "user_coin_balances_select_own"
  on public.user_coin_balances for select to authenticated
  using (user_id = public.get_my_profile_id());

drop policy if exists "coin_transactions_select_own" on public.coin_transactions;
create policy "coin_transactions_select_own"
  on public.coin_transactions for select to authenticated
  using (user_id = public.get_my_profile_id());

-- 6.14 Reports
drop policy if exists "reports_insert_own" on public.reports;
create policy "reports_insert_own"
  on public.reports for insert to authenticated
  with check (reporter_id = public.get_my_profile_id());

drop policy if exists "reports_select_own" on public.reports;
drop policy if exists "reports_select_own_or_group_mod" on public.reports;
create policy "reports_select_own_or_group_mod"
  on public.reports for select to authenticated
  using (
    reporter_id = public.get_my_profile_id()
    or (conversation_id is not null and public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin', 'moderator']))
  );

drop policy if exists "reports_update_group_mod" on public.reports;
create policy "reports_update_group_mod"
  on public.reports for update to authenticated
  using (conversation_id is not null and public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin', 'moderator']))
  with check (conversation_id is not null and public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin', 'moderator']));

-- 6.15 Group Security Alerts
drop policy if exists "group_security_alerts_select_mod" on public.group_security_alerts;
create policy "group_security_alerts_select_mod"
  on public.group_security_alerts for select to authenticated
  using (public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin', 'moderator']));

drop policy if exists "group_security_alerts_update_mod" on public.group_security_alerts;
create policy "group_security_alerts_update_mod"
  on public.group_security_alerts for update to authenticated
  using (public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin', 'moderator']))
  with check (public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin', 'moderator']));

-- 6.16 DM Message Requests
drop policy if exists "dm_message_requests_select_involved" on public.dm_message_requests;
create policy "dm_message_requests_select_involved"
  on public.dm_message_requests for select to authenticated
  using (sender_id = public.get_my_profile_id() or recipient_id = public.get_my_profile_id());

drop policy if exists "dm_message_requests_insert_sender" on public.dm_message_requests;
create policy "dm_message_requests_insert_sender"
  on public.dm_message_requests for insert to authenticated
  with check (sender_id = public.get_my_profile_id());

drop policy if exists "dm_message_requests_update_involved" on public.dm_message_requests;
create policy "dm_message_requests_update_involved"
  on public.dm_message_requests for update to authenticated
  using (sender_id = public.get_my_profile_id() or recipient_id = public.get_my_profile_id())
  with check (sender_id = public.get_my_profile_id() or recipient_id = public.get_my_profile_id());

-- 6.17 Channel Reads, Threads, Notification Prefs & Permission Overrides
drop policy if exists "channel_reads_manage_own" on public.channel_reads;
create policy "channel_reads_manage_own"
  on public.channel_reads for all to authenticated
  using (user_id = public.get_my_profile_id())
  with check (user_id = public.get_my_profile_id());

drop policy if exists "channel_threads_select_member" on public.channel_threads;
create policy "channel_threads_select_member"
  on public.channel_threads for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

drop policy if exists "channel_threads_insert_member" on public.channel_threads;
create policy "channel_threads_insert_member"
  on public.channel_threads for insert to authenticated
  with check (
    created_by = public.get_my_profile_id()
    and public.is_conversation_member(conversation_id, public.get_my_profile_id())
  );

drop policy if exists "channel_threads_update_creator_or_mod" on public.channel_threads;
create policy "channel_threads_update_creator_or_mod"
  on public.channel_threads for update to authenticated
  using (
    created_by = public.get_my_profile_id()
    or public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin', 'moderator'])
  )
  with check (
    created_by = public.get_my_profile_id()
    or public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin', 'moderator'])
  );

drop policy if exists "channel_threads_delete_creator_or_mod" on public.channel_threads;
create policy "channel_threads_delete_creator_or_mod"
  on public.channel_threads for delete to authenticated
  using (
    created_by = public.get_my_profile_id()
    or public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin', 'moderator'])
  );

drop policy if exists "channel_notif_prefs_own" on public.channel_notification_prefs;
create policy "channel_notif_prefs_own"
  on public.channel_notification_prefs for all to authenticated
  using (user_id = public.get_my_profile_id())
  with check (user_id = public.get_my_profile_id());

drop policy if exists "channel_perm_overrides_select_member" on public.channel_permission_overrides;
create policy "channel_perm_overrides_select_member"
  on public.channel_permission_overrides for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

drop policy if exists "channel_perm_overrides_manage_admin" on public.channel_permission_overrides;
create policy "channel_perm_overrides_manage_admin"
  on public.channel_permission_overrides for all to authenticated
  using (public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin']))
  with check (public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin']));

-- 6.18 Group Invites, Bans, Join Requests & Audit Logs
drop policy if exists "group_invites_select_member" on public.group_invites;
create policy "group_invites_select_member"
  on public.group_invites for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

drop policy if exists "group_invites_manage_mod" on public.group_invites;
create policy "group_invites_manage_mod"
  on public.group_invites for all to authenticated
  using (public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin', 'moderator']))
  with check (public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin', 'moderator']));

drop policy if exists "group_bans_select_mod" on public.group_bans;
create policy "group_bans_select_mod"
  on public.group_bans for select to authenticated
  using (public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin', 'moderator']));

drop policy if exists "group_join_requests_select_own_or_mod" on public.group_join_requests;
create policy "group_join_requests_select_own_or_mod"
  on public.group_join_requests for select to authenticated
  using (
    user_id = public.get_my_profile_id()
    or public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin', 'moderator'])
  );

drop policy if exists "group_join_requests_insert_own" on public.group_join_requests;
create policy "group_join_requests_insert_own"
  on public.group_join_requests for insert to authenticated
  with check (user_id = public.get_my_profile_id());

drop policy if exists "group_join_requests_update_mod" on public.group_join_requests;
create policy "group_join_requests_update_mod"
  on public.group_join_requests for update to authenticated
  using (public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin', 'moderator']))
  with check (public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin', 'moderator']));

drop policy if exists "group_audit_logs_select_mod" on public.group_audit_logs;
create policy "group_audit_logs_select_mod"
  on public.group_audit_logs for select to authenticated
  using (public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin', 'moderator']));

-- 6.19 Community Expressions & Shareable Server Templates
drop policy if exists "community_expressions_select_members" on public.community_expressions;
create policy "community_expressions_select_members"
  on public.community_expressions for select to authenticated
  using (
    public.is_conversation_member(conversation_id, public.get_my_profile_id())
    or exists (
      select 1 from public.conversations c
      where c.id = community_expressions.conversation_id and c.is_public = true
    )
  );

drop policy if exists "server_templates_select_active_or_owner" on public.server_templates;
create policy "server_templates_select_active_or_owner"
  on public.server_templates for select to authenticated
  using (is_active = true or creator_id = public.get_my_profile_id());

drop policy if exists "server_templates_insert_owner" on public.server_templates;
create policy "server_templates_insert_owner"
  on public.server_templates for insert to authenticated
  with check (creator_id = public.get_my_profile_id());

drop policy if exists "server_templates_update_owner" on public.server_templates;
create policy "server_templates_update_owner"
  on public.server_templates for update to authenticated
  using (creator_id = public.get_my_profile_id())
  with check (creator_id = public.get_my_profile_id());

drop policy if exists "server_templates_delete_owner" on public.server_templates;
create policy "server_templates_delete_owner"
  on public.server_templates for delete to authenticated
  using (creator_id = public.get_my_profile_id());

-- 6.20 Voice & Video Call Sessions
drop policy if exists "call_sessions_select_participant" on public.call_sessions;
create policy "call_sessions_select_participant"
  on public.call_sessions for select to authenticated
  using (
    caller_id = public.get_my_profile_id()
    or callee_id = public.get_my_profile_id()
  );

drop policy if exists "call_sessions_insert_caller" on public.call_sessions;
create policy "call_sessions_insert_caller"
  on public.call_sessions for insert to authenticated
  with check (caller_id = public.get_my_profile_id());

drop policy if exists "call_sessions_update_participant" on public.call_sessions;
create policy "call_sessions_update_participant"
  on public.call_sessions for update to authenticated
  using (
    caller_id = public.get_my_profile_id()
    or callee_id = public.get_my_profile_id()
  )
  with check (
    caller_id = public.get_my_profile_id()
    or callee_id = public.get_my_profile_id()
  );

-- 6.21 Platform Bans & Mutes (read own active notice; writes server/service_role only)
drop policy if exists "platform_bans_select_self" on public.platform_bans;
create policy "platform_bans_select_self"
  on public.platform_bans for select to authenticated
  using (user_id = public.get_my_profile_id());

drop policy if exists "platform_mutes_select_self" on public.platform_mutes;
create policy "platform_mutes_select_self"
  on public.platform_mutes for select to authenticated
  using (user_id = public.get_my_profile_id());

-- 6.22 Server Boost System & Soundboard
drop policy if exists "community_boosts_select_member" on public.community_boosts;
create policy "community_boosts_select_member"
  on public.community_boosts for select to authenticated
  using (
    public.is_conversation_member(conversation_id, public.get_my_profile_id())
    or user_id = public.get_my_profile_id()
  );

drop policy if exists "user_boost_balances_select_own" on public.user_boost_balances;
create policy "user_boost_balances_select_own"
  on public.user_boost_balances for select to authenticated
  using (user_id = public.get_my_profile_id());

drop policy if exists "boost_transactions_select_own_or_server_mod" on public.boost_transactions;
create policy "boost_transactions_select_own_or_server_mod"
  on public.boost_transactions for select to authenticated
  using (
    user_id = public.get_my_profile_id()
    or (
      conversation_id is not null
      and public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin'])
    )
  );

drop policy if exists "boost_level_activations_select_member" on public.boost_level_activations;
create policy "boost_level_activations_select_member"
  on public.boost_level_activations for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

drop policy if exists "community_soundboard_select_member" on public.community_soundboard;
create policy "community_soundboard_select_member"
  on public.community_soundboard for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

drop policy if exists "shards_plans_public_read" on public.shards_plans;
create policy "shards_plans_public_read"
  on public.shards_plans for select to authenticated, anon
  using (is_active = true);

drop policy if exists "user_subscriptions_select_own" on public.user_subscriptions;
create policy "user_subscriptions_select_own"
  on public.user_subscriptions for select to authenticated
  using (user_id = public.get_my_profile_id());

drop policy if exists "shard_reward_plans_read_active" on public.shard_reward_plans;
create policy "shard_reward_plans_read_active"
  on public.shard_reward_plans for select to authenticated
  using (is_active = true);

drop policy if exists "shard_transactions_select_own" on public.shard_transactions;
create policy "shard_transactions_select_own"
  on public.shard_transactions for select to authenticated
  using (user_id = public.get_my_profile_id());

drop policy if exists "shards_plan_gifts_select_recipient" on public.shards_plan_gifts;
create policy "shards_plan_gifts_select_recipient"
  on public.shards_plan_gifts for select to authenticated
  using (recipient_id = public.get_my_profile_id());

-- Atomic Server Boost RPC Functions (Level 1=2, Level 2=5, Level 3=7)
create or replace function public.boost_compute_eligible_level(p_boost_count integer)
returns integer
language sql
immutable
as $$
  select case
    when coalesce(p_boost_count, 0) >= 7 then 3
    when coalesce(p_boost_count, 0) >= 5 then 2
    when coalesce(p_boost_count, 0) >= 2 then 1
    else 0
  end;
$$;

create or replace function public.boost_acquire_with_coins(
  p_user_id uuid,
  p_quantity integer,
  p_coin_cost_per_boost integer default 500,
  p_idempotency_key text default null
)
returns table (
  total_boosts integer,
  spent_boosts integer,
  available_boosts integer,
  coins_remaining integer,
  already_processed boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing_tx record;
  v_prof record;
  v_bal record;
  v_total_cost integer;
  v_coins_before integer;
  v_coins_after integer;
  v_total_after integer;
  v_spent_after integer;
  v_avail_after integer;
begin
  if p_user_id is null then
    raise exception 'User ID is required' using errcode = '22023';
  end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 10 then
    raise exception 'Quantity must be between 1 and 10 boosts' using errcode = '22023';
  end if;
  if p_coin_cost_per_boost is null or p_coin_cost_per_boost <= 0 then
    raise exception 'Invalid coin price' using errcode = '22023';
  end if;

  if p_idempotency_key is not null and length(trim(p_idempotency_key)) > 0 then
    select * into v_existing_tx
    from public.boost_transactions
    where idempotency_key = trim(p_idempotency_key)
    limit 1;

    if found then
      select coins into v_coins_after from public.profiles where id = p_user_id;
      return query
      select
        v_existing_tx.balance_total_after,
        v_existing_tx.balance_spent_after,
        v_existing_tx.balance_available_after,
        coalesce(v_coins_after, 0),
        true;
      return;
    end if;
  end if;

  perform set_config('app.economy_bypass', 'on', true);

  select id, coins into v_prof
  from public.profiles
  where id = p_user_id
  for update;

  if not found then
    raise exception 'Profile not found' using errcode = 'P0002';
  end if;

  v_total_cost := p_quantity * p_coin_cost_per_boost;
  v_coins_before := greatest(0, coalesce(v_prof.coins, 0));

  if v_coins_before < v_total_cost then
    raise exception 'Insufficient FLICK Coins: need %, available %', v_total_cost, v_coins_before
      using errcode = 'P0001';
  end if;

  v_coins_after := v_coins_before - v_total_cost;

  update public.profiles
  set coins = v_coins_after,
      updated_at = now()
  where id = p_user_id;

  insert into public.coin_transactions (
    user_id, amount, balance_before, balance_after, tx_type, source_type, source_id, idempotency_key, metadata
  ) values (
    p_user_id,
    -v_total_cost,
    v_coins_before,
    v_coins_after,
    'shop_purchase',
    'server_boost',
    null,
    coalesce(nullif(trim(p_idempotency_key), ''), gen_random_uuid()::text),
    jsonb_build_object('quantity', p_quantity, 'cost_per_boost', p_coin_cost_per_boost)
  );

  insert into public.user_boost_balances (user_id, total_boosts, spent_boosts, lifetime_acquired)
  values (p_user_id, 0, 0, 0)
  on conflict (user_id) do nothing;

  select * into v_bal
  from public.user_boost_balances
  where user_id = p_user_id
  for update;

  v_total_after := v_bal.total_boosts + p_quantity;
  v_spent_after := v_bal.spent_boosts;
  v_avail_after := greatest(0, v_total_after - v_spent_after);

  update public.user_boost_balances
  set total_boosts = v_total_after,
      lifetime_acquired = v_bal.lifetime_acquired + p_quantity,
      updated_at = now()
  where user_id = p_user_id;

  insert into public.boost_transactions (
    user_id, conversation_id, tx_type, boost_delta,
    balance_available_after, balance_spent_after, balance_total_after,
    idempotency_key, metadata
  ) values (
    p_user_id,
    null,
    'purchase_coins',
    p_quantity,
    v_avail_after,
    v_spent_after,
    v_total_after,
    nullif(trim(p_idempotency_key), ''),
    jsonb_build_object('coins_spent', v_total_cost, 'quantity', p_quantity)
  );

  return query
  select v_total_after, v_spent_after, v_avail_after, v_coins_after, false;
end;
$$;

create or replace function public.boost_allocate_to_server(
  p_user_id uuid,
  p_conversation_id uuid,
  p_quantity integer default 1,
  p_idempotency_key text default null
)
returns table (
  server_boost_count integer,
  server_eligible_level integer,
  server_activated_level integer,
  total_boosts integer,
  spent_boosts integer,
  available_boosts integer,
  already_processed boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing_tx record;
  v_conv record;
  v_bal record;
  v_is_member boolean;
  v_is_banned boolean;
  v_avail integer;
  v_spent_after integer;
  v_avail_after integer;
  v_server_count integer;
  v_eligible integer;
begin
  if p_user_id is null or p_conversation_id is null then
    raise exception 'User and Server IDs are required' using errcode = '22023';
  end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 25 then
    raise exception 'Boost quantity must be between 1 and 25' using errcode = '22023';
  end if;

  if p_idempotency_key is not null and length(trim(p_idempotency_key)) > 0 then
    select * into v_existing_tx
    from public.boost_transactions
    where idempotency_key = trim(p_idempotency_key)
    limit 1;

    if found then
      select c.boost_count, c.boost_level, c.activated_boost_level
      into v_conv
      from public.conversations c
      where c.id = p_conversation_id;

      return query
      select
        coalesce(v_conv.boost_count, 0),
        coalesce(v_conv.boost_level, 0),
        coalesce(v_conv.activated_boost_level, 0),
        v_existing_tx.balance_total_after,
        v_existing_tx.balance_spent_after,
        v_existing_tx.balance_available_after,
        true;
      return;
    end if;
  end if;

  select exists (
    select 1 from public.conversation_members cm
    where cm.conversation_id = p_conversation_id and cm.user_id = p_user_id
  ) into v_is_member;

  if not v_is_member then
    raise exception 'You must be a member of this server to boost it' using errcode = '42501';
  end if;

  select exists (
    select 1 from public.group_bans gb
    where gb.conversation_id = p_conversation_id and gb.user_id = p_user_id
  ) into v_is_banned;

  if v_is_banned then
    raise exception 'Banned users cannot boost this server' using errcode = '42501';
  end if;

  select * into v_conv
  from public.conversations
  where id = p_conversation_id and type = 'group'
  for update;

  if not found then
    raise exception 'Server not found' using errcode = 'P0002';
  end if;

  insert into public.user_boost_balances (user_id, total_boosts, spent_boosts, lifetime_acquired)
  values (p_user_id, 0, 0, 0)
  on conflict (user_id) do nothing;

  select * into v_bal
  from public.user_boost_balances
  where user_id = p_user_id
  for update;

  v_avail := greatest(0, v_bal.total_boosts - v_bal.spent_boosts);
  if v_avail < p_quantity then
    raise exception 'Insufficient available boosts: requested %, available %', p_quantity, v_avail
      using errcode = 'P0001';
  end if;

  v_spent_after := v_bal.spent_boosts + p_quantity;
  v_avail_after := greatest(0, v_bal.total_boosts - v_spent_after);

  update public.user_boost_balances
  set spent_boosts = v_spent_after,
      updated_at = now()
  where user_id = p_user_id;

  insert into public.community_boosts (
    conversation_id, user_id, quantity, status, source
  ) values (
    p_conversation_id, p_user_id, p_quantity, 'active', 'wallet'
  );

  select coalesce(sum(cb.quantity), 0)::integer
  into v_server_count
  from public.community_boosts cb
  where cb.conversation_id = p_conversation_id
    and cb.status = 'active';

  v_eligible := public.boost_compute_eligible_level(v_server_count);

  update public.conversations
  set boost_count = v_server_count,
      boost_level = v_eligible,
      updated_at = now()
  where id = p_conversation_id;

  insert into public.boost_transactions (
    user_id, conversation_id, tx_type, boost_delta,
    balance_available_after, balance_spent_after, balance_total_after,
    level_affected, idempotency_key, metadata
  ) values (
    p_user_id,
    p_conversation_id,
    'allocate',
    -p_quantity,
    v_avail_after,
    v_spent_after,
    v_bal.total_boosts,
    v_eligible,
    nullif(trim(p_idempotency_key), ''),
    jsonb_build_object('quantity', p_quantity, 'server_boost_count', v_server_count)
  );

  return query
  select
    v_server_count,
    v_eligible,
    coalesce(v_conv.activated_boost_level, 0),
    v_bal.total_boosts,
    v_spent_after,
    v_avail_after,
    false;
end;
$$;

create or replace function public.boost_remove_from_server(
  p_user_id uuid,
  p_conversation_id uuid,
  p_quantity integer default 1,
  p_idempotency_key text default null
)
returns table (
  server_boost_count integer,
  server_eligible_level integer,
  server_activated_level integer,
  total_boosts integer,
  spent_boosts integer,
  available_boosts integer,
  already_processed boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing_tx record;
  v_conv record;
  v_bal record;
  v_user_active integer;
  v_remaining integer;
  v_row record;
  v_take integer;
  v_spent_after integer;
  v_avail_after integer;
  v_server_count integer;
  v_eligible integer;
  v_new_activated integer;
  v_new_bitrate integer;
begin
  if p_user_id is null or p_conversation_id is null then
    raise exception 'User and Server IDs are required' using errcode = '22023';
  end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 25 then
    raise exception 'Quantity must be between 1 and 25' using errcode = '22023';
  end if;

  if p_idempotency_key is not null and length(trim(p_idempotency_key)) > 0 then
    select * into v_existing_tx
    from public.boost_transactions
    where idempotency_key = trim(p_idempotency_key)
    limit 1;

    if found then
      select c.boost_count, c.boost_level, c.activated_boost_level
      into v_conv
      from public.conversations c
      where c.id = p_conversation_id;

      return query
      select
        coalesce(v_conv.boost_count, 0),
        coalesce(v_conv.boost_level, 0),
        coalesce(v_conv.activated_boost_level, 0),
        v_existing_tx.balance_total_after,
        v_existing_tx.balance_spent_after,
        v_existing_tx.balance_available_after,
        true;
      return;
    end if;
  end if;

  select * into v_conv
  from public.conversations
  where id = p_conversation_id and type = 'group'
  for update;

  if not found then
    raise exception 'Server not found' using errcode = 'P0002';
  end if;

  select * into v_bal
  from public.user_boost_balances
  where user_id = p_user_id
  for update;

  if not found then
    raise exception 'No boost balance record found' using errcode = 'P0001';
  end if;

  select coalesce(sum(cb.quantity), 0)::integer
  into v_user_active
  from public.community_boosts cb
  where cb.conversation_id = p_conversation_id
    and cb.user_id = p_user_id
    and cb.status = 'active';

  if v_user_active < p_quantity then
    raise exception 'You only have % active boost(s) on this server', v_user_active
      using errcode = 'P0001';
  end if;

  v_remaining := p_quantity;
  for v_row in
    select id, quantity
    from public.community_boosts
    where conversation_id = p_conversation_id
      and user_id = p_user_id
      and status = 'active'
    order by created_at desc
    for update
  loop
    exit when v_remaining <= 0;
    v_take := least(v_row.quantity, v_remaining);
    if v_take >= v_row.quantity then
      update public.community_boosts
      set status = 'removed',
          removed_at = now(),
          updated_at = now()
      where id = v_row.id;
    else
      update public.community_boosts
      set quantity = v_row.quantity - v_take,
          updated_at = now()
      where id = v_row.id;
    end if;
    v_remaining := v_remaining - v_take;
  end loop;

  v_spent_after := greatest(0, v_bal.spent_boosts - p_quantity);
  v_avail_after := greatest(0, v_bal.total_boosts - v_spent_after);

  update public.user_boost_balances
  set spent_boosts = v_spent_after,
      updated_at = now()
  where user_id = p_user_id;

  select coalesce(sum(cb.quantity), 0)::integer
  into v_server_count
  from public.community_boosts cb
  where cb.conversation_id = p_conversation_id
    and cb.status = 'active';

  v_eligible := public.boost_compute_eligible_level(v_server_count);
  v_new_activated := least(coalesce(v_conv.activated_boost_level, 0), v_eligible);
  v_new_bitrate := case
    when v_new_activated >= 3 then least(384, greatest(64, coalesce(v_conv.voice_bitrate_kbps, 64)))
    when v_new_activated = 2 then least(256, greatest(64, coalesce(v_conv.voice_bitrate_kbps, 64)))
    when v_new_activated = 1 then least(128, greatest(64, coalesce(v_conv.voice_bitrate_kbps, 64)))
    else 64
  end;

  if v_new_activated < coalesce(v_conv.activated_boost_level, 0) then
    update public.boost_level_activations
    set status = 'deactivated',
        deactivated_at = now()
    where conversation_id = p_conversation_id
      and level > v_new_activated
      and status = 'active';
  end if;

  update public.conversations
  set boost_count = v_server_count,
      boost_level = v_eligible,
      activated_boost_level = v_new_activated,
      voice_bitrate_kbps = v_new_bitrate,
      hd_streaming_enabled = case when v_new_activated >= 2 then coalesce(hd_streaming_enabled, false) else false end,
      updated_at = now()
  where id = p_conversation_id;

  insert into public.boost_transactions (
    user_id, conversation_id, tx_type, boost_delta,
    balance_available_after, balance_spent_after, balance_total_after,
    level_affected, idempotency_key, metadata
  ) values (
    p_user_id,
    p_conversation_id,
    'remove',
    p_quantity,
    v_avail_after,
    v_spent_after,
    v_bal.total_boosts,
    v_new_activated,
    nullif(trim(p_idempotency_key), ''),
    jsonb_build_object('quantity', p_quantity, 'server_boost_count', v_server_count)
  );

  return query
  select
    v_server_count,
    v_eligible,
    v_new_activated,
    v_bal.total_boosts,
    v_spent_after,
    v_avail_after,
    false;
end;
$$;

create or replace function public.boost_activate_server_level(
  p_user_id uuid,
  p_conversation_id uuid,
  p_target_level integer,
  p_idempotency_key text default null
)
returns table (
  activated_boost_level integer,
  eligible_level integer,
  boost_count integer,
  already_activated boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conv record;
  v_required integer;
  v_server_count integer;
  v_eligible integer;
  v_current_activated integer;
  v_bal record;
  v_avail integer := 0;
  v_spent integer := 0;
  v_total integer := 0;
begin
  if p_user_id is null or p_conversation_id is null then
    raise exception 'User and Server IDs are required' using errcode = '22023';
  end if;
  if p_target_level not in (1, 2, 3) then
    raise exception 'Boost level must be 1, 2, or 3' using errcode = '22023';
  end if;

  if not (
    public.has_group_role(p_conversation_id, p_user_id, array['owner', 'admin'])
    or exists (
      select 1 from public.conversations c
      where c.id = p_conversation_id and c.created_by = p_user_id
    )
  ) then
    raise exception 'Only the server owner or authorized admins can activate boost levels' using errcode = '42501';
  end if;

  select * into v_conv
  from public.conversations
  where id = p_conversation_id and type = 'group'
  for update;

  if not found then
    raise exception 'Server not found' using errcode = 'P0002';
  end if;

  select coalesce(sum(cb.quantity), 0)::integer
  into v_server_count
  from public.community_boosts cb
  where cb.conversation_id = p_conversation_id
    and cb.status = 'active';

  v_eligible := public.boost_compute_eligible_level(v_server_count);
  v_current_activated := coalesce(v_conv.activated_boost_level, 0);
  v_required := case when p_target_level = 1 then 2 when p_target_level = 2 then 5 else 7 end;

  if v_current_activated >= p_target_level then
    return query select v_current_activated, v_eligible, v_server_count, true;
    return;
  end if;

  if p_target_level > 1 and v_current_activated < p_target_level - 1 then
    raise exception 'You must activate Level % first.', (p_target_level - 1)
      using errcode = 'P0001';
  end if;

  if v_server_count < v_required then
    raise exception 'Level % requires % active boosts.', p_target_level, v_required
      using errcode = 'P0001';
  end if;

  insert into public.boost_level_activations (conversation_id, level, activated_by, status, activated_at, deactivated_at)
  values (p_conversation_id, p_target_level, p_user_id, 'active', now(), null)
  on conflict (conversation_id, level) do update
  set status = 'active',
      activated_by = p_user_id,
      activated_at = now(),
      deactivated_at = null;

  update public.conversations
  set boost_count = v_server_count,
      boost_level = v_eligible,
      activated_boost_level = p_target_level,
      voice_bitrate_kbps = case
        when p_target_level = 3 then 384
        when p_target_level = 2 then 256
        else 128
      end,
      hd_streaming_enabled = case
        when p_target_level >= 2 then true
        else coalesce(hd_streaming_enabled, false)
      end,
      updated_at = now()
  where id = p_conversation_id;

  select * into v_bal from public.user_boost_balances where user_id = p_user_id;
  if found then
    v_total := v_bal.total_boosts;
    v_spent := v_bal.spent_boosts;
    v_avail := greatest(0, v_total - v_spent);
  end if;

  insert into public.boost_transactions (
    user_id, conversation_id, tx_type, boost_delta,
    balance_available_after, balance_spent_after, balance_total_after,
    level_affected, idempotency_key, metadata
  ) values (
    p_user_id,
    p_conversation_id,
    'level_activate',
    0,
    v_avail,
    v_spent,
    v_total,
    p_target_level,
    nullif(trim(p_idempotency_key), ''),
    jsonb_build_object('activated_level', p_target_level, 'boost_count', v_server_count)
  )
  on conflict (idempotency_key) do nothing;

  return query select p_target_level, v_eligible, v_server_count, false;
end;
$$;

-- ----------------------------------------------------------------------------
-- 7. LEAST-PRIVILEGE GRANTS
-- ----------------------------------------------------------------------------

revoke execute on function public.get_my_firebase_uid() from public, anon;
grant execute on function public.get_my_firebase_uid() to authenticated;

revoke execute on function public.get_my_profile_id() from public, anon;
grant execute on function public.get_my_profile_id() to authenticated;

revoke execute on function public.create_or_get_dm(uuid) from public, anon;
grant execute on function public.create_or_get_dm(uuid) to authenticated;

revoke execute on function public.create_group_chat(text, text, boolean, text, text) from public, anon;
grant execute on function public.create_group_chat(text, text, boolean, text, text) to authenticated;

revoke execute on function public.join_group_chat(text) from public, anon;
grant execute on function public.join_group_chat(text) to authenticated;

revoke execute on function public.invite_friend_to_group(uuid, uuid) from public, anon;
grant execute on function public.invite_friend_to_group(uuid, uuid) to authenticated;

revoke execute on function public.claim_daily_coins_for_user(uuid) from public, anon, authenticated;
revoke execute on function public.claim_daily_coins() from public, anon;
grant execute on function public.claim_daily_coins() to authenticated;

revoke execute on function public.boost_acquire_with_coins(uuid, integer, integer, text) from public, anon, authenticated;
revoke execute on function public.boost_allocate_to_server(uuid, uuid, integer, text) from public, anon, authenticated;
revoke execute on function public.boost_remove_from_server(uuid, uuid, integer, text) from public, anon, authenticated;
revoke execute on function public.boost_activate_server_level(uuid, uuid, integer, text) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.claim_daily_coins_for_user(uuid) to service_role;
    grant execute on function public.boost_acquire_with_coins(uuid, integer, integer, text) to service_role;
    grant execute on function public.boost_allocate_to_server(uuid, uuid, integer, text) to service_role;
    grant execute on function public.boost_remove_from_server(uuid, uuid, integer, text) to service_role;
    grant execute on function public.boost_activate_server_level(uuid, uuid, integer, text) to service_role;
  end if;
end $$;

revoke all on public.profiles_public from public, anon;
grant select on public.profiles_public to authenticated;

-- Table-level least-privilege grants (row access is enforced by RLS policies above)
grant select, insert, update on public.users to authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.friendships to authenticated;
grant select, update, delete on public.conversations to authenticated;
grant select, insert, update, delete on public.group_roles to authenticated;
grant select, insert, update, delete on public.group_categories to authenticated;
grant select, insert, update, delete on public.group_channels to authenticated;
grant select, update, delete on public.conversation_members to authenticated;
grant select, insert, update, delete on public.messages to authenticated;
grant select, insert, delete on public.message_reactions to authenticated;
grant select, insert on public.message_reads to authenticated;
grant select, insert, update, delete on public.voice_room_participants to authenticated;
grant select, update, delete on public.notifications to authenticated;
grant select on public.user_coin_balances to authenticated;
grant select on public.coin_transactions to authenticated;
grant select, insert, update on public.reports to authenticated;
grant select, update on public.group_security_alerts to authenticated;
grant select, insert, update on public.dm_message_requests to authenticated;
grant select, insert, update, delete on public.channel_reads to authenticated;
grant select, insert, update, delete on public.channel_threads to authenticated;
grant select, insert, update, delete on public.channel_notification_prefs to authenticated;
grant select, insert, update, delete on public.channel_permission_overrides to authenticated;
grant select, insert, update, delete on public.group_invites to authenticated;
grant select on public.group_bans to authenticated;
grant select, insert, update on public.group_join_requests to authenticated;
grant select on public.group_audit_logs to authenticated;
grant select on public.community_expressions to authenticated;
grant select, insert, update, delete on public.server_templates to authenticated;
grant select, insert, update on public.call_sessions to authenticated;
grant select on public.platform_bans to authenticated;
grant select on public.platform_mutes to authenticated;
grant select on public.community_boosts to authenticated;
grant select on public.user_boost_balances to authenticated;
grant select on public.boost_transactions to authenticated;
grant select on public.boost_level_activations to authenticated;
grant select on public.community_soundboard to authenticated;
grant select on public.shards_plans to authenticated;
grant select on public.user_subscriptions to authenticated;
grant select on public.shard_reward_plans to authenticated;
grant select on public.shard_transactions to authenticated;
grant select on public.shards_plan_gifts to authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update, delete on
      public.users,
      public.profiles,
      public.friendships,
      public.conversations,
      public.group_roles,
      public.group_categories,
      public.group_channels,
      public.conversation_members,
      public.messages,
      public.message_reactions,
      public.message_reads,
      public.voice_room_participants,
      public.notifications,
      public.user_coin_balances,
      public.coin_transactions,
      public.reports,
      public.group_security_alerts,
      public.dm_message_requests,
      public.channel_reads,
      public.channel_threads,
      public.channel_notification_prefs,
      public.channel_permission_overrides,
      public.group_invites,
      public.group_bans,
      public.group_join_requests,
      public.group_audit_logs,
      public.community_expressions,
      public.server_templates,
      public.call_sessions,
      public.platform_bans,
      public.platform_mutes,
      public.community_boosts,
      public.user_boost_balances,
      public.boost_transactions,
      public.boost_level_activations,
      public.community_soundboard,
      public.shards_plans,
      public.user_subscriptions,
      public.shard_reward_plans,
      public.shard_transactions,
      public.shards_plan_gifts
    to service_role;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 8. SUPABASE REALTIME CONFIGURATION (INSTANT MESSAGING)
-- ----------------------------------------------------------------------------

-- Ensure UPDATE/DELETE Realtime payloads include full rows for instant sync
alter table public.friendships replica identity full;
alter table public.conversations replica identity full;
alter table public.conversation_members replica identity full;
alter table public.messages replica identity full;
alter table public.message_reactions replica identity full;
alter table public.message_reads replica identity full;
alter table public.voice_room_participants replica identity full;
alter table public.notifications replica identity full;
alter table public.group_security_alerts replica identity full;
alter table public.dm_message_requests replica identity full;
alter table public.call_sessions replica identity full;
alter table public.community_boosts replica identity full;
alter table public.boost_level_activations replica identity full;
alter table public.community_soundboard replica identity full;

-- Add tables idempotently to the supabase_realtime publication
do $$
declare
  v_table text;
  v_tables text[] := array[
    'public.users',
    'public.profiles',
    'public.friendships',
    'public.conversations',
    'public.group_roles',
    'public.group_categories',
    'public.group_channels',
    'public.conversation_members',
    'public.messages',
    'public.message_reactions',
    'public.message_reads',
    'public.voice_room_participants',
    'public.notifications',
    'public.group_security_alerts',
    'public.dm_message_requests',
    'public.reports',
    'public.channel_permission_overrides',
    'public.group_invites',
    'public.group_bans',
    'public.group_join_requests',
    'public.community_expressions',
    'public.call_sessions',
    'public.community_boosts',
    'public.boost_level_activations',
    'public.community_soundboard',
    'public.shards_plan_gifts'
  ];
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach v_table in array v_tables loop
      begin
        execute format('alter publication supabase_realtime add table %s', v_table);
      exception when duplicate_object then
        null;
      end;
    end loop;
  end if;
end $$;

-- Reload PostgREST schema cache so new tables & RPCs are immediately visible
notify pgrst, 'reload schema';
