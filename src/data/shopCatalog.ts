import type { AvatarDecoration, DecorationRarity, ProfileEffect } from '../types/flick.ts';
import { NEW_YEAR_2027_DECORATIONS, NEW_YEAR_2027_EFFECTS } from './newYear2027Catalog.ts';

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
    id: 'christmas_wreath',
    name: 'Christmas Wreath 🎄',
    description: 'Festive holiday wreath adorned with pine branches, pinecones, red berries, and subtle Christmas lights animation.',
    category: 'Avatar Decoration',
    price_coins: 4200,
    rarity: 'legendary',
    is_trending: true,
    is_available: true,
    sort_order: 1,
    accent_color: '#EF4444',
    image_url: '/assets/decorations/christmas_wreath.png',
  },
  {
    id: 'frozen_icicles',
    name: 'Frozen Icicles 🧊',
    description: 'Glacial crystal icicle halo with animated falling snow particles and subtle ice shimmer reflections.',
    category: 'Avatar Decoration',
    price_coins: 4300,
    rarity: 'legendary',
    is_trending: true,
    is_available: true,
    sort_order: 2,
    accent_color: '#38BDF8',
    image_url: '/assets/decorations/frozen_icicles.png',
  },
  {
    id: 'snow_forest',
    name: 'Snow Forest 🌲',
    description: 'Enchanted pine tree canopy dusted with fresh powder snow, gentle snowfall, and soft moving white flakes.',
    category: 'Avatar Decoration',
    price_coins: 3900,
    rarity: 'epic',
    is_trending: true,
    is_available: true,
    sort_order: 3,
    accent_color: '#10B981',
    image_url: '/assets/decorations/snow_forest.png',
  },
  {
    id: 'cozy_winter',
    name: 'Cozy Winter 🧣',
    description: 'Hand-knitted colorful winter scarf and mittens frame with soft floating snowflakes and subtle warmth.',
    category: 'Avatar Decoration',
    price_coins: 3900,
    rarity: 'epic',
    is_trending: true,
    is_available: true,
    sort_order: 4,
    accent_color: '#F472B6',
    image_url: '/assets/decorations/cozy_winter.png',
  },
  {
    id: 'snow_queen',
    name: 'Snow Queen 👑',
    description: 'Radiant crystal tiara and frost diadem featuring animated sparkling facets and gentle icy diamond particles.',
    category: 'Avatar Decoration',
    price_coins: 4600,
    rarity: 'exclusive',
    is_trending: false,
    is_available: true,
    sort_order: 5,
    accent_color: '#E0F2FE',
    image_url: '/assets/decorations/snow_queen.png',
  },
  {
    id: 'frozen_glass',
    name: 'Frozen Glass 💎',
    description: 'Shattered blue diamond crystal frost frame with moving frost shimmer and crystal reflection dynamics.',
    category: 'Avatar Decoration',
    price_coins: 4500,
    rarity: 'exclusive',
    is_trending: false,
    is_available: true,
    sort_order: 6,
    accent_color: '#60A5FA',
    image_url: '/assets/decorations/frozen_glass.png',
  },
  {
    id: 'snowman_party',
    name: 'Snowman Party ☃️',
    description: 'Cheerful winter snowman in a blue scarf and winter hat surrounded by animated falling snowflakes.',
    category: 'Avatar Decoration',
    price_coins: 3800,
    rarity: 'rare',
    is_trending: false,
    is_available: true,
    sort_order: 7,
    accent_color: '#2DD4BF',
    image_url: '/assets/decorations/snowman_party.png',
  },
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
    sort_order: 8,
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
    sort_order: 9,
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
    sort_order: 10,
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
    sort_order: 11,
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
    sort_order: 12,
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
    sort_order: 13,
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
    sort_order: 14,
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
    sort_order: 15,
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
    sort_order: 16,
    accent_color: '#4ADE80',
    image_url: '/assets/decorations/cyber_phantom.png',
  },
];

export const ALL_AVATAR_DECORATIONS: AvatarDecoration[] = [
  ...DEFAULT_AVATAR_DECORATIONS,
  ...NEW_YEAR_2027_DECORATIONS,
];

export const DECORATION_BY_ID = new Map<string, AvatarDecoration>(
  ALL_AVATAR_DECORATIONS.map((item) => [item.id, item])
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

export const ALL_PROFILE_EFFECTS: ProfileEffect[] = [
  ...DEFAULT_PROFILE_EFFECTS,
  ...NEW_YEAR_2027_EFFECTS,
];

export const PROFILE_EFFECT_BY_ID = new Map<string, ProfileEffect>(
  ALL_PROFILE_EFFECTS.map((item) => [item.id, item])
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

