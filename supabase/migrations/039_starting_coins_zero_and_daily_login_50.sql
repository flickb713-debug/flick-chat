-- ============================================================================
-- FLICK CHAT: Migration 039 — Starting Balance 0 Coins & Daily Login Reward 50 Coins (00:00 UTC)
--
-- NON-DESTRUCTIVE & IDEMPOTENT:
--   1. Sets column defaults to 0 coins for newly created accounts ONLY.
--      Existing users' balances are NEVER modified or reset.
--   2. Updates sync_user_coin_balance_from_profile() default coalesce to 0.
--   3. Replaces public.claim_daily_coins() and adds service-only
--      public.claim_daily_coins_for_user(uuid):
--      - Awards exactly 50 coins per UTC calendar day.
--      - Resets eligibility at 00:00 UTC.
--      - Locks the profile row FOR UPDATE to prevent race conditions.
--      - Writes an immutable ledger entry in public.coin_transactions with
--        a unique per-user per-UTC-day idempotency key so duplicate claims
--        are impossible at the database level.
--   4. Leaves Unity Ads 250-coin rewards and existing transaction history untouched.
-- ============================================================================

-- 1. Set starting coin balance defaults to 0 for future new accounts only.
alter table public.profiles alter column coins set default 0;

do $$
begin
  if to_regclass('public.user_coin_balances') is not null then
    alter table public.user_coin_balances alter column balance set default 0;
  end if;
end $$;

-- 2. Keep user_coin_balances trigger defaulting missing values to 0 (never 1000)
create or replace function public.sync_user_coin_balance_from_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance integer;
begin
  v_balance := greatest(0, coalesce(new.coins, 0));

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

-- 3. Internal atomic daily login reward executor (50 coins, 00:00 UTC reset, ledger-backed)
create or replace function public.claim_daily_coins_for_user(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reward integer := 50;
  v_now timestamptz := now();
  v_utc_day date := (v_now at time zone 'UTC')::date;
  v_next_reset timestamptz := ((v_utc_day + 1)::timestamp at time zone 'UTC');
  v_idempotency_key text := format('daily_login:%s:%s', p_user_id::text, to_char(v_utc_day, 'YYYY-MM-DD'));
  v_balance_before integer;
  v_balance_after integer;
  v_last_claim timestamptz;
  v_tx_id uuid;
begin
  if p_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  -- Lock profile row first to serialize concurrent claims for the same user
  select greatest(0, coalesce(p.coins, 0)), p.last_coin_claim_at
  into v_balance_before, v_last_claim
  from public.profiles p
  where p.id = p_user_id
  for update;

  if not found then
    raise exception 'Profile not found' using errcode = 'P0002';
  end if;

  -- Enforce one claim per UTC calendar day (resets at 00:00 UTC)
  if v_last_claim is not null and (v_last_claim at time zone 'UTC')::date >= v_utc_day then
    raise exception 'Daily login reward already claimed. Next claim available at %',
      to_char(v_next_reset at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
      using errcode = 'P0001';
  end if;

  -- Secondary ledger guard via unique idempotency key (when coin_transactions exists)
  if to_regclass('public.coin_transactions') is not null then
    if exists (
      select 1
      from public.coin_transactions ct
      where ct.idempotency_key = v_idempotency_key
    ) then
      raise exception 'Daily login reward already claimed. Next claim available at %',
        to_char(v_next_reset at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        using errcode = 'P0001';
    end if;
  end if;

  v_balance_after := v_balance_before + v_reward;

  perform set_config('app.economy_bypass', 'on', true);

  update public.profiles
  set coins = v_balance_after,
      last_coin_claim_at = v_now,
      updated_at = v_now
  where id = p_user_id;

  if to_regclass('public.coin_transactions') is not null then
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
      v_reward,
      v_balance_before,
      v_balance_after,
      'daily_bonus',
      'daily_login',
      to_char(v_utc_day, 'YYYY-MM-DD'),
      v_idempotency_key,
      jsonb_build_object(
        'reward_type', 'daily_login',
        'utc_date', to_char(v_utc_day, 'YYYY-MM-DD'),
        'reset_at', to_char(v_next_reset at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
      ),
      v_now
    )
    returning id into v_tx_id;
  end if;

  return jsonb_build_object(
    'coins', v_balance_after,
    'added', v_reward,
    'awarded', v_reward,
    'transaction_id', v_tx_id,
    'last_coin_claim_at', v_now,
    'next_claim_at', v_next_reset,
    'utc_date', to_char(v_utc_day, 'YYYY-MM-DD')
  );
end;
$$;

-- 4. Authenticated RPC wrapper (never accepts caller-supplied user ID)
create or replace function public.claim_daily_coins()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := public.get_my_profile_id();
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  return public.claim_daily_coins_for_user(v_user_id);
end;
$$;

-- 5. Least-privilege grants
revoke execute on function public.claim_daily_coins_for_user(uuid) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.claim_daily_coins_for_user(uuid) to service_role;
  end if;
end $$;

revoke execute on function public.claim_daily_coins() from public, anon;
grant execute on function public.claim_daily_coins() to authenticated;

-- 6. Guarded uniqueness index for daily login claims (redundant safety net)
do $$
begin
  if to_regclass('public.coin_transactions') is not null then
    create unique index if not exists idx_coin_transactions_daily_login_unique
      on public.coin_transactions (user_id, source_id)
      where tx_type = 'daily_bonus' and source_type = 'daily_login';
  end if;
end $$;
