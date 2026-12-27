-- ============================================================================
-- FLICK CHAT: Migration 038 — Advanced Owner Panel Economy, Shard Reward Plans,
-- Immutable Shard Ledger & Atomic Owner Adjustment RPCs
--
-- NON-DESTRUCTIVE & IDEMPOTENT:
--   - Preserves existing public.shards_plans subscription table & RLS intact.
--   - Ensures public.profiles.shards exists with non-negative check constraint.
--   - Creates public.shard_reward_plans (owner-managed shard reward packages).
--   - Creates public.shard_transactions (immutable ledger with idempotency keys).
--   - Creates atomic SECURITY DEFINER RPCs:
--       public.owner_adjust_user_coins(...)
--       public.owner_adjust_user_shards(...)
--     Locked with advisory xact lock + FOR UPDATE row lock, idempotency check,
--     negative-balance guard, and automatic admin_audit_logs append.
--   - Strictly service_role executable; anon/authenticated cannot invoke RPCs
--     or write to shard_reward_plans / shard_transactions.
-- ============================================================================

-- 1. Ensure profiles.shards exists and is non-negative
alter table public.profiles add column if not exists shards integer not null default 0;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_shards_non_negative'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_shards_non_negative check (shards >= 0);
  end if;
end $$;

-- 2. Owner-managed Shard Reward Plans (separate from subscription shards_plans)
create table if not exists public.shard_reward_plans (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 80),
  description text not null default '' check (char_length(description) <= 400),
  shards_amount integer not null check (shards_amount > 0 and shards_amount <= 10000000),
  bonus_shards integer not null default 0 check (bonus_shards >= 0 and bonus_shards <= 10000000),
  display_order integer not null default 0,
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_shard_reward_plans_order
  on public.shard_reward_plans (display_order asc, created_at desc);

create index if not exists idx_shard_reward_plans_active
  on public.shard_reward_plans (is_active, display_order asc);

-- Updated_at trigger for shard_reward_plans
do $$
begin
  if exists (select 1 from pg_proc where proname = 'set_updated_at' and pronamespace = 'public'::regnamespace) then
    drop trigger if exists trg_shard_reward_plans_updated_at on public.shard_reward_plans;
    create trigger trg_shard_reward_plans_updated_at
      before update on public.shard_reward_plans
      for each row execute function public.set_updated_at();
  end if;
end $$;

-- 3. Immutable Shard Transactions Ledger
create table if not exists public.shard_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount integer not null check (amount <> 0),
  balance_before integer not null check (balance_before >= 0),
  balance_after integer not null check (balance_after >= 0),
  tx_type text not null check (
    tx_type in (
      'admin_adjustment',
      'plan_reward',
      'subscription_grant',
      'shop_purchase',
      'shop_gift',
      'refund'
    )
  ),
  source_type text not null default 'owner_panel',
  source_id text,
  plan_id uuid references public.shard_reward_plans(id) on delete set null,
  reason text not null default '' check (char_length(reason) <= 300),
  admin_user_id uuid references public.profiles(id) on delete set null,
  admin_uid text,
  status text not null default 'completed' check (status in ('completed', 'reversed', 'failed')),
  idempotency_key text not null unique,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_shard_transactions_user_created
  on public.shard_transactions (user_id, created_at desc);

create index if not exists idx_shard_transactions_created
  on public.shard_transactions (created_at desc);

create index if not exists idx_shard_transactions_plan
  on public.shard_transactions (plan_id);

-- 4. Strict Row Level Security
alter table public.shard_reward_plans enable row level security;
alter table public.shard_transactions enable row level security;

drop policy if exists "shard_reward_plans_read_active" on public.shard_reward_plans;
create policy "shard_reward_plans_read_active"
  on public.shard_reward_plans for select to authenticated
  using (is_active = true);

drop policy if exists "shard_transactions_select_own" on public.shard_transactions;
create policy "shard_transactions_select_own"
  on public.shard_transactions for select to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = shard_transactions.user_id
        and (
          p.id = auth.uid()
          or (
            auth.jwt() ->> 'sub' is not null
            and p.firebase_uid = (auth.jwt() ->> 'sub')
          )
        )
    )
  );

revoke all on public.shard_reward_plans from anon, authenticated;
revoke all on public.shard_transactions from anon, authenticated;
grant select on public.shard_reward_plans to authenticated;
grant select on public.shard_transactions to authenticated;
grant all on public.shard_reward_plans to service_role;
grant all on public.shard_transactions to service_role;

