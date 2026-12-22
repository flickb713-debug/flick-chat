-- Migration 025: Safe storage RLS policies and schema guard for custom GIFs & Stickers
-- Idempotent and non-destructive. Does NOT expose private DM attachments in chat-media.

-- 1. Ensure custom_media_items table and expected columns exist (safe if Migration 023 already ran)
create table if not exists public.custom_media_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('gif', 'sticker')),
  title text not null check (char_length(trim(title)) between 1 and 80),
  category text not null default 'custom' check (char_length(trim(category)) between 1 and 40),
  pack_name text not null default 'Personal' check (char_length(trim(pack_name)) between 1 and 60),
  url text not null,
  mime_type text not null,
  file_size bigint not null check (file_size > 0),
  is_public boolean not null default false,
  moderation_status text not null default 'approved' check (moderation_status in ('approved', 'pending', 'rejected')),
  created_at timestamptz not null default now()
);

alter table public.custom_media_items
  add column if not exists category text not null default 'custom',
  add column if not exists pack_name text not null default 'Personal',
  add column if not exists is_public boolean not null default false,
  add column if not exists moderation_status text not null default 'approved';

create index if not exists idx_custom_media_kind_created on public.custom_media_items (kind, created_at desc);
create index if not exists idx_custom_media_owner on public.custom_media_items (owner_id, kind);

-- 2. Storage RLS policies dedicated to custom-media/{profile_id}/...
-- Avoids casting 'custom-media' to uuid in existing conversation-scoped chat-media policies.
drop policy if exists "custom_media_storage_select" on storage.objects;
create policy "custom_media_storage_select"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'chat-media'
    and (storage.foldername(name))[1] = 'custom-media'
    and (
      (storage.foldername(name))[2] = (
        select id::text from public.profiles where firebase_uid = public.get_my_firebase_uid() limit 1
      )
      or exists (
        select 1 from public.custom_media_items m
        where m.is_public = true
          and m.moderation_status = 'approved'
          and (m.url = 'storage://chat-media/' || storage.objects.name or m.url like '%' || storage.objects.name)
      )
    )
  );

drop policy if exists "custom_media_storage_insert_own" on storage.objects;
create policy "custom_media_storage_insert_own"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'chat-media'
    and (storage.foldername(name))[1] = 'custom-media'
    and (storage.foldername(name))[2] = (
      select id::text from public.profiles where firebase_uid = public.get_my_firebase_uid() limit 1
    )
  );

drop policy if exists "custom_media_storage_delete_own" on storage.objects;
create policy "custom_media_storage_delete_own"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'chat-media'
    and (storage.foldername(name))[1] = 'custom-media'
    and (storage.foldername(name))[2] = (
      select id::text from public.profiles where firebase_uid = public.get_my_firebase_uid() limit 1
    )
  );
