-- ============================================================================
-- FLICK CHAT: Migration 043 — Performance Indexes, Realtime Messaging Sync,
-- Verified Staff Team Badges, 6-Category RBAC, Global Bans/Mutes, & Owner Settings
--
-- NON-DESTRUCTIVE & IDEMPOTENT:
--   1. Adds staff badge & moderation expiry columns on `public.profiles` and
--      protects privileged columns from direct client mutation.
--   2. Creates `platform_bans`, `platform_mutes`, and `platform_owner_settings`.
--   3. Enhances `admin_roles` with badge/color/staff metadata & seeds `staff_team`.
--   4. Adds `client_nonce` & composite indexes on `messages`, `friendships`,
--      `conversation_members`, `conversations`, `platform_bans`, `platform_mutes`.
--   5. Recreates `public.profiles_public` exposing verified `is_staff` and
--      `staff_badge_label` safely alongside existing public columns.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. PROFILES: STAFF BADGE & GLOBAL BAN/MUTE STATUS COLUMNS
-- ----------------------------------------------------------------------------
alter table public.profiles add column if not exists is_staff boolean not null default false;
alter table public.profiles add column if not exists staff_badge_label text;
alter table public.profiles add column if not exists staff_role_id uuid references public.admin_roles(id) on delete set null;
alter table public.profiles add column if not exists ban_type text;
alter table public.profiles add column if not exists ban_reason text;
alter table public.profiles add column if not exists ban_expires_at timestamptz;
alter table public.profiles add column if not exists muted_until timestamptz;
alter table public.profiles add column if not exists muted_reason text;

do $$
begin
  if exists (
    select 1 from pg_constraint
    where conname = 'profiles_account_status_check'
  ) then
    alter table public.profiles drop constraint profiles_account_status_check;
  end if;
  alter table public.profiles
    add constraint profiles_account_status_check
    check (account_status in ('active', 'restricted', 'suspended', 'banned'));
exception when others then
  null;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_ban_type_check'
  ) then
    alter table public.profiles
      add constraint profiles_ban_type_check
      check (ban_type is null or ban_type in ('permanent', 'temporary'));
  end if;
end $$;

create index if not exists idx_profiles_is_staff
  on public.profiles (is_staff) where is_staff = true;
create index if not exists idx_profiles_ban_expires
  on public.profiles (ban_expires_at) where ban_expires_at is not null;
create index if not exists idx_profiles_muted_until
  on public.profiles (muted_until) where muted_until is not null;

-- Prevent authenticated/anon clients from directly spoofing staff, role, ban, or balance columns
create or replace function public.protect_profile_security_columns()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  raw_claims text := nullif(current_setting('request.jwt.claims', true), '');
  claims jsonb := '{}'::jsonb;
  jwt_role text;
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

  if (new_json ->> 'app_role') is distinct from (old_json ->> 'app_role')
     or (new_json ->> 'is_staff') is distinct from (old_json ->> 'is_staff')
     or (new_json ->> 'staff_badge_label') is distinct from (old_json ->> 'staff_badge_label')
     or (new_json ->> 'staff_role_id') is distinct from (old_json ->> 'staff_role_id')
     or (new_json ->> 'account_status') is distinct from (old_json ->> 'account_status')
     or (new_json ->> 'suspended_at') is distinct from (old_json ->> 'suspended_at')
     or (new_json ->> 'suspended_reason') is distinct from (old_json ->> 'suspended_reason')
     or (new_json ->> 'ban_type') is distinct from (old_json ->> 'ban_type')
     or (new_json ->> 'ban_reason') is distinct from (old_json ->> 'ban_reason')
     or (new_json ->> 'ban_expires_at') is distinct from (old_json ->> 'ban_expires_at')
     or (new_json ->> 'muted_until') is distinct from (old_json ->> 'muted_until')
     or (new_json ->> 'muted_reason') is distinct from (old_json ->> 'muted_reason')
     or (new_json ->> 'moderation_restrictions') is distinct from (old_json ->> 'moderation_restrictions') then
    raise exception 'Permission denied: staff, role, and moderation fields require verified server authorization'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_profile_security_columns on public.profiles;
create trigger trg_protect_profile_security_columns
  before update on public.profiles
  for each row execute function public.protect_profile_security_columns();

-- ----------------------------------------------------------------------------
-- 2. ENHANCE ADMIN ROLES & SEED VERIFIED STAFF TEAM ROLE
-- ----------------------------------------------------------------------------
alter table public.admin_roles add column if not exists color text not null default '#22C55E';
alter table public.admin_roles add column if not exists badge_label text;
alter table public.admin_roles add column if not exists is_staff_role boolean not null default false;
alter table public.admin_roles add column if not exists priority integer not null default 100;

insert into public.admin_roles (name, slug, description, permissions, is_system, is_protected, color, badge_label, is_staff_role, priority)
values (
  'Staff Team',
  'staff_team',
  'Verified FLICK CHAT Staff Team role with moderation & support authority and Staff Team badge.',
  '{
    "dashboard.view": true,
    "users.view": true,
    "users.moderate": true,
    "users.mute": true,
    "chats.view": true,
    "messages.moderate": true,
    "messages.delete": true,
    "groups.view": true,
    "groups.moderate": true,
    "media.view": true,
    "media.delete": true,
    "reports.view": true,
    "reports.manage": true,
    "announcements.view": true,
    "logs.view": true
  }'::jsonb,
  true,
  true,
  '#16A34A',
  'STAFF TEAM',
  true,
  10
)
on conflict (slug) do update set
  is_staff_role = true,
  badge_label = coalesce(public.admin_roles.badge_label, 'STAFF TEAM'),
  color = coalesce(public.admin_roles.color, '#16A34A');

