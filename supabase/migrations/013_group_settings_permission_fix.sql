-- ============================================================================
-- FLICK CHAT: Migration 013 — Group Settings Ownership & Permission RLS Fix
--
-- Fixes "[42501] Permission denied: only group owners or admins may update
-- group settings" safely and non-destructively across both Migration 005
-- and Migration 009 schemas by:
--   1. Supporting both Firebase RS256 ID tokens (`iss = securetoken.google.com/...`)
--      and verified backend-minted Supabase JWTs (`iss = 'supabase'`,
--      `role = 'authenticated'`, `firebase_uid` claim) in `get_my_firebase_uid()`.
--   2. Allowing PostgreSQL `service_role` sessions with opaque `sb_secret_*`
--      keys (where `request.jwt.claim.role` may be empty/null) in both
--      `protect_conversation_immutable_columns()` and
--      `protect_conversation_member_roles()`, plus `has_group_role()`.
--   3. Recognizing both `conversation_members` role in ('owner', 'admin')
--      (case-insensitive) AND the group creator (`conversations.created_by = me`),
--      and auto-healing missing/stale creator owner rows without promoting members.
--   4. Preserving strict RLS & column guards (`is_verified`/`is_featured`
--      platform-admin-only when present, `invite_code` owner-only, regular
--      members remain blocked with 42501).
-- ============================================================================

create or replace function public.get_my_firebase_uid()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  raw_claims text := nullif(current_setting('request.jwt.claims', true), '');
  claims jsonb := '{}'::jsonb;
  jwt_sub text;
  jwt_iss text;
  jwt_aud text;
  jwt_aud_matches boolean := false;
  jwt_role text;
  jwt_exp text;
  jwt_fb_uid text;
begin
  if raw_claims is not null and left(ltrim(raw_claims), 1) = '{' then
    claims := raw_claims::jsonb;
  end if;

  jwt_sub := nullif(trim(coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(claims ->> 'sub', ''),
    ''
  )), '');
  jwt_iss := coalesce(
    nullif(current_setting('request.jwt.claim.iss', true), ''),
    nullif(claims ->> 'iss', '')
  );
  jwt_aud := coalesce(
    nullif(current_setting('request.jwt.claim.aud', true), ''),
    nullif(claims ->> 'aud', '')
  );
  jwt_aud_matches := (
    jwt_aud = 'flick-chat-ec260'
    or (jsonb_typeof(claims -> 'aud') = 'array' and (claims -> 'aud') ? 'flick-chat-ec260')
  );
  jwt_role := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(claims ->> 'role', '')
  );
  jwt_exp := nullif(trim(coalesce(
    nullif(current_setting('request.jwt.claim.exp', true), ''),
    nullif(claims ->> 'exp', ''),
    ''
  )), '');
  jwt_fb_uid := nullif(trim(coalesce(
    nullif(claims ->> 'firebase_uid', ''),
    ''
  )), '');

  if jwt_exp is null or jwt_exp !~ '^[0-9]{1,12}$' then
    return null;
  end if;

  if jwt_exp::bigint <= extract(epoch from now())::bigint then
    return null;
  end if;

  -- Path 1: Direct Firebase Third-Party Auth RS256 ID token
  if jwt_sub is not null
     and jwt_iss = 'https://securetoken.google.com/flick-chat-ec260'
     and jwt_aud_matches then
    return jwt_sub;
  end if;

  -- Path 2: Verified backend-minted Supabase HS256 bridge JWT
  if jwt_fb_uid is not null
     and jwt_iss = 'supabase'
     and jwt_aud = 'authenticated'
     and jwt_role = 'authenticated' then
    return jwt_fb_uid;
  end if;

  return null;
end;
$$;

