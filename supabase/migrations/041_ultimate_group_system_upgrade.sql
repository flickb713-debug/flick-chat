-- ============================================================================
-- FLICK CHAT: Migration 041 — 10X Ultimate Group System, Role Engine,
--             Notifications, Reports, Security Alerts, Privacy & AutoMod
--
-- SAFE & IDEMPOTENT:
--   • Extends existing tables cleanly (no duplicate role/channel/group tables).
--   • Preserves all existing users, groups, channels, roles, DMs & balances.
--   • Never uses auth.uid(); binds identity via public.get_my_profile_id().
-- ============================================================================

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pgcrypto') then
    create extension if not exists pgcrypto;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 1. EXTEND group_roles (Role Description)
-- ----------------------------------------------------------------------------
alter table public.group_roles
  add column if not exists description text not null default '',
  add column if not exists updated_at timestamptz not null default now();

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'group_roles_description_len_check'
      and conrelid = 'public.group_roles'::regclass
  ) then
    alter table public.group_roles
      add constraint group_roles_description_len_check
      check (char_length(description) <= 300);
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 2. EXTEND group_channels (Inactive Tracking & Safe Non-Destructive Archive)
-- ----------------------------------------------------------------------------
alter table public.group_channels
  add column if not exists is_archived boolean not null default false,
  add column if not exists archived_at timestamptz,
  add column if not exists last_activity_at timestamptz not null default now();

create index if not exists idx_group_channels_activity
  on public.group_channels (conversation_id, is_archived, last_activity_at desc);

-- ----------------------------------------------------------------------------
-- 3. EXTEND conversations (Highest Security, Random Welcome Templates,
--    Inactive Channel Warning/Archive, AutoMod Config, Speech Alerts Config)
-- ----------------------------------------------------------------------------
alter table public.conversations
  add column if not exists security_verification_level text not null default 'none',
  add column if not exists welcome_templates jsonb not null default '[]'::jsonb,
  add column if not exists welcome_random_enabled boolean not null default false,
  add column if not exists inactive_warning_seconds integer not null default 300,
  add column if not exists inactive_auto_archive boolean not null default false,
  add column if not exists automod_config jsonb not null default '{}'::jsonb,
  add column if not exists speech_alerts_config jsonb not null default '{}'::jsonb;

do $$
declare
  con_rec record;
begin
  for con_rec in
    select conname
    from pg_constraint
    where conrelid = 'public.conversations'::regclass
      and contype = 'c'
      and (
        conname = 'conversations_verification_level_check'
        or pg_get_constraintdef(oid) ilike '%security_verification_level%'
      )
  loop
    execute format('alter table public.conversations drop constraint if exists %I', con_rec.conname);
  end loop;

  alter table public.conversations
    add constraint conversations_verification_level_check
    check (security_verification_level in ('none', 'low', 'medium', 'high', 'highest'));
end $$;

-- ----------------------------------------------------------------------------
-- 4. EXTEND conversation_members (Nothing Notify Level, Unmute Restore,
--    Speech Alerts Opt-In, Security Restriction)
-- ----------------------------------------------------------------------------
alter table public.conversation_members
  add column if not exists previous_notify_level text not null default 'all',
  add column if not exists speech_alerts_enabled boolean not null default true,
  add column if not exists is_restricted boolean not null default false;

-- Normalize any legacy 'none' value to 'nothing' before constraint update
update public.conversation_members
set notify_level = 'nothing'
where notify_level = 'none';

update public.conversation_members
set previous_notify_level = 'all'
where previous_notify_level not in ('all', 'mentions', 'nothing');

do $$
declare
  con_rec record;
begin
  for con_rec in
    select conname
    from pg_constraint
    where conrelid = 'public.conversation_members'::regclass
      and contype = 'c'
      and (
        conname in ('conversation_members_notify_level_check', 'conversation_members_previous_notify_level_check')
        or pg_get_constraintdef(oid) ilike '%notify_level%'
      )
  loop
    execute format('alter table public.conversation_members drop constraint if exists %I', con_rec.conname);
  end loop;

  alter table public.conversation_members
    add constraint conversation_members_notify_level_check
    check (notify_level in ('all', 'mentions', 'nothing', 'mute'));

  alter table public.conversation_members
    add constraint conversation_members_previous_notify_level_check
    check (previous_notify_level in ('all', 'mentions', 'nothing'));