-- 5. Atomic Owner Coin Adjustment RPC (service_role ONLY)
create or replace function public.owner_adjust_user_coins(
  p_target_user_id uuid,
  p_amount integer,
  p_reason text,
  p_admin_user_id uuid,
  p_admin_uid text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean_key text;
  v_clean_reason text;
  v_existing public.coin_transactions%rowtype;
  v_before integer;
  v_after integer;
  v_tx public.coin_transactions%rowtype;
begin
  v_clean_key := trim(coalesce(p_idempotency_key, ''));
  v_clean_reason := left(trim(coalesce(p_reason, '')), 300);

  if p_target_user_id is null then
    raise exception 'INVALID_USER_ID';
  end if;

  if p_amount is null or p_amount = 0 or abs(p_amount) > 10000000 then
    raise exception 'INVALID_AMOUNT';
  end if;

  if char_length(v_clean_key) < 8 or char_length(v_clean_key) > 128 then
    raise exception 'INVALID_IDEMPOTENCY_KEY';
  end if;

  -- Serialize concurrent duplicates using the same idempotency key
  perform pg_advisory_xact_lock(hashtextextended('coin:' || v_clean_key, 0));

  select * into v_existing
  from public.coin_transactions
  where idempotency_key = v_clean_key
  limit 1;

  if found then
    return jsonb_build_object(
      'alreadyProcessed', true,
      'userId', v_existing.user_id,
      'amount', v_existing.amount,
      'balanceBefore', v_existing.balance_before,
      'balanceAfter', v_existing.balance_after,
      'transactionId', v_existing.id,
      'status', 'completed',
      'createdAt', v_existing.created_at
    );
  end if;

  select greatest(0, coalesce(coins, 0)) into v_before
  from public.profiles
  where id = p_target_user_id
  for update;

  if not found then
    raise exception 'USER_NOT_FOUND';
  end if;

  v_after := v_before + p_amount;
  if v_after < 0 then
    raise exception 'NEGATIVE_BALANCE_NOT_ALLOWED';
  end if;

  perform set_config('app.economy_bypass', 'on', true);

  update public.profiles
  set coins = v_after,
      updated_at = now()
  where id = p_target_user_id;

  insert into public.coin_transactions (
    user_id,
    amount,
    balance_before,
    balance_after,
    tx_type,
    source_type,
    source_id,
    idempotency_key,
    metadata
  ) values (
    p_target_user_id,
    p_amount,
    v_before,
    v_after,
    'admin_adjustment',
    'owner_panel',
    p_admin_uid,
    v_clean_key,
    jsonb_build_object(
      'reason', v_clean_reason,
      'admin_user_id', p_admin_user_id,
      'admin_uid', p_admin_uid,
      'status', 'completed'
    )
  )
  returning * into v_tx;

  if to_regclass('public.admin_audit_logs') is not null then
    insert into public.admin_audit_logs (
      actor_user_id,
      actor_uid,
      action,
      target_type,
      target_id,
      category,
      details
    ) values (
      p_admin_user_id,
      coalesce(p_admin_uid, 'system'),
      'economy.coins_adjusted',
      'user',
      p_target_user_id::text,
      'economy',
      jsonb_build_object(
        'amount', p_amount,
        'balance_before', v_before,
        'balance_after', v_after,
        'reason', v_clean_reason,
        'transaction_id', v_tx.id,
        'idempotency_key', v_clean_key
      )
    );
  end if;

  return jsonb_build_object(
    'alreadyProcessed', false,
    'userId', p_target_user_id,
    'amount', p_amount,
    'balanceBefore', v_before,
    'balanceAfter', v_after,
    'transactionId', v_tx.id,
    'status', 'completed',
    'createdAt', v_tx.created_at
  );
end;
$$;

revoke all on function public.owner_adjust_user_coins(uuid, integer, text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.owner_adjust_user_coins(uuid, integer, text, uuid, text, text) to service_role;

-- 6. Atomic Owner Shard Adjustment RPC (service_role ONLY)
create or replace function public.owner_adjust_user_shards(
  p_target_user_id uuid,
  p_amount integer,
  p_reason text,
  p_admin_user_id uuid,
  p_admin_uid text,
  p_idempotency_key text,
  p_tx_type text default 'admin_adjustment',
  p_plan_id uuid default null,
  p_source_type text default 'owner_panel'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean_key text;
  v_clean_reason text;
  v_tx_type text;
  v_source_type text;
  v_existing public.shard_transactions%rowtype;
  v_before integer;
  v_after integer;
  v_tx public.shard_transactions%rowtype;
begin
  v_clean_key := trim(coalesce(p_idempotency_key, ''));
  v_clean_reason := left(trim(coalesce(p_reason, '')), 300);
  v_tx_type := coalesce(nullif(trim(p_tx_type), ''), 'admin_adjustment');
  v_source_type := left(coalesce(nullif(trim(p_source_type), ''), 'owner_panel'), 64);

  if p_target_user_id is null then
    raise exception 'INVALID_USER_ID';
  end if;

  if p_amount is null or p_amount = 0 or abs(p_amount) > 20000000 then
    raise exception 'INVALID_AMOUNT';
  end if;

  if v_tx_type not in ('admin_adjustment', 'plan_reward', 'subscription_grant', 'shop_purchase', 'shop_gift', 'refund') then
    raise exception 'INVALID_TX_TYPE';
  end if;

  if char_length(v_clean_key) < 8 or char_length(v_clean_key) > 128 then
    raise exception 'INVALID_IDEMPOTENCY_KEY';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('shard:' || v_clean_key, 0));

  select * into v_existing
  from public.shard_transactions
  where idempotency_key = v_clean_key
  limit 1;

  if found then
    return jsonb_build_object(
      'alreadyProcessed', true,
      'userId', v_existing.user_id,
      'amount', v_existing.amount,
      'balanceBefore', v_existing.balance_before,
      'balanceAfter', v_existing.balance_after,
      'transactionId', v_existing.id,
      'planId', v_existing.plan_id,
      'status', v_existing.status,
      'createdAt', v_existing.created_at
    );
  end if;

  select greatest(0, coalesce(shards, 0)) into v_before
  from public.profiles
  where id = p_target_user_id
  for update;

  if not found then
    raise exception 'USER_NOT_FOUND';
  end if;

  v_after := v_before + p_amount;
  if v_after < 0 then
    raise exception 'NEGATIVE_BALANCE_NOT_ALLOWED';
  end if;

  perform set_config('app.economy_bypass', 'on', true);

  update public.profiles
  set shards = v_after,
      updated_at = now()
  where id = p_target_user_id;

  insert into public.shard_transactions (
    user_id,
    amount,
    balance_before,
    balance_after,
    tx_type,
    source_type,
    source_id,
    plan_id,
    reason,
    admin_user_id,
    admin_uid,
    status,
    idempotency_key,
    metadata
  ) values (
    p_target_user_id,
    p_amount,
    v_before,
    v_after,
    v_tx_type,
    v_source_type,
    p_admin_uid,
    p_plan_id,
    v_clean_reason,
    p_admin_user_id,
    p_admin_uid,
    'completed',
    v_clean_key,
    jsonb_build_object(
      'reason', v_clean_reason,
      'admin_user_id', p_admin_user_id,
      'admin_uid', p_admin_uid,
      'plan_id', p_plan_id,
      'status', 'completed'
    )
  )
  returning * into v_tx;

  if to_regclass('public.admin_audit_logs') is not null then
    insert into public.admin_audit_logs (
      actor_user_id,
      actor_uid,
      action,
      target_type,
      target_id,
      category,
      details
    ) values (
      p_admin_user_id,
      coalesce(p_admin_uid, 'system'),
      case when p_plan_id is not null then 'economy.shard_plan_assigned' else 'economy.shards_adjusted' end,
      'user',
      p_target_user_id::text,
      'economy',
      jsonb_build_object(
        'amount', p_amount,
        'balance_before', v_before,
        'balance_after', v_after,
        'reason', v_clean_reason,
        'plan_id', p_plan_id,
        'tx_type', v_tx_type,
        'transaction_id', v_tx.id,
        'idempotency_key', v_clean_key
      )
    );
  end if;

  return jsonb_build_object(
    'alreadyProcessed', false,
    'userId', p_target_user_id,
    'amount', p_amount,
    'balanceBefore', v_before,
    'balanceAfter', v_after,
    'transactionId', v_tx.id,
    'planId', p_plan_id,
    'status', 'completed',
    'createdAt', v_tx.created_at
  );
end;
$$;

revoke all on function public.owner_adjust_user_shards(uuid, integer, text, uuid, text, text, text, uuid, text) from public, anon, authenticated;
grant execute on function public.owner_adjust_user_shards(uuid, integer, text, uuid, text, text, text, uuid, text) to service_role;

notify pgrst, 'reload schema';
