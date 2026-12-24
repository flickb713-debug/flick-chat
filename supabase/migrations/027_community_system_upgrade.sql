-- ============================================================================
-- FLICK CHAT: Migration 027 — Complete Community & Group System Upgrade
--
-- NON-DESTRUCTIVE & IDEMPOTENT:
--   Does NOT modify or drop existing tables, messages, friends, DMs, or
--   Migration 026 (messages_message_type_check).
--
--   1. Extends public.conversations with community metadata, boosts, rules,
--      welcome screen, customization, automod, and security settings.
--   2. Creates public.group_categories and links public.group_channels.category_id.
--   3. Creates public.community_events & public.community_event_rsvps.
--   4. Creates public.community_boosts.
--   5. Creates public.community_expressions (custom emoji, stickers, icons).
--   6. Creates public.community_polls (for functional /poll slash command).
--   7. Adds strict Row Level Security (RLS), indexes, and Realtime publication.
-- ============================================================================

create extension if not exists pgcrypto;

-- 0. Ensure helper functions & prerequisite tables exist (safe fallback if 005/009/014 were skipped)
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
      set search_path = ''
      as $body$
        select p.id from public.profiles p
        where p.firebase_uid = coalesce(
          case
            when left(ltrim(coalesce(current_setting('request.jwt.claims', true), '')), 1) = '{'
            then (current_setting('request.jwt.claims', true)::jsonb ->> 'sub')
            else null
          end,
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
      set search_path = ''
      as $body$
        select exists (
          select 1 from public.conversation_members cm
          where cm.conversation_id = conv_id and cm.user_id = uid
        );
      $body$;
    $fn$;
  end if;
end $$;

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

-- 1. Extend public.conversations with community customization, security & boost fields
alter table public.conversations
  add column if not exists community_type text default 'custom_community',
  add column if not exists server_tag text,
  add column if not exists member_visibility text not null default 'members',
  add column if not exists server_template text not null default 'custom_community',
  add column if not exists theme_preset text not null default 'obsidian',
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
  add column if not exists boost_level integer not null default 0;

-- Per-member personal hide_muted_channels preference (optional override)
alter table public.conversation_members
  add column if not exists hide_muted_channels boolean not null default false;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'conversations_member_visibility_check'
      and conrelid = 'public.conversations'::regclass
  ) then
    alter table public.conversations
      add constraint conversations_member_visibility_check
      check (member_visibility in ('public', 'members', 'staff'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'conversations_verification_level_check'
      and conrelid = 'public.conversations'::regclass
  ) then
    alter table public.conversations
      add constraint conversations_verification_level_check
      check (security_verification_level in ('none', 'low', 'medium', 'high'));
  end if;
end $$;

-- 2. Channel Categories
create table if not exists public.group_categories (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 60),
  position integer not null default 0,
  is_collapsed_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_group_categories_conv_pos
  on public.group_categories (conversation_id, position, created_at);

alter table public.group_categories enable row level security;

drop policy if exists "group_categories_select_member" on public.group_categories;
create policy "group_categories_select_member"
  on public.group_categories for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

drop policy if exists "group_categories_manage_staff" on public.group_categories;
create policy "group_categories_manage_staff"
  on public.group_categories for all to authenticated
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

-- Link group_channels to group_categories + per-channel slowmode & permissions
alter table public.group_channels
  add column if not exists category_id uuid references public.group_categories(id) on delete set null,
  add column if not exists slowmode_seconds integer not null default 0,
  add column if not exists permissions jsonb not null default '{}'::jsonb;

create index if not exists idx_group_channels_category
  on public.group_channels (category_id, position);

-- 3. Community Events & RSVPs
create table if not exists public.community_events (
  id uuid primary key default gen_random_uuid(),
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

create index if not exists idx_community_events_conv_starts
  on public.community_events (conversation_id, starts_at asc);

alter table public.community_events enable row level security;

drop policy if exists "community_events_select_member" on public.community_events;
create policy "community_events_select_member"
  on public.community_events for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

drop policy if exists "community_events_insert_member" on public.community_events;
create policy "community_events_insert_member"
  on public.community_events for insert to authenticated
  with check (
    creator_id = public.get_my_profile_id()
    and public.is_conversation_member(conversation_id, public.get_my_profile_id())
  );

drop policy if exists "community_events_update_owner_or_staff" on public.community_events;
create policy "community_events_update_owner_or_staff"
  on public.community_events for update to authenticated
  using (
    creator_id = public.get_my_profile_id()
    or exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = community_events.conversation_id
        and cm.user_id = public.get_my_profile_id()
        and cm.role in ('owner', 'admin', 'moderator')
    )
  )
  with check (
    creator_id = public.get_my_profile_id()
    or exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = community_events.conversation_id
        and cm.user_id = public.get_my_profile_id()
        and cm.role in ('owner', 'admin', 'moderator')
    )
  );