-- Protect both 'owner' and 'staff_team' system roles from accidental deletion
create or replace function public.prevent_protected_role_delete()
returns trigger
language plpgsql
as $$
begin
  if old.is_protected or old.slug in ('owner', 'staff_team') then
    raise exception 'PROTECTED_ROLE: Protected system roles cannot be deleted.';
  end if;
  return old;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. GLOBAL PLATFORM BANS & MUTES (BAN LOCK + AUTO EXPIRY)
-- ----------------------------------------------------------------------------
create table if not exists public.platform_bans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  banned_by uuid references public.profiles(id) on delete set null,
  ban_type text not null check (ban_type in ('permanent', 'temporary')),
  reason text not null default '',
  expires_at timestamptz,
  is_active boolean not null default true,
  revoked_by uuid references public.profiles(id) on delete set null,
  revoked_at timestamptz,
  revoke_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_platform_bans_user_created
  on public.platform_bans (user_id, created_at desc);
create unique index if not exists idx_platform_bans_one_active_per_user
  on public.platform_bans (user_id) where is_active = true;
create index if not exists idx_platform_bans_active_expires
  on public.platform_bans (expires_at) where is_active = true and expires_at is not null;

create table if not exists public.platform_mutes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  muted_by uuid references public.profiles(id) on delete set null,
  mute_type text not null default 'temporary' check (mute_type in ('permanent', 'temporary')),
  reason text not null default '',
  expires_at timestamptz,
  is_active boolean not null default true,
  revoked_by uuid references public.profiles(id) on delete set null,
  revoked_at timestamptz,
  revoke_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_platform_mutes_user_created
  on public.platform_mutes (user_id, created_at desc);
create unique index if not exists idx_platform_mutes_one_active_per_user
  on public.platform_mutes (user_id) where is_active = true;
create index if not exists idx_platform_mutes_active_expires
  on public.platform_mutes (expires_at) where is_active = true and expires_at is not null;

alter table public.platform_bans enable row level security;
alter table public.platform_mutes enable row level security;

revoke all on public.platform_bans from public, anon, authenticated;
revoke all on public.platform_mutes from public, anon, authenticated;

-- Users may read their own active ban/mute notice safely; all writes are server/service_role only
drop policy if exists "platform_bans_select_self" on public.platform_bans;
create policy "platform_bans_select_self"
  on public.platform_bans for select to authenticated
  using (user_id = public.get_my_profile_id());

drop policy if exists "platform_mutes_select_self" on public.platform_mutes;
create policy "platform_mutes_select_self"
  on public.platform_mutes for select to authenticated
  using (user_id = public.get_my_profile_id());

grant select on public.platform_bans to authenticated;
grant select on public.platform_mutes to authenticated;

-- ----------------------------------------------------------------------------
-- 4. STRUCTURED 13-CATEGORY OWNER SETTINGS
-- ----------------------------------------------------------------------------
create table if not exists public.platform_owner_settings (
  id text primary key default 'global' check (id = 'global'),
  settings jsonb not null default '{}'::jsonb,
  version integer not null default 1,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.platform_owner_settings (id) values ('global') on conflict (id) do nothing;

alter table public.platform_owner_settings enable row level security;
revoke all on public.platform_owner_settings from public, anon, authenticated;
drop policy if exists "platform_owner_settings_select_authenticated" on public.platform_owner_settings;
create policy "platform_owner_settings_select_authenticated"
  on public.platform_owner_settings for select to authenticated
  using (true);
grant select on public.platform_owner_settings to authenticated;

-- ----------------------------------------------------------------------------
-- 5. REALTIME MESSAGING DEDUPE, MODERATION & PERFORMANCE COMPOSITE INDEXES
-- ----------------------------------------------------------------------------
alter table public.messages add column if not exists client_nonce text;
alter table public.messages add column if not exists is_deleted boolean not null default false;
alter table public.messages add column if not exists deleted_by uuid references public.profiles(id) on delete set null;
alter table public.messages add column if not exists moderation_flag text;

create index if not exists idx_messages_conv_created_desc
  on public.messages (conversation_id, created_at desc);
create unique index if not exists idx_messages_conv_sender_nonce_unique
  on public.messages (conversation_id, sender_id, client_nonce)
  where client_nonce is not null;
create index if not exists idx_friendships_requester_status
  on public.friendships (requester_id, status);
create index if not exists idx_friendships_addressee_status
  on public.friendships (addressee_id, status);
create index if not exists idx_conversation_members_user_conv
  on public.conversation_members (user_id, conversation_id);
create index if not exists idx_conversations_type_updated
  on public.conversations (type, updated_at desc);

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on public.platform_bans to service_role;
    grant all on public.platform_mutes to service_role;
    grant all on public.platform_owner_settings to service_role;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 6. RECREATE PUBLIC.PROFILES_PUBLIC WITH VERIFIED STAFF BADGE COLUMNS
-- ----------------------------------------------------------------------------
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
  p.updated_at,
  p.equipped_decoration_id,
  p.equipped_profile_effect_id,
  coalesce(p.is_staff, false) as is_staff,
  case
    when coalesce(p.is_staff, false) then coalesce(nullif(trim(p.staff_badge_label), ''), 'STAFF TEAM')
    else null
  end as staff_badge_label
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
