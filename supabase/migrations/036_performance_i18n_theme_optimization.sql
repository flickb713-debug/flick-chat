-- =============================================================================
-- Migration 036: Performance Indexes, Language & Theme Preferences
-- =============================================================================
-- Safe, strictly idempotent optimization migration.
-- Preserves all existing tables, rows, RLS policies, and permissions.
-- Does NOT drop tables, delete data, or disable RLS.
-- =============================================================================

-- 1. Persist per-user interface language and appearance theme mode on profiles
alter table public.profiles
  add column if not exists preferred_language text not null default 'en';

alter table public.profiles
  add column if not exists theme_mode text not null default 'dark';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_theme_mode_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_theme_mode_check
      check (theme_mode in ('dark', 'light'));
  end if;
exception
  when others then
    null;
end $$;

-- 2. Composite & partial performance indexes (guarded so missing optional tables never fail)
do $$
begin
  if to_regclass('public.messages') is not null then
    execute 'create index if not exists idx_messages_conv_channel_created on public.messages (conversation_id, channel_id, created_at desc)';
    execute 'create index if not exists idx_messages_conv_created_active on public.messages (conversation_id, created_at desc) where deleted_at is null';
  end if;

  if to_regclass('public.notifications') is not null then
    execute 'create index if not exists idx_notifications_user_unread_created on public.notifications (user_id, is_read, created_at desc)';
  end if;

  if to_regclass('public.conversation_members') is not null then
    execute 'create index if not exists idx_conversation_members_user_conv on public.conversation_members (user_id, conversation_id)';
  end if;

  if to_regclass('public.friendships') is not null then
    execute 'create index if not exists idx_friendships_pair_status on public.friendships (requester_id, addressee_id, status)';
  end if;

  if to_regclass('public.profiles') is not null then
    execute 'create index if not exists idx_profiles_last_seen_desc on public.profiles (last_seen_at desc)';
  end if;

  if to_regclass('public.conversations') is not null then
    execute 'create index if not exists idx_conversations_public_groups_updated on public.conversations (updated_at desc) where type = ''group'' and is_public = true';
  end if;

  if to_regclass('public.shop_gifts') is not null then
    execute 'create index if not exists idx_shop_gifts_sender_created on public.shop_gifts (sender_id, created_at desc)';
    execute 'create index if not exists idx_shop_gifts_recipient_created on public.shop_gifts (recipient_id, created_at desc)';
  end if;
end $$;

-- 3. Reload PostgREST schema cache so new columns are immediately visible
notify pgrst, 'reload schema';
