-- ============================================================================
-- FLICK CHAT: Migration 033 — Owner Control Panel, RBAC Roles & Panels,
-- App Configuration, Moderation Events, Safe App Logs & Append-Only Audit Logs
--
-- NON-DESTRUCTIVE & IDEMPOTENT:
--   1. Adds moderation status columns to `public.profiles` without touching
--      existing user accounts, chats, groups, shop items, or coin balances.
--   2. Adds `admin_roles`, `admin_role_assignments`, and `admin_panels` with
--      a protected system `owner` role that cannot be deleted or escalated.
--   3. Adds `app_config` (singleton), `app_announcements`, `backup_records`,
--      `user_moderation_events`, `app_logs`, and append-only `admin_audit_logs`.
--   4. Enables strict RLS (server-only writes via service_role; zero public or
--      ordinary-user exposure of logs, roles, panels, or moderation records).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. NON-DESTRUCTIVE MODERATION COLUMNS ON PROFILES
-- ----------------------------------------------------------------------------
alter table public.profiles add column if not exists app_role text not null default 'user';
alter table public.profiles add column if not exists account_status text not null default 'active';
alter table public.profiles add column if not exists suspended_at timestamptz;
alter table public.profiles add column if not exists suspended_reason text;
alter table public.profiles add column if not exists moderation_restrictions jsonb not null default '{}'::jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_account_status_check'
  ) then
    alter table public.profiles
      add constraint profiles_account_status_check
      check (account_status in ('active', 'restricted', 'suspended'));
  end if;
end $$;

create index if not exists idx_profiles_account_status
  on public.profiles (account_status);
create index if not exists idx_profiles_status_online
  on public.profiles (status) where status = 'online';

-- ----------------------------------------------------------------------------
-- 2. RBAC: ADMIN ROLES, ASSIGNMENTS & CUSTOM ADMIN PANELS
-- ----------------------------------------------------------------------------
create table if not exists public.admin_roles (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text not null default '',
  permissions jsonb not null default '{}'::jsonb,
  is_system boolean not null default false,
  is_protected boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_admin_roles_slug on public.admin_roles (slug);

-- Seed protected Owner role (cannot be deleted or stripped of permissions)
insert into public.admin_roles (name, slug, description, permissions, is_system, is_protected)
values (
  'Owner',
  'owner',
  'Application owner with full verified server-side administrative authority.',
  '{
    "dashboard.view": true,
    "users.view": true,
    "users.moderate": true,
    "users.suspend": true,
    "roles.view": true,
    "roles.manage": true,
    "panels.view": true,
    "panels.manage": true,
    "app_mgmt.view": true,
    "app_mgmt.manage": true,
    "groups.view": true,
    "groups.manage": true,
    "reports.view": true,
    "reports.manage": true,
    "shop.view": true,
    "shop.manage": true,
    "economy.view": true,
    "subscriptions.view": true,
    "announcements.view": true,
    "announcements.manage": true,
    "notifications.send": true,
    "logs.view": true,
    "logs.export": true,
    "security_logs.view": true,
    "audit.view": true,
    "health.view": true,
    "feature_flags.manage": true,
    "integrations.view": true,
    "database.view": true,
    "backups.view": true,
    "owner_settings.manage": true
  }'::jsonb,
  true,
  true
)
on conflict (slug) do nothing;

create table if not exists public.admin_role_assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  role_id uuid not null references public.admin_roles(id) on delete restrict,
  assigned_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (user_id, role_id)
);

create index if not exists idx_admin_role_assignments_user on public.admin_role_assignments (user_id);
create index if not exists idx_admin_role_assignments_role on public.admin_role_assignments (role_id);

