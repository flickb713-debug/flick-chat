-- ============================================================================
-- FLICK CHAT (flick • Chat): Complete Production PostgreSQL Schema & RLS
-- Covers: Profiles, OAuth Sync, Friendships, DMs, Groups, Voice Notes,
--         Discover (Events, Recruitment, Announcements), Notifications,
--         Reports, Account Deletion RPC, Realtime & Storage Buckets.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. PROFILES & USER SETTINGS
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  flick_id text not null,
  display_name text not null check (char_length(display_name) between 2 and 32),
  avatar_url text,
  banner_url text,
  bio text not null default '' check (char_length(bio) <= 240),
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
  updated_at timestamptz not null default now(),
  constraint profiles_flick_id_format check (flick_id ~ '^FLICK-[A-Z0-9]{4,12}$')
);

create unique index if not exists idx_profiles_flick_id_upper
  on public.profiles (upper(flick_id));

create index if not exists idx_profiles_status on public.profiles (status);
create index if not exists idx_profiles_display_name on public.profiles (lower(display_name));

-- ----------------------------------------------------------------------------
-- 2. FRIENDSHIPS & BLOCKING
-- ----------------------------------------------------------------------------
create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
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

-- ----------------------------------------------------------------------------
-- 3. CONVERSATIONS (Personal Chats & Squad Groups)
-- ----------------------------------------------------------------------------
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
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

create index if not exists idx_conversations_type_public on public.conversations (type, is_public);
create index if not exists idx_conversations_updated_at on public.conversations (updated_at desc);

-- ----------------------------------------------------------------------------
-- 4. CONVERSATION MEMBERS & GROUP PERMISSIONS
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- 5. MESSAGES (Text, Image, Video, Voice Notes, Announcements, System)
-- ----------------------------------------------------------------------------
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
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

-- ----------------------------------------------------------------------------
-- 6. REACTIONS, READ RECEIPTS & VOICE ROOM PARTICIPANTS
-- ----------------------------------------------------------------------------
create table if not exists public.message_reactions (
  id uuid primary key default gen_random_uuid(),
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

-- ----------------------------------------------------------------------------
-- 7. NOTIFICATIONS (With Categorization)
-- ----------------------------------------------------------------------------
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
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

-- ----------------------------------------------------------------------------
-- 8. DISCOVER (Gaming Events, Team Recruitment, Community Announcements)
-- ----------------------------------------------------------------------------
create table if not exists public.gaming_events (
  id uuid primary key default gen_random_uuid(),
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
  id uuid primary key default gen_random_uuid(),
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
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 3 and 100),
  body text not null check (char_length(trim(body)) between 3 and 600),
  author_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists idx_community_announcements_created on public.community_announcements (created_at desc);

-- ----------------------------------------------------------------------------
-- 9. MODERATION REPORTS
-- ----------------------------------------------------------------------------
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_user_id uuid references public.profiles(id) on delete set null,
  target_message_id uuid references public.messages(id) on delete set null,
  reason text not null check (char_length(trim(reason)) between 4 and 400),
  status text not null default 'open' check (status in ('open', 'reviewed', 'resolved')),
  created_at timestamptz not null default now()
);

-- ============================================================================
-- FUNCTIONS & TRIGGERS
-- ============================================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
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
set search_path = public
as $$
begin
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
      and ((f.requester_id = user_a and f.addressee_id = user_b)
        or (f.requester_id = user_b and f.addressee_id = user_a))
  );
$$;

create or replace function public.generate_flick_id()
returns text
language plpgsql
as $$
declare
  candidate text;
  chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  i int;
begin
  loop
    candidate := 'FLICK-';
    for i in 1..6 loop
      candidate := candidate || substr(chars, floor(random() * length(chars) + 1)::int, 1);
    end loop;
    exit when not exists (select 1 from public.profiles where upper(flick_id) = upper(candidate));
  end loop;
  return candidate;
end;
$$;

-- Handle legacy auth.users sync if used alongside 002_firebase_auth_bridge.sql
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_flick_id text;
  final_flick_id text;
  requested_name text;
  oauth_avatar text;
  user_gender text;
