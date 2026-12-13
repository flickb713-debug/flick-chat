-- ============================================================================
-- FLICK CHAT: Migration 003 — Secure Non-Destructive Profiles Schema & Hardened RLS
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. Ensure public.profiles table exists with all required columns
create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  firebase_uid text unique,
  email text,
  flick_id text not null default 'FLICK-0000',
  display_name text not null default 'Player',
  avatar_url text,
  banner_url text,
  bio text not null default '',
  gender text not null default 'prefer_not_to_say'
    check (gender in ('male', 'female', 'prefer_not_to_say')),
  status text not null default 'online'
    check (status in ('online', 'away', 'dnd', 'offline')),
  favorite_games text[] not null default '{}',
  privacy_profile text not null default 'public'
    check (privacy_profile in ('public', 'friends', 'private')),
  show_online_status boolean not null default true,
  notification_prefs jsonb not null default '{"messages":true,"friend_requests":true,"group_invites":true,"mentions":true,"system":true}'::jsonb,
  push_token text,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Ensure columns exist non-destructively
alter table public.profiles add column if not exists firebase_uid text;
alter table public.profiles add column if not exists email text;
alter table public.profiles add column if not exists flick_id text not null default 'FLICK-0000';
alter table public.profiles add column if not exists display_name text not null default 'Player';
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists banner_url text;
alter table public.profiles add column if not exists bio text not null default '';
alter table public.profiles add column if not exists gender text not null default 'prefer_not_to_say';
alter table public.profiles add column if not exists status text not null default 'online';
alter table public.profiles add column if not exists favorite_games text[] not null default '{}';
alter table public.profiles add column if not exists privacy_profile text not null default 'public';
alter table public.profiles add column if not exists show_online_status boolean not null default true;
alter table public.profiles add column if not exists notification_prefs jsonb not null default '{}'::jsonb;
alter table public.profiles add column if not exists push_token text;
alter table public.profiles add column if not exists last_seen_at timestamptz not null default now();
alter table public.profiles add column if not exists created_at timestamptz not null default now();
alter table public.profiles add column if not exists updated_at timestamptz not null default now();

-- 3. Deterministic conflict-resolution plan for flick_id with strict tie-breaking (created_at asc, id asc)
do $$
declare
  rec record;
  chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  new_flick text;
  i int;
begin
  -- First fix null or empty or default flick_id
  for rec in select id from public.profiles where flick_id is null or flick_id = 'FLICK-0000' or flick_id = '' loop
    loop
      new_flick := 'FLICK-';
      for i in 1..6 loop
        new_flick := new_flick || substr(chars, floor(random() * length(chars) + 1)::int, 1);
      end loop;
      exit when not exists (select 1 from public.profiles where upper(flick_id) = upper(new_flick));
    end loop;
    update public.profiles set flick_id = new_flick where id = rec.id;
  end loop;

  -- Next fix duplicate flick_ids deterministically using created_at asc, id asc tie-breaker
  for rec in 
    select p.id 
    from public.profiles p
    join (
      select upper(flick_id) as fid, min(created_at) as min_created, min(id) as min_id
      from public.profiles
      group by upper(flick_id)
      having count(*) > 1
    ) dup on upper(p.flick_id) = dup.fid 
    where (p.created_at > dup.min_created) or (p.created_at = dup.min_created and p.id > dup.min_id)
  loop
    loop
      new_flick := 'FLICK-';
      for i in 1..6 loop
        new_flick := new_flick || substr(chars, floor(random() * length(chars) + 1)::int, 1);
      end loop;
      exit when not exists (select 1 from public.profiles where upper(flick_id) = upper(new_flick));
    end loop;
    update public.profiles set flick_id = new_flick where id = rec.id;
  end loop;
end $$;

-- 4. Create unique indexes safely
create unique index if not exists idx_profiles_firebase_uid
  on public.profiles (firebase_uid)
  where firebase_uid is not null;

create unique index if not exists idx_profiles_flick_id_upper
  on public.profiles (upper(flick_id));

create index if not exists idx_profiles_email_lower
  on public.profiles (lower(email))
  where email is not null;

-- 5. Hardened Security Helper Functions (SECURITY DEFINER with empty search_path & fully qualified objects)
create or replace function public.get_my_profile_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id from public.profiles p where p.firebase_uid = nullif(current_setting('request.jwt.claim.sub', true), '') limit 1;
$$;

create or replace function public.are_friends(user_a uuid, user_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and ((f.requester_id = user_a and f.addressee_id = user_b)
        or (f.requester_id = user_b and f.addressee_id = user_a))
  );
$$;

-- Restrict function execution permissions
revoke execute on function public.get_my_profile_id() from public, anon;
grant execute on function public.get_my_profile_id() to authenticated;

revoke execute on function public.are_friends(uuid, uuid) from public, anon;
grant execute on function public.are_friends(uuid, uuid) to authenticated;

-- 6. Enable Row Level Security (RLS)
alter table public.profiles enable row level security;

-- 7. Privacy-Aware Non-Recursive RLS Policies (Public, Friends-only, Private)
drop policy if exists "profiles_select_privacy" on public.profiles;
create policy "profiles_select_privacy"
  on public.profiles for select to authenticated
  using (
    firebase_uid = nullif(current_setting('request.jwt.claim.sub', true), '')
    or (
      privacy_profile = 'public'
    )
    or (
      privacy_profile = 'friends'
      and public.are_friends(public.get_my_profile_id(), id)
    )
  );

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert to authenticated
  with check (firebase_uid = nullif(current_setting('request.jwt.claim.sub', true), ''));

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update to authenticated
  using (firebase_uid = nullif(current_setting('request.jwt.claim.sub', true), ''))
  with check (firebase_uid = nullif(current_setting('request.jwt.claim.sub', true), ''));

-- 8. Safe Public Profile View with security_invoker = true and firebase_uid hidden from public view
create or replace view public.profiles_public with (security_invoker = true) as
select
  id,
  case when firebase_uid = nullif(current_setting('request.jwt.claim.sub', true), '') then email else null end as email,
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
  case when firebase_uid = nullif(current_setting('request.jwt.claim.sub', true), '') then notification_prefs else null end as notification_prefs,
  case when firebase_uid = nullif(current_setting('request.jwt.claim.sub', true), '') then push_token else null end as push_token,
  last_seen_at,
  created_at,
  updated_at
from public.profiles;

grant select on public.profiles_public to authenticated, anon;

-- 9. Notify PostgREST to reload its schema cache
notify pgrst, 'reload schema';
