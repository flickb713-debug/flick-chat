-- ============================================================================
-- FLICK CHAT: Migration 004 — Secure Storage Buckets & Robust RLS Policies
-- ============================================================================

-- Ensure storage schema buckets exist
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('avatars', 'avatars', true, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/gif']),
  ('banners', 'banners', true, 10485760, array['image/jpeg', 'image/png', 'image/webp']),
  ('group-assets', 'group-assets', true, 10485760, array['image/jpeg', 'image/png', 'image/webp']),
  ('chat-media', 'chat-media', false, 52428800, array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'video/quicktime']),
  ('voice-messages', 'voice-messages', false, 15728640, array['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg', 'audio/wav'])
on conflict (id) do nothing;

-- 1. Avatars (Public read, Owner insert/update/delete)
drop policy if exists "avatars_public_read" on storage.objects;
create policy "avatars_public_read" on storage.objects 
  for select to public 
  using (bucket_id = 'avatars');

drop policy if exists "avatars_user_upload" on storage.objects;
create policy "avatars_user_upload" on storage.objects 
  for insert to authenticated
  with check (
    bucket_id = 'avatars' 
    and (
      (storage.foldername(name))[1] = public.get_my_profile_id()::text
      or exists (
        select 1 from public.profiles p
        where p.id::text = (storage.foldername(name))[1]
          and p.firebase_uid = nullif(current_setting('request.jwt.claim.sub', true), '')
      )
    )
  );

drop policy if exists "avatars_user_update" on storage.objects;
create policy "avatars_user_update" on storage.objects 
  for update to authenticated
  using (
    bucket_id = 'avatars' 
    and (
      (storage.foldername(name))[1] = public.get_my_profile_id()::text
      or exists (
        select 1 from public.profiles p
        where p.id::text = (storage.foldername(name))[1]
          and p.firebase_uid = nullif(current_setting('request.jwt.claim.sub', true), '')
      )
    )
  )
  with check (
    bucket_id = 'avatars' 
    and (
      (storage.foldername(name))[1] = public.get_my_profile_id()::text
      or exists (
        select 1 from public.profiles p
        where p.id::text = (storage.foldername(name))[1]
          and p.firebase_uid = nullif(current_setting('request.jwt.claim.sub', true), '')
      )
    )
  );

drop policy if exists "avatars_user_delete" on storage.objects;
create policy "avatars_user_delete" on storage.objects 
  for delete to authenticated
  using (
    bucket_id = 'avatars' 
    and (
      (storage.foldername(name))[1] = public.get_my_profile_id()::text
      or exists (
        select 1 from public.profiles p
        where p.id::text = (storage.foldername(name))[1]
          and p.firebase_uid = nullif(current_setting('request.jwt.claim.sub', true), '')
      )
    )
  );

-- 2. Banners (Public read, Owner insert/update/delete)
drop policy if exists "banners_public_read" on storage.objects;
create policy "banners_public_read" on storage.objects 
  for select to public 
  using (bucket_id = 'banners');

drop policy if exists "banners_user_upload" on storage.objects;
create policy "banners_user_upload" on storage.objects 
  for insert to authenticated
  with check (
    bucket_id = 'banners' 
    and (
      (storage.foldername(name))[1] = public.get_my_profile_id()::text
      or exists (
        select 1 from public.profiles p
        where p.id::text = (storage.foldername(name))[1]
          and p.firebase_uid = nullif(current_setting('request.jwt.claim.sub', true), '')
      )
    )
  );

drop policy if exists "banners_user_update" on storage.objects;
create policy "banners_user_update" on storage.objects 
  for update to authenticated
  using (
    bucket_id = 'banners' 
    and (
      (storage.foldername(name))[1] = public.get_my_profile_id()::text
      or exists (
        select 1 from public.profiles p
        where p.id::text = (storage.foldername(name))[1]
          and p.firebase_uid = nullif(current_setting('request.jwt.claim.sub', true), '')
      )
    )
  )
  with check (
    bucket_id = 'banners' 
    and (
      (storage.foldername(name))[1] = public.get_my_profile_id()::text
      or exists (
        select 1 from public.profiles p
        where p.id::text = (storage.foldername(name))[1]
          and p.firebase_uid = nullif(current_setting('request.jwt.claim.sub', true), '')
      )
    )
  );

drop policy if exists "banners_user_delete" on storage.objects;
create policy "banners_user_delete" on storage.objects 
  for delete to authenticated
  using (
    bucket_id = 'banners' 
    and (
      (storage.foldername(name))[1] = public.get_my_profile_id()::text
      or exists (
        select 1 from public.profiles p
        where p.id::text = (storage.foldername(name))[1]
          and p.firebase_uid = nullif(current_setting('request.jwt.claim.sub', true), '')
      )
    )
  );

-- 3. Group assets (Public read, authenticated member/owner insert)
drop policy if exists "group_assets_public_read" on storage.objects;
create policy "group_assets_public_read" on storage.objects 
  for select to public 
  using (bucket_id = 'group-assets');

drop policy if exists "group_assets_auth_upload" on storage.objects;
create policy "group_assets_auth_upload" on storage.objects 
  for insert to authenticated
  with check (
    bucket_id = 'group-assets' 
    and (
      (storage.foldername(name))[1] = public.get_my_profile_id()::text
      or exists (
        select 1 from public.profiles p
        where p.id::text = (storage.foldername(name))[1]
          and p.firebase_uid = nullif(current_setting('request.jwt.claim.sub', true), '')
      )
    )
  );

-- 4. Chat media (Private bucket, conversation members only)
drop policy if exists "chat_media_member_read" on storage.objects;
create policy "chat_media_member_read" on storage.objects 
  for select to authenticated
  using (
    bucket_id = 'chat-media' 
    and public.is_conversation_member(((storage.foldername(name))[1])::uuid, public.get_my_profile_id())
  );

drop policy if exists "chat_media_member_upload" on storage.objects;
create policy "chat_media_member_upload" on storage.objects 
  for insert to authenticated
  with check (
    bucket_id = 'chat-media' 
    and public.is_conversation_member(((storage.foldername(name))[1])::uuid, public.get_my_profile_id())
  );

-- 5. Voice messages (Private bucket, conversation members only)
drop policy if exists "voice_messages_member_read" on storage.objects;
create policy "voice_messages_member_read" on storage.objects 
  for select to authenticated
  using (
    bucket_id = 'voice-messages' 
    and public.is_conversation_member(((storage.foldername(name))[1])::uuid, public.get_my_profile_id())
  );

drop policy if exists "voice_messages_member_upload" on storage.objects;
create policy "voice_messages_member_upload" on storage.objects 
  for insert to authenticated
  with check (
    bucket_id = 'voice-messages' 
    and public.is_conversation_member(((storage.foldername(name))[1])::uuid, public.get_my_profile_id())
  );

-- Notify PostgREST to reload schema
notify pgrst, 'reload schema';
