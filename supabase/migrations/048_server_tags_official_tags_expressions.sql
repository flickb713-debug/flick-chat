-- =============================================================================
-- FLICK CHAT — Migration 048: Server Tag Icons, Non-Destructive Expressions,
-- and Official Tag Visibility Preference
-- Idempotent & RLS-safe (uses public.get_my_profile_id() only)
-- =============================================================================

-- 1. Server Tag Icon fields on public.conversations
alter table public.conversations
  add column if not exists server_tag_icon_key text null,
  add column if not exists server_tag_icon_url text null;

alter table public.conversations
  alter column server_tag_icon_key drop not null,
  alter column server_tag_icon_key drop default;

alter table public.conversations
  drop constraint if exists conversations_server_tag_icon_key_check;
alter table public.conversations
  add constraint conversations_server_tag_icon_key_check
  check (server_tag_icon_key is null or server_tag_icon_key in ('shield', 'crown', 'zap', 'flame', 'star'));

-- 2. Non-destructive original & thumbnail URLs on public.community_expressions
alter table public.community_expressions
  add column if not exists original_url text null,
  add column if not exists thumbnail_url text null;

-- 3. User preference to display or hide their owner-assigned Official Tag
--    (Users CANNOT assign or alter their tag label/colors — strictly owner-controlled)
alter table public.profiles
  add column if not exists show_assigned_official_tag boolean not null default true;

-- 4. Helpful indexes for fast APK & group queries
create index if not exists idx_community_expressions_conv_kind
  on public.community_expressions (conversation_id, kind);

create index if not exists idx_conversations_server_tag_notnull
  on public.conversations (id)
  where server_tag is not null;

-- 5. Strict RLS sanity policies for community_expressions (preserve existing + ensure enabled)
alter table public.community_expressions enable row level security;

drop policy if exists "community_expressions_select_members" on public.community_expressions;
create policy "community_expressions_select_members"
  on public.community_expressions
  for select
  to authenticated
  using (
    exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = community_expressions.conversation_id
        and cm.user_id = public.get_my_profile_id()
    )
    or exists (
      select 1 from public.conversations c
      where c.id = community_expressions.conversation_id
        and c.is_public = true
    )
  );

-- 6. Grant service_role full access for backend-validated operations
grant select, insert, update, delete on table public.community_expressions to service_role;
grant select, update on table public.conversations to service_role;
grant select, update on table public.profiles to service_role;

notify pgrst, 'reload schema';
