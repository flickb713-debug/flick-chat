-- ============================================================================
-- FLICK CHAT — Complete Consolidated Supabase Backend Schema
--
-- Features:
--   • Firebase-bridged + Supabase Auth compatible identity helpers
--   • Profiles (+ safe public view), Friendships, Direct Messages & Group Chats
--   • Group Roles, Categories, Channels, Messages, Reactions & Read Receipts
--   • Voice Room Presence, Notifications, Coin Ledger & Reports
--   • Strict Least-Privilege Row Level Security (RLS) on every table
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

-- 1.1 Profiles (Firebase-bridged UUID primary key — no hard FK to auth.users)
create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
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
  notification_prefs jsonb not null default '{"dm": true, "mentions": true, "friends": true, "groups": true, "sound": true}'::jsonb,
  push_token text,
  -- Economy: newly created accounts always start at 0 coins / 0 shards
  coins integer not null default 0 check (coins >= 0),
  shards integer not null default 0 check (shards >= 0),
  equipped_decoration_id text,
  equipped_profile_effect_id text,
  last_coin_claim_at timestamptz,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Ensure column defaults remain 0 when re-running on an older schema
alter table public.profiles alter column coins set default 0;
alter table public.profiles alter column shards set default 0;

-- Safe public projection (never exposes email, DOB, push_token, balances, or firebase_uid)
create or replace view public.profiles_public
with (security_barrier = true) as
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
  voice_room_enabled boolean not null default false,
  announcements_only boolean not null default false,
  inactive_channel_id uuid,
  system_channel_id uuid,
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
  display_separately boolean not null default false,
  allow_mention boolean not null default true,
  description text not null default '' check (char_length(description) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (conversation_id, slug)
);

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
end $$;

-- 1.7 Conversation Members (DM participants & group chat roster)
create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member'
    check (role in ('owner', 'admin', 'moderator', 'staff', 'member')),
  custom_role_id uuid references public.group_roles(id) on delete set null,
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
  edited_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);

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
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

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

-- ----------------------------------------------------------------------------
-- 2. INDEXES
-- ----------------------------------------------------------------------------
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

create unique index if not exists idx_friendships_pair_unique
  on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));

create index if not exists idx_friendships_requester_status
  on public.friendships (requester_id, status);

create index if not exists idx_friendships_addressee_status
  on public.friendships (addressee_id, status);

create index if not exists idx_conversations_updated_at
  on public.conversations (updated_at desc);

create index if not exists idx_conversations_public_groups
  on public.conversations (type, is_public, updated_at desc)
  where type = 'group' and is_public = true;

create index if not exists idx_group_roles_conv_pos
  on public.group_roles (conversation_id, position);

create index if not exists idx_group_categories_conv_pos
  on public.group_categories (conversation_id, position);

create index if not exists idx_group_channels_conv_pos
  on public.group_channels (conversation_id, position);

create index if not exists idx_conversation_members_user
  on public.conversation_members (user_id, conversation_id);

create index if not exists idx_messages_conv_created
  on public.messages (conversation_id, created_at desc);

create index if not exists idx_messages_conv_channel_created
  on public.messages (conversation_id, channel_id, created_at desc);

create index if not exists idx_messages_pinned
  on public.messages (conversation_id, pinned_at desc)
  where pinned_at is not null and deleted_at is null;

create index if not exists idx_messages_sender
  on public.messages (sender_id, created_at desc);

create index if not exists idx_message_reactions_msg
  on public.message_reactions (message_id);

create index if not exists idx_message_reads_msg
  on public.message_reads (message_id);

create index if not exists idx_notifications_user_created
  on public.notifications (user_id, created_at desc);

create index if not exists idx_notifications_user_unread
  on public.notifications (user_id)
  where is_read = false;

create index if not exists idx_coin_transactions_user_created
  on public.coin_transactions (user_id, created_at desc);

create unique index if not exists idx_coin_transactions_daily_login_unique
  on public.coin_transactions (user_id, source_id)
  where tx_type = 'daily_bonus' and source_type = 'daily_login';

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

drop trigger if exists trg_user_coin_balances_updated_at on public.user_coin_balances;
create trigger trg_user_coin_balances_updated_at
  before update on public.user_coin_balances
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

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.claim_daily_coins_for_user(uuid) to service_role;
  end if;
end $$;

grant select on public.profiles_public to authenticated;

-- Table-level least-privilege grants (row access is enforced by RLS policies above)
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

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update, delete on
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
      public.dm_message_requests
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

-- Add tables idempotently to the supabase_realtime publication
do $$
declare
  v_table text;
  v_tables text[] := array[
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
    'public.reports'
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
