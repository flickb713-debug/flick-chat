-- ============================================================================
-- Migration 057 (FIXED): Per-group Message Settings (Welcome, Leave, Ban, Boost)
-- Safe & idempotent (safe to re-run in Supabase SQL Editor):
--   - Guards that public.conversations exists
--   - Adds jsonb column `message_settings` with default '{}'::jsonb
--   - Backfills NULL or non-object jsonb rows to '{}'::jsonb
--   - Enforces NOT NULL + default + object-only CHECK constraint
--   - Preserves all existing group settings and legacy welcome_message fields
--   - Reloads PostgREST schema cache
-- ============================================================================

do $$
begin
  if to_regclass('public.conversations') is null then
    raise exception 'Table public.conversations does not exist. Run earlier migrations first.';
  end if;

  alter table public.conversations
    add column if not exists message_settings jsonb default '{}'::jsonb;

  update public.conversations
    set message_settings = '{}'::jsonb
    where message_settings is null
       or jsonb_typeof(message_settings) <> 'object';

  alter table public.conversations
    alter column message_settings set default '{}'::jsonb,
    alter column message_settings set not null;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.conversations'::regclass
      and conname = 'conversations_message_settings_is_object_check'
  ) then
    alter table public.conversations
      add constraint conversations_message_settings_is_object_check
      check (jsonb_typeof(message_settings) = 'object');
  end if;

  comment on column public.conversations.message_settings is
    'Independent per-event message builder configurations for welcome, leave, ban, and boost.';
end $$;

notify pgrst, 'reload schema';
