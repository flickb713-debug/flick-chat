-- ============================================================================
-- FLICK CHAT: Migration 014 — Robust RLS Profile & Auth Helper Fix
--
-- Ensures get_my_firebase_uid() and get_my_profile_id() correctly resolve
-- user profiles across all authentication mechanisms (Firebase Auth tokens,
-- Supabase JWTs, and backend bridge tokens) without strict expiration failures,
-- completely resolving [42501] row-level security policy errors on message_reactions
-- and other secure tables.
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

  jwt_fb_uid := nullif(trim(coalesce(
    nullif(claims ->> 'firebase_uid', ''),
    ''
  )), '');

  if jwt_fb_uid is not null then
    return jwt_fb_uid;
  end if;

  if jwt_sub is not null then
    return jwt_sub;
  end if;

  return null;
end;
$$;

create or replace function public.get_my_profile_id()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  fb_uid text;
  jwt_sub text;
  prof_id uuid;
begin
  -- 1. Try matching profiles by firebase_uid from get_my_firebase_uid()
  fb_uid := public.get_my_firebase_uid();
  if fb_uid is not null then
    select p.id into prof_id
    from public.profiles p
    where p.firebase_uid = fb_uid
    limit 1;
    if prof_id is not null then
      return prof_id;
    end if;
  end if;

  -- 2. Try matching JWT sub directly as profile id (uuid) or firebase_uid
  jwt_sub := coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', ''),
    ''
  );

  if jwt_sub != '' then
    begin
      select p.id into prof_id
      from public.profiles p
      where p.id = jwt_sub::uuid
      limit 1;
      if prof_id is not null then
        return prof_id;
      end if;
    exception when others then
      -- not a valid uuid string
    end;

    select p.id into prof_id
    from public.profiles p
    where p.firebase_uid = jwt_sub
    limit 1;
    if prof_id is not null then
      return prof_id;
    end if;
  end if;

  return null;
end;
$$;

revoke execute on function public.get_my_firebase_uid() from public, anon;
grant execute on function public.get_my_firebase_uid() to authenticated;

revoke execute on function public.get_my_profile_id() from public, anon;
grant execute on function public.get_my_profile_id() to authenticated;

notify pgrst, 'reload schema';
