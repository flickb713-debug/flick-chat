import type {
  AvatarDecoration,
  NewYearFestivalConfig,
  NewYearMissionSpec,
  ProfileEffect,
} from '../types/flick.ts';

export const NEW_YEAR_2027_DECORATION_IDS = [
  'ny2027_golden_fireworks',
  'ny2027_diamond_blue',
  'ny2027_purple_galaxy',
  'ny2027_royal_crown',
] as const;

export type NewYear2027DecorationId = (typeof NEW_YEAR_2027_DECORATION_IDS)[number];

export const NEW_YEAR_2027_EFFECT_IDS = [
  'ny2027_fx_fireworks',
  'ny2027_fx_starfall',
  'ny2027_fx_neon_galaxy',
  'ny2027_fx_royal_sparkle',
] as const;

export type NewYear2027EffectId = (typeof NEW_YEAR_2027_EFFECT_IDS)[number];

export const NEW_YEAR_2027_DECORATIONS: AvatarDecoration[] = [
  {
    id: 'ny2027_golden_fireworks',
    name: 'Golden Fireworks 2027',
    description:
      'Cinematic 3D HDR molten-gold fireworks burst halo with warm champagne reflections and shimmering 2027 ember particles.',
    category: 'New Year 2027 Collection',
    price_coins: 4800,
    rarity: 'legendary',
    is_trending: true,
    is_available: true,
    sort_order: 201,
    accent_color: '#F59E0B',
    image_url: '/assets/decorations/ny2027_golden_fireworks.svg',
  },
  {
    id: 'ny2027_diamond_blue',
    name: 'Diamond Blue 2027',
    description:
      'Precision-faceted 3D HDR sapphire crystal bezel with glacial refraction sweeps and arctic diamond stardust.',
    category: 'New Year 2027 Collection',
    price_coins: 4600,
    rarity: 'exclusive',
    is_trending: true,
    is_available: true,
    sort_order: 202,
    accent_color: '#38BDF8',
    image_url: '/assets/decorations/ny2027_diamond_blue.svg',
  },
  {
    id: 'ny2027_purple_galaxy',
    name: 'Purple Galaxy 2027',
    description:
      'Deep nebula vortex ring with iridescent violet-magenta HDR rims and orbiting celestial starlight particles.',
    category: 'New Year 2027 Collection',
    price_coins: 4700,
    rarity: 'mythic',
    is_trending: true,
    is_available: true,
    sort_order: 203,
    accent_color: '#A855F7',
    image_url: '/assets/decorations/ny2027_purple_galaxy.svg',
  },
  {
    id: 'ny2027_royal_crown',
    name: 'Royal Golden Crown 2027',
    description:
      'Sovereign 24K brushed gold crown arch studded with ruby and sapphire cabochons and specular light glints.',
    category: 'New Year 2027 Collection',
    price_coins: 5200,
    rarity: 'exclusive',
    is_trending: true,
    is_available: true,
    sort_order: 204,
    accent_color: '#FACC15',
    image_url: '/assets/decorations/ny2027_royal_crown.svg',
  },
];

export const NEW_YEAR_2027_EFFECTS: ProfileEffect[] = [
  {
    id: 'ny2027_fx_fireworks',
    name: 'Golden Fireworks',
    description:
      'Photorealistic golden willow and chrysanthemum fireworks bursting around your profile with cinematic lighting and trails.',
    category: 'New Year 2027 Effects',
    price_coins: 1200,
    rarity: 'legendary',
    badge: 'New Year 2027',
    accent_color: '#F59E0B',
    preview_key: 'ny2027_fx_fireworks',
    is_available: true,
    sort_order: 201,
  },
  {
    id: 'ny2027_fx_starfall',
    name: 'Golden Starfall',
    description:
      'Realistic glowing golden stars and meteors streaking diagonally with depth parallax and anamorphic HDR shimmer.',
    category: 'New Year 2027 Effects',
    price_coins: 1100,
    rarity: 'epic',
    badge: 'New Year 2027',
    accent_color: '#FBBF24',
    preview_key: 'ny2027_fx_starfall',
    is_available: true,
    sort_order: 202,
  },
  {
    id: 'ny2027_fx_neon_galaxy',
    name: 'Neon Galaxy',
    description:
      'Ultra-realistic 3D blue and violet cosmic energy rings orbiting behind your avatar with volumetric nebula lighting.',
    category: 'New Year 2027 Effects',
    price_coins: 1300,
    rarity: 'mythic',
    badge: 'New Year 2027',
    accent_color: '#A855F7',
    preview_key: 'ny2027_fx_neon_galaxy',
    is_available: true,
    sort_order: 203,
  },
  {
    id: 'ny2027_fx_royal_sparkle',
    name: 'Royal Celebration',
    description:
      'Tumbling 3D metallic golden confetti ribbons, a floating 24K royal crown, and warm cinematic god-rays.',
    category: 'New Year 2027 Effects',
    price_coins: 1500,
    rarity: 'exclusive',
    badge: 'New Year 2027',
    accent_color: '#FDE047',
    preview_key: 'ny2027_fx_royal_sparkle',
    is_available: true,
    sort_order: 204,
  },
];

