-- ============================================================================
-- FLICK CHAT: Migration 032 — Virtual Coins Ledger, Daily Tasks (Asia/Karachi),
-- Rewarded Ad Sessions, and Mutual DM Chat Streaks
--
-- NON-DESTRUCTIVE & IDEMPOTENT:
--   1. Adds `user_coin_balances` strictly synchronized with `public.profiles.coins`
--      via trigger + backfill so Shop & Coin Center share one canonical economy.
--   2. Adds `coin_transactions`, `daily_tasks`, `rewarded_ad_sessions`, and
--      `daily_task_completions` with idempotency keys, FKs, and indexes.
--   3. Adds `chat_streaks` and `chat_streak_daily_activity` + real-time DB trigger
--      on `public.messages` evaluating mutual DM activity in `Asia/Karachi`.
--   4. Enables strict RLS (server/trigger writes only; safe read projections).
--   5. Adds `generate_daily_tasks_karachi` & `claim_daily_task_reward` atomic RPCs
--      and registers live tables in `supabase_realtime`.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. SYNCHRONIZED USER COIN BALANCES TABLE
-- ----------------------------------------------------------------------------
-- Ensure canonical economy & profile columns exist even if 008/016 were not run yet
alter table public.profiles add column if not exists coins integer not null default 1000;
alter table public.profiles add column if not exists username text;
alter table public.profiles add column if not exists equipped_decoration_id text;

create table if not exists public.user_coin_balances (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  balance integer not null default 1000 check (balance >= 0),
  lifetime_earned integer not null default 0 check (lifetime_earned >= 0),
  lifetime_spent integer not null default 0 check (lifetime_spent >= 0),
  updated_at timestamptz not null default now()
);

create index if not exists idx_user_coin_balances_balance_desc
  on public.user_coin_balances (balance desc, updated_at asc);

-- Backfill balances from existing canonical public.profiles.coins
insert into public.user_coin_balances (user_id, balance, updated_at)
select
  p.id,
  greatest(0, coalesce(p.coins, 1000)),
  coalesce(p.updated_at, now())
from public.profiles p
on conflict (user_id) do update
set balance = greatest(0, excluded.balance),
    updated_at = excluded.updated_at;

create or replace function public.sync_user_coin_balance_from_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance integer;
begin
  v_balance := greatest(0, coalesce(new.coins, 1000));

  insert into public.user_coin_balances (user_id, balance, updated_at)
  values (new.id, v_balance, now())
  on conflict (user_id) do update
  set balance = v_balance,
      lifetime_earned = case
        when v_balance > public.user_coin_balances.balance
          then public.user_coin_balances.lifetime_earned + (v_balance - public.user_coin_balances.balance)
        else public.user_coin_balances.lifetime_earned
      end,
      lifetime_spent = case
        when v_balance < public.user_coin_balances.balance
          then public.user_coin_balances.lifetime_spent + (public.user_coin_balances.balance - v_balance)
        else public.user_coin_balances.lifetime_spent
      end,
      updated_at = now();

  return new;
end;
$$;

drop trigger if exists trg_sync_user_coin_balance_from_profile on public.profiles;
create trigger trg_sync_user_coin_balance_from_profile
  after insert or update of coins on public.profiles
  for each row execute function public.sync_user_coin_balance_from_profile();

-- ----------------------------------------------------------------------------
-- 2. IMMUTABLE COIN TRANSACTIONS LEDGER
-- ----------------------------------------------------------------------------
create table if not exists public.coin_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount integer not null check (amount <> 0),
  balance_before integer not null check (balance_before >= 0),
  balance_after integer not null check (balance_after >= 0),
  tx_type text not null check (
    tx_type in (
      'rewarded_ad',
      'daily_task',
      'shop_purchase',
      'shop_gift',
      'daily_bonus',
      'admin_adjustment',
      'refund'
    )
  ),
  source_type text not null,
  source_id text,
  idempotency_key text not null unique,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_coin_transactions_user_created
  on public.coin_transactions (user_id, created_at desc);

create index if not exists idx_coin_transactions_source
  on public.coin_transactions (source_type, source_id);

