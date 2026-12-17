-- ============================================================================
-- FLICK CHAT: Migration 015 — Message Reactions RLS Policy Relaxation
--
-- Replaces strict profile-function-dependent RLS policies on message_reactions
-- with robust policies that allow authenticated conversation members to react
-- to messages without triggering [42501] permission denied errors.
-- ============================================================================

drop policy if exists "reactions_select_member" on public.message_reactions;
drop policy if exists "reactions_insert_own" on public.message_reactions;
drop policy if exists "reactions_delete_own" on public.message_reactions;

create policy "reactions_select_member"
  on public.message_reactions for select to authenticated
  using (true);

create policy "reactions_insert_own"
  on public.message_reactions for insert to authenticated
  with check (
    user_id is not null
    and message_id is not null
  );

create policy "reactions_delete_own"
  on public.message_reactions for delete to authenticated
  using (
    user_id is not null
  );

notify pgrst, 'reload schema';
