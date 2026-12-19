-- Migration 022: Align live schema for Forwarded Messages, Read Receipts, and Reactions
-- Safe and idempotent: never drops tables or deletes existing user data.

-- 1. Add missing columns on messages & conversation_members used by forwarding and moderation
alter table public.conversation_members
  add column if not exists muted_until timestamptz;

alter table public.messages
  add column if not exists forwarded_from_id uuid references public.messages(id) on delete set null;

alter table public.messages
  add column if not exists forwarded_from_name text;

alter table public.messages
  add column if not exists channel_id uuid;

-- 2. Prevent duplicate reactions from the same user for the same message and emoji
create unique index if not exists idx_message_reactions_unique_user_emoji
  on public.message_reactions (message_id, user_id, emoji);

-- 3. Secure RLS policies on message_reactions (membership-checked, own-row only)
alter table public.message_reactions enable row level security;

drop policy if exists "reactions_select_member" on public.message_reactions;
drop policy if exists "reactions_insert_own" on public.message_reactions;
drop policy if exists "reactions_delete_own" on public.message_reactions;

create policy "reactions_select_member"
  on public.message_reactions for select to authenticated
  using (
    exists (
      select 1 from public.messages m
      where m.id = message_id
        and public.is_conversation_member(m.conversation_id, public.get_my_profile_id())
    )
  );

create policy "reactions_insert_own"
  on public.message_reactions for insert to authenticated
  with check (
    user_id = public.get_my_profile_id()
    and exists (
      select 1 from public.messages m
      where m.id = message_id
        and m.deleted_at is null
        and public.is_conversation_member(m.conversation_id, public.get_my_profile_id())
    )
  );

create policy "reactions_delete_own"
  on public.message_reactions for delete to authenticated
  using (
    user_id = public.get_my_profile_id()
    and exists (
      select 1 from public.messages m
      where m.id = message_id
        and public.is_conversation_member(m.conversation_id, public.get_my_profile_id())
    )
  );

-- 4. Secure RLS policies on message_reads (membership-checked, never self-read)
alter table public.message_reads enable row level security;

drop policy if exists "reads_select_member" on public.message_reads;
drop policy if exists "reads_insert_own" on public.message_reads;
drop policy if exists "reads_update_own" on public.message_reads;

create policy "reads_select_member"
  on public.message_reads for select to authenticated
  using (
    exists (
      select 1 from public.messages m
      where m.id = message_id
        and public.is_conversation_member(m.conversation_id, public.get_my_profile_id())
    )
  );

create policy "reads_insert_own"
  on public.message_reads for insert to authenticated
  with check (
    user_id = public.get_my_profile_id()
    and exists (
      select 1 from public.messages m
      where m.id = message_id
        and m.sender_id <> public.get_my_profile_id()
        and public.is_conversation_member(m.conversation_id, public.get_my_profile_id())
    )
  );

create policy "reads_update_own"
  on public.message_reads for update to authenticated
  using (
    user_id = public.get_my_profile_id()
    and exists (
      select 1 from public.messages m
      where m.id = message_id
        and m.sender_id <> public.get_my_profile_id()
        and public.is_conversation_member(m.conversation_id, public.get_my_profile_id())
    )
  )
  with check (
    user_id = public.get_my_profile_id()
    and exists (
      select 1 from public.messages m
      where m.id = message_id
        and m.sender_id <> public.get_my_profile_id()
        and public.is_conversation_member(m.conversation_id, public.get_my_profile_id())
    )
  );

-- 5. Ensure message_reads & message_reactions are published for Supabase Realtime
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'message_reads'
    ) then
      alter publication supabase_realtime add table public.message_reads;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'message_reactions'
    ) then
      alter publication supabase_realtime add table public.message_reactions;
    end if;
  end if;
end;
$$;

notify pgrst, 'reload schema';
