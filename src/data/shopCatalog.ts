import type { AvatarDecoration, DecorationRarity, ProfileEffect } from '../types/flick.ts';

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

export const DEFAULT_AVATAR_DECORATIONS: AvatarDecoration[] = [
  {
    id: 'inferno_aura',
    name: 'Inferno Aura',
    description:
      'Blazing crimson-and-gold flame ring anchored by a glowing fire core orb around your avatar.',
    category: 'Avatar Decoration',
    price_coins: 3800,
    rarity: 'mythic',
    is_trending: true,
    is_available: true,
    sort_order: 1,
    accent_color: '#F97316',
    image_url: '/assets/decorations/inferno_aura.png',
  },
  {
    id: 'thunder_soul',
    name: 'Thunder Soul',
    description:
      'High-voltage electric cyan lightning arcs crackling in a jagged storm ring.',
    category: 'Avatar Decoration',
    price_coins: 3800,
    rarity: 'mythic',
    is_trending: true,
    is_available: true,
    sort_order: 2,
    accent_color: '#22D3EE',
    image_url: '/assets/decorations/thunder_soul.png',
  },
  {
    id: 'angel_wings',
    name: 'Angel Wings',
    description:
      'Luminous white-and-silver feathered wings crowned with twin celestial star gems.',
    category: 'Avatar Decoration',
    price_coins: 4100,
    rarity: 'legendary',
    is_trending: true,
    is_available: true,
    sort_order: 3,
    accent_color: '#E4E4E7',
    image_url: '/assets/decorations/angel_wings.png',
  },
  {
    id: 'sakura_dream',
    name: 'Sakura Dream',
    description:
      'Delicate spring cherry blossom wreath framing your avatar with soft pink petals.',
    category: 'Avatar Decoration',
    price_coins: 3800,
    rarity: 'mythic',
    is_trending: true,
    is_available: true,
    sort_order: 4,
    accent_color: '#F472B6',
    image_url: '/assets/decorations/sakura_dream.png',
  },
  {
    id: 'frost_phantom',
    name: 'Frost Phantom',
    description:
      'Glacial sapphire crystal wings forged with razor ice diamonds above and below.',
    category: 'Avatar Decoration',
    price_coins: 4100,
    rarity: 'legendary',
    is_trending: false,
    is_available: true,
    sort_order: 5,
    accent_color: '#38BDF8',
    image_url: '/assets/decorations/frost_phantom.png',
  },
  {
    id: 'divine_crown',
    name: 'Divine Crown',
    description:
      'Gilded royal laurel halo with radiant ivory wings and an azure sovereign gem.',
    category: 'Avatar Decoration',
    price_coins: 4400,
    rarity: 'exclusive',
    is_trending: false,
    is_available: true,
    sort_order: 6,
    accent_color: '#FACC15',
    image_url: '/assets/decorations/divine_crown.png',
  },
  {
    id: 'galaxy_soul',
    name: 'Galaxy Soul',
    description:
      'Iridescent pastel nebula orbit ribbon dotted with drifting golden stardust.',
    category: 'Avatar Decoration',
    price_coins: 4400,
    rarity: 'exclusive',
    is_trending: false,
    is_available: true,
    sort_order: 7,
    accent_color: '#C084FC',
    image_url: '/assets/decorations/galaxy_soul.png',
  },
  {
    id: 'dragon_spirit',
    name: 'Dragon Spirit',
    description:
      'Twin carved emerald-jade dragons coiling around a bronze guardian ring.',
    category: 'Avatar Decoration',
    price_coins: 4100,
    rarity: 'legendary',
    is_trending: false,
    is_available: true,
    sort_order: 8,
    accent_color: '#10B981',
    image_url: '/assets/decorations/dragon_spirit.png',
  },
  {
    id: 'cyber_phantom',
    name: 'Cyber Phantom',
    description:
      'Tactical obsidian mech visor frame energized with neon emerald edge conduits.',
    category: 'Avatar Decoration',
    price_coins: 4400,
    rarity: 'exclusive',
    is_trending: false,
    is_available: true,
    sort_order: 9,
    accent_color: '#4ADE80',
    image_url: '/assets/decorations/cyber_phantom.png',
  },
];

export const DECORATION_BY_ID = new Map<string, AvatarDecoration>(
  DEFAULT_AVATAR_DECORATIONS.map((item) => [item.id, item])
);

export function getDecorationMeta(decorationId: string | null | undefined): AvatarDecoration | null {
  if (!decorationId) return null;
  return DECORATION_BY_ID.get(decorationId.trim()) ?? null;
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
  exclusive: 'Exclusive',
};

export const INFINITE_COINS_THRESHOLD = 999_000_000;

export function formatCoins(coins: number): string {
  if (!Number.isFinite(coins) || coins >= INFINITE_COINS_THRESHOLD) return '∞';
  return String(Math.max(0, Math.floor(coins)));
}

