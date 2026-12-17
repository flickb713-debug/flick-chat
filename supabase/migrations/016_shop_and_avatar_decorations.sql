-- ============================================================================
-- FLICK CHAT: Migration 016 — Premium Shop, Coin Balance & Avatar Decorations
--
-- NON-DESTRUCTIVE & IDEMPOTENT:
--   1. Adds coin balance (`coins`), `shards`, `equipped_decoration_id`, and
--      `last_coin_claim_at` to `public.profiles` with non-negative checks.
--   2. Creates `public.avatar_decorations` catalog and seeds 10 decorations,
--      featuring `inferno_eternal_fire` ("INFERNO — Eternal Fire Aura").
--   3. Creates `public.user_decorations` inventory with unique ownership index.
--   4. Protects `coins`, `shards`, and `equipped_decoration_id` against direct
--      client tampering via trigger, forcing atomic RPCs / verified backend.
--   5. Provides atomic `purchase_avatar_decoration`, `equip_avatar_decoration`,
--      and `claim_daily_coins` SECURITY DEFINER RPCs.
--   6. Exposes `equipped_decoration_id` on `public.profiles_public`.
-- ============================================================================

-- 1. Extend public.profiles with economy & equipped decoration columns
alter table public.profiles add column if not exists coins integer not null default 1000;
alter table public.profiles add column if not exists shards integer not null default 0;
alter table public.profiles add column if not exists equipped_decoration_id text;
alter table public.profiles add column if not exists last_coin_claim_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_coins_non_negative'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_coins_non_negative check (coins >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_shards_non_negative'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_shards_non_negative check (shards >= 0);
  end if;
end $$;

-- 2. Avatar Decorations Catalog Table
create table if not exists public.avatar_decorations (
  id text primary key,
  name text not null check (char_length(trim(name)) between 2 and 80),
  description text not null default '' check (char_length(description) <= 400),
  category text not null default 'Avatar Decoration',
  price_coins integer not null check (price_coins >= 0),
  rarity text not null default 'epic' check (rarity in ('common', 'rare', 'epic', 'legendary', 'mythic')),
  is_trending boolean not null default false,
  is_available boolean not null default true,
  sort_order integer not null default 0,
  accent_color text not null default '#DC2626',
  created_at timestamptz not null default now()
);

-- Seed Shop Avatar Decorations (idempotent upsert)
insert into public.avatar_decorations (
  id, name, description, category, price_coins, rarity, is_trending, is_available, sort_order, accent_color
)
values
  (
    'inferno_eternal_fire',
    'INFERNO — Eternal Fire Aura',
    'Living dark-crimson plasma flames, rising sparks, and a pulsing ember sigil forged around your avatar.',
    'Avatar Decoration',
    500,
    'mythic',
    true,
    true,
    1,
    '#EF4444'
  ),
  (
    'crimson_vortex',
    'CRIMSON VORTEX — Bloodline Orbit',
    'Twin counter-rotating scarlet energy arcs with high-velocity orbital sparks.',
    'Avatar Decoration',
    350,
    'legendary',
    true,
    true,
    2,
    '#DC2626'
  ),
  (
    'void_eclipse',
    'VOID ECLIPSE — Obsidian Corona',
    'A total black-star eclipse rimmed with searing white-red corona flares.',
    'Avatar Decoration',
    400,
    'legendary',
    true,
    true,
    3,
    '#B91C1C'
  ),
  (
    'cyber_neon_halo',
    'REDLINE PROTOCOL — Cyber Halo',
    'Tactical segmented HUD targeting rings with sweeping crimson telemetry blips.',
    'Avatar Decoration',
    300,
    'epic',
    true,
    true,
    4,
    '#F87171'
  ),
  (
    'blood_moon_sigil',
    'BLOOD MOON — Lunar Crest',
    'Mystic crimson crescent phases drifting through a dark obsidian halo.',
    'Avatar Decoration',
    450,
    'legendary',
    false,
    true,
    5,
    '#DC2626'
  ),
  (
    'obsidian_viper',
    'OBSIDIAN VIPER — Fang Circuit',
    'Sharp armored crimson blades locking cleanly around your profile ring.',
    'Avatar Decoration',
    350,
    'epic',
    false,
    true,
    6,
    '#EF4444'
  ),
  (
    'solar_overdrive',
    'SOLAR OVERDRIVE — Core Flare',
    'Superheated ember prominences pulsing outward in rhythmic shockwaves.',
    'Avatar Decoration',
    420,
    'legendary',
    false,
    true,
    7,
    '#F97316'
  ),
  (
    'phantom_specter',
    'PHANTOM SPECTER — Ash Drift',
    'Ethereal shadow wisps and glowing ruby motes swirling through the dark.',
    'Avatar Decoration',
    280,
    'rare',
    false,
    true,
    8,
    '#E11D48'
  ),
  (
    'royal_ember_crown',
    'SOVEREIGN EMBER — Apex Crown',
    'Regal twin-horned crimson crest crowned above a furnace-forged ring.',
    'Avatar Decoration',
    650,
    'mythic',
    false,
    true,
    9,
    '#DC2626'
  ),
  (
    'frost_crimson_shard',
    'CRYO RUBY — Prism Shard',
    'Crystalline obsidian facets refracting sharp scarlet light around your avatar.',
    'Avatar Decoration',
    320,
    'epic',
    false,
    true,
    10,
    '#FB7185'
  )
