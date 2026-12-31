import type { ShardsBillingCycle, ShardsTier } from '../types/flick.ts';

export const MB = 1024 * 1024;
export const GB = 1024 * 1024 * 1024;

export interface TierEntitlements {
  tier: ShardsTier;
  label: string;
  uploadLimitBytes: number;
  uploadLimitLabel: string;
  customEmojiAnywhere: boolean;
  specialBadge: boolean;
  unlimitedSuperReactions: boolean;
  hdScreenSharing: boolean;
  profileCustomization: 'none' | 'basic' | 'full';
  premiumGifsAndStickers: boolean;
  customMediaUploads: boolean;
  giftSubscriptions: boolean;
}

export const TIER_ENTITLEMENTS: Record<ShardsTier, TierEntitlements> = {
  free: {
    tier: 'free',
    label: 'Free',
    uploadLimitBytes: 100 * MB,
    uploadLimitLabel: '100 MB',
    customEmojiAnywhere: false,
    specialBadge: false,
    unlimitedSuperReactions: false,
    hdScreenSharing: false,
    profileCustomization: 'none',
    premiumGifsAndStickers: false,
    customMediaUploads: false,
    giftSubscriptions: false,
  },
  basic: {
    tier: 'basic',
    label: 'Shards Basic',
    uploadLimitBytes: 550 * MB,
    uploadLimitLabel: '550 MB',
    customEmojiAnywhere: true,
    specialBadge: true,
    unlimitedSuperReactions: false,
    hdScreenSharing: false,
    profileCustomization: 'basic',
    premiumGifsAndStickers: false,
    customMediaUploads: false,
    giftSubscriptions: true,
  },
  shards: {
    tier: 'shards',
    label: 'Shards',
    uploadLimitBytes: 2 * GB,
    uploadLimitLabel: '2 GB',
    customEmojiAnywhere: true,
    specialBadge: true,
    unlimitedSuperReactions: true,
    hdScreenSharing: true,
    profileCustomization: 'full',
    premiumGifsAndStickers: true,
    customMediaUploads: true,
    giftSubscriptions: true,
  },
};

export interface ShardsPlanDefinition {
  planId:
    | 'shards_monthly'
    | 'shards_yearly'
    | 'shards_basic_monthly'
    | 'shards_basic_yearly';
  tier: Exclude<ShardsTier, 'free'>;
  billingCycle: ShardsBillingCycle;
  name: string;
  shortLabel: string;
  durationLabel: string;
  durationDays: number;
  defaultShardsAmount: number;
  highlight?: boolean;
  benefits: string[];
}

export const SHARDS_PLAN_DEFINITIONS: ShardsPlanDefinition[] = [
  {
    planId: 'shards_monthly',
    tier: 'shards',
    billingCycle: 'monthly',
    name: 'Shards Monthly',
    shortLabel: 'Shards',
    durationLabel: '1 month',
    durationDays: 30,
    defaultShardsAmount: 300,
    highlight: true,
    benefits: [
      '300 Bonus Shards',
      '2 GB file uploads',
      'Custom emoji anywhere',
      'Unlimited Super Reactions',
      'HD screen sharing',
      'Special Shards badge',
      'Premium profile customization',
      'Premium GIF and sticker access',
      'Gift Shards subscription to friends',
    ],
  },
  {
    planId: 'shards_yearly',
    tier: 'shards',
    billingCycle: 'yearly',
    name: 'Shards Yearly',
    shortLabel: 'Shards',
    durationLabel: '1 year',
    durationDays: 365,
    defaultShardsAmount: 3600,
    highlight: true,
    benefits: [
      '3,600 Bonus Shards',
      '2 GB file uploads',
      'Custom emoji anywhere',
      'Unlimited Super Reactions',
      'HD screen sharing',
      'Special Shards badge',
      'Premium profile customization',
      'Premium GIF and sticker access',
      'Gift Shards subscription to friends',
    ],
  },
  {
    planId: 'shards_basic_monthly',
    tier: 'basic',
    billingCycle: 'monthly',
    name: 'Shards Basic Monthly',
    shortLabel: 'Basic',
    durationLabel: '1 month',
    durationDays: 30,
    defaultShardsAmount: 100,
    benefits: [
      '100 Bonus Shards',
      '550 MB file uploads',
      'Custom emoji anywhere',
      'Special Shards badge',
      'Basic premium profile customization',
      'Gift purchase option',
    ],
  },
  {
    planId: 'shards_basic_yearly',
    tier: 'basic',
    billingCycle: 'yearly',
    name: 'Shards Basic Yearly',
    shortLabel: 'Basic',
    durationLabel: '1 year',
    durationDays: 365,
    defaultShardsAmount: 1200,
    benefits: [
      '1,200 Bonus Shards',
      '550 MB file uploads',
      'Custom emoji anywhere',
      'Special Shards badge',
      'Basic premium profile customization',
      'Gift purchase option',
    ],
  },
];

