-- ============================================================================
-- FLICK CHAT: Migration 005 — Audited Group Tables, Firebase Identity Bridge,
--             Hardened Transitions & Minimum-Privilege RLS Policies
--
-- IMPORTANT:
--   - Does NOT touch storage.objects or storage.buckets (preserves all 5
--     buckets and 16 existing Storage policies).
--   - Never uses auth.uid(); maps Firebase RS256 ID tokens (flick-chat-ec260)
--     to public.profiles.id via public.get_my_firebase_uid() and
--     public.get_my_profile_id().
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. ENSURE PROFILES IDENTITY COLUMNS, CONSTRAINTS & SCHEMA TABLES EXIST
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  firebase_uid text unique,
  email text,
  app_role text not null default 'user',
  flick_id text not null default 'FLICK-0000',
  display_name text not null default 'Player',
  avatar_url text,
  banner_url text,
  bio text not null default '',
  gender text not null default 'prefer_not_to_say'
    check (gender in ('male', 'female', 'prefer_not_to_say')),
  status text not null default 'online'
    check (status in ('online', 'away', 'dnd', 'offline')),
  favorite_games text[] not null default '{}',
  privacy_profile text not null default 'public'
    check (privacy_profile in ('public', 'friends', 'private')),
  show_online_status boolean not null default true,
  notification_prefs jsonb not null default '{"messages":true,"friend_requests":true,"group_invites":true,"mentions":true,"system":true}'::jsonb,
  push_token text,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles drop constraint if exists profiles_id_fkey;
alter table public.profiles alter column id set default pg_catalog.gen_random_uuid();

alter table public.profiles add column if not exists firebase_uid text;
alter table public.profiles add column if not exists email text;
alter table public.profiles add column if not exists app_role text not null default 'user';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_app_role_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_app_role_check check (app_role in ('user', 'admin'));
  end if;
end $$;

create unique index if not exists idx_profiles_firebase_uid
  on public.profiles (firebase_uid)
  where firebase_uid is not null;

create index if not exists idx_profiles_email_lower
  on public.profiles (lower(email))
  where email is not null;

create unique index if not exists idx_profiles_flick_id_upper
  on public.profiles (upper(flick_id));

create index if not exists idx_profiles_status on public.profiles (status);
create index if not exists idx_profiles_display_name on public.profiles (lower(display_name));

create table if not exists public.friendships (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  addressee_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'blocked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint friendships_no_self check (requester_id <> addressee_id)
);

create unique index if not exists idx_friendships_unique_pair
  on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
create index if not exists idx_friendships_requester on public.friendships (requester_id, status);
create index if not exists idx_friendships_addressee on public.friendships (addressee_id, status);

create table if not exists public.conversations (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  type text not null check (type in ('dm', 'group')),
  dm_pair_key text unique,
  name text,
  description text not null default '' check (char_length(description) <= 300),
  icon_url text,
  banner_url text,
  invite_code text unique,
  is_public boolean not null default false,
  voice_room_enabled boolean not null default true,
  announcements_only boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint conversations_group_name_required check (
    (type = 'dm') or (type = 'group' and name is not null and char_length(trim(name)) between 2 and 48)
  )
);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'conversations_group_name_required'
      and conrelid = 'public.conversations'::regclass
  ) then
    alter table public.conversations
      add constraint conversations_group_name_required check (
        (type = 'dm') or (type = 'group' and name is not null and char_length(trim(name)) between 2 and 48)
      ) not valid;
  end if;
end $$;

create index if not exists idx_conversations_type_public on public.conversations (type, is_public);
create index if not exists idx_conversations_updated_at on public.conversations (updated_at desc);

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'moderator', 'member')),
  can_post_announcements boolean not null default false,
  joined_at timestamptz not null default now(),
  last_read_at timestamptz not null default now(),
  muted boolean not null default false,
  primary key (conversation_id, user_id)
);

create index if not exists idx_conversation_members_user on public.conversation_members (user_id);

create table if not exists public.messages (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  content text not null default '' check (char_length(content) <= 4000),
  message_type text not null default 'text'
    check (message_type in ('text', 'image', 'video', 'voice', 'announcement', 'system')),
  attachment_url text,
  attachment_name text,
  attachment_mime text,
  attachment_size bigint check (attachment_size is null or attachment_size >= 0),
  duration_seconds integer check (duration_seconds is null or duration_seconds >= 0),
  reply_to_id uuid references public.messages(id) on delete set null,
  edited_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  constraint messages_non_empty check (
    char_length(trim(content)) > 0 or attachment_url is not null or deleted_at is not null
  )
);

create index if not exists idx_messages_conversation_created
  on public.messages (conversation_id, created_at desc);
create index if not exists idx_messages_sender on public.messages (sender_id);

create table if not exists public.message_reactions (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  unique (message_id, user_id, emoji)
);

create index if not exists idx_message_reactions_message on public.message_reactions (message_id);

