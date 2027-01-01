-- ============================================================================
-- FLICK CHAT: Migration 053 (FIXED) — Advanced Roles, Special 3x Booster Role,
--             & Owner Panel Gift Shards Plan System
-- ============================================================================
-- Safe & idempotent (safe to re-run in Supabase SQL Editor):
--   1. Extends public.group_roles with icon_url, is_booster_role, booster_owner_id
--      plus partial unique index (1 custom booster role per qualifying member/server).
--   2. Ensures profiles.shards, profiles.shards_tier, shards_plans,
--      user_subscriptions (incl. gifted_by + 'gifted' status), shard_reward_plans,
--      shard_transactions, and notifications (metadata + 'gift_received' type)
--      are upgraded safely if tables already existed from earlier migrations.
--   3. Creates public.shards_plan_gifts ledger & audit trail with strict RLS.
--   4. Creates/replaces atomic SECURITY DEFINER RPCs:
--        public.owner_gift_shards_plan(...)   -- preserves higher active tier & plan_id
--        public.owner_revoke_shards_plan_gift(...) -- won't wipe paid/other active subs
-- ============================================================================

-- 0. Guard required core tables
do $$
begin
  if to_regclass('public.profiles') is null then
    raise exception 'Table public.profiles does not exist. Run earlier migrations first.';
  end if;
  if to_regclass('public.group_roles') is null then
    raise exception 'Table public.group_roles does not exist. Run earlier migrations first.';
  end if;
  if to_regclass('public.notifications') is null then
    raise exception 'Table public.notifications does not exist. Run earlier migrations first.';
  end if;
end $$;

-- 1. Extend public.group_roles for Custom Role Icons & Special 3x Booster Role
alter table public.group_roles
  add column if not exists icon_url text,
  add column if not exists is_booster_role boolean not null default false,
  add column if not exists booster_owner_id uuid references public.profiles(id) on delete set null;

create unique index if not exists idx_group_roles_booster_owner
  on public.group_roles (conversation_id, booster_owner_id)
  where is_booster_role = true and booster_owner_id is not null;

-- 2. Ensure profiles columns exist
alter table public.profiles
  add column if not exists shards integer not null default 0,
  add column if not exists shards_tier text not null default 'free';

update public.profiles
  set shards_tier = 'free'
  where shards_tier is null or trim(shards_tier) = '';