export const NEW_YEAR_2027_MISSIONS: NewYearMissionSpec[] = [
  {
    day: 1,
    id: 'ny2027_mission_day1',
    title: 'Day 1 — Midnight Fireworks Salute',
    description:
      'Stay active in the New Year Festival Lounge for 1 minute 30 seconds today to unlock Golden Fireworks 2027.',
    unlockMode: 'timed',
    requiresAd: false,
    unlockOffsetDays: 0,
    timed: true,
    durationSeconds: 90,
    defaultRewardCoins: 300,
    unlockItemType: 'decoration',
    unlockItemId: 'ny2027_golden_fireworks',
    unlockItemName: 'Golden Fireworks 2027',
    accentColor: '#F59E0B',
  },
  {
    day: 2,
    id: 'ny2027_mission_day2',
    title: 'Day 2 — Sapphire Horizon Pledge',
    description:
      'Unlocks tomorrow (Jan 3). Watch 1 full rewarded video ad in the FLICK CHAT Android app to unlock Diamond Blue 2027.',
    unlockMode: 'rewarded_ad',
    requiresAd: true,
    unlockOffsetDays: 2,
    timed: false,
    durationSeconds: 0,
    defaultRewardCoins: 400,
    unlockItemType: 'decoration',
    unlockItemId: 'ny2027_diamond_blue',
    unlockItemName: 'Diamond Blue 2027',
    accentColor: '#38BDF8',
  },
];

export const DEFAULT_FESTIVAL_START_ISO = '2027-01-01T00:00:00.000Z';
export const DEFAULT_FESTIVAL_END_ISO = '2027-01-06T23:59:59.999Z';
export const DEFAULT_POPUP_START_ISO = '2027-01-01T00:00:00.000Z';
export const DEFAULT_POPUP_END_ISO = '2027-01-06T23:59:59.999Z';

export function getDefaultNewYearFestivalConfig(): NewYearFestivalConfig {
  const itemOverrides: NewYearFestivalConfig['itemOverrides'] = {};
  for (const dec of NEW_YEAR_2027_DECORATIONS) {
    itemOverrides[dec.id] = {
      priceCoins: dec.price_coins,
      isAvailable: true,
    };
  }
  for (const fx of NEW_YEAR_2027_EFFECTS) {
    itemOverrides[fx.id] = {
      priceCoins: fx.price_coins,
      isAvailable: true,
    };
  }

  return {
    enabled: true,
    eventName: 'Flick Chat New Year Festival 2027',
    startDate: DEFAULT_FESTIVAL_START_ISO,
    endDate: DEFAULT_FESTIVAL_END_ISO,
    popupEnabled: true,
    popupStartDate: DEFAULT_POPUP_START_ISO,
    popupEndDate: DEFAULT_POPUP_END_ISO,
    forceShowPopup: false,
    profileOpeningFireworksEnabled: true,
    dailyBonusCoins: 150,
    missionRewardCoins: {
      1: 300,
      2: 400,
      3: 550,
    },
    itemOverrides,
    updatedAt: '2027-01-01T00:00:00.000Z',
  };
}

export function isNewYear2027ItemId(id: string | null | undefined): boolean {
  if (!id) return false;
  const trimmed = id.trim();
  return (
    (NEW_YEAR_2027_DECORATION_IDS as readonly string[]).includes(trimmed) ||
    (NEW_YEAR_2027_EFFECT_IDS as readonly string[]).includes(trimmed)
  );
}

export const NEW_YEAR_FEATURED_WINDOW_MS = 72 * 60 * 60 * 1000;

export function getNewYearFeaturedEndMs(
  config: NewYearFestivalConfig | null | undefined
): number | null {
  if (!config || !config.enabled) return null;
  const startMs = Date.parse(config.startDate);
  if (!Number.isFinite(startMs)) return null;
  const configuredEndMs = Date.parse(config.endDate);
  const max72hEndMs = startMs + NEW_YEAR_FEATURED_WINDOW_MS;
  return Number.isFinite(configuredEndMs) ? Math.min(max72hEndMs, configuredEndMs) : max72hEndMs;
}

export function isNewYearFeaturedActive(
  config: NewYearFestivalConfig | null | undefined,
  now: Date = new Date()
): boolean {
  if (!config || !config.enabled) return false;
  const startMs = Date.parse(config.startDate);
  const featuredEndMs = getNewYearFeaturedEndMs(config);
  if (!Number.isFinite(startMs) || featuredEndMs === null) return false;
  const nowMs = now.getTime();
  return nowMs >= startMs && nowMs < featuredEndMs;
}

export function getNewYearFeaturedRemainingMs(
  config: NewYearFestivalConfig | null | undefined,
  now: Date = new Date()
): number {
  const featuredEndMs = getNewYearFeaturedEndMs(config);
  if (featuredEndMs === null) return 0;
  return Math.max(0, featuredEndMs - now.getTime());
}

