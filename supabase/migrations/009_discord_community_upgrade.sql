-- ============================================================================
-- FLICK CHAT: Migration 009 — Discord-Inspired Community, Channels, Roles,
--             Invites, Moderation, Audit Logs & Hardened RLS Policies
--
-- NON-DESTRUCTIVE & IDEMPOTENT:
--   - Preserves all existing users, profiles, friendships, groups, & messages.
--   - Never uses auth.uid(); binds Firebase JWT via public.get_my_profile_id().
--   - Never touches storage.objects DDL.
--   - Enforces least-privilege RLS, private channel isolation, ban blocks,
--     and owner/admin-protected verification badges.
-- ============================================================================

create extension if not exists pgcrypto;

-- 0. Ensure prerequisite helper functions exist (safe fallback if 005/014 were partially applied)
do $$
begin
  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'set_updated_at'
  ) then
    execute $fn$
      create or replace function public.set_updated_at()
      returns trigger
      language plpgsql
      as $body$
      begin
        new.updated_at = now();
        return new;
      end;
      $body$;
    $fn$;
  end if;

  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'get_my_profile_id'
  ) then
    execute $fn$
      create or replace function public.get_my_profile_id()
      returns uuid
      language sql
      stable
      security definer
      set search_path = ''
      as $body$
        select p.id from public.profiles p
        where p.firebase_uid = coalesce(
          case
            when left(ltrim(coalesce(current_setting('request.jwt.claims', true), '')), 1) = '{'
            then (current_setting('request.jwt.claims', true)::jsonb ->> 'sub')
            else null
          end,
          nullif(current_setting('request.jwt.claim.sub', true), '')
        )
        limit 1;
      $body$;
    $fn$;
  end if;

  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'is_app_admin'
  ) then
    execute $fn$
      create or replace function public.is_app_admin()
      returns boolean
      language sql
      stable
      security definer
      set search_path = ''
      as $body$
        select exists (
          select 1 from public.profiles p
          where p.id = public.get_my_profile_id()
            and p.app_role = 'admin'
        );
      $body$;
    $fn$;
  end if;

  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'is_conversation_member'
  ) then
    execute $fn$
      create or replace function public.is_conversation_member(conv_id uuid, uid uuid)
      returns boolean
      language sql
      stable
      security definer
      set search_path = ''
      as $body$
        select exists (
          select 1 from public.conversation_members cm
          where cm.conversation_id = conv_id and cm.user_id = uid
        );
      $body$;
    $fn$;
  end if;

  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'has_group_role'
  ) then
    execute $fn$
      create or replace function public.has_group_role(conv_id uuid, uid uuid, allowed_roles text[])
      returns boolean
      language sql
      stable
      security definer
      set search_path = ''
      as $body$
        select exists (
          select 1 from public.conversation_members cm
          where cm.conversation_id = conv_id
            and cm.user_id = uid
            and cm.role = any(allowed_roles)
        );
      $body$;
    $fn$;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 1. EXTEND CONVERSATIONS WITH COMMUNITY, DISCOVERY & PRIVACY METADATA
-- ----------------------------------------------------------------------------
alter table public.conversations add column if not exists category text not null default 'Gaming';
alter table public.conversations add column if not exists is_verified boolean not null default false;
alter table public.conversations add column if not exists is_featured boolean not null default false;
alter table public.conversations add column if not exists require_approval boolean not null default false;
alter table public.conversations add column if not exists discoverable boolean not null default true;
alter table public.conversations add column if not exists accent_color text not null default '#FFFFFF';
alter table public.conversations add column if not exists icon_emoji text;
alter table public.conversations add column if not exists privacy_level text not null default 'open';
alter table public.conversations add column if not exists default_notifications text not null default 'all';
alter table public.conversations add column if not exists slowmode_seconds integer not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'conversations_privacy_level_check'
      and conrelid = 'public.conversations'::regclass
  ) then
    alter table public.conversations
      add constraint conversations_privacy_level_check
      check (privacy_level in ('open', 'approval', 'invite_only'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'conversations_default_notifications_check'
      and conrelid = 'public.conversations'::regclass
  ) then
    alter table public.conversations
      add constraint conversations_default_notifications_check
      check (default_notifications in ('all', 'mentions', 'none'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'conversations_slowmode_check'
      and conrelid = 'public.conversations'::regclass
  ) then
    alter table public.conversations
      add constraint conversations_slowmode_check
      check (slowmode_seconds >= 0 and slowmode_seconds <= 21600);
  end if;
end $$;

create index if not exists idx_conversations_discover
  on public.conversations (type, is_public, discoverable, is_featured, category);

-- ----------------------------------------------------------------------------
-- 2. CUSTOM ROLES & PERMISSIONS (group_roles) + MEMBER EXTENSIONS
-- ----------------------------------------------------------------------------
create table if not exists public.group_roles (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 32),
  slug text not null check (slug ~ '^[a-z0-9_-]{2,32}$'),
  color text not null default '#B3B3B3',
  position integer not null default 10,
  is_system boolean not null default false,
  permissions jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (conversation_id, slug)
);

create index if not exists idx_group_roles_conv on public.group_roles (conversation_id, position asc);

-- Extend conversation_members role constraint to include 'staff'
do $$
declare
  con_rec record;
begin
  for con_rec in
    select conname
    from pg_constraint
    where conrelid = 'public.conversation_members'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format('alter table public.conversation_members drop constraint if exists %I', con_rec.conname);
  end loop;
end $$;

alter table public.conversation_members
  add constraint conversation_members_role_check
  check (role in ('owner', 'admin', 'moderator', 'staff', 'member'));

alter table public.conversation_members add column if not exists custom_role_id uuid references public.group_roles(id) on delete set null;
alter table public.conversation_members add column if not exists muted_until timestamptz;
alter table public.conversation_members add column if not exists muted_reason text;
alter table public.conversation_members add column if not exists notify_level text not null default 'all';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'conversation_members_notify_level_check'
      and conrelid = 'public.conversation_members'::regclass
  ) then
    alter table public.conversation_members
      add constraint conversation_members_notify_level_check
      check (notify_level in ('all', 'mentions', 'mute'));
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 3. CHANNELS, CHANNEL READS, INVITES, BANS, JOIN REQUESTS, AUDIT LOGS
-- ----------------------------------------------------------------------------
create table if not exists public.group_channels (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 48),
  slug text not null check (slug ~ '^[a-z0-9_-]{1,48}$'),
  description text not null default '' check (char_length(description) <= 240),
  channel_type text not null default 'text',
  position integer not null default 0,
  is_private boolean not null default false,
  allowed_roles text[] not null default array['owner', 'admin', 'moderator', 'staff', 'member']::text[],
  is_readonly boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (conversation_id, slug)
);

