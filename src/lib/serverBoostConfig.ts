import type { ShardsTier } from '../types/flick';

export type BoostLevelNumber = 0 | 1 | 2 | 3;
export type TargetBoostLevelNumber = 1 | 2 | 3;

export interface BoostPerkDescriptor {
  id: string;
  label: string;
  detail: string;
  category: 'slots' | 'branding' | 'audio' | 'uploads' | 'invites' | 'roles' | 'identity';
}

export interface BoostLevelConfig {
  level: TargetBoostLevelNumber;
  name: string;
  tagline: string;
  requiredBoosts: number;
  emojiSlots: number;
  stickerSlots: number;
  soundboardSlots: number;
  uploadLimitMb: number;
  voiceBitrateKbps: number;
  perks: BoostPerkDescriptor[];
}

export const BOOST_BASE_ENTITLEMENTS = {
  emojiSlots: 20,
  stickerSlots: 5,
  soundboardSlots: 8,
  uploadLimitMb: 25,
  uploadLimitBytes: 25 * 1024 * 1024,
  voiceBitrateKbps: 64,
} as const;

export const BOOST_ACQUIRE_COIN_COST = 10000;

export const ANNUAL_MONTHLY_BOOST_CREDITS = 2;

export const SHARDS_BONUS_BOOSTS: Record<ShardsTier, number> = {
  free: 0,
  basic: 2,
  shards: 2,
};

