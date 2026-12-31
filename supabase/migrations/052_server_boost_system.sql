-- ============================================================================
-- Migration 052: Complete Server Boost System (Ledger, Sequential Levels,
--                Entitlements, Soundboard, Custom Invites, RLS & Atomic RPCs)
-- ============================================================================
-- Safe & idempotent: preserves all existing conversations, server tags,
-- custom colors/icons/sizes, roles, and boosts while introducing atomic
-- balance tracking, sequential level activations (2 / 5 / 7), and soundboard.
-- ============================================================================

-- 1. Extend public.conversations with activated boost level & boost-gated perks
alter table public.conversations
  add column if not exists boost_count integer not null default 0,
  add column if not exists boost_level integer not null default 0,
  add column if not exists activated_boost_level integer not null default 0,
  add column if not exists custom_invite_slug text,
  add column if not exists invite_banner_url text,
  add column if not exists voice_bitrate_kbps integer not null default 64,
  add column if not exists hd_streaming_enabled boolean not null default false,
  add column if not exists server_tag_badge_pack text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'conversations_activated_boost_level_chk'
  ) then
    alter table public.conversations
      add constraint conversations_activated_boost_level_chk
      check (activated_boost_level between 0 and 3);
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'conversations_voice_bitrate_kbps_chk'
  ) then
    alter table public.conversations
      add constraint conversations_voice_bitrate_kbps_chk
      check (voice_bitrate_kbps in (64, 128, 256, 384));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'conversations_custom_invite_slug_chk'
  ) then
    alter table public.conversations
      add constraint conversations_custom_invite_slug_chk
      check (
        custom_invite_slug is null
        or custom_invite_slug ~ '^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$'
      );
  end if;
end $$;

create unique index if not exists idx_conversations_custom_invite_slug_unique
  on public.conversations (lower(custom_invite_slug))
  where custom_invite_slug is not null;

-- Normalize legacy boost_level thresholds (2 / 5 / 7) on existing servers
update public.conversations
set boost_level = case
  when coalesce(boost_count, 0) >= 7 then 3
  when coalesce(boost_count, 0) >= 5 then 2
  when coalesce(boost_count, 0) >= 2 then 1
  else 0
end
where type = 'group';

-- 2. Reuse & extend public.community_boosts without creating duplicate boost tables
create table if not exists public.community_boosts (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  quantity integer not null default 1 check (quantity >= 1),
  status text not null default 'active' check (status in ('active', 'removed', 'expired')),
  source text not null default 'wallet',
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.community_boosts
  add column if not exists quantity integer not null default 1,
  add column if not exists status text not null default 'active',
  add column if not exists source text not null default 'wallet',
  add column if not exists removed_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

create index if not exists idx_community_boosts_conv_status
  on public.community_boosts (conversation_id, status, created_at desc);

create index if not exists idx_community_boosts_user_status
  on public.community_boosts (user_id, status, created_at desc);

-- 3. User Boost Balances (server-authoritative available / spent / total)
create table if not exists public.user_boost_balances (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  total_boosts integer not null default 0 check (total_boosts >= 0),
  spent_boosts integer not null default 0 check (spent_boosts >= 0),
  lifetime_acquired integer not null default 0 check (lifetime_acquired >= 0),
  shards_synced_tier text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint user_boost_balances_spent_le_total check (spent_boosts <= total_boosts)
);

-- 4. Boost Transaction History Ledger (idempotent audit trail)
create table if not exists public.boost_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete set null,
  tx_type text not null check (
    tx_type in (
      'purchase_coins',
      'shards_grant',
      'admin_grant',
      'allocate',
      'remove',
      'reallocate_out',
      'reallocate_in',
      'level_activate',
      'level_downgrade'
    )
  ),
  boost_delta integer not null default 0,
  balance_available_after integer not null default 0 check (balance_available_after >= 0),
  balance_spent_after integer not null default 0 check (balance_spent_after >= 0),
  balance_total_after integer not null default 0 check (balance_total_after >= 0),
  level_affected integer check (level_affected is null or level_affected between 0 and 3),
  idempotency_key text unique,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_boost_transactions_user_created
  on public.boost_transactions (user_id, created_at desc);

create index if not exists idx_boost_transactions_conv_created
  on public.boost_transactions (conversation_id, created_at desc);

-- 5. Sequential Boost Level Activation Records
create table if not exists public.boost_level_activations (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  level integer not null check (level between 1 and 3),
  activated_by uuid references public.profiles(id) on delete set null,
  status text not null default 'active' check (status in ('active', 'deactivated')),
  activated_at timestamptz not null default now(),
  deactivated_at timestamptz,
  unique (conversation_id, level)
);

create index if not exists idx_boost_level_activations_conv
  on public.boost_level_activations (conversation_id, level);

-- 6. Real Community Soundboard Clips (perk unlocked/expanded by Boosts)
create table if not exists public.community_soundboard (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  created_by uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 40),
  emoji text not null default '🔊',
  audio_url text not null,
  mime_type text not null default 'audio/mpeg',
  duration_seconds numeric(5,2) not null default 2.5 check (duration_seconds > 0 and duration_seconds <= 15),
  volume integer not null default 85 check (volume between 10 and 100),
  created_at timestamptz not null default now()
);