end $$;

-- ----------------------------------------------------------------------------
-- 5. EXTEND channel_notification_prefs ('nothing' + previous_notify_level)
-- ----------------------------------------------------------------------------
do $$
declare
  con_rec record;
begin
  if to_regclass('public.channel_notification_prefs') is not null then
    alter table public.channel_notification_prefs
      add column if not exists previous_notify_level text not null default 'all';

    for con_rec in
      select conname
      from pg_constraint
      where conrelid = 'public.channel_notification_prefs'::regclass
        and contype = 'c'
        and pg_get_constraintdef(oid) ilike '%notify_level%'
    loop
      execute format('alter table public.channel_notification_prefs drop constraint if exists %I', con_rec.conname);
    end loop;

    alter table public.channel_notification_prefs
      add constraint channel_notification_prefs_notify_level_check
      check (notify_level in ('all', 'mentions', 'nothing', 'mute'));

    alter table public.channel_notification_prefs
      add constraint channel_notification_prefs_previous_level_check
      check (previous_notify_level in ('all', 'mentions', 'nothing'));
  end if;
end $$;

-- Refresh protect_conversation_member_roles() so self-updates cover
-- hide_muted_channels, previous_notify_level & speech_alerts_enabled while locking
-- nickname, verification, restriction & multi-role columns to moderators/admins.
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
  caller_can_nick boolean := false;
  caller_can_security boolean := false;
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
    or (new_json ->> 'previous_notify_level') is distinct from (old_json ->> 'previous_notify_level')
    or (new_json ->> 'hide_muted_channels') is distinct from (old_json ->> 'hide_muted_channels')
    or (new_json ->> 'speech_alerts_enabled') is distinct from (old_json ->> 'speech_alerts_enabled')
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

  if (new_json ->> 'nickname') is distinct from (old_json ->> 'nickname') then
    if me <> old.user_id then
      if to_regprocedure('public.has_group_permission(uuid,uuid,text)') is not null then
        execute 'select public.has_group_permission($1, $2, $3) or public.has_group_permission($1, $2, $4)'
          into caller_can_nick
          using old.conversation_id, me, 'change_nicknames', 'manage_members';
      else
        caller_can_nick := public.has_group_role(old.conversation_id, me, array['owner', 'admin', 'moderator']);
      end if;
      if not coalesce(caller_can_nick, false) then
        raise exception 'Permission denied: cannot change another member nickname' using errcode = '42501';
      end if;
    end if;
  end if;

  if (new_json ->> 'is_verified') is distinct from (old_json ->> 'is_verified')
     or (new_json ->> 'is_restricted') is distinct from (old_json ->> 'is_restricted') then
    if to_regprocedure('public.has_group_permission(uuid,uuid,text)') is not null then
      execute 'select public.has_group_permission($1, $2, $3) or public.has_group_permission($1, $2, $4)'
        into caller_can_security
        using old.conversation_id, me, 'manage_security', 'manage_members';
    else
      caller_can_security := public.has_group_role(old.conversation_id, me, array['owner', 'admin']);
    end if;
    if not coalesce(caller_can_security, false) then
      raise exception 'Permission denied: cannot verify or restrict member' using errcode = '42501';
    end if;
  end if;

  if new.role is distinct from old.role
     or (new_json ->> 'custom_role_id') is distinct from (old_json ->> 'custom_role_id')
     or (new_json -> 'additional_role_ids') is distinct from (old_json -> 'additional_role_ids')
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

-- Ensure helper functions exist when Migration 041 runs directly on base schema
do $$
begin
  if to_regprocedure('public.is_app_admin()') is null then
    execute $fn$
      create or replace function public.is_app_admin()
      returns boolean
      language sql
      stable
      security definer
      set search_path = ''
      as $body$
        select exists (
          select 1
          from public.profiles p
          where p.id = public.get_my_profile_id()
            and (to_jsonb(p) ->> 'app_role') = 'admin'
        );
      $body$;
    $fn$;
    revoke execute on function public.is_app_admin() from public;
    grant execute on function public.is_app_admin() to authenticated, anon;
  end if;

  if to_regprocedure('public.has_group_permission(uuid,uuid,text)') is null then
    execute $fn$
      create or replace function public.has_group_permission(conv_id uuid, uid uuid, perm text)
      returns boolean
      language plpgsql
      stable
      security definer
      set search_path = ''
      as $body$
      declare
        mem record;
        mem_json jsonb;
        norm_role text;
        sys_perms jsonb;
        custom_perms jsonb;
        extra_role_ids text[];
        has_extra_perm boolean := false;
      begin
        if conv_id is null or uid is null or perm is null then
          return false;
        end if;
        if exists (
          select 1 from public.conversations c
          where c.id = conv_id and c.type = 'group' and c.created_by = uid
        ) then
          return true;
        end if;
        select cm.* into mem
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
              select 1 from public.group_roles gr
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
        return false;
      end;
      $body$;
    $fn$;
    revoke execute on function public.has_group_permission(uuid, uuid, text) from public, anon;
    grant execute on function public.has_group_permission(uuid, uuid, text) to authenticated;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 6. EXTEND reports (Full Multi-Target Workflow, Evidence & Duplicate Guard)