-- 3. Ensure Shards Plan tables exist and are upgraded safely
create table if not exists public.shards_plans (
  plan_id text primary key check (
    plan_id in (
      'shards_monthly',
      'shards_yearly',
      'shards_basic_monthly',
      'shards_basic_yearly'
    )
  ),
  tier text not null check (tier in ('basic', 'shards')),
  billing_cycle text not null check (billing_cycle in ('monthly', 'yearly')),
  name text not null,
  description text not null default '',
  upload_limit_bytes bigint not null check (upload_limit_bytes > 0),
  currency text not null default 'USD',
  amount_minor integer check (amount_minor is null or amount_minor >= 0),
  regional_prices jsonb not null default '{}'::jsonb,
  provider_price_id text,
  is_active boolean not null default true,
  shards_amount integer not null default 0 check (shards_amount >= 0),
  duration_days integer not null default 30 check (duration_days >= 1 and duration_days <= 3650),
  benefits jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.shards_plans
  add column if not exists shards_amount integer not null default 0,
  add column if not exists duration_days integer not null default 30,
  add column if not exists benefits jsonb not null default '[]'::jsonb;

update public.shards_plans
  set shards_amount = coalesce(shards_amount, 0),
      duration_days = case when duration_days is null or duration_days <= 0 then 30 else duration_days end,
      benefits = case when benefits is null or jsonb_typeof(benefits) <> 'array' then '[]'::jsonb else benefits end;

insert into public.shards_plans (
  plan_id, tier, billing_cycle, name, description, upload_limit_bytes, currency, amount_minor,
  shards_amount, duration_days, benefits
)
values
  (
    'shards_monthly',
    'shards',
    'monthly',
    'Shards Monthly',
    'Full FLICK CHAT premium perks with 2 GB uploads, HD screen share, Super Reactions, custom GIFs & stickers.',
    2147483648,
    'USD',
    null,
    300,
    30,
    '["300 Bonus Shards","2 GB file uploads","Custom emoji anywhere","Unlimited Super Reactions","HD screen sharing","Special Shards badge","Premium profile customization"]'::jsonb
  ),
  (
    'shards_yearly',
    'shards',
    'yearly',
    'Shards Yearly',
    'Full FLICK CHAT premium perks billed annually with 2 GB uploads and HD screen sharing.',
    2147483648,
    'USD',
    null,
    3600,
    365,
    '["3,600 Bonus Shards","2 GB file uploads","Custom emoji anywhere","Unlimited Super Reactions","HD screen sharing","Special Shards badge","Premium profile customization"]'::jsonb
  ),
  (
    'shards_basic_monthly',
    'basic',
    'monthly',
    'Shards Basic Monthly',
    'Essential FLICK CHAT Shards perks with 550 MB uploads and custom emoji.',
    576716800,
    'USD',
    null,
    100,
    30,
    '["100 Bonus Shards","550 MB file uploads","Custom emoji anywhere","Special Shards badge","Basic premium profile customization"]'::jsonb
  ),
  (
    'shards_basic_yearly',
    'basic',
    'yearly',
    'Shards Basic Yearly',
    'Essential FLICK CHAT Shards Basic billed annually.',
    576716800,
    'USD',
    null,
    1200,
    365,
    '["1,200 Bonus Shards","550 MB file uploads","Custom emoji anywhere","Special Shards badge","Basic premium profile customization"]'::jsonb
  )
on conflict (plan_id) do update
set shards_amount = case
      when public.shards_plans.shards_amount = 0 then excluded.shards_amount
      else public.shards_plans.shards_amount
    end,
    duration_days = case
      when public.shards_plans.duration_days is null or public.shards_plans.duration_days <= 0 then excluded.duration_days
      else public.shards_plans.duration_days
    end,
    benefits = case
      when public.shards_plans.benefits is null or jsonb_typeof(public.shards_plans.benefits) <> 'array' or jsonb_array_length(public.shards_plans.benefits) = 0 then excluded.benefits
      else public.shards_plans.benefits
    end;

create table if not exists public.user_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  plan_id text references public.shards_plans(plan_id),
  tier text not null default 'free' check (tier in ('free', 'basic', 'shards')),
  billing_cycle text check (billing_cycle is null or billing_cycle in ('monthly', 'yearly')),
  status text not null default 'active' check (status in ('active', 'cancelled', 'expired', 'pending', 'gifted')),
  started_at timestamptz not null default now(),
  expires_at timestamptz,
  renew_at timestamptz,
  provider text not null default 'none',
  provider_subscription_id text,
  gifted_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- Upgrade pre-existing user_subscriptions tables safely
alter table public.user_subscriptions
  add column if not exists gifted_by uuid references public.profiles(id) on delete set null,
  add column if not exists provider text not null default 'none',
  add column if not exists provider_subscription_id text,
  add column if not exists renew_at timestamptz,
  add column if not exists expires_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

do $$
declare
  v_con record;
  v_vals text[];
  v_list text;
begin
  for v_con in
    select conname
    from pg_constraint
    where conrelid = 'public.user_subscriptions'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.user_subscriptions drop constraint if exists %I', v_con.conname);
  end loop;

  select array_agg(distinct s order by s) into v_vals
  from (
    select unnest(array['active', 'cancelled', 'expired', 'pending', 'gifted']) as s
    union
    select distinct status as s from public.user_subscriptions where status is not null
  ) q;

  select string_agg(quote_literal(s), ', ') into v_list from unnest(v_vals) as s;
  execute format(
    'alter table public.user_subscriptions add constraint user_subscriptions_status_check check (status in (%s))',
    v_list
  );
end $$;

create unique index if not exists idx_user_subscriptions_user_unique
  on public.user_subscriptions (user_id);

create index if not exists idx_user_subscriptions_status_expires
  on public.user_subscriptions (status, expires_at);

create table if not exists public.shard_reward_plans (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 80),
  description text not null default '' check (char_length(description) <= 400),
  shards_amount integer not null check (shards_amount > 0 and shards_amount <= 10000000),
  bonus_shards integer not null default 0 check (bonus_shards >= 0 and bonus_shards <= 10000000),
  duration_days integer check (duration_days is null or (duration_days >= 1 and duration_days <= 3650)),
  tier text not null default 'none' check (tier in ('none', 'basic', 'shards')),
  benefits jsonb not null default '[]'::jsonb,
  display_order integer not null default 0,
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.shard_reward_plans
  add column if not exists duration_days integer,
  add column if not exists tier text not null default 'none',
  add column if not exists benefits jsonb not null default '[]'::jsonb;

update public.shard_reward_plans
  set tier = 'none'
  where tier is null or tier not in ('none', 'basic', 'shards');

update public.shard_reward_plans
  set benefits = '[]'::jsonb
  where benefits is null or jsonb_typeof(benefits) <> 'array';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.shard_reward_plans'::regclass
      and conname = 'shard_reward_plans_tier_check'
  ) then
    alter table public.shard_reward_plans
      add constraint shard_reward_plans_tier_check check (tier in ('none', 'basic', 'shards'));
  end if;