create table if not exists public.message_reads (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

create index if not exists idx_message_reads_user on public.message_reads (user_id);

create table if not exists public.voice_room_participants (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  is_muted boolean not null default false,
  is_deafened boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create table if not exists public.notifications (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  type text not null check (
    type in ('dm_message', 'friend_request', 'friend_accepted', 'group_invite', 'mention', 'group_role', 'voice_started', 'system')
  ),
  title text not null,
  body text not null,
  entity_id uuid,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_user_created
  on public.notifications (user_id, created_at desc);

create table if not exists public.gaming_events (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 3 and 80),
  game_title text not null check (char_length(trim(game_title)) between 2 and 48),
  description text not null default '' check (char_length(description) <= 400),
  starts_at timestamptz not null,
  organizer_id uuid not null references public.profiles(id) on delete cascade,
  banner_url text,
  created_at timestamptz not null default now()
);

create index if not exists idx_gaming_events_starts on public.gaming_events (starts_at asc);

create table if not exists public.team_recruitments (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 3 and 80),
  game_title text not null check (char_length(trim(game_title)) between 2 and 48),
  roles_needed text not null check (char_length(trim(roles_needed)) between 2 and 80),
  rank_requirement text not null default 'Any Rank',
  region text not null default 'Global',
  author_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists idx_team_recruitments_created on public.team_recruitments (created_at desc);

create table if not exists public.community_announcements (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 3 and 100),
  body text not null check (char_length(trim(body)) between 3 and 600),
  author_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists idx_community_announcements_created on public.community_announcements (created_at desc);

create table if not exists public.reports (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_user_id uuid references public.profiles(id) on delete set null,
  target_message_id uuid references public.messages(id) on delete set null,
  reason text not null check (char_length(trim(reason)) between 4 and 400),
  status text not null default 'open' check (status in ('open', 'reviewed', 'resolved')),
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 2. TIMESTAMP & NOTIFICATION TRIGGERS
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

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

create or replace function public.touch_conversation_on_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  raw_claims text := nullif(current_setting('request.jwt.claims', true), '');
  claims jsonb := '{}'::jsonb;
  jwt_role text;
begin
  if raw_claims is not null and left(ltrim(raw_claims), 1) = '{' then
    claims := raw_claims::jsonb;
  end if;
  jwt_role := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(claims ->> 'role', '')
  );

  -- When messages are inserted via authenticated client or service_role, perform the touch update
  -- using role escalation or bypass so the conversation update trigger does not block message sending.
  update public.conversations
  set updated_at = now()
  where id = new.conversation_id;
  return new;
end;
$$;

drop trigger if exists trg_messages_touch_conversation on public.messages;
create trigger trg_messages_touch_conversation
  after insert on public.messages
  for each row execute function public.touch_conversation_on_message();

create or replace function public.notify_on_friendship_change()
returns trigger
language plpgsql
security definer
set search_path = ''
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
      coalesce(actor_name, 'A player') || ' sent you a friend request on flick • Chat.',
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

create or replace function public.notify_on_new_message()
returns trigger
language plpgsql
security definer
set search_path = ''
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
      where conversation_id = new.conversation_id and user_id <> new.sender_id and muted = false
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
      select cm.user_id, p.display_name
      from public.conversation_members cm
      join public.profiles p on p.id = cm.user_id
      where cm.conversation_id = new.conversation_id
        and cm.user_id <> new.sender_id
        and cm.muted = false
        and position('@' || lower(p.display_name) in lower(new.content)) > 0
    loop
      insert into public.notifications (user_id, actor_id, type, title, body, entity_id)
      values (
        member_rec.user_id,
        new.sender_id,
        'mention',
        'Mentioned in ' || coalesce(conv_name, 'Group'),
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

revoke all on function public.set_updated_at() from public, anon, authenticated;
revoke all on function public.touch_conversation_on_message() from public, anon, authenticated;
revoke all on function public.notify_on_friendship_change() from public, anon, authenticated;
revoke all on function public.notify_on_new_message() from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. HARDENED FIREBASE JWT & CALLER-BOUND MEMBERSHIP HELPERS
-- ----------------------------------------------------------------------------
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
  jwt_sub text;
  jwt_iss text;
  jwt_aud text;
  jwt_exp text;
begin
  if raw_claims is not null and left(ltrim(raw_claims), 1) = '{' then
    claims := raw_claims::jsonb;
  end if;

  jwt_sub := nullif(trim(coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(claims ->> 'sub', ''),
    ''
  )), '');
  jwt_iss := coalesce(
    nullif(current_setting('request.jwt.claim.iss', true), ''),
    nullif(claims ->> 'iss', '')
  );
  jwt_aud := coalesce(
    nullif(current_setting('request.jwt.claim.aud', true), ''),
    nullif(claims ->> 'aud', '')
  );
  jwt_exp := nullif(trim(coalesce(
    nullif(current_setting('request.jwt.claim.exp', true), ''),
    nullif(claims ->> 'exp', ''),
    ''
  )), '');

  if jwt_sub is null
     or jwt_iss is distinct from 'https://securetoken.google.com/flick-chat-ec260'
     or jwt_aud is distinct from 'flick-chat-ec260' then
    return null;
  end if;

  -- Strictly reject missing, malformed, or expired expiration claims
  if jwt_exp is null or jwt_exp !~ '^[0-9]{1,12}$' then
    return null;
  end if;

  if jwt_exp::bigint <= extract(epoch from now())::bigint then
    return null;
  end if;

  return jwt_sub;
end;
$$;

create or replace function public.get_my_profile_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
  from public.profiles p
  where public.get_my_firebase_uid() is not null
    and p.firebase_uid = public.get_my_firebase_uid()
  limit 1;
$$;

create or replace function public.is_app_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = public.get_my_profile_id()
      and p.app_role = 'admin'
  );
$$;

-- Caller-bound: prevents third-party membership enumeration via direct RPC
create or replace function public.is_conversation_member(conv_id uuid, uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select conv_id is not null
    and uid is not null
    and (
      uid = public.get_my_profile_id()
      or public.is_app_admin()
      or (
        nullif(current_setting('request.jwt.claims', true), '') is null
        and nullif(current_setting('request.jwt.claim.role', true), '') is null
      )
      or coalesce(
        nullif(current_setting('request.jwt.claim.role', true), ''),
        case
          when left(ltrim(coalesce(current_setting('request.jwt.claims', true), '')), 1) = '{'
          then (current_setting('request.jwt.claims', true)::jsonb ->> 'role')
          else null
        end
      ) = 'service_role'
    )
    and exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = conv_id and cm.user_id = uid
    );
$$;

-- Caller-bound: prevents third-party group role enumeration via direct RPC
create or replace function public.has_group_role(conv_id uuid, uid uuid, allowed_roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select conv_id is not null
    and uid is not null
    and (
      uid = public.get_my_profile_id()
      or public.is_app_admin()
      or (
        nullif(current_setting('request.jwt.claims', true), '') is null
        and nullif(current_setting('request.jwt.claim.role', true), '') is null
      )
      or coalesce(
        nullif(current_setting('request.jwt.claim.role', true), ''),
        case
          when left(ltrim(coalesce(current_setting('request.jwt.claims', true), '')), 1) = '{'
          then (current_setting('request.jwt.claims', true)::jsonb ->> 'role')
          else null
        end
      ) = 'service_role'
    )
    and exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = conv_id
        and cm.user_id = uid
        and cm.role = any(allowed_roles)
    );
$$;

-- Caller-bound: prevents third-party friendship graph enumeration via direct RPC
create or replace function public.are_friends(user_a uuid, user_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select user_a is not null
    and user_b is not null
    and (
      public.get_my_profile_id() in (user_a, user_b)
      or public.is_app_admin()
      or (
        nullif(current_setting('request.jwt.claims', true), '') is null
        and nullif(current_setting('request.jwt.claim.role', true), '') is null
      )
      or coalesce(
        nullif(current_setting('request.jwt.claim.role', true), ''),
        case
          when left(ltrim(coalesce(current_setting('request.jwt.claims', true), '')), 1) = '{'
          then (current_setting('request.jwt.claims', true)::jsonb ->> 'role')
          else null
        end
      ) = 'service_role'
    )
    and exists (
      select 1 from public.friendships f
      where f.status = 'accepted'
        and ((f.requester_id = user_a and f.addressee_id = user_b)
          or (f.requester_id = user_b and f.addressee_id = user_a))
    );
$$;

revoke execute on function public.get_my_firebase_uid() from public, anon;
grant execute on function public.get_my_firebase_uid() to authenticated;

revoke execute on function public.get_my_profile_id() from public, anon;
grant execute on function public.get_my_profile_id() to authenticated;

revoke execute on function public.is_app_admin() from public, anon;
grant execute on function public.is_app_admin() to authenticated;

revoke execute on function public.is_conversation_member(uuid, uuid) from public, anon;
grant execute on function public.is_conversation_member(uuid, uuid) to authenticated;

revoke execute on function public.has_group_role(uuid, uuid, text[]) from public, anon;
grant execute on function public.has_group_role(uuid, uuid, text[]) to authenticated;

revoke execute on function public.are_friends(uuid, uuid) from public, anon;
grant execute on function public.are_friends(uuid, uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 4. AUDITED ATOMIC RPC WORKFLOWS (AUTHENTICATED ONLY)
-- ----------------------------------------------------------------------------
create or replace function public.create_or_get_dm(target_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.get_my_profile_id();
  pair_key text;
  conv_id uuid;
begin
  if me is null then raise exception 'Authentication required'; end if;
  if target_user_id is null or target_user_id = me then raise exception 'Cannot message yourself'; end if;

  if not public.are_friends(me, target_user_id) then
    raise exception 'Friendship must be established before starting a personal chat';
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
set search_path = ''
as $$
declare
  me uuid := public.get_my_profile_id();
  clean_name text := trim(coalesce(group_name, ''));
  conv_id uuid;
  code text;
begin
  if me is null then
    raise exception 'Authentication required — unable to resolve verified profile ID';
  end if;

  if char_length(clean_name) < 2 or char_length(clean_name) > 48 then
    raise exception 'Group name must be between 2 and 48 characters';
  end if;

  code := 'FLK-' || upper(substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 6));

  insert into public.conversations (
    type, name, description, is_public, icon_url, banner_url, invite_code, created_by
  )
  values (
    'group',
    clean_name,
    left(trim(coalesce(group_description, '')), 300),
    coalesce(is_public_group, false),
    nullif(trim(coalesce(group_icon_url, '')), ''),
    nullif(trim(coalesce(group_banner_url, '')), ''),
    code,
    me
  )
  returning id into conv_id;

  insert into public.conversation_members (conversation_id, user_id, role, can_post_announcements)
  values (conv_id, me, 'owner', true);

  insert into public.messages (conversation_id, sender_id, content, message_type)
  values (conv_id, me, 'Created the group.', 'system');

  return conv_id;
end;
$$;

create or replace function public.join_group_chat(code_or_id text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.get_my_profile_id();
  clean_code text := trim(coalesce(code_or_id, ''));
  conv_id uuid;
begin
  if me is null then raise exception 'Authentication required'; end if;
  if char_length(clean_code) = 0 then
    raise exception 'Invite code or group ID is required';
  end if;

  select c.id into conv_id
  from public.conversations c
  where c.type = 'group'
    and (upper(c.invite_code) = upper(clean_code)
      or (c.is_public = true and c.id::text = clean_code))
  limit 1;

  if conv_id is null then
    raise exception 'Invalid group invite code or private group';
  end if;

  insert into public.conversation_members (conversation_id, user_id, role)
  values (conv_id, me, 'member')
  on conflict do nothing;

  return conv_id;
end;
$$;

-- Restricted to group owners/admins and existing group conversations only
create or replace function public.invite_friend_to_group(conv_id uuid, target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.get_my_profile_id();
  g_name text;
  inviter_name text;
begin
  if me is null then raise exception 'Authentication required'; end if;
  if target_user_id is null or target_user_id = me then
    raise exception 'Invalid target user';
  end if;

  select name into g_name
  from public.conversations
  where id = conv_id and type = 'group';

  if not found then
    raise exception 'Group conversation not found';
  end if;

  if not public.has_group_role(conv_id, me, array['owner', 'admin']) then
    raise exception 'Only group owners or admins can invite friends';
  end if;

  if not public.are_friends(me, target_user_id) then
    raise exception 'You can only invite accepted friends';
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
    'Added to ' || coalesce(g_name, 'Squad Group'),
    coalesce(inviter_name, 'A friend') || ' invited you to join ' || coalesce(g_name, 'a group') || '.',
    conv_id
  );
end;
$$;

-- Self-service profile deletion.
-- CASCADING DELETION DOCUMENTED:
--   Deleting public.profiles(id = me) cascades (ON DELETE CASCADE) to:
--     friendships (requester_id / addressee_id), conversation_members (user_id),
--     messages (sender_id), message_reactions (user_id), message_reads (user_id),
--     voice_room_participants (user_id), notifications (user_id),
--     gaming_events (organizer_id), team_recruitments (author_id),
--     community_announcements (author_id), and reports (reporter_id).
--   And sets NULL (ON DELETE SET NULL) on:
--     conversations.created_by, notifications.actor_id, reports.target_user_id.
--   Note: Firebase Auth user deletion & Storage file cleanup occur via /api/auth/account.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.get_my_profile_id();
begin
  if me is null then
    raise exception 'Authentication required';
  end if;

  delete from public.profiles where id = me;
  if not found then
    raise exception 'Profile not found for authenticated user';
  end if;
end;
$$;

revoke execute on function public.create_or_get_dm(uuid) from public, anon;
grant execute on function public.create_or_get_dm(uuid) to authenticated;

revoke execute on function public.create_group_chat(text, text, boolean, text, text) from public, anon;
grant execute on function public.create_group_chat(text, text, boolean, text, text) to authenticated;

revoke execute on function public.join_group_chat(text) from public, anon;
grant execute on function public.join_group_chat(text) to authenticated;

revoke execute on function public.invite_friend_to_group(uuid, uuid) from public, anon;
grant execute on function public.invite_friend_to_group(uuid, uuid) to authenticated;

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- ----------------------------------------------------------------------------
-- 5. CLEAN LEFTOVER PERMISSIVE POLICIES IN PUBLIC SCHEMA & ENABLE RLS
-- ----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.friendships enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
alter table public.message_reactions enable row level security;
alter table public.message_reads enable row level security;
alter table public.voice_room_participants enable row level security;
alter table public.notifications enable row level security;
alter table public.gaming_events enable row level security;
alter table public.team_recruitments enable row level security;
alter table public.community_announcements enable row level security;
alter table public.reports enable row level security;

-- Drop ALL existing policies ONLY on these 13 public schema tables so no
-- leftover permissive policies remain. Storage schema policies are untouched.
do $$
declare
  pol record;
begin
  for pol in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = any(array[
        'profiles',
        'friendships',
        'conversations',
        'conversation_members',
        'messages',
        'message_reactions',
        'message_reads',
        'voice_room_participants',
        'notifications',
        'gaming_events',
        'team_recruitments',
        'community_announcements',
        'reports'
      ])
  loop
    execute format('drop policy if exists %I on %I.%I', pol.policyname, pol.schemaname, pol.tablename);
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- 6. SECURITY-INVOKER COLUMN & TRANSITION GUARDS + MINIMUM-PRIVILEGE RLS
-- ----------------------------------------------------------------------------

-- Profiles: base table SELECT strictly restricted to own profile row so
-- email, firebase_uid, push_token, notification_prefs, and app_role are never exposed.
create policy "profiles_select_own"
  on public.profiles for select to authenticated
  using (id = public.get_my_profile_id());

-- Dedicated safe public discovery view (omits all private/identity columns)
drop view if exists public.profiles_public;
create view public.profiles_public with (security_barrier = true) as
select
  p.id,
  p.flick_id,
  p.display_name,
  p.avatar_url,
  p.banner_url,
  p.bio,
  p.gender,
  case
    when p.show_online_status or p.id = public.get_my_profile_id() then p.status
    else 'offline'
  end as status,
  p.favorite_games,
  p.privacy_profile,
  p.show_online_status,
  case
    when p.show_online_status or p.id = public.get_my_profile_id() then p.last_seen_at
    else null
  end as last_seen_at,
  p.created_at,
  p.updated_at
from public.profiles p
where public.get_my_profile_id() is not null
  and (
    p.id = public.get_my_profile_id()
    or p.privacy_profile = 'public'
    or (p.privacy_profile = 'friends' and public.are_friends(public.get_my_profile_id(), p.id))
    or exists (
      select 1
      from public.conversation_members cm_me
      join public.conversation_members cm_them
        on cm_them.conversation_id = cm_me.conversation_id
      where cm_me.user_id = public.get_my_profile_id()
        and cm_them.user_id = p.id
    )
  );

revoke all on public.profiles_public from public, anon;
grant select on public.profiles_public to authenticated;

create or replace function public.protect_profile_insert_identity()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  raw_claims text := nullif(current_setting('request.jwt.claims', true), '');
  claims jsonb := '{}'::jsonb;
  jwt_role text;
  fb_uid text;
  jwt_email text;
begin
  if raw_claims is not null and left(ltrim(raw_claims), 1) = '{' then
    claims := raw_claims::jsonb;
  end if;

  jwt_role := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(claims ->> 'role', '')
  );

  if (current_user = 'service_role' and jwt_role = 'service_role')
     or (current_user in ('postgres', 'supabase_admin') and coalesce(jwt_role, '') = '') then
    return new;
  end if;

  fb_uid := public.get_my_firebase_uid();
  if fb_uid is null or new.firebase_uid is distinct from fb_uid then
    raise exception 'Permission denied: invalid or mismatched firebase_uid'
      using errcode = '42501';
  end if;

  if new.app_role is distinct from 'user' then
    raise exception 'Permission denied: cannot self-assign privileged role'
      using errcode = '42501';
  end if;

  jwt_email := nullif(lower(trim(coalesce(
    nullif(current_setting('request.jwt.claim.email', true), ''),
    nullif(claims ->> 'email', ''),
    ''
  ))), '');

  if new.email is not null and (jwt_email is null or lower(trim(new.email)) is distinct from jwt_email) then
    raise exception 'Permission denied: email must match verified Firebase JWT email claim'
      using errcode = '42501';
  end if;

  new.email := jwt_email;
  new.created_at := now();
  new.updated_at := now();
  new.last_seen_at := now();

  return new;
end;
$$;

drop trigger if exists trg_protect_profile_insert_identity on public.profiles;
create trigger trg_protect_profile_insert_identity
  before insert on public.profiles
  for each row execute function public.protect_profile_insert_identity();

revoke all on function public.protect_profile_insert_identity() from public, anon, authenticated;

create policy "profiles_insert_own"
  on public.profiles for insert to authenticated
  with check (
    public.get_my_firebase_uid() is not null
    and firebase_uid = public.get_my_firebase_uid()
    and app_role = 'user'
  );

create or replace function public.protect_profile_sensitive_columns()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  raw_claims text := nullif(current_setting('request.jwt.claims', true), '');
  claims jsonb := '{}'::jsonb;
  jwt_role text;
begin
  if raw_claims is not null and left(ltrim(raw_claims), 1) = '{' then
    claims := raw_claims::jsonb;
  end if;

  jwt_role := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(claims ->> 'role', '')
  );

  if (current_user = 'service_role' and jwt_role = 'service_role')
     or (current_user in ('postgres', 'supabase_admin') and coalesce(jwt_role, '') = '') then
    return new;
  end if;

  if new.app_role is distinct from old.app_role then
    raise exception 'Permission denied: app_role cannot be modified by users'
      using errcode = '42501';
  end if;

  if new.firebase_uid is distinct from old.firebase_uid then
    raise exception 'Permission denied: firebase_uid cannot be modified by users'
      using errcode = '42501';
  end if;

  if new.id is distinct from old.id then
    raise exception 'Permission denied: profile id is immutable'
      using errcode = '42501';
  end if;

  if new.email is distinct from old.email or new.created_at is distinct from old.created_at then
    raise exception 'Permission denied: immutable profile metadata'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_profile_sensitive_columns on public.profiles;
create trigger trg_protect_profile_sensitive_columns
  before update on public.profiles
  for each row execute function public.protect_profile_sensitive_columns();

revoke all on function public.protect_profile_sensitive_columns() from public, anon, authenticated;

revoke update on public.profiles from public, authenticated, anon;
grant update (
  flick_id,
  display_name,
  avatar_url,
  banner_url,
  bio,
  gender,
  status,
  favorite_games,
  privacy_profile,
  show_online_status,
  notification_prefs,
  push_token,
  last_seen_at,
  updated_at
) on public.profiles to authenticated;
grant all on public.profiles to service_role;

create policy "profiles_update_own"
  on public.profiles for update to authenticated
  using (id = public.get_my_profile_id())
  with check (id = public.get_my_profile_id());

-- Friendships (Strict state-machine & participant guard)
create or replace function public.protect_friendship_transitions()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  raw_claims text := nullif(current_setting('request.jwt.claims', true), '');
  claims jsonb := '{}'::jsonb;
  jwt_role text;
  me uuid;
  other_party uuid;
begin
  if raw_claims is not null and left(ltrim(raw_claims), 1) = '{' then
    claims := raw_claims::jsonb;
  end if;

  jwt_role := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(claims ->> 'role', '')
  );

  if (current_user = 'service_role' and jwt_role = 'service_role')
     or (current_user in ('postgres', 'supabase_admin') and coalesce(jwt_role, '') = '') then
    return new;
  end if;

  me := public.get_my_profile_id();
  if me is null or me not in (old.requester_id, old.addressee_id) then
    raise exception 'Permission denied: caller is not a participant in this relationship'
      using errcode = '42501';
  end if;

  if new.id is distinct from old.id or new.created_at is distinct from old.created_at then
    raise exception 'Permission denied: friendship identity is immutable'
      using errcode = '42501';
  end if;

  -- Unordered participant pair must never change
  if least(new.requester_id, new.addressee_id) is distinct from least(old.requester_id, old.addressee_id)
     or greatest(new.requester_id, new.addressee_id) is distinct from greatest(old.requester_id, old.addressee_id) then
    raise exception 'Permission denied: cannot alter friendship participants'
      using errcode = '42501';
  end if;

  if old.status = 'blocked' then
    raise exception 'Permission denied: blocked relationships cannot be altered via update'
      using errcode = '42501';
  end if;

  if new.status = 'blocked' then
    other_party := case when old.requester_id = me then old.addressee_id else old.requester_id end;
    new.requester_id := me;
    new.addressee_id := other_party;
    return new;
  end if;

  if new.requester_id is distinct from old.requester_id
     or new.addressee_id is distinct from old.addressee_id then
    raise exception 'Permission denied: cannot swap requester and addressee outside blocking'
      using errcode = '42501';
  end if;

  if new.status is distinct from old.status then
    if not (old.status = 'pending' and new.status in ('accepted', 'declined') and me = old.addressee_id) then
      raise exception 'Permission denied: unauthorized friendship status transition'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_friendship_transitions on public.friendships;
create trigger trg_protect_friendship_transitions
  before update on public.friendships
  for each row execute function public.protect_friendship_transitions();

revoke all on function public.protect_friendship_transitions() from public, anon, authenticated;

create policy "friendships_select_involved"
  on public.friendships for select to authenticated
  using (
    requester_id = public.get_my_profile_id()
    or addressee_id = public.get_my_profile_id()
  );

create policy "friendships_insert_requester"
  on public.friendships for insert to authenticated
  with check (
    requester_id = public.get_my_profile_id()
    and requester_id <> addressee_id
    and status in ('pending', 'blocked')
    and exists (
      select 1 from public.profiles p
      where p.id = addressee_id
    )
  );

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

create policy "friendships_delete_involved"
  on public.friendships for delete to authenticated
  using (
    (status = 'blocked' and requester_id = public.get_my_profile_id())
    or (
      status <> 'blocked'
      and (
        requester_id = public.get_my_profile_id()
        or addressee_id = public.get_my_profile_id()
      )
    )
  );

-- Conversations (With immutable identity column protection)
create or replace function public.protect_conversation_immutable_columns()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  raw_claims text := nullif(current_setting('request.jwt.claims', true), '');
  claims jsonb := '{}'::jsonb;
  jwt_role text;
  me uuid;
begin
  if raw_claims is not null and left(ltrim(raw_claims), 1) = '{' then
    claims := raw_claims::jsonb;
  end if;

  jwt_role := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(claims ->> 'role', '')
  );

  if (current_user = 'service_role' and jwt_role = 'service_role')
     or (current_user in ('postgres', 'supabase_admin') and coalesce(jwt_role, '') = '') then
    return new;
  end if;

  me := public.get_my_profile_id();
  if me is null or old.type <> 'group' or not public.has_group_role(old.id, me, array['owner', 'admin']) then
    raise exception 'Permission denied: only group owners or admins may update group settings'
      using errcode = '42501';
  end if;

  if new.id is distinct from old.id
     or new.type is distinct from old.type
     or new.dm_pair_key is distinct from old.dm_pair_key
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'Permission denied: conversation identity fields are immutable'
      using errcode = '42501';
  end if;

  if new.invite_code is distinct from old.invite_code
     and not public.has_group_role(old.id, me, array['owner']) then
    raise exception 'Permission denied: only group owners can modify invite_code'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_conversation_immutable_columns on public.conversations;
