-- ============================================================================
-- FLICK CHAT: Migration 020 — 9 Curated Avatar Decorations & Auditable Coin Account Adjustment
--
-- NON-DESTRUCTIVE & IDEMPOTENT:
--   1. Allows 'exclusive' rarity on `public.avatar_decorations`.
--   2. Clears obsolete `equipped_decoration_id` references and removes outdated
--      decorations without deleting unrelated user data or balances.
--   3. Upserts the exact 9 curated Avatar Decorations at their assigned
--      rarities & prices (Mythic 3800, Legendary 4100, Exclusive 4400).
--   4. Creates `public.coin_audit_log` (RLS enabled, no client writes).
--   5. Verifies `flickblaze7@gmail.com` and idempotently applies +9,999 coins
--      once with an immutable transaction record in `public.coin_audit_log`.
-- ============================================================================

-- 1. Extend rarity constraint on public.avatar_decorations to allow 'exclusive'
do $$
declare
  v_conname text;
begin
  select c.conname into v_conname
  from pg_constraint c
  where c.conrelid = 'public.avatar_decorations'::regclass
    and c.contype = 'c'
    and pg_get_constraintdef(c.oid) ilike '%rarity%';

  if v_conname is not null then
    execute format('alter table public.avatar_decorations drop constraint %I', v_conname);
  end if;

  alter table public.avatar_decorations
    add constraint avatar_decorations_rarity_check
    check (rarity in ('common', 'rare', 'epic', 'legendary', 'mythic', 'exclusive'));
end $$;

-- 2. Clean obsolete avatar decorations safely (preserving unrelated user data)
select set_config('app.economy_bypass', 'on', true);

update public.profiles
set equipped_decoration_id = null,
    updated_at = now()
where equipped_decoration_id is not null
  and equipped_decoration_id not in (
    'inferno_aura',
    'thunder_soul',
    'angel_wings',
    'sakura_dream',
    'frost_phantom',
    'divine_crown',
    'galaxy_soul',
    'dragon_spirit',
    'cyber_phantom'
  );

delete from public.avatar_decorations
where id not in (
  'inferno_aura',
  'thunder_soul',
  'angel_wings',
  'sakura_dream',
  'frost_phantom',
  'divine_crown',
  'galaxy_soul',
  'dragon_spirit',
  'cyber_phantom'
);

-- 3. Upsert the exact 9 curated Avatar Decorations
insert into public.avatar_decorations (
  id, name, description, category, price_coins, rarity, is_trending, is_available, sort_order, accent_color
)
values
  (
    'inferno_aura',
    'Inferno Aura',
    'Blazing crimson-and-gold flame ring anchored by a glowing fire core orb around your avatar.',
    'Avatar Decoration',
    3800,
    'mythic',
    true,
    true,
    1,
    '#F97316'
  ),
  (
    'thunder_soul',
    'Thunder Soul',
    'High-voltage electric cyan lightning arcs crackling in a jagged storm ring.',
    'Avatar Decoration',
    3800,
    'mythic',
    true,
    true,
    2,
    '#22D3EE'
  ),
  (
    'angel_wings',
    'Angel Wings',
    'Luminous white-and-silver feathered wings crowned with twin celestial star gems.',
    'Avatar Decoration',
    4100,
    'legendary',
    true,
    true,
    3,
    '#E4E4E7'
  ),
  (
    'sakura_dream',
    'Sakura Dream',
    'Delicate spring cherry blossom wreath framing your avatar with soft pink petals.',
    'Avatar Decoration',
    3800,
    'mythic',
    true,
    true,
    4,
    '#F472B6'
  ),
  (
    'frost_phantom',
    'Frost Phantom',
    'Glacial sapphire crystal wings forged with razor ice diamonds above and below.',
    'Avatar Decoration',
    4100,
    'legendary',
    false,
    true,
    5,
    '#38BDF8'
  ),
  (
    'divine_crown',
    'Divine Crown',
    'Gilded royal laurel halo with radiant ivory wings and an azure sovereign gem.',
    'Avatar Decoration',
    4400,
    'exclusive',
    false,
    true,
    6,
    '#FACC15'
  ),
  (
    'galaxy_soul',
    'Galaxy Soul',
    'Iridescent pastel nebula orbit ribbon dotted with drifting golden stardust.',
    'Avatar Decoration',
    4400,
    'exclusive',
    false,
    true,
    7,
    '#C084FC'
  ),
  (
    'dragon_spirit',
    'Dragon Spirit',
    'Twin carved emerald-jade dragons coiling around a bronze guardian ring.',
    'Avatar Decoration',
    4100,
    'legendary',
    false,
    true,
    8,
    '#10B981'
  ),
  (
    'cyber_phantom',
    'Cyber Phantom',
    'Tactical obsidian mech visor frame energized with neon emerald edge conduits.',
    'Avatar Decoration',
    4400,
    'exclusive',
    false,
    true,
    9,
    '#4ADE80'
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

-- 4. Create immutable coin adjustment audit log table
create table if not exists public.coin_audit_log (
  id uuid primary key default gen_random_uuid(),
  adjustment_key text not null unique,
  target_user_id uuid references public.profiles(id) on delete cascade,
  target_email text not null,
  actor_user_id uuid references public.profiles(id) on delete set null,
  actor_email text,
  amount integer not null check (amount > 0),
  previous_balance integer not null check (previous_balance >= 0),
  new_balance integer not null check (new_balance >= 0),
  reason text not null default '',
  created_at timestamptz not null default now()
);

alter table public.coin_audit_log enable row level security;

drop policy if exists "coin_audit_log_select_own" on public.coin_audit_log;
create policy "coin_audit_log_select_own"
  on public.coin_audit_log for select to authenticated
  using (target_user_id = public.get_my_profile_id());

grant select on public.coin_audit_log to authenticated;

-- 5. Apply one-time auditable +9,999 coin adjustment to verified account flickblaze7@gmail.com
do $$
declare
  v_target_id uuid;
  v_target_email text;
  v_prev_coins integer;
  v_new_coins integer;
  v_key text := 'admin_grant_flickblaze7_9999_v1';
begin
  if exists (
    select 1 from public.coin_audit_log where adjustment_key = v_key
  ) then
    return;
  end if;

  select p.id, p.email, coalesce(p.coins, 1000)
  into v_target_id, v_target_email, v_prev_coins
  from public.profiles p
  where lower(trim(coalesce(p.email, ''))) = 'flickblaze7@gmail.com'
  limit 1
  for update;

  if not found then
    return;
  end if;

  perform set_config('app.economy_bypass', 'on', true);

  v_new_coins := v_prev_coins + 9999;

  update public.profiles
  set coins = v_new_coins,
      updated_at = now()
  where id = v_target_id;

  insert into public.coin_audit_log (
    adjustment_key,
    target_user_id,
    target_email,
    actor_user_id,
    actor_email,
    amount,
    previous_balance,
    new_balance,
    reason
  )
  values (
    v_key,
    v_target_id,
    lower(trim(coalesce(v_target_email, 'flickblaze7@gmail.com'))),
    null,
    'system-migration-020',
    9999,
    v_prev_coins,
    v_new_coins,
    'Verified one-time coin account adjustment for flickblaze7@gmail.com'
  )
  on conflict (adjustment_key) do nothing;
end $$;

notify pgrst, 'reload schema';
