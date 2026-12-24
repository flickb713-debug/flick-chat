-- ============================================================================
-- FLICK CHAT: Migration 030 — Group Permissions & sb_secret_ Service-Role Fix
--
-- SELF-CONTAINED, NON-DESTRUCTIVE & IDEMPOTENT:
--   Run this in Supabase SQL Editor if you encounter:
--     ERROR 42501: Permission denied: insufficient group permissions
--   especially after running Migration 009 on top of Migration 013 or when
--   using Supabase sb_secret_ service-role keys (where request.jwt.claim.role
--   is empty even though current_user = 'service_role').
--
-- SAFETY:
--   - Does NOT weaken access for non-members, banned users, or unauthorized roles.
--   - Keeps SECURITY INVOKER on all trigger functions.
--   - Uses safe jsonb checks so it works across 005, 009, 013, 027, 028, and 029.
--   - Never uses auth.uid(); binds identity via public.get_my_profile_id().
-- ============================================================================

-- 1. Repair has_group_role so creator/owner & whitespace/case variations work cleanly
create or replace function public.has_group_role(conv_id uuid, uid uuid, allowed_roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when conv_id is null or uid is null or allowed_roles is null then false
    when 'owner' = any(allowed_roles) and exists (
      select 1
      from public.conversations c
      where c.id = conv_id
        and c.type = 'group'
        and c.created_by = uid
    ) then true
    else exists (
      select 1
      from public.conversation_members cm
      where cm.conversation_id = conv_id
        and cm.user_id = uid
        and lower(trim(cm.role)) = any(allowed_roles)
    )
  end;
$$;

-- 2. Backfill owner membership rows for existing group creators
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

-- 3. Update has_group_permission (when Migration 009/029 group_roles exists)
do $$
begin
  if to_regclass('public.group_roles') is not null then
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
        mem_json jsonb;
        norm_role text;
        sys_perms jsonb;
        custom_perms jsonb;
        extra_role_ids text[];
        has_extra_perm boolean := false;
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

        if to_regprocedure('public.is_group_banned(uuid,uuid)') is not null
           and public.is_group_banned(conv_id, uid) then
          return false;
        end if;

        select exists (
          select 1 from public.conversations c
          where c.id = conv_id and c.type = 'group' and c.created_by = uid
        ) into is_creator_owner;

        if is_creator_owner then
          return true;
        end if;

        select cm.*
        into mem
        from public.conversation_members cm
        where cm.conversation_id = conv_id and cm.user_id = uid;

        if not found then
          return false;
        end if;

        mem_json := to_jsonb(mem);
        norm_role := lower(trim(coalesce(mem.role, 'member')));

        if norm_role = 'owner' then
          return true;
        end if;

        if perm = 'manage_announcements' and coalesce(mem.can_post_announcements, false) = true then
          return true;
        end if;

        select gr.permissions into sys_perms
        from public.group_roles gr
        where gr.conversation_id = conv_id and gr.slug = norm_role
        limit 1;

        if sys_perms is not null and (
          coalesce((sys_perms ->> 'administrator')::boolean, false) = true
          or coalesce((sys_perms ->> perm)::boolean, false) = true
        ) then
          return true;
        end if;

        if (mem_json ->> 'custom_role_id') is not null then
          select gr.permissions into custom_perms
          from public.group_roles gr
          where gr.id::text = (mem_json ->> 'custom_role_id')
            and gr.conversation_id = conv_id
          limit 1;

          if custom_perms is not null and (
            coalesce((custom_perms ->> 'administrator')::boolean, false) = true
            or coalesce((custom_perms ->> perm)::boolean, false) = true
          ) then
            return true;
          end if;
        end if;

        if jsonb_typeof(mem_json -> 'additional_role_ids') = 'array' then
          select array_agg(elem) into extra_role_ids
          from jsonb_array_elements_text(mem_json -> 'additional_role_ids') as elem;

          if extra_role_ids is not null and array_length(extra_role_ids, 1) > 0 then
            select exists (
              select 1
              from public.group_roles gr
              where gr.conversation_id = conv_id
                and gr.id::text = any(extra_role_ids)
                and (
                  coalesce((gr.permissions ->> 'administrator')::boolean, false) = true
                  or coalesce((gr.permissions ->> perm)::boolean, false) = true
                )
            ) into has_extra_perm;

            if has_extra_perm then
              return true;
            end if;
          end if;
        end if;

        if sys_perms is null then
          if norm_role = 'admin' then
            return true;
          elsif norm_role = 'moderator' and perm in ('manage_messages','delete_messages','pin_messages','invite_members','kick_members','manage_announcements','view_audit_log','mute_members') then
            return true;
          elsif norm_role = 'staff' and perm in ('pin_messages','invite_members','manage_announcements') then
            return true;
          end if;
        end if;

        return false;
      end;
      $body$;
    $fn$;
  end if;
end $$;

-- 4. Fix protect_conversation_immutable_columns (supports sb_secret_ keys, owner/admin, and all schema variants)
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

  -- Allow updated_at-only timestamp bumps without requiring owner/admin settings perms
  if (new_json - 'updated_at') is not distinct from (old_json - 'updated_at') then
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

  if me is null or old.type <> 'group' or not (
    old.created_by = me
    or public.has_group_role(old.id, me, array['owner', 'admin'])
    or coalesce(has_009_perm, false)
    or public.is_app_admin()
  ) then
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

-- 5. Fix protect_conversation_member_roles (supports sb_secret_ keys and owner recognition)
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
  caller_is_owner boolean := false;
  caller_can_roles boolean := false;
  caller_can_mute boolean := false;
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
  if me is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if new.conversation_id is distinct from old.conversation_id
     or new.user_id is distinct from old.user_id
     or new.joined_at is distinct from old.joined_at then
    raise exception 'Permission denied: membership keys are immutable'
      using errcode = '42501';
  end if;

  if (
    (new_json ->> 'last_read_at') is distinct from (old_json ->> 'last_read_at')
    or (new_json ->> 'muted') is distinct from (old_json ->> 'muted')
    or (new_json ->> 'notify_level') is distinct from (old_json ->> 'notify_level')
  ) and me <> old.user_id then
    raise exception 'Permission denied: only the member may update their own read state or notification preference'
      using errcode = '42501';
  end if;

  if (new_json ->> 'muted_until') is distinct from (old_json ->> 'muted_until')
     or (new_json ->> 'muted_reason') is distinct from (old_json ->> 'muted_reason') then
    if to_regprocedure('public.has_group_permission(uuid,uuid,text)') is not null then
      execute 'select public.has_group_permission($1, $2, $3)'
        into caller_can_mute
        using old.conversation_id, me, 'mute_members';
    else
      caller_can_mute := public.has_group_role(old.conversation_id, me, array['owner', 'admin', 'moderator']);
    end if;
    if not coalesce(caller_can_mute, false) or lower(trim(coalesce(old.role, ''))) = 'owner' then
      raise exception 'Permission denied: cannot mute this member' using errcode = '42501';
    end if;
  end if;

  if new.role is distinct from old.role
     or (new_json ->> 'custom_role_id') is distinct from (old_json ->> 'custom_role_id')
     or new.can_post_announcements is distinct from old.can_post_announcements then
    caller_is_owner := exists (
      select 1 from public.conversations c
      where c.id = old.conversation_id and c.type = 'group' and c.created_by = me
    ) or public.has_group_role(old.conversation_id, me, array['owner']);

    if caller_is_owner then
      caller_can_roles := true;
    elsif to_regprocedure('public.has_group_permission(uuid,uuid,text)') is not null then
      execute 'select public.has_group_permission($1, $2, $3)'
        into caller_can_roles
        using old.conversation_id, me, 'manage_roles';
    else
      caller_can_roles := public.has_group_role(old.conversation_id, me, array['admin']);
    end if;

    if not coalesce(caller_can_roles, false) then
      raise exception 'Permission denied: missing manage_roles permission'
        using errcode = '42501';
    end if;

    if not caller_is_owner then
      if lower(trim(coalesce(old.role, ''))) in ('owner', 'admin')
         or lower(trim(coalesce(new.role, ''))) in ('owner', 'admin') then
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

-- 6. Fix protect_message_immutable_columns (supports sb_secret_ keys safely across schemas)
create or replace function public.protect_message_immutable_columns()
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
  is_pin_only boolean := false;
  old_json jsonb := to_jsonb(old);
  new_json jsonb := to_jsonb(new);
  can_pin boolean := false;
  can_delete boolean := false;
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
  if me is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if old.deleted_at is not null then
    raise exception 'Permission denied: deleted messages cannot be modified'
      using errcode = '42501';
  end if;

  if new.id is distinct from old.id
     or new.conversation_id is distinct from old.conversation_id
     or (new_json ->> 'channel_id') is distinct from (old_json ->> 'channel_id')
     or new.sender_id is distinct from old.sender_id
     or new.message_type is distinct from old.message_type
     or new.reply_to_id is distinct from old.reply_to_id
     or (new_json ->> 'attachment_name') is distinct from (old_json ->> 'attachment_name')
     or (new_json ->> 'attachment_mime') is distinct from (old_json ->> 'attachment_mime')
     or (new_json ->> 'attachment_size') is distinct from (old_json ->> 'attachment_size')
     or (new_json ->> 'duration_seconds') is distinct from (old_json ->> 'duration_seconds')
     or (new_json ->> 'forwarded_from_id') is distinct from (old_json ->> 'forwarded_from_id')
     or (new_json ->> 'forwarded_from_name') is distinct from (old_json ->> 'forwarded_from_name')
     or new.created_at is distinct from old.created_at then
    raise exception 'Permission denied: message metadata cannot be altered'
      using errcode = '42501';
  end if;

  is_pin_only := (
    ((new_json ->> 'pinned_at') is distinct from (old_json ->> 'pinned_at')
     or (new_json ->> 'pinned_by') is distinct from (old_json ->> 'pinned_by'))
    and new.content is not distinct from old.content
    and new.attachment_url is not distinct from old.attachment_url
    and new.edited_at is not distinct from old.edited_at
    and new.deleted_at is not distinct from old.deleted_at
  );

  if is_pin_only then
    if to_regprocedure('public.has_group_permission(uuid,uuid,text)') is not null then
      execute 'select public.has_group_permission($1, $2, $3)'
        into can_pin
        using old.conversation_id, me, 'pin_messages';
    else
      can_pin := public.has_group_role(old.conversation_id, me, array['owner', 'admin', 'moderator', 'staff']);
    end if;
    if not coalesce(can_pin, false) then
      raise exception 'Permission denied: pin_messages permission required'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if (new_json ->> 'pinned_at') is distinct from (old_json ->> 'pinned_at')
     or (new_json ->> 'pinned_by') is distinct from (old_json ->> 'pinned_by') then
    raise exception 'Permission denied: pin changes require pin_messages permission'
      using errcode = '42501';
  end if;

  if me <> old.sender_id then
    if to_regprocedure('public.has_group_permission(uuid,uuid,text)') is not null then
      execute 'select public.has_group_permission($1, $2, $3) or public.has_group_permission($1, $2, $4)'
        into can_delete
        using old.conversation_id, me, 'delete_messages', 'manage_messages';
    else
      can_delete := public.has_group_role(old.conversation_id, me, array['owner', 'admin', 'moderator']);
    end if;

    if not coalesce(can_delete, false) then
      raise exception 'Permission denied: only the sender or authorized moderators can modify this message'
        using errcode = '42501';
    end if;

    if exists (
      select 1 from public.conversation_members sm
      where sm.conversation_id = old.conversation_id
        and sm.user_id = old.sender_id
        and lower(trim(sm.role)) = 'owner'
    ) and not public.has_group_role(old.conversation_id, me, array['owner']) then
      raise exception 'Permission denied: only the group owner can soft-delete an owner message'
        using errcode = '42501';
    end if;

    if not (
      new.deleted_at is not null
      and new.content = ''
      and new.attachment_url is null
      and new.edited_at is not distinct from old.edited_at
    ) then
      raise exception 'Permission denied: moderators may only soft-delete messages without modifying other fields'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_message_immutable_columns on public.messages;
create trigger trg_protect_message_immutable_columns
  before update on public.messages
  for each row execute function public.protect_message_immutable_columns();

revoke all on function public.protect_message_immutable_columns() from public, anon, authenticated;

-- 7. Re-assert column-level UPDATE grants on mutable conversation columns that exist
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
    'community_type',
    'server_tag',
    'member_visibility',
    'server_template',
    'theme_preset',
    'welcome_message',
    'member_rules',
    'allow_direct_messages',
    'allow_message_requests',
    'filter_unknown_members',
    'hide_muted_channels',
    'automod_enabled',
    'automod_blocked_words',
    'automod_anti_spam',
    'security_verification_level',
    'security_join_protection',
    'security_suspicious_alerts',
    'community_enabled',
    'inactive_channel_id',
    'inactive_timeout_seconds',
    'system_channel_id',
    'system_welcome_messages',
    'system_welcome_stickers',
    'system_boost_messages',
    'system_setup_tips',
    'show_boost_progress_bar',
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
  grant all on public.conversation_members to service_role;
  grant all on public.messages to service_role;
end $$;

-- 8. Re-create conversations_update_admin policy safely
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

revoke execute on function public.has_group_role(uuid, uuid, text[]) from public, anon;
grant execute on function public.has_group_role(uuid, uuid, text[]) to authenticated;

notify pgrst, 'reload schema';