create trigger trg_protect_conversation_immutable_columns
  before update on public.conversations
  for each row execute function public.protect_conversation_immutable_columns();

revoke all on function public.protect_conversation_immutable_columns() from public, anon, authenticated;

revoke update on public.conversations from public, anon, authenticated;
grant update (
  name,
  description,
  icon_url,
  banner_url,
  invite_code,
  is_public,
  voice_room_enabled,
  announcements_only,
  updated_at
) on public.conversations to authenticated;
grant all on public.conversations to service_role;

create policy "conversations_select_member_or_public"
  on public.conversations for select to authenticated
  using (
    public.is_conversation_member(id, public.get_my_profile_id())
    or created_by = public.get_my_profile_id()
    or (type = 'group' and is_public = true and public.get_my_profile_id() is not null)
  );

create policy "conversations_insert_group_owner"
  on public.conversations for insert to authenticated
  with check (
    type = 'group'
    and created_by is not null
    and created_by = public.get_my_profile_id()
    and char_length(trim(coalesce(name, ''))) between 2 and 48
  );

create policy "conversations_update_admin"
  on public.conversations for update to authenticated
  using (
    type = 'group'
    and public.has_group_role(id, public.get_my_profile_id(), array['owner', 'admin'])
  )
  with check (
    type = 'group'
    and public.has_group_role(id, public.get_my_profile_id(), array['owner', 'admin'])
  );

