-- ============================================================================
-- FLICK CHAT: Migration 012 — Username-Only Search & Discovery Normalization
--
-- NON-DESTRUCTIVE & IDEMPOTENT:
--   - Uses public.get_my_profile_id() for Firebase JWT verification.
--   - Backfills public.profiles.username from notification_prefs->>'username'
--     for any legacy accounts created before Migration 008.
--   - Exposes normalized username cleanly on public.profiles_public while
--     excluding blocked peers and private accounts, and never exposing
--     email, date_of_birth, firebase_uid, or app_role.
-- ============================================================================

-- 1. Backfill any missing profiles.username values recorded in notification_prefs
update public.profiles p
set username = trim(p.notification_prefs->>'username')
where (p.username is null or trim(p.username) = '')
  and p.notification_prefs ? 'username'
  and trim(p.notification_prefs->>'username') ~ '^[A-Za-z0-9_]{3,24}$'
  and not exists (
    select 1 from public.profiles other
    where other.id <> p.id
      and lower(coalesce(nullif(trim(other.username), ''), nullif(trim(other.notification_prefs->>'username'), ''))) =
          lower(trim(p.notification_prefs->>'username'))
  );

-- 2. Ensure case-insensitive index for fast username lookups
create unique index if not exists idx_profiles_username_lower
  on public.profiles (lower(username))
  where username is not null;

-- 3. Update public.profiles_public view for username-only search & discovery
drop view if exists public.profiles_public;
create view public.profiles_public with (security_barrier = true) as
select
  p.id,
  coalesce(nullif(trim(p.username), ''), nullif(trim(p.notification_prefs->>'username'), '')) as username,
  p.display_name,
  p.avatar_url,
  p.banner_url,
  case
    when p.id = public.get_my_profile_id()
      or p.privacy_profile = 'public'
      or (p.privacy_profile = 'friends' and public.are_friends(public.get_my_profile_id(), p.id))
      then p.bio
    else ''
  end as bio,
  p.gender,
  case
    when p.show_online_status or p.id = public.get_my_profile_id() then p.status
    else 'offline'
  end as status,
  case
    when p.id = public.get_my_profile_id()
      or p.privacy_profile = 'public'
      or (p.privacy_profile = 'friends' and public.are_friends(public.get_my_profile_id(), p.id))
      then p.favorite_games
    else '{}'::text[]
  end as favorite_games,
  p.privacy_profile,
  p.show_online_status,
  case
    when p.show_online_status or p.id = public.get_my_profile_id() then p.last_seen_at
    else p.created_at
  end as last_seen_at,
  p.created_at,
  p.updated_at
from public.profiles p
where public.get_my_profile_id() is not null
  and (
    p.id = public.get_my_profile_id()
    or (
      not exists (
        select 1 from public.friendships bf
        where bf.status = 'blocked'
          and (
            (bf.requester_id = public.get_my_profile_id() and bf.addressee_id = p.id)
            or (bf.requester_id = p.id and bf.addressee_id = public.get_my_profile_id())
          )
      )
      and (
        p.privacy_profile in ('public', 'friends')
        or exists (
          select 1
          from public.conversation_members cm_me
          join public.conversation_members cm_them
            on cm_them.conversation_id = cm_me.conversation_id
          where cm_me.user_id = public.get_my_profile_id()
            and cm_them.user_id = p.id
        )
      )
    )
  );

revoke all on public.profiles_public from public, anon;
grant select on public.profiles_public to authenticated;

-- 4. Fix friendships insert RLS policy (avoid profiles_select_own 42501 failure)
create or replace function public.can_insert_friendship(
  target_requester_id uuid,
  target_addressee_id uuid,
  target_status text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    public.get_my_profile_id() is not null
    and target_requester_id = public.get_my_profile_id()
    and target_addressee_id is not null
    and target_requester_id <> target_addressee_id
    and target_status in ('pending', 'blocked')
    and exists (
      select 1 from public.profiles p
      where p.id = target_addressee_id
    )
    and (
      target_status = 'blocked'
      or not exists (
        select 1 from public.friendships existing
        where existing.status = 'blocked'
          and (
            (existing.requester_id = target_requester_id and existing.addressee_id = target_addressee_id)
            or (existing.requester_id = target_addressee_id and existing.addressee_id = target_requester_id)
          )
      )
    );
$$;

revoke execute on function public.can_insert_friendship(uuid, uuid, text) from public, anon;
grant execute on function public.can_insert_friendship(uuid, uuid, text) to authenticated;

drop policy if exists "friendships_insert_requester" on public.friendships;
create policy "friendships_insert_requester"
  on public.friendships for insert to authenticated
  with check (
    public.can_insert_friendship(requester_id, addressee_id, status)
  );

notify pgrst, 'reload schema';
