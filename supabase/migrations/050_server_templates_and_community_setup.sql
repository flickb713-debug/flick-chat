-- ============================================================================
-- Migration 050: Server Templates, Community Setup Columns & Perf Indexes
-- Safe & Idempotent: never disables RLS, uses public.get_my_profile_id().
-- ============================================================================

-- 1. Discord-style Community Activation Fields on conversations
alter table public.conversations
  add column if not exists rules_channel_id uuid null references public.group_channels(id) on delete set null,
  add column if not exists announcements_channel_id uuid null references public.group_channels(id) on delete set null,
  add column if not exists community_activated_at timestamptz null;

-- 2. Shareable Server Templates Table (structure only — zero members/messages/secrets)
create table if not exists public.server_templates (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  short_code text not null unique check (short_code ~ '^[A-Za-z0-9_-]{6,32}$'),
  creator_id uuid not null references public.profiles(id) on delete cascade,
  source_group_id uuid null references public.conversations(id) on delete set null,
  name text not null check (char_length(trim(name)) between 2 and 64),
  description text not null default '' check (char_length(description) <= 500),
  category text not null default 'Custom' check (category in ('Gaming', 'Community', 'Friends', 'Anime', 'General', 'Custom')),
  structure jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  uses_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_server_templates_creator
  on public.server_templates (creator_id, created_at desc);

create index if not exists idx_server_templates_short_code
  on public.server_templates (short_code)
  where is_active = true;

-- 3. Performance Indexes for Group Messages & Channels
create index if not exists idx_messages_conv_created_active
  on public.messages (conversation_id, created_at desc)
  where deleted_at is null;

create index if not exists idx_group_channels_conv_pos
  on public.group_channels (conversation_id, position asc);

create index if not exists idx_group_categories_conv_pos_v2
  on public.group_categories (conversation_id, position asc);

-- 4. Row Level Security on server_templates
alter table public.server_templates enable row level security;

drop policy if exists "server_templates_select_active_or_owner" on public.server_templates;
create policy "server_templates_select_active_or_owner"
  on public.server_templates
  for select
  to authenticated
  using (is_active = true or creator_id = public.get_my_profile_id());

drop policy if exists "server_templates_insert_owner" on public.server_templates;
create policy "server_templates_insert_owner"
  on public.server_templates
  for insert
  to authenticated
  with check (creator_id = public.get_my_profile_id());

drop policy if exists "server_templates_update_owner" on public.server_templates;
create policy "server_templates_update_owner"
  on public.server_templates
  for update
  to authenticated
  using (creator_id = public.get_my_profile_id())
  with check (creator_id = public.get_my_profile_id());

drop policy if exists "server_templates_delete_owner" on public.server_templates;
create policy "server_templates_delete_owner"
  on public.server_templates
  for delete
  to authenticated
  using (creator_id = public.get_my_profile_id());

notify pgrst, 'reload schema';