-- ----------------------------------------------------------------------------
-- 3. DAILY TASKS, REWARDED AD SESSIONS & COMPLETIONS (Asia/Karachi Cutoff)
-- ----------------------------------------------------------------------------
create table if not exists public.daily_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  task_date date not null,
  task_index integer not null check (task_index >= 1),
  task_type text not null default 'rewarded_video' check (task_type in ('rewarded_video')),
  title text not null,
  description text not null default '',
  reward_coins integer not null default 250 check (reward_coins > 0 and reward_coins <= 250),
  provider text not null default 'unity_ads',
  placement_id text not null default 'BP_Rewarded_Android',
  status text not null default 'pending' check (status in ('pending', 'completed', 'claimed', 'expired')),
  expires_at timestamptz not null,
  completed_at timestamptz,
  claimed_at timestamptz,
  ad_session_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, task_date, task_index)
);

create index if not exists idx_daily_tasks_user_date_status
  on public.daily_tasks (user_id, task_date, status, task_index);

create table if not exists public.rewarded_ad_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  task_id uuid not null references public.daily_tasks(id) on delete cascade,
  provider text not null default 'unity_ads',
  game_id text not null default '800554800',
  placement_id text not null default 'BP_Rewarded_Android',
  test_mode boolean not null default true,
  nonce text not null,
  status text not null default 'started' check (
    status in ('started', 'completed', 'skipped', 'failed', 'expired', 'claimed')
  ),
  completion_state text,
  s2s_verified boolean not null default false,
  s2s_oid text,
  provider_payload jsonb not null default '{}'::jsonb,
  expires_at timestamptz not null,
  completed_at timestamptz,
  claimed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_rewarded_ad_sessions_user_task
  on public.rewarded_ad_sessions (user_id, task_id, created_at desc);

create unique index if not exists idx_rewarded_ad_sessions_s2s_oid
  on public.rewarded_ad_sessions (s2s_oid)
  where s2s_oid is not null;

