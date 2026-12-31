-- ============================================================================
-- Migration 049: Server Tag Custom Colors, Official Tag Badge Ref & Perf Indexes
-- Safe & Idempotent: never overwrites Migrations 047 or 048, never disables RLS.
-- ============================================================================

-- 1. Server Tag Custom Background & Readable Text Colors
alter table public.conversations
  add column if not exists server_tag_bg_color text null,
  add column if not exists server_tag_text_color text null;

alter table public.conversations
  drop constraint if exists conversations_server_tag_bg_color_check;

alter table public.conversations
  add constraint conversations_server_tag_bg_color_check
  check (server_tag_bg_color is null or server_tag_bg_color ~ '^#[0-9A-Fa-f]{6}$');

alter table public.conversations
  drop constraint if exists conversations_server_tag_text_color_check;

alter table public.conversations
  add constraint conversations_server_tag_text_color_check
  check (server_tag_text_color is null or server_tag_text_color ~ '^#[0-9A-Fa-f]{6}$');

-- 2. Official Badge Selection Reference (supports both UUID official_badges
--    and owner-assigned profile display tags like 'profile_display_tag:<uuid>')
alter table public.profiles
  add column if not exists equipped_official_badge_ref text null,
  add column if not exists show_assigned_official_tag boolean not null default true;

-- 3. Performance Indexes for Badges, Server Tags, Expressions & Membership Lookup
create index if not exists idx_user_official_badges_user_assigned
  on public.user_official_badges (user_id, assigned_at desc);

create index if not exists idx_user_server_badges_user_awarded
  on public.user_server_badges (user_id, awarded_at desc);

create index if not exists idx_conversation_members_user_conv
  on public.conversation_members (user_id, conversation_id);

create index if not exists idx_community_expressions_conv_name
  on public.community_expressions (conversation_id, lower(name));

create index if not exists idx_conversations_group_server_tag
  on public.conversations (id)
  where type = 'group' and server_tag is not null;

-- 4. Refresh PostgREST schema cache so new columns are immediately visible
notify pgrst, 'reload schema';