create index if not exists idx_community_soundboard_conv
  on public.community_soundboard (conversation_id, created_at desc);

-- 7. Pure level calculator helper (Level 1 = 2, Level 2 = 5, Level 3 = 7)
create or replace function public.boost_compute_eligible_level(p_boost_count integer)
returns integer
language sql
immutable
as $$
  select case
    when coalesce(p_boost_count, 0) >= 7 then 3
    when coalesce(p_boost_count, 0) >= 5 then 2
    when coalesce(p_boost_count, 0) >= 2 then 1
    else 0
  end;
$$;

-- 8. Atomic Coin -> Boost Purchase RPC
create or replace function public.boost_acquire_with_coins(
  p_user_id uuid,
  p_quantity integer,
  p_coin_cost_per_boost integer default 500,
  p_idempotency_key text default null
)
returns table (
  total_boosts integer,
  spent_boosts integer,
  available_boosts integer,
  coins_remaining integer,
  already_processed boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing_tx record;
  v_prof record;
  v_bal record;
  v_total_cost integer;
  v_coins_before integer;
  v_coins_after integer;
  v_total_after integer;
  v_spent_after integer;
  v_avail_after integer;
begin
  if p_user_id is null then
    raise exception 'User ID is required' using errcode = '22023';
  end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 10 then
    raise exception 'Quantity must be between 1 and 10 boosts' using errcode = '22023';
  end if;
  if p_coin_cost_per_boost is null or p_coin_cost_per_boost <= 0 then
    raise exception 'Invalid coin price' using errcode = '22023';
  end if;

  if p_idempotency_key is not null and length(trim(p_idempotency_key)) > 0 then
    select * into v_existing_tx
    from public.boost_transactions
    where idempotency_key = trim(p_idempotency_key)
    limit 1;

    if found then
      select coins into v_coins_after from public.profiles where id = p_user_id;
      return query
      select
        v_existing_tx.balance_total_after,
        v_existing_tx.balance_spent_after,
        v_existing_tx.balance_available_after,
        coalesce(v_coins_after, 0),
        true;
      return;
    end if;
  end if;

  perform set_config('app.economy_bypass', 'on', true);

  select id, coins into v_prof
  from public.profiles
  where id = p_user_id
  for update;

  if not found then
    raise exception 'Profile not found' using errcode = 'P0002';
  end if;

  v_total_cost := p_quantity * p_coin_cost_per_boost;
  v_coins_before := greatest(0, coalesce(v_prof.coins, 0));

  if v_coins_before < v_total_cost then
    raise exception 'Insufficient FLICK Coins: need %, available %', v_total_cost, v_coins_before
      using errcode = 'P0001';
  end if;

  v_coins_after := v_coins_before - v_total_cost;

  update public.profiles
  set coins = v_coins_after,
      updated_at = now()
  where id = p_user_id;

  insert into public.coin_transactions (
    user_id, amount, balance_before, balance_after, tx_type, source_type, source_id, idempotency_key, metadata
  ) values (
    p_user_id,
    -v_total_cost,
    v_coins_before,
    v_coins_after,
    'shop_purchase',
    'server_boost',
    null,
    coalesce(nullif(trim(p_idempotency_key), ''), gen_random_uuid()::text),
    jsonb_build_object('quantity', p_quantity, 'cost_per_boost', p_coin_cost_per_boost)
  );

  insert into public.user_boost_balances (user_id, total_boosts, spent_boosts, lifetime_acquired)
  values (p_user_id, 0, 0, 0)
  on conflict (user_id) do nothing;

  select * into v_bal
  from public.user_boost_balances
  where user_id = p_user_id
  for update;

  v_total_after := v_bal.total_boosts + p_quantity;
  v_spent_after := v_bal.spent_boosts;
  v_avail_after := greatest(0, v_total_after - v_spent_after);

  update public.user_boost_balances
  set total_boosts = v_total_after,
      lifetime_acquired = v_bal.lifetime_acquired + p_quantity,
      updated_at = now()
  where user_id = p_user_id;

  insert into public.boost_transactions (
    user_id, conversation_id, tx_type, boost_delta,
    balance_available_after, balance_spent_after, balance_total_after,
    idempotency_key, metadata
  ) values (
    p_user_id,
    null,
    'purchase_coins',
    p_quantity,
    v_avail_after,
    v_spent_after,
    v_total_after,
    nullif(trim(p_idempotency_key), ''),
    jsonb_build_object('coins_spent', v_total_cost, 'quantity', p_quantity)
  );

  return query
  select v_total_after, v_spent_after, v_avail_after, v_coins_after, false;
end;
$$;

-- 9. Atomic Allocate Boosts To Server RPC
create or replace function public.boost_allocate_to_server(
  p_user_id uuid,
  p_conversation_id uuid,
  p_quantity integer default 1,
  p_idempotency_key text default null
)
returns table (
  server_boost_count integer,
  server_eligible_level integer,
  server_activated_level integer,
  total_boosts integer,
  spent_boosts integer,
  available_boosts integer,
  already_processed boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing_tx record;
  v_conv record;
  v_bal record;
  v_is_member boolean;
  v_is_banned boolean;
  v_avail integer;
  v_spent_after integer;
  v_avail_after integer;
  v_server_count integer;
  v_eligible integer;
begin
  if p_user_id is null or p_conversation_id is null then
    raise exception 'User and Server IDs are required' using errcode = '22023';
  end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 25 then
    raise exception 'Boost quantity must be between 1 and 25' using errcode = '22023';
  end if;

  if p_idempotency_key is not null and length(trim(p_idempotency_key)) > 0 then
    select * into v_existing_tx
    from public.boost_transactions
    where idempotency_key = trim(p_idempotency_key)
    limit 1;

    if found then
      select c.boost_count, c.boost_level, c.activated_boost_level
      into v_conv
      from public.conversations c
      where c.id = p_conversation_id;

      return query
      select
        coalesce(v_conv.boost_count, 0),
        coalesce(v_conv.boost_level, 0),
        coalesce(v_conv.activated_boost_level, 0),
        v_existing_tx.balance_total_after,
        v_existing_tx.balance_spent_after,
        v_existing_tx.balance_available_after,
        true;
      return;
    end if;
  end if;

  select exists (
    select 1 from public.conversation_members cm
    where cm.conversation_id = p_conversation_id and cm.user_id = p_user_id
  ) into v_is_member;

  if not v_is_member then
    raise exception 'You must be a member of this server to boost it' using errcode = '42501';
  end if;

  select exists (
    select 1 from public.group_bans gb
    where gb.conversation_id = p_conversation_id and gb.user_id = p_user_id
  ) into v_is_banned;

  if v_is_banned then
    raise exception 'Banned users cannot boost this server' using errcode = '42501';
  end if;

  select * into v_conv
  from public.conversations
  where id = p_conversation_id and type = 'group'
  for update;

  if not found then
    raise exception 'Server not found' using errcode = 'P0002';
  end if;

  insert into public.user_boost_balances (user_id, total_boosts, spent_boosts, lifetime_acquired)
  values (p_user_id, 0, 0, 0)
  on conflict (user_id) do nothing;

  select * into v_bal
  from public.user_boost_balances
  where user_id = p_user_id
  for update;

  v_avail := greatest(0, v_bal.total_boosts - v_bal.spent_boosts);
  if v_avail < p_quantity then
    raise exception 'Insufficient available boosts: requested %, available %', p_quantity, v_avail
      using errcode = 'P0001';
  end if;

  v_spent_after := v_bal.spent_boosts + p_quantity;
  v_avail_after := greatest(0, v_bal.total_boosts - v_spent_after);

  update public.user_boost_balances
  set spent_boosts = v_spent_after,
      updated_at = now()
  where user_id = p_user_id;

  insert into public.community_boosts (
    conversation_id, user_id, quantity, status, source
  ) values (
    p_conversation_id, p_user_id, p_quantity, 'active', 'wallet'
  );

  select coalesce(sum(cb.quantity), 0)::integer
  into v_server_count
  from public.community_boosts cb
  where cb.conversation_id = p_conversation_id
    and cb.status = 'active';

  v_eligible := public.boost_compute_eligible_level(v_server_count);

  update public.conversations
  set boost_count = v_server_count,
      boost_level = v_eligible,
      updated_at = now()
  where id = p_conversation_id;

  insert into public.boost_transactions (
    user_id, conversation_id, tx_type, boost_delta,
    balance_available_after, balance_spent_after, balance_total_after,
    level_affected, idempotency_key, metadata
  ) values (
    p_user_id,
    p_conversation_id,
    'allocate',
    -p_quantity,
    v_avail_after,
    v_spent_after,
    v_bal.total_boosts,
    v_eligible,
    nullif(trim(p_idempotency_key), ''),
    jsonb_build_object('quantity', p_quantity, 'server_boost_count', v_server_count)
  );

  return query
  select
    v_server_count,
    v_eligible,
    coalesce(v_conv.activated_boost_level, 0),
    v_bal.total_boosts,
    v_spent_after,
    v_avail_after,
    false;
end;
$$;

-- 10. Atomic Remove / Reclaim Boosts From Server RPC
create or replace function public.boost_remove_from_server(
  p_user_id uuid,
  p_conversation_id uuid,
  p_quantity integer default 1,
  p_idempotency_key text default null
)
returns table (
  server_boost_count integer,
  server_eligible_level integer,
  server_activated_level integer,
  total_boosts integer,
  spent_boosts integer,
  available_boosts integer,
  already_processed boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing_tx record;
  v_conv record;
  v_bal record;
  v_user_active integer;
  v_remaining integer;
  v_row record;
  v_take integer;
  v_spent_after integer;
  v_avail_after integer;
  v_server_count integer;
  v_eligible integer;
  v_new_activated integer;
  v_new_bitrate integer;
begin
  if p_user_id is null or p_conversation_id is null then
    raise exception 'User and Server IDs are required' using errcode = '22023';
  end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 25 then
    raise exception 'Quantity must be between 1 and 25' using errcode = '22023';
  end if;

  if p_idempotency_key is not null and length(trim(p_idempotency_key)) > 0 then
    select * into v_existing_tx
    from public.boost_transactions
    where idempotency_key = trim(p_idempotency_key)
    limit 1;

    if found then
      select c.boost_count, c.boost_level, c.activated_boost_level
      into v_conv
      from public.conversations c
      where c.id = p_conversation_id;

      return query
      select
        coalesce(v_conv.boost_count, 0),
        coalesce(v_conv.boost_level, 0),
        coalesce(v_conv.activated_boost_level, 0),
        v_existing_tx.balance_total_after,
        v_existing_tx.balance_spent_after,
        v_existing_tx.balance_available_after,
        true;
      return;
    end if;
  end if;

  select * into v_conv
  from public.conversations
  where id = p_conversation_id and type = 'group'
  for update;

  if not found then
    raise exception 'Server not found' using errcode = 'P0002';
  end if;

  select * into v_bal
  from public.user_boost_balances
  where user_id = p_user_id
  for update;

  if not found then
    raise exception 'No boost balance record found' using errcode = 'P0001';
  end if;

  select coalesce(sum(cb.quantity), 0)::integer
  into v_user_active
  from public.community_boosts cb
  where cb.conversation_id = p_conversation_id
    and cb.user_id = p_user_id
    and cb.status = 'active';

  if v_user_active < p_quantity then
    raise exception 'You only have % active boost(s) on this server', v_user_active
      using errcode = 'P0001';
  end if;

  v_remaining := p_quantity;
  for v_row in
    select id, quantity
    from public.community_boosts
    where conversation_id = p_conversation_id
      and user_id = p_user_id
      and status = 'active'
    order by created_at desc
    for update
  loop
    exit when v_remaining <= 0;
    v_take := least(v_row.quantity, v_remaining);
    if v_take >= v_row.quantity then
      update public.community_boosts
      set status = 'removed',
          removed_at = now(),
          updated_at = now()
      where id = v_row.id;
    else
      update public.community_boosts
      set quantity = v_row.quantity - v_take,
          updated_at = now()
      where id = v_row.id;
    end if;
    v_remaining := v_remaining - v_take;
  end loop;

  v_spent_after := greatest(0, v_bal.spent_boosts - p_quantity);
  v_avail_after := greatest(0, v_bal.total_boosts - v_spent_after);

  update public.user_boost_balances
  set spent_boosts = v_spent_after,
      updated_at = now()
  where user_id = p_user_id;

  select coalesce(sum(cb.quantity), 0)::integer
  into v_server_count
  from public.community_boosts cb
  where cb.conversation_id = p_conversation_id
    and cb.status = 'active';

  v_eligible := public.boost_compute_eligible_level(v_server_count);
  v_new_activated := least(coalesce(v_conv.activated_boost_level, 0), v_eligible);
  v_new_bitrate := case
    when v_new_activated >= 3 then least(384, greatest(64, coalesce(v_conv.voice_bitrate_kbps, 64)))
    when v_new_activated = 2 then least(256, greatest(64, coalesce(v_conv.voice_bitrate_kbps, 64)))
    when v_new_activated = 1 then least(128, greatest(64, coalesce(v_conv.voice_bitrate_kbps, 64)))
    else 64
  end;

  if v_new_activated < coalesce(v_conv.activated_boost_level, 0) then
    update public.boost_level_activations
    set status = 'deactivated',
        deactivated_at = now()
    where conversation_id = p_conversation_id
      and level > v_new_activated
      and status = 'active';
  end if;

  update public.conversations
  set boost_count = v_server_count,
      boost_level = v_eligible,
      activated_boost_level = v_new_activated,
      voice_bitrate_kbps = v_new_bitrate,
      hd_streaming_enabled = case when v_new_activated >= 2 then coalesce(hd_streaming_enabled, false) else false end,
      updated_at = now()
  where id = p_conversation_id;

  insert into public.boost_transactions (
    user_id, conversation_id, tx_type, boost_delta,
    balance_available_after, balance_spent_after, balance_total_after,
    level_affected, idempotency_key, metadata
  ) values (
    p_user_id,
    p_conversation_id,
    'remove',
    p_quantity,
    v_avail_after,
    v_spent_after,
    v_bal.total_boosts,
    v_new_activated,
    nullif(trim(p_idempotency_key), ''),
    jsonb_build_object('quantity', p_quantity, 'server_boost_count', v_server_count)
  );

  return query
  select
    v_server_count,
    v_eligible,
    v_new_activated,
    v_bal.total_boosts,
    v_spent_after,
    v_avail_after,
    false;
end;
$$;

-- 11. Atomic Sequential Level Activation RPC (Owner / Authorized Admin)
create or replace function public.boost_activate_server_level(
  p_user_id uuid,
  p_conversation_id uuid,
  p_target_level integer,
  p_idempotency_key text default null
)
returns table (
  activated_boost_level integer,
  eligible_level integer,
  boost_count integer,
  already_activated boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conv record;
  v_required integer;
  v_server_count integer;
  v_eligible integer;
  v_current_activated integer;
  v_bal record;
  v_avail integer := 0;
  v_spent integer := 0;
  v_total integer := 0;
begin
  if p_user_id is null or p_conversation_id is null then
    raise exception 'User and Server IDs are required' using errcode = '22023';
  end if;
  if p_target_level not in (1, 2, 3) then
    raise exception 'Boost level must be 1, 2, or 3' using errcode = '22023';
  end if;

  if not (
    public.has_group_role(p_conversation_id, p_user_id, array['owner', 'admin'])
    or exists (
      select 1 from public.conversations c
      where c.id = p_conversation_id and c.created_by = p_user_id
    )
  ) then
    raise exception 'Only the server owner or authorized admins can activate boost levels' using errcode = '42501';
  end if;

  select * into v_conv
  from public.conversations
  where id = p_conversation_id and type = 'group'
  for update;

  if not found then
    raise exception 'Server not found' using errcode = 'P0002';
  end if;

  select coalesce(sum(cb.quantity), 0)::integer
  into v_server_count
  from public.community_boosts cb
  where cb.conversation_id = p_conversation_id
    and cb.status = 'active';

  v_eligible := public.boost_compute_eligible_level(v_server_count);
  v_current_activated := coalesce(v_conv.activated_boost_level, 0);
  v_required := case when p_target_level = 1 then 2 when p_target_level = 2 then 5 else 7 end;

  if v_current_activated >= p_target_level then
    return query select v_current_activated, v_eligible, v_server_count, true;
    return;
  end if;

  if p_target_level > 1 and v_current_activated < p_target_level - 1 then
    raise exception 'You must activate Level % first.', (p_target_level - 1)
      using errcode = 'P0001';
  end if;

  if v_server_count < v_required then
    raise exception 'Level % requires % active boosts.', p_target_level, v_required
      using errcode = 'P0001';
  end if;

  insert into public.boost_level_activations (conversation_id, level, activated_by, status, activated_at, deactivated_at)
  values (p_conversation_id, p_target_level, p_user_id, 'active', now(), null)
  on conflict (conversation_id, level) do update
  set status = 'active',
      activated_by = p_user_id,
      activated_at = now(),
      deactivated_at = null;

  -- Strictly preserve server_tag_* customization while upgrading activated boost tier & audio quality
  update public.conversations
  set boost_count = v_server_count,
      boost_level = v_eligible,
      activated_boost_level = p_target_level,
      voice_bitrate_kbps = case
        when p_target_level = 3 then 384
        when p_target_level = 2 then 256
        else 128
      end,
      hd_streaming_enabled = case
        when p_target_level >= 2 then true
        else coalesce(hd_streaming_enabled, false)
      end,
      updated_at = now()
  where id = p_conversation_id;

  select * into v_bal from public.user_boost_balances where user_id = p_user_id;
  if found then
    v_total := v_bal.total_boosts;
    v_spent := v_bal.spent_boosts;
    v_avail := greatest(0, v_total - v_spent);
  end if;

  insert into public.boost_transactions (
    user_id, conversation_id, tx_type, boost_delta,
    balance_available_after, balance_spent_after, balance_total_after,
    level_affected, idempotency_key, metadata
  ) values (
    p_user_id,
    p_conversation_id,
    'level_activate',
    0,
    v_avail,
    v_spent,
    v_total,
    p_target_level,
    nullif(trim(p_idempotency_key), ''),
    jsonb_build_object('activated_level', p_target_level, 'boost_count', v_server_count)
  )
  on conflict (idempotency_key) do nothing;

  return query select p_target_level, v_eligible, v_server_count, false;
end;
$$;

-- 12. Triggers & Updated-at Maintenance
drop trigger if exists trg_community_boosts_updated_at on public.community_boosts;
create trigger trg_community_boosts_updated_at
  before update on public.community_boosts
  for each row execute function public.set_updated_at();

drop trigger if exists trg_user_boost_balances_updated_at on public.user_boost_balances;
create trigger trg_user_boost_balances_updated_at
  before update on public.user_boost_balances
  for each row execute function public.set_updated_at();

-- 13. Row Level Security Policies (get_my_profile_id(), never auth.uid() directly)
alter table public.community_boosts enable row level security;
alter table public.user_boost_balances enable row level security;
alter table public.boost_transactions enable row level security;
alter table public.boost_level_activations enable row level security;
alter table public.community_soundboard enable row level security;

drop policy if exists "community_boosts_select_member" on public.community_boosts;
create policy "community_boosts_select_member"
  on public.community_boosts for select to authenticated
  using (
    public.is_conversation_member(conversation_id, public.get_my_profile_id())
    or user_id = public.get_my_profile_id()
  );

drop policy if exists "user_boost_balances_select_own" on public.user_boost_balances;
create policy "user_boost_balances_select_own"
  on public.user_boost_balances for select to authenticated
  using (user_id = public.get_my_profile_id());

drop policy if exists "boost_transactions_select_own_or_server_mod" on public.boost_transactions;
create policy "boost_transactions_select_own_or_server_mod"
  on public.boost_transactions for select to authenticated
  using (
    user_id = public.get_my_profile_id()
    or (
      conversation_id is not null
      and public.has_group_role(conversation_id, public.get_my_profile_id(), array['owner', 'admin'])
    )
  );

drop policy if exists "boost_level_activations_select_member" on public.boost_level_activations;
create policy "boost_level_activations_select_member"
  on public.boost_level_activations for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

drop policy if exists "community_soundboard_select_member" on public.community_soundboard;
create policy "community_soundboard_select_member"
  on public.community_soundboard for select to authenticated
  using (public.is_conversation_member(conversation_id, public.get_my_profile_id()));

-- 14. Least-Privilege Grants & Realtime Publication
revoke all on public.user_boost_balances from public, anon;
revoke all on public.boost_transactions from public, anon;
revoke all on public.boost_level_activations from public, anon;
revoke all on public.community_soundboard from public, anon;

grant select on public.community_boosts to authenticated;
grant select on public.user_boost_balances to authenticated;
grant select on public.boost_transactions to authenticated;
grant select on public.boost_level_activations to authenticated;
grant select on public.community_soundboard to authenticated;

revoke execute on function public.boost_acquire_with_coins(uuid, integer, integer, text) from public, anon, authenticated;
revoke execute on function public.boost_allocate_to_server(uuid, uuid, integer, text) from public, anon, authenticated;
revoke execute on function public.boost_remove_from_server(uuid, uuid, integer, text) from public, anon, authenticated;
revoke execute on function public.boost_activate_server_level(uuid, uuid, integer, text) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update, delete on
      public.community_boosts,
      public.user_boost_balances,
      public.boost_transactions,
      public.boost_level_activations,
      public.community_soundboard
    to service_role;

    grant execute on function public.boost_acquire_with_coins(uuid, integer, integer, text) to service_role;
    grant execute on function public.boost_allocate_to_server(uuid, uuid, integer, text) to service_role;
    grant execute on function public.boost_remove_from_server(uuid, uuid, integer, text) to service_role;
    grant execute on function public.boost_activate_server_level(uuid, uuid, integer, text) to service_role;
  end if;
end $$;

do $$
declare
  v_table text;
  v_tables text[] := array[
    'public.community_boosts',
    'public.user_boost_balances',
    'public.boost_level_activations',
    'public.community_soundboard'
  ];
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach v_table in array v_tables loop
      begin
        execute format('alter publication supabase_realtime add table %s', v_table);
      exception when duplicate_object then
        null;
      end;
    end loop;
  end if;
end $$;

notify pgrst, 'reload schema';
