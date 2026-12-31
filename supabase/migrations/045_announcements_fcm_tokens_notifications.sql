-- ============================================================================
-- 045_announcements_fcm_tokens_notifications.sql
--
-- Non-destructive additive migration for FLICK CHAT:
--   1. Extends `public.app_announcements` with structured update fields
--      (description, version, download_url, status, published_at,
--      notification_sent_at, notification_idempotency_key,
--      notification_sent_count, updated_by).
--   2. Adds `public.app_announcement_history` for publication & edit audit logs.
--   3. Adds `public.user_fcm_tokens` for secure multi-device FCM token storage.
--   4. Adds `public.notification_deliveries` for duplicate-delivery protection.
--   5. Adds strict RLS policies and performance indexes.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. EXTEND `public.app_announcements`
-- ----------------------------------------------------------------------------
create table if not exists public.app_announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null default '',
  category text not null default 'release',
  is_active boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.app_announcements add column if not exists description text not null default '';
alter table public.app_announcements add column if not exists version text not null default '';
alter table public.app_announcements add column if not exists download_url text;
alter table public.app_announcements add column if not exists status text not null default 'draft';
alter table public.app_announcements add column if not exists published_at timestamptz;
alter table public.app_announcements add column if not exists notification_sent_at timestamptz;
alter table public.app_announcements add column if not exists notification_idempotency_key text;
alter table public.app_announcements add column if not exists notification_sent_count integer not null default 0;
alter table public.app_announcements add column if not exists updated_by uuid references public.profiles(id) on delete set null;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'app_announcements_status_check'
  ) then
    alter table public.app_announcements
      add constraint app_announcements_status_check
      check (status in ('draft', 'published', 'archived'));
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'app_announcements_download_url_check'
  ) then
    alter table public.app_announcements
      add constraint app_announcements_download_url_check
      check (
        download_url is null
        or download_url = ''
        or download_url ~* '^https?://'
      );
  end if;
end $$;

-- Backfill legacy active announcements safely into published update announcements
update public.app_announcements
set
  description = case when description = '' then coalesce(body, '') else description end,
  status = case when is_active = true and status = 'draft' and published_at is null then 'published' else status end,
  published_at = case when is_active = true and published_at is null then created_at else published_at end
where description = '' or (is_active = true and published_at is null);

create unique index if not exists idx_app_announcements_notif_idemp
  on public.app_announcements (notification_idempotency_key)
  where notification_idempotency_key is not null;

create index if not exists idx_app_announcements_status_published
  on public.app_announcements (status, is_active, published_at desc nulls last, created_at desc);

alter table public.app_announcements enable row level security;

drop policy if exists "app_announcements_select_active" on public.app_announcements;
drop policy if exists "app_announcements_select_published" on public.app_announcements;
create policy "app_announcements_select_published"
  on public.app_announcements
  for select
  using (status = 'published' and is_active = true);

-- Only service_role (verified backend Owner API) may insert/update/delete announcements.
revoke insert, update, delete on public.app_announcements from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. ANNOUNCEMENT PUBLICATION & EDIT HISTORY
-- ----------------------------------------------------------------------------
create table if not exists public.app_announcement_history (
  id uuid primary key default gen_random_uuid(),
  announcement_id uuid not null references public.app_announcements(id) on delete cascade,
  action text not null check (action in ('created_draft', 'edited', 'published', 'notification_resent', 'archived')),
  actor_user_id uuid references public.profiles(id) on delete set null,
  actor_uid text,
  snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_app_announcement_history_ann_created
  on public.app_announcement_history (announcement_id, created_at desc);

alter table public.app_announcement_history enable row level security;
revoke all on public.app_announcement_history from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. MULTI-DEVICE FCM TOKEN REGISTRY
-- ----------------------------------------------------------------------------
create table if not exists public.user_fcm_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  token text not null,
  platform text not null default 'android' check (platform in ('android', 'ios', 'web')),
  device_label text,
  is_active boolean not null default true,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_id, token)
);

create index if not exists idx_user_fcm_tokens_user_active
  on public.user_fcm_tokens (user_id, is_active, last_seen_at desc);

create index if not exists idx_user_fcm_tokens_token
  on public.user_fcm_tokens (token);

alter table public.user_fcm_tokens enable row level security;

drop policy if exists "user_fcm_tokens_owner_select" on public.user_fcm_tokens;
create policy "user_fcm_tokens_owner_select"
  on public.user_fcm_tokens
  for select
  to authenticated
  using (user_id = public.get_my_profile_id());

grant select on public.user_fcm_tokens to authenticated;
revoke insert, update, delete on public.user_fcm_tokens from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. NOTIFICATION DELIVERY LEDGER (DUPLICATE PREVENTION)
-- ----------------------------------------------------------------------------
create table if not exists public.notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  idempotency_key text not null unique,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  category text not null,
  channel text not null default 'push' check (channel in ('push', 'in_app', 'both')),
  status text not null default 'pending' check (status in ('pending', 'sent', 'skipped', 'failed')),
  reason text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_notification_deliveries_recipient_created
  on public.notification_deliveries (recipient_id, created_at desc);

alter table public.notification_deliveries enable row level security;
revoke all on public.notification_deliveries from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. PERFORMANCE INDEXES FOR NOTIFICATIONS, ROLES, TAGS & FRIENDS
-- ----------------------------------------------------------------------------
create index if not exists idx_notifications_user_read_created
  on public.notifications (user_id, is_read, created_at desc);

create index if not exists idx_admin_role_assignments_user_role
  on public.admin_role_assignments (user_id, role_id);

create index if not exists idx_friendships_users_status
  on public.friendships (requester_id, addressee_id, status);

-- Backfill existing profiles.push_token into user_fcm_tokens safely
insert into public.user_fcm_tokens (user_id, token, platform, is_active)
select id, push_token, 'android', true
from public.profiles
where push_token is not null and length(trim(push_token)) > 10
on conflict (user_id, token) do nothing;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on public.app_announcements to service_role;
    grant all on public.app_announcement_history to service_role;
    grant all on public.user_fcm_tokens to service_role;
    grant all on public.notification_deliveries to service_role;
  end if;
end $$;

notify pgrst, 'reload schema';
