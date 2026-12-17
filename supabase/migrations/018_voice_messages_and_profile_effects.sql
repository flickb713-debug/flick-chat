-- ============================================================================
-- FLICK CHAT: Migration 018 — Voice Messages Metadata/Storage & Profile Effects Shop
--
-- NON-DESTRUCTIVE & IDEMPOTENT:
--   1. Adds `waveform_peaks` jsonb column on `public.messages` for interactive
--      voice message waveforms.
--   2. Expands private `voice-messages` bucket MIME allowlist for Android WebView
--      and native AAC/M4A recordings while ensuring member-scoped delete/upload RLS
--      via `public.get_my_profile_id()` (Firebase Third-Party Auth compliant).
--   3. Adds `equipped_profile_effect_id` to `public.profiles`, creates
--      `public.profile_effects` (seeded strictly with the 3 exclusive effects),
--      creates `public.user_profile_effects`, updates economy protection trigger,
--      adds atomic purchase/equip RPCs, and exposes `equipped_profile_effect_id`
--      in `public.profiles_public`.
-- ============================================================================

-- 1. Voice Message Waveform Metadata
alter table public.messages
  add column if not exists waveform_peaks jsonb;

-- 2. Extend private voice-messages storage bucket MIME types cleanly
update storage.buckets
set
  public = false,
  file_size_limit = 15728640,
  allowed_mime_types = array[
    'audio/webm',
    'audio/mp4',
    'audio/m4a',
    'audio/x-m4a',
    'audio/aac',
    'audio/ogg',
    'audio/mpeg',
    'audio/wav',
    'audio/3gpp'
  ]
where id = 'voice-messages';

drop policy if exists "voice_messages_member_delete" on storage.objects;
create policy "voice_messages_member_delete"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'voice-messages'
    and exists (
      select 1
      from public.conversation_members cm
      where cm.conversation_id::text = (storage.foldername(name))[1]
        and cm.user_id = public.get_my_profile_id()
    )
  );

-- 3. Profile Effects Schema & Catalog
alter table public.profiles
  add column if not exists equipped_profile_effect_id text;

create table if not exists public.profile_effects (
  id text primary key,
  name text not null check (char_length(trim(name)) between 2 and 80),
  description text not null default '' check (char_length(description) <= 400),
  category text not null default 'Profile Effect',
  price_coins integer not null check (price_coins >= 0),
  rarity text not null default 'legendary' check (rarity in ('common', 'rare', 'epic', 'legendary', 'mythic')),
  badge text,
  accent_color text not null default '#DC2626',
  preview_key text not null,
  is_available boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

insert into public.profile_effects (
  id, name, description, category, price_coins, rarity, badge, accent_color, preview_key, is_available, sort_order
)
values
  (
    '1481391006199971951',
    'SPIDER-MAN',
    'Official Discord Spider-Man profile effect (ID: 1481391006199971951) featuring full-screen edge-to-edge looping animation, kinetic web lattices, and vibrant heroic red/blue aura particles.',
    'Profile Effect',
    750,
    'mythic',
    'Discord Effect',
    '#EF4444',
    '1481391006199971951',
    true,
    1
  )
on conflict (id) do update set
  name = excluded.name,
  description = excluded.description,
  category = excluded.category,
  price_coins = excluded.price_coins,
  rarity = excluded.rarity,
  badge = excluded.badge,
  accent_color = excluded.accent_color,
  preview_key = excluded.preview_key,
  is_available = excluded.is_available,
  sort_order = excluded.sort_order;

delete from public.profile_effects
where id not in ('1481391006199971951');

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_equipped_profile_effect_fkey'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_equipped_profile_effect_fkey
      foreign key (equipped_profile_effect_id)
      references public.profile_effects(id)
      on delete set null;
  end if;
end $$;

create table if not exists public.user_profile_effects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  effect_id text not null references public.profile_effects(id) on delete cascade,
  purchase_price integer not null check (purchase_price >= 0),
  purchased_at timestamptz not null default now(),
  unique (user_id, effect_id)
);