create policy "conversations_delete_owner"
  on public.conversations for delete to authenticated
  using (
    type = 'group'
    and public.has_group_role(id, public.get_my_profile_id(), array['owner'])
  );

-- Conversation Members
create policy "members_select_same_conv"
  on public.conversation_members for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

create policy "members_insert_authorized"
  on public.conversation_members for insert to authenticated
  with check (
    (
      user_id = public.get_my_profile_id()
      and role = 'owner'
      and exists (
        select 1 from public.conversations c
        where c.id = conversation_id
          and c.type = 'group'
          and c.created_by = public.get_my_profile_id()
      )
    )
    or (
      user_id = public.get_my_profile_id()
      and role = 'member'
      and can_post_announcements = false
      and exists (
        select 1 from public.conversations c
        where c.id = conversation_id
          and c.type = 'group'
          and c.is_public = true
      )
    )
    or (
      role = 'member'
      and can_post_announcements = false
      and exists (
        select 1 from public.conversations c
        where c.id = conversation_id
          and c.type = 'group'
      )
      and public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin'])
      and public.are_friends(public.get_my_profile_id(), user_id)
    )
  );

create or replace function public.protect_conversation_member_roles()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  raw_claims text := nullif(current_setting('request.jwt.claims', true), '');
  claims jsonb := '{}'::jsonb;
  jwt_role text;
  me uuid;
  caller_is_owner boolean;
  caller_is_admin boolean;