begin
  requested_flick_id := upper(coalesce(new.raw_user_meta_data->>'flick_id', ''));
  if requested_flick_id ~ '^FLICK-[A-Z0-9]{4,12}$' and not exists (
    select 1 from public.profiles where upper(flick_id) = requested_flick_id
  ) then
    final_flick_id := requested_flick_id;
  else
    final_flick_id := public.generate_flick_id();
  end if;

  requested_name := coalesce(
    nullif(trim(new.raw_user_meta_data->>'display_name'), ''),
    nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
    nullif(trim(new.raw_user_meta_data->>'name'), ''),
    nullif(trim(new.raw_user_meta_data->>'user_name'), ''),
    split_part(coalesce(new.email, 'Player'), '@', 1)
  );

  oauth_avatar := coalesce(
    nullif(trim(new.raw_user_meta_data->>'avatar_url'), ''),
    nullif(trim(new.raw_user_meta_data->>'picture'), '')
  );

  user_gender := coalesce(new.raw_user_meta_data->>'gender', 'prefer_not_to_say');
  if user_gender not in ('male', 'female', 'prefer_not_to_say') then
    user_gender := 'prefer_not_to_say';
  end if;

  insert into public.profiles (id, flick_id, display_name, avatar_url, gender, status)
  values (new.id, final_flick_id, left(requested_name, 32), oauth_avatar, user_gender, 'online')
  on conflict (id) do update
    set avatar_url = coalesce(public.profiles.avatar_url, excluded.avatar_url),
        display_name = coalesce(nullif(public.profiles.display_name, ''), excluded.display_name);

  insert into public.notifications (user_id, type, title, body)
  values (
    new.id,
    'system',
    'Welcome to flick • Chat',
    'Your unique FLICK ID is ' || final_flick_id || '. Share it to connect with friends.'
  );

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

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

-- Notify DM peers & @mentioned group members on new messages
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

-- ============================================================================
-- ATOMIC RPC WORKFLOWS
-- ============================================================================

create or replace function public.create_or_get_dm(target_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  pair_key text;
  conv_id uuid;
begin
  if me is null then raise exception 'Authentication required'; end if;
  if target_user_id = me then raise exception 'Cannot message yourself'; end if;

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
set search_path = public
as $$
declare
  me uuid := auth.uid();
  conv_id uuid;
  code text;
begin
  if me is null then raise exception 'Authentication required'; end if;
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

  insert into public.messages (conversation_id, sender_id, content, message_type)
  values (conv_id, me, 'Created the group.', 'system');

  return conv_id;
end;
$$;

create or replace function public.join_group_chat(code_or_id text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  conv_id uuid;
begin
  if me is null then raise exception 'Authentication required'; end if;

  select c.id into conv_id
  from public.conversations c
  where c.type = 'group'
    and (upper(c.invite_code) = upper(trim(code_or_id))
      or (c.is_public = true and c.id::text = trim(code_or_id)))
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

create or replace function public.invite_friend_to_group(conv_id uuid, target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  g_name text;
  inviter_name text;
begin
  if me is null then raise exception 'Authentication required'; end if;
  if not public.is_conversation_member(conv_id, me) then
    raise exception 'Only group members can invite friends';
  end if;
  if not public.are_friends(me, target_user_id) then
    raise exception 'You can only invite accepted friends';
  end if;

  select name into g_name from public.conversations where id = conv_id and type = 'group';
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

-- Self-service authenticated account deletion
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'Authentication required'; end if;
  delete from auth.users where id = me;
end;
$$;

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================================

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

-- Profiles: respects privacy_profile ('public', 'friends', 'private')
drop policy if exists "profiles_select_authenticated" on public.profiles;
drop policy if exists "profiles_select_privacy" on public.profiles;
create policy "profiles_select_privacy"
  on public.profiles for select to authenticated
  using (
    auth.uid() = id
    or privacy_profile = 'public'
    or (privacy_profile = 'friends' and public.are_friends(auth.uid(), id))
  );

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert to authenticated
  with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Friendships
drop policy if exists "friendships_select_involved" on public.friendships;
create policy "friendships_select_involved"
  on public.friendships for select to authenticated
  using (auth.uid() = requester_id or auth.uid() = addressee_id);

drop policy if exists "friendships_insert_requester" on public.friendships;
create policy "friendships_insert_requester"
  on public.friendships for insert to authenticated
  with check (auth.uid() = requester_id and status in ('pending', 'blocked'));

drop policy if exists "friendships_update_involved" on public.friendships;
create policy "friendships_update_involved"
  on public.friendships for update to authenticated
  using (auth.uid() = requester_id or auth.uid() = addressee_id)
  with check (auth.uid() = requester_id or auth.uid() = addressee_id);

drop policy if exists "friendships_delete_involved" on public.friendships;
create policy "friendships_delete_involved"
  on public.friendships for delete to authenticated
  using (auth.uid() = requester_id or auth.uid() = addressee_id);

-- Conversations
drop policy if exists "conversations_select_member_or_public" on public.conversations;
create policy "conversations_select_member_or_public"
  on public.conversations for select to authenticated
  using (public.is_conversation_member(id, auth.uid()) or (type = 'group' and is_public = true));

drop policy if exists "conversations_update_admin" on public.conversations;
create policy "conversations_update_admin"
  on public.conversations for update to authenticated
  using (public.has_group_role(id, auth.uid(), array['owner', 'admin']))
  with check (public.has_group_role(id, auth.uid(), array['owner', 'admin']));

drop policy if exists "conversations_delete_owner" on public.conversations;
create policy "conversations_delete_owner"
  on public.conversations for delete to authenticated
  using (public.has_group_role(id, auth.uid(), array['owner']));

-- Conversation Members
drop policy if exists "members_select_same_conv" on public.conversation_members;
create policy "members_select_same_conv"
  on public.conversation_members for select to authenticated
  using (public.is_conversation_member(conversation_id, auth.uid()));

drop policy if exists "members_update_self_or_admin" on public.conversation_members;
create policy "members_update_self_or_admin"
  on public.conversation_members for update to authenticated
  using (
    user_id = auth.uid()
    or public.has_group_role(conversation_id, auth.uid(), array['owner', 'admin'])
  );

drop policy if exists "members_delete_self_or_mod" on public.conversation_members;
create policy "members_delete_self_or_mod"
  on public.conversation_members for delete to authenticated
  using (
    user_id = auth.uid()
    or public.has_group_role(conversation_id, auth.uid(), array['owner', 'admin', 'moderator'])
  );

-- Messages (Respects announcements_only & sender-only edit / mod delete)
drop policy if exists "messages_select_member" on public.messages;
create policy "messages_select_member"
  on public.messages for select to authenticated
  using (public.is_conversation_member(conversation_id, auth.uid()));

drop policy if exists "messages_insert_member" on public.messages;
create policy "messages_insert_member"
  on public.messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and public.is_conversation_member(conversation_id, auth.uid())
    and (
      not exists (
        select 1 from public.conversations c
        where c.id = conversation_id and c.announcements_only = true
      )
      or public.has_group_role(conversation_id, auth.uid(), array['owner', 'admin', 'moderator'])
    )
  );

drop policy if exists "messages_update_sender_or_mod" on public.messages;
create policy "messages_update_sender_or_mod"
  on public.messages for update to authenticated
  using (
    sender_id = auth.uid()
    or public.has_group_role(conversation_id, auth.uid(), array['owner', 'admin', 'moderator'])
  );

-- Reactions & Read Receipts
drop policy if exists "reactions_select_member" on public.message_reactions;
create policy "reactions_select_member"
  on public.message_reactions for select to authenticated
  using (
    exists (
      select 1 from public.messages m
      where m.id = message_id and public.is_conversation_member(m.conversation_id, auth.uid())
    )
  );

drop policy if exists "reactions_insert_own" on public.message_reactions;
create policy "reactions_insert_own"
  on public.message_reactions for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.messages m
      where m.id = message_id and public.is_conversation_member(m.conversation_id, auth.uid())
    )
  );