create or replace function public.has_group_role(conv_id uuid, uid uuid, allowed_roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select conv_id is not null
    and uid is not null
    and (
      uid = public.get_my_profile_id()
      or public.is_app_admin()
      or current_user = 'service_role'
      or (
        nullif(current_setting('request.jwt.claims', true), '') is null
        and nullif(current_setting('request.jwt.claim.role', true), '') is null
      )
      or coalesce(
        nullif(current_setting('request.jwt.claim.role', true), ''),
        case
          when left(ltrim(coalesce(current_setting('request.jwt.claims', true), '')), 1) = '{'
          then (current_setting('request.jwt.claims', true)::jsonb ->> 'role')
          else null
        end
      ) = 'service_role'
    )
    and (
      exists (
        select 1 from public.conversation_members cm
        where cm.conversation_id = conv_id
          and cm.user_id = uid
          and lower(trim(cm.role)) = any(allowed_roles)
      )
      or (
        'owner' = any(allowed_roles)
        and exists (
          select 1 from public.conversations c
          where c.id = conv_id
            and c.type = 'group'
            and c.created_by = uid
        )
      )
    );
$$;

create or replace function public.protect_conversation_member_roles()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  raw_claims text := nullif(current_setting('request.jwt.claims', true), '');
  claims jsonb := '{}'::jsonb;
  jwt_role text;
  me uuid;
  caller_is_owner boolean;
  caller_can_roles boolean;
  caller_can_mute boolean;
  old_json jsonb := to_jsonb(old);
  new_json jsonb := to_jsonb(new);
  has_009_perm boolean := to_regprocedure('public.has_group_permission(uuid,uuid,text)') is not null;
  target_is_creator boolean := false;
begin
  if raw_claims is not null and left(ltrim(raw_claims), 1) = '{' then
    claims := raw_claims::jsonb;
  end if;

  jwt_role := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(claims ->> 'role', '')
  );

  if (current_user = 'service_role' and coalesce(nullif(jwt_role, ''), 'service_role') = 'service_role')
     or (current_user in ('postgres', 'supabase_admin') and coalesce(jwt_role, '') = '') then
    return new;
  end if;

  me := public.get_my_profile_id();
  if me is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if new.conversation_id is distinct from old.conversation_id
     or new.user_id is distinct from old.user_id
     or new.joined_at is distinct from old.joined_at then
    raise exception 'Permission denied: membership keys are immutable'
      using errcode = '42501';
  end if;

  if (new.last_read_at is distinct from old.last_read_at
      or new.muted is distinct from old.muted
      or (new_json ->> 'notify_level') is distinct from (old_json ->> 'notify_level'))
     and me <> old.user_id then
    raise exception 'Permission denied: only the member may update their own read state or notification preference'
      using errcode = '42501';
  end if;

  if (new_json ->> 'muted_until') is distinct from (old_json ->> 'muted_until')
     or (new_json ->> 'muted_reason') is distinct from (old_json ->> 'muted_reason') then
    if has_009_perm then
      execute 'select public.has_group_permission($1, $2, $3)'
        into caller_can_mute
        using old.conversation_id, me, 'mute_members';
    else
      caller_can_mute := public.has_group_role(old.conversation_id, me, array['owner', 'admin', 'moderator']);
    end if;
    if not caller_can_mute or lower(trim(old.role)) = 'owner' then
      raise exception 'Permission denied: cannot mute this member' using errcode = '42501';
    end if;
  end if;

  if new.role is distinct from old.role
     or (new_json ->> 'custom_role_id') is distinct from (old_json ->> 'custom_role_id')
     or new.can_post_announcements is distinct from old.can_post_announcements then
    caller_is_owner := public.has_group_role(old.conversation_id, me, array['owner']);
    if has_009_perm then
      execute 'select public.has_group_permission($1, $2, $3)'
        into caller_can_roles
        using old.conversation_id, me, 'manage_roles';
      caller_can_roles := caller_is_owner or coalesce(caller_can_roles, false);
    else
      caller_can_roles := caller_is_owner or public.has_group_role(old.conversation_id, me, array['admin']);
    end if;

    if not caller_can_roles then
      raise exception 'Permission denied: only group owners or admins can modify member roles'
        using errcode = '42501';
    end if;

    select exists (
      select 1 from public.conversations c
      where c.id = old.conversation_id and c.type = 'group' and c.created_by = old.user_id
    ) into target_is_creator;

    if not caller_is_owner then
      if target_is_creator
         or lower(trim(old.role)) in ('owner', 'admin')
         or lower(trim(new.role)) in ('owner', 'admin') then
        raise exception 'Permission denied: only group owners can assign or alter owner/admin roles'
          using errcode = '42501';
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_conversation_member_roles on public.conversation_members;
create trigger trg_protect_conversation_member_roles
  before update on public.conversation_members
  for each row execute function public.protect_conversation_member_roles();

revoke all on function public.protect_conversation_member_roles() from public, anon, authenticated;

-- Auto-heal any group creator missing an 'owner' row in conversation_members
insert into public.conversation_members (conversation_id, user_id, role, can_post_announcements)
select c.id, c.created_by, 'owner', true
from public.conversations c
where c.type = 'group'
  and c.created_by is not null
on conflict (conversation_id, user_id)
do update set
  role = 'owner',
  can_post_announcements = true
where lower(trim(public.conversation_members.role)) <> 'owner';

