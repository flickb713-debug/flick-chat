-- ============================================================================
-- FLICK CHAT: Migration 006 — Public-Schema Firebase Helpers & Profile Security
--             (Zero storage.objects DDL — Safe to run as 'postgres' in SQL Editor)
--
-- Security Design:
--   1. Never uses auth.uid() (incompatible with non-UUID Firebase UIDs).
--   2. get_my_firebase_uid() strictly validates BOTH Firebase JWT issuer
--      ('https://securetoken.google.com/flick-chat-ec260') and audience
--      ('flick-chat-ec260'). Never accepts arbitrary tokens by role alone.
--   3. get_my_profile_id() maps the verified Firebase sub -> public.profiles.id.
--   4. protect_profile_sensitive_columns() uses SECURITY INVOKER (NOT
--      SECURITY DEFINER) so `current_user` is the actual caller role, never
--      elevated to the function owner. Only trusted service_role requests
--      (verified JWT role = 'service_role' AND current_user = 'service_role')
--      or direct SQL Editor DBA sessions (current_user in ('postgres',
--      'supabase_admin') with no API JWT) can modify app_role, firebase_uid, or id.
--   5. Column-level UPDATE grants restrict authenticated/anon to verified
--      editable columns of public.profiles.
--   6. Storage policies on `storage.objects` are NOT modified here because
--      `storage.objects` is owned by `supabase_storage_admin` and RLS is already
--      enabled. Configure bucket policies in Supabase Dashboard -> Storage -> Policies.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. ENSURE PROFILES IDENTITY & ADMIN ROLE COLUMNS (NON-DESTRUCTIVE)
-- ----------------------------------------------------------------------------
alter table public.profiles add column if not exists firebase_uid text;
alter table public.profiles add column if not exists email text;
alter table public.profiles add column if not exists app_role text not null default 'user';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_app_role_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_app_role_check check (app_role in ('user', 'admin'));
  end if;
end $$;

create unique index if not exists idx_profiles_firebase_uid
  on public.profiles (firebase_uid)
  where firebase_uid is not null;

-- Ensure conversation tables exist so private bucket member helper compiles cleanly
create table if not exists public.conversations (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  type text not null check (type in ('dm', 'group')),
  dm_pair_key text unique,
  name text,
  description text not null default '' check (char_length(description) <= 300),
  icon_url text,
  banner_url text,
  invite_code text unique,
  is_public boolean not null default false,
  voice_room_enabled boolean not null default true,
  announcements_only boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'moderator', 'member')),
  can_post_announcements boolean not null default false,
  joined_at timestamptz not null default now(),
  last_read_at timestamptz not null default now(),
  muted boolean not null default false,
  primary key (conversation_id, user_id)
);

-- ----------------------------------------------------------------------------
-- 2. STRICT FIREBASE JWT & PROFILE MAPPING HELPERS (NO auth.uid())
-- ----------------------------------------------------------------------------
-- Strictly verifies Firebase issuer & audience for project 'flick-chat-ec260'.
-- Supports both `request.jwt.claim.*` (PostgREST) and `request.jwt.claims`
-- JSON (Supabase Storage API). Always returns NULL if iss/aud/sub do not match.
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
begin
  if raw_claims is not null and left(ltrim(raw_claims), 1) = '{' then
    claims := raw_claims::jsonb;
  end if;

  jwt_sub := coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(claims ->> 'sub', '')
  );
  jwt_iss := coalesce(
    nullif(current_setting('request.jwt.claim.iss', true), ''),
    nullif(claims ->> 'iss', '')
  );
  jwt_aud := coalesce(
    nullif(current_setting('request.jwt.claim.aud', true), ''),
    nullif(claims ->> 'aud', '')
  );

  if jwt_sub is null
     or jwt_iss is distinct from 'https://securetoken.google.com/flick-chat-ec260'
     or jwt_aud is distinct from 'flick-chat-ec260' then
    return null;
  end if;

  return jwt_sub;
