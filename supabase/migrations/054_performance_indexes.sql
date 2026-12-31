-- ============================================================================
-- Migration 054: Composite Performance Indexes for Channels, Boosts, Roles & Workspace
-- Idempotent & safe (IF NOT EXISTS + table/column checks).
-- Also ensures community_boosts.status exists if run before Migration 052.
-- ============================================================================

-- 1. Channel-scoped messages & 24h activity counts
do $$
begin
  if to_regclass('public.messages') is not null
     and exists (
       select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'messages' and column_name = 'channel_id'
     ) then
    execute 'create index if not exists idx_messages_conv_channel_created_active on public.messages (conversation_id, channel_id, created_at desc) where deleted_at is null';
  end if;
end $$;

-- 2. Group member lookup by conversation_id first (workspace & boost eligibility checks)
do $$
begin
  if to_regclass('public.conversation_members') is not null then
    execute 'create index if not exists idx_conversation_members_conv_user on public.conversation_members (conversation_id, user_id)';
  end if;
end $$;

-- 3. Ordered group channels, categories, and roles
do $$
begin
  if to_regclass('public.group_channels') is not null then
    execute 'create index if not exists idx_group_channels_conv_position on public.group_channels (conversation_id, position asc)';
  end if;
  if to_regclass('public.group_categories') is not null then
    execute 'create index if not exists idx_group_categories_conv_position on public.group_categories (conversation_id, position asc)';
  end if;
  if to_regclass('public.group_roles') is not null then
    execute 'create index if not exists idx_group_roles_conv_position on public.group_roles (conversation_id, position desc)';
  end if;
end $$;

-- 4. Server Boost active lookups & wallet transactions (safe if run before Migration 052)
do $$
begin
  if to_regclass('public.community_boosts') is not null then
    alter table public.community_boosts
      add column if not exists status text not null default 'active';
    execute 'create index if not exists idx_community_boosts_conv_status_created on public.community_boosts (conversation_id, status, created_at desc)';
    execute 'create index if not exists idx_community_boosts_user_status on public.community_boosts (user_id, status)';
  end if;
  if to_regclass('public.boost_transactions') is not null then
    execute 'create index if not exists idx_boost_transactions_conv_created on public.boost_transactions (conversation_id, created_at desc)';
    execute 'create index if not exists idx_boost_transactions_user_created on public.boost_transactions (user_id, created_at desc)';
  end if;
end $$;

-- 5. Message reactions & read receipts batch lookup
do $$
begin
  if to_regclass('public.message_reactions') is not null then
    execute 'create index if not exists idx_message_reactions_msg_user on public.message_reactions (message_id, user_id)';
  end if;
  if to_regclass('public.message_reads') is not null then
    execute 'create index if not exists idx_message_reads_msg_user on public.message_reads (message_id, user_id)';
  end if;
end $$;

-- Refresh PostgREST schema cache
notify pgrst, 'reload schema';