drop policy if exists "reactions_delete_own" on public.message_reactions;
create policy "reactions_delete_own"
  on public.message_reactions for delete to authenticated
  using (user_id = auth.uid());

drop policy if exists "reads_select_member" on public.message_reads;
create policy "reads_select_member"
  on public.message_reads for select to authenticated
  using (
    exists (
      select 1 from public.messages m
      where m.id = message_id and public.is_conversation_member(m.conversation_id, auth.uid())
    )
  );

drop policy if exists "reads_insert_own" on public.message_reads;
create policy "reads_insert_own"
  on public.message_reads for insert to authenticated
  with check (user_id = auth.uid());

-- Voice Room Participants
drop policy if exists "voice_select_member" on public.voice_room_participants;
create policy "voice_select_member"
  on public.voice_room_participants for select to authenticated
  using (public.is_conversation_member(conversation_id, auth.uid()));

drop policy if exists "voice_manage_own" on public.voice_room_participants;
create policy "voice_manage_own"
  on public.voice_room_participants for all to authenticated
  using (user_id = auth.uid() and public.is_conversation_member(conversation_id, auth.uid()))
  with check (user_id = auth.uid() and public.is_conversation_member(conversation_id, auth.uid()));

-- Notifications
drop policy if exists "notifications_select_own" on public.notifications;
create policy "notifications_select_own"
  on public.notifications for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "notifications_update_own" on public.notifications;
create policy "notifications_update_own"
  on public.notifications for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "notifications_delete_own" on public.notifications;
create policy "notifications_delete_own"
  on public.notifications for delete to authenticated
  using (user_id = auth.uid());

