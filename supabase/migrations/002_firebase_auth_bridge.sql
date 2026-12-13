-- ============================================================================
-- FLICK CHAT: Non-Destructive Firebase Authentication Identity Bridge
-- Preserves all existing profiles, friendships, chats, messages, groups & files.
-- ============================================================================

-- 1. Allow profiles.id to exist for Firebase-authenticated users while keeping
--    all existing UUID primary keys and foreign keys intact across the database.
alter table public.profiles
  drop constraint if exists profiles_id_fkey;

alter table public.profiles
  alter column id set default gen_random_uuid();

-- 2. Add stable Firebase UID identity and email lookup columns
alter table public.profiles
  add column if not exists firebase_uid text;

alter table public.profiles
  add column if not exists email text;

create unique index if not exists idx_profiles_firebase_uid
  on public.profiles (firebase_uid)
  where firebase_uid is not null;

create index if not exists idx_profiles_email_lower
  on public.profiles (lower(email))
  where email is not null;

-- 3. Non-destructively backfill email from auth.users (if present) so existing
--    accounts match seamlessly when users sign in with Firebase Auth.
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'auth' and table_name = 'users') then
    update public.profiles p
    set email = lower(u.email)
    from auth.users u
    where p.id = u.id
      and p.email is null
      and u.email is not null;
  end if;
end $$;

-- 4. Update self-service account deletion RPC to work cleanly for both
--    Firebase-bridged profiles and legacy auth.users rows.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Authentication required';
  end if;

  delete from public.profiles where id = me;
  delete from auth.users where id = me;
end;
$$;
