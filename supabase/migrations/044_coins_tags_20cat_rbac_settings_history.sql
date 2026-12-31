-- ============================================================================
-- FLICK CHAT: Migration 044 — Display Tags, Custom Tag Builder,
-- 20-Category RBAC Protection, Coin Ledger Indexes & Settings Change History
--
-- NON-DESTRUCTIVE & IDEMPOTENT:
--   1. Adds decorative display tag columns to `public.profiles` (strictly
--      separated from `app_role` / `admin_roles` authorization).
--   2. Protects `display_tag_*`, `coins`, `shards`, and `last_coin_claim_at`
--      in `public.protect_profile_security_columns()` so anon/authenticated
--      clients cannot spoof tags or coin balances directly.
--   3. Creates `public.custom_tags` and `public.platform_owner_settings_history`
--      with strict Row Level Security.
--   4. Recreates `public.profiles_public` exposing display tag fields safely.
--   5. Adds coin transaction & settings history composite indexes.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. PROFILES: DECORATIVE DISPLAY TAG COLUMNS
-- ----------------------------------------------------------------------------
alter table public.profiles add column if not exists display_tag_type text not null default 'none';
alter table public.profiles add column if not exists display_tag_label text;
alter table public.profiles add column if not exists display_tag_bg text;
alter table public.profiles add column if not exists display_tag_color text;
alter table public.profiles add column if not exists display_tag_icon text;
alter table public.profiles add column if not exists display_tag_show_icon boolean not null default true;
alter table public.profiles add column if not exists equipped_profile_effect_id text;
alter table public.profiles add column if not exists is_staff boolean not null default false;
alter table public.profiles add column if not exists staff_badge_label text;
alter table public.profiles add column if not exists equipped_decoration_id text;

do $$
begin
  if exists (
    select 1 from pg_constraint
    where conname = 'profiles_display_tag_type_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles drop constraint profiles_display_tag_type_check;
  end if;
  alter table public.profiles
    add constraint profiles_display_tag_type_check
    check (
      display_tag_type in (
        'staff_team',
        'admin',
        'moderator',
        'vip',
        'youtuber',
        'content_creator',
        'founder',
        'owner',
        'official',
        'none',
        'custom'
      )
    );
exception when others then
  null;
end $$;

create index if not exists idx_profiles_display_tag_type
  on public.profiles (display_tag_type)
  where display_tag_type <> 'none';

-- ----------------------------------------------------------------------------
-- 2. CUSTOM TAGS CATALOG TABLE
-- ----------------------------------------------------------------------------
create table if not exists public.custom_tags (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 24),
  bg_color text not null default '#DC2626' check (bg_color ~ '^#[0-9A-Fa-f]{6}$'),
  text_color text not null default '#FFFFFF' check (text_color ~ '^#[0-9A-Fa-f]{6}$'),
  icon_key text check (icon_key is null or char_length(icon_key) <= 40),
  show_icon boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_custom_tags_created_at
  on public.custom_tags (created_at desc);

alter table public.custom_tags enable row level security;
revoke all on public.custom_tags from public, anon, authenticated;

drop policy if exists "custom_tags_read_authenticated" on public.custom_tags;
create policy "custom_tags_read_authenticated"
  on public.custom_tags for select to authenticated
  using (true);

grant select on public.custom_tags to authenticated;

-- ----------------------------------------------------------------------------
-- 3. OWNER SETTINGS CHANGE HISTORY TABLE
-- ----------------------------------------------------------------------------
create table if not exists public.platform_owner_settings_history (
  id uuid primary key default gen_random_uuid(),
  version integer not null,
  changed_by uuid references public.profiles(id) on delete set null,
  changed_by_uid text,
  action text not null default 'update' check (action in ('update', 'reset_defaults')),
  summary text not null default '' check (char_length(summary) <= 500),
  diff jsonb not null default '{}'::jsonb,
  previous_settings jsonb not null default '{}'::jsonb,
  next_settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_platform_owner_settings_history_created
  on public.platform_owner_settings_history (created_at desc);

alter table public.platform_owner_settings_history enable row level security;
revoke all on public.platform_owner_settings_history from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on public.custom_tags to service_role;
    grant all on public.platform_owner_settings_history to service_role;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 4. COIN TRANSACTION INDEXES FOR INSTANT QUERIES & REPORTS
-- ----------------------------------------------------------------------------
create index if not exists idx_coin_transactions_user_created_desc
  on public.coin_transactions (user_id, created_at desc);

create index if not exists idx_coin_transactions_type_created_desc
  on public.coin_transactions (tx_type, created_at desc);

-- ----------------------------------------------------------------------------
-- 5. HARDEN PROFILE SECURITY COLUMN TRIGGER (INCL. DISPLAY TAGS & COINS)
-- ----------------------------------------------------------------------------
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
     or (
       current_user in ('postgres', 'supabase_admin')
       and coalesce(nullif(jwt_role, ''), 'service_role') in ('service_role', '')
     ) then
    return new;
  end if;

  if (new_json ->> 'app_role') is distinct from (old_json ->> 'app_role')
     or (new_json ->> 'is_staff') is distinct from (old_json ->> 'is_staff')
     or (new_json ->> 'staff_badge_label') is distinct from (old_json ->> 'staff_badge_label')
     or (new_json ->> 'staff_role_id') is distinct from (old_json ->> 'staff_role_id')
     or (new_json ->> 'display_tag_type') is distinct from (old_json ->> 'display_tag_type')
     or (new_json ->> 'display_tag_label') is distinct from (old_json ->> 'display_tag_label')
     or (new_json ->> 'display_tag_bg') is distinct from (old_json ->> 'display_tag_bg')
     or (new_json ->> 'display_tag_color') is distinct from (old_json ->> 'display_tag_color')
     or (new_json ->> 'display_tag_icon') is distinct from (old_json ->> 'display_tag_icon')
     or (new_json ->> 'display_tag_show_icon') is distinct from (old_json ->> 'display_tag_show_icon')
     or (new_json ->> 'coins') is distinct from (old_json ->> 'coins')
     or (new_json ->> 'shards') is distinct from (old_json ->> 'shards')
     or (new_json ->> 'last_coin_claim_at') is distinct from (old_json ->> 'last_coin_claim_at')
     or (new_json ->> 'account_status') is distinct from (old_json ->> 'account_status')
     or (new_json ->> 'suspended_at') is distinct from (old_json ->> 'suspended_at')
     or (new_json ->> 'suspended_reason') is distinct from (old_json ->> 'suspended_reason')
     or (new_json ->> 'ban_type') is distinct from (old_json ->> 'ban_type')
     or (new_json ->> 'ban_reason') is distinct from (old_json ->> 'ban_reason')
     or (new_json ->> 'ban_expires_at') is distinct from (old_json ->> 'ban_expires_at')
     or (new_json ->> 'muted_until') is distinct from (old_json ->> 'muted_until')
     or (new_json ->> 'muted_reason') is distinct from (old_json ->> 'muted_reason')
     or (new_json ->> 'moderation_restrictions') is distinct from (old_json ->> 'moderation_restrictions') then
    raise exception 'Permission denied: privileged profile, balance, tag, and moderation fields require verified server authorization'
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
-- 6. RECREATE PUBLIC.PROFILES_PUBLIC WITH DECORATIVE DISPLAY TAG COLUMNS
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
