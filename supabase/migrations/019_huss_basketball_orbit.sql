-- ============================================================================
-- FLICK CHAT: Migration 019 — HUSS Basketball Orbit Avatar Decoration
--
-- NON-DESTRUCTIVE & IDEMPOTENT:
--   Inserts or updates the `huss_basketball_orbit` avatar decoration in catalog.
-- ============================================================================

insert into public.avatar_decorations (
  id,
  name,
  description,
  category,
  price_coins,
  rarity,
  is_trending,
  is_available,
  sort_order,
  accent_color
)
values (
  'huss_basketball_orbit',
  'HUSS BASKETBALL ORBIT',
  'Animated transparent sports ring featuring orbiting HUSS comic action badges and a spinning bouncing basketball overlay.',
  'Avatar Decoration',
  600,
  'legendary',
  true,
  true,
  2,
  '#F97316'
)
on conflict (id) do update set
  name = excluded.name,
  description = excluded.description,
  price_coins = excluded.price_coins,
  rarity = excluded.rarity,
  is_available = true,
  sort_order = 2,
  accent_color = excluded.accent_color;

notify pgrst, 'reload schema';