export const SHARDS_PLAN_BY_ID = new Map(
  SHARDS_PLAN_DEFINITIONS.map((plan) => [plan.planId, plan])
);

export interface PlanComparisonRow {
  id: string;
  feature: string;
  free: boolean | string;
  basic: boolean | string;
  shards: boolean | string;
}

export const PICK_YOUR_PLAN_ROWS: PlanComparisonRow[] = [
  {
    id: 'upload_limit',
    feature: 'File upload limit',
    free: TIER_ENTITLEMENTS.free.uploadLimitLabel,
    basic: TIER_ENTITLEMENTS.basic.uploadLimitLabel,
    shards: TIER_ENTITLEMENTS.shards.uploadLimitLabel,
  },
  {
    id: 'custom_emoji',
    feature: 'Custom emoji anywhere',
    free: TIER_ENTITLEMENTS.free.customEmojiAnywhere,
    basic: TIER_ENTITLEMENTS.basic.customEmojiAnywhere,
    shards: TIER_ENTITLEMENTS.shards.customEmojiAnywhere,
  },
  {
    id: 'special_badge',
    feature: 'Special Shards badge',
    free: TIER_ENTITLEMENTS.free.specialBadge,
    basic: TIER_ENTITLEMENTS.basic.specialBadge,
    shards: TIER_ENTITLEMENTS.shards.specialBadge,
  },
  {
    id: 'super_reactions',
    feature: 'Unlimited Super Reactions',
    free: TIER_ENTITLEMENTS.free.unlimitedSuperReactions,
    basic: TIER_ENTITLEMENTS.basic.unlimitedSuperReactions,
    shards: TIER_ENTITLEMENTS.shards.unlimitedSuperReactions,
  },
  {
    id: 'hd_screenshare',
    feature: 'HD screen sharing',
    free: TIER_ENTITLEMENTS.free.hdScreenSharing,
    basic: TIER_ENTITLEMENTS.basic.hdScreenSharing,
    shards: TIER_ENTITLEMENTS.shards.hdScreenSharing,
  },
  {
    id: 'profile_features',
    feature: 'Premium profile features',
    free: false,
    basic: 'Basic',
    shards: 'Full',
  },
  {
    id: 'gif_stickers',
    feature: 'GIF and sticker privileges',
    free: false,
    basic: false,
    shards: true,
  },
];

export function getTierEntitlements(tier: ShardsTier | null | undefined): TierEntitlements {
  if (tier === 'shards') return TIER_ENTITLEMENTS.shards;
  if (tier === 'basic') return TIER_ENTITLEMENTS.basic;
  return TIER_ENTITLEMENTS.free;
}

export interface CountryPricingEntry {
  currency: string;
  amountMinor: number;
  providerPriceId?: string | null;
}

/**
 * Default configurable country-specific pricing table for verified regional plans.
 * Yearly prices are 12x the monthly price.
 * Countries not listed here (and not overridden via DB `country_shards_pricing`
 * or `SHARDS_PRICING_JSON`) intentionally have NO invented price and display "Price unavailable".
 */
export const DEFAULT_COUNTRY_SHARDS_PRICING: Record<
  string,
  Record<ShardsPlanDefinition['planId'], CountryPricingEntry>