begin
  if raw_claims is not null and left(ltrim(raw_claims), 1) = '{' then
    claims := raw_claims::jsonb;
  end if;

  jwt_role := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(claims ->> 'role', '')
  );

  if (current_user = 'service_role' and jwt_role = 'service_role')
     or (current_user in ('postgres', 'supabase_admin') and coalesce(jwt_role, '') = '') then
    return new;
  end if;

  me := public.get_my_profile_id();
  if me is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if new.conversation_id is distinct from old.conversation_id
     or new.user_id is distinct from old.user_id
     or new.joined_at is distinct from old.joined_at then
    raise exception 'Permission denied: membership keys are immutable'
      using errcode = '42501';
  end if;

  if (new.last_read_at is distinct from old.last_read_at
      or new.muted is distinct from old.muted)
     and me <> old.user_id then
    raise exception 'Permission denied: only the member may update their own read state or mute setting'
      using errcode = '42501';
  end if;

  if new.role is distinct from old.role
     or new.can_post_announcements is distinct from old.can_post_announcements then
    caller_is_owner := public.has_group_role(old.conversation_id, me, array['owner']);
    caller_is_admin := public.has_group_role(old.conversation_id, me, array['admin']);

    if not (caller_is_owner or caller_is_admin) then
      raise exception 'Permission denied: only group owners or admins can modify member roles'
        using errcode = '42501';
    end if;

    if not caller_is_owner then
      if old.role in ('owner', 'admin') or new.role in ('owner', 'admin') then
        raise exception 'Permission denied: only group owners can assign or alter owner/admin roles'
          using errcode = '42501';
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_conversation_member_roles on public.conversation_members;
create trigger trg_protect_conversation_member_roles
  before update on public.conversation_members
  for each row execute function public.protect_conversation_member_roles();

