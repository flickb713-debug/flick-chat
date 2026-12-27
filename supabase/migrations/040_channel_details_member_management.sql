-- ============================================================================
-- FLICK CHAT: Migration 040 — Channel Details, Threads & Advanced Member Management
--
-- SAFE & IDEMPOTENT:
--   • Reuses existing conversations, group_categories, group_channels,
--     group_roles, conversation_members, messages, and group_audit_logs.
--   • Does NOT drop, truncate, or modify existing user/message data.
--   • Preserves all existing RLS policies.
-- ============================================================================

-- 1. Extend conversation_members with group nickname, verification, and multi-role support
alter table public.conversation_members
  add column if not exists nickname text,
  add column if not exists is_verified boolean not null default false,
  add column if not exists verified_by uuid references public.profiles(id) on delete set null,
  add column if not exists verified_at timestamptz,
  add column if not exists additional_role_ids uuid[] not null default '{}'::uuid[];

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'conversation_members_nickname_len_check'
      and conrelid = 'public.conversation_members'::regclass
  ) then
    alter table public.conversation_members
      add constraint conversation_members_nickname_len_check
      check (nickname is null or char_length(trim(nickname)) between 1 and 32);
  end if;
end $$;

create index if not exists idx_conversation_members_verified
  on public.conversation_members (conversation_id, is_verified)
  where is_verified = true;

-- 2. Channel Threads table (reuses conversations, group_channels & starter messages)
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

create index if not exists idx_channel_threads_lookup
  on public.channel_threads (conversation_id, channel_id, last_message_at desc);

-- 3. Per-user Channel Notification Preferences
create table if not exists public.channel_notification_prefs (
  channel_id uuid not null references public.group_channels(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  notify_level text not null default 'all'
    check (notify_level in ('all', 'mentions', 'mute')),
  updated_at timestamptz not null default now(),
  primary key (channel_id, user_id)
);

-- 4. Targeted partial indexes for Channel Details tabs (Media, Pins, Files, Reply Threads)
create index if not exists idx_messages_channel_media_tab
  on public.messages (conversation_id, channel_id, created_at desc)
  where deleted_at is null and message_type in ('image', 'video');

create index if not exists idx_messages_channel_files_tab
  on public.messages (conversation_id, channel_id, created_at desc)
  where deleted_at is null and message_type in ('file', 'voice');

create index if not exists idx_messages_channel_pins_tab
  on public.messages (conversation_id, channel_id, pinned_at desc)
  where deleted_at is null and pinned_at is not null;

create index if not exists idx_messages_reply_to_threads
  on public.messages (reply_to_id, created_at desc)
  where reply_to_id is not null and deleted_at is null;

-- 5. Updated-at triggers (safe reuse)
drop trigger if exists trg_channel_threads_updated_at on public.channel_threads;
create trigger trg_channel_threads_updated_at
  before update on public.channel_threads
  for each row execute function public.set_updated_at();

drop trigger if exists trg_channel_notification_prefs_updated_at on public.channel_notification_prefs;
create trigger trg_channel_notification_prefs_updated_at
  before update on public.channel_notification_prefs
  for each row execute function public.set_updated_at();

-- 6. Row Level Security (Firebase-bridged get_my_profile_id())
alter table public.channel_threads enable row level security;
alter table public.channel_notification_prefs enable row level security;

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

grant select, insert, update, delete on public.channel_threads to authenticated;
grant select, insert, update, delete on public.channel_notification_prefs to authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update, delete on public.channel_threads to service_role;
    grant select, insert, update, delete on public.channel_notification_prefs to service_role;
  end if;
end $$;

notify pgrst, 'reload schema';
