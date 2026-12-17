-- ============================================================================
-- FLICK CHAT: Migration 011 — Real User Discovery, Friend Acceptance
--             Notifications & Hardened Friendship RLS
--
-- NON-DESTRUCTIVE & IDEMPOTENT:
--   - Never uses auth.uid(); binds Firebase JWT via public.get_my_profile_id().
--   - Never touches storage.objects DDL.
--   - Excludes blocked users from public.profiles_public discovery while
--     protecting private columns (email, date_of_birth, firebase_uid, app_role).
--   - Ensures friend_accepted notifications emit "Your friend request was accepted!"
--     with the accepting user's identity.
-- ============================================================================

-- 1. Enforce unique bidirectional friendship pair index (prevents duplicates)
create unique index if not exists idx_friendships_unique_pair
  on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));

-- 2. Harden friendships insert policy using SECURITY DEFINER lookup helper
--    (profiles_select_own hides other users from direct INVOKER subqueries)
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

-- 3. Update friendship trigger so accepted notifications carry clear message & actor
create or replace function public.notify_on_friendship_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_name text;
begin
  if (tg_op = 'INSERT' and new.status = 'pending') then
    select display_name into actor_name from public.profiles where id = new.requester_id;
    insert into public.notifications (user_id, actor_id, type, title, body, entity_id)
    values (
      new.addressee_id,
      new.requester_id,
      'friend_request',
      'New Friend Request',
      coalesce(actor_name, 'A player') || ' sent you a friend request on flick • Chat.',
      new.id
    );
  elsif (tg_op = 'UPDATE' and old.status = 'pending' and new.status = 'accepted') then
    select display_name into actor_name from public.profiles where id = new.addressee_id;
    insert into public.notifications (user_id, actor_id, type, title, body, entity_id)
    values (
      new.requester_id,
      new.addressee_id,
      'friend_accepted',
      coalesce(actor_name, 'Friend Request Accepted'),
      'Your friend request was accepted!',
      new.id
    );
  end if;
  return new;
end;
$$;

drop trigger if exists trg_notify_friendship on public.friendships;
create trigger trg_notify_friendship
  after insert or update on public.friendships
  for each row execute function public.notify_on_friendship_change();

revoke all on function public.notify_on_friendship_change() from public, anon, authenticated;

-- 4. Update public.profiles_public to exclude blocked peers while exposing real registered users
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
        p.privacy_profile = 'public'
        or (p.privacy_profile = 'friends' and public.are_friends(public.get_my_profile_id(), p.id))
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

notify pgrst, 'reload schema';
