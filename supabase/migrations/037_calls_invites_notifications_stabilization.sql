-- ============================================================================
-- FLICK CHAT: Migration 037 — Calls, Invites & Notifications Stabilization
--
-- Non-destructive & idempotent:
--   - Adds structured jsonb metadata to public.notifications for rich DM,
--     group invite, and system notification payloads & deep links.
--   - Relaxes group_invites.token length ceiling to 64 chars while keeping >= 4.
--   - Creates public.call_sessions for server-authoritative incoming/outgoing
--     voice and video call lifecycle, authorization, and recovery on resume.
--   - Uses public.get_my_profile_id() for all RLS policies.
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. Enrich notifications with structured metadata
alter table if exists public.notifications
  add column if not exists metadata jsonb not null default '{}'::jsonb;

create index if not exists idx_notifications_user_type_entity
  on public.notifications (user_id, type, entity_id, created_at desc);

-- 2. Allow high-entropy cryptographically random invite tokens up to 64 chars
do $$
begin
  if exists (
    select 1
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'group_invites'
      and c.conname = 'group_invites_token_check'
  ) then
    alter table public.group_invites drop constraint group_invites_token_check;
  end if;

  if exists (
    select 1
    from information_schema.tables
    where table_schema = 'public' and table_name = 'group_invites'
  ) then
    alter table public.group_invites
      add constraint group_invites_token_check
      check (char_length(trim(token)) between 4 and 64);

    alter table public.group_invites
      add column if not exists metadata jsonb not null default '{}'::jsonb;
  end if;
end $$;

-- 3. Authoritative Call Sessions table (supports active ringing, recovery & audit)
create table if not exists public.call_sessions (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  caller_id uuid not null references public.profiles(id) on delete cascade,
  callee_id uuid not null references public.profiles(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete set null,
  call_type text not null check (call_type in ('voice', 'video')),
  status text not null default 'ringing' check (
    status in ('ringing', 'accepted', 'declined', 'cancelled', 'missed', 'ended')
  ),
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  ended_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  check (caller_id <> callee_id)
);

create index if not exists idx_call_sessions_callee_status
  on public.call_sessions (callee_id, status, created_at desc);

create index if not exists idx_call_sessions_caller_status
  on public.call_sessions (caller_id, status, created_at desc);

alter table public.call_sessions enable row level security;

drop policy if exists "call_sessions_select_participant" on public.call_sessions;
create policy "call_sessions_select_participant"
  on public.call_sessions for select to authenticated
  using (
    caller_id = public.get_my_profile_id()
    or callee_id = public.get_my_profile_id()
  );

drop policy if exists "call_sessions_insert_caller" on public.call_sessions;
create policy "call_sessions_insert_caller"
  on public.call_sessions for insert to authenticated
  with check (caller_id = public.get_my_profile_id());

drop policy if exists "call_sessions_update_participant" on public.call_sessions;
create policy "call_sessions_update_participant"
  on public.call_sessions for update to authenticated
  using (
    caller_id = public.get_my_profile_id()
    or callee_id = public.get_my_profile_id()
  )
  with check (
    caller_id = public.get_my_profile_id()
    or callee_id = public.get_my_profile_id()
  );

grant select, insert, update on public.call_sessions to authenticated;
grant all on public.call_sessions to service_role;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.call_sessions;
    exception when duplicate_object then
      null;
    end;
  end if;
end $$;

notify pgrst, 'reload schema';