export function formatFeaturedTimeRemaining(remainingMs: number): string {
  if (remainingMs <= 0) return 'Ended';
  const totalMinutes = Math.ceil(remainingMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m left` : `${hours}h left`;
  }
  return `${minutes}m left`;
}

export function isFestivalExpired(
  config: NewYearFestivalConfig,
  now: Date = new Date()
): boolean {
  if (!config.enabled) return true;
  const endMs = Date.parse(config.endDate);
  if (Number.isFinite(endMs) && now.getTime() > endMs) return true;
  return false;
}

export function isFestivalActive(
  config: NewYearFestivalConfig,
  now: Date = new Date()
): boolean {
  if (!config.enabled) return false;
  const startMs = Date.parse(config.startDate);
  const endMs = Date.parse(config.endDate);
  const nowMs = now.getTime();
  if (Number.isFinite(startMs) && nowMs < startMs) return false;
  if (Number.isFinite(endMs) && nowMs > endMs) return false;
  return true;
}

export function isWithinNewYearPopupWindow(
  config: NewYearFestivalConfig,
  now: Date = new Date()
): boolean {
  if (!config.popupEnabled) return false;
  if (config.forceShowPopup) return true;
  const startMs = Date.parse(config.popupStartDate || DEFAULT_POPUP_START_ISO);
  const endMs = Date.parse(config.popupEndDate || DEFAULT_POPUP_END_ISO);
  const nowMs = now.getTime();
  if (Number.isFinite(startMs) && nowMs < startMs) return false;
  if (Number.isFinite(endMs) && nowMs > endMs) return false;
  return true;
}

export function getFestivalMissionUnlockMs(
  config: NewYearFestivalConfig,
  spec: Pick<NewYearMissionSpec, 'unlockOffsetDays' | 'day'>
): number {
  const startMs = Date.parse(config.startDate);
  const safeStartMs = Number.isFinite(startMs) ? startMs : Date.parse(DEFAULT_FESTIVAL_START_ISO);
  const offsetDays = Math.max(0, spec.unlockOffsetDays ?? Math.max(0, spec.day - 1));
  return safeStartMs + offsetDays * 86_400_000;
}

export function isFestivalMissionUnlocked(
  config: NewYearFestivalConfig,
  spec: Pick<NewYearMissionSpec, 'unlockOffsetDays' | 'day'>,
  now: Date = new Date()
): boolean {
  if (!isFestivalActive(config, now)) return false;
  return now.getTime() >= getFestivalMissionUnlockMs(config, spec);
}

export function getCurrentFestivalDay(
  config: NewYearFestivalConfig,
  now: Date = new Date()
): 0 | 1 | 2 | 3 {
  if (!config.enabled) return 0;
  const startMs = Date.parse(config.startDate);
  const endMs = Date.parse(config.endDate);
  const nowMs = now.getTime();
  if (!Number.isFinite(startMs) || nowMs < startMs) return 0;
  if (Number.isFinite(endMs) && nowMs > endMs) return 0;
  const day2Spec = NEW_YEAR_2027_MISSIONS.find((m) => m.day === 2);
  if (day2Spec && nowMs >= getFestivalMissionUnlockMs(config, day2Spec)) {
    return 2;
  }
  return 1;
}

export function applyNewYearConfigToDecorations(
  decorations: AvatarDecoration[],
  config: NewYearFestivalConfig,
  now: Date = new Date()
): AvatarDecoration[] {
  const expired = isFestivalExpired(config, now);
  return decorations.map((item) => {
    if (!(NEW_YEAR_2027_DECORATION_IDS as readonly string[]).includes(item.id)) {
      return item;
    }
    const override = config.itemOverrides?.[item.id];
    const price =
      override && Number.isFinite(override.priceCoins) && override.priceCoins >= 0
        ? Math.round(override.priceCoins)
        : item.price_coins;
    const isAvailable = !expired && (override ? override.isAvailable !== false : item.is_available);
    return {
      ...item,
      price_coins: price,
      is_available: isAvailable,
    };
  });
}

export function applyNewYearConfigToEffects(
  effects: ProfileEffect[],
  config: NewYearFestivalConfig,
  now: Date = new Date()
): ProfileEffect[] {
  const expired = isFestivalExpired(config, now);
  return effects.map((item) => {
    if (!(NEW_YEAR_2027_EFFECT_IDS as readonly string[]).includes(item.id)) {
      return item;
    }
    const override = config.itemOverrides?.[item.id];
    const price =
      override && Number.isFinite(override.priceCoins) && override.priceCoins >= 0
        ? Math.round(override.priceCoins)
        : item.price_coins;
    const isAvailable = !expired && (override ? override.isAvailable !== false : item.is_available);
    return {
      ...item,
      price_coins: price,
      is_available: isAvailable,
    };
  });
}
