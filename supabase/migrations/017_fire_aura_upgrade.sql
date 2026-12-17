-- ============================================================================
-- FLICK CHAT: Migration 017 — FIRE AURA Exclusive Shop Upgrade
--
-- NON-DESTRUCTIVE & IDEMPOTENT:
--   1. Updates `inferno_eternal_fire` display metadata to `FIRE AURA` with
--      updated description while preserving `price_coins = 500`, `rarity = 'mythic'`,
--      and existing `inferno_eternal_fire` ownership / equips.
--   2. Unequips and removes all legacy non-Fire Aura decorations from
--      `public.avatar_decorations` so FIRE AURA is the sole available decoration.
-- ============================================================================

update public.avatar_decorations
set
  name = 'FIRE AURA',
  description = 'Blazing obsidian-crimson halo crowned with living white-hot cel flames, rising sparks, and a pulsing ember medallion.',
  is_trending = true,
  is_available = true,
  sort_order = 1,
  accent_color = '#EF4444'
where id = 'inferno_eternal_fire';

update public.profiles
set equipped_decoration_id = null
where equipped_decoration_id is not null
  and equipped_decoration_id <> 'inferno_eternal_fire';

delete from public.avatar_decorations
where id <> 'inferno_eternal_fire';

notify pgrst, 'reload schema';
