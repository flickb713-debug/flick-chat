import type { AvatarDecoration, DecorationRarity, ProfileEffect } from '../types/flick';

export const FLICK_AVATAR_PRESETS: Array<{
  id: string;
  label: string;
  url: string;
}> = [
  {
    id: 'cyber-striker',
    label: 'Cyber Striker',
    url: '/src/assets/images/avatar_cyber_gamer_1796905958029.jpg',
  },
  {
    id: 'flick-emblem',
    label: 'FLICK Emblem',
    url: '/src/assets/images/flick_logo_emblem_1796905958705.jpg',
  },
  {
    id: 'crimson-fc',
    label: 'Crimson FC',
    url: '/src/assets/images/fc_monogram_icon_1796908887901.jpg',
  },
  {
    id: 'arena-core',
    label: 'Arena Core',
    url: '/src/assets/images/group_banner_arena_1796905960334.jpg',
  },
  {
    id: 'obsidian-hangar',
    label: 'Obsidian Hangar',
    url: '/src/assets/images/group_banner_hangar_1796905959717.jpg',
  },
  {
    id: 'nightfall-banner',
    label: 'Nightfall',
    url: '/src/assets/images/profile_default_banner_1797166912790.jpg',
  },
];

export const FIRE_AURA_DECORATION_ID = 'inferno_eternal_fire';

export const DEFAULT_AVATAR_DECORATIONS: AvatarDecoration[] = [
  {
    id: FIRE_AURA_DECORATION_ID,
    name: 'FIRE AURA',
    description:
      'Blazing obsidian-crimson halo crowned with living white-hot cel flames, rising sparks, and a pulsing ember medallion.',
    category: 'Avatar Decoration',
    price_coins: 500,
    rarity: 'mythic',
    is_trending: true,
    is_available: true,
    sort_order: 1,
    accent_color: '#EF4444',
  },
];

export const DECORATION_BY_ID = new Map<string, AvatarDecoration>(
  DEFAULT_AVATAR_DECORATIONS.map((item) => [item.id, item])
);

export function getDecorationMeta(decorationId: string | null | undefined): AvatarDecoration | null {
  if (!decorationId) return null;
  if (decorationId === 'fire_aura') {
    return DECORATION_BY_ID.get(FIRE_AURA_DECORATION_ID) ?? null;
  }
  return DECORATION_BY_ID.get(decorationId) ?? null;
}

export const PROFILE_EFFECT_IDS = [
  '1481391006199971951',
] as const;

export type ProfileEffectId = (typeof PROFILE_EFFECT_IDS)[number];

export const DEFAULT_PROFILE_EFFECTS: ProfileEffect[] = [
  {
    id: '1481391006199971951',
    name: 'SPIDER-MAN',
    description:
      "Official Discord Spider-Man profile effect (ID: 1481391006199971951) featuring full-screen edge-to-edge looping animation, kinetic web lattices, and vibrant heroic red/blue aura particles.",
    category: 'Profile Effect',
    price_coins: 750,
    rarity: 'mythic',
    badge: 'Discord Effect',
    accent_color: '#EF4444',
    preview_key: '1481391006199971951',
    is_available: true,
    sort_order: 1,
  },
];

export const PROFILE_EFFECT_BY_ID = new Map<string, ProfileEffect>(
  DEFAULT_PROFILE_EFFECTS.map((item) => [item.id, item])
);

export function getProfileEffectMeta(
  effectId: string | null | undefined
): ProfileEffect | null {
  if (!effectId) return null;
  return PROFILE_EFFECT_BY_ID.get(effectId.trim()) ?? null;
}

export const RARITY_LABEL: Record<DecorationRarity, string> = {
  common: 'Standard',
  rare: 'Rare',
  epic: 'Epic',
  legendary: 'Legendary',
  mythic: 'Mythic',
};