-- ----------------------------------------------------------------------------
alter table public.reports
  add column if not exists conversation_id uuid references public.conversations(id) on delete cascade,
  add column if not exists target_channel_id uuid references public.group_channels(id) on delete set null,
  add column if not exists target_type text not null default 'user',
  add column if not exists description text not null default '',
  add column if not exists evidence_url text,
  add column if not exists resolution_note text,
  add column if not exists resolved_by uuid references public.profiles(id) on delete set null,
  add column if not exists resolved_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

do $$
declare
  con_rec record;
begin
  for con_rec in
    select conname
    from pg_constraint
    where conrelid = 'public.reports'::regclass
      and contype = 'c'
      and (
        conname in ('reports_status_check', 'reports_target_type_check')
        or pg_get_constraintdef(oid) ilike '%status%'
        or pg_get_constraintdef(oid) ilike '%target_type%'
      )
  loop
    execute format('alter table public.reports drop constraint if exists %I', con_rec.conname);
  end loop;

  alter table public.reports
    add constraint reports_target_type_check
    check (target_type in ('user', 'message', 'group', 'channel'));

  alter table public.reports
    add constraint reports_status_check
    check (status in ('open', 'pending', 'under_review', 'reviewed', 'resolved', 'rejected', 'dismissed'));
end $$;

create unique index if not exists idx_reports_no_duplicate_active
  on public.reports (
    reporter_id,
    target_type,
    coalesce(
      target_message_id::text,
      target_user_id::text,
      target_channel_id::text,
      conversation_id::text,
      ''
    )
  )
  where status in ('open', 'pending', 'under_review');

create index if not exists idx_reports_conv_status_created
  on public.reports (conversation_id, status, created_at desc);

drop trigger if exists trg_reports_updated_at on public.reports;
create trigger trg_reports_updated_at
  before update on public.reports
  for each row execute function public.set_updated_at();

alter table public.reports enable row level security;

drop policy if exists "reports_select_own" on public.reports;
drop policy if exists "reports_select_own_or_group_mod" on public.reports;
create policy "reports_select_own_or_group_mod"
  on public.reports for select to authenticated
  using (
    reporter_id = public.get_my_profile_id()
    or public.is_app_admin()
    or (
      conversation_id is not null
      and (
        public.has_group_permission(conversation_id, public.get_my_profile_id(), 'manage_messages')
        or public.has_group_permission(conversation_id, public.get_my_profile_id(), 'manage_security')
      )
    )
  );

drop policy if exists "reports_update_group_mod_or_admin" on public.reports;
create policy "reports_update_group_mod_or_admin"
  on public.reports for update to authenticated
  using (
    public.is_app_admin()
    or (
      conversation_id is not null
      and (
        public.has_group_permission(conversation_id, public.get_my_profile_id(), 'manage_messages')
        or public.has_group_permission(conversation_id, public.get_my_profile_id(), 'manage_security')
      )
    )
  )
  with check (
    public.is_app_admin()
    or (
      conversation_id is not null
      and (
        public.has_group_permission(conversation_id, public.get_my_profile_id(), 'manage_messages')
        or public.has_group_permission(conversation_id, public.get_my_profile_id(), 'manage_security')
      )
    )
  );

grant select, insert, update on public.reports to authenticated;