create index if not exists idx_user_profile_effects_user_purchased
  on public.user_profile_effects (user_id, purchased_at desc);

alter table public.profile_effects enable row level security;
alter table public.user_profile_effects enable row level security;

drop policy if exists "profile_effects_select_authenticated" on public.profile_effects;
create policy "profile_effects_select_authenticated"
  on public.profile_effects for select to authenticated
  using (true);

drop policy if exists "user_profile_effects_select_own" on public.user_profile_effects;
create policy "user_profile_effects_select_own"
  on public.user_profile_effects for select to authenticated
  using (user_id = public.get_my_profile_id());

grant select on public.profile_effects to authenticated;
grant select on public.user_profile_effects to authenticated;

-- 4. Update economy field protection trigger to cover equipped_profile_effect_id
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

  if new.equipped_profile_effect_id is distinct from old.equipped_profile_effect_id
    and new.equipped_profile_effect_id is not null
  then
    if not exists (
      select 1 from public.user_profile_effects upe
      where upe.user_id = new.id
        and upe.effect_id = new.equipped_profile_effect_id
    ) then
      raise exception 'Permission denied: you must own a profile effect before equipping it'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

-- 5. Atomic Purchase & Equip Profile Effect RPCs
create or replace function public.purchase_profile_effect(p_effect_id text)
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

  if p_effect_id is null or trim(p_effect_id) = '' then
    raise exception 'Effect ID is required' using errcode = '22023';
  end if;

  select pe.price_coins, pe.is_available, pe.name
  into v_price, v_available, v_name
  from public.profile_effects pe
  where pe.id = trim(p_effect_id);

  if not found then
    raise exception 'Profile effect not found' using errcode = 'P0002';
  end if;

  if not v_available then
    raise exception 'This profile effect is not currently available' using errcode = 'P0001';
  end if;

  select p.coins into v_coins
  from public.profiles p
  where p.id = v_user_id
  for update;

  if not found then
    raise exception 'Profile not found' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from public.user_profile_effects upe
    where upe.user_id = v_user_id and upe.effect_id = trim(p_effect_id)
  ) then
    raise exception 'You already own this profile effect' using errcode = '23505';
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

  insert into public.user_profile_effects (user_id, effect_id, purchase_price, purchased_at)
  values (v_user_id, trim(p_effect_id), v_price, v_purchased_at);

  return jsonb_build_object(
    'effect_id', trim(p_effect_id),
    'name', v_name,
    'purchase_price', v_price,
    'coins', v_coins,
    'purchased_at', v_purchased_at
  );
end;
$$;

create or replace function public.equip_profile_effect(p_effect_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := public.get_my_profile_id();
  v_clean_id text := nullif(trim(coalesce(p_effect_id, '')), '');
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if v_clean_id is not null then
    if not exists (
      select 1 from public.user_profile_effects upe
      where upe.user_id = v_user_id and upe.effect_id = v_clean_id
    ) then
      raise exception 'You do not own this profile effect' using errcode = '42501';
    end if;
  end if;

  perform set_config('app.economy_bypass', 'on', true);

  update public.profiles
  set equipped_profile_effect_id = v_clean_id,
      updated_at = now()
  where id = v_user_id;

  return jsonb_build_object(
    'equipped_profile_effect_id', v_clean_id
  );
end;
$$;

revoke execute on function public.purchase_profile_effect(text) from public, anon;
grant execute on function public.purchase_profile_effect(text) to authenticated;

revoke execute on function public.equip_profile_effect(text) from public, anon;
grant execute on function public.equip_profile_effect(text) to authenticated;

-- 6. Recreate public.profiles_public view exposing equipped_profile_effect_id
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
  p.equipped_decoration_id,
  p.equipped_profile_effect_id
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
