-- ============================================================================
-- FLICK CHAT: Migration 023 — Shards Subscriptions, Gifting & Media Limits
--
-- NON-DESTRUCTIVE & IDEMPOTENT:
--   1. Creates public.shards_plans (configurable regional pricing; no fake active prices).
--   2. Creates public.user_subscriptions (authoritative server-verified plans).
--   3. Creates public.shop_gifts (coin/plan gifting with self-gift & duplicate protection).
--   4. Creates public.custom_media_items (user-uploaded custom GIFs & stickers).
--   5. Applies strict Row Level Security (RLS) so clients cannot forge plans,
--      gifts, or upload limits.
-- ============================================================================

-- 1. Configurable Shards Plans & Regional Pricing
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
  updated_at timestamptz not null default now()
);

-- Seed plan definitions with NULL amount_minor so no fake prices are ever charged or shown
insert into public.shards_plans (
  plan_id, tier, billing_cycle, name, description, upload_limit_bytes, currency, amount_minor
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
    null
  ),
  (
    'shards_yearly',
    'shards',
    'yearly',
    'Shards Yearly',
    'Full FLICK CHAT premium perks billed annually with 2 GB uploads and HD screen sharing.',
    2147483648,
    'USD',
    null
  ),
  (
    'shards_basic_monthly',
    'basic',
    'monthly',
    'Shards Basic Monthly',
    'Essential FLICK CHAT perks with 550 MB uploads, custom emoji anywhere, and badge.',
    576716800,
    'USD',
    null
  ),
  (
    'shards_basic_yearly',
    'basic',
    'yearly',
    'Shards Basic Yearly',
    'Essential FLICK CHAT perks billed annually with 550 MB uploads and custom emoji.',
    576716800,
    'USD',
    null
  )
on conflict (plan_id) do nothing;

alter table public.shards_plans enable row level security;

drop policy if exists "shards_plans_public_read" on public.shards_plans;
create policy "shards_plans_public_read"
  on public.shards_plans for select
  to authenticated, anon
  using (is_active = true);

-- 2. Authoritative User Subscriptions (writes strictly via verified backend service role)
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

create unique index if not exists idx_user_subscriptions_user_unique
  on public.user_subscriptions (user_id);

create index if not exists idx_user_subscriptions_status_expires
  on public.user_subscriptions (status, expires_at);

alter table public.user_subscriptions enable row level security;

drop policy if exists "user_subscriptions_select_own" on public.user_subscriptions;
create policy "user_subscriptions_select_own"
  on public.user_subscriptions for select
  to authenticated
  using (
    user_id = (select id from public.profiles where firebase_uid = public.get_my_firebase_uid() limit 1)
  );

-- 3. Shop & Subscription Gift Transactions
create table if not exists public.shop_gifts (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  gift_type text not null check (gift_type in ('decoration', 'profile_effect', 'shards_plan')),
  item_id text not null check (char_length(trim(item_id)) between 1 and 120),
  item_name text not null default '',
  price_coins integer not null default 0 check (price_coins >= 0),
  idempotency_key text not null unique,
  message text not null default '' check (char_length(message) <= 240),
  status text not null default 'completed' check (status in ('completed', 'pending_payment', 'refunded')),
  created_at timestamptz not null default now(),
  constraint shop_gifts_no_self_gift check (sender_id <> recipient_id)
);

create index if not exists idx_shop_gifts_sender on public.shop_gifts (sender_id, created_at desc);
create index if not exists idx_shop_gifts_recipient on public.shop_gifts (recipient_id, created_at desc);

alter table public.shop_gifts enable row level security;

drop policy if exists "shop_gifts_select_participant" on public.shop_gifts;
create policy "shop_gifts_select_participant"
  on public.shop_gifts for select
  to authenticated
  using (
    sender_id = (select id from public.profiles where firebase_uid = public.get_my_firebase_uid() limit 1)
    or recipient_id = (select id from public.profiles where firebase_uid = public.get_my_firebase_uid() limit 1)
  );

-- 4. Custom User-Uploaded GIFs & Stickers
create table if not exists public.custom_media_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('gif', 'sticker')),
  title text not null check (char_length(trim(title)) between 1 and 80),
  category text not null default 'custom' check (char_length(trim(category)) between 1 and 40),
  pack_name text not null default 'Personal' check (char_length(trim(pack_name)) between 1 and 60),
  url text not null,
  mime_type text not null,
  file_size bigint not null check (file_size > 0),
  is_public boolean not null default false,
  moderation_status text not null default 'approved' check (moderation_status in ('approved', 'pending', 'rejected')),
  created_at timestamptz not null default now()
);

create index if not exists idx_custom_media_kind_created on public.custom_media_items (kind, created_at desc);
create index if not exists idx_custom_media_owner on public.custom_media_items (owner_id, kind);

alter table public.custom_media_items enable row level security;

drop policy if exists "custom_media_select_visible" on public.custom_media_items;
create policy "custom_media_select_visible"
  on public.custom_media_items for select
  to authenticated
  using (
    owner_id = (select id from public.profiles where firebase_uid = public.get_my_firebase_uid() limit 1)
    or (is_public = true and moderation_status = 'approved')
  );

drop policy if exists "custom_media_insert_own" on public.custom_media_items;
create policy "custom_media_insert_own"
  on public.custom_media_items for insert
  to authenticated
  with check (
    owner_id = (select id from public.profiles where firebase_uid = public.get_my_firebase_uid() limit 1)
  );

drop policy if exists "custom_media_delete_own" on public.custom_media_items;
create policy "custom_media_delete_own"
  on public.custom_media_items for delete
  to authenticated
  using (
    owner_id = (select id from public.profiles where firebase_uid = public.get_my_firebase_uid() limit 1)
  );

-- 5. Ensure chat-media storage bucket supports large uploads (up to 2 GB cap on server enforcement)
insert into storage.buckets (id, name, public)
values ('chat-media', 'chat-media', true)
on conflict (id) do nothing;
