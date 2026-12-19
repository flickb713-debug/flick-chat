-- Migration 021: Harden message_reads RLS (prevent self-read receipts) and ensure Realtime publication

-- Ensure senders cannot insert or update read receipts for their own messages,
-- while preserving strict conversation membership enforcement.
drop policy if exists "reads_insert_own" on public.message_reads;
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

drop policy if exists "reads_update_own" on public.message_reads;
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

-- Index message_id lookup explicitly (supports fast per-message receipt queries)
create index if not exists idx_message_reads_message on public.message_reads (message_id);

-- Ensure public.message_reads is registered in the supabase_realtime publication
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'message_reads'
    ) then
      alter publication supabase_realtime add table public.message_reads;
    end if;
  end if;
end;
$$;