export function getBillingMonthKey(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function computeNextMonthlyRenewalIso(
  startedAtIso?: string | null,
  expiresAtIso?: string | null,
  now: Date = new Date()
): string | null {
  const expiresMs = expiresAtIso ? Date.parse(expiresAtIso) : NaN;
  if (Number.isFinite(expiresMs) && expiresMs <= now.getTime()) {
    return null;
  }
  const start = startedAtIso ? new Date(startedAtIso) : now;
  const anchorDay = Number.isNaN(start.getTime()) ? now.getUTCDate() : start.getUTCDate();
  let year = now.getUTCFullYear();
  let month = now.getUTCMonth();
  const daysInCurrent = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  let candidate = new Date(Date.UTC(year, month, Math.min(anchorDay, daysInCurrent), 0, 0, 0));
  if (candidate.getTime() <= now.getTime()) {
    month += 1;
    if (month > 11) {
      month = 0;
      year += 1;
    }
    const daysInNext = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    candidate = new Date(Date.UTC(year, month, Math.min(anchorDay, daysInNext), 0, 0, 0));
  }
  if (Number.isFinite(expiresMs) && candidate.getTime() > expiresMs) {
    return new Date(expiresMs).toISOString();
  }
  return candidate.toISOString();
}

export const BOOST_LEVEL_CONFIGS: readonly BoostLevelConfig[] = [
  {
    level: 1,
    name: 'Level 1',
    tagline: 'Essential community upgrades & crisp 128 kbps audio',
    requiredBoosts: 2,
    emojiSlots: 100,
    stickerSlots: 15,
    soundboardSlots: 24,
    uploadLimitMb: 25,
    voiceBitrateKbps: 128,
    perks: [
      {
        id: 'l1_emoji',
        label: '100 Custom Emoji Slots',
        detail: 'Expand server custom emoji capacity up to 100 slots.',
        category: 'slots',
      },
      {
        id: 'l1_stickers',
        label: '15 Custom Sticker Slots',
        detail: 'Upload up to 15 custom stickers for members.',
        category: 'slots',
      },
      {
        id: 'l1_soundboard',
        label: '24 Soundboard Slots',
        detail: 'Unlock 24 live voice room soundboard slots.',
        category: 'audio',
      },
      {
        id: 'l1_animated_icon',
        label: 'Animated Server Icon',
        detail: 'Upload animated GIF logos for your community.',
        category: 'branding',
      },
      {
        id: 'l1_invite_banner',
        label: 'Custom Server Invite Banner',
        detail: 'Display custom artwork on invite previews and cards.',
        category: 'invites',
      },
      {
        id: 'l1_voice_128',
        label: '128 kbps Voice Audio Quality',
        detail: 'Streamline voice channels at 128 kbps Opus bitrate.',
        category: 'audio',
      },
    ],
  },
  {
    level: 2,
    name: 'Level 2',
    tagline: 'Custom Role Icons, Server Banner & 50 MB HD Streaming',
    requiredBoosts: 5,
    emojiSlots: 150,
    stickerSlots: 30,
    soundboardSlots: 36,
    uploadLimitMb: 50,
    voiceBitrateKbps: 256,
    perks: [
      {
        id: 'l2_emoji',
        label: '150 Custom Emoji Slots',
        detail: 'Expand server custom emoji capacity up to 150 slots.',
        category: 'slots',
      },
      {
        id: 'l2_stickers',
        label: '30 Custom Sticker Slots',
        detail: 'Upload up to 30 custom stickers for members.',
        category: 'slots',
      },
      {
        id: 'l2_soundboard',
        label: '36 Soundboard Slots',
        detail: 'Unlock 36 live voice room soundboard clips.',
        category: 'audio',
      },
      {
        id: 'l2_server_banner',
        label: 'Server Banner',
        detail: 'Showcase a custom top header banner across your server.',
        category: 'branding',
      },
      {
        id: 'l2_role_icons',
        label: 'Custom Role Icons',
        detail: 'Upload and render custom badge icons on server roles.',
        category: 'roles',
      },
      {
        id: 'l2_hd_streaming',
        label: 'HD Streaming',
        detail: 'Enable 1080p 60fps HD screen & video sharing in voice rooms.',
        category: 'audio',
      },
      {
        id: 'l2_upload_50mb',
        label: '50 MB File Upload Limit',
        detail: 'Increase server attachment limit to 50 MB per upload.',
        category: 'uploads',
      },
      {
        id: 'l2_custom_invite_link',
        label: 'Custom Server Invite Link',
        detail: 'Claim a branded vanity invite slug for your server.',
        category: 'invites',
      },
      {
        id: 'l2_voice_256',
        label: '256 kbps Voice Audio Quality',
        detail: 'Broadcast voice audio at 256 kbps studio clarity.',
        category: 'audio',
      },
      {
        id: 'l2_animated_banner',
        label: 'Animated Server Banner',
        detail: 'Support animated GIF banners in the server header.',
        category: 'branding',
      },
    ],
  },
  {
    level: 3,
    name: 'Level 3',
    tagline: 'Peak capacity, 100 MB uploads & 384 kbps pro voice',
    requiredBoosts: 7,
    emojiSlots: 250,
    stickerSlots: 60,
    soundboardSlots: 48,
    uploadLimitMb: 100,
    voiceBitrateKbps: 384,
    perks: [
      {
        id: 'l3_emoji',
        label: '250 Custom Emoji Slots',
        detail: 'Full 250 custom emoji library capacity.',
        category: 'slots',
      },
      {
        id: 'l3_stickers',
        label: '60 Custom Sticker Slots',
        detail: 'Full 60 custom sticker pack capacity.',
        category: 'slots',
      },
      {
        id: 'l3_soundboard',
        label: '48 Soundboard Slots',
        detail: 'Maximum 48 voice room soundboard clip slots.',
        category: 'audio',
      },
      {
        id: 'l3_custom_icon',
        label: 'Custom Server Icon',
        detail: 'Full custom & animated icon suite with priority styling.',
        category: 'branding',
      },
      {
        id: 'l3_voice_384',
        label: '384 kbps Voice Audio Quality',
        detail: 'Maximum 384 kbps ultra-high fidelity voice audio.',
        category: 'audio',
      },
      {
        id: 'l3_custom_invite_link',
        label: 'Custom Invite Link',
        detail: 'Priority vanity invite link slug routing & branding.',
        category: 'invites',
      },
      {
        id: 'l3_upload_100mb',
        label: '100 MB File Upload Limit',
        detail: 'Maximum 100 MB server-wide file upload capacity.',
        category: 'uploads',
      },
      {
        id: 'l3_animated_banner',
        label: 'Animated Server Banner',
        detail: 'Full animated banner presentation on desktop & mobile.',
        category: 'branding',
      },
    ],
  },
] as const;

export interface AdditionalPerkDef {
  id: string;
  title: string;
  description: string;
  requiredLevel: TargetBoostLevelNumber;
  requiredBoosts: number;
  category: string;
}

export const ADDITIONAL_PERKS_CATALOG: readonly AdditionalPerkDef[] = [
  {
    id: 'premium_server_identity',
    title: 'Premium Server Identity',
    description: 'Unlock animated server emblems, boosted header badge, and highlighted community identity.',
    requiredLevel: 1,
    requiredBoosts: 2,
    category: 'Identity',
  },
  {
    id: 'server_tag_customization',
    title: 'Server Tag Customization',
    description: 'Unlock boosted Server Tag styling while keeping all custom icons, colors, and size settings intact.',
    requiredLevel: 1,
    requiredBoosts: 2,
    category: 'Server Tag',
  },
  {
    id: 'server_tag_badge_packs',
    title: 'Custom Server Tag Badge Packs',
    description: 'Unlock Volt Pulse (Level 1), Sovereign Crest (Level 2), and Apex Monolith (Level 3) badge packs.',
    requiredLevel: 1,
    requiredBoosts: 2,
    category: 'Badge Packs',
  },
  {
    id: 'additional_server_customization',
    title: 'Additional Server Customization',
    description: 'Enable custom Server Banner, Animated Banner, Custom Role Icons, and custom invite vanity URLs.',
    requiredLevel: 2,
    requiredBoosts: 5,
    category: 'Customization',
  },
  {
    id: 'premium_voice_hd_streaming',
    title: 'HD Streaming & 384 kbps Audio',
    description: 'Unlock HD 1080p screen streaming at Level 2 and ultra-crisp 384 kbps studio voice quality at Level 3.',
    requiredLevel: 2,
    requiredBoosts: 5,
    category: 'Voice & Media',
  },
] as const;

export type ServerTagBadgePackId = 'classic' | 'volt_pulse' | 'sovereign_crest' | 'apex_monolith';

export interface ServerTagBadgePackDef {
  id: ServerTagBadgePackId;
  name: string;
  description: string;
  requiredLevel: BoostLevelNumber;
  requiredBoosts: number;
  borderStyle: string;
  accentTint: string;
}

export const SERVER_TAG_BADGE_PACKS: readonly ServerTagBadgePackDef[] = [
  {
    id: 'classic',
    name: 'Classic Essential',
    description: 'Clean monochrome frame included for every server.',
    requiredLevel: 0,
    requiredBoosts: 0,
    borderStyle: '1px solid rgba(255,255,255,0.2)',
    accentTint: '#FFFFFF',
  },
  {
    id: 'volt_pulse',
    name: 'Volt Pulse Pack',
    description: 'Crisp luminous silver-violet rim & subtle kinetic sheen.',
    requiredLevel: 1,
    requiredBoosts: 2,
    borderStyle: '1px solid rgba(212,212,255,0.55)',
    accentTint: '#E0E7FF',
  },
  {
    id: 'sovereign_crest',
    name: 'Sovereign Crest Pack',
    description: 'Elevated metallic bevel highlight for boosted communities.',
    requiredLevel: 2,
    requiredBoosts: 5,
    borderStyle: '1px solid rgba(255,255,255,0.65)',
    accentTint: '#F5F5F5',
  },
  {
    id: 'apex_monolith',
    name: 'Apex Monolith Pack',
    description: 'Maximum prestige aura frame reserved for Level 3 servers.',
    requiredLevel: 3,
    requiredBoosts: 7,
    borderStyle: '1px solid rgba(255,255,255,0.85)',
    accentTint: '#FFFFFF',
  },
] as const;

export interface ServerBoostEntitlements {
  activatedLevel: BoostLevelNumber;
  maxEmojiSlots: number;
  maxStickerSlots: number;
  maxSoundboardSlots: number;
  animatedServerIcon: boolean;
  customServerIcon: boolean;
  customInviteBanner: boolean;
  serverBanner: boolean;
  animatedServerBanner: boolean;
  customRoleIcons: boolean;
  hdStreaming: boolean;
  maxUploadMb: number;
  maxUploadBytes: number;
  customInviteLink: boolean;
  voiceAudioBitrateKbps: number;
  serverTagCustomization: boolean;
  unlockedBadgePacks: ServerTagBadgePackId[];
}

export function computeBoostLevelFromCount(boostCount: number): BoostLevelNumber {
  const n = Number.isFinite(boostCount) ? Math.max(0, Math.floor(boostCount)) : 0;
  if (n >= 7) return 3;
  if (n >= 5) return 2;
  if (n >= 2) return 1;
  return 0;
}

export function getRequiredBoostsForLevel(level: TargetBoostLevelNumber): number {
  const found = BOOST_LEVEL_CONFIGS.find((c) => c.level === level);
  return found ? found.requiredBoosts : level === 1 ? 2 : level === 2 ? 5 : 7;
}

export interface ServerBoostProgress {
  activeBoosts: number;
  eligibleLevel: BoostLevelNumber;
  activatedLevel: BoostLevelNumber;
  currentLevel: BoostLevelNumber;
  nextLevel: TargetBoostLevelNumber | null;
  requiredForNext: number;
  boostsNeeded: number;
  progressPercent: number;
  isMaxLevel: boolean;
}

export function isActiveBoostRecord(row: { status?: unknown } | null | undefined): boolean {
  if (!row || typeof row !== 'object') return false;
  const raw = row.status;
  if (raw === null || raw === undefined || raw === '') return true;
  const normalized = String(raw).trim().toLowerCase();
  return normalized !== 'removed' && normalized !== 'expired' && normalized !== 'revoked';
}

export function parseBoostRecordQuantity(quantity: unknown): number {
  if (quantity === null || quantity === undefined || quantity === '') return 1;
  const num = Number(quantity);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.floor(num);
}

export function computeActiveBoostCountFromRows(
  rows: ReadonlyArray<{ id?: unknown; status?: unknown; quantity?: unknown }> | null | undefined
): number {
  if (!Array.isArray(rows) || rows.length === 0) return 0;
  const seenIds = new Set<string>();
  let total = 0;
  for (const row of rows) {
    if (!isActiveBoostRecord(row)) continue;
    const rawId = row?.id;
    if (typeof rawId === 'string' && rawId.trim()) {
      const id = rawId.trim();
      if (seenIds.has(id)) continue;
      seenIds.add(id);
    }
    total += parseBoostRecordQuantity(row?.quantity);
  }
  return Math.max(0, total);
}

export function computeActiveBoostCountByServer(
  rows: ReadonlyArray<{ id?: unknown; conversation_id?: unknown; status?: unknown; quantity?: unknown }> | null | undefined
): Map<string, number> {
  const counts = new Map<string, number>();
  if (!Array.isArray(rows) || rows.length === 0) return counts;
  const seenIds = new Set<string>();
  for (const row of rows) {
    if (!isActiveBoostRecord(row)) continue;
    const cid = typeof row?.conversation_id === 'string' ? row.conversation_id.trim() : '';
    if (!cid) continue;
    const rawId = row?.id;
    if (typeof rawId === 'string' && rawId.trim()) {
      const id = rawId.trim();
      if (seenIds.has(id)) continue;
      seenIds.add(id);
    }
    const qty = parseBoostRecordQuantity(row?.quantity);
    if (qty > 0) {
      counts.set(cid, (counts.get(cid) ?? 0) + qty);
    }
  }
  return counts;
}

export function getNextBoostLevelInfo(boostCount: number): {
  eligibleLevel: BoostLevelNumber;
  nextLevel: TargetBoostLevelNumber | null;
  requiredForNext: number;
  boostsNeeded: number;
  progressPercent: number;
} {
  const safeCount = Math.max(0, Math.floor(Number.isFinite(boostCount) ? boostCount : 0));
  const eligibleLevel = computeBoostLevelFromCount(safeCount);
  if (eligibleLevel >= 3) {
    const maxRequired = getRequiredBoostsForLevel(3);
    return {
      eligibleLevel: 3,
      nextLevel: null,
      requiredForNext: maxRequired,
      boostsNeeded: 0,
      progressPercent: 100,
    };
  }
  const nextLevel = (eligibleLevel + 1) as TargetBoostLevelNumber;
  const requiredForNext = getRequiredBoostsForLevel(nextLevel);
  const progressPercent = Math.min(100, Math.max(0, Math.round((safeCount / requiredForNext) * 100)));
  return {
    eligibleLevel,
    nextLevel,
    requiredForNext,
    boostsNeeded: Math.max(0, requiredForNext - safeCount),
    progressPercent,
  };
}

export function computeServerBoostProgress(
  activeBoostCount: number,
  rawActivatedLevel?: number | null
): ServerBoostProgress {
  const activeBoosts = Math.max(0, Math.floor(Number.isFinite(activeBoostCount) ? activeBoostCount : 0));
  const nextInfo = getNextBoostLevelInfo(activeBoosts);
  const activatedLevel =
    typeof rawActivatedLevel === 'number' && Number.isFinite(rawActivatedLevel)
      ? (Math.max(0, Math.min(nextInfo.eligibleLevel, Math.floor(rawActivatedLevel))) as BoostLevelNumber)
      : (0 as BoostLevelNumber);
  return {
    activeBoosts,
    eligibleLevel: nextInfo.eligibleLevel,
    activatedLevel,
    currentLevel: activatedLevel,
    nextLevel: nextInfo.nextLevel,
    requiredForNext: nextInfo.requiredForNext,
    boostsNeeded: nextInfo.boostsNeeded,
    progressPercent: nextInfo.progressPercent,
    isMaxLevel: nextInfo.nextLevel === null,
  };
}

export function getServerBoostEntitlements(rawActivatedLevel: number | null | undefined): ServerBoostEntitlements {
  const level = Math.max(0, Math.min(3, Math.floor(Number(rawActivatedLevel) || 0))) as BoostLevelNumber;
  if (level >= 3) {
    return {
      activatedLevel: 3,
      maxEmojiSlots: 250,
      maxStickerSlots: 60,
      maxSoundboardSlots: 48,
      animatedServerIcon: true,
      customServerIcon: true,
      customInviteBanner: true,
      serverBanner: true,
      animatedServerBanner: true,
      customRoleIcons: true,
      hdStreaming: true,
      maxUploadMb: 100,
      maxUploadBytes: 100 * 1024 * 1024,
      customInviteLink: true,
      voiceAudioBitrateKbps: 384,
      serverTagCustomization: true,
      unlockedBadgePacks: ['classic', 'volt_pulse', 'sovereign_crest', 'apex_monolith'],
    };
  }
  if (level === 2) {
    return {
      activatedLevel: 2,
      maxEmojiSlots: 150,
      maxStickerSlots: 30,
      maxSoundboardSlots: 36,
      animatedServerIcon: true,
      customServerIcon: true,
      customInviteBanner: true,
      serverBanner: true,
      animatedServerBanner: true,
      customRoleIcons: true,
      hdStreaming: true,
      maxUploadMb: 50,
      maxUploadBytes: 50 * 1024 * 1024,
      customInviteLink: true,
      voiceAudioBitrateKbps: 256,
      serverTagCustomization: true,
      unlockedBadgePacks: ['classic', 'volt_pulse', 'sovereign_crest'],
    };
  }
  if (level === 1) {
    return {
      activatedLevel: 1,
      maxEmojiSlots: 100,
      maxStickerSlots: 15,
      maxSoundboardSlots: 24,
      animatedServerIcon: true,
      customServerIcon: true,
      customInviteBanner: true,
      serverBanner: false,
      animatedServerBanner: false,
      customRoleIcons: false,
      hdStreaming: false,
      maxUploadMb: 25,
      maxUploadBytes: 25 * 1024 * 1024,
      customInviteLink: false,
      voiceAudioBitrateKbps: 128,
      serverTagCustomization: true,
      unlockedBadgePacks: ['classic', 'volt_pulse'],
    };
  }
  return {
    activatedLevel: 0,
    maxEmojiSlots: BOOST_BASE_ENTITLEMENTS.emojiSlots,
    maxStickerSlots: BOOST_BASE_ENTITLEMENTS.stickerSlots,
    maxSoundboardSlots: BOOST_BASE_ENTITLEMENTS.soundboardSlots,
    animatedServerIcon: false,
    customServerIcon: false,
    customInviteBanner: false,
    serverBanner: false,
    animatedServerBanner: false,
    customRoleIcons: false,
    hdStreaming: false,
    maxUploadMb: BOOST_BASE_ENTITLEMENTS.uploadLimitMb,
    maxUploadBytes: BOOST_BASE_ENTITLEMENTS.uploadLimitBytes,
    customInviteLink: false,
    voiceAudioBitrateKbps: BOOST_BASE_ENTITLEMENTS.voiceBitrateKbps,
    serverTagCustomization: false,
    unlockedBadgePacks: ['classic'],
  };
}

export function canActivateBoostLevel(
  targetLevel: TargetBoostLevelNumber,
  activeBoostCount: number,
  currentActivatedLevel: number
):
  | { ok: true; requiredBoosts: number }
  | { ok: false; code: 'ALREADY_ACTIVATED' | 'PREREQUISITE_REQUIRED' | 'INSUFFICIENT_BOOSTS'; message: string } {
  const safeActive = Math.max(0, Math.floor(Number.isFinite(activeBoostCount) ? activeBoostCount : 0));
  const safeActivated = Math.max(0, Math.min(3, Math.floor(Number(currentActivatedLevel) || 0)));
  const requiredBoosts = getRequiredBoostsForLevel(targetLevel);

  if (safeActivated >= targetLevel) {
    return {
      ok: false,
      code: 'ALREADY_ACTIVATED',
      message: `Level ${targetLevel} is already activated.`,
    };
  }
  if (targetLevel > 1 && safeActivated < targetLevel - 1) {
    return {
      ok: false,
      code: 'PREREQUISITE_REQUIRED',
      message: `You must activate Level ${targetLevel - 1} first.`,
    };
  }
  if (safeActive < requiredBoosts) {
    return {
      ok: false,
      code: 'INSUFFICIENT_BOOSTS',
      message: `Level ${targetLevel} requires ${requiredBoosts} active boosts (currently ${safeActive}).`,
    };
  }
  return { ok: true, requiredBoosts };
}

export function getEffectiveServerUploadLimitBytes(
  activatedLevel: number | null | undefined,
  userShardsTier: ShardsTier = 'free'
): number {
  const entitlements = getServerBoostEntitlements(activatedLevel);
  if (userShardsTier === 'shards') {
    return Math.max(entitlements.maxUploadBytes, 2 * 1024 * 1024 * 1024);
  }
  if (userShardsTier === 'basic') {
    return Math.max(entitlements.maxUploadBytes, 550 * 1024 * 1024);
  }
  return entitlements.maxUploadBytes;
}

export function isValidCustomInviteSlug(slug: string): boolean {
  return /^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/.test(slug.trim().toLowerCase());
}

export function isAnimatedGifUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  return /\.gif(?:$|\?)/i.test(url.trim()) || url.trim().toLowerCase().startsWith('data:image/gif');
}