> = {
  PK: {
    shards_monthly: { currency: 'PKR', amountMinor: 120000 },
    shards_yearly: { currency: 'PKR', amountMinor: 1440000 },
    shards_basic_monthly: { currency: 'PKR', amountMinor: 59900 },
    shards_basic_yearly: { currency: 'PKR', amountMinor: 718800 },
  },
  IN: {
    shards_monthly: { currency: 'INR', amountMinor: 120000 },
    shards_yearly: { currency: 'INR', amountMinor: 1440000 },
    shards_basic_monthly: { currency: 'INR', amountMinor: 59900 },
    shards_basic_yearly: { currency: 'INR', amountMinor: 718800 },
  },
};

export function formatRegionalPrice(
  amountMinor: number | null | undefined,
  currency: string | null | undefined,
  locale?: string
): string | null {
  if (typeof amountMinor !== 'number' || !Number.isFinite(amountMinor) || amountMinor <= 0) {
    return null;
  }
  const code = (currency || 'USD').trim().toUpperCase();
  const zeroDecimalCurrencies = new Set(['JPY', 'KRW', 'VND', 'CLP', 'ISK']);
  const value = zeroDecimalCurrencies.has(code) ? amountMinor : amountMinor / 100;
  const isWhole = Number.isInteger(value);

  // Format PKR and INR explicitly with ISO currency code (e.g., "PKR 1,200", "INR 14,400")
  if (code === 'PKR' || code === 'INR') {
    const formattedNumber = new Intl.NumberFormat('en-US', {
      minimumFractionDigits: isWhole ? 0 : 2,
      maximumFractionDigits: isWhole ? 0 : 2,
    }).format(value);
    return `${code} ${formattedNumber}`;
  }

  try {
    const formatter = new Intl.NumberFormat(locale || undefined, {
      style: 'currency',
      currency: code,
      minimumFractionDigits: isWhole && zeroDecimalCurrencies.has(code) ? 0 : isWhole ? 0 : 2,
      maximumFractionDigits: zeroDecimalCurrencies.has(code) ? 0 : 2,
    });
    return formatter.format(value);
  } catch {
    return `${code} ${value.toLocaleString('en-US', { maximumFractionDigits: isWhole ? 0 : 2 })}`;
  }
}

export function detectClientRegion(): { country: string; locale: string } {
  if (typeof navigator === 'undefined') {
    return { country: 'US', locale: 'en-US' };
  }
  const locale = navigator.language || 'en-US';
  const match = locale.match(/[-_]([A-Z]{2})\b/i);
  const country = match ? match[1].toUpperCase() : 'US';
  return { country, locale };
}

export function getEffectiveShardsTier(params: {
  tier?: ShardsTier | null;
  status?: string | null;
  expiresAt?: string | null;
}): ShardsTier {
  const { tier, status, expiresAt } = params;
  if (!tier || tier === 'free') return 'free';
  if (status !== 'active' && status !== 'gifted') return 'free';
  if (expiresAt) {
    const expiryMs = Date.parse(expiresAt);
    if (Number.isFinite(expiryMs) && expiryMs <= Date.now()) {
      return 'free';
    }
  }
  return tier;
}

export const ALLOWED_CHAT_ATTACHMENT_MIME_PREFIXES = [
  'image/',
  'video/',
  'audio/',
  'text/',
  'application/pdf',
  'application/zip',
  'application/x-zip-compressed',
  'application/json',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.',
  'application/vnd.ms-excel',
  'application/vnd.ms-powerpoint',
];

export function isAllowedChatAttachmentMime(mime: string | null | undefined, fileName?: string): boolean {
  const cleanMime = (mime || '').trim().toLowerCase();
  const cleanName = (fileName || '').trim().toLowerCase();
  if (/\.(exe|bat|cmd|msi|sh|ps1|scr|jar|vbs|js|mjs|cjs|apk|dmg)$/i.test(cleanName)) {
    return false;
  }
  if (!cleanMime || cleanMime === 'application/octet-stream') {
    return /\.(pdf|txt|csv|md|json|zip|doc|docx|xls|xlsx|pptx|png|jpg|jpeg|webp|gif|mp4|webm|mov|m4v|mp3|wav|ogg)$/i.test(
      cleanName
    );
  }
  return ALLOWED_CHAT_ATTACHMENT_MIME_PREFIXES.some((prefix) => cleanMime.startsWith(prefix));
}
