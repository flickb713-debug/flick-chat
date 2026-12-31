-- ============================================================================
-- 046_profiles_public_security_invoker.sql
--
-- Fixes Supabase Security Advisor warning:
--   "Security Definer View: public.profiles_public"
--
-- Recreates public.profiles_public with `security_invoker = true` (and
-- `security_barrier = true`), ensuring RLS policies of underlying tables
-- (public.profiles, public.friendships, public.conversation_members) are
-- correctly enforced using the invoking user's permissions rather than
-- the view owner's privileges.
-- ============================================================================

drop view if exists public.profiles_public;

create view public.profiles_public
  with (security_barrier = true, security_invoker = true)
as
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
  p.updated_at,
  p.equipped_decoration_id,
  p.equipped_profile_effect_id,
  coalesce(p.is_staff, false) as is_staff,
  case
    when coalesce(p.is_staff, false) then coalesce(nullif(trim(p.staff_badge_label), ''), 'STAFF TEAM')
    else null
  end as staff_badge_label,
  coalesce(nullif(trim(p.display_tag_type), ''), 'none') as display_tag_type,
  p.display_tag_label,
  p.display_tag_bg,
  p.display_tag_color,
  p.display_tag_icon,
  coalesce(p.display_tag_show_icon, true) as display_tag_show_icon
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

notify pgrst, 'reload schema';
