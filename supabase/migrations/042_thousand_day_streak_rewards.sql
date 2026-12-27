-- ============================================================================
-- FLICK CHAT: Migration 042 — 1,000-Day Streak Rewards, Mutual Voting & Invites
--
-- SAFE & IDEMPOTENT:
--   • Extends chat_streaks with reward choice, status, and 1000-day claims.
--   • Adds atomic RPCs for mutual streak reward voting & fallback execution.
--   • Preserves existing profiles, messages, coins, shards, and invites.
-- ============================================================================

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pgcrypto') then
    create extension if not exists pgcrypto;
  end if;
end $$;

-- 1. Extend chat_streaks for 1000-day reward voting & state
alter table public.chat_streaks
  add column if not exists reward_status text not null default 'none'
    check (reward_status in ('none', 'pending_choice', 'claimed_coins', 'claimed_shards', 'expired_fallback')),
  add column if not exists user_a_choice text check (user_a_choice is null or user_a_choice in ('coins', 'shards')),
  add column if not exists user_b_choice text check (user_b_choice is null or user_b_choice in ('coins', 'shards')),
  add column if not exists reward_deadline timestamptz,
  add column if not exists reward_claimed_at timestamptz;

-- 2. Atomic RPC to submit 1000-day reward choice (coins or shards)
create or replace function public.submit_streak_reward_choice(
  p_conversation_id uuid,
  p_choice text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := public.get_my_profile_id();
  v_streak public.chat_streaks%rowtype;
  v_is_user_a boolean;
  v_other_choice text;
  v_final_choice text := null;
  v_reward_granted boolean := false;
  v_coins_award integer := 10000;
  v_shards_award integer := 500; -- standard plan reward or coins fallback
begin
  if v_me is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_choice not in ('coins', 'shards') then
    raise exception 'Invalid reward choice' using errcode = '22023';
  end if;

  select * into v_streak
  from public.chat_streaks
  where conversation_id = p_conversation_id
  for update;

  if not found then
    raise exception 'Chat streak not found' using errcode = 'P0002';
  end if;

  if v_streak.current_streak < 1000 then
    raise exception 'Streak has not reached 1000 days yet' using errcode = 'P0001';
  end if;

  if v_streak.reward_status in ('claimed_coins', 'claimed_shards', 'expired_fallback') then
    raise exception 'Reward already finalized or claimed' using errcode = 'P0001';
  end if;

  v_is_user_a := (v_streak.user_a_id = v_me);
  if not v_is_user_a and v_streak.user_b_id <> v_me then
    raise exception 'Permission denied: not a participant' using errcode = '42501';
  end if;

  -- Update choice
  if v_is_user_a then
    if v_streak.user_a_choice is not null then
      return jsonb_build_object('success', true, 'status', v_streak.reward_status, 'myChoice', v_streak.user_a_choice, 'partnerChoice', v_streak.user_b_choice);
    end if;
    update public.chat_streaks
    set user_a_choice = p_choice,
        reward_status = case when reward_status = 'none' then 'pending_choice' else reward_status end,
        updated_at = now()
    where conversation_id = p_conversation_id;
    v_other_choice := v_streak.user_b_choice;
  else
    if v_streak.user_b_choice is not null then
      return jsonb_build_object('success', true, 'status', v_streak.reward_status, 'myChoice', v_streak.user_b_choice, 'partnerChoice', v_streak.user_a_choice);
    end if;
    update public.chat_streaks
    set user_b_choice = p_choice,
        reward_status = case when reward_status = 'none' then 'pending_choice' else reward_status end,
        updated_at = now()
    where conversation_id = p_conversation_id;
    v_other_choice := v_streak.user_a_choice;
  end if;

  -- Re-fetch updated row
  select * into v_streak from public.chat_streaks where conversation_id = p_conversation_id;

  -- Check if both users have now voted
  if v_streak.user_a_choice is not null and v_streak.user_b_choice is not null then
    if v_streak.user_a_choice = v_streak.user_b_choice then
      v_final_choice := v_streak.user_a_choice;
      v_reward_granted := true;
    else
      -- Mismatch default fallback to 10,000 coins each
      v_final_choice := 'coins';
      v_reward_granted := true;
    end if;

    if v_reward_granted then
      perform set_config('app.economy_bypass', 'on', true);

      if v_final_choice = 'coins' then
        update public.profiles set coins = greatest(0, coalesce(coins, 0)) + 10000, updated_at = now() where id in (v_streak.user_a_id, v_streak.user_b_id);
        update public.chat_streaks set reward_status = 'claimed_coins', reward_claimed_at = now(), updated_at = now() where conversation_id = p_conversation_id;
      else
        update public.profiles set shards = greatest(0, coalesce(shards, 0)) + 500, updated_at = now() where id in (v_streak.user_a_id, v_streak.user_b_id);
        update public.chat_streaks set reward_status = 'claimed_shards', reward_claimed_at = now(), updated_at = now() where conversation_id = p_conversation_id;
      end if;

      -- Insert system event message into conversation
      insert into public.messages (conversation_id, sender_id, content, message_type)
      values (
        p_conversation_id,
        v_me,
        format('🎉 1,000-Day Streak Special Reward Unlocked & Claimed: %s!', upper(v_final_choice)),
        'system'
      );
    end if;
  end if;

  return jsonb_build_object(
    'success', true,
    'status', (select reward_status from public.chat_streaks where conversation_id = p_conversation_id),
    'myChoice', p_choice,
    'rewardFinalized', v_reward_granted,
    'finalChoice', v_final_choice
  );
end;
$$;

revoke all on function public.submit_streak_reward_choice(uuid, text) from public, anon;
grant execute on function public.submit_streak_reward_choice(uuid, text) to authenticated;

notify pgrst, 'reload schema';