end;
$$;

create or replace function public.get_my_profile_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
  from public.profiles p
  where public.get_my_firebase_uid() is not null
    and p.firebase_uid = public.get_my_firebase_uid()
  limit 1;
$$;

create or replace function public.is_app_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = public.get_my_profile_id()
      and p.app_role = 'admin'
  );
$$;

create or replace function public.is_conversation_member(conv_id uuid, uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select conv_id is not null and uid is not null and exists (
    select 1
    from public.conversation_members cm
    where cm.conversation_id = conv_id
      and cm.user_id = uid
  );
$$;

revoke execute on function public.get_my_firebase_uid() from public;
grant execute on function public.get_my_firebase_uid() to authenticated, anon;

revoke execute on function public.get_my_profile_id() from public;
grant execute on function public.get_my_profile_id() to authenticated, anon;

revoke execute on function public.is_app_admin() from public;
grant execute on function public.is_app_admin() to authenticated, anon;

revoke execute on function public.is_conversation_member(uuid, uuid) from public;
grant execute on function public.is_conversation_member(uuid, uuid) to authenticated, anon;

-- ----------------------------------------------------------------------------
-- 3. NON-RECURSIVE PROFILES RLS + SECURITY INVOKER COLUMN PROTECTION
-- ----------------------------------------------------------------------------
-- IMPORTANT: SECURITY INVOKER ensures `current_user` reflects the caller's
-- actual database role ('anon' / 'authenticated' / 'service_role' / 'postgres'),
-- NEVER the function owner.
create or replace function public.protect_profile_sensitive_columns()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  raw_claims text := nullif(current_setting('request.jwt.claims', true), '');
  claims jsonb := '{}'::jsonb;
  jwt_role text;
begin
  if raw_claims is not null and left(ltrim(raw_claims), 1) = '{' then
    claims := raw_claims::jsonb;
  end if;

  jwt_role := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(claims ->> 'role', '')
  );

  -- Allow ONLY:
  --   1) Trusted server-side Supabase service_role API calls
  --   2) Direct SQL Editor / DBA maintenance (no API JWT present)
  if (current_user = 'service_role' and jwt_role = 'service_role')
     or (current_user in ('postgres', 'supabase_admin') and coalesce(jwt_role, '') = '') then
    return new;
  end if;

  if new.app_role is distinct from old.app_role then
    raise exception 'Permission denied: app_role cannot be modified by users'
      using errcode = '42501';
  end if;

  if new.firebase_uid is distinct from old.firebase_uid then
    raise exception 'Permission denied: firebase_uid cannot be modified by users'
      using errcode = '42501';
  end if;

  if new.id is distinct from old.id then
    raise exception 'Permission denied: profile id is immutable'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_profile_sensitive_columns on public.profiles;
create trigger trg_protect_profile_sensitive_columns
  before update on public.profiles
  for each row execute function public.protect_profile_sensitive_columns();

-- Restrict client UPDATE privileges strictly to verified existing editable columns
-- (excludes id, firebase_uid, app_role, email, created_at)
revoke update on public.profiles from public, authenticated, anon;
grant update (
  flick_id,
  display_name,
  avatar_url,
  banner_url,
  bio,
  gender,
  status,
  favorite_games,
  privacy_profile,
  show_online_status,
  notification_prefs,
  push_token,
  last_seen_at,
  updated_at
) on public.profiles to authenticated, anon;
grant all on public.profiles to service_role;

alter table public.profiles enable row level security;

-- Non-recursive update policy (no subquery on public.profiles)
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update to authenticated, anon
  using (id = public.get_my_profile_id())
  with check (id = public.get_my_profile_id());

-- ----------------------------------------------------------------------------
-- 4. REFRESH POSTGREST SCHEMA CACHE
-- ----------------------------------------------------------------------------
notify pgrst, 'reload schema';