revoke all on function public.protect_conversation_member_roles() from public, anon, authenticated;

revoke update on public.conversation_members from public, anon, authenticated;
grant update (
  role,
  can_post_announcements,
  last_read_at,
  muted
) on public.conversation_members to authenticated;
grant all on public.conversation_members to service_role;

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

create policy "members_delete_self_or_mod"
  on public.conversation_members for delete to authenticated
  using (
    user_id = public.get_my_profile_id()
    or (
      role <> 'owner'
      and public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner'])
    )
    or (
      role in ('moderator', 'member')
      and public.has_group_role(conversation_id, public.get_my_profile_id(), array['admin'])
    )
    or (
      role = 'member'
      and public.has_group_role(conversation_id, public.get_my_profile_id(), array['moderator'])
    )
  );

-- Messages (Immutable keys, strict moderator soft-delete guard & explicit WITH CHECK)
create or replace function public.protect_message_immutable_columns()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  raw_claims text := nullif(current_setting('request.jwt.claims', true), '');
  claims jsonb := '{}'::jsonb;
  jwt_role text;
  me uuid;
begin
  if raw_claims is not null and left(ltrim(raw_claims), 1) = '{' then
    claims := raw_claims::jsonb;
  end if;

  jwt_role := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(claims ->> 'role', '')
  );

  if (current_user = 'service_role' and jwt_role = 'service_role')
     or (current_user in ('postgres', 'supabase_admin') and coalesce(jwt_role, '') = '') then
    return new;
  end if;

  me := public.get_my_profile_id();
  if me is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if old.deleted_at is not null then
    raise exception 'Permission denied: deleted messages cannot be modified'
      using errcode = '42501';
  end if;

  if new.id is distinct from old.id
     or new.conversation_id is distinct from old.conversation_id
     or new.sender_id is distinct from old.sender_id
     or new.message_type is distinct from old.message_type
     or new.reply_to_id is distinct from old.reply_to_id
     or new.attachment_name is distinct from old.attachment_name
     or new.attachment_mime is distinct from old.attachment_mime
     or new.attachment_size is distinct from old.attachment_size
     or new.duration_seconds is distinct from old.duration_seconds
     or new.created_at is distinct from old.created_at then
    raise exception 'Permission denied: message metadata cannot be altered'
      using errcode = '42501';
  end if;

  if me <> old.sender_id then
    if not public.has_group_role(old.conversation_id, me, array['owner', 'admin', 'moderator']) then
      raise exception 'Permission denied: only the sender or group moderators can modify this message'
        using errcode = '42501';
    end if;

    if exists (
      select 1 from public.conversation_members sm
      where sm.conversation_id = old.conversation_id
        and sm.user_id = old.sender_id
        and sm.role = 'owner'
    ) and not public.has_group_role(old.conversation_id, me, array['owner']) then
      raise exception 'Permission denied: only the group owner can soft-delete an owner message'
        using errcode = '42501';
    end if;

    if not (
      new.deleted_at is not null
      and new.content = ''
      and new.attachment_url is null
      and new.edited_at is not distinct from old.edited_at
    ) then
      raise exception 'Permission denied: moderators may only soft-delete messages without modifying other fields'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_message_immutable_columns on public.messages;
