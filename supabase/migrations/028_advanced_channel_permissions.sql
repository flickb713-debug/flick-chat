-- ============================================================================
-- FLICK CHAT: Migration 028 — Advanced Channel, Category & Permission System
--
-- NON-DESTRUCTIVE & IDEMPOTENT:
--   - Extends existing group_categories, group_channels, and group_roles.
--   - Adds channel_permission_overrides for Allow / Deny / Inherit rules
--     on both categories and channels, targeting roles or specific members.
--   - Never uses auth.uid(); binds Firebase JWT via public.get_my_profile_id().
--   - Does NOT modify or drop existing messages, DMs, friends, or tables.
-- ============================================================================

create extension if not exists pgcrypto;

-- 0. Ensure helper functions & prerequisite tables exist (safe fallback if 005/009/014/027 were skipped)
do $$
begin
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
end $$;

create table if not exists public.group_roles (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 32),
  slug text not null check (slug ~ '^[a-z0-9_-]{2,32}$'),
  color text not null default '#FFFFFF',
  position integer not null default 10,
  is_system boolean not null default false,
  permissions jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (conversation_id, slug)
);

create table if not exists public.group_categories (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 60),
  position integer not null default 0,
  is_collapsed_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_group_categories_conv_pos
  on public.group_categories (conversation_id, position, created_at);

alter table public.group_categories enable row level security;

drop policy if exists "group_categories_select_member" on public.group_categories;
create policy "group_categories_select_member"
  on public.group_categories for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

drop policy if exists "group_categories_manage_staff" on public.group_categories;
create policy "group_categories_manage_staff"
  on public.group_categories for all to authenticated
  using (
    exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = group_categories.conversation_id
        and cm.user_id = public.get_my_profile_id()
        and cm.role in ('owner', 'admin')
    )
    or exists (
      select 1 from public.conversations c
      where c.id = group_categories.conversation_id
        and c.created_by = public.get_my_profile_id()
    )
  )
  with check (
    exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = group_categories.conversation_id
        and cm.user_id = public.get_my_profile_id()
        and cm.role in ('owner', 'admin')
    )
    or exists (
      select 1 from public.conversations c
      where c.id = group_categories.conversation_id
        and c.created_by = public.get_my_profile_id()
    )
  );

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

alter table public.group_channels
  add column if not exists category_id uuid references public.group_categories(id) on delete set null;

-- 1. Extend public.group_categories with privacy, description & permissions jsonb
alter table public.group_categories
  add column if not exists is_private boolean not null default false,
  add column if not exists description text not null default '',
  add column if not exists permissions jsonb not null default '{}'::jsonb;

-- 2. Extend public.group_roles with optional emoji/icon metadata
alter table public.group_roles
  add column if not exists icon_emoji text;

-- 3. Extend public.group_channels with notification default & category sync flag
alter table public.group_channels
  add column if not exists notify_default text not null default 'all',
  add column if not exists sync_permissions boolean not null default false;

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

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'group_channels_notify_default_check'
      and conrelid = 'public.group_channels'::regclass
  ) then
    alter table public.group_channels
      add constraint group_channels_notify_default_check
      check (notify_default in ('all', 'mentions', 'none'));
  end if;
end $$;

-- 4. Channel & Category Permission Overrides (Allow / Deny / Inherit)
create table if not exists public.channel_permission_overrides (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  target_type text not null check (target_type in ('category', 'channel')),
  target_id uuid not null,
  subject_type text not null check (subject_type in ('role', 'member')),
  subject_id text not null check (char_length(trim(subject_id)) between 1 and 80),
  overrides jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (conversation_id, target_type, target_id, subject_type, subject_id)
);

create index if not exists idx_channel_perm_overrides_conv
  on public.channel_permission_overrides (conversation_id);

create index if not exists idx_channel_perm_overrides_target
  on public.channel_permission_overrides (conversation_id, target_type, target_id);

create index if not exists idx_channel_perm_overrides_subject
  on public.channel_permission_overrides (conversation_id, subject_type, subject_id);

alter table public.channel_permission_overrides enable row level security;

drop policy if exists "channel_perm_overrides_select_member" on public.channel_permission_overrides;
create policy "channel_perm_overrides_select_member"
  on public.channel_permission_overrides for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

drop policy if exists "channel_perm_overrides_manage_staff" on public.channel_permission_overrides;
create policy "channel_perm_overrides_manage_staff"
  on public.channel_permission_overrides for all to authenticated
  using (
    exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = channel_permission_overrides.conversation_id
        and cm.user_id = public.get_my_profile_id()
        and cm.role in ('owner', 'admin')
    )
    or exists (
      select 1 from public.conversations c
      where c.id = channel_permission_overrides.conversation_id
        and c.created_by = public.get_my_profile_id()
    )
  )
  with check (
    exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = channel_permission_overrides.conversation_id
        and cm.user_id = public.get_my_profile_id()
        and cm.role in ('owner', 'admin')
    )
    or exists (
      select 1 from public.conversations c
      where c.id = channel_permission_overrides.conversation_id
        and c.created_by = public.get_my_profile_id()
    )
  );

-- 5. Ensure Realtime publication includes permission overrides & roles
do $$
declare
  tbl text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach tbl in array array[
      'channel_permission_overrides',
      'group_roles'
    ] loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = tbl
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