on conflict (id) do update set
  name = excluded.name,
  description = excluded.description,
  category = excluded.category,
  price_coins = excluded.price_coins,
  rarity = excluded.rarity,
  is_trending = excluded.is_trending,
  is_available = excluded.is_available,
  sort_order = excluded.sort_order,
  accent_color = excluded.accent_color;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_equipped_decoration_fkey'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_equipped_decoration_fkey
      foreign key (equipped_decoration_id)
      references public.avatar_decorations(id)
      on delete set null;
  end if;
end $$;

-- 3. User Decorations Inventory Table (prevents duplicate purchases)
create table if not exists public.user_decorations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  decoration_id text not null references public.avatar_decorations(id) on delete cascade,
  purchase_price integer not null check (purchase_price >= 0),
  purchased_at timestamptz not null default now(),
  unique (user_id, decoration_id)
);

create index if not exists idx_user_decorations_user_purchased
  on public.user_decorations (user_id, purchased_at desc);

-- 4. Enable RLS & Configure Least-Privilege Policies
alter table public.avatar_decorations enable row level security;
alter table public.user_decorations enable row level security;

drop policy if exists "avatar_decorations_select_authenticated" on public.avatar_decorations;
create policy "avatar_decorations_select_authenticated"
  on public.avatar_decorations for select to authenticated
  using (true);

drop policy if exists "user_decorations_select_own" on public.user_decorations;
create policy "user_decorations_select_own"
  on public.user_decorations for select to authenticated
  using (user_id = public.get_my_profile_id());

grant select on public.avatar_decorations to authenticated;
grant select on public.user_decorations to authenticated;

-- 5. Protect Profile Economy Columns Against Direct Client Tampering
create or replace function public.protect_profile_economy_fields()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  bypass text := current_setting('app.economy_bypass', true);
  jwt_role text := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    case
      when left(ltrim(coalesce(current_setting('request.jwt.claims', true), '')), 1) = '{'
        then current_setting('request.jwt.claims', true)::jsonb ->> 'role'
      else ''
    end,
    ''
  );
begin
  if bypass = 'on'
    or jwt_role = 'service_role'
    or current_user in ('postgres', 'supabase_admin', 'service_role')
  then
    return new;
  end if;

  if new.coins is distinct from old.coins
    or new.shards is distinct from old.shards
    or new.last_coin_claim_at is distinct from old.last_coin_claim_at
  then
    raise exception 'Permission denied: coin and shard balances can only be modified by server shop transactions'
      using errcode = '42501';
  end if;

  if new.equipped_decoration_id is distinct from old.equipped_decoration_id
    and new.equipped_decoration_id is not null
  then
    if not exists (
      select 1 from public.user_decorations ud
      where ud.user_id = new.id
        and ud.decoration_id = new.equipped_decoration_id
    ) then
      raise exception 'Permission denied: you must own an avatar decoration before equipping it'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_profile_economy_fields on public.profiles;
create trigger trg_protect_profile_economy_fields
  before update on public.profiles
  for each row execute function public.protect_profile_economy_fields();

-- 6. Atomic Purchase, Equip & Daily Coins RPCs
create or replace function public.purchase_avatar_decoration(p_decoration_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := public.get_my_profile_id();
  v_coins integer;
  v_price integer;
  v_available boolean;
  v_name text;
  v_purchased_at timestamptz := now();
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_decoration_id is null or trim(p_decoration_id) = '' then
    raise exception 'Decoration ID is required' using errcode = '22023';
  end if;

  select ad.price_coins, ad.is_available, ad.name
  into v_price, v_available, v_name
  from public.avatar_decorations ad
  where ad.id = trim(p_decoration_id);

  if not found then
    raise exception 'Decoration not found' using errcode = 'P0002';
  end if;

  if not v_available then
    raise exception 'This decoration is not currently available for purchase' using errcode = 'P0001';
  end if;

  -- Lock profile row to guarantee atomic balance check & deduction
  select p.coins into v_coins
  from public.profiles p
  where p.id = v_user_id
  for update;

  if not found then
    raise exception 'Profile not found' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from public.user_decorations ud
    where ud.user_id = v_user_id and ud.decoration_id = trim(p_decoration_id)
  ) then
    raise exception 'You already own this avatar decoration' using errcode = '23505';
  end if;

  if coalesce(v_coins, 0) < v_price then
    raise exception 'Insufficient coins. Need % coins, current balance is %', v_price, coalesce(v_coins, 0)
      using errcode = 'P0001';
  end if;

  perform set_config('app.economy_bypass', 'on', true);

  update public.profiles
  set coins = coins - v_price,
      updated_at = now()
  where id = v_user_id
    and coins >= v_price
  returning coins into v_coins;

  if not found then
    raise exception 'Insufficient coins for purchase' using errcode = 'P0001';
  end if;

  insert into public.user_decorations (user_id, decoration_id, purchase_price, purchased_at)
  values (v_user_id, trim(p_decoration_id), v_price, v_purchased_at);

  return jsonb_build_object(
    'decoration_id', trim(p_decoration_id),
    'name', v_name,
    'purchase_price', v_price,
    'coins', v_coins,
    'purchased_at', v_purchased_at
  );
