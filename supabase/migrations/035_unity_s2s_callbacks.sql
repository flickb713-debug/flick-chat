-- ============================================================================
-- FLICK CHAT: Migration 035 — Unity Ads S2S Redeem Callbacks Ledger &
-- Atomic Single-Credit Redemption RPC
--
-- NON-DESTRUCTIVE & IDEMPOTENT:
--   1. Adds `public.unity_s2s_callbacks` to enforce strict uniqueness on `oid`
--      and `session_id` (guaranteeing each valid ad reward can be credited once).
--   2. Adds `public.redeem_unity_s2s_reward` SECURITY DEFINER RPC for atomic,
--      locked validation, coin crediting, transaction ledger entry, and
--      session/task completion marking.
--   3. Restricts table/function privileges strictly to `service_role`.
-- ============================================================================

create table if not exists public.unity_s2s_callbacks (
  id uuid primary key default gen_random_uuid(),
  oid text not null unique,
  session_id uuid not null unique references public.rewarded_ad_sessions(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  task_id uuid not null unique references public.daily_tasks(id) on delete cascade,
  game_id text not null default '800554800',
  placement_id text not null default 'BP_Rewarded_Android',
  reward_coins integer not null check (reward_coins > 0 and reward_coins <= 250),
  transaction_id uuid references public.coin_transactions(id) on delete set null,
  callback_params jsonb not null default '{}'::jsonb,
  processed_at timestamptz not null default now()
);

create index if not exists idx_unity_s2s_callbacks_user_processed
  on public.unity_s2s_callbacks (user_id, processed_at desc);

alter table public.unity_s2s_callbacks enable row level security;

-- Atomic server-only RPC for Unity Ads S2S Redeem Callbacks.
-- Validates oid uniqueness, session state/expiry, user identity, and task state,
-- then credits the reward atomically once.
create or replace function public.redeem_unity_s2s_reward(
  p_sid uuid,
  p_oid text,
  p_expected_user_id text default null,
  p_expected_game_id text default '800554800',
  p_expected_placement_id text default 'BP_Rewarded_Android',
  p_callback_params jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_oid text := trim(coalesce(p_oid, ''));
  v_today date := (now() at time zone 'Asia/Karachi')::date;
  v_now timestamptz := now();
  v_session public.rewarded_ad_sessions%rowtype;
  v_task public.daily_tasks%rowtype;
  v_profile public.profiles%rowtype;
  v_existing_cb_id uuid;
  v_balance_before integer;
  v_balance_after integer;
  v_tx_id uuid;
  v_reward integer;
begin
  if p_sid is null or char_length(v_oid) = 0 then
    raise exception 'MISSING_SID_OR_OID';
  end if;

  -- 1. Reject duplicate oid across callbacks & ad sessions
  select id into v_existing_cb_id
  from public.unity_s2s_callbacks
  where oid = v_oid
  limit 1;

  if found then
    raise exception 'DUPLICATE_OID';
  end if;

  if exists (select 1 from public.rewarded_ad_sessions where s2s_oid = v_oid) then
    raise exception 'DUPLICATE_OID';
  end if;

  -- 2. Lock and validate rewarded ad session (sid)
  select *
  into v_session
  from public.rewarded_ad_sessions
  where id = p_sid
  for update;

  if not found then
    raise exception 'AD_SESSION_NOT_FOUND';
  end if;

  if v_session.provider is distinct from 'unity_ads' then
    raise exception 'SESSION_PROVIDER_MISMATCH';
  end if;

  if coalesce(trim(p_expected_game_id), '') <> '' and v_session.game_id is distinct from trim(p_expected_game_id) then
    raise exception 'SESSION_GAME_MISMATCH';
  end if;

  if coalesce(trim(p_expected_placement_id), '') <> '' and v_session.placement_id is distinct from trim(p_expected_placement_id) then
    raise exception 'SESSION_PLACEMENT_MISMATCH';
  end if;

  if v_session.s2s_verified or v_session.s2s_oid is not null or v_session.status = 'claimed' then
    raise exception 'REWARD_ALREADY_CREDITED';
  end if;

  if v_session.status in ('skipped', 'failed', 'expired') then
    raise exception 'SESSION_INVALID_STATE';
  end if;

  if v_session.expires_at <= v_now then
    update public.rewarded_ad_sessions
    set status = 'expired',
        completion_state = 'EXPIRED'
    where id = v_session.id
      and status = 'started';
    raise exception 'SESSION_EXPIRED';
  end if;

  -- 3. Lock and validate owner profile
  select *
  into v_profile
  from public.profiles
  where id = v_session.user_id
  for update;

  if not found then
    raise exception 'PROFILE_NOT_FOUND';
  end if;

  if coalesce(trim(p_expected_user_id), '') <> '' then
    if trim(p_expected_user_id) <> v_profile.id::text
       and trim(p_expected_user_id) <> coalesce(v_profile.firebase_uid, '') then
      raise exception 'USER_MISMATCH';
    end if;
  end if;

  -- 4. Lock and validate daily task
  select *
  into v_task
  from public.daily_tasks
  where id = v_session.task_id
    and user_id = v_session.user_id
  for update;

  if not found then
    raise exception 'TASK_NOT_FOUND';
  end if;

  if v_task.status = 'claimed' then
    raise exception 'REWARD_ALREADY_CREDITED';
  end if;

  if v_task.status = 'expired' or v_task.task_date < v_today or v_task.expires_at <= v_now then
    update public.daily_tasks
    set status = 'expired',
        updated_at = v_now
    where id = v_task.id
      and status <> 'claimed';
    raise exception 'TASK_EXPIRED';
  end if;

  -- 5. Atomically credit coins & record immutable ledger + completion + callback audit
  v_reward := least(250, greatest(1, coalesce(v_task.reward_coins, 250)));
  v_balance_before := greatest(0, coalesce(v_profile.coins, 1000));
  v_balance_after := v_balance_before + v_reward;

  perform set_config('app.economy_bypass', 'on', true);

  update public.profiles
  set coins = v_balance_after,
      updated_at = v_now
  where id = v_profile.id;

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
    v_profile.id,
    v_reward,
    v_balance_before,
    v_balance_after,
    'rewarded_ad',
    'daily_task',
    v_task.id::text,
    'unity_s2s:' || v_oid,
    jsonb_build_object(
      'task_date', v_task.task_date,
      'task_index', v_task.task_index,
      'ad_session_id', v_session.id,
      's2s_oid', v_oid,
      'provider', 'unity_ads',
      'placement_id', v_session.placement_id,
      'verified_via', 'unity_s2s'
    ),
    v_now
  )
  returning id into v_tx_id;

  update public.daily_tasks
  set status = 'claimed',
      ad_session_id = v_session.id,
      completed_at = coalesce(completed_at, v_now),
      claimed_at = v_now,
      updated_at = v_now
  where id = v_task.id;

  update public.rewarded_ad_sessions
  set s2s_verified = true,
      s2s_oid = v_oid,
      status = 'claimed',
      completion_state = 'COMPLETED',
      completed_at = coalesce(completed_at, v_now),
      claimed_at = v_now,
      provider_payload = coalesce(p_callback_params, '{}'::jsonb)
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
    v_profile.id,
    v_task.task_date,
    v_reward,
    v_session.id,
    v_tx_id,
    'unity_s2s:' || v_oid,
    coalesce(v_task.completed_at, v_now),
    v_now
  );

  insert into public.unity_s2s_callbacks (
    oid,
    session_id,
    user_id,
    task_id,
    game_id,
    placement_id,
    reward_coins,
    transaction_id,
    callback_params,
    processed_at
  )
  values (
    v_oid,
    v_session.id,
    v_profile.id,
    v_task.id,
    v_session.game_id,
    v_session.placement_id,
    v_reward,
    v_tx_id,
    coalesce(p_callback_params, '{}'::jsonb),
    v_now
  );

  return jsonb_build_object(
    'coins', v_balance_after,
    'awarded', v_reward,
    'transactionId', v_tx_id,
    'sessionId', v_session.id,
    'taskId', v_task.id,
    'userId', v_profile.id,
    'claimedAt', v_now
  );
end;
$$;

revoke execute on function public.redeem_unity_s2s_reward(uuid, text, text, text, text, jsonb) from public, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke execute on function public.redeem_unity_s2s_reward(uuid, text, text, text, text, jsonb) from anon;
  end if;

  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on public.unity_s2s_callbacks to service_role;
    grant execute on function public.redeem_unity_s2s_reward(uuid, text, text, text, text, jsonb) to service_role;
  end if;
end $$;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'unity_s2s_callbacks'
    ) then
      execute 'alter publication supabase_realtime add table public.unity_s2s_callbacks';
    end if;
  end if;
end $$;

notify pgrst, 'reload schema';