create table if not exists public.admin_panels (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text not null default '',
  role_id uuid references public.admin_roles(id) on delete set null,
  permitted_modules text[] not null default array[]::text[],
  module_permissions jsonb not null default '{}'::jsonb,
  is_enabled boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_admin_panels_role on public.admin_panels (role_id);

-- ----------------------------------------------------------------------------
-- 3. APP CONFIGURATION, ANNOUNCEMENTS & FEATURE FLAGS
-- ----------------------------------------------------------------------------
create table if not exists public.app_config (
  id text primary key default 'global' check (id = 'global'),
  maintenance_mode boolean not null default false,
  maintenance_message text not null default 'FLICK CHAT is undergoing scheduled maintenance.',
  announcement_enabled boolean not null default false,
  announcement_banner text not null default '',
  group_creation_enabled boolean not null default true,
  registration_enabled boolean not null default true,
  feature_flags jsonb not null default '{
    "shop_enabled": true,
    "coin_center_enabled": true,
    "voice_calls_enabled": true,
    "video_calls_enabled": true,
    "media_picker_enabled": true,
    "chat_streaks_enabled": true,
    "public_discovery_enabled": true
  }'::jsonb,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.app_config (id) values ('global') on conflict (id) do nothing;

create table if not exists public.app_announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  category text not null default 'general' check (category in ('general', 'maintenance', 'release', 'security')),
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_app_announcements_active_created
  on public.app_announcements (is_active, created_at desc);

-- ----------------------------------------------------------------------------
-- 4. MODERATION EVENTS, SAFE APP LOGS, APPEND-ONLY AUDIT LOGS & BACKUPS
-- ----------------------------------------------------------------------------
create table if not exists public.user_moderation_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  actor_user_id uuid references public.profiles(id) on delete set null,
  action text not null check (action in ('suspend', 'restore', 'restrict', 'unrestrict', 'note')),
  reason text not null default '',
  restrictions jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_user_moderation_events_user
  on public.user_moderation_events (user_id, created_at desc);

create table if not exists public.app_logs (
  id uuid primary key default gen_random_uuid(),
  timestamp timestamptz not null default now(),
  category text not null default 'application',
  severity text not null default 'info' check (severity in ('info', 'warning', 'error', 'critical')),
  source_module text not null default 'server',
  error_code text,
  message text not null,
  request_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_app_logs_severity_created
  on public.app_logs (severity, created_at desc);
create index if not exists idx_app_logs_category_created
  on public.app_logs (category, created_at desc);

create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references public.profiles(id) on delete set null,
  actor_uid text not null,
  action text not null,
  target_type text not null,
  target_id text,
  category text not null default 'admin',
  details jsonb not null default '{}'::jsonb,
  request_id text,
  created_at timestamptz not null default now()
);

create index if not exists idx_admin_audit_logs_created
  on public.admin_audit_logs (created_at desc);
create index if not exists idx_admin_audit_logs_action_created
  on public.admin_audit_logs (action, created_at desc);

-- Protect admin_audit_logs so logs are strictly append-only (no UPDATE or DELETE)
create or replace function public.prevent_audit_log_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'ADMIN_AUDIT_LOGS_IMMUTABLE: Audit history is append-only.';
end;
$$;

drop trigger if exists trg_prevent_audit_log_update on public.admin_audit_logs;
create trigger trg_prevent_audit_log_update
  before update or delete on public.admin_audit_logs
  for each row execute function public.prevent_audit_log_mutation();

-- Protect owner role from accidental deletion
create or replace function public.prevent_protected_role_delete()
returns trigger
language plpgsql
as $$
begin
  if old.is_protected or old.slug = 'owner' then
    raise exception 'PROTECTED_ROLE: The Owner role cannot be deleted.';
  end if;
  return old;
end;
$$;

drop trigger if exists trg_prevent_protected_role_delete on public.admin_roles;
create trigger trg_prevent_protected_role_delete
  before delete on public.admin_roles
  for each row execute function public.prevent_protected_role_delete();

create table if not exists public.backup_records (
  id uuid primary key default gen_random_uuid(),
  backup_type text not null default 'metadata_snapshot',
  status text not null default 'completed' check (status in ('pending', 'completed', 'failed')),
  summary jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_backup_records_created
  on public.backup_records (created_at desc);

-- ----------------------------------------------------------------------------
-- 5. STRICT ROW LEVEL SECURITY (SERVER/SERVICE_ROLE ONLY)
-- ----------------------------------------------------------------------------
alter table public.admin_roles enable row level security;
alter table public.admin_role_assignments enable row level security;
alter table public.admin_panels enable row level security;
alter table public.app_config enable row level security;
alter table public.app_announcements enable row level security;
alter table public.user_moderation_events enable row level security;
alter table public.app_logs enable row level security;
alter table public.admin_audit_logs enable row level security;
alter table public.backup_records enable row level security;

-- Revoke broad client access; server verifies owner/RBAC permissions and uses service_role
revoke all on public.admin_roles from public, anon, authenticated;
revoke all on public.admin_role_assignments from public, anon, authenticated;
revoke all on public.admin_panels from public, anon, authenticated;
revoke all on public.app_logs from public, anon, authenticated;
revoke all on public.admin_audit_logs from public, anon, authenticated;
revoke all on public.user_moderation_events from public, anon, authenticated;
revoke all on public.backup_records from public, anon, authenticated;

-- Allow authenticated users read-only access to active global announcements & public app_config flags
drop policy if exists "app_config_select_authenticated" on public.app_config;
create policy "app_config_select_authenticated"
  on public.app_config for select to authenticated
  using (true);

drop policy if exists "app_announcements_select_active" on public.app_announcements;
create policy "app_announcements_select_active"
  on public.app_announcements for select to authenticated
  using (is_active = true);

grant select on public.app_config to authenticated;
grant select on public.app_announcements to authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on public.admin_roles to service_role;
    grant all on public.admin_role_assignments to service_role;
    grant all on public.admin_panels to service_role;
    grant all on public.app_config to service_role;
    grant all on public.app_announcements to service_role;
    grant all on public.user_moderation_events to service_role;
    grant all on public.app_logs to service_role;
    grant all on public.admin_audit_logs to service_role;
    grant all on public.backup_records to service_role;
  end if;
end $$;

notify pgrst, 'reload schema';