end $$;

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

-- Ensure pre-existing shard_transactions allows 'subscription_grant'
do $$
declare
  v_con record;
  v_types text[];
  v_list text;
begin
  for v_con in
    select conname
    from pg_constraint
    where conrelid = 'public.shard_transactions'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%tx_type%'
  loop
    execute format('alter table public.shard_transactions drop constraint if exists %I', v_con.conname);
  end loop;

  select array_agg(distinct t order by t) into v_types
  from (
    select unnest(array['admin_adjustment', 'plan_reward', 'subscription_grant', 'shop_purchase', 'shop_gift', 'refund']) as t
    union
    select distinct tx_type as t from public.shard_transactions where tx_type is not null
  ) q;

  select string_agg(quote_literal(t), ', ') into v_list from unnest(v_types) as t;
  execute format(
    'alter table public.shard_transactions add constraint shard_transactions_tx_type_check check (tx_type in (%s))',
    v_list
  );
end $$;

-- Ensure notifications supports metadata jsonb + 'gift_received' type
alter table public.notifications
  add column if not exists metadata jsonb not null default '{}'::jsonb;

do $$
declare
  v_con record;
  v_types text[];
  v_list text;
begin
  for v_con in
    select conname
    from pg_constraint
    where conrelid = 'public.notifications'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%type%'
  loop
    execute format('alter table public.notifications drop constraint if exists %I', v_con.conname);
  end loop;

  select array_agg(distinct t order by t) into v_types
  from (
    select unnest(array[
      'dm_message',
      'friend_request',
      'friend_accepted',
      'group_invite',
      'mention',
      'group_role',
      'voice_started',
      'system',
      'gift_received',
      'poll',
      'poll_announcement',
      'announcement'
    ]) as t
    union
    select distinct type as t from public.notifications where type is not null
  ) q;

  select string_agg(quote_literal(t), ', ') into v_list from unnest(v_types) as t;
  execute format(
    'alter table public.notifications add constraint notifications_type_check check (type in (%s))',
    v_list
  );
end $$;

