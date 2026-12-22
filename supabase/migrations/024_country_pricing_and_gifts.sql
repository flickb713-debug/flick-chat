-- ============================================================================
-- FLICK CHAT: Migration 024 — Country Selection, Regional Shards Pricing &
-- Separate Subscription Gifts vs Coin Shop Gifts
--
-- NON-DESTRUCTIVE & IDEMPOTENT:
--   1. Adds `country` and `country_code` columns to public.profiles.
--   2. Creates public.country_shards_pricing for admin-configurable local prices
--      and seeds exact Pakistan (PKR) and India (INR) Shards pricing.
--   3. Extends public.shop_gifts with payment separation & replay protection.
--   4. Creates public.subscription_gifts for verified payment-provider Shards gifts.
--   5. Enforces strict RLS so clients cannot forge prices, balances, or gifts.
-- ============================================================================

-- 1. Profile Country Fields (preserves all existing rows & IDs)
alter table public.profiles
  add column if not exists country text;

alter table public.profiles
  add column if not exists country_code text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_country_code_iso2_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_country_code_iso2_check
      check (country_code is null or country_code ~ '^[A-Z]{2}$');
  end if;
end $$;

create index if not exists idx_profiles_country_code
  on public.profiles (country_code)
  where country_code is not null;

-- 2. Configurable Country-Based Shards Pricing Table
create table if not exists public.country_shards_pricing (
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  plan_id text not null references public.shards_plans(plan_id) on delete cascade,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  amount_minor integer not null check (amount_minor > 0),
  provider_price_id text,
  is_active boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (country_code, plan_id)
);

create index if not exists idx_country_shards_pricing_active
  on public.country_shards_pricing (country_code, is_active);

alter table public.country_shards_pricing enable row level security;

drop policy if exists "country_shards_pricing_public_read" on public.country_shards_pricing;
create policy "country_shards_pricing_public_read"
  on public.country_shards_pricing for select
  to authenticated, anon
  using (is_active = true);

-- Seed exact configured pricing for Pakistan (PKR) and India (INR)
-- Amounts are stored in minor units (100 paisa/paise = 1 PKR/INR):
--   PKR 1,200 = 120000 | PKR 14,400 = 1440000 (12x monthly)
--   PKR 599   = 59900  | PKR 7,188  = 718800  (12x monthly)
--   INR 1,200 = 120000 | INR 14,400 = 1440000 (12x monthly)
--   INR 599   = 59900  | INR 7,188  = 718800  (12x monthly)
insert into public.country_shards_pricing (
  country_code, plan_id, currency, amount_minor, is_active
)
values
  ('PK', 'shards_monthly',       'PKR', 120000,  true),
  ('PK', 'shards_yearly',        'PKR', 1440000, true),
  ('PK', 'shards_basic_monthly', 'PKR', 59900,   true),
  ('PK', 'shards_basic_yearly',  'PKR', 718800,  true),
  ('IN', 'shards_monthly',       'INR', 120000,  true),
  ('IN', 'shards_yearly',        'INR', 1440000, true),
  ('IN', 'shards_basic_monthly', 'INR', 59900,   true),
  ('IN', 'shards_basic_yearly',  'INR', 718800,  true)
on conflict (country_code, plan_id) do nothing;

-- 3. Extend shop_gifts with explicit payment metadata & replay protection
alter table public.shop_gifts
  add column if not exists payment_method text not null default 'coins';

alter table public.shop_gifts
  add column if not exists currency text;

alter table public.shop_gifts
  add column if not exists amount_minor integer;

alter table public.shop_gifts
  add column if not exists country_code text;

alter table public.shop_gifts
  add column if not exists provider_payment_id text;

alter table public.shop_gifts
  add column if not exists duration_days integer;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'shop_gifts_payment_method_check'
      and conrelid = 'public.shop_gifts'::regclass
  ) then
    alter table public.shop_gifts
      add constraint shop_gifts_payment_method_check
      check (payment_method in ('coins', 'payment_provider'));
  end if;
end $$;

create unique index if not exists idx_shop_gifts_provider_payment_unique
  on public.shop_gifts (provider_payment_id)
  where provider_payment_id is not null;

-- 4. Dedicated Subscription Gifts Table (verified payment provider only; never coins)
create table if not exists public.subscription_gifts (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  plan_id text not null references public.shards_plans(plan_id),
  duration_days integer not null check (duration_days > 0),
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  amount_minor integer not null check (amount_minor > 0),
  message text not null default '' check (char_length(message) <= 240),
  provider text not null default 'unconfigured',
  provider_payment_id text,
  idempotency_key text not null unique,
  status text not null default 'pending_payment' check (
    status in ('pending_payment', 'completed', 'failed', 'refunded', 'cancelled')
  ),
  activated_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint subscription_gifts_no_self_gift check (sender_id <> recipient_id)
);

create unique index if not exists idx_subscription_gifts_provider_payment_unique
  on public.subscription_gifts (provider_payment_id)
  where provider_payment_id is not null;

create index if not exists idx_subscription_gifts_sender
  on public.subscription_gifts (sender_id, created_at desc);

create index if not exists idx_subscription_gifts_recipient
  on public.subscription_gifts (recipient_id, created_at desc);

alter table public.subscription_gifts enable row level security;

drop policy if exists "subscription_gifts_select_participant" on public.subscription_gifts;
create policy "subscription_gifts_select_participant"
  on public.subscription_gifts for select
  to authenticated
  using (
    sender_id = (select id from public.profiles where firebase_uid = public.get_my_firebase_uid() limit 1)
    or recipient_id = (select id from public.profiles where firebase_uid = public.get_my_firebase_uid() limit 1)
  );