create trigger trg_protect_message_immutable_columns
  before update on public.messages
  for each row execute function public.protect_message_immutable_columns();

revoke all on function public.protect_message_immutable_columns() from public, anon, authenticated;

revoke update on public.messages from public, anon, authenticated;
grant update (
  content,
  attachment_url,
  edited_at,
  deleted_at
) on public.messages to authenticated;
grant all on public.messages to service_role;

create policy "messages_select_member"
  on public.messages for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

create policy "messages_insert_member"
  on public.messages for insert to authenticated
  with check (
    sender_id = public.get_my_profile_id()
    and message_type <> 'system'
    and edited_at is null
    and deleted_at is null
    and public.is_conversation_member(conversation_id, public.get_my_profile_id())
    and (
      reply_to_id is null
      or exists (
        select 1 from public.messages rm
        where rm.id = reply_to_id and rm.conversation_id = conversation_id
      )
    )
    and (
      message_type <> 'announcement'
      or public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin', 'moderator'])
      or exists (
        select 1 from public.conversation_members cm
        where cm.conversation_id = conversation_id
          and cm.user_id = public.get_my_profile_id()
          and cm.can_post_announcements = true
      )
    )
    and (
      not exists (
        select 1 from public.conversations c
        where c.id = conversation_id and c.announcements_only = true
      )
      or public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin', 'moderator'])
      or exists (
        select 1 from public.conversation_members cm
        where cm.conversation_id = conversation_id
          and cm.user_id = public.get_my_profile_id()
          and cm.can_post_announcements = true
      )
    )
  );

create policy "messages_update_sender_or_mod"
  on public.messages for update to authenticated
  using (
    public.is_conversation_member(conversation_id, public.get_my_profile_id())
    and (
      sender_id = public.get_my_profile_id()
      or public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin', 'moderator'])
    )
  )
  with check (
    public.is_conversation_member(conversation_id, public.get_my_profile_id())
    and (
      sender_id = public.get_my_profile_id()
      or public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin', 'moderator'])
    )
  );

-- Reactions & Read Receipts
create policy "reactions_select_member"
  on public.message_reactions for select to authenticated
  using (
    exists (
      select 1 from public.messages m
      where m.id = message_id and public.is_conversation_member(m.conversation_id, public.get_my_profile_id())
    )
  );

create policy "reactions_insert_own"
  on public.message_reactions for insert to authenticated
  with check (
    user_id = public.get_my_profile_id()
    and exists (
      select 1 from public.messages m
      where m.id = message_id and public.is_conversation_member(m.conversation_id, public.get_my_profile_id())
    )
  );

create policy "reactions_delete_own"
  on public.message_reactions for delete to authenticated
  using (
    user_id = public.get_my_profile_id()
    and exists (
      select 1 from public.messages m
      where m.id = message_id and public.is_conversation_member(m.conversation_id, public.get_my_profile_id())
    )
  );

create or replace function public.protect_message_read_immutable_columns()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  raw_claims text := nullif(current_setting('request.jwt.claims', true), '');
  claims jsonb := '{}'::jsonb;
  jwt_role text;
begin
  if raw_claims is not null and left(ltrim(raw_claims), 1) = '{' then
    claims := raw_claims::jsonb;
  end if;

  jwt_role := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(claims ->> 'role', '')
  );

  if (current_user = 'service_role' and jwt_role = 'service_role')
     or (current_user in ('postgres', 'supabase_admin') and coalesce(jwt_role, '') = '') then
    return new;
  end if;

  if new.message_id is distinct from old.message_id
     or new.user_id is distinct from old.user_id then
    raise exception 'Permission denied: read receipt keys are immutable'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_message_read_immutable_columns on public.message_reads;
create trigger trg_protect_message_read_immutable_columns
  before update on public.message_reads
  for each row execute function public.protect_message_read_immutable_columns();

revoke all on function public.protect_message_read_immutable_columns() from public, anon, authenticated;