-- Ensure channel_type constraint supports both 009 and 028/029 channel types ('memes' included)
do $$
declare
  con_rec record;
begin
  for con_rec in
    select conname
    from pg_constraint
    where conrelid = 'public.group_channels'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%channel_type%'
  loop
    execute format('alter table public.group_channels drop constraint if exists %I', con_rec.conname);
  end loop;
  alter table public.group_channels
    add constraint group_channels_channel_type_check
    check (channel_type in ('general', 'text', 'announcement', 'media', 'memes', 'staff', 'voice'));
end $$;

create index if not exists idx_group_channels_conv on public.group_channels (conversation_id, position asc);

create table if not exists public.channel_reads (
  channel_id uuid not null references public.group_channels(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (channel_id, user_id)
);

create index if not exists idx_channel_reads_user on public.channel_reads (user_id);

create table if not exists public.group_invites (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  token text not null unique check (char_length(trim(token)) between 4 and 32),
  created_by uuid references public.profiles(id) on delete set null,
  max_uses integer check (max_uses is null or max_uses > 0),
  uses_count integer not null default 0 check (uses_count >= 0),
  expires_at timestamptz,
  is_revoked boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_group_invites_conv on public.group_invites (conversation_id, created_at desc);

create table if not exists public.group_bans (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  banned_by uuid references public.profiles(id) on delete set null,
  reason text not null default '' check (char_length(reason) <= 300),
  created_at timestamptz not null default now(),
  unique (conversation_id, user_id)
);

create index if not exists idx_group_bans_conv on public.group_bans (conversation_id);

create table if not exists public.group_join_requests (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  message text not null default '' check (char_length(message) <= 300),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (conversation_id, user_id)
);

create index if not exists idx_group_join_requests_conv on public.group_join_requests (conversation_id, status, created_at desc);

create table if not exists public.group_audit_logs (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null check (char_length(trim(action)) between 2 and 64),
  target_type text not null default 'group',
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_group_audit_logs_conv on public.group_audit_logs (conversation_id, created_at desc);

-- ----------------------------------------------------------------------------
-- 4. EXTEND MESSAGES & REPORTS (CHANNEL SCOPING, PINS, FORWARDS, FILES)
-- ----------------------------------------------------------------------------
alter table public.messages add column if not exists channel_id uuid references public.group_channels(id) on delete set null;
alter table public.messages add column if not exists pinned_at timestamptz;
alter table public.messages add column if not exists pinned_by uuid references public.profiles(id) on delete set null;
alter table public.messages add column if not exists forwarded_from_id uuid references public.messages(id) on delete set null;
alter table public.messages add column if not exists forwarded_from_name text;

do $$
declare
  con_rec record;
begin
  for con_rec in
    select conname
    from pg_constraint
    where conrelid = 'public.messages'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%message_type%'
  loop
    execute format('alter table public.messages drop constraint if exists %I', con_rec.conname);
  end loop;
end $$;

-- Preserve 'gif' and 'sticker' from Migration 026 so re-running 009 never breaks media messages
alter table public.messages
  add constraint messages_message_type_check
  check (message_type in ('text', 'image', 'video', 'voice', 'gif', 'sticker', 'file', 'announcement', 'system'));

create index if not exists idx_messages_channel_created
  on public.messages (conversation_id, channel_id, created_at desc);
create index if not exists idx_messages_pinned
  on public.messages (conversation_id, pinned_at desc)
  where pinned_at is not null;

do $$
begin
  if to_regclass('public.reports') is not null then
    alter table public.reports add column if not exists conversation_id uuid references public.conversations(id) on delete cascade;
    alter table public.reports add column if not exists resolution_note text;
    alter table public.reports add column if not exists resolved_by uuid references public.profiles(id) on delete set null;
    alter table public.reports add column if not exists resolved_at timestamptz;
    create index if not exists idx_reports_conv on public.reports (conversation_id, status, created_at desc);
  end if;
end $$;

-- Optional safe storage bucket mime update so chat-media accepts PDF/TXT/CSV/JSON/ZIP/Docs
do $$
begin
  update storage.buckets
  set allowed_mime_types = array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'video/mp4',
    'video/webm',
    'video/quicktime',
    'audio/webm',
    'audio/mp4',
    'audio/ogg',
    'audio/mpeg',
    'audio/wav',
    'application/pdf',
    'text/plain',
    'text/csv',
    'text/markdown',
    'application/json',
    'application/zip',
    'application/x-zip-compressed',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ]
  where id = 'chat-media';
exception when insufficient_privilege or undefined_table or undefined_column then
  null;
end $$;

-- ----------------------------------------------------------------------------
-- 5. SEED DEFAULT ROLES & CHANNELS FOR ALL EXISTING GROUPS (NON-DESTRUCTIVE)
-- ----------------------------------------------------------------------------
create or replace function public.seed_group_defaults(conv_id uuid, creator_id uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  general_channel_id uuid;
begin
  if conv_id is null then
    return;
  end if;

  insert into public.group_roles (conversation_id, name, slug, color, position, is_system, permissions)
  values
    (
      conv_id, 'Owner', 'owner', '#FFFFFF', 1, true,
      '{"manage_messages":true,"delete_messages":true,"pin_messages":true,"manage_members":true,"invite_members":true,"kick_members":true,"ban_members":true,"manage_channels":true,"manage_roles":true,"edit_group_info":true,"manage_group_settings":true,"manage_announcements":true,"view_audit_log":true,"mute_members":true}'::jsonb
    ),
    (
      conv_id, 'Admin', 'admin', '#E5E5E5', 2, true,
      '{"manage_messages":true,"delete_messages":true,"pin_messages":true,"manage_members":true,"invite_members":true,"kick_members":true,"ban_members":true,"manage_channels":true,"manage_roles":true,"edit_group_info":true,"manage_group_settings":true,"manage_announcements":true,"view_audit_log":true,"mute_members":true}'::jsonb
    ),
    (
      conv_id, 'Moderator', 'moderator', '#CCCCCC', 3, true,
      '{"manage_messages":true,"delete_messages":true,"pin_messages":true,"manage_members":false,"invite_members":true,"kick_members":true,"ban_members":false,"manage_channels":false,"manage_roles":false,"edit_group_info":false,"manage_group_settings":false,"manage_announcements":true,"view_audit_log":true,"mute_members":true}'::jsonb
    ),
    (
      conv_id, 'Staff', 'staff', '#A0A0A0', 4, true,
      '{"manage_messages":false,"delete_messages":false,"pin_messages":true,"manage_members":false,"invite_members":true,"kick_members":false,"ban_members":false,"manage_channels":false,"manage_roles":false,"edit_group_info":false,"manage_group_settings":false,"manage_announcements":true,"view_audit_log":false,"mute_members":false}'::jsonb
    ),
    (
      conv_id, 'Member', 'member', '#888888', 5, true,
      '{"manage_messages":false,"delete_messages":false,"pin_messages":false,"manage_members":false,"invite_members":false,"kick_members":false,"ban_members":false,"manage_channels":false,"manage_roles":false,"edit_group_info":false,"manage_group_settings":false,"manage_announcements":false,"view_audit_log":false,"mute_members":false}'::jsonb
    )
  on conflict (conversation_id, slug) do nothing;

  insert into public.group_channels (
    conversation_id, name, slug, description, channel_type, position, is_private, allowed_roles, is_readonly
  )
  values
    (
      conv_id, 'general', 'general', 'Main community chat & squad lobby', 'general', 0, false,
      array['owner','admin','moderator','staff','member']::text[], false
    ),
    (
      conv_id, 'announcements', 'announcements', 'Official squad updates and match schedules', 'announcement', 1, false,
      array['owner','admin','moderator','staff','member']::text[], true
    ),
    (
      conv_id, 'media-clips', 'media-clips', 'Screenshots, highlights, files, and loadouts', 'media', 2, false,
      array['owner','admin','moderator','staff','member']::text[], false
    ),
    (
      conv_id, 'staff-room', 'staff-room', 'Private moderation & community ops coordination', 'staff', 3, true,
      array['owner','admin','moderator','staff']::text[], false
    ),
    (
      conv_id, 'voice-lobby', 'voice-lobby', 'Live squad voice comms channel', 'voice', 4, false,
      array['owner','admin','moderator','staff','member']::text[], false
    )
  on conflict (conversation_id, slug) do nothing;

  select id into general_channel_id
  from public.group_channels
  where conversation_id = conv_id and slug = 'general'
  limit 1;

  if general_channel_id is not null then
    update public.messages
    set channel_id = general_channel_id
    where conversation_id = conv_id and channel_id is null;
  end if;

  -- Preserve existing conversation invite_code inside group_invites
  insert into public.group_invites (conversation_id, token, created_by)
  select c.id, c.invite_code, coalesce(creator_id, c.created_by)
  from public.conversations c
  where c.id = conv_id
    and c.invite_code is not null
  on conflict (token) do nothing;
end;
$$;

revoke all on function public.seed_group_defaults(uuid, uuid) from public, anon, authenticated;

do $$
declare
  grp record;
begin
  for grp in select id, created_by from public.conversations where type = 'group' loop
    perform public.seed_group_defaults(grp.id, grp.created_by);
  end loop;
end $$;

drop trigger if exists trg_group_channels_updated_at on public.group_channels;
create trigger trg_group_channels_updated_at
  before update on public.group_channels
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 6. PERMISSION & CHANNEL ACCESS HELPERS (AUTHENTICATED ONLY)
-- ----------------------------------------------------------------------------
create or replace function public.is_group_banned(conv_id uuid, uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.group_bans gb
    where gb.conversation_id = conv_id
      and gb.user_id = uid
  );
$$;

create or replace function public.has_group_permission(conv_id uuid, uid uuid, perm text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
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

  if mem.custom_role_id is not null then
    select gr.permissions into custom_perms
    from public.group_roles gr
    where gr.id = mem.custom_role_id and gr.conversation_id = conv_id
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

  -- Safe fallback if system role row was not seeded yet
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
$$;

create or replace function public.can_access_channel(ch_id uuid, uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.group_channels ch
    join public.conversation_members cm
      on cm.conversation_id = ch.conversation_id
     and cm.user_id = uid
    left join public.group_roles cr
      on cr.id = cm.custom_role_id
    where ch.id = ch_id
      and (
        uid = public.get_my_profile_id()
        or public.is_app_admin()
        or coalesce(
          nullif(current_setting('request.jwt.claim.role', true), ''),
          case
            when left(ltrim(coalesce(current_setting('request.jwt.claims', true), '')), 1) = '{'
            then (current_setting('request.jwt.claims', true)::jsonb ->> 'role')
            else null
          end
        ) = 'service_role'
      )
      and not public.is_group_banned(ch.conversation_id, uid)
      and (
        ch.is_private = false
        or cm.role in ('owner', 'admin')
        or cm.role = any(ch.allowed_roles)
        or (cr.slug is not null and cr.slug = any(ch.allowed_roles))
        or public.has_group_permission(ch.conversation_id, uid, 'manage_channels')
      )
  );
$$;

revoke execute on function public.is_group_banned(uuid, uuid) from public, anon;
grant execute on function public.is_group_banned(uuid, uuid) to authenticated;

revoke execute on function public.has_group_permission(uuid, uuid, text) from public, anon;
grant execute on function public.has_group_permission(uuid, uuid, text) to authenticated;

revoke execute on function public.can_access_channel(uuid, uuid) from public, anon;
grant execute on function public.can_access_channel(uuid, uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 7. UPDATED ATOMIC GROUP RPCS (CREATE, JOIN WITH LIMITS/BANS, OWNERSHIP)
-- ----------------------------------------------------------------------------
create or replace function public.create_group_chat(
  group_name text,
  group_description text default '',
  is_public_group boolean default false,
  group_icon_url text default null,
  group_banner_url text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.get_my_profile_id();
  clean_name text := trim(coalesce(group_name, ''));
  conv_id uuid;
  code text;
  gen_channel_id uuid;
begin
  if me is null then
    raise exception 'Authentication required — unable to resolve verified profile ID';
  end if;

  if char_length(clean_name) < 2 or char_length(clean_name) > 48 then
    raise exception 'Group name must be between 2 and 48 characters';
  end if;

  code := 'FLK-' || upper(substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 6));

  insert into public.conversations (
    type, name, description, is_public, discoverable, privacy_level,
    icon_url, banner_url, invite_code, created_by
  )
  values (
    'group',
    clean_name,
    left(trim(coalesce(group_description, '')), 300),
    coalesce(is_public_group, false),
    coalesce(is_public_group, false),
    case when coalesce(is_public_group, false) then 'open' else 'invite_only' end,
    nullif(trim(coalesce(group_icon_url, '')), ''),
    nullif(trim(coalesce(group_banner_url, '')), ''),
    code,
    me
  )
  returning id into conv_id;

  insert into public.conversation_members (conversation_id, user_id, role, can_post_announcements)
  values (conv_id, me, 'owner', true);

  perform public.seed_group_defaults(conv_id, me);

  select id into gen_channel_id
  from public.group_channels
  where conversation_id = conv_id and slug = 'general'
  limit 1;

  insert into public.messages (conversation_id, channel_id, sender_id, content, message_type)
  values (conv_id, gen_channel_id, me, 'Created the community and initialized default channels.', 'system');

  insert into public.group_audit_logs (conversation_id, actor_id, action, target_type, target_id, details)
  values (
    conv_id, me, 'group_created', 'group', conv_id::text,
    jsonb_build_object('name', clean_name, 'is_public', coalesce(is_public_group, false))
  );

  return conv_id;
end;
$$;

create or replace function public.join_group_chat(code_or_id text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.get_my_profile_id();
  clean_code text := trim(coalesce(code_or_id, ''));
  inv record;
  conv_rec record;
  already_member boolean := false;
begin
  if me is null then
    raise exception 'Authentication required';
  end if;
  if char_length(clean_code) = 0 then
    raise exception 'Invite code or group ID is required';
  end if;

  -- Strip full invite URL suffix if user pasted a share URL
  if clean_code ilike '%invite=%' then
    clean_code := split_part(clean_code, 'invite=', 2);
  elsif clean_code like '%/%' then
    clean_code := regexp_replace(clean_code, '^.*/', '');
  end if;
  clean_code := trim(clean_code);

  -- 1. Check dedicated group_invites first (with expiry, revocation & usage limits)
  select gi.* into inv
  from public.group_invites gi
  where upper(gi.token) = upper(clean_code)
  limit 1;

  if found then
    if inv.is_revoked then
      raise exception 'This invite link has been revoked';
    end if;
    if inv.expires_at is not null and inv.expires_at <= now() then
      raise exception 'This invite link has expired';
    end if;
    if inv.max_uses is not null and inv.uses_count >= inv.max_uses then
      raise exception 'This invite link has reached its maximum usage limit';
    end if;

    select * into conv_rec from public.conversations where id = inv.conversation_id and type = 'group';
  else
    -- 2. Fallback to legacy conversations.invite_code or public group UUID
    select * into conv_rec
    from public.conversations c
    where c.type = 'group'
      and (
        upper(c.invite_code) = upper(clean_code)
        or (c.is_public = true and c.id::text = clean_code)
      )
    limit 1;
  end if;

  if conv_rec.id is null then
    raise exception 'Invalid group invite code or private group';
  end if;

  if public.is_group_banned(conv_rec.id, me) then
    raise exception 'You are banned from joining this group' using errcode = '42501';
  end if;

  select exists (
    select 1 from public.conversation_members cm
    where cm.conversation_id = conv_rec.id and cm.user_id = me
  ) into already_member;

  if already_member then
    return conv_rec.id;
  end if;

  -- Public discovery join when require_approval is enabled (invite token bypasses approval unless invite_only)
  if inv.id is null and (conv_rec.require_approval = true or conv_rec.privacy_level = 'approval') then
    insert into public.group_join_requests (conversation_id, user_id, message, status)
    values (conv_rec.id, me, 'Requested to join from Community Discovery', 'pending')
    on conflict (conversation_id, user_id) do update
      set status = case when public.group_join_requests.status = 'rejected' then 'pending' else public.group_join_requests.status end;
    raise exception 'APPROVAL_REQUIRED';
  end if;

  insert into public.conversation_members (conversation_id, user_id, role)
  values (conv_rec.id, me, 'member')
  on conflict do nothing;

  if inv.id is not null then
    update public.group_invites
    set uses_count = uses_count + 1
    where id = inv.id;
  end if;

  insert into public.group_audit_logs (conversation_id, actor_id, action, target_type, target_id, details)
  values (
    conv_rec.id, me, 'member_joined', 'member', me::text,
    jsonb_build_object('via_invite', inv.id is not null)
  );

  return conv_rec.id;
end;
$$;

create or replace function public.transfer_group_ownership(conv_id uuid, new_owner_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.get_my_profile_id();
begin
  if me is null then
    raise exception 'Authentication required';
  end if;
  if new_owner_id is null or new_owner_id = me then
    raise exception 'Choose another existing group member as the new owner';
  end if;
  if not public.has_group_role(conv_id, me, array['owner']) then
    raise exception 'Only the current group owner can transfer ownership' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.conversation_members
    where conversation_id = conv_id and user_id = new_owner_id
  ) then
    raise exception 'Target user must already be a member of this group';
  end if;

  update public.conversation_members
  set role = 'admin'
  where conversation_id = conv_id and user_id = me;

  update public.conversation_members
  set role = 'owner', can_post_announcements = true
  where conversation_id = conv_id and user_id = new_owner_id;

  update public.conversations
  set created_by = new_owner_id, updated_at = now()
  where id = conv_id;

  insert into public.group_audit_logs (conversation_id, actor_id, action, target_type, target_id, details)
  values (
    conv_id, me, 'ownership_transferred', 'member', new_owner_id::text,
    jsonb_build_object('previous_owner_id', me, 'new_owner_id', new_owner_id)
  );
end;
$$;

revoke execute on function public.create_group_chat(text, text, boolean, text, text) from public, anon;
grant execute on function public.create_group_chat(text, text, boolean, text, text) to authenticated;

revoke execute on function public.join_group_chat(text) from public, anon;
grant execute on function public.join_group_chat(text) to authenticated;

revoke execute on function public.transfer_group_ownership(uuid, uuid) from public, anon;
grant execute on function public.transfer_group_ownership(uuid, uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 8. UPDATED SECURITY-INVOKER COLUMN GUARDS & RLS POLICIES
-- ----------------------------------------------------------------------------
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
  if (to_jsonb(new) - 'updated_at') is not distinct from (to_jsonb(old) - 'updated_at') then
    return new;
  end if;

  me := public.get_my_profile_id();
  if me is null or old.type <> 'group' or not (
    old.created_by = me
    or public.has_group_role(old.id, me, array['owner', 'admin'])
    or public.has_group_permission(old.id, me, 'edit_group_info')
    or public.has_group_permission(old.id, me, 'manage_group_settings')
    or public.is_app_admin()
  ) then
    raise exception 'Permission denied: insufficient group permissions'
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

  -- Verification & Featured badges strictly protected (platform admin / backend service only)
  if (new.is_verified is distinct from old.is_verified or new.is_featured is distinct from old.is_featured)
     and not public.is_app_admin() then
    raise exception 'Permission denied: verification and featured badges require platform admin authority'
      using errcode = '42501';
  end if;

  if new.invite_code is distinct from old.invite_code
     and not (old.created_by = me or public.has_group_role(old.id, me, array['owner'])) then
    raise exception 'Permission denied: only group owners can modify legacy invite_code'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke update on public.conversations from public, anon, authenticated;
grant update (
  name,
  description,
  icon_url,
  banner_url,
  invite_code,
  is_public,
  voice_room_enabled,
  announcements_only,
  category,
  is_verified,
  is_featured,
  require_approval,
  discoverable,
  accent_color,
  icon_emoji,
  privacy_level,
  default_notifications,
  slowmode_seconds,
  updated_at
) on public.conversations to authenticated;
grant all on public.conversations to service_role;

drop policy if exists "conversations_update_admin" on public.conversations;
create policy "conversations_update_admin"
  on public.conversations for update to authenticated
  using (
    type = 'group'
    and (
      public.has_group_permission(id, public.get_my_profile_id(), 'edit_group_info')
      or public.has_group_permission(id, public.get_my_profile_id(), 'manage_group_settings')
    )
  )
  with check (
    type = 'group'
    and (
      public.has_group_permission(id, public.get_my_profile_id(), 'edit_group_info')
      or public.has_group_permission(id, public.get_my_profile_id(), 'manage_group_settings')
    )
  );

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

  if (new.last_read_at is distinct from old.last_read_at
      or new.muted is distinct from old.muted
      or new.notify_level is distinct from old.notify_level)
     and me <> old.user_id then
    raise exception 'Permission denied: only the member may update their own read state or notification preference'
      using errcode = '42501';
  end if;

  if new.muted_until is distinct from old.muted_until
     or new.muted_reason is distinct from old.muted_reason then
    caller_can_mute := public.has_group_permission(old.conversation_id, me, 'mute_members');
    if not caller_can_mute or lower(trim(coalesce(old.role, ''))) = 'owner' then
      raise exception 'Permission denied: cannot mute this member' using errcode = '42501';
    end if;
  end if;

  if new.role is distinct from old.role
     or new.custom_role_id is distinct from old.custom_role_id
     or new.can_post_announcements is distinct from old.can_post_announcements then
    caller_is_owner := exists (
      select 1 from public.conversations c
      where c.id = old.conversation_id and c.type = 'group' and c.created_by = me
    ) or public.has_group_role(old.conversation_id, me, array['owner']);
    caller_can_roles := caller_is_owner or public.has_group_permission(old.conversation_id, me, 'manage_roles');

    if not caller_can_roles then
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

revoke update on public.conversation_members from public, anon, authenticated;
grant update (
  role,
  custom_role_id,
  can_post_announcements,
  last_read_at,
  muted,
  muted_until,
  muted_reason,
  notify_level
) on public.conversation_members to authenticated;
grant all on public.conversation_members to service_role;

-- Update message protection & policies for channel scoping, pins, and mutes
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
     or new.channel_id is distinct from old.channel_id
     or new.sender_id is distinct from old.sender_id
     or new.message_type is distinct from old.message_type
     or new.reply_to_id is distinct from old.reply_to_id
     or new.attachment_name is distinct from old.attachment_name
     or new.attachment_mime is distinct from old.attachment_mime
     or new.attachment_size is distinct from old.attachment_size
     or new.duration_seconds is distinct from old.duration_seconds
     or new.forwarded_from_id is distinct from old.forwarded_from_id
     or new.forwarded_from_name is distinct from old.forwarded_from_name
     or new.created_at is distinct from old.created_at then
    raise exception 'Permission denied: message metadata cannot be altered'
      using errcode = '42501';
  end if;

  is_pin_only := (
    (new.pinned_at is distinct from old.pinned_at or new.pinned_by is distinct from old.pinned_by)
    and new.content is not distinct from old.content
    and new.attachment_url is not distinct from old.attachment_url
    and new.edited_at is not distinct from old.edited_at
    and new.deleted_at is not distinct from old.deleted_at
  );

  if is_pin_only then
    if not public.has_group_permission(old.conversation_id, me, 'pin_messages') then
      raise exception 'Permission denied: pin_messages permission required'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if new.pinned_at is distinct from old.pinned_at or new.pinned_by is distinct from old.pinned_by then
    raise exception 'Permission denied: pin changes require pin_messages permission'
      using errcode = '42501';
  end if;

  if me <> old.sender_id then
    if not (
      public.has_group_permission(old.conversation_id, me, 'delete_messages')
      or public.has_group_permission(old.conversation_id, me, 'manage_messages')
    ) then
      raise exception 'Permission denied: only the sender or authorized moderators can modify this message'
        using errcode = '42501';
    end if;

    if exists (
      select 1 from public.conversation_members sm
      where sm.conversation_id = old.conversation_id
        and sm.user_id = old.sender_id
        and sm.role = 'owner'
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

revoke update on public.messages from public, anon, authenticated;
grant update (
  content,
  attachment_url,
  pinned_at,
  pinned_by,
  edited_at,
  deleted_at
) on public.messages to authenticated;
grant all on public.messages to service_role;

drop policy if exists "messages_select_member" on public.messages;
create policy "messages_select_member"
  on public.messages for select to authenticated
  using (
    public.is_conversation_member(conversation_id, public.get_my_profile_id())
    and not public.is_group_banned(conversation_id, public.get_my_profile_id())
    and (
      channel_id is null
      or public.can_access_channel(channel_id, public.get_my_profile_id())
    )
  );

drop policy if exists "messages_insert_member" on public.messages;
create policy "messages_insert_member"
  on public.messages for insert to authenticated
  with check (
    sender_id = public.get_my_profile_id()
    and message_type <> 'system'
    and edited_at is null
    and deleted_at is null
    and public.is_conversation_member(conversation_id, public.get_my_profile_id())
    and not public.is_group_banned(conversation_id, public.get_my_profile_id())
    and not exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = conversation_id
        and cm.user_id = public.get_my_profile_id()
        and cm.muted_until is not null
        and cm.muted_until > now()
    )
    and (
      channel_id is null
      or (
        public.can_access_channel(channel_id, public.get_my_profile_id())
        and (
          not exists (
            select 1 from public.group_channels ch
            where ch.id = channel_id and (ch.is_readonly = true or ch.channel_type = 'announcement')
          )
          or public.has_group_permission(conversation_id, public.get_my_profile_id(), 'manage_announcements')
        )
      )
    )
    and (
      reply_to_id is null
      or exists (
        select 1 from public.messages rm
        where rm.id = reply_to_id and rm.conversation_id = conversation_id
      )
    )
    and (
      message_type <> 'announcement'
      or public.has_group_permission(conversation_id, public.get_my_profile_id(), 'manage_announcements')
    )
    and (
      not exists (
        select 1 from public.conversations c
        where c.id = conversation_id and c.announcements_only = true
      )
      or public.has_group_permission(conversation_id, public.get_my_profile_id(), 'manage_announcements')
    )
  );

drop policy if exists "messages_update_sender_or_mod" on public.messages;
create policy "messages_update_sender_or_mod"
  on public.messages for update to authenticated
  using (
    public.is_conversation_member(conversation_id, public.get_my_profile_id())
    and (
      sender_id = public.get_my_profile_id()
      or public.has_group_permission(conversation_id, public.get_my_profile_id(), 'delete_messages')
      or public.has_group_permission(conversation_id, public.get_my_profile_id(), 'pin_messages')
    )
  )
  with check (
    public.is_conversation_member(conversation_id, public.get_my_profile_id())
    and (
      sender_id = public.get_my_profile_id()
      or public.has_group_permission(conversation_id, public.get_my_profile_id(), 'delete_messages')
      or public.has_group_permission(conversation_id, public.get_my_profile_id(), 'pin_messages')
    )
  );

-- ----------------------------------------------------------------------------
-- 9. ENABLE RLS & CREATE POLICIES ON NEW COMMUNITY TABLES
-- ----------------------------------------------------------------------------
alter table public.group_roles enable row level security;
alter table public.group_channels enable row level security;
alter table public.channel_reads enable row level security;
alter table public.group_invites enable row level security;
alter table public.group_bans enable row level security;
alter table public.group_join_requests enable row level security;
alter table public.group_audit_logs enable row level security;

-- Drop any pre-existing policies on the new tables
do $$
declare
  pol record;
begin
  for pol in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = any(array[
        'group_roles',
        'group_channels',
        'channel_reads',
        'group_invites',
        'group_bans',
        'group_join_requests',
        'group_audit_logs'
      ])
  loop
    execute format('drop policy if exists %I on %I.%I', pol.policyname, pol.schemaname, pol.tablename);
  end loop;
end $$;

-- group_roles
create policy "group_roles_select_member"
  on public.group_roles for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

create policy "group_roles_insert_mgr"
  on public.group_roles for insert to authenticated
  with check (
    is_system = false
    and public.has_group_permission(conversation_id, public.get_my_profile_id(), 'manage_roles')
  );

create policy "group_roles_update_mgr"
  on public.group_roles for update to authenticated
  using (public.has_group_permission(conversation_id, public.get_my_profile_id(), 'manage_roles'))
  with check (public.has_group_permission(conversation_id, public.get_my_profile_id(), 'manage_roles'));

create policy "group_roles_delete_mgr"
  on public.group_roles for delete to authenticated
  using (
    is_system = false
    and public.has_group_permission(conversation_id, public.get_my_profile_id(), 'manage_roles')
  );

-- group_channels
create policy "group_channels_select_allowed"
  on public.group_channels for select to authenticated
  using (public.can_access_channel(id, public.get_my_profile_id()));

create policy "group_channels_insert_mgr"
  on public.group_channels for insert to authenticated
  with check (public.has_group_permission(conversation_id, public.get_my_profile_id(), 'manage_channels'));

create policy "group_channels_update_mgr"
  on public.group_channels for update to authenticated
  using (public.has_group_permission(conversation_id, public.get_my_profile_id(), 'manage_channels'))
  with check (public.has_group_permission(conversation_id, public.get_my_profile_id(), 'manage_channels'));

create policy "group_channels_delete_mgr"
  on public.group_channels for delete to authenticated
  using (
    slug <> 'general'
    and public.has_group_permission(conversation_id, public.get_my_profile_id(), 'manage_channels')
  );

-- channel_reads
create policy "channel_reads_select_own"
  on public.channel_reads for select to authenticated
  using (user_id = public.get_my_profile_id());

create policy "channel_reads_insert_own"
  on public.channel_reads for insert to authenticated
  with check (
    user_id = public.get_my_profile_id()
    and public.can_access_channel(channel_id, public.get_my_profile_id())
  );

create policy "channel_reads_update_own"
  on public.channel_reads for update to authenticated
  using (user_id = public.get_my_profile_id())
  with check (user_id = public.get_my_profile_id());

-- group_invites
create policy "group_invites_select_auth"
  on public.group_invites for select to authenticated
  using (
    public.has_group_permission(conversation_id, public.get_my_profile_id(), 'invite_members')
    or public.has_group_permission(conversation_id, public.get_my_profile_id(), 'manage_group_settings')
  );

create policy "group_invites_insert_auth"
  on public.group_invites for insert to authenticated
  with check (
    created_by = public.get_my_profile_id()
    and public.has_group_permission(conversation_id, public.get_my_profile_id(), 'invite_members')
  );

create policy "group_invites_update_auth"
  on public.group_invites for update to authenticated
  using (
    public.has_group_permission(conversation_id, public.get_my_profile_id(), 'invite_members')
    or public.has_group_permission(conversation_id, public.get_my_profile_id(), 'manage_group_settings')
  );

-- group_bans
create policy "group_bans_select_mod"
  on public.group_bans for select to authenticated
  using (
    user_id = public.get_my_profile_id()
    or public.has_group_permission(conversation_id, public.get_my_profile_id(), 'ban_members')
    or public.has_group_permission(conversation_id, public.get_my_profile_id(), 'view_audit_log')
  );

create policy "group_bans_insert_mod"
  on public.group_bans for insert to authenticated
  with check (
    banned_by = public.get_my_profile_id()
    and public.has_group_permission(conversation_id, public.get_my_profile_id(), 'ban_members')
    and not public.has_group_role(conversation_id, user_id, array['owner'])
  );

create policy "group_bans_delete_mod"
  on public.group_bans for delete to authenticated
  using (public.has_group_permission(conversation_id, public.get_my_profile_id(), 'ban_members'));

-- group_join_requests
create policy "group_join_requests_select_own_or_mod"
  on public.group_join_requests for select to authenticated
  using (
    user_id = public.get_my_profile_id()
    or public.has_group_permission(conversation_id, public.get_my_profile_id(), 'manage_members')
  );

create policy "group_join_requests_insert_own"
  on public.group_join_requests for insert to authenticated
  with check (
    user_id = public.get_my_profile_id()
    and status = 'pending'
    and not public.is_group_banned(conversation_id, public.get_my_profile_id())
  );

create policy "group_join_requests_update_mod"
  on public.group_join_requests for update to authenticated
  using (public.has_group_permission(conversation_id, public.get_my_profile_id(), 'manage_members'))
  with check (public.has_group_permission(conversation_id, public.get_my_profile_id(), 'manage_members'));

-- group_audit_logs
create policy "group_audit_logs_select_auth"
  on public.group_audit_logs for select to authenticated
  using (public.has_group_permission(conversation_id, public.get_my_profile_id(), 'view_audit_log'));

create policy "group_audit_logs_insert_auth"
  on public.group_audit_logs for insert to authenticated
  with check (
    actor_id = public.get_my_profile_id()
    and public.is_conversation_member(conversation_id, public.get_my_profile_id())
  );

-- Update reports select policy so group moderators with manage_messages/view_audit_log can inspect group reports
do $$
begin
  if to_regclass('public.reports') is not null then
    drop policy if exists "reports_select_own" on public.reports;
    drop policy if exists "reports_select_own_or_group_mod" on public.reports;
    create policy "reports_select_own_or_group_mod"
      on public.reports for select to authenticated
      using (
        reporter_id = public.get_my_profile_id()
        or public.is_app_admin()
        or (
          conversation_id is not null
          and public.has_group_permission(conversation_id, public.get_my_profile_id(), 'manage_messages')
        )
      );
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 10. REALTIME PUBLICATION & POSTGREST SCHEMA RELOAD
-- ----------------------------------------------------------------------------
do $$
declare
  tbl text;
  realtime_tables text[] := array[
    'group_roles',
    'group_channels',
    'channel_reads',
    'group_invites',
    'group_bans',
    'group_join_requests',
    'group_audit_logs'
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
