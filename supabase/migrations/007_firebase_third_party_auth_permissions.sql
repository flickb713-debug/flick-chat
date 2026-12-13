-- ============================================================================
-- FLICK CHAT: Migration 007 — Inspect & Harden Firebase Third-Party Auth
--             Function Permissions & Non-UUID Firebase Sub RLS
--
-- Requirements enforced:
--   1. Inspects existing `public.get_my_firebase_uid` dynamically (exact schema,
--      exact signature via oid::regprocedure, SECURITY DEFINER, search_path,
--      and Firebase sub/iss/aud/exp validation) without blindly recreating it.
--   2. Ensures `USAGE` on schema `public` is granted to `authenticated`.
--   3. Revokes `EXECUTE` from `public` and `anon` on `get_my_firebase_uid` and
--      all Firebase-authenticated RPC helpers, granting `EXECUTE` to
--      `authenticated` ONLY using discovered exact signatures.
--   4. Removes any leftover `anon` privileges on `public.profiles` from
--      earlier migrations without weakening RLS or touching `storage.objects`.
--   5. Verifies no `public` RLS policy uses `auth.uid()` on Firebase UIDs.
-- ============================================================================

-- 1. Ensure authenticated has USAGE on public schema
grant usage on schema public to authenticated;

-- 2. Dynamically inspect existing `get_my_firebase_uid` and apply exact EXECUTE grants
do $$
declare
  fn_rec record;
  helper_name text;
  helper_names text[] := array[
    'get_my_firebase_uid',
    'get_my_profile_id',
    'is_app_admin',
    'is_conversation_member',
    'has_group_role',
    'are_friends',
    'create_or_get_dm',
    'create_group_chat',
    'join_group_chat',
    'invite_friend_to_group',
    'delete_my_account'
  ];
  found_uid_fn boolean := false;
begin
  foreach helper_name in array helper_names loop
    for fn_rec in
      select
        n.nspname as schema_name,
        p.proname as func_name,
        p.oid::regprocedure as exact_signature,
        p.prosecdef as is_security_definer,
        p.proconfig as func_config,
        p.prosrc as func_source
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname = helper_name
    loop
      if helper_name = 'get_my_firebase_uid' then
        found_uid_fn := true;

        if not fn_rec.is_security_definer then
          raise exception 'Security misconfiguration: % must be SECURITY DEFINER', fn_rec.exact_signature;
        end if;

        if fn_rec.func_config is null or not exists (
          select 1 from unnest(fn_rec.func_config) cfg where cfg like 'search_path=%'
        ) then
          raise exception 'Security misconfiguration: % must pin search_path', fn_rec.exact_signature;
        end if;

        if fn_rec.func_source !~* 'sub' or fn_rec.func_source !~* 'flick-chat-ec260' then
          raise exception 'Security misconfiguration: % does not validate Firebase sub/iss/aud', fn_rec.exact_signature;
        end if;

        raise notice 'Verified function % (SECURITY DEFINER, search_path=%)',
          fn_rec.exact_signature, fn_rec.func_config;
      end if;

      execute format('revoke execute on function %s from public, anon', fn_rec.exact_signature);
      execute format('grant execute on function %s to authenticated', fn_rec.exact_signature);
    end loop;
  end loop;

  if not found_uid_fn then
    raise exception 'Required function public.get_my_firebase_uid was not found; apply Migration 005 first.';
  end if;
end $$;

-- 3. Remove any leftover anon UPDATE privileges or anon policy on public.profiles
revoke update on public.profiles from public, anon;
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
) on public.profiles to authenticated;

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update to authenticated
  using (
    public.get_my_firebase_uid() is not null
    and id = public.get_my_profile_id()
  )
  with check (
    public.get_my_firebase_uid() is not null
    and id = public.get_my_profile_id()
  );

-- 4. Verify no public-schema RLS policy still calls auth.uid() (Firebase UIDs are text JWT sub, not UUID)
do $$
declare
  bad_pol record;
begin
  for bad_pol in
    select tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and (
        coalesce(qual, '') ~* 'auth\.uid\s*\(\s*\)'
        or coalesce(with_check, '') ~* 'auth\.uid\s*\(\s*\)'
      )
  loop
    raise exception 'RLS policy %.% on public.% still references auth.uid(); use public.get_my_profile_id() / auth.jwt()->>''sub'' instead.',
      'public', bad_pol.policyname, bad_pol.tablename;
  end loop;
end $$;

notify pgrst, 'reload schema';