drop policy if exists "community_events_delete_owner_or_staff" on public.community_events;
create policy "community_events_delete_owner_or_staff"
  on public.community_events for delete to authenticated
  using (
    creator_id = public.get_my_profile_id()
    or exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = community_events.conversation_id
        and cm.user_id = public.get_my_profile_id()
        and cm.role in ('owner', 'admin', 'moderator')
    )
  );

create table if not exists public.community_event_rsvps (
  event_id uuid not null references public.community_events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'going' check (status in ('going', 'interested')),
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

create index if not exists idx_community_event_rsvps_user
  on public.community_event_rsvps (user_id, created_at desc);

alter table public.community_event_rsvps enable row level security;

drop policy if exists "community_event_rsvps_select_member" on public.community_event_rsvps;
create policy "community_event_rsvps_select_member"
  on public.community_event_rsvps for select to authenticated
  using (
    exists (
      select 1 from public.community_events e
      where e.id = event_id
        and public.is_conversation_member(e.conversation_id, public.get_my_profile_id())
    )
  );

drop policy if exists "community_event_rsvps_manage_own" on public.community_event_rsvps;
create policy "community_event_rsvps_manage_own"
  on public.community_event_rsvps for all to authenticated
  using (user_id = public.get_my_profile_id())
  with check (user_id = public.get_my_profile_id());

-- 4. Community Boosts
create table if not exists public.community_boosts (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists idx_community_boosts_conv
  on public.community_boosts (conversation_id, created_at desc);

alter table public.community_boosts enable row level security;

drop policy if exists "community_boosts_select_member" on public.community_boosts;
create policy "community_boosts_select_member"
  on public.community_boosts for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

drop policy if exists "community_boosts_insert_own" on public.community_boosts;
create policy "community_boosts_insert_own"
  on public.community_boosts for insert to authenticated
  with check (
    user_id = public.get_my_profile_id()
    and public.is_conversation_member(conversation_id, public.get_my_profile_id())
  );

-- 5. Community Expressions (Custom Emoji, Stickers, Icons)
create table if not exists public.community_expressions (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  created_by uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('emoji', 'sticker', 'icon')),
  name text not null check (char_length(trim(name)) between 1 and 40),
  url text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_community_expressions_conv_kind
  on public.community_expressions (conversation_id, kind, created_at desc);

alter table public.community_expressions enable row level security;

drop policy if exists "community_expressions_select_member" on public.community_expressions;
create policy "community_expressions_select_member"
  on public.community_expressions for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

drop policy if exists "community_expressions_manage_staff" on public.community_expressions;
create policy "community_expressions_manage_staff"
  on public.community_expressions for all to authenticated
  using (
    exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = community_expressions.conversation_id
        and cm.user_id = public.get_my_profile_id()
        and cm.role in ('owner', 'admin', 'moderator')
    )
    or exists (
      select 1 from public.conversations c
      where c.id = community_expressions.conversation_id
        and c.created_by = public.get_my_profile_id()
    )
  )
  with check (
    exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = community_expressions.conversation_id
        and cm.user_id = public.get_my_profile_id()
        and cm.role in ('owner', 'admin', 'moderator')
    )
    or exists (
      select 1 from public.conversations c
      where c.id = community_expressions.conversation_id
        and c.created_by = public.get_my_profile_id()
    )
  );

-- 6. Community Polls (used by /poll slash command)
create table if not exists public.community_polls (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  channel_id uuid references public.group_channels(id) on delete set null,
  created_by uuid not null references public.profiles(id) on delete cascade,
  question text not null check (char_length(trim(question)) between 2 and 200),
  options jsonb not null default '[]'::jsonb,
  votes jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_community_polls_conv
  on public.community_polls (conversation_id, created_at desc);

alter table public.community_polls enable row level security;

drop policy if exists "community_polls_select_member" on public.community_polls;
create policy "community_polls_select_member"
  on public.community_polls for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

drop policy if exists "community_polls_insert_member" on public.community_polls;
create policy "community_polls_insert_member"
  on public.community_polls for insert to authenticated
  with check (
    created_by = public.get_my_profile_id()
    and public.is_conversation_member(conversation_id, public.get_my_profile_id())
  );

drop policy if exists "community_polls_update_member" on public.community_polls;
create policy "community_polls_update_member"
  on public.community_polls for update to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()))
  with check (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

-- 7. Register new community tables in Realtime publication safely
do $$
declare
  tbl text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach tbl in array array[
      'group_categories',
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
        begin
          execute format('alter publication supabase_realtime add table public.%I', tbl);
        exception when duplicate_object or undefined_object or insufficient_privilege then
          null;
        end;
      end if;
    end loop;
  end if;
end $$;

notify pgrst, 'reload schema';