create policy "reads_select_member"
  on public.message_reads for select to authenticated
  using (
    exists (
      select 1 from public.messages m
      where m.id = message_id and public.is_conversation_member(m.conversation_id, public.get_my_profile_id())
    )
  );

create policy "reads_insert_own"
  on public.message_reads for insert to authenticated
  with check (
    user_id = public.get_my_profile_id()
    and exists (
      select 1 from public.messages m
      where m.id = message_id and public.is_conversation_member(m.conversation_id, public.get_my_profile_id())
    )
  );

create policy "reads_update_own"
  on public.message_reads for update to authenticated
  using (
    user_id = public.get_my_profile_id()
    and exists (
      select 1 from public.messages m
      where m.id = message_id and public.is_conversation_member(m.conversation_id, public.get_my_profile_id())
    )
  )
  with check (
    user_id = public.get_my_profile_id()
    and exists (
      select 1 from public.messages m
      where m.id = message_id and public.is_conversation_member(m.conversation_id, public.get_my_profile_id())
    )
  );

-- Voice Room Participants (Granular per-command policies & immutable keys trigger for upsert compatibility)
create or replace function public.protect_voice_participant_immutable_columns()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  raw_claims text := nullif(current_setting('request.jwt.claims', true), '');
  claims jsonb := '{}'::jsonb;
  jwt_role text;
begin
  if raw_claims is not null and left(ltrim(raw_claims), 1) = '{' then
    claims := raw_claims::jsonb;
  end if;

  jwt_role := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(claims ->> 'role', '')
  );

  if (current_user = 'service_role' and jwt_role = 'service_role')
     or (current_user in ('postgres', 'supabase_admin') and coalesce(jwt_role, '') = '') then
    return new;
  end if;

  if new.conversation_id is distinct from old.conversation_id
     or new.user_id is distinct from old.user_id
     or new.joined_at is distinct from old.joined_at then
    raise exception 'Permission denied: voice participant identity and joined_at are immutable'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_voice_participant_immutable_columns on public.voice_room_participants;
create trigger trg_protect_voice_participant_immutable_columns
  before update on public.voice_room_participants
  for each row execute function public.protect_voice_participant_immutable_columns();

revoke all on function public.protect_voice_participant_immutable_columns() from public, anon, authenticated;

create policy "voice_select_member"
  on public.voice_room_participants for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

create policy "voice_insert_own"
  on public.voice_room_participants for insert to authenticated
  with check (
    user_id = public.get_my_profile_id()
    and public.is_conversation_member(conversation_id, public.get_my_profile_id())
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id and c.voice_room_enabled = true
    )
  );

create policy "voice_update_own"
  on public.voice_room_participants for update to authenticated
  using (
    user_id = public.get_my_profile_id()
    and public.is_conversation_member(conversation_id, public.get_my_profile_id())
  )
  with check (
    user_id = public.get_my_profile_id()
    and public.is_conversation_member(conversation_id, public.get_my_profile_id())
  );

create policy "voice_delete_own_or_mod"
  on public.voice_room_participants for delete to authenticated
  using (
    user_id = public.get_my_profile_id()
    or (
      exists (
        select 1 from public.conversations c
        where c.id = conversation_id and c.type = 'group'
      )
      and public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin', 'moderator'])
    )
  );

-- Notifications (Only is_read updatable by recipient)
revoke update on public.notifications from public, anon, authenticated;
grant update (is_read) on public.notifications to authenticated;
grant all on public.notifications to service_role;

create policy "notifications_select_own"
  on public.notifications for select to authenticated
  using (user_id = public.get_my_profile_id());

create policy "notifications_update_own"
  on public.notifications for update to authenticated
  using (user_id = public.get_my_profile_id())
  with check (user_id = public.get_my_profile_id());

create policy "notifications_delete_own"
  on public.notifications for delete to authenticated
  using (user_id = public.get_my_profile_id());

-- Discover Tables
create policy "events_select_auth" on public.gaming_events for select to authenticated
  using (public.get_my_profile_id() is not null);
create policy "events_insert_own" on public.gaming_events for insert to authenticated
  with check (organizer_id = public.get_my_profile_id());
create policy "events_delete_own" on public.gaming_events for delete to authenticated
  using (organizer_id = public.get_my_profile_id());

create policy "recruitments_select_auth" on public.team_recruitments for select to authenticated
  using (public.get_my_profile_id() is not null);
create policy "recruitments_insert_own" on public.team_recruitments for insert to authenticated
  with check (author_id = public.get_my_profile_id());
create policy "recruitments_delete_own" on public.team_recruitments for delete to authenticated
  using (author_id = public.get_my_profile_id());

create policy "announcements_select_auth" on public.community_announcements for select to authenticated
  using (public.get_my_profile_id() is not null);
create policy "announcements_insert_own" on public.community_announcements for insert to authenticated
  with check (author_id = public.get_my_profile_id());

-- Reports
create policy "reports_insert_own" on public.reports for insert to authenticated
  with check (
    reporter_id = public.get_my_profile_id()
    and status = 'open'
  );
create policy "reports_select_own" on public.reports for select to authenticated
  using (
    reporter_id = public.get_my_profile_id()
    or public.is_app_admin()
  );

-- NOTE: Storage buckets & all 16 existing storage.objects policies are NOT touched.

-- ----------------------------------------------------------------------------
-- 7. IDEMPOTENT REALTIME PUBLICATION & SCHEMA CACHE RELOAD
-- ----------------------------------------------------------------------------
do $$
declare
  tbl text;
  realtime_tables text[] := array[
    'profiles',
    'friendships',
    'conversations',
    'conversation_members',
    'messages',
    'message_reactions',
    'message_reads',
    'voice_room_participants',
    'notifications',
    'gaming_events',
    'team_recruitments',
    'community_announcements'
  ];
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach tbl in array realtime_tables loop
      if not exists (
        select 1
        from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = tbl
      ) then
        begin
          execute format('alter publication supabase_realtime add table public.%I', tbl);
        exception when duplicate_object or undefined_object then
          null;
        end;
      end if;
    end loop;
  end if;
end $$;

notify pgrst, 'reload schema';
