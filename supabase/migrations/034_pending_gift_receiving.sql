-- ============================================================================
-- FLICK CHAT: Migration 034 — Pending Gift Receiving, Claim Tracking & Realtime
--
-- NON-DESTRUCTIVE & IDEMPOTENT:
--   1. Extends public.shop_gifts status constraint to support 'pending' and
--      'received' lifecycle states (plus existing statuses) and adds
--      received_at timestamp + pending recipient index.
--   2. Extends public.notifications type constraint to include 'gift_received'.
--   3. Registers public.shop_gifts and public.notifications in supabase_realtime
--      for instant in-app gift popups and delivery alerts.
-- ============================================================================

-- 1. Extend shop_gifts for pending -> received claim flow
alter table public.shop_gifts
  add column if not exists received_at timestamptz;

alter table public.shop_gifts
  alter column status set default 'pending';

do $$
declare
  c_name text;
begin
  for c_name in
    select conname
    from pg_constraint
    where conrelid = 'public.shop_gifts'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.shop_gifts drop constraint if exists %I', c_name);
  end loop;
end $$;

alter table public.shop_gifts
  add constraint shop_gifts_status_check
  check (
    status in ('pending', 'received', 'completed', 'pending_payment', 'refunded', 'cancelled')
  );

create index if not exists idx_shop_gifts_recipient_pending
  on public.shop_gifts (recipient_id, status, created_at desc);

-- 2. Extend notifications.type constraint to allow 'gift_received'
do $$
declare
  c_name text;
begin
  for c_name in
    select conname
    from pg_constraint
    where conrelid = 'public.notifications'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%type%'
  loop
    execute format('alter table public.notifications drop constraint if exists %I', c_name);
  end loop;
end $$;

alter table public.notifications
  add constraint notifications_type_check
  check (
    type in (
      'dm_message',
      'friend_request',
      'friend_accepted',
      'group_invite',
      'mention',
      'group_role',
      'voice_started',
      'system',
      'gift_received'
    )
  );

-- 3. Enable Supabase Realtime on shop_gifts and notifications
do $$
declare
  v_tbl text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach v_tbl in array array['shop_gifts', 'notifications']
    loop
      if not exists (
        select 1
        from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = v_tbl
      ) then
        execute format('alter publication supabase_realtime add table public.%I', v_tbl);
      end if;
    end loop;
  end if;
end $$;
