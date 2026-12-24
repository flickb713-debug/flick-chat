-- ============================================================================
-- FLICK CHAT: Migration 031 — Settings, Call History & Support Requests
--
-- Non-destructive & idempotent.
--   - Adds optional phone_number and chat_background_url columns to profiles.
--   - Creates call_history for real per-user incoming/outgoing/missed call records.
--   - Creates support_requests for Help Center reports & contact support messages.
--   - Uses public.get_my_profile_id() for all RLS policies (never auth.uid()).
-- ============================================================================

create extension if not exists pgcrypto;

alter table public.profiles
  add column if not exists phone_number text,
  add column if not exists chat_background_url text;

create table if not exists public.call_history (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  peer_id uuid references public.profiles(id) on delete set null,
  peer_name text not null default 'Unknown User',
  peer_avatar_url text,
  call_type text not null check (call_type in ('voice', 'video')),
  direction text not null check (direction in ('incoming', 'outgoing')),
  status text not null check (status in ('completed', 'missed', 'declined', 'cancelled')),
  duration_seconds integer not null default 0 check (duration_seconds >= 0),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_call_history_user_started
  on public.call_history (user_id, started_at desc);

alter table public.call_history enable row level security;

drop policy if exists "call_history_select_own" on public.call_history;
create policy "call_history_select_own"
  on public.call_history for select to authenticated
  using (user_id = public.get_my_profile_id());

drop policy if exists "call_history_insert_own" on public.call_history;
create policy "call_history_insert_own"
  on public.call_history for insert to authenticated
  with check (user_id = public.get_my_profile_id());

drop policy if exists "call_history_delete_own" on public.call_history;
create policy "call_history_delete_own"
  on public.call_history for delete to authenticated
  using (user_id = public.get_my_profile_id());

grant select, insert, delete on public.call_history to authenticated;
grant all on public.call_history to service_role;

create table if not exists public.support_requests (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  category text not null check (category in (
    'account', 'privacy', 'friends', 'calls', 'groups', 'payments', 'bug', 'other'
  )),
  subject text not null check (char_length(trim(subject)) between 3 and 120),
  message text not null check (char_length(trim(message)) between 10 and 2000),
  contact_email text,
  status text not null default 'open' check (status in ('open', 'in_review', 'resolved')),
  created_at timestamptz not null default now()
);

create index if not exists idx_support_requests_user_created
  on public.support_requests (user_id, created_at desc);

alter table public.support_requests enable row level security;

drop policy if exists "support_requests_select_own" on public.support_requests;
create policy "support_requests_select_own"
  on public.support_requests for select to authenticated
  using (user_id = public.get_my_profile_id());

drop policy if exists "support_requests_insert_own" on public.support_requests;
create policy "support_requests_insert_own"
  on public.support_requests for insert to authenticated
  with check (user_id = public.get_my_profile_id());

grant select, insert on public.support_requests to authenticated;
grant all on public.support_requests to service_role;

notify pgrst, 'reload schema';