-- If Migration 009 has_group_permission is present, ensure it also supports
-- sb_secret_ service_role sessions and recognizes conversations.created_by as owner.
do $$
begin
  if to_regprocedure('public.has_group_permission(uuid,uuid,text)') is not null
     and to_regclass('public.group_roles') is not null then
    execute $fn$
      create or replace function public.has_group_permission(conv_id uuid, uid uuid, perm text)
      returns boolean
      language plpgsql
      stable
      security definer
      set search_path = ''
      as $body$
      declare
        caller_id uuid := public.get_my_profile_id();
        mem record;
        sys_perms jsonb;
        custom_perms jsonb;
        raw_role text;
        is_creator_owner boolean := false;
      begin
        if conv_id is null or uid is null or perm is null then
          return false;
        end if;

        raw_role := coalesce(
          nullif(current_setting('request.jwt.claim.role', true), ''),
          case
            when left(ltrim(coalesce(current_setting('request.jwt.claims', true), '')), 1) = '{'
            then (current_setting('request.jwt.claims', true)::jsonb ->> 'role')
            else null
          end
        );

        if not (
          uid = caller_id
          or public.is_app_admin()
          or current_user = 'service_role'
          or raw_role = 'service_role'
          or (nullif(current_setting('request.jwt.claims', true), '') is null and nullif(current_setting('request.jwt.claim.role', true), '') is null)
        ) then
          return false;
        end if;

        if public.is_group_banned(conv_id, uid) then
          return false;
        end if;

        select exists (
          select 1 from public.conversations c
          where c.id = conv_id and c.type = 'group' and c.created_by = uid
        ) into is_creator_owner;

        if is_creator_owner then
          return true;
        end if;

        select cm.role, cm.custom_role_id, cm.can_post_announcements
        into mem
        from public.conversation_members cm
        where cm.conversation_id = conv_id and cm.user_id = uid;

        if not found then
          return false;
        end if;

        if lower(trim(mem.role)) = 'owner' then
          return true;
        end if;

        if perm = 'manage_announcements' and mem.can_post_announcements = true then
          return true;
        end if;

        select gr.permissions into sys_perms
        from public.group_roles gr
        where gr.conversation_id = conv_id and gr.slug = lower(trim(mem.role))
        limit 1;

        if coalesce((sys_perms ->> perm)::boolean, false) then
          return true;
        end if;

        if mem.custom_role_id is not null then
          select gr.permissions into custom_perms
          from public.group_roles gr
          where gr.id = mem.custom_role_id and gr.conversation_id = conv_id
          limit 1;

          if coalesce((custom_perms ->> perm)::boolean, false) then
            return true;
          end if;
        end if;

        return false;
      end;
      $body$;
    $fn$;
  end if;
end $$;

create or replace function public.protect_conversation_immutable_columns()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  raw_claims text := nullif(current_setting('request.jwt.claims', true), '');
  claims jsonb := '{}'::jsonb;
  jwt_role text;
  me uuid;
  has_009_perm boolean := false;
  is_authorized boolean;
  old_json jsonb := to_jsonb(old);
  new_json jsonb := to_jsonb(new);
begin
  if raw_claims is not null and left(ltrim(raw_claims), 1) = '{' then
    claims := raw_claims::jsonb;
  end if;

  jwt_role := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(claims ->> 'role', '')
  );

  -- Allow verified Supabase service_role (supports both JWT and sb_secret_ keys) and DB migrations
  if (current_user = 'service_role' and coalesce(nullif(jwt_role, ''), 'service_role') = 'service_role')
     or (current_user in ('postgres', 'supabase_admin') and coalesce(jwt_role, '') = '') then
    return new;
  end if;

  me := public.get_my_profile_id();
  if me is not null
     and old.type = 'group'
     and to_regprocedure('public.has_group_permission(uuid,uuid,text)') is not null then
    execute 'select public.has_group_permission($1, $2, $3) or public.has_group_permission($1, $2, $4)'
      into has_009_perm
      using old.id, me, 'edit_group_info', 'manage_group_settings';
  end if;

  -- Allow updating updated_at timestamp (e.g. when touched by message insertion) without requiring owner/admin settings perms
  if (new_json ->> 'updated_at') is distinct from (old_json ->> 'updated_at')
     and (new_json ->> 'name') is not distinct from (old_json ->> 'name')
     and (new_json ->> 'description') is not distinct from (old_json ->> 'description')
     and (new_json ->> 'icon_url') is not distinct from (old_json ->> 'icon_url')
     and (new_json ->> 'banner_url') is not distinct from (old_json ->> 'banner_url')
     and (new_json ->> 'invite_code') is not distinct from (old_json ->> 'invite_code')
     and (new_json ->> 'is_public') is not distinct from (old_json ->> 'is_public')
     and (new_json ->> 'voice_room_enabled') is not distinct from (old_json ->> 'voice_room_enabled')
     and (new_json ->> 'announcements_only') is not distinct from (old_json ->> 'announcements_only') then
    return new;
  end if;

  is_authorized := me is not null
    and old.type = 'group'
    and (
      old.created_by = me
      or public.has_group_role(old.id, me, array['owner', 'admin'])
      or coalesce(has_009_perm, false)
      or public.is_app_admin()
    );

  if not is_authorized then
    raise exception 'Permission denied: only group owners or admins may update group settings'
      using errcode = '42501';
  end if;

  if new.id is distinct from old.id
     or new.type is distinct from old.type
     or new.dm_pair_key is distinct from old.dm_pair_key
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'Permission denied: conversation identity fields are immutable'
      using errcode = '42501';
  end if;

  -- Protect Migration 009 verification/featured badges safely across 005 & 009 schemas
  if (
    (new_json ->> 'is_verified') is distinct from (old_json ->> 'is_verified')
    or (new_json ->> 'is_featured') is distinct from (old_json ->> 'is_featured')
  ) and not public.is_app_admin() then
    raise exception 'Permission denied: verification and featured badges require platform admin authority'
      using errcode = '42501';
  end if;

  if new.invite_code is distinct from old.invite_code
     and not (old.created_by = me or public.has_group_role(old.id, me, array['owner'])) then
    raise exception 'Permission denied: only group owners can modify invite_code'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_conversation_immutable_columns on public.conversations;