end;
$$;

create or replace function public.equip_avatar_decoration(p_decoration_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := public.get_my_profile_id();
  v_clean_id text := nullif(trim(coalesce(p_decoration_id, '')), '');
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if v_clean_id is not null then
    if not exists (
      select 1 from public.user_decorations ud
      where ud.user_id = v_user_id and ud.decoration_id = v_clean_id
    ) then
      raise exception 'You do not own this avatar decoration' using errcode = '42501';
    end if;
  end if;

  perform set_config('app.economy_bypass', 'on', true);

  update public.profiles
  set equipped_decoration_id = v_clean_id,
      updated_at = now()
  where id = v_user_id;

  return jsonb_build_object(
    'equipped_decoration_id', v_clean_id
  );
end;
$$;

create or replace function public.claim_daily_coins()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := public.get_my_profile_id();
  v_coins integer;
  v_last_claim timestamptz;
  v_reward integer := 250;
  v_now timestamptz := now();
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select p.coins, p.last_coin_claim_at
  into v_coins, v_last_claim
  from public.profiles p
  where p.id = v_user_id
  for update;

  if not found then
    raise exception 'Profile not found' using errcode = 'P0002';
  end if;

  if v_last_claim is not null and v_last_claim > (v_now - interval '12 hours') then
    raise exception 'Daily coin bonus already claimed. Next claim available at %',
      to_char((v_last_claim + interval '12 hours') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
      using errcode = 'P0001';
  end if;

  perform set_config('app.economy_bypass', 'on', true);

  update public.profiles
  set coins = coalesce(coins, 0) + v_reward,
      last_coin_claim_at = v_now,
      updated_at = now()
  where id = v_user_id
  returning coins into v_coins;

  return jsonb_build_object(
    'coins', v_coins,
    'added', v_reward,
    'last_coin_claim_at', v_now,
    'next_claim_at', v_now + interval '12 hours'
  );
end;
$$;

revoke execute on function public.purchase_avatar_decoration(text) from public, anon;
grant execute on function public.purchase_avatar_decoration(text) to authenticated;

revoke execute on function public.equip_avatar_decoration(text) from public, anon;
grant execute on function public.equip_avatar_decoration(text) to authenticated;

revoke execute on function public.claim_daily_coins() from public, anon;
grant execute on function public.claim_daily_coins() to authenticated;

-- 7. Update public.profiles_public view to expose equipped_decoration_id everywhere
drop view if exists public.profiles_public;
create view public.profiles_public with (security_barrier = true) as
select
  p.id,
  coalesce(nullif(trim(p.username), ''), nullif(trim(p.notification_prefs->>'username'), '')) as username,
  p.display_name,
  p.avatar_url,
  p.banner_url,
  case
    when p.id = public.get_my_profile_id()
      or p.privacy_profile = 'public'
      or (p.privacy_profile = 'friends' and public.are_friends(public.get_my_profile_id(), p.id))
      then p.bio
    else ''
  end as bio,
  p.gender,
  case
    when p.show_online_status or p.id = public.get_my_profile_id() then p.status
    else 'offline'
  end as status,
  case
    when p.id = public.get_my_profile_id()
      or p.privacy_profile = 'public'
      or (p.privacy_profile = 'friends' and public.are_friends(public.get_my_profile_id(), p.id))
      then p.favorite_games
    else '{}'::text[]
  end as favorite_games,
  p.privacy_profile,
  p.show_online_status,
  case
    when p.show_online_status or p.id = public.get_my_profile_id() then p.last_seen_at
    else p.created_at
  end as last_seen_at,
  p.created_at,
  p.updated_at,
  p.equipped_decoration_id
from public.profiles p
where public.get_my_profile_id() is not null
  and (
    p.id = public.get_my_profile_id()
    or (
      not exists (
        select 1 from public.friendships bf
        where bf.status = 'blocked'
          and (
            (bf.requester_id = public.get_my_profile_id() and bf.addressee_id = p.id)
            or (bf.requester_id = p.id and bf.addressee_id = public.get_my_profile_id())
          )
      )
      and (
        p.privacy_profile in ('public', 'friends')
        or exists (
          select 1
          from public.conversation_members cm_me
          join public.conversation_members cm_them
            on cm_them.conversation_id = cm_me.conversation_id
          where cm_me.user_id = public.get_my_profile_id()
            and cm_them.user_id = p.id
        )
      )
    )
  );

revoke all on public.profiles_public from public, anon;
grant select on public.profiles_public to authenticated;

notify pgrst, 'reload schema';