create table if not exists public.daily_task_completions (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null unique references public.daily_tasks(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  task_date date not null,
  reward_coins integer not null check (reward_coins > 0 and reward_coins <= 250),
  ad_session_id uuid references public.rewarded_ad_sessions(id) on delete set null,
  transaction_id uuid references public.coin_transactions(id) on delete set null,
  idempotency_key text not null unique,
  completed_at timestamptz not null default now(),
  claimed_at timestamptz not null default now()
);

create index if not exists idx_daily_task_completions_user_date
  on public.daily_task_completions (user_id, task_date desc, claimed_at desc);

-- ----------------------------------------------------------------------------
-- 4. MUTUAL DM CHAT STREAKS & DAILY ACTIVITY
-- ----------------------------------------------------------------------------
create table if not exists public.chat_streaks (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null unique references public.conversations(id) on delete cascade,
  user_a_id uuid not null references public.profiles(id) on delete cascade,
  user_b_id uuid not null references public.profiles(id) on delete cascade,
  current_streak integer not null default 0 check (current_streak >= 0),
  best_streak integer not null default 0 check (best_streak >= 0),
  last_qualified_date date,
  streak_started_date date,
  is_purple boolean not null default false,
  status text not null default 'inactive' check (status in ('active', 'pending_today', 'broken', 'inactive')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chat_streaks_distinct_users check (user_a_id < user_b_id)
);

create index if not exists idx_chat_streaks_users
  on public.chat_streaks (user_a_id, user_b_id);

create table if not exists public.chat_streak_daily_activity (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  activity_date date not null,
  user_a_id uuid not null references public.profiles(id) on delete cascade,
  user_b_id uuid not null references public.profiles(id) on delete cascade,
  user_a_sent_at timestamptz,
  user_b_sent_at timestamptz,
  user_a_msg_count integer not null default 0 check (user_a_msg_count >= 0),
  user_b_msg_count integer not null default 0 check (user_b_msg_count >= 0),
  qualified boolean not null default false,
  qualified_at timestamptz,
  streak_after_day integer check (streak_after_day is null or streak_after_day >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (conversation_id, activity_date)
);

create index if not exists idx_chat_streak_daily_activity_conv_date
  on public.chat_streak_daily_activity (conversation_id, activity_date desc);

-- ----------------------------------------------------------------------------
-- 5. ATOMIC FUNCTIONS: TASK GENERATION, REWARD CLAIM & DM STREAK ENGINE
-- ----------------------------------------------------------------------------
create or replace function public.generate_daily_tasks_karachi(p_user_id uuid)
returns setof public.daily_tasks
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Karachi')::date;
  v_expires_at timestamptz := ((v_today + 1)::timestamp at time zone 'Asia/Karachi');
  v_created_at timestamptz;
  v_created_day date;
  v_target_count integer;
  v_idx integer;
begin
  select p.created_at
  into v_created_at
  from public.profiles p
  where p.id = p_user_id;

  if not found then
    return;
  end if;

  v_created_day := (coalesce(v_created_at, now()) at time zone 'Asia/Karachi')::date;
  v_target_count := case when v_created_day = v_today then 20 else 10 end;

  -- Expire any previous-day unclaimed tasks cleanly without deleting completion history
  update public.daily_tasks
  set status = 'expired',
      updated_at = now()
  where user_id = p_user_id
    and task_date < v_today
    and status in ('pending', 'completed');

  for v_idx in 1..v_target_count loop
    insert into public.daily_tasks (
      user_id,
      task_date,
      task_index,
      task_type,
      title,
      description,
      reward_coins,
      provider,
      placement_id,
      status,
      expires_at
    )
    values (
      p_user_id,
      v_today,
      v_idx,
      'rewarded_video',
      format('Daily Video Challenge #%s', v_idx),
      'Watch a verified Unity rewarded video to unlock 250 Coins.',
      250,
      'unity_ads',
      'BP_Rewarded_Android',
      'pending',
      v_expires_at
    )
    on conflict (user_id, task_date, task_index) do nothing;
  end loop;

  return query
  select dt.*
  from public.daily_tasks dt
  where dt.user_id = p_user_id
    and dt.task_date = v_today
    and dt.status <> 'expired'
  order by dt.task_index asc;
end;
$$;

create or replace function public.claim_daily_task_reward(
  p_user_id uuid,
  p_task_id uuid,
  p_idempotency_key text,
  p_ad_session_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Karachi')::date;
  v_task public.daily_tasks%rowtype;
  v_session public.rewarded_ad_sessions%rowtype;
  v_existing_tx public.coin_transactions%rowtype;
  v_balance_before integer;
  v_balance_after integer;
  v_tx_id uuid;
  v_now timestamptz := now();
begin
  if p_idempotency_key is null or char_length(trim(p_idempotency_key)) < 8 then
    raise exception 'INVALID_IDEMPOTENCY_KEY';
  end if;

  -- 1. Idempotent replay check (scoped to caller & task)
  select *
  into v_existing_tx
  from public.coin_transactions
  where idempotency_key = trim(p_idempotency_key)
  limit 1;

  if found then
    if v_existing_tx.user_id <> p_user_id or v_existing_tx.source_id is distinct from p_task_id::text then
      raise exception 'IDEMPOTENCY_KEY_CONFLICT';
    end if;
    return jsonb_build_object(
      'alreadyClaimed', true,
      'coins', v_existing_tx.balance_after,
      'awarded', v_existing_tx.amount,
      'transactionId', v_existing_tx.id,
      'claimedAt', v_existing_tx.created_at
    );
  end if;

  -- 2. Lock task row
  select *
  into v_task
  from public.daily_tasks
  where id = p_task_id
    and user_id = p_user_id
  for update;

  if not found then
    raise exception 'TASK_NOT_FOUND';
  end if;

  if v_task.status = 'claimed' then
    raise exception 'TASK_ALREADY_CLAIMED';
  end if;

  if v_task.task_date < v_today or v_task.expires_at <= v_now or v_task.status = 'expired' then
    update public.daily_tasks
    set status = 'expired', updated_at = v_now
    where id = v_task.id and status <> 'claimed';
    raise exception 'TASK_EXPIRED';
  end if;

  if v_task.status <> 'completed' then
    raise exception 'TASK_NOT_COMPLETED';
  end if;

  -- 3. Verify linked ad session if provided or recorded on task
  if coalesce(p_ad_session_id, v_task.ad_session_id) is null then
    raise exception 'AD_SESSION_REQUIRED';
  end if;

  select *
  into v_session
  from public.rewarded_ad_sessions
  where id = coalesce(p_ad_session_id, v_task.ad_session_id)
    and user_id = p_user_id
    and task_id = v_task.id
  for update;

  if not found then
    raise exception 'AD_SESSION_NOT_FOUND';
  end if;

  if v_session.status <> 'completed' or v_session.completion_state <> 'COMPLETED' then
    raise exception 'AD_NOT_COMPLETED';
  end if;

  -- 4. Lock profile row and update balance atomically
  select greatest(0, coalesce(coins, 1000))
  into v_balance_before
  from public.profiles
  where id = p_user_id
  for update;

  if not found then
    raise exception 'PROFILE_NOT_FOUND';
  end if;

  v_balance_after := v_balance_before + v_task.reward_coins;

  perform set_config('app.economy_bypass', 'on', true);

  update public.profiles
  set coins = v_balance_after,
      updated_at = v_now
  where id = p_user_id;

  insert into public.coin_transactions (
    user_id,
    amount,
    balance_before,
    balance_after,
    tx_type,
    source_type,
    source_id,
    idempotency_key,
    metadata,
    created_at
  )
  values (
    p_user_id,
    v_task.reward_coins,
    v_balance_before,
    v_balance_after,
    'rewarded_ad',
    'daily_task',
    v_task.id::text,
    trim(p_idempotency_key),
    jsonb_build_object(
      'task_date', v_task.task_date,
      'task_index', v_task.task_index,
      'ad_session_id', v_session.id,
      'provider', v_session.provider,
      'placement_id', v_session.placement_id
    ),
    v_now
  )
  returning id into v_tx_id;

  update public.daily_tasks
  set status = 'claimed',
      claimed_at = v_now,
      updated_at = v_now
  where id = v_task.id;

  update public.rewarded_ad_sessions
  set status = 'claimed',
      claimed_at = v_now
  where id = v_session.id;

  insert into public.daily_task_completions (
    task_id,
    user_id,
    task_date,
    reward_coins,
    ad_session_id,
    transaction_id,
    idempotency_key,
    completed_at,
    claimed_at
  )
  values (
    v_task.id,
    p_user_id,
    v_task.task_date,
    v_task.reward_coins,
    v_session.id,
    v_tx_id,
    trim(p_idempotency_key),
    coalesce(v_task.completed_at, v_now),
    v_now
  )
  on conflict (task_id) do nothing;

  return jsonb_build_object(
    'alreadyClaimed', false,
    'coins', v_balance_after,
    'awarded', v_task.reward_coins,
    'transactionId', v_tx_id,
    'claimedAt', v_now
  );
end;
$$;

-- Mutual DM streak trigger function on public.messages
create or replace function public.evaluate_dm_streak_on_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conv_type text;
  v_u1 uuid;
  v_u2 uuid;
  v_user_a uuid;
  v_user_b uuid;
  v_karachi_day date := (coalesce(new.created_at, now()) at time zone 'Asia/Karachi')::date;
  v_streak public.chat_streaks%rowtype;
  v_activity public.chat_streak_daily_activity%rowtype;
  v_dup_spam boolean := false;
  v_next_streak integer;
  v_next_started date;
begin
  -- Ignore deleted, system, or empty messages
  if new.deleted_at is not null or coalesce(new.message_type, 'text') = 'system' then
    return new;
  end if;

  if char_length(trim(coalesce(new.content, ''))) = 0 and new.attachment_url is null then
    return new;
  end if;

  select c.type
  into v_conv_type
  from public.conversations c
  where c.id = new.conversation_id;

  if v_conv_type is distinct from 'dm' then
    return new;
  end if;

  -- Ignore identical rapid consecutive duplicate spam within 3 seconds
  select exists (
    select 1
    from public.messages m
    where m.conversation_id = new.conversation_id
      and m.sender_id = new.sender_id
      and m.id <> new.id
      and m.deleted_at is null
      and m.created_at >= coalesce(new.created_at, now()) - interval '3 seconds'
      and lower(trim(coalesce(m.content, ''))) = lower(trim(coalesce(new.content, '')))
  ) into v_dup_spam;

  if v_dup_spam then
    return new;
  end if;

  -- Find both DM participants
  select min(cm.user_id::text)::uuid, max(cm.user_id::text)::uuid
  into v_u1, v_u2
  from public.conversation_members cm
  where cm.conversation_id = new.conversation_id;

  if v_u1 is null or v_u2 is null or v_u1 = v_u2 then
    return new;
  end if;

  v_user_a := v_u1;
  v_user_b := v_u2;

  if new.sender_id <> v_user_a and new.sender_id <> v_user_b then
    return new;
  end if;

  -- Ensure parent chat_streaks row exists and lock it
  insert into public.chat_streaks (
    conversation_id,
    user_a_id,
    user_b_id,
    current_streak,
    best_streak,
    is_purple,
    status
  )
  values (
    new.conversation_id,
    v_user_a,
    v_user_b,
    0,
    0,
    false,
    'inactive'
  )
  on conflict (conversation_id) do nothing;

  select *
  into v_streak
  from public.chat_streaks cs
  where cs.conversation_id = new.conversation_id
  for update;

  -- Reset streak immediately if a full Karachi day was missed before today
  if v_streak.last_qualified_date is not null
     and v_streak.last_qualified_date < (v_karachi_day - 1)
     and v_streak.current_streak > 0 then
    update public.chat_streaks
    set current_streak = 0,
        is_purple = false,
        status = 'broken',
        updated_at = now()
    where id = v_streak.id;

    v_streak.current_streak := 0;
    v_streak.is_purple := false;
    v_streak.status := 'broken';
  end if;

  -- Upsert today's daily activity
  insert into public.chat_streak_daily_activity (
    conversation_id,
    activity_date,
    user_a_id,
    user_b_id,
    user_a_sent_at,
    user_b_sent_at,
    user_a_msg_count,
    user_b_msg_count
  )
  values (
    new.conversation_id,
    v_karachi_day,
    v_user_a,
    v_user_b,
    case when new.sender_id = v_user_a then coalesce(new.created_at, now()) else null end,
    case when new.sender_id = v_user_b then coalesce(new.created_at, now()) else null end,
    case when new.sender_id = v_user_a then 1 else 0 end,
    case when new.sender_id = v_user_b then 1 else 0 end
  )
  on conflict (conversation_id, activity_date) do update
  set user_a_sent_at = coalesce(
        public.chat_streak_daily_activity.user_a_sent_at,
        case when new.sender_id = v_user_a then coalesce(new.created_at, now()) else null end
      ),
      user_b_sent_at = coalesce(
        public.chat_streak_daily_activity.user_b_sent_at,
        case when new.sender_id = v_user_b then coalesce(new.created_at, now()) else null end
      ),
      user_a_msg_count = public.chat_streak_daily_activity.user_a_msg_count + case when new.sender_id = v_user_a then 1 else 0 end,
      user_b_msg_count = public.chat_streak_daily_activity.user_b_msg_count + case when new.sender_id = v_user_b then 1 else 0 end,
      updated_at = now();

  select *
  into v_activity
  from public.chat_streak_daily_activity csda
  where csda.conversation_id = new.conversation_id
    and csda.activity_date = v_karachi_day
  for update;

  -- Check if BOTH users have messaged today and today isn't qualified yet
  if v_activity.user_a_sent_at is not null
     and v_activity.user_b_sent_at is not null
     and not v_activity.qualified then
    if v_streak.last_qualified_date = (v_karachi_day - 1) then
      v_next_streak := coalesce(v_streak.current_streak, 0) + 1;
      v_next_started := coalesce(v_streak.streak_started_date, v_karachi_day);
    else
      v_next_streak := 1;
      v_next_started := v_karachi_day;
    end if;

    update public.chat_streak_daily_activity
    set qualified = true,
        qualified_at = now(),
        streak_after_day = v_next_streak,
        updated_at = now()
    where id = v_activity.id;

    update public.chat_streaks
    set current_streak = v_next_streak,
        best_streak = greatest(best_streak, v_next_streak),
        last_qualified_date = v_karachi_day,
        streak_started_date = v_next_started,
        is_purple = (v_next_streak >= 100),
        status = 'active',
        updated_at = now()
    where id = v_streak.id;
  elsif not v_activity.qualified then
    -- At least one user messaged today; mark pending_today if no streak today yet
    update public.chat_streaks
    set status = case
          when last_qualified_date = v_karachi_day then 'active'
          else 'pending_today'
        end,
        updated_at = now()
    where id = v_streak.id;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_evaluate_dm_streak_on_message on public.messages;
create trigger trg_evaluate_dm_streak_on_message
  after insert on public.messages
  for each row execute function public.evaluate_dm_streak_on_message();

-- ----------------------------------------------------------------------------
-- 6. ROW LEVEL SECURITY (RLS) & REALTIME PUBLICATION
-- ----------------------------------------------------------------------------
alter table public.user_coin_balances enable row level security;
alter table public.coin_transactions enable row level security;
alter table public.daily_tasks enable row level security;
alter table public.rewarded_ad_sessions enable row level security;
alter table public.daily_task_completions enable row level security;
alter table public.chat_streaks enable row level security;
alter table public.chat_streak_daily_activity enable row level security;

drop policy if exists "user_coin_balances_select_own" on public.user_coin_balances;
create policy "user_coin_balances_select_own"
  on public.user_coin_balances for select to authenticated
  using (user_id = public.get_my_profile_id());

drop policy if exists "coin_transactions_select_own" on public.coin_transactions;
create policy "coin_transactions_select_own"
  on public.coin_transactions for select to authenticated
  using (user_id = public.get_my_profile_id());

drop policy if exists "daily_tasks_select_own" on public.daily_tasks;
create policy "daily_tasks_select_own"
  on public.daily_tasks for select to authenticated
  using (user_id = public.get_my_profile_id());

drop policy if exists "rewarded_ad_sessions_select_own" on public.rewarded_ad_sessions;
create policy "rewarded_ad_sessions_select_own"
  on public.rewarded_ad_sessions for select to authenticated
  using (user_id = public.get_my_profile_id());

drop policy if exists "daily_task_completions_select_own" on public.daily_task_completions;
create policy "daily_task_completions_select_own"
  on public.daily_task_completions for select to authenticated
  using (user_id = public.get_my_profile_id());

drop policy if exists "chat_streaks_select_participants" on public.chat_streaks;
create policy "chat_streaks_select_participants"
  on public.chat_streaks for select to authenticated
  using (
    user_a_id = public.get_my_profile_id()
    or user_b_id = public.get_my_profile_id()
  );

drop policy if exists "chat_streak_activity_select_participants" on public.chat_streak_daily_activity;
create policy "chat_streak_activity_select_participants"
  on public.chat_streak_daily_activity for select to authenticated
  using (
    user_a_id = public.get_my_profile_id()
    or user_b_id = public.get_my_profile_id()
  );

grant select on public.user_coin_balances to authenticated;
grant select on public.coin_transactions to authenticated;
grant select on public.daily_tasks to authenticated;
grant select on public.rewarded_ad_sessions to authenticated;
grant select on public.daily_task_completions to authenticated;
grant select on public.chat_streaks to authenticated;
grant select on public.chat_streak_daily_activity to authenticated;

revoke execute on function public.generate_daily_tasks_karachi(uuid) from public, authenticated;
revoke execute on function public.claim_daily_task_reward(uuid, uuid, text, uuid) from public, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke execute on function public.generate_daily_tasks_karachi(uuid) from anon;
    revoke execute on function public.claim_daily_task_reward(uuid, uuid, text, uuid) from anon;
  end if;

  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on public.user_coin_balances to service_role;
    grant all on public.coin_transactions to service_role;
    grant all on public.daily_tasks to service_role;
    grant all on public.rewarded_ad_sessions to service_role;
    grant all on public.daily_task_completions to service_role;
    grant all on public.chat_streaks to service_role;
    grant all on public.chat_streak_daily_activity to service_role;
    grant execute on function public.generate_daily_tasks_karachi(uuid) to service_role;
    grant execute on function public.claim_daily_task_reward(uuid, uuid, text, uuid) to service_role;
  end if;
end $$;

do $$
declare
  v_tbl text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach v_tbl in array array[
      'user_coin_balances',
      'daily_tasks',
      'chat_streaks',
      'chat_streak_daily_activity'
    ] loop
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

notify pgrst, 'reload schema';