create trigger trg_protect_conversation_immutable_columns
  before update on public.conversations
  for each row execute function public.protect_conversation_immutable_columns();

revoke all on function public.protect_conversation_immutable_columns() from public, anon, authenticated;

-- Re-assert column-level UPDATE grants on mutable conversation columns that exist
do $$
declare
  allowed_cols text[] := array[
    'name',
    'description',
    'icon_url',
    'banner_url',
    'invite_code',
    'is_public',
    'voice_room_enabled',
    'announcements_only',
    'category',
    'is_verified',
    'is_featured',
    'require_approval',
    'discoverable',
    'accent_color',
    'icon_emoji',
    'privacy_level',
    'default_notifications',
    'slowmode_seconds',
    'updated_at'
  ];
  grant_list text;
begin
  select string_agg(quote_ident(column_name), ', ')
  into grant_list
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'conversations'
    and column_name = any(allowed_cols);

  revoke update on public.conversations from public, anon, authenticated;
  if grant_list is not null then
    execute format('grant update (%s) on public.conversations to authenticated', grant_list);
  end if;
  grant all on public.conversations to service_role;
end $$;

drop policy if exists "conversations_update_admin" on public.conversations;
create policy "conversations_update_admin"
  on public.conversations for update to authenticated
  using (
    type = 'group'
    and (
      created_by = public.get_my_profile_id()
      or public.has_group_role(id, public.get_my_profile_id(), array['owner', 'admin'])
    )
  )
  with check (
    type = 'group'
    and (
      created_by = public.get_my_profile_id()
      or public.has_group_role(id, public.get_my_profile_id(), array['owner', 'admin'])
    )
  );

do $$
begin
  if to_regprocedure('public.has_group_permission(uuid,uuid,text)') is not null then
    drop policy if exists "conversations_update_admin" on public.conversations;
    execute $pol$
      create policy "conversations_update_admin"
        on public.conversations for update to authenticated
        using (
          type = 'group'
          and (
            created_by = public.get_my_profile_id()
            or public.has_group_role(id, public.get_my_profile_id(), array['owner', 'admin'])
            or public.has_group_permission(id, public.get_my_profile_id(), 'edit_group_info')
            or public.has_group_permission(id, public.get_my_profile_id(), 'manage_group_settings')
          )
        )
        with check (
          type = 'group'
          and (
            created_by = public.get_my_profile_id()
            or public.has_group_role(id, public.get_my_profile_id(), array['owner', 'admin'])
            or public.has_group_permission(id, public.get_my_profile_id(), 'edit_group_info')
            or public.has_group_permission(id, public.get_my_profile_id(), 'manage_group_settings')
          )
        );
    $pol$;
  end if;
end $$;

revoke execute on function public.get_my_firebase_uid() from public, anon;
grant execute on function public.get_my_firebase_uid() to authenticated;

revoke execute on function public.has_group_role(uuid, uuid, text[]) from public, anon;
grant execute on function public.has_group_role(uuid, uuid, text[]) to authenticated;

notify pgrst, 'reload schema';

