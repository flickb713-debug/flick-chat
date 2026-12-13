-- ============================================================================
-- FLICK CHAT: Migration 008 — Unique Case-Insensitive Usernames
--
-- Non-destructive migration:
--   1. Adds `username` column to `public.profiles` if missing.
--   2. Enforces English letters, numbers, and underscores only (3-24 chars).
--   3. Enforces case-insensitive uniqueness via `idx_profiles_username_lower`.
--   4. Safely backfills any existing `notification_prefs->>'username'` values.
--   5. Updates `public.profiles_public` view (`security_barrier = true`) to
--      include `username` while preserving all RLS rules and internal IDs.
-- ============================================================================

alter table public.profiles add column if not exists username text;

-- Backfill any valid, unique username recorded in notification_prefs before migration 008
update public.profiles p
set username = p.notification_prefs->>'username'
where p.username is null
  and p.notification_prefs ? 'username'
  and (p.notification_prefs->>'username') ~ '^[A-Za-z0-9_]{3,24}$'
  and not exists (
    select 1 from public.profiles other
    where other.id <> p.id
      and lower(coalesce(other.username, other.notification_prefs->>'username')) =
          lower(p.notification_prefs->>'username')
  );

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_username_format'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_username_format
      check (username is null or username ~ '^[A-Za-z0-9_]{3,24}$');
  end if;
end $$;

create unique index if not exists idx_profiles_username_lower
  on public.profiles (lower(username))
  where username is not null;

-- Recreate public.profiles_public safely without positional column errors (42P16)
-- and without security_invoker=true (which would block cross-user reads due to profiles_select_own).
drop view if exists public.profiles_public;
create view public.profiles_public with (security_barrier = true) as
select
  p.id,
  p.username,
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

notify pgrst, 'reload schema';