-- 4. Owner Shards Plan Gift History Table
create table if not exists public.shards_plan_gifts (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  recipient_username text not null,
  gifted_by_user_id uuid references public.profiles(id) on delete set null,
  gifted_by_uid text not null,
  gifted_by_username text not null default 'Owner',
  plan_source text not null check (plan_source in ('subscription_plan', 'reward_plan')),
  plan_id text not null,
  plan_name text not null,
  tier text not null default 'none' check (tier in ('none', 'basic', 'shards')),
  shards_quantity integer not null default 0 check (shards_quantity >= 0),
  duration_days integer check (duration_days is null or duration_days > 0),
  benefits jsonb not null default '[]'::jsonb,
  gift_message text not null default '' check (char_length(gift_message) <= 500),
  transaction_id text not null,
  shard_tx_id uuid references public.shard_transactions(id) on delete set null,
  subscription_id uuid references public.user_subscriptions(id) on delete set null,
  status text not null default 'active' check (status in ('successfully_gifted', 'active', 'expired', 'revoked')),
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid references public.profiles(id) on delete set null,
  revoke_reason text,
  idempotency_key text not null unique,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_shards_plan_gifts_recipient_created
  on public.shards_plan_gifts (recipient_id, created_at desc);

create index if not exists idx_shards_plan_gifts_status_expires
  on public.shards_plan_gifts (status, expires_at);

create index if not exists idx_shards_plan_gifts_created_desc
  on public.shards_plan_gifts (created_at desc);

do $$
begin
  if exists (
    select 1 from pg_proc
    where proname = 'set_updated_at'
      and pronamespace = 'public'::regnamespace
  ) then
    drop trigger if exists trg_shards_plan_gifts_updated_at on public.shards_plan_gifts;
    create trigger trg_shards_plan_gifts_updated_at
      before update on public.shards_plan_gifts
      for each row execute function public.set_updated_at();
  end if;
end $$;

alter table public.shards_plan_gifts enable row level security;

drop policy if exists "shards_plan_gifts_select_recipient" on public.shards_plan_gifts;
do $$
begin
  if to_regprocedure('public.get_my_profile_id()') is not null then
    execute $pol$
      create policy "shards_plan_gifts_select_recipient"
        on public.shards_plan_gifts for select to authenticated
        using (recipient_id = public.get_my_profile_id())
    $pol$;
  end if;
end $$;

revoke all on public.shards_plan_gifts from public, anon, authenticated;
grant select on public.shards_plan_gifts to authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update, delete on
      public.shards_plans,
      public.user_subscriptions,
      public.shard_reward_plans,
      public.shard_transactions,
      public.shards_plan_gifts
    to service_role;
  end if;
end $$;

-- 5. Atomic Owner Gift Shards Plan RPC (service_role ONLY)
create or replace function public.owner_gift_shards_plan(
  p_recipient_id uuid,
  p_plan_source text,
  p_plan_id text,
  p_gift_message text,
  p_admin_user_id uuid,
  p_admin_uid text,
  p_admin_username text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean_key text;
  v_clean_msg text;
  v_existing public.shards_plan_gifts%rowtype;
  v_recipient public.profiles%rowtype;
  v_sub_plan public.shards_plans%rowtype;
  v_reward_plan public.shard_reward_plans%rowtype;
  v_plan_name text;
  v_tier text := 'none';
  v_billing_cycle text := null;
  v_shards_qty integer := 0;
  v_duration_days integer := null;
  v_benefits jsonb := '[]'::jsonb;
  v_reward_uuid uuid := null;
  v_sub_plan_id text := null;
  v_before_shards integer := 0;
  v_after_shards integer := 0;
  v_shard_tx_id uuid := null;
  v_sub_id uuid := null;
  v_existing_sub public.user_subscriptions%rowtype;
  v_base_ts timestamptz;
  v_expires_at timestamptz := null;
  v_status text := 'successfully_gifted';
  v_tx_code text;
  v_gift public.shards_plan_gifts%rowtype;
begin
  v_clean_key := trim(coalesce(p_idempotency_key, ''));
  v_clean_msg := left(trim(coalesce(p_gift_message, '')), 500);

  if p_recipient_id is null then
    raise exception 'INVALID_USER_ID';
  end if;
  if p_plan_source not in ('subscription_plan', 'reward_plan') then
    raise exception 'INVALID_PLAN_SOURCE';
  end if;
  if char_length(v_clean_key) < 8 or char_length(v_clean_key) > 128 then
    raise exception 'INVALID_IDEMPOTENCY_KEY';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('gift_plan:' || v_clean_key, 0));

  select * into v_existing
  from public.shards_plan_gifts
  where idempotency_key = v_clean_key
  limit 1;

  if found then
    return jsonb_build_object(
      'alreadyProcessed', true,
      'gift', to_jsonb(v_existing)
    );
  end if;

  select * into v_recipient
  from public.profiles
  where id = p_recipient_id
  for update;

  if not found then
    raise exception 'USER_NOT_FOUND';
  end if;

  if p_plan_source = 'subscription_plan' then
    select * into v_sub_plan
    from public.shards_plans
    where plan_id = trim(coalesce(p_plan_id, ''))
      and is_active = true
    limit 1;

    if not found then
      raise exception 'PLAN_NOT_FOUND';
    end if;

    v_sub_plan_id := v_sub_plan.plan_id;
    v_plan_name := v_sub_plan.name;
    v_tier := v_sub_plan.tier;
    v_billing_cycle := v_sub_plan.billing_cycle;
    v_shards_qty := greatest(0, coalesce(v_sub_plan.shards_amount, 0));
    v_duration_days := greatest(
      1,
      coalesce(v_sub_plan.duration_days, case when v_sub_plan.billing_cycle = 'yearly' then 365 else 30 end)
    );
    v_benefits := coalesce(v_sub_plan.benefits, '[]'::jsonb);
    v_status := 'active';
  else
    select * into v_reward_plan
    from public.shard_reward_plans
    where id::text = trim(coalesce(p_plan_id, ''))
      and is_active = true
    limit 1;

    if not found then
      raise exception 'PLAN_NOT_FOUND';
    end if;

    v_reward_uuid := v_reward_plan.id;
    v_plan_name := v_reward_plan.name;
    v_tier := coalesce(nullif(v_reward_plan.tier, ''), 'none');
    if v_tier = 'basic' then
      v_sub_plan_id := 'shards_basic_monthly';
      v_billing_cycle := 'monthly';
    elsif v_tier = 'shards' then
      v_sub_plan_id := 'shards_monthly';
      v_billing_cycle := 'monthly';
    end if;
    v_shards_qty := greatest(0, coalesce(v_reward_plan.shards_amount, 0) + coalesce(v_reward_plan.bonus_shards, 0));
    v_duration_days := v_reward_plan.duration_days;
    v_benefits := coalesce(v_reward_plan.benefits, '[]'::jsonb);
    if jsonb_typeof(v_benefits) <> 'array' or jsonb_array_length(v_benefits) = 0 then
      v_benefits := jsonb_build_array(format('%s Shards included', v_shards_qty));
    end if;
    v_status := case when v_duration_days is not null or v_tier <> 'none' then 'active' else 'successfully_gifted' end;
  end if;

  perform set_config('app.economy_bypass', 'on', true);

  v_before_shards := greatest(0, coalesce(v_recipient.shards, 0));
  v_after_shards := v_before_shards + v_shards_qty;

  if v_shards_qty > 0 then
    update public.profiles
    set shards = v_after_shards,
        updated_at = now()
    where id = p_recipient_id;

    insert into public.shard_transactions (
      user_id, amount, balance_before, balance_after, tx_type,
      source_type, source_id, plan_id, reason, admin_user_id, admin_uid,
      status, idempotency_key, metadata
    ) values (
      p_recipient_id,
      v_shards_qty,
      v_before_shards,
      v_after_shards,
      'subscription_grant',
      'owner_gift_plan',
      p_plan_id,
      v_reward_uuid,
      coalesce(nullif(v_clean_msg, ''), format('Gifted Shards Plan: %s', v_plan_name)),
      p_admin_user_id,
      p_admin_uid,
      'completed',
      'gift_shard_tx:' || v_clean_key,
      jsonb_build_object(
        'plan_source', p_plan_source,
        'plan_id', p_plan_id,
        'plan_name', v_plan_name,
        'tier', v_tier,
        'duration_days', v_duration_days,
        'gifted_by_uid', p_admin_uid
      )
    )
    returning id into v_shard_tx_id;
  end if;

  if v_duration_days is not null then
    select * into v_existing_sub
    from public.user_subscriptions
    where user_id = p_recipient_id
    for update;

    if found
       and v_existing_sub.expires_at is not null
       and v_existing_sub.expires_at > now()
       and v_existing_sub.status in ('active', 'gifted') then
      v_base_ts := v_existing_sub.expires_at;
    else
      v_base_ts := now();
    end if;
    v_expires_at := v_base_ts + make_interval(days => v_duration_days);
  end if;

  if v_tier in ('basic', 'shards') then
    if v_expires_at is null then
      v_expires_at := now() + interval '30 days';
    end if;

    insert into public.user_subscriptions (
      user_id, plan_id, tier, billing_cycle, status,
      started_at, expires_at, renew_at, provider, gifted_by, updated_at
    ) values (
      p_recipient_id,
      v_sub_plan_id,
      v_tier,
      coalesce(v_billing_cycle, 'monthly'),
      'gifted',
      now(),
      v_expires_at,
      null,
      'owner_gift',
      p_admin_user_id,
      now()
    )
    on conflict (user_id) do update
    set plan_id = case
          when public.user_subscriptions.tier = 'shards'
               and excluded.tier = 'basic'
               and public.user_subscriptions.expires_at > now()
               and public.user_subscriptions.status in ('active', 'gifted')
          then public.user_subscriptions.plan_id
          else excluded.plan_id
        end,
        tier = case
          when public.user_subscriptions.tier = 'shards'
               and excluded.tier = 'basic'
               and public.user_subscriptions.expires_at > now()
               and public.user_subscriptions.status in ('active', 'gifted')
          then 'shards'
          else excluded.tier
        end,
        billing_cycle = case
          when public.user_subscriptions.tier = 'shards'
               and excluded.tier = 'basic'
               and public.user_subscriptions.expires_at > now()
               and public.user_subscriptions.status in ('active', 'gifted')
          then public.user_subscriptions.billing_cycle
          else excluded.billing_cycle
        end,
        status = 'gifted',
        expires_at = greatest(coalesce(public.user_subscriptions.expires_at, now()), excluded.expires_at),
        provider = 'owner_gift',
        gifted_by = p_admin_user_id,
        updated_at = now()
    returning id into v_sub_id;

    update public.profiles
    set shards_tier = case
          when coalesce(shards_tier, 'free') = 'shards' and v_tier = 'basic' then 'shards'
          else v_tier
        end,
        updated_at = now()
    where id = p_recipient_id;
  end if;

  v_tx_code := coalesce(v_shard_tx_id::text, gen_random_uuid()::text);

  insert into public.shards_plan_gifts (
    recipient_id, recipient_username,
    gifted_by_user_id, gifted_by_uid, gifted_by_username,
    plan_source, plan_id, plan_name, tier,
    shards_quantity, duration_days, benefits, gift_message,
    transaction_id, shard_tx_id, subscription_id,
    status, expires_at, idempotency_key, metadata
  ) values (
    p_recipient_id,
    coalesce(nullif(v_recipient.username, ''), v_recipient.display_name, 'user'),
    p_admin_user_id,
    coalesce(nullif(trim(p_admin_uid), ''), 'owner'),
    coalesce(nullif(trim(p_admin_username), ''), 'Owner'),
    p_plan_source,
    trim(coalesce(p_plan_id, '')),
    v_plan_name,
    v_tier,
    v_shards_qty,
    v_duration_days,
    v_benefits,
    v_clean_msg,
    v_tx_code,
    v_shard_tx_id,
    v_sub_id,
    v_status,
    v_expires_at,
    v_clean_key,
    jsonb_build_object(
      'balance_before', v_before_shards,
      'balance_after', v_after_shards,
      'tier', v_tier,
      'duration_days', v_duration_days
    )
  )
  returning * into v_gift;

  insert into public.notifications (
    user_id, actor_id, type, title, body, entity_id, metadata
  ) values (
    p_recipient_id,
    p_admin_user_id,
    'gift_received',
    'You received a Shards Plan!',
    case
      when char_length(v_clean_msg) > 0 then
        format('%s (%s Shards) gifted by %s — "%s"', v_plan_name, v_shards_qty, coalesce(nullif(trim(p_admin_username), ''), 'Owner'), v_clean_msg)
      else
        format('%s (%s Shards) gifted by %s', v_plan_name, v_shards_qty, coalesce(nullif(trim(p_admin_username), ''), 'Owner'))
    end,
    v_gift.id,
    jsonb_build_object(
      'gift_kind', 'shards_plan_gifted',
      'gift_id', v_gift.id,
      'plan_id', v_gift.plan_id,
      'plan_name', v_gift.plan_name,
      'tier', v_gift.tier,
      'shards_quantity', v_gift.shards_quantity,
      'duration_days', v_gift.duration_days,
      'benefits', v_gift.benefits,
      'expires_at', v_gift.expires_at,
      'gifted_by', coalesce(nullif(trim(p_admin_username), ''), 'Owner'),
      'gift_message', v_clean_msg,
      'transaction_id', v_gift.transaction_id
    )
  );

  if to_regclass('public.admin_audit_logs') is not null then
    insert into public.admin_audit_logs (
      actor_user_id, actor_uid, action, target_type, target_id, category, details
    ) values (
      p_admin_user_id,
      coalesce(nullif(trim(p_admin_uid), ''), 'system'),
      'economy.shards_plan_gifted',
      'user',
      p_recipient_id::text,
      'economy',
      jsonb_build_object(
        'gift_id', v_gift.id,
        'plan_source', p_plan_source,
        'plan_id', v_gift.plan_id,
        'plan_name', v_gift.plan_name,
        'shards_quantity', v_shards_qty,
        'tier', v_tier,
        'duration_days', v_duration_days,
        'expires_at', v_expires_at,
        'transaction_id', v_gift.transaction_id
      )
    );
  end if;

  return jsonb_build_object(
    'alreadyProcessed', false,
    'gift', to_jsonb(v_gift),
    'recipientShardsAfter', v_after_shards
  );
end;
$$;

-- 6. Atomic Revoke Gift RPC (service_role ONLY)
-- Safe: does NOT wipe a paid subscription or another active gifted plan.
create or replace function public.owner_revoke_shards_plan_gift(
  p_gift_id uuid,
  p_reason text,
  p_admin_user_id uuid,
  p_admin_uid text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_gift public.shards_plan_gifts%rowtype;
  v_clean_reason text;
  v_other_active_gift public.shards_plan_gifts%rowtype;
  v_sub_rows integer := 0;
begin
  v_clean_reason := left(trim(coalesce(p_reason, 'Revoked by owner')), 300);

  select * into v_gift
  from public.shards_plan_gifts
  where id = p_gift_id
  for update;

  if not found then
    raise exception 'GIFT_NOT_FOUND';
  end if;

  if v_gift.status = 'revoked' then
    return jsonb_build_object('alreadyRevoked', true, 'gift', to_jsonb(v_gift));
  end if;

  update public.shards_plan_gifts
  set status = 'revoked',
      revoked_at = now(),
      revoked_by = p_admin_user_id,
      revoke_reason = v_clean_reason,
      updated_at = now()
  where id = p_gift_id
  returning * into v_gift;

  if v_gift.tier in ('basic', 'shards') then
    -- Check if the recipient still has another non-expired gifted plan
    select * into v_other_active_gift
    from public.shards_plan_gifts
    where recipient_id = v_gift.recipient_id
      and id <> v_gift.id
      and status = 'active'
      and tier in ('basic', 'shards')
      and (expires_at is null or expires_at > now())
    order by case when tier = 'shards' then 2 else 1 end desc, expires_at desc nulls last
    limit 1;

    if found then
      update public.user_subscriptions
      set tier = v_other_active_gift.tier,
          expires_at = v_other_active_gift.expires_at,
          updated_at = now()
      where user_id = v_gift.recipient_id
        and provider = 'owner_gift';

      get diagnostics v_sub_rows = row_count;
      if v_sub_rows > 0 then
        perform set_config('app.economy_bypass', 'on', true);
        update public.profiles
        set shards_tier = v_other_active_gift.tier,
            updated_at = now()
        where id = v_gift.recipient_id;
      end if;
    else
      update public.user_subscriptions
      set status = 'cancelled',
          tier = 'free',
          expires_at = now(),
          updated_at = now()
      where user_id = v_gift.recipient_id
        and provider = 'owner_gift';

      get diagnostics v_sub_rows = row_count;
      if v_sub_rows > 0 then
        perform set_config('app.economy_bypass', 'on', true);
        update public.profiles
        set shards_tier = 'free',
            updated_at = now()
        where id = v_gift.recipient_id;
      end if;
    end if;
  end if;

  if to_regclass('public.admin_audit_logs') is not null then
    insert into public.admin_audit_logs (
      actor_user_id, actor_uid, action, target_type, target_id, category, details
    ) values (
      p_admin_user_id,
      coalesce(nullif(trim(p_admin_uid), ''), 'system'),
      'economy.shards_plan_gift_revoked',
      'user',
      v_gift.recipient_id::text,
      'economy',
      jsonb_build_object('gift_id', v_gift.id, 'reason', v_clean_reason)
    );
  end if;

  return jsonb_build_object('alreadyRevoked', false, 'gift', to_jsonb(v_gift));
end;
$$;

revoke all on function public.owner_gift_shards_plan(uuid, text, text, text, uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.owner_revoke_shards_plan_gift(uuid, text, uuid, text) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.owner_gift_shards_plan(uuid, text, text, text, uuid, text, text, text) to service_role;
    grant execute on function public.owner_revoke_shards_plan_gift(uuid, text, uuid, text) to service_role;
  end if;
end $$;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.shards_plan_gifts;
    exception when duplicate_object then
      null;
    end;
  end if;
end $$;

notify pgrst, 'reload schema';