-- Discover Tables
drop policy if exists "events_select_auth" on public.gaming_events;
create policy "events_select_auth" on public.gaming_events for select to authenticated using (true);
drop policy if exists "events_insert_own" on public.gaming_events;
create policy "events_insert_own" on public.gaming_events for insert to authenticated with check (organizer_id = auth.uid());
drop policy if exists "events_delete_own" on public.gaming_events;
create policy "events_delete_own" on public.gaming_events for delete to authenticated using (organizer_id = auth.uid());

drop policy if exists "recruitments_select_auth" on public.team_recruitments;
create policy "recruitments_select_auth" on public.team_recruitments for select to authenticated using (true);
drop policy if exists "recruitments_insert_own" on public.team_recruitments;
create policy "recruitments_insert_own" on public.team_recruitments for insert to authenticated with check (author_id = auth.uid());
drop policy if exists "recruitments_delete_own" on public.team_recruitments;
create policy "recruitments_delete_own" on public.team_recruitments for delete to authenticated using (author_id = auth.uid());

drop policy if exists "announcements_select_auth" on public.community_announcements;
create policy "announcements_select_auth" on public.community_announcements for select to authenticated using (true);
drop policy if exists "announcements_insert_own" on public.community_announcements;
create policy "announcements_insert_own" on public.community_announcements for insert to authenticated with check (author_id = auth.uid());

-- Reports
drop policy if exists "reports_insert_own" on public.reports;
create policy "reports_insert_own" on public.reports for insert to authenticated with check (reporter_id = auth.uid());
drop policy if exists "reports_select_own" on public.reports;
create policy "reports_select_own" on public.reports for select to authenticated using (reporter_id = auth.uid());

-- ============================================================================
-- REALTIME PUBLICATION
-- ============================================================================
do $$
begin
  alter publication supabase_realtime add table
    public.profiles,
    public.friendships,
    public.conversations,
    public.conversation_members,
    public.messages,
    public.message_reactions,
    public.message_reads,
    public.voice_room_participants,
    public.notifications,
    public.gaming_events,
    public.team_recruitments,
    public.community_announcements;
exception when duplicate_object then
  null;
end $$;

-- ============================================================================
-- STORAGE BUCKETS & POLICIES
-- ============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('avatars', 'avatars', true, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/gif']),
  ('banners', 'banners', true, 10485760, array['image/jpeg', 'image/png', 'image/webp']),
  ('group-assets', 'group-assets', true, 10485760, array['image/jpeg', 'image/png', 'image/webp']),
  ('chat-media', 'chat-media', false, 52428800, array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'video/quicktime']),
  ('voice-messages', 'voice-messages', false, 15728640, array['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg', 'audio/wav'])
on conflict (id) do nothing;

-- Avatars
drop policy if exists "avatars_public_read" on storage.objects;
create policy "avatars_public_read" on storage.objects for select to public using (bucket_id = 'avatars');
drop policy if exists "avatars_user_upload" on storage.objects;
create policy "avatars_user_upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "avatars_user_update" on storage.objects;
create policy "avatars_user_update" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- Banners
drop policy if exists "banners_public_read" on storage.objects;
create policy "banners_public_read" on storage.objects for select to public using (bucket_id = 'banners');
drop policy if exists "banners_user_upload" on storage.objects;
create policy "banners_user_upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'banners' and (storage.foldername(name))[1] = auth.uid()::text);

-- Group assets
drop policy if exists "group_assets_public_read" on storage.objects;
create policy "group_assets_public_read" on storage.objects for select to public using (bucket_id = 'group-assets');
drop policy if exists "group_assets_auth_upload" on storage.objects;
create policy "group_assets_auth_upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'group-assets' and (storage.foldername(name))[1] = auth.uid()::text);

-- Chat media (conversation_id folder prefix)
drop policy if exists "chat_media_member_read" on storage.objects;
create policy "chat_media_member_read" on storage.objects for select to authenticated
  using (bucket_id = 'chat-media' and public.is_conversation_member(((storage.foldername(name))[1])::uuid, auth.uid()));
drop policy if exists "chat_media_member_upload" on storage.objects;
create policy "chat_media_member_upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-media' and public.is_conversation_member(((storage.foldername(name))[1])::uuid, auth.uid()));

-- Voice messages (conversation_id folder prefix)
drop policy if exists "voice_messages_member_read" on storage.objects;
create policy "voice_messages_member_read" on storage.objects for select to authenticated
  using (bucket_id = 'voice-messages' and public.is_conversation_member(((storage.foldername(name))[1])::uuid, auth.uid()));
drop policy if exists "voice_messages_member_upload" on storage.objects;
create policy "voice_messages_member_upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'voice-messages' and public.is_conversation_member(((storage.foldername(name))[1])::uuid, auth.uid()));