-- ----------------------------------------------------------------------------
-- 7. NEW TABLE: group_security_alerts (Suspicious Activity, Raid & AutoMod)
-- ----------------------------------------------------------------------------
create table if not exists public.group_security_alerts (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  alert_type text not null,
  severity text not null default 'medium'
    check (severity in ('low', 'medium', 'high', 'critical')),
  title text not null,
  details jsonb not null default '{}'::jsonb,
  status text not null default 'open'
    check (status in ('open', 'acknowledged', 'resolved')),
  resolved_by uuid references public.profiles(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_group_security_alerts_lookup
  on public.group_security_alerts (conversation_id, status, created_at desc);

drop trigger if exists trg_group_security_alerts_updated_at on public.group_security_alerts;
create trigger trg_group_security_alerts_updated_at
  before update on public.group_security_alerts
  for each row execute function public.set_updated_at();

alter table public.group_security_alerts enable row level security;

drop policy if exists "group_security_alerts_select_mod" on public.group_security_alerts;
create policy "group_security_alerts_select_mod"
  on public.group_security_alerts for select to authenticated
  using (
    public.has_group_permission(conversation_id, public.get_my_profile_id(), 'manage_security')
    or public.has_group_permission(conversation_id, public.get_my_profile_id(), 'view_audit_log')
  );

drop policy if exists "group_security_alerts_update_mod" on public.group_security_alerts;
create policy "group_security_alerts_update_mod"
  on public.group_security_alerts for update to authenticated
  using (public.has_group_permission(conversation_id, public.get_my_profile_id(), 'manage_security'))
  with check (public.has_group_permission(conversation_id, public.get_my_profile_id(), 'manage_security'));

grant select, update on public.group_security_alerts to authenticated;

-- ----------------------------------------------------------------------------
-- 8. NEW TABLE: dm_message_requests (Privacy & Message Request Queue)
-- ----------------------------------------------------------------------------
create table if not exists public.dm_message_requests (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  source_group_id uuid references public.conversations(id) on delete set null,
  conversation_id uuid references public.conversations(id) on delete set null,
  initial_message text not null default '',
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'blocked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint dm_message_requests_no_self check (sender_id <> recipient_id),
  unique (sender_id, recipient_id)
);

create index if not exists idx_dm_message_requests_recipient
  on public.dm_message_requests (recipient_id, status, updated_at desc);

drop trigger if exists trg_dm_message_requests_updated_at on public.dm_message_requests;
create trigger trg_dm_message_requests_updated_at
  before update on public.dm_message_requests
  for each row execute function public.set_updated_at();

alter table public.dm_message_requests enable row level security;

drop policy if exists "dm_message_requests_select_involved" on public.dm_message_requests;
create policy "dm_message_requests_select_involved"
  on public.dm_message_requests for select to authenticated
  using (
    sender_id = public.get_my_profile_id()
    or recipient_id = public.get_my_profile_id()
  );

drop policy if exists "dm_message_requests_insert_sender" on public.dm_message_requests;
create policy "dm_message_requests_insert_sender"
  on public.dm_message_requests for insert to authenticated
  with check (sender_id = public.get_my_profile_id());

drop policy if exists "dm_message_requests_update_involved" on public.dm_message_requests;
create policy "dm_message_requests_update_involved"
  on public.dm_message_requests for update to authenticated
  using (
    sender_id = public.get_my_profile_id()
    or recipient_id = public.get_my_profile_id()
  )
  with check (
    sender_id = public.get_my_profile_id()
    or recipient_id = public.get_my_profile_id()
  );

grant select, insert, update on public.dm_message_requests to authenticated;

-- ----------------------------------------------------------------------------
-- 9. NOTIFICATION TRIGGER UPGRADE (Respects Nothing + Channel Overrides + All)
-- ----------------------------------------------------------------------------
create or replace function public.notify_on_new_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  conv_type text;
  conv_name text;
  sender_name text;
  member_rec record;
  eff_level text;
  is_mentioned boolean;
  mentions_all boolean;
begin
  if new.message_type = 'system' then
    return new;
  end if;

  select type, name into conv_type, conv_name from public.conversations where id = new.conversation_id;
  select display_name into sender_name from public.profiles where id = new.sender_id;

  if conv_type = 'dm' then
    for member_rec in
      select cm.user_id, coalesce(cm.notify_level, 'all') as grp_level, cm.muted
      from public.conversation_members cm
      where cm.conversation_id = new.conversation_id
        and cm.user_id <> new.sender_id
        and cm.muted = false
        and coalesce(cm.notify_level, 'all') not in ('mute', 'nothing')
    loop
      insert into public.notifications (user_id, actor_id, type, title, body, entity_id)
      values (
        member_rec.user_id,
        new.sender_id,
        'dm_message',
        coalesce(sender_name, 'Direct Message'),
        left(coalesce(nullif(new.content, ''), 'Sent an attachment'), 140),
        new.conversation_id
      );
    end loop;
  elsif conv_type = 'group' then
    mentions_all := position('@everyone' in lower(coalesce(new.content, ''))) > 0
      or position('@here' in lower(coalesce(new.content, ''))) > 0;

    for member_rec in
      select
        cm.user_id,
        p.display_name,
        p.username,
        cm.muted,
        coalesce(cm.notify_level, 'all') as group_notify_level,
        cnp.notify_level as channel_notify_level
      from public.conversation_members cm
      join public.profiles p on p.id = cm.user_id
      left join public.channel_notification_prefs cnp
        on cnp.channel_id = new.channel_id
       and cnp.user_id = cm.user_id
      where cm.conversation_id = new.conversation_id
        and cm.user_id <> new.sender_id
    loop
      -- Per-user group mute / nothing blocks all alerts cleanly
      if member_rec.muted = true or member_rec.group_notify_level in ('mute', 'nothing') then
        continue;
      end if;

      eff_level := coalesce(member_rec.channel_notify_level, member_rec.group_notify_level, 'all');
      if eff_level in ('mute', 'nothing') then
        continue;
      end if;

      is_mentioned := mentions_all
        or position('@' || lower(coalesce(member_rec.display_name, '')) in lower(coalesce(new.content, ''))) > 0
        or (
          nullif(member_rec.username, '') is not null
          and position('@' || lower(member_rec.username) in lower(coalesce(new.content, ''))) > 0
        );

      if eff_level = 'mentions' and not is_mentioned then
        continue;
      end if;

      if is_mentioned then
        insert into public.notifications (user_id, actor_id, type, title, body, entity_id)
        values (
          member_rec.user_id,
          new.sender_id,
          'mention',
          'Mentioned in ' || coalesce(conv_name, 'Group'),
          coalesce(sender_name, 'A member') || ': ' || left(coalesce(nullif(new.content, ''), 'Sent an attachment'), 120),
          new.conversation_id
        );
      elsif eff_level = 'all' then
        insert into public.notifications (user_id, actor_id, type, title, body, entity_id)
        values (
          member_rec.user_id,
          new.sender_id,
          'system',
          coalesce(conv_name, 'Group'),
          coalesce(sender_name, 'Member') || ': ' || left(coalesce(nullif(new.content, ''), 'Sent an attachment'), 120),
          new.conversation_id
        );
      end if;
    end loop;
  end if;

  return new;
end;
$$;

revoke all on function public.notify_on_new_message() from public, anon, authenticated;

-- Keep group_channels.last_activity_at updated on message insert
create or replace function public.touch_channel_activity_on_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.channel_id is not null then
    update public.group_channels
    set last_activity_at = new.created_at
    where id = new.channel_id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_touch_channel_activity_on_message on public.messages;
create trigger trg_touch_channel_activity_on_message
  after insert on public.messages
  for each row execute function public.touch_channel_activity_on_message();

revoke all on function public.touch_channel_activity_on_message() from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 10. PERFORMANCE INDEXES & REALTIME
-- ----------------------------------------------------------------------------
create index if not exists idx_conversation_members_custom_role
  on public.conversation_members (conversation_id, custom_role_id)
  where custom_role_id is not null;

create index if not exists idx_conversation_members_additional_roles_gin
  on public.conversation_members using gin (additional_role_ids);

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update, delete on
      public.reports,
      public.group_security_alerts,
      public.dm_message_requests
    to service_role;
  end if;
end $$;

alter table public.group_security_alerts replica identity full;
alter table public.dm_message_requests replica identity full;

do $$
declare
  tbl text;
  realtime_tables text[] := array[
    'group_security_alerts',
    'dm_message_requests',
    'reports'
  ];
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach tbl in array realtime_tables loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = tbl
      ) then
        begin
          execute format('alter publication supabase_realtime add table public.%I', tbl);
        exception when duplicate_object or undefined_object or insufficient_privilege then
          null;
        end;
      end if;
    end loop;
  end if;
end $$;

notify pgrst, 'reload schema';
