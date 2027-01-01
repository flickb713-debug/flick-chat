import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  GroupChannelType,
  GroupPermissionKey,
  GroupPermissions,
  GroupRole,
} from '../src/types/flick.ts';
import {
  resolveChannelPermissions,
  sanitizeOverrideMap,
  type ChannelPermissionOverrideRecord,
} from '../src/lib/channelPermissions.ts';
import {
  computeEffectiveAuthorityScore,
  computeRealRoleMemberCounts,
  isEveryoneRole,
} from '../src/lib/rolePermissions.ts';
import { isBlockedPair, sendPushToUser } from './pushService.ts';
import { getTierEntitlements } from '../src/lib/shardsConfig.ts';
import { resolveUserEffectiveShardsTier } from './shardsRouter.ts';
import { resolveChatMediaAssetUrlsBatch } from './mediaUrlHelper.ts';
import { registerServerTemplateRoutes } from './serverTemplatesRouter.ts';
import { emitOfficialBotEvent } from './officialBotService.ts';
import { mountCommandsAndEconomyRoutes } from './commandsEconomyRouter.ts';
import { sanitizeServerTagSizeConfig } from '../src/lib/displayTags.ts';
import {
  ANNUAL_MONTHLY_BOOST_CREDITS,
  BOOST_ACQUIRE_COIN_COST,
  SHARDS_BONUS_BOOSTS,
  canActivateBoostLevel,
  computeActiveBoostCountByServer,
  computeActiveBoostCountFromRows,
  computeBoostLevelFromCount,
  computeNextMonthlyRenewalIso,
  computeServerBoostProgress,
  getBillingMonthKey,
  getServerBoostEntitlements,
  isActiveBoostRecord,
  isAnimatedGifUrl,
  isValidCustomInviteSlug,
  parseBoostRecordQuantity,
  type BoostLevelNumber,
  type ServerTagBadgePackId,
  type TargetBoostLevelNumber,
} from '../src/lib/serverBoostConfig.ts';
import {
  formatEventMessageForDelivery,
  mergeEventMessageSettings,
  normalizeEventConfig,
  resolveMessageVariables,
  sanitizeMessageSettingsPatch,
  type MessageEventKey,
  type MessageVariableContext,
} from '../src/lib/messageSettings.ts';

const DEFAULT_CANONICAL_APP_URL = 'https://flick-chat.ethiodeploy.app';

export function buildCanonicalInviteUrlForServer(token: string): string {
  const clean = String(token || '').trim();
  if (!clean) return '';
  const candidates = [process.env.PUBLIC_APP_URL, process.env.APP_URL];
  let base = DEFAULT_CANONICAL_APP_URL;
  for (const raw of candidates) {
    if (!raw || typeof raw !== 'string') continue;
    const trimmed = raw.trim().replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(trimmed)) continue;
    try {
      const host = new URL(trimmed).host;
      if (!/^(?:ais-dev-|ais-pre-|localhost\b|127\.0\.0\.1\b|0\.0\.0\.0\b)/i.test(host)) {
        base = trimmed;
        break;
      }
    } catch {
      // ignore malformed URL
    }
  }
  return `${base}/invite/${encodeURIComponent(clean)}`;
}

export function isMissingMigration041Error(err: unknown): boolean {
  const msg = String((err as { message?: unknown })?.message ?? err ?? '').toLowerCase();
  return (
    msg.includes('welcome_templates') ||
    msg.includes('welcome_random_enabled') ||
    msg.includes('inactive_warning_seconds') ||
    msg.includes('inactive_auto_archive') ||
    msg.includes('automod_config') ||
    msg.includes('speech_alerts_config') ||
    msg.includes('group_security_alerts') ||
    msg.includes('previous_notify_level') ||
    msg.includes('is_restricted') ||
    msg.includes('is_archived')
  );
}

export function isMissingMigration028Error(err: unknown): boolean {
  const msg = String((err as { message?: unknown })?.message ?? err ?? '').toLowerCase();
  return (
    msg.includes('channel_permission_overrides') ||
    msg.includes('notify_default') ||
    msg.includes('sync_permissions') ||
    msg.includes('icon_emoji') ||
    msg.includes('is_private') ||
    (msg.includes('does not exist') && msg.includes('group_categories'))
  );
}

export function isMissingMigration053Error(err: unknown): boolean {
  const msg = String((err as { message?: unknown })?.message ?? err ?? '').toLowerCase();
  return (
    msg.includes('icon_url') ||
    msg.includes('is_booster_role') ||
    msg.includes('booster_owner_id') ||
    msg.includes('shards_plan_gifts')
  );
}

const BOOSTER_ROLE_ALLOWED_PERMISSIONS = new Set<string>([
  'view_channels',
  'send_messages',
  'read_messages',
  'edit_messages',
  'attach_files',
  'embed_links',
  'add_reactions',
  'use_emojis',
  'connect_voice',
  'speak_voice',
  'change_nicknames',
  'invite_members',
]);

function extractUnauthorizedBoosterPermissions(rawPerms: unknown): string[] {
  if (!rawPerms || typeof rawPerms !== 'object') return [];
  const disallowed: string[] = [];
  for (const [key, val] of Object.entries(rawPerms as Record<string, unknown>)) {
    if (val === true && !BOOSTER_ROLE_ALLOWED_PERMISSIONS.has(key)) {
      disallowed.push(key);
    }
  }
  return disallowed;
}

function buildSafeBoosterPermissions(rawPerms: unknown): Record<string, boolean> {
  const clean: Record<string, boolean> = {
    view_channels: true,
    send_messages: true,
    read_messages: true,
    edit_messages: true,
    attach_files: true,
    embed_links: true,
    add_reactions: true,
    use_emojis: true,
    connect_voice: true,
    speak_voice: true,
  };
  if (rawPerms && typeof rawPerms === 'object') {
    for (const [key, val] of Object.entries(rawPerms as Record<string, unknown>)) {
      if (BOOSTER_ROLE_ALLOWED_PERMISSIONS.has(key) && typeof val === 'boolean') {
        clean[key] = val;
      }
    }
  }
  return clean;
}

export function isMissingMigration029Error(err: unknown): boolean {
  const msg = String((err as { message?: unknown })?.message ?? err ?? '').toLowerCase();
  return (
    msg.includes('inactive_channel_id') ||
    msg.includes('inactive_timeout_seconds') ||
    msg.includes('system_channel_id') ||
    msg.includes('system_welcome_messages') ||
    msg.includes('system_welcome_stickers') ||
    msg.includes('system_boost_messages') ||
    msg.includes('system_setup_tips') ||
    msg.includes('show_boost_progress_bar') ||
    msg.includes('community_enabled') ||
    msg.includes('display_separately') ||
    msg.includes('allow_mention') ||
    msg.includes('creator_id')
  );
}

export interface GroupsVerifiedUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
  role?: string | null;
}

export interface GroupsAuthenticatedRequest extends Request {
  firebaseUser?: GroupsVerifiedUser;
}

export const ALL_PERMISSION_KEYS: GroupPermissionKey[] = [
  'manage_messages',
  'delete_messages',
  'pin_messages',
  'manage_members',
  'invite_members',
  'kick_members',
  'ban_members',
  'manage_channels',
  'manage_roles',
  'edit_group_info',
  'manage_group_settings',
  'manage_announcements',
  'view_audit_log',
  'mute_members',
  'manage_community',
  'manage_banner',
  'manage_logo',
  'create_channels',
  'delete_channels',
  'manage_categories',
  'manage_invites',
  'manage_events',
  'manage_voice_rooms',
  'manage_automod',
  'manage_security',
  // Extended canonical 28-permission keys
  'view_channels',
  'change_nicknames',
  'send_messages',
  'read_messages',
  'edit_messages',
  'attach_files',
  'embed_links',
  'add_reactions',
  'use_emojis',
  'connect_voice',
  'speak_voice',
  'voice_mute_members',
  'voice_deafen_members',
  'voice_move_members',
  'administrator',
  'manage_webhooks',
  'mention_everyone',
  'create_polls',
  'manage_polls',
];

export const DEFAULT_ROLE_PERMISSIONS: Record<GroupRole, GroupPermissions> = {
  owner: {
    manage_messages: true,
    delete_messages: true,
    pin_messages: true,
    manage_members: true,
    invite_members: true,
    kick_members: true,
    ban_members: true,
    manage_channels: true,
    manage_roles: true,
    edit_group_info: true,
    manage_group_settings: true,
    manage_announcements: true,
    view_audit_log: true,
    mute_members: true,
    manage_community: true,
    manage_banner: true,
    manage_logo: true,
    create_channels: true,
    delete_channels: true,
    manage_categories: true,
    manage_invites: true,
    manage_events: true,
    manage_voice_rooms: true,
    manage_automod: true,
    manage_security: true,
    view_channels: true,
    change_nicknames: true,
    send_messages: true,
    read_messages: true,
    edit_messages: true,
    attach_files: true,
    embed_links: true,
    add_reactions: true,
    use_emojis: true,
    connect_voice: true,
    speak_voice: true,
    voice_mute_members: true,
    voice_deafen_members: true,
    voice_move_members: true,
    administrator: true,
    manage_webhooks: true,
    mention_everyone: true,
    create_polls: true,
    manage_polls: true,
  },
  admin: {
    manage_messages: true,
    delete_messages: true,
    pin_messages: true,
    manage_members: true,
    invite_members: true,
    kick_members: true,
    ban_members: true,
    manage_channels: true,
    manage_roles: true,
    edit_group_info: true,
    manage_group_settings: true,
    manage_announcements: true,
    view_audit_log: true,
    mute_members: true,
    manage_community: true,
    manage_banner: true,
    manage_logo: true,
    create_channels: true,
    delete_channels: true,
    manage_categories: true,
    manage_invites: true,
    manage_events: true,
    manage_voice_rooms: true,
    manage_automod: true,
    manage_security: true,
    view_channels: true,
    change_nicknames: true,
    send_messages: true,
    read_messages: true,
    edit_messages: true,
    attach_files: true,
    embed_links: true,
    add_reactions: true,
    use_emojis: true,
    connect_voice: true,
    speak_voice: true,
    voice_mute_members: true,
    voice_deafen_members: true,
    voice_move_members: true,
    administrator: true,
    manage_webhooks: true,
    mention_everyone: true,
    create_polls: true,
    manage_polls: true,
  },
  moderator: {
    manage_messages: true,
    delete_messages: true,
    pin_messages: true,
    manage_members: true,
    invite_members: true,
    kick_members: true,
    ban_members: false,
    manage_channels: false,
    manage_roles: false,
    edit_group_info: false,
    manage_group_settings: false,
    manage_announcements: true,
    view_audit_log: true,
    mute_members: true,
    manage_community: false,
    manage_banner: false,
    manage_logo: false,
    create_channels: false,
    delete_channels: false,
    manage_categories: false,
    manage_invites: true,
    manage_events: true,
    manage_voice_rooms: true,
    manage_automod: true,
    manage_security: false,
    view_channels: true,
    change_nicknames: true,
    send_messages: true,
    read_messages: true,
    edit_messages: true,
    attach_files: true,
    embed_links: true,
    add_reactions: true,
    use_emojis: true,
    connect_voice: true,
    speak_voice: true,
    voice_mute_members: true,
    voice_deafen_members: true,
    voice_move_members: true,
    administrator: false,
    manage_webhooks: false,
    mention_everyone: true,
    create_polls: true,
    manage_polls: true,
  },
  staff: {
    manage_messages: false,
    delete_messages: false,
    pin_messages: true,
    manage_members: false,
    invite_members: true,
    kick_members: false,
    ban_members: false,
    manage_channels: false,
    manage_roles: false,
    edit_group_info: false,
    manage_group_settings: false,
    manage_announcements: true,
    view_audit_log: false,
    mute_members: false,
    manage_community: false,
    manage_banner: false,
    manage_logo: false,
    create_channels: false,
    delete_channels: false,
    manage_categories: false,
    manage_invites: true,
    manage_events: true,
    manage_voice_rooms: false,
    manage_automod: false,
    manage_security: false,
    view_channels: true,
    change_nicknames: true,
    send_messages: true,
    read_messages: true,
    edit_messages: true,
    attach_files: true,
    embed_links: true,
    add_reactions: true,
    use_emojis: true,
    connect_voice: true,
    speak_voice: true,
    voice_mute_members: false,
    voice_deafen_members: false,
    voice_move_members: false,
    administrator: false,
    manage_webhooks: false,
    mention_everyone: false,
    create_polls: true,
    manage_polls: true,
  },
  member: {
    manage_messages: false,
    delete_messages: false,
    pin_messages: false,
    manage_members: false,
    invite_members: false,
    kick_members: false,
    ban_members: false,
    manage_channels: false,
    manage_roles: false,
    edit_group_info: false,
    manage_group_settings: false,
    manage_announcements: false,
    view_audit_log: false,
    mute_members: false,
    manage_community: false,
    manage_banner: false,
    manage_logo: false,
    create_channels: false,
    delete_channels: false,
    manage_categories: false,
    manage_invites: false,
    manage_events: false,
    manage_voice_rooms: false,
    manage_automod: false,
    manage_security: false,
    view_channels: true,
    change_nicknames: false,
    send_messages: true,
    read_messages: true,
    edit_messages: true,
    attach_files: true,
    embed_links: true,
    add_reactions: true,
    use_emojis: true,
    connect_voice: true,
    speak_voice: true,
    voice_mute_members: false,
    voice_deafen_members: false,
    voice_move_members: false,
    administrator: false,
    manage_webhooks: false,
    mention_everyone: false,
    create_polls: true,
    manage_polls: false,
  },
};

export const ROLE_RANK: Record<GroupRole, number> = {
  owner: 100,
  admin: 80,
  moderator: 60,
  staff: 40,
  member: 10,
};

export function normalizePermissions(raw: unknown, fallbackRole: GroupRole = 'member'): GroupPermissions {
  const base = { ...DEFAULT_ROLE_PERMISSIONS[fallbackRole] };
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;
  for (const key of ALL_PERMISSION_KEYS) {
    if (typeof obj[key] === 'boolean') {
      base[key] = obj[key] as boolean;
    }
  }
  return base;
}

export function computeEffectivePermissions(params: {
  role: GroupRole;
  canPostAnnouncements?: boolean;
  everyoneRoleRow?: { permissions?: unknown } | null;
  systemRoleRow?: { permissions?: unknown } | null;
  customRoleRow?: { permissions?: unknown } | null;
  additionalRoleRows?: Array<{ permissions?: unknown }>;
}): GroupPermissions {
  if (params.role === 'owner') {
    return { ...DEFAULT_ROLE_PERMISSIONS.owner };
  }

  // Start from @everyone base role permissions (member baseline)
  const everyoneBase = normalizePermissions(params.everyoneRoleRow?.permissions, 'member');
  const sysPerms =
    params.role === 'member'
      ? everyoneBase
      : normalizePermissions(params.systemRoleRow?.permissions, params.role);

  const merged: GroupPermissions = { ...everyoneBase };
  const combineRow = (rowPerms: GroupPermissions) => {
    for (const key of ALL_PERMISSION_KEYS) {
      merged[key] = Boolean(merged[key] || rowPerms[key]);
    }
  };

  if (params.role !== 'member') {
    combineRow(sysPerms);
  }
  if (params.customRoleRow?.permissions) {
    combineRow(normalizePermissions(params.customRoleRow.permissions, 'member'));
  }
  if (Array.isArray(params.additionalRoleRows)) {
    for (const extra of params.additionalRoleRows) {
      if (extra?.permissions) {
        combineRow(normalizePermissions(extra.permissions, 'member'));
      }
    }
  }
  if (params.canPostAnnouncements) {
    merged.manage_announcements = true;
  }

  // Administrator permission grants full group permissions & bypasses channel restrictions
  if (merged.administrator) {
    return { ...DEFAULT_ROLE_PERMISSIONS.admin, administrator: true };
  }

  // Map legacy umbrella permissions to granular Migration 027 permissions if explicitly absent
  const sysObj = (params.systemRoleRow?.permissions ?? {}) as Record<string, unknown>;
  const customObj = (params.customRoleRow?.permissions ?? {}) as Record<string, unknown>;
  const hasExplicit = (k: GroupPermissionKey) => typeof sysObj[k] === 'boolean' || typeof customObj[k] === 'boolean';
  if (merged.manage_channels) {
    if (!hasExplicit('create_channels')) merged.create_channels = true;
    if (!hasExplicit('delete_channels')) merged.delete_channels = true;
    if (!hasExplicit('manage_categories')) merged.manage_categories = true;
    if (!hasExplicit('manage_voice_rooms')) merged.manage_voice_rooms = true;
  }
  if (merged.edit_group_info) {
    if (!hasExplicit('manage_banner')) merged.manage_banner = true;
    if (!hasExplicit('manage_logo')) merged.manage_logo = true;
  }
  if (merged.manage_group_settings) {
    if (!hasExplicit('manage_community')) merged.manage_community = true;
    if (!hasExplicit('manage_security')) merged.manage_security = true;
  }
  if (merged.invite_members && !hasExplicit('manage_invites')) {
    merged.manage_invites = true;
  }
  return merged;
}

export function isMissingMigration009TableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown };
  const code = typeof e.code === 'string' ? e.code : '';
  const msg = typeof e.message === 'string' ? e.message.toLowerCase() : '';
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

export function isMissingMigration027Error(err: unknown): boolean {
  return isMissingMigration009TableError(err);
}

export function isChannelTypeConstraintError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown; details?: unknown };
  const code = typeof e.code === 'string' ? e.code : '';
  const msg = `${typeof e.message === 'string' ? e.message : ''} ${typeof e.details === 'string' ? e.details : ''}`.toLowerCase();
  return (
    code === '23514' ||
    msg.includes('channel_type') ||
    msg.includes('group_channels_channel_type_check') ||
    msg.includes('check constraint') ||
    msg.includes('memes')
  );
}

export function computeBoostLevel(boostCount: number): number {
  return computeBoostLevelFromCount(boostCount);
}

export function resolveServerActivatedBoostLevel(groupRow: Record<string, any> | null | undefined): BoostLevelNumber {
  const boostCount = Number(groupRow?.boost_count ?? 0);
  const eligible = computeBoostLevelFromCount(boostCount);
  if (typeof groupRow?.activated_boost_level === 'number' && Number.isFinite(groupRow.activated_boost_level)) {
    return Math.max(0, Math.min(eligible, Math.floor(groupRow.activated_boost_level))) as BoostLevelNumber;
  }
  return 0;
}

export function isMissingMigration052Error(err: unknown): boolean {
  const msg = String((err as { message?: unknown })?.message ?? err ?? '').toLowerCase();
  return (
    msg.includes('user_boost_balances') ||
    msg.includes('boost_transactions') ||
    msg.includes('boost_level_activations') ||
    msg.includes('community_soundboard') ||
    msg.includes('activated_boost_level') ||
    msg.includes('custom_invite_slug') ||
    msg.includes('invite_banner_url') ||
    msg.includes('voice_bitrate_kbps') ||
    msg.includes('hd_streaming_enabled') ||
    msg.includes('server_tag_badge_pack') ||
    msg.includes('boost_acquire_with_coins') ||
    msg.includes('boost_allocate_to_server') ||
    msg.includes('boost_remove_from_server') ||
    msg.includes('boost_activate_server_level')
  );
}

function isSafeHttpUrl(url: unknown): string | null {
  if (typeof url !== 'string' || !url.trim()) return null;
  const trimmed = url.trim();
  if (trimmed.startsWith('/src/assets/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? trimmed : null;
  } catch {
    return null;
  }
}

function slugify(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'channel';
}

function makeInviteToken(): string {
  return 'FLK-' + crypto.randomBytes(10).toString('hex').toUpperCase();
}

// Sliding-window rate limiter per user+action
const rateBuckets = new Map<string, number[]>();

export function checkSlidingRateLimit(
  bucketKey: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const prev = rateBuckets.get(bucketKey) ?? [];
  const valid = prev.filter((ts) => now - ts < windowMs);
  if (valid.length >= maxRequests) {
    const oldest = valid[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    rateBuckets.set(bucketKey, valid);
    return { allowed: false, retryAfterSec };
  }
  valid.push(now);
  rateBuckets.set(bucketKey, valid);
  return { allowed: true, retryAfterSec: 0 };
}

export function resetRateLimitsForTests() {
  rateBuckets.clear();
}

export interface GroupsRouterDeps {
  authMiddleware: (
    req: GroupsAuthenticatedRequest,
    res: Response,
    next: NextFunction
  ) => Promise<void> | void;
  resolveSupabaseAdmin: () => SupabaseClient | null;
  isVerifiedPlatformAdmin: (
    fbUser: GroupsVerifiedUser,
    supabaseAdmin: SupabaseClient | null
  ) => Promise<boolean>;
  optionalAuthUser?: (req: Request) => Promise<GroupsVerifiedUser | null>;
  hasFirebaseAdminCredential?: () => boolean;
}

const VALID_ROLES = new Set<GroupRole>(['owner', 'admin', 'moderator', 'staff', 'member']);
const VALID_CHANNEL_TYPES = new Set<GroupChannelType>([
  'general',
  'text',
  'announcement',
  'media',
  'memes',
  'staff',
  'voice',
]);
const VALID_CATEGORIES = new Set([
  'Gaming',
  'Esports',
  'FPS',
  'MOBA',
  'RPG',
  'Battle Royale',
  'Streaming',
  'Community',
  'School Club',
  'Study Group',
  'Artists & Creators',
  'Local Community',
  'TikTok',
  'Friends',
  'Private',
  'Public',
  'Custom',
]);
const VALID_COMMUNITY_TYPES = new Set([
  'create_my_own',
  'tiktok',
  'friends',
  'gaming',
  'school_club',
  'study_group',
  'artists_creators',
  'local_community',
  'private',
  'public',
  'custom',
]);

export function createGroupsRouter(deps: GroupsRouterDeps) {
  const router = express.Router();

  async function resolveCallerProfile(req: GroupsAuthenticatedRequest, supabase: SupabaseClient) {
    const fbUser = req.firebaseUser;
    if (!fbUser) return null;
    const colsWithUsername = 'id, display_name, username, avatar_url, app_role, status, firebase_uid, email';
    const colsLegacy = 'id, display_name, flick_id, avatar_url, app_role, status, firebase_uid, email';

    const primary = await supabase
      .from('profiles')
      .select(colsWithUsername)
      .eq('firebase_uid', fbUser.uid)
      .maybeSingle();

    if (!primary.error && primary.data) {
      return primary.data as {
        id: string;
        display_name: string;
        username?: string | null;
        flick_id?: string | null;
        avatar_url?: string | null;
        app_role?: string | null;
        status?: string;
      };
    }

    if (primary.error && isMissingMigration009TableError(primary.error)) {
      const legacy = await supabase
        .from('profiles')
        .select(colsLegacy)
        .eq('firebase_uid', fbUser.uid)
        .maybeSingle();
      if (!legacy.error && legacy.data) {
        return legacy.data as {
          id: string;
          display_name: string;
          username?: string | null;
          flick_id?: string | null;
          avatar_url?: string | null;
          app_role?: string | null;
          status?: string;
        };
      }
    }

    if (fbUser.emailVerified && fbUser.email) {
      let byEmailRes = await supabase
        .from('profiles')
        .select(colsWithUsername)
        .ilike('email', fbUser.email.trim())
        .limit(1)
        .maybeSingle();

      if (byEmailRes.error && isMissingMigration009TableError(byEmailRes.error)) {
        byEmailRes = (await supabase
          .from('profiles')
          .select(colsLegacy)
          .ilike('email', fbUser.email.trim())
          .limit(1)
          .maybeSingle()) as unknown as typeof byEmailRes;
      }

      const byEmail = byEmailRes.data;
      if (!byEmailRes.error && byEmail && (!byEmail.firebase_uid || byEmail.firebase_uid === fbUser.uid)) {
        if (!byEmail.firebase_uid) {
          await supabase
            .from('profiles')
            .update({ firebase_uid: fbUser.uid })
            .eq('id', byEmail.id);
        }
        return byEmail as {
          id: string;
          display_name: string;
          username?: string | null;
          flick_id?: string | null;
          avatar_url?: string | null;
          app_role?: string | null;
          status?: string;
        };
      }
    }

    return null;
  }

  async function getGroupContext(
    supabase: SupabaseClient,
    groupId: string,
    callerId: string
  ): Promise<{
    group: Record<string, any> | null;
    member: Record<string, any> | null;
    roles: Array<Record<string, any>>;
    permissions: GroupPermissions;
    isBanned: boolean;
  }> {
    const { data: group } = await supabase
      .from('conversations')
      .select('*')
      .eq('id', groupId)
      .eq('type', 'group')
      .maybeSingle();

    if (!group) {
      return {
        group: null,
        member: null,
        roles: [],
        permissions: { ...DEFAULT_ROLE_PERMISSIONS.member },
        isBanned: false,
      };
    }

    const [{ data: member }, rolesRes, banRes] = await Promise.all([
      supabase
        .from('conversation_members')
        .select('*')
        .eq('conversation_id', groupId)
        .eq('user_id', callerId)
        .maybeSingle(),
      supabase.from('group_roles').select('*').eq('conversation_id', groupId).order('position', { ascending: true }),
      supabase
        .from('group_bans')
        .select('id')
        .eq('conversation_id', groupId)
        .eq('user_id', callerId)
        .maybeSingle(),
    ]);

    const roles = rolesRes.error ? [] : ((rolesRes.data ?? []) as Array<Record<string, any>>);
    const isBanned = !banRes.error && Boolean(banRes.data);
    const isCreatorOwner = group.created_by === callerId;

    if (isBanned) {
      return {
        group,
        member: member ?? null,
        roles,
        permissions: { ...DEFAULT_ROLE_PERMISSIONS.member },
        isBanned,
      };
    }

    let resolvedMember = member;
    if (isCreatorOwner && (!resolvedMember || resolvedMember.role !== 'owner')) {
      const { data: repaired } = await supabase
        .from('conversation_members')
        .upsert(
          {
            conversation_id: groupId,
            user_id: callerId,
            role: 'owner',
            can_post_announcements: true,
          },
          { onConflict: 'conversation_id,user_id' }
        )
        .select('*')
        .maybeSingle();
      resolvedMember = repaired ?? {
        conversation_id: groupId,
        user_id: callerId,
        role: 'owner',
        can_post_announcements: true,
      };
    }

    if (!resolvedMember) {
      return {
        group,
        member: null,
        roles,
        permissions: { ...DEFAULT_ROLE_PERMISSIONS.member },
        isBanned: false,
      };
    }

    const normalizedRawRole =
      typeof resolvedMember.role === 'string'
        ? resolvedMember.role.trim().toLowerCase()
        : 'member';
    const roleSlug = (
      isCreatorOwner
        ? 'owner'
        : VALID_ROLES.has(normalizedRawRole as GroupRole)
        ? normalizedRawRole
        : 'member'
    ) as GroupRole;
    const everyoneRoleRow = roles.find((r) => isEveryoneRole(r as { slug?: string; name?: string })) ?? null;
    const systemRoleRow = roles.find((r) => r.slug === roleSlug) ?? null;
    const customRoleRow = resolvedMember.custom_role_id
      ? roles.find((r) => r.id === resolvedMember.custom_role_id) ?? null
      : null;
    const additionalRoleIds = Array.isArray(resolvedMember.additional_role_ids)
      ? (resolvedMember.additional_role_ids as string[])
      : [];
    const additionalRoleRows = additionalRoleIds
      .map((rid) => roles.find((r) => r.id === rid))
      .filter(Boolean) as Array<Record<string, any>>;

    const permissions = computeEffectivePermissions({
      role: roleSlug,
      canPostAnnouncements: Boolean(resolvedMember.can_post_announcements),
      everyoneRoleRow,
      systemRoleRow,
      customRoleRow,
      additionalRoleRows,
    });

    return { group, member: { ...resolvedMember, role: roleSlug }, roles, permissions, isBanned };
  }

  async function recordAudit(
    supabase: SupabaseClient,
    params: {
      conversationId: string;
      actorId: string;
      action: string;
      targetType: string;
      targetId?: string | null;
      details?: Record<string, unknown>;
    }
  ) {
    try {
      await supabase.from('group_audit_logs').insert({
        conversation_id: params.conversationId,
        actor_id: params.actorId,
        action: params.action,
        target_type: params.targetType,
        target_id: params.targetId ?? null,
        details: params.details ?? {},
      });
    } catch {
      // Non-fatal if Migration 009 hasn't been applied yet
    }
  }

  async function recordSecurityAlert(
    supabase: SupabaseClient,
    params: {
      conversationId: string;
      userId?: string | null;
      alertType: string;
      severity?: 'low' | 'medium' | 'high' | 'critical';
      title: string;
      details?: Record<string, unknown>;
    }
  ) {
    try {
      await supabase.from('group_security_alerts').insert({
        conversation_id: params.conversationId,
        user_id: params.userId ?? null,
        alert_type: params.alertType,
        severity: params.severity ?? 'medium',
        title: params.title.slice(0, 180),
        details: params.details ?? {},
        status: 'open',
      });
    } catch {
      // Non-fatal if Migration 041 isn't applied yet
    }
  }

  const joinSpikeTimestamps = new Map<string, number[]>();
  const welcomeSentDedup = new Map<string, number>();

  async function checkJoinSecurityGate(
    supabase: SupabaseClient,
    groupRow: Record<string, any>,
    caller: { id: string; display_name?: string | null; username?: string | null },
    fbUser: GroupsVerifiedUser | undefined
  ): Promise<{ blocked: boolean; requireApproval: boolean; reason?: string }> {
    const level = String(groupRow.security_verification_level || 'none');
    const { data: callerProf } = await supabase
      .from('profiles')
      .select('id, created_at, username, email')
      .eq('id', caller.id)
      .maybeSingle();

    const accountCreatedMs = callerProf?.created_at ? new Date(String(callerProf.created_at)).getTime() : Date.now();
    const accountAgeMin = (Date.now() - accountCreatedMs) / 60_000;
    const hasEmailVerified = Boolean(fbUser?.emailVerified || callerProf?.email);
    const hasUsername = Boolean(callerProf?.username || caller.username);

    if (level === 'low' && !hasEmailVerified && !hasUsername) {
      return {
        blocked: true,
        requireApproval: false,
        reason: 'Low security requires a verified email or claimed username to join.',
      };
    }
    if (level === 'medium' && accountAgeMin < 5 && !hasEmailVerified) {
      return {
        blocked: true,
        requireApproval: false,
        reason: 'Medium security requires your account to be at least 5 minutes old or email verified.',
      };
    }
    if (level === 'high' && (!hasEmailVerified || accountAgeMin < 10)) {
      await recordSecurityAlert(supabase, {
        conversationId: String(groupRow.id),
        userId: caller.id,
        alertType: 'verification_blocked',
        severity: 'medium',
        title: `Blocked unverified join attempt by ${caller.display_name || 'User'}`,
        details: { level, accountAgeMin: Math.round(accountAgeMin) },
      });
      return {
        blocked: true,
        requireApproval: false,
        reason: 'High security requires a verified email and at least 10 minutes account age.',
      };
    }
    if (level === 'highest') {
      if (!hasEmailVerified) {
        return {
          blocked: true,
          requireApproval: false,
          reason: 'Highest security requires a verified email address.',
        };
      }
      // Route highest security joins through moderator approval unless already approved
      return { blocked: false, requireApproval: true };
    }

    if (groupRow.security_join_protection) {
      const gid = String(groupRow.id);
      const now = Date.now();
      const recent = (joinSpikeTimestamps.get(gid) ?? []).filter((ts) => now - ts < 60_000);
      recent.push(now);
      joinSpikeTimestamps.set(gid, recent);
      if (recent.length >= 6) {
        if (groupRow.security_suspicious_alerts !== false) {
          await recordSecurityAlert(supabase, {
            conversationId: gid,
            userId: caller.id,
            alertType: 'join_spike_raid',
            severity: 'high',
            title: 'Join protection triggered by sudden member spike',
            details: { joinsInLastMinute: recent.length },
          });
        }
        return {
          blocked: false,
          requireApproval: true,
          reason: 'Join protection is active due to rapid joins. Your request was queued for review.',
        };
      }
    }

    return { blocked: false, requireApproval: false };
  }

  const eventMessageDedup = new Map<string, number>();

  async function resolveValidGroupChannelId(
    supabase: SupabaseClient,
    groupId: string,
    preferredChannelId: string | null | undefined,
    fallbackSystemChannelId: string | null | undefined,
    preferredSlugs: string[] = ['welcome', 'general']
  ): Promise<string | null> {
    if (typeof preferredChannelId === 'string' && preferredChannelId.trim()) {
      const { data: ch } = await supabase
        .from('group_channels')
        .select('id')
        .eq('conversation_id', groupId)
        .eq('id', preferredChannelId.trim())
        .maybeSingle();
      if (ch?.id) return String(ch.id);
    }
    if (typeof fallbackSystemChannelId === 'string' && fallbackSystemChannelId.trim()) {
      const { data: ch } = await supabase
        .from('group_channels')
        .select('id')
        .eq('conversation_id', groupId)
        .eq('id', fallbackSystemChannelId.trim())
        .maybeSingle();
      if (ch?.id) return String(ch.id);
    }
    const { data: fallbackCh } = await supabase
      .from('group_channels')
      .select('id, slug')
      .eq('conversation_id', groupId)
      .in('slug', preferredSlugs)
      .limit(4);
    const list = (fallbackCh ?? []) as Array<{ id: string; slug: string }>;
    for (const slug of preferredSlugs) {
      const hit = list.find((c) => c.slug === slug);
      if (hit?.id) return hit.id;
    }
    return list[0]?.id ?? null;
  }

  async function dispatchConfiguredGroupEventMessage(
    supabase: SupabaseClient,
    params: {
      eventKey: MessageEventKey;
      groupRow: Record<string, any>;
      targetUserId: string;
      targetDisplayName?: string | null;
      targetUsername?: string | null;
      targetAvatarUrl?: string | null;
      boostCount?: number | null;
      boostLevel?: number | null;
      banReason?: string | null;
      fallbackContent?: string | null;
      dedupSuffix?: string;
    }
  ): Promise<void> {
    try {
      const { eventKey, groupRow, targetUserId } = params;
      if (!groupRow?.id || !targetUserId) return;

      const dedupKey = `${eventKey}:${groupRow.id}:${targetUserId}:${params.dedupSuffix ?? ''}`;
      const prevTs = eventMessageDedup.get(dedupKey) ?? 0;
      if (Date.now() - prevTs < 30_000) return;
      eventMessageDedup.set(dedupKey, Date.now());
      if (eventMessageDedup.size > 2000) {
        const cutoff = Date.now() - 60_000;
        for (const [k, ts] of eventMessageDedup.entries()) {
          if (ts < cutoff) eventMessageDedup.delete(k);
        }
      }

      const rawSettings =
        groupRow.message_settings && typeof groupRow.message_settings === 'object'
          ? (groupRow.message_settings as Record<string, unknown>)
          : null;
      const rawEventCfg =
        rawSettings && rawSettings[eventKey] && typeof rawSettings[eventKey] === 'object'
          ? rawSettings[eventKey]
          : null;

      // Resolve real user profile fields if caller did not supply them all
      let displayName = params.targetDisplayName ?? null;
      let username = params.targetUsername ?? null;
      let avatarUrl = params.targetAvatarUrl ?? null;
      if (rawEventCfg && (!username || !displayName || avatarUrl === undefined || avatarUrl === null)) {
        const { data: prof } = await supabase
          .from('profiles')
          .select('display_name, username, avatar_url')
          .eq('id', targetUserId)
          .maybeSingle();
        if (prof) {
          displayName = displayName || (prof.display_name ? String(prof.display_name) : null);
          username = username || (prof.username ? String(prof.username) : null);
          avatarUrl = avatarUrl || (prof.avatar_url ? String(prof.avatar_url) : null);
        }
      }

      // Compute real member count when using configured templates
      let memberCount: number | null =
        typeof groupRow.member_count === 'number' ? groupRow.member_count : null;
      if (rawEventCfg && memberCount === null) {
        const { count } = await supabase
          .from('conversation_members')
          .select('user_id', { count: 'exact', head: true })
          .eq('conversation_id', groupRow.id);
        if (typeof count === 'number') memberCount = count;
      }

      const varCtx: MessageVariableContext = {
        userName: displayName || username || 'Member',
        userUsername: username || displayName || 'member',
        userId: targetUserId,
        userAvatar: avatarUrl || '',
        serverName: String(groupRow.name || 'this group'),
        serverId: String(groupRow.id),
        serverIcon: typeof groupRow.icon_url === 'string' ? groupRow.icon_url : '',
        serverMemberCount: memberCount ?? 0,
        boostLevel: params.boostLevel ?? groupRow.boost_level ?? groupRow.activated_boost_level ?? 0,
        boostCount: params.boostCount ?? groupRow.boost_count ?? 0,
        banReason: params.banReason ?? 'No reason provided',
      };

      const botEventMap: Record<MessageEventKey, 'member_joined' | 'member_left' | 'member_banned' | 'member_boosted'> = {
        welcome: 'member_joined',
        leave: 'member_left',
        ban: 'member_banned',
        boost: 'member_boosted',
      };
      const mappedBotEvent = botEventMap[eventKey];

      if (rawEventCfg) {
        const cfg = normalizeEventConfig(rawEventCfg, eventKey, {
          fallbackChannelId:
            typeof groupRow.system_channel_id === 'string' ? groupRow.system_channel_id : null,
          strictServer: true,
        });
        if (!cfg.enabled) {
          // Still log event in Official Bot Activity Logs without posting to channel
          await emitOfficialBotEvent(supabase, {
            eventType: mappedBotEvent,
            conversationId: String(groupRow.id),
            targetUserId,
            targetUsername: username,
            targetDisplayName: displayName,
            serverName: String(groupRow.name || 'this group'),
            reason: params.banReason ?? null,
            boostCount: params.boostCount ?? null,
            boostLevel: params.boostLevel ?? null,
            logOnly: true,
          });
          return;
        }

        const content = formatEventMessageForDelivery(cfg, varCtx);
        if (!content) return;

        const targetChannelId = await resolveValidGroupChannelId(
          supabase,
          String(groupRow.id),
          cfg.channelId,
          typeof groupRow.system_channel_id === 'string' ? groupRow.system_channel_id : null,
          eventKey === 'welcome' ? ['welcome', 'general'] : ['general', 'announcements', 'welcome']
        );

        await emitOfficialBotEvent(supabase, {
          eventType: mappedBotEvent,
          conversationId: String(groupRow.id),
          channelId: targetChannelId,
          targetUserId,
          targetUsername: username,
          targetDisplayName: displayName,
          serverName: String(groupRow.name || 'this group'),
          reason: params.banReason ?? null,
          boostCount: params.boostCount ?? null,
          boostLevel: params.boostLevel ?? null,
          contentOverride: content,
          fallbackSenderId: targetUserId,
        });

        if (cfg.sendDm) {
          await supabase
            .from('notifications')
            .insert({
              user_id: targetUserId,
              actor_id: targetUserId,
              type: 'group_invite',
              title: String(groupRow.name || 'Community'),
              body: content.slice(0, 240),
              entity_id: groupRow.id,
            })
            .then(() => undefined, () => undefined);
        }
        return;
      }

      // Legacy / default Official Bot handling when no custom message_settings[eventKey] exists
      if (eventKey === 'welcome') {
        if (groupRow.system_welcome_messages === false) {
          await emitOfficialBotEvent(supabase, {
            eventType: 'member_joined',
            conversationId: String(groupRow.id),
            targetUserId,
            targetUsername: username,
            targetDisplayName: displayName,
            serverName: String(groupRow.name || 'this group'),
            logOnly: true,
          });
          return;
        }
        const templates = Array.isArray(groupRow.welcome_templates)
          ? (groupRow.welcome_templates as unknown[]).filter(
              (t): t is string => typeof t === 'string' && t.trim().length > 0
            )
          : [];
        let rawTemplate = '';
        if (groupRow.welcome_random_enabled && templates.length > 0) {
          rawTemplate = templates[Math.floor(Math.random() * templates.length)]!;
        } else if (typeof groupRow.welcome_message === 'string' && groupRow.welcome_message.trim()) {
          rawTemplate = groupRow.welcome_message.trim();
        } else {
          rawTemplate = 'Welcome {username} to {group_name}!';
        }
        const content = resolveMessageVariables(rawTemplate, varCtx).slice(0, 500);
        const targetChannelId = await resolveValidGroupChannelId(
          supabase,
          String(groupRow.id),
          null,
          typeof groupRow.system_channel_id === 'string' ? groupRow.system_channel_id : null,
          ['welcome', 'general']
        );
        await emitOfficialBotEvent(supabase, {
          eventType: 'member_joined',
          conversationId: String(groupRow.id),
          channelId: targetChannelId,
          targetUserId,
          targetUsername: username,
          targetDisplayName: displayName,
          serverName: String(groupRow.name || 'this group'),
          contentOverride: content,
          fallbackSenderId: targetUserId,
        });
        return;
      }

      if (eventKey === 'leave' || eventKey === 'ban') {
        const targetChannelId = await resolveValidGroupChannelId(
          supabase,
          String(groupRow.id),
          null,
          typeof groupRow.system_channel_id === 'string' ? groupRow.system_channel_id : null,
          ['general', 'announcements', 'welcome']
        );
        await emitOfficialBotEvent(supabase, {
          eventType: mappedBotEvent,
          conversationId: String(groupRow.id),
          channelId: targetChannelId,
          targetUserId,
          targetUsername: username,
          targetDisplayName: displayName,
          serverName: String(groupRow.name || 'this group'),
          reason: params.banReason ?? null,
          fallbackSenderId: targetUserId,
        });
        return;
      }

      if (eventKey === 'boost' && params.fallbackContent) {
        if (groupRow.system_boost_messages === false) {
          await emitOfficialBotEvent(supabase, {
            eventType: 'member_boosted',
            conversationId: String(groupRow.id),
            targetUserId,
            targetUsername: username,
            targetDisplayName: displayName,
            serverName: String(groupRow.name || 'this group'),
            boostCount: params.boostCount ?? null,
            boostLevel: params.boostLevel ?? null,
            logOnly: true,
          });
          return;
        }
        const targetChannelId =
          typeof groupRow.system_channel_id === 'string' && groupRow.system_channel_id
            ? groupRow.system_channel_id
            : null;
        await emitOfficialBotEvent(supabase, {
          eventType: 'member_boosted',
          conversationId: String(groupRow.id),
          channelId: targetChannelId,
          targetUserId,
          targetUsername: username,
          targetDisplayName: displayName,
          serverName: String(groupRow.name || 'this group'),
          boostCount: params.boostCount ?? null,
          boostLevel: params.boostLevel ?? null,
          contentOverride: params.fallbackContent,
          fallbackSenderId: targetUserId,
        });
      }
    } catch {
      // Non-fatal
    }
  }

  async function dispatchWelcomeTemplate(
    supabase: SupabaseClient,
    groupRow: Record<string, any>,
    joinedProfileId: string,
    joinedDisplayName: string
  ) {
    const dedupKey = `${groupRow.id}:${joinedProfileId}`;
    const prevTs = welcomeSentDedup.get(dedupKey) ?? 0;
    if (Date.now() - prevTs < 30_000) return;
    welcomeSentDedup.set(dedupKey, Date.now());
    await dispatchConfiguredGroupEventMessage(supabase, {
      eventKey: 'welcome',
      groupRow,
      targetUserId: joinedProfileId,
      targetDisplayName: joinedDisplayName,
    });
  }

  async function fetchProfilesMap(supabase: SupabaseClient, ids: string[]) {
    const unique = Array.from(new Set(ids.filter(Boolean)));
    if (unique.length === 0) return new Map<string, Record<string, unknown>>();
    const colsWithUsername =
      'id, flick_id, username, display_name, avatar_url, banner_url, bio, status, show_online_status, last_seen_at, created_at';
    const colsLegacy =
      'id, flick_id, display_name, avatar_url, banner_url, bio, status, show_online_status, last_seen_at, created_at';
    const primary = await supabase.from('profiles').select(colsWithUsername).in('id', unique);
    let rows = primary.data as Array<Record<string, unknown>> | null;
    if (primary.error && isMissingMigration009TableError(primary.error)) {
      const legacy = await supabase.from('profiles').select(colsLegacy).in('id', unique);
      rows = legacy.data as Array<Record<string, unknown>> | null;
    }
    const map = new Map<string, Record<string, unknown>>();
    for (const row of rows ?? []) {
      map.set(String(row.id), row);
    }
    return map;
  }

  // ── Complete Server Boost Wallet & Level Progression Helpers ─────────
  function isMissingMigration056BoostError(err: unknown): boolean {
    const msg = String((err as { message?: unknown })?.message ?? err ?? '').toLowerCase();
    return (
      msg.includes('boost_credit_grants') ||
      msg.includes('boost_grant_entitlement_credits') ||
      msg.includes('amount_coins') ||
      msg.includes('boost_source') ||
      msg.includes('reference_id')
    );
  }

  async function enrichBoostTransactionsWithServerNames(
    supabase: SupabaseClient,
    rows: Array<Record<string, any>>
  ): Promise<Array<Record<string, any>>> {
    const ids = Array.from(
      new Set(rows.map((r) => (r.conversation_id ? String(r.conversation_id) : '')).filter(Boolean))
    );
    if (ids.length === 0) return rows;
    const convRes = await supabase.from('conversations').select('id, name').in('id', ids);
    const nameMap = new Map<string, string>();
    if (!convRes.error) {
      for (const c of (convRes.data ?? []) as Array<Record<string, any>>) {
        if (c.id && c.name) nameMap.set(String(c.id), String(c.name));
      }
    }
    return rows.map((r) => ({
      ...r,
      server_name: r.conversation_id ? nameMap.get(String(r.conversation_id)) || null : null,
      amount_coins:
        typeof r.amount_coins === 'number'
          ? r.amount_coins
          : typeof r.metadata?.coins_spent === 'number'
            ? r.metadata.coins_spent
            : null,
      status: r.status || 'completed',
    }));
  }

  async function grantEntitlementCreditsIdempotent(
    supabase: SupabaseClient,
    params: {
      userId: string;
      sourceType: 'shards_plan' | 'annual_subscription_monthly';
      sourceRef: string;
      billingMonth: string | null;
      credits: number;
      txType: 'shards_grant' | 'annual_monthly_grant';
      metadata: Record<string, unknown>;
    }
  ): Promise<boolean> {
    if (params.credits <= 0) return false;
    if (typeof (supabase as { rpc?: unknown }).rpc === 'function') {
      const rpcRes = await (supabase as any).rpc('boost_grant_entitlement_credits', {
        p_user_id: params.userId,
        p_source_type: params.sourceType,
        p_source_ref: params.sourceRef,
        p_billing_month: params.billingMonth,
        p_credits: params.credits,
        p_tx_type: params.txType,
        p_metadata: params.metadata,
      });
      if (!rpcRes.error) {
        const first = Array.isArray(rpcRes.data) ? rpcRes.data[0] : rpcRes.data;
        return Boolean(first?.granted);
      }
      if (!isMissingMigration056BoostError(rpcRes.error) && !isMissingMigration052Error(rpcRes.error)) {
        return false;
      }
    }

    // Fallback when Migration 056 RPC isn't yet deployed: check boost_transactions idempotency_key
    const existing = await supabase
      .from('boost_transactions')
      .select('id')
      .eq('idempotency_key', params.sourceRef)
      .maybeSingle();
    if (!existing.error && existing.data) return false;

    const balRes = await supabase
      .from('user_boost_balances')
      .select('*')
      .eq('user_id', params.userId)
      .maybeSingle();
    if (balRes.error) return false;
    const prevTotal = Math.max(0, Number((balRes.data as any)?.total_boosts ?? 0));
    const prevSpent = Math.max(0, Number((balRes.data as any)?.spent_boosts ?? 0));
    const prevLifetime = Math.max(prevTotal, Number((balRes.data as any)?.lifetime_acquired ?? prevTotal));
    const nextTotal = prevTotal + params.credits;
    const nextLifetime = prevLifetime + params.credits;
    if (balRes.data) {
      await supabase
        .from('user_boost_balances')
        .update({
          total_boosts: nextTotal,
          lifetime_acquired: nextLifetime,
          updated_at: new Date().toISOString(),
        })
        .eq('user_id', params.userId);
    } else {
      await supabase.from('user_boost_balances').upsert(
        {
          user_id: params.userId,
          total_boosts: nextTotal,
          spent_boosts: 0,
          lifetime_acquired: nextLifetime,
        },
        { onConflict: 'user_id' }
      );
    }
    const baseTx = {
      user_id: params.userId,
      conversation_id: null,
      tx_type: params.txType,
      boost_delta: params.credits,
      balance_available_after: Math.max(0, nextTotal - prevSpent),
      balance_spent_after: prevSpent,
      balance_total_after: nextTotal,
      idempotency_key: params.sourceRef,
      metadata: { ...params.metadata, source_type: params.sourceType, billing_month: params.billingMonth },
    };
    const ins = await supabase.from('boost_transactions').insert(baseTx);
    if (ins.error && params.txType === 'annual_monthly_grant') {
      // Pre-056 tx_type check constraint fallback
      await supabase.from('boost_transactions').insert({ ...baseTx, tx_type: 'shards_grant' });
    }
    return true;
  }

  async function syncAndFetchBoostWallet(supabase: SupabaseClient, userId: string) {
    let effectiveTier: 'free' | 'basic' | 'shards' = 'free';
    try {
      const shardsState = await resolveUserEffectiveShardsTier(supabase, userId);
      effectiveTier = shardsState.effectiveTier;
    } catch {
      effectiveTier = 'free';
    }
    const shardsBonus = SHARDS_BONUS_BOOSTS[effectiveTier] ?? 0;

    // Inspect active, non-expired subscriptions for Shards Plan (2 free credits) & Annual Subscription (2 credits / month)
    const now = new Date();
    const nowMs = now.getTime();
    const currentBillingMonth = getBillingMonthKey(now);
    let shardsPlanActive = effectiveTier === 'shards' || effectiveTier === 'basic';
    let annualSubscriptionActive = false;
    let nextMonthlyRenewalAt: string | null = null;
    let activeShardsSub: Record<string, any> | null = null;
    let activeAnnualSub: Record<string, any> | null = null;

    try {
      const subsRes = await supabase
        .from('user_subscriptions')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(20);
      if (!subsRes.error && Array.isArray(subsRes.data)) {
        for (const sub of subsRes.data as Array<Record<string, any>>) {
          const status = String(sub.status || '').toLowerCase();
          if (status === 'expired' || status === 'cancelled' || status === 'canceled' || status === 'revoked') {
            continue;
          }
          const expiresRaw = sub.expires_at ? String(sub.expires_at) : null;
          if (expiresRaw) {
            const expMs = Date.parse(expiresRaw);
            if (Number.isFinite(expMs) && expMs <= nowMs) continue;
          }
          const tier = String(sub.tier || '').toLowerCase();
          const billingCycle = String(sub.billing_cycle || '').toLowerCase();
          if ((tier === 'shards' || tier === 'basic') && !activeShardsSub) {
            activeShardsSub = sub;
            shardsPlanActive = true;
          }
          if (billingCycle === 'yearly' && (tier === 'shards' || tier === 'basic') && !activeAnnualSub) {
            activeAnnualSub = sub;
            annualSubscriptionActive = true;
            nextMonthlyRenewalAt = computeNextMonthlyRenewalIso(
              (sub.started_at || sub.created_at || null) as string | null,
              expiresRaw,
              now
            );
          }
        }
      }
    } catch {
      // If subscription query fails, keep resolved effectiveTier
    }

    let coinBalance = 0;
    try {
      const profRes = await supabase.from('profiles').select('coins').eq('id', userId).maybeSingle();
      if (!profRes.error && profRes.data && typeof (profRes.data as any).coins === 'number') {
        coinBalance = Math.max(0, Math.floor((profRes.data as any).coins));
      }
    } catch {
      coinBalance = 0;
    }

    const balRes = await supabase
      .from('user_boost_balances')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (balRes.error) {
      if (isMissingMigration052Error(balRes.error) || isMissingMigration009TableError(balRes.error)) {
        const ownBoosts = await supabase
          .from('community_boosts')
          .select('id, quantity, status')
          .eq('user_id', userId);
        const spentFallback = computeActiveBoostCountFromRows(
          (ownBoosts.data ?? []) as Array<Record<string, any>>
        );
        const totalFallback = Math.max(spentFallback, shardsBonus + (annualSubscriptionActive ? ANNUAL_MONTHLY_BOOST_CREDITS : 0));
        return {
          available: Math.max(0, totalFallback - spentFallback),
          spent: spentFallback,
          total: totalFallback,
          lifetimeAcquired: totalFallback,
          shardsBonusBoosts: shardsBonus,
          annualMonthlyBoosts: annualSubscriptionActive ? ANNUAL_MONTHLY_BOOST_CREDITS : 0,
          shardsPlanActive,
          shardsTier: effectiveTier,
          annualSubscriptionActive,
          currentBillingMonth,
          nextMonthlyRenewalAt,
          coinBalance,
          boostCoinPrice: BOOST_ACQUIRE_COIN_COST,
          schemaReady: false,
        };
      }
      throw balRes.error;
    }

    let row = balRes.data as Record<string, any> | null;
    if (!row) {
      const initPayload = {
        user_id: userId,
        total_boosts: 0,
        spent_boosts: 0,
        lifetime_acquired: 0,
        shards_synced_tier: null,
      };
      const ins = await supabase
        .from('user_boost_balances')
        .upsert(initPayload, { onConflict: 'user_id' })
        .select('*')
        .maybeSingle();
      row = (ins.data as Record<string, any> | null) ?? initPayload;
    }

    let walletMutated = false;

    // 1) Shards Plan = 2 free boost credits (idempotent per active subscription/tier)
    if (shardsBonus > 0 && shardsPlanActive) {
      const prevTier = String(row.shards_synced_tier ?? 'free') as 'free' | 'basic' | 'shards';
      const prevBonus = SHARDS_BONUS_BOOSTS[prevTier] ?? 0;
      const subId = activeShardsSub?.id ? String(activeShardsSub.id) : `tier-${effectiveTier}`;
      const shardsRef = `shards_plan:${userId}:${subId}`;
      if (shardsBonus > prevBonus || activeShardsSub?.id) {
        const granted = await grantEntitlementCreditsIdempotent(supabase, {
          userId,
          sourceType: 'shards_plan',
          sourceRef: shardsRef,
          billingMonth: null,
          credits: shardsBonus,
          txType: 'shards_grant',
          metadata: { tier: effectiveTier, subscription_id: activeShardsSub?.id ?? null },
        });
        if (granted) {
          walletMutated = true;
          await supabase
            .from('user_boost_balances')
            .update({ shards_synced_tier: effectiveTier, updated_at: new Date().toISOString() })
            .eq('user_id', userId);
        } else if (shardsBonus > prevBonus) {
          await supabase
            .from('user_boost_balances')
            .update({ shards_synced_tier: effectiveTier, updated_at: new Date().toISOString() })
            .eq('user_id', userId);
        }
      }
    }

    // 2) Annual Subscription = 2 free boost credits every eligible month (NOT 24 upfront; stops when expired/cancelled)
    if (annualSubscriptionActive && activeAnnualSub) {
      const annualRef = `annual_month:${userId}:${String(activeAnnualSub.id)}:${currentBillingMonth}`;
      const granted = await grantEntitlementCreditsIdempotent(supabase, {
        userId,
        sourceType: 'annual_subscription_monthly',
        sourceRef: annualRef,
        billingMonth: currentBillingMonth,
        credits: ANNUAL_MONTHLY_BOOST_CREDITS,
        txType: 'annual_monthly_grant',
        metadata: {
          subscription_id: activeAnnualSub.id,
          billing_cycle: 'yearly',
          billing_month: currentBillingMonth,
          tier: activeAnnualSub.tier || effectiveTier,
        },
      });
      if (granted) walletMutated = true;
    }

    if (walletMutated) {
      const refreshed = await supabase
        .from('user_boost_balances')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();
      if (!refreshed.error && refreshed.data) {
        row = refreshed.data as Record<string, any>;
      }
    }

    const total = Math.max(0, Number(row.total_boosts ?? 0));
    const spent = Math.max(0, Math.min(total, Number(row.spent_boosts ?? 0)));
    const available = Math.max(0, total - spent);
    return {
      available,
      spent,
      total,
      lifetimeAcquired: Math.max(total, Number(row.lifetime_acquired ?? total)),
      shardsBonusBoosts: shardsBonus,
      annualMonthlyBoosts: annualSubscriptionActive ? ANNUAL_MONTHLY_BOOST_CREDITS : 0,
      shardsPlanActive,
      shardsTier: effectiveTier,
      annualSubscriptionActive,
      currentBillingMonth,
      nextMonthlyRenewalAt,
      coinBalance,
      boostCoinPrice: BOOST_ACQUIRE_COIN_COST,
      schemaReady: true,
    };
  }

  async function fetchUserBoostAllocations(supabase: SupabaseClient, userId: string) {
    const boostsRes = await supabase
      .from('community_boosts')
      .select('id, conversation_id, quantity, status, created_at')
      .eq('user_id', userId);
    if (boostsRes.error) return [];

    const seenIds = new Set<string>();
    const activeRows = ((boostsRes.data ?? []) as Array<Record<string, any>>).filter((b) => {
      if (!isActiveBoostRecord(b)) return false;
      const rawId = typeof b.id === 'string' ? b.id.trim() : '';
      if (rawId) {
        if (seenIds.has(rawId)) return false;
        seenIds.add(rawId);
      }
      return true;
    });
    const byConv = new Map<string, { quantity: number; lastBoostedAt: string }>();
    for (const row of activeRows) {
      const cid = String(row.conversation_id || '');
      if (!cid) continue;
      const qty = parseBoostRecordQuantity(row.quantity);
      if (qty <= 0) continue;
      const prev = byConv.get(cid) ?? { quantity: 0, lastBoostedAt: String(row.created_at || '') };
      prev.quantity += qty;
      if (String(row.created_at || '') > prev.lastBoostedAt) {
        prev.lastBoostedAt = String(row.created_at || '');
      }
      byConv.set(cid, prev);
    }

    const convIds = Array.from(byConv.keys());
    if (convIds.length === 0) return [];
    const [{ data: convs }, serverBoostsRes] = await Promise.all([
      supabase
        .from('conversations')
        .select('id, name, icon_url, boost_count, boost_level, activated_boost_level')
        .in('id', convIds),
      supabase
        .from('community_boosts')
        .select('id, conversation_id, quantity, status')
        .in('conversation_id', convIds)
        .limit(5000),
    ]);

    const realCountsByConv = serverBoostsRes.error
      ? null
      : computeActiveBoostCountByServer((serverBoostsRes.data ?? []) as Array<Record<string, any>>);

    const convMap = new Map<string, Record<string, any>>();
    for (const c of (convs ?? []) as Array<Record<string, any>>) {
      convMap.set(String(c.id), c);
    }

    return convIds.map((cid) => {
      const entry = byConv.get(cid)!;
      const conv = convMap.get(cid);
      const sCount = realCountsByConv
        ? (realCountsByConv.get(cid) ?? 0)
        : Math.max(0, Number(conv?.boost_count ?? entry.quantity));
      const sEligible = computeBoostLevelFromCount(sCount);
      const sActivated =
        typeof conv?.activated_boost_level === 'number' && Number.isFinite(conv.activated_boost_level)
          ? Math.min(sEligible, Math.max(0, Math.floor(conv.activated_boost_level)))
          : 0;
      return {
        conversation_id: cid,
        server_name: String(conv?.name || 'Community Server'),
        server_icon_url: (conv?.icon_url as string | null) ?? null,
        quantity: entry.quantity,
        server_boost_count: sCount,
        server_boost_level: sEligible,
        server_activated_level: sActivated,
        last_boosted_at: entry.lastBoostedAt,
      };
    });
  }

  async function buildServerBoostOverview(
    supabase: SupabaseClient,
    groupId: string,
    callerId: string,
    ctx: { group: Record<string, any>; member: Record<string, any> | null; permissions: GroupPermissions }
  ) {
    const [wallet, userAllocationsAcrossServers, boostsRes, exprRes, soundRes, actRes, txRes] =
      await Promise.all([
        syncAndFetchBoostWallet(supabase, callerId),
        fetchUserBoostAllocations(supabase, callerId),
        supabase
          .from('community_boosts')
          .select('*')
          .eq('conversation_id', groupId)
          .order('created_at', { ascending: false })
          .limit(5000),
        supabase
          .from('community_expressions')
          .select('id, kind')
          .eq('conversation_id', groupId),
        supabase
          .from('community_soundboard')
          .select('id')
          .eq('conversation_id', groupId),
        supabase
          .from('boost_level_activations')
          .select('*')
          .eq('conversation_id', groupId)
          .order('level', { ascending: true }),
        supabase
          .from('boost_transactions')
          .select('*')
          .or(`conversation_id.eq.${groupId},user_id.eq.${callerId}`)
          .order('created_at', { ascending: false })
          .limit(40),
      ]);

    const rawBoostRows = boostsRes.error ? [] : ((boostsRes.data ?? []) as Array<Record<string, any>>);
    const seenBoostIds = new Set<string>();
    const activeBoostRows = rawBoostRows.filter((b) => {
      if (!isActiveBoostRecord(b)) return false;
      const rawId = typeof b.id === 'string' ? b.id.trim() : '';
      if (rawId) {
        if (seenBoostIds.has(rawId)) return false;
        seenBoostIds.add(rawId);
      }
      return true;
    });
    const boostCount = !boostsRes.error
      ? computeActiveBoostCountFromRows(activeBoostRows)
      : Math.max(0, Number(ctx.group.boost_count ?? 0));
    const progress = computeServerBoostProgress(boostCount, ctx.group.activated_boost_level);
    const eligibleLevel = progress.eligibleLevel;
    const activatedLevel = progress.activatedLevel;

    // Self-heal stale conversations columns if active boost records differ
    if (
      !boostsRes.error &&
      (Number(ctx.group.boost_count ?? 0) !== boostCount ||
        Number(ctx.group.boost_level ?? 0) !== eligibleLevel ||
        (typeof ctx.group.activated_boost_level === 'number' &&
          ctx.group.activated_boost_level !== activatedLevel))
    ) {
      await supabase
        .from('conversations')
        .update({
          boost_count: boostCount,
          boost_level: eligibleLevel,
          activated_boost_level: activatedLevel,
          updated_at: new Date().toISOString(),
        })
        .eq('id', groupId)
        .then(() => undefined, () => undefined);
    }

    const myActiveBoostsOnServer = activeBoostRows
      .filter((b) => String(b.user_id) === callerId)
      .reduce((acc, b) => acc + parseBoostRecordQuantity(b.quantity), 0);

    const contribMap = new Map<string, { quantity: number; lastBoostedAt: string }>();
    for (const row of activeBoostRows) {
      const uid = String(row.user_id || '');
      if (!uid) continue;
      const qty = parseBoostRecordQuantity(row.quantity);
      if (qty <= 0) continue;
      const prev = contribMap.get(uid) ?? { quantity: 0, lastBoostedAt: String(row.created_at || '') };
      prev.quantity += qty;
      if (String(row.created_at || '') > prev.lastBoostedAt) {
        prev.lastBoostedAt = String(row.created_at || '');
      }
      contribMap.set(uid, prev);
    }
    const profileMap = await fetchProfilesMap(supabase, Array.from(contribMap.keys()));
    const activeContributors = Array.from(contribMap.entries())
      .map(([uid, info]) => ({
        user_id: uid,
        quantity: info.quantity,
        profile: profileMap.get(uid),
        last_boosted_at: info.lastBoostedAt,
      }))
      .sort((a, b) => b.quantity - a.quantity);

    const exprRows = exprRes.error ? [] : ((exprRes.data ?? []) as Array<Record<string, any>>);
    const emojiUsed = exprRows.filter((e) => e.kind === 'emoji').length;
    const stickerUsed = exprRows.filter((e) => e.kind === 'sticker').length;
    const soundboardUsed = soundRes.error ? 0 : ((soundRes.data ?? []) as unknown[]).length;

    const mediaUrls = await resolveChatMediaAssetUrlsBatch(supabase, [
      ctx.group.icon_url,
      ctx.group.banner_url,
      ctx.group.server_tag_icon_url,
    ]);

    const canActivateLevel =
      ctx.group.created_by === callerId ||
      ctx.member?.role === 'owner' ||
      ctx.member?.role === 'admin' ||
      Boolean(ctx.permissions.administrator || ctx.permissions.manage_community || ctx.permissions.manage_group_settings);

    return {
      groupId,
      groupName: String(ctx.group.name || 'Community Server'),
      groupIconUrl:
        (ctx.group.icon_url && mediaUrls.get(String(ctx.group.icon_url).trim())) ||
        (ctx.group.icon_url as string | null) ||
        null,
      groupBannerUrl:
        (ctx.group.banner_url && mediaUrls.get(String(ctx.group.banner_url).trim())) ||
        (ctx.group.banner_url as string | null) ||
        null,
      boostCount,
      eligibleLevel,
      activatedLevel,
      myActiveBoostsOnServer,
      progress,
      stats: {
        available: wallet.available,
        spent: wallet.spent,
        total: wallet.total,
        lifetimeAcquired: wallet.lifetimeAcquired,
        shardsBonusBoosts: wallet.shardsBonusBoosts,
        annualMonthlyBoosts: wallet.annualMonthlyBoosts,
        shardsPlanActive: wallet.shardsPlanActive,
        shardsTier: wallet.shardsTier,
        annualSubscriptionActive: wallet.annualSubscriptionActive,
        currentBillingMonth: wallet.currentBillingMonth,
        nextMonthlyRenewalAt: wallet.nextMonthlyRenewalAt,
        coinBalance: wallet.coinBalance,
        boostCoinPrice: wallet.boostCoinPrice,
      },
      canAllocateBoost: Boolean(ctx.member),
      canActivateLevel,
      entitlements: getServerBoostEntitlements(activatedLevel),
      usage: {
        emojiUsed,
        stickerUsed,
        soundboardUsed,
      },
      activations: actRes.error ? [] : (actRes.data ?? []),
      activeContributors,
      userAllocationsAcrossServers,
      transactions: txRes.error
        ? []
        : await enrichBoostTransactionsWithServerNames(supabase, (txRes.data ?? []) as Array<Record<string, any>>),
      serverTagPreserved: {
        server_tag: (ctx.group.server_tag as string | null) ?? null,
        server_tag_icon_key: (ctx.group.server_tag_icon_key as string | null) ?? null,
        server_tag_icon_url:
          (ctx.group.server_tag_icon_url && mediaUrls.get(String(ctx.group.server_tag_icon_url).trim())) ||
          (ctx.group.server_tag_icon_url as string | null) ||
          null,
        server_tag_bg_color: (ctx.group.server_tag_bg_color as string | null) ?? null,
        server_tag_text_color: (ctx.group.server_tag_text_color as string | null) ?? null,
        server_tag_badge_pack: (ctx.group.server_tag_badge_pack as string | null) ?? 'classic',
      },
    };
  }

  async function allocateBoostsToServerCore(params: {
    supabase: SupabaseClient;
    userId: string;
    groupId: string;
    quantity: number;
    idempotencyKey?: string | null;
  }) {
    const { supabase, userId, groupId, quantity, idempotencyKey } = params;
    await syncAndFetchBoostWallet(supabase, userId);

    if (typeof (supabase as { rpc?: unknown }).rpc === 'function') {
      const rpcRes = await (supabase as any).rpc('boost_allocate_to_server', {
        p_user_id: userId,
        p_conversation_id: groupId,
        p_quantity: quantity,
        p_idempotency_key: idempotencyKey ?? null,
      });
      if (!rpcRes.error) {
        const row = Array.isArray(rpcRes.data) ? rpcRes.data[0] : rpcRes.data;
        if (row) {
          return {
            serverBoostCount: Number(row.server_boost_count ?? 0),
            eligibleLevel: Number(row.server_eligible_level ?? 0),
            activatedLevel: Number(row.server_activated_level ?? 0),
            alreadyProcessed: Boolean(row.already_processed),
          };
        }
      } else if (!isMissingMigration052Error(rpcRes.error)) {
        const msg = String(rpcRes.error.message || 'Unable to allocate boosts.');
        const err = new Error(msg) as Error & { status?: number };
        err.status = /insufficient available boosts/i.test(msg) ? 400 : 400;
        throw err;
      }
    }

    // Transactional fallback for stubbed test DBs or pre-RPC environments
    if (idempotencyKey) {
      const existingTx = await supabase
        .from('boost_transactions')
        .select('*')
        .eq('idempotency_key', idempotencyKey)
        .maybeSingle();
      if (!existingTx.error && existingTx.data) {
        const { data: gRow } = await supabase
          .from('conversations')
          .select('boost_count, boost_level, activated_boost_level')
          .eq('id', groupId)
          .maybeSingle();
        return {
          serverBoostCount: Number(gRow?.boost_count ?? 0),
          eligibleLevel: Number(gRow?.boost_level ?? 0),
          activatedLevel: Number(gRow?.activated_boost_level ?? 0),
          alreadyProcessed: true,
        };
      }
    }

    const wallet = await syncAndFetchBoostWallet(supabase, userId);
    if (wallet.available < quantity) {
      const err = new Error(
        `Insufficient available boosts: requested ${quantity}, available ${wallet.available}.`
      ) as Error & { status?: number };
      err.status = 400;
      throw err;
    }

    const nextSpent = wallet.spent + quantity;
    const nextAvail = Math.max(0, wallet.total - nextSpent);
    if (wallet.schemaReady) {
      await supabase
        .from('user_boost_balances')
        .update({ spent_boosts: nextSpent, updated_at: new Date().toISOString() })
        .eq('user_id', userId);
    }

    const insBoost = await supabase
      .from('community_boosts')
      .insert({
        conversation_id: groupId,
        user_id: userId,
        quantity,
        status: 'active',
        source: 'wallet',
      })
      .select('*')
      .single();

    if (insBoost.error && isMissingMigration052Error(insBoost.error)) {
      for (let i = 0; i < quantity; i++) {
        await supabase.from('community_boosts').insert({
          conversation_id: groupId,
          user_id: userId,
        });
      }
    } else if (insBoost.error) {
      throw new Error(insBoost.error.message);
    }

    const allServerBoosts = await supabase
      .from('community_boosts')
      .select('id, quantity, status')
      .eq('conversation_id', groupId)
      .limit(5000);
    const serverBoostCount = computeActiveBoostCountFromRows(
      (allServerBoosts.data ?? []) as Array<Record<string, any>>
    );
    const eligibleLevel = computeBoostLevelFromCount(serverBoostCount);

    await supabase
      .from('conversations')
      .update({
        boost_count: serverBoostCount,
        boost_level: eligibleLevel,
        updated_at: new Date().toISOString(),
      })
      .eq('id', groupId);

    if (wallet.schemaReady) {
      await supabase.from('boost_transactions').insert({
        user_id: userId,
        conversation_id: groupId,
        tx_type: 'allocate',
        boost_delta: -quantity,
        balance_available_after: nextAvail,
        balance_spent_after: nextSpent,
        balance_total_after: wallet.total,
        level_affected: eligibleLevel,
        idempotency_key: idempotencyKey || null,
        metadata: { quantity, server_boost_count: serverBoostCount },
      });
    }

    const { data: refreshedConv } = await supabase
      .from('conversations')
      .select('activated_boost_level')
      .eq('id', groupId)
      .maybeSingle();

    return {
      serverBoostCount,
      eligibleLevel,
      activatedLevel: Number(refreshedConv?.activated_boost_level ?? 0),
      alreadyProcessed: false,
    };
  }

  async function removeBoostsFromServerCore(params: {
    supabase: SupabaseClient;
    userId: string;
    groupId: string;
    quantity: number;
    idempotencyKey?: string | null;
  }) {
    const { supabase, userId, groupId, quantity, idempotencyKey } = params;

    if (typeof (supabase as { rpc?: unknown }).rpc === 'function') {
      const rpcRes = await (supabase as any).rpc('boost_remove_from_server', {
        p_user_id: userId,
        p_conversation_id: groupId,
        p_quantity: quantity,
        p_idempotency_key: idempotencyKey ?? null,
      });
      if (!rpcRes.error) {
        const row = Array.isArray(rpcRes.data) ? rpcRes.data[0] : rpcRes.data;
        if (row) {
          return {
            serverBoostCount: Number(row.server_boost_count ?? 0),
            eligibleLevel: Number(row.server_eligible_level ?? 0),
            activatedLevel: Number(row.server_activated_level ?? 0),
            alreadyProcessed: Boolean(row.already_processed),
          };
        }
      } else if (!isMissingMigration052Error(rpcRes.error)) {
        const err = new Error(String(rpcRes.error.message || 'Unable to remove boosts.')) as Error & { status?: number };
        err.status = 400;
        throw err;
      }
    }

    // Fallback transactional removal for stubbed test DBs
    const ownRowsRes = await supabase
      .from('community_boosts')
      .select('*')
      .eq('conversation_id', groupId)
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    const ownActive = ((ownRowsRes.data ?? []) as Array<Record<string, any>>).filter(
      (b) => isActiveBoostRecord(b)
    );
    const totalUserActive = computeActiveBoostCountFromRows(ownActive);
    if (totalUserActive < quantity) {
      const err = new Error(
        `You only have ${totalUserActive} active boost(s) on this server.`
      ) as Error & { status?: number };
      err.status = 400;
      throw err;
    }

    let remaining = quantity;
    for (const row of ownActive) {
      if (remaining <= 0) break;
      const rowQty = parseBoostRecordQuantity(row.quantity);
      if (rowQty <= 0) continue;
      const take = Math.min(rowQty, remaining);
      if (take >= rowQty) {
        await supabase
          .from('community_boosts')
          .update({ status: 'removed', removed_at: new Date().toISOString() })
          .eq('id', row.id);
      } else {
        await supabase
          .from('community_boosts')
          .update({ quantity: rowQty - take })
          .eq('id', row.id);
      }
      remaining -= take;
    }

    const wallet = await syncAndFetchBoostWallet(supabase, userId);
    const nextSpent = Math.max(0, wallet.spent - quantity);
    const nextAvail = Math.max(0, wallet.total - nextSpent);
    if (wallet.schemaReady) {
      await supabase
        .from('user_boost_balances')
        .update({ spent_boosts: nextSpent, updated_at: new Date().toISOString() })
        .eq('user_id', userId);
    }

    const allServerBoosts = await supabase
      .from('community_boosts')
      .select('id, quantity, status')
      .eq('conversation_id', groupId)
      .limit(5000);
    const serverBoostCount = computeActiveBoostCountFromRows(
      (allServerBoosts.data ?? []) as Array<Record<string, any>>
    );
    const eligibleLevel = computeBoostLevelFromCount(serverBoostCount);

    const { data: gRow } = await supabase
      .from('conversations')
      .select('activated_boost_level, voice_bitrate_kbps, hd_streaming_enabled')
      .eq('id', groupId)
      .maybeSingle();

    const prevActivated = Number(gRow?.activated_boost_level ?? 0);
    const nextActivated = Math.min(prevActivated, eligibleLevel);
    const nextEnt = getServerBoostEntitlements(nextActivated);
    const clampedBitrate = Math.min(
      nextEnt.voiceAudioBitrateKbps,
      Math.max(64, Number(gRow?.voice_bitrate_kbps ?? 64))
    );

    if (nextActivated < prevActivated) {
      await supabase
        .from('boost_level_activations')
        .update({ status: 'deactivated', deactivated_at: new Date().toISOString() })
        .eq('conversation_id', groupId)
        .gt('level', nextActivated)
        .eq('status', 'active');
    }

    // Never touch server_tag_* columns during boost downgrades!
    await supabase
      .from('conversations')
      .update({
        boost_count: serverBoostCount,
        boost_level: eligibleLevel,
        activated_boost_level: nextActivated,
        voice_bitrate_kbps: clampedBitrate,
        hd_streaming_enabled: nextActivated >= 2 ? Boolean(gRow?.hd_streaming_enabled) : false,
        updated_at: new Date().toISOString(),
      })
      .eq('id', groupId);

    if (wallet.schemaReady) {
      await supabase.from('boost_transactions').insert({
        user_id: userId,
        conversation_id: groupId,
        tx_type: 'remove',
        boost_delta: quantity,
        balance_available_after: nextAvail,
        balance_spent_after: nextSpent,
        balance_total_after: wallet.total,
        level_affected: nextActivated,
        idempotency_key: idempotencyKey || null,
        metadata: { quantity, server_boost_count: serverBoostCount },
      });
    }

    return {
      serverBoostCount,
      eligibleLevel,
      activatedLevel: nextActivated,
      alreadyProcessed: false,
    };
  }

  // ── User Boost Wallet Routes (registered before /:groupId param routes) ──
  const handleGetBoostWallet = async (req: GroupsAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    try {
      const [stats, allocations, txRes] = await Promise.all([
        syncAndFetchBoostWallet(supabase, caller.id),
        fetchUserBoostAllocations(supabase, caller.id),
        supabase
          .from('boost_transactions')
          .select('*')
          .eq('user_id', caller.id)
          .order('created_at', { ascending: false })
          .limit(40),
      ]);
      const transactions = txRes.error
        ? []
        : await enrichBoostTransactionsWithServerNames(supabase, (txRes.data ?? []) as Array<Record<string, any>>);
      res.json({ stats, allocations, transactions });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to load boost wallet.' });
    }
  };
  router.get('/boost/wallet', deps.authMiddleware, handleGetBoostWallet);
  router.get('/boosts/wallet', deps.authMiddleware, handleGetBoostWallet);

  router.get('/boosts/eligible-servers', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    try {
      const [memberRes, myBoostsRes] = await Promise.all([
        supabase.from('conversation_members').select('conversation_id').eq('user_id', caller.id),
        supabase.from('community_boosts').select('id, conversation_id, quantity, status').eq('user_id', caller.id),
      ]);
      const convIds = Array.from(
        new Set(((memberRes.data ?? []) as Array<{ conversation_id: string }>).map((m) => String(m.conversation_id)).filter(Boolean))
      );
      if (convIds.length === 0) {
        res.json({ servers: [] });
        return;
      }
      const myCountByConv = computeActiveBoostCountByServer(
        (myBoostsRes.data ?? []) as Array<Record<string, any>>
      );
      const [convRes, allServerBoostsRes] = await Promise.all([
        supabase
          .from('conversations')
          .select('id, type, name, icon_url, icon_emoji, boost_count, boost_level, activated_boost_level')
          .in('id', convIds)
          .eq('type', 'group'),
        supabase
          .from('community_boosts')
          .select('id, conversation_id, quantity, status')
          .in('conversation_id', convIds)
          .limit(5000),
      ]);
      const realCountByConv = allServerBoostsRes.error
        ? null
        : computeActiveBoostCountByServer((allServerBoostsRes.data ?? []) as Array<Record<string, any>>);
      const rows = (convRes.data ?? []) as Array<Record<string, any>>;
      const iconMap = await resolveChatMediaAssetUrlsBatch(
        supabase,
        rows.map((r) => r.icon_url)
      );
      const servers = rows
        .map((r) => {
          const id = String(r.id);
          const boostCount = realCountByConv
            ? (realCountByConv.get(id) ?? 0)
            : Math.max(0, Number(r.boost_count ?? 0));
          const progress = computeServerBoostProgress(boostCount, r.activated_boost_level);
          return {
            id,
            name: String(r.name || 'Community Server'),
            icon_url: (r.icon_url && iconMap.get(String(r.icon_url).trim())) || (r.icon_url as string | null) || null,
            icon_emoji: (r.icon_emoji as string | null) || null,
            boost_count: progress.activeBoosts,
            boost_level: progress.eligibleLevel,
            activated_boost_level: progress.activatedLevel,
            my_active_boosts: myCountByConv.get(id) ?? 0,
            progress,
          };
        })
        .sort((a, b) => b.boost_count - a.boost_count || a.name.localeCompare(b.name));
      res.json({ servers });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to load joined servers.' });
    }
  });

  const handleAcquireBoostWithCoins = async (req: GroupsAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const quantity =
      typeof req.body?.quantity === 'number' && Number.isFinite(req.body.quantity)
        ? Math.max(1, Math.min(10, Math.floor(req.body.quantity)))
        : 1;
    const idempotencyKey =
      typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
        ? req.body.idempotencyKey.trim().slice(0, 128)
        : null;

    const rate = checkSlidingRateLimit(`boost-acquire:${caller.id}`, 10, 60_000);
    if (!rate.allowed) {
      res.status(429).json({ error: `Rate limit reached. Retry in ${rate.retryAfterSec}s.` });
      return;
    }

    try {
      await syncAndFetchBoostWallet(supabase, caller.id);
      if (typeof (supabase as { rpc?: unknown }).rpc === 'function') {
        const rpcRes = await (supabase as any).rpc('boost_acquire_with_coins', {
          p_user_id: caller.id,
          p_quantity: quantity,
          p_coin_cost_per_boost: BOOST_ACQUIRE_COIN_COST,
          p_idempotency_key: idempotencyKey,
        });
        if (!rpcRes.error) {
          const stats = await syncAndFetchBoostWallet(supabase, caller.id);
          const row = Array.isArray(rpcRes.data) ? rpcRes.data[0] : rpcRes.data;
          res.status(201).json({
            stats,
            alreadyProcessed: Boolean(row?.already_processed),
          });
          return;
        }
        if (!isMissingMigration052Error(rpcRes.error)) {
          res.status(400).json({ error: String(rpcRes.error.message || 'Unable to acquire boosts.') });
          return;
        }
      }

      if (idempotencyKey) {
        const ex = await supabase
          .from('boost_transactions')
          .select('*')
          .eq('idempotency_key', idempotencyKey)
          .maybeSingle();
        if (!ex.error && ex.data) {
          const stats = await syncAndFetchBoostWallet(supabase, caller.id);
          res.json({ stats, alreadyProcessed: true });
          return;
        }
      }

      const profRes = await supabase.from('profiles').select('coins').eq('id', caller.id).maybeSingle();
      const coinsBefore = Math.max(0, Number((profRes.data as any)?.coins ?? 0));
      const totalCost = quantity * BOOST_ACQUIRE_COIN_COST;
      if (coinsBefore < totalCost) {
        res.status(400).json({
          error: `Insufficient FLICK Coins: need ${totalCost.toLocaleString()}, available ${coinsBefore.toLocaleString()}.`,
        });
        return;
      }

      const coinsAfter = coinsBefore - totalCost;
      await supabase.from('profiles').update({ coins: coinsAfter }).eq('id', caller.id);

      const currentWallet = await syncAndFetchBoostWallet(supabase, caller.id);
      const nextTotal = currentWallet.total + quantity;
      const nextAvail = Math.max(0, nextTotal - currentWallet.spent);
      await supabase
        .from('user_boost_balances')
        .update({
          total_boosts: nextTotal,
          lifetime_acquired: currentWallet.lifetimeAcquired + quantity,
          updated_at: new Date().toISOString(),
        })
        .eq('user_id', caller.id);

      await supabase.from('boost_transactions').insert({
        user_id: caller.id,
        conversation_id: null,
        tx_type: 'purchase_coins',
        boost_delta: quantity,
        balance_available_after: nextAvail,
        balance_spent_after: currentWallet.spent,
        balance_total_after: nextTotal,
        idempotency_key: idempotencyKey,
        metadata: { coins_spent: totalCost, quantity },
      });

      const stats = await syncAndFetchBoostWallet(supabase, caller.id);
      res.status(201).json({ stats, alreadyProcessed: false });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to acquire boosts.' });
    }
  };
  router.post('/boost/wallet/acquire', deps.authMiddleware, handleAcquireBoostWithCoins);
  router.post('/boosts/acquire', deps.authMiddleware, handleAcquireBoostWithCoins);

  // 1. Honest Schema Status Check (verifies whether Migration 009 is live)
  router.get('/schema-status', deps.authMiddleware, async (_req, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const requiredTables = [
      'group_roles',
      'group_channels',
      'group_invites',
      'group_bans',
      'group_join_requests',
      'group_audit_logs',
      'channel_reads',
    ];
    const missingTables: string[] = [];

    for (const tbl of requiredTables) {
      const check = await supabase.from(tbl).select('*', { head: true, count: 'exact' }).limit(1);
      if (check.error && isMissingMigration009TableError(check.error)) {
        missingTables.push(tbl);
      }
    }

    res.json({
      migration009Applied: missingTables.length === 0,
      missingTables,
    });
  });

  // 2. Discover Public Communities
  router.get('/discover', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const featuredOnly = req.query.featured === 'true';

    try {
      const { data: groups, error } = await supabase
        .from('conversations')
        .select('*')
        .eq('type', 'group')
        .eq('is_public', true)
        .order('updated_at', { ascending: false })
        .limit(60);

      if (error) throw error;

      const filtered = ((groups ?? []) as Array<Record<string, any>>).filter((g) => {
        if (g.discoverable === false) return false;
        if (featuredOnly && !g.is_featured) return false;
        if (category && category !== 'All' && (g.category || 'Gaming') !== category) return false;
        if (q) {
          const hay = `${g.name || ''} ${g.description || ''} ${g.category || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      const ids = filtered.map((g) => g.id as string);
      const countMap = new Map<string, { members: number; online: number }>();
      const myMemberSet = new Set<string>();
      const pendingRequestSet = new Set<string>();

      if (ids.length > 0) {
        const [{ data: memRows }, reqRowsRes] = await Promise.all([
          supabase.from('conversation_members').select('conversation_id, user_id').in('conversation_id', ids),
          supabase
            .from('group_join_requests')
            .select('conversation_id, status')
            .eq('user_id', caller.id)
            .eq('status', 'pending')
            .in('conversation_id', ids),
        ]);

        const memberRows = (memRows ?? []) as Array<{ conversation_id: string; user_id: string }>;
        const userIds = Array.from(new Set(memberRows.map((m) => m.user_id)));
        const profMap = await fetchProfilesMap(supabase, userIds);

        for (const m of memberRows) {
          const cur = countMap.get(m.conversation_id) ?? { members: 0, online: 0 };
          cur.members += 1;
          const prof = profMap.get(m.user_id);
          if (prof && prof.status && prof.status !== 'offline') {
            cur.online += 1;
          }
          countMap.set(m.conversation_id, cur);
          if (m.user_id === caller.id) myMemberSet.add(m.conversation_id);
        }

        if (!reqRowsRes.error) {
          for (const r of (reqRowsRes.data ?? []) as Array<{ conversation_id: string }>) {
            pendingRequestSet.add(r.conversation_id);
          }
        }
      }

      const enriched = filtered.map((g) => {
        const counts = countMap.get(g.id) ?? { members: 0, online: 0 };
        // Never leak invite_code for approval-gated groups to non-members
        const safeGroup = { ...g };
        if (safeGroup.require_approval && !myMemberSet.has(g.id)) {
          safeGroup.invite_code = null;
        }
        return {
          ...safeGroup,
          member_count: counts.members,
          online_count: counts.online,
          is_member: myMemberSet.has(g.id),
          has_pending_request: pendingRequestSet.has(g.id),
        };
      });

      res.json({ groups: enriched });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load public communities.' });
    }
  });

  // 3. Create Group (with default Discord channels, roles, invite link, audit log, & 005 fallback)
  router.post('/', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const cleanName = typeof body.name === 'string' ? body.name.trim() : '';
    if (cleanName.length < 2 || cleanName.length > 48) {
      res.status(400).json({ error: 'Group name must be between 2 and 48 characters.' });
      return;
    }
    const description =
      typeof body.description === 'string' ? body.description.trim().slice(0, 300) : '';
    const isPublic = Boolean(body.isPublic);
    const requireApproval = Boolean(body.requireApproval);
    const category =
      typeof body.category === 'string' && VALID_CATEGORIES.has(body.category)
        ? body.category
        : 'Gaming';
    const iconUrl = isSafeHttpUrl(body.iconUrl);
    const bannerUrl = isSafeHttpUrl(body.bannerUrl);
    const accentColor =
      typeof body.accentColor === 'string' && /^#[0-9A-Fa-f]{6}$/.test(body.accentColor)
        ? body.accentColor
        : '#FFFFFF';
    const communityType =
      typeof body.communityType === 'string' && VALID_COMMUNITY_TYPES.has(body.communityType)
        ? body.communityType
        : isPublic
        ? 'public'
        : 'private';
    const memberVisibility =
      body.memberVisibility === 'admins' || body.memberVisibility === 'hidden'
        ? body.memberVisibility
        : 'all';
    const defaultNotifications =
      body.defaultNotifications === 'mentions' || body.defaultNotifications === 'none'
        ? body.defaultNotifications
        : 'all';
    const iconEmoji =
      typeof body.iconEmoji === 'string' ? body.iconEmoji.trim().slice(0, 8) || null : null;
    const serverTag =
      typeof body.serverTag === 'string' ? body.serverTag.trim().toUpperCase().slice(0, 8) || null : null;
    const serverTemplate =
      typeof body.serverTemplate === 'string' ? body.serverTemplate.trim().slice(0, 32) || communityType : communityType;
    const inviteCode = makeInviteToken();

    try {
      const fullPayload027: Record<string, unknown> = {
        type: 'group',
        name: cleanName,
        description,
        is_public: isPublic,
        discoverable: isPublic,
        require_approval: requireApproval,
        privacy_level: requireApproval ? 'approval' : isPublic ? 'open' : 'invite_only',
        category,
        accent_color: accentColor,
        icon_url: iconUrl,
        banner_url: bannerUrl,
        icon_emoji: iconEmoji,
        invite_code: inviteCode,
        created_by: caller.id,
        default_notifications: defaultNotifications,
        community_type: communityType,
        member_visibility: memberVisibility,
        server_tag: serverTag,
        server_template: serverTemplate,
        theme_preset: 'monochrome',
      };

      let convRes = await supabase.from('conversations').insert(fullPayload027).select('*').single();
      if (convRes.error && isMissingMigration027Error(convRes.error)) {
        // Fallback to Migration 009 columns
        const fullPayload009: Record<string, unknown> = {
          type: 'group',
          name: cleanName,
          description,
          is_public: isPublic,
          discoverable: isPublic,
          require_approval: requireApproval,
          privacy_level: requireApproval ? 'approval' : isPublic ? 'open' : 'invite_only',
          category,
          accent_color: accentColor,
          icon_url: iconUrl,
          banner_url: bannerUrl,
          icon_emoji: iconEmoji,
          invite_code: inviteCode,
          created_by: caller.id,
          default_notifications: defaultNotifications,
        };
        convRes = await supabase.from('conversations').insert(fullPayload009).select('*').single();
      }
      if (convRes.error && isMissingMigration009TableError(convRes.error)) {
        // Fallback cleanly to Migration 005 columns if 009 is not yet applied
        convRes = await supabase
          .from('conversations')
          .insert({
            type: 'group',
            name: cleanName,
            description,
            is_public: isPublic,
            icon_url: iconUrl,
            banner_url: bannerUrl,
            invite_code: inviteCode,
            created_by: caller.id,
          })
          .select('*')
          .single();
      }

      if (convRes.error || !convRes.data) {
        throw convRes.error || new Error('Failed to create group.');
      }

      const convId = convRes.data.id as string;

      const { error: memErr } = await supabase.from('conversation_members').insert({
        conversation_id: convId,
        user_id: caller.id,
        role: 'owner',
        can_post_announcements: true,
      });
      if (memErr) throw memErr;

      // Best-effort seed default Discord roles, categories, channels, and invite
      let generalChannelId: string | null = null;
      const roleSeeds = (Object.keys(DEFAULT_ROLE_PERMISSIONS) as GroupRole[]).map((slug, idx) => ({
        conversation_id: convId,
        name: slug.charAt(0).toUpperCase() + slug.slice(1),
        slug,
        color:
          slug === 'owner'
            ? '#FFFFFF'
            : slug === 'admin'
            ? '#E5E5E5'
            : slug === 'moderator'
            ? '#A3A3A3'
            : slug === 'staff'
            ? '#737373'
            : '#525252',
        position: idx + 1,
        is_system: true,
        permissions: DEFAULT_ROLE_PERMISSIONS[slug],
      }));

      // Always seed default roles (best effort)
      await supabase
        .from('group_roles')
        .upsert(roleSeeds, { onConflict: 'conversation_id,slug' });

      // Always seed default categories & channels (INFORMATION, TEXT CHANNELS, VOICE CHANNELS)
      let infoCatId: string | null = null;
      let textCatId: string | null = null;
      let voiceCatId: string | null = null;
      let createdCategories: Array<Record<string, any>> = [];
      const catRes = await supabase
        .from('group_categories')
        .insert([
          { conversation_id: convId, name: 'INFORMATION', position: 0, is_collapsed_default: false },
          { conversation_id: convId, name: 'TEXT CHANNELS', position: 1, is_collapsed_default: false },
          { conversation_id: convId, name: 'VOICE CHANNELS', position: 2, is_collapsed_default: false },
        ])
        .select('*');
      if (!catRes.error && Array.isArray(catRes.data)) {
        createdCategories = catRes.data as Array<Record<string, any>>;
        infoCatId = createdCategories.find((c) => c.name === 'INFORMATION')?.id ?? null;
        textCatId = createdCategories.find((c) => c.name === 'TEXT CHANNELS')?.id ?? null;
        voiceCatId = createdCategories.find((c) => c.name === 'VOICE CHANNELS')?.id ?? null;
      }

      const baseChannels = [
        {
          conversation_id: convId,
          name: 'RULES',
          slug: 'rules',
          description: 'Community guidelines and expectations',
          channel_type: 'announcement',
          position: 0,
          is_private: false,
          allowed_roles: ['owner', 'admin', 'moderator', 'staff', 'member'],
          is_readonly: true,
          creator_id: caller.id,
          ...(infoCatId ? { category_id: infoCatId } : {}),
        },
        {
          conversation_id: convId,
          name: 'WELCOME',
          slug: 'welcome',
          description: 'New member arrivals and introductions',
          channel_type: 'text',
          position: 1,
          is_private: false,
          allowed_roles: ['owner', 'admin', 'moderator', 'staff', 'member'],
          is_readonly: false,
          creator_id: caller.id,
          ...(infoCatId ? { category_id: infoCatId } : {}),
        },
        {
          conversation_id: convId,
          name: 'GENERAL',
          slug: 'general',
          description: 'Main community chat & lobby',
          channel_type: 'general',
          position: 2,
          is_private: false,
          allowed_roles: ['owner', 'admin', 'moderator', 'staff', 'member'],
          is_readonly: false,
          creator_id: caller.id,
          ...(textCatId ? { category_id: textCatId } : {}),
        },
        {
          conversation_id: convId,
          name: 'ANNOUNCEMENTS',
          slug: 'announcements',
          description: 'Official community updates and schedules',
          channel_type: 'announcement',
          position: 3,
          is_private: false,
          allowed_roles: ['owner', 'admin', 'moderator', 'staff', 'member'],
          is_readonly: true,
          creator_id: caller.id,
          ...(textCatId ? { category_id: textCatId } : {}),
        },
        {
          conversation_id: convId,
          name: 'CHAT',
          slug: 'chat',
          description: 'Open daily conversations',
          channel_type: 'text',
          position: 4,
          is_private: false,
          allowed_roles: ['owner', 'admin', 'moderator', 'staff', 'member'],
          is_readonly: false,
          creator_id: caller.id,
          ...(textCatId ? { category_id: textCatId } : {}),
        },
        {
          conversation_id: convId,
          name: 'MEDIA',
          slug: 'media',
          description: 'Screenshots, clips, and shared files',
          channel_type: 'media',
          position: 5,
          is_private: false,
          allowed_roles: ['owner', 'admin', 'moderator', 'staff', 'member'],
          is_readonly: false,
          creator_id: caller.id,
          ...(textCatId ? { category_id: textCatId } : {}),
        },
        {
          conversation_id: convId,
          name: 'MEMES',
          slug: 'memes',
          description: 'Clips, jokes, and community reactions',
          channel_type: 'memes',
          position: 6,
          is_private: false,
          allowed_roles: ['owner', 'admin', 'moderator', 'staff', 'member'],
          is_readonly: false,
          creator_id: caller.id,
          ...(textCatId ? { category_id: textCatId } : {}),
        },
        {
          conversation_id: convId,
          name: 'VOICE ROOM 1',
          slug: 'voice-room-1',
          description: 'Primary live voice room',
          channel_type: 'voice',
          position: 7,
          is_private: false,
          allowed_roles: ['owner', 'admin', 'moderator', 'staff', 'member'],
          is_readonly: false,
          creator_id: caller.id,
          ...(voiceCatId ? { category_id: voiceCatId } : {}),
        },
        {
          conversation_id: convId,
          name: 'VOICE ROOM 2',
          slug: 'voice-room-2',
          description: 'Secondary live voice room',
          channel_type: 'voice',
          position: 8,
          is_private: false,
          allowed_roles: ['owner', 'admin', 'moderator', 'staff', 'member'],
          is_readonly: false,
          creator_id: caller.id,
          ...(voiceCatId ? { category_id: voiceCatId } : {}),
        },
      ];

      let chRes = await supabase
        .from('group_channels')
        .upsert(baseChannels, { onConflict: 'conversation_id,slug' })
        .select('*');
      if (
        chRes.error &&
        (isChannelTypeConstraintError(chRes.error) ||
          isMissingMigration027Error(chRes.error) ||
          isMissingMigration029Error(chRes.error))
      ) {
        const mappedWithCategories = baseChannels.map(({ creator_id: _cr, ...ch }) => ({
          ...ch,
          channel_type: ch.channel_type === 'memes' ? 'media' : ch.channel_type,
        }));
        chRes = await supabase
          .from('group_channels')
          .upsert(mappedWithCategories, { onConflict: 'conversation_id,slug' })
          .select('*');

        if (chRes.error && isMissingMigration027Error(chRes.error)) {
          const pre027Channels = mappedWithCategories.map(({ category_id: _c, ...rest }) => rest);
          chRes = await supabase
            .from('group_channels')
            .upsert(pre027Channels, { onConflict: 'conversation_id,slug' })
            .select('*');
        }
      }
      if (!chRes.error && chRes.data) {
        generalChannelId =
          (chRes.data as Array<{ id: string; slug: string }>).find((c) => c.slug === 'general')
            ?.id ?? null;
      }

      await supabase.from('group_invites').insert({
        conversation_id: convId,
        token: inviteCode,
        created_by: caller.id,
      });

      await emitOfficialBotEvent(supabase, {
        eventType: 'server_created',
        conversationId: convId,
        channelId: generalChannelId,
        actorUserId: caller.id,
        actorUsername: caller.display_name || caller.username || 'Owner',
        targetUserId: caller.id,
        targetUsername: caller.username || caller.display_name || 'Owner',
        targetDisplayName: caller.display_name,
        serverName: cleanName,
        fallbackSenderId: caller.id,
      });

      await recordAudit(supabase, {
        conversationId: convId,
        actorId: caller.id,
        action: 'group_created',
        targetType: 'group',
        targetId: convId,
        details: { name: cleanName, isPublic, category, communityType },
      });

      res.status(201).json({
        conversationId: convId,
        inviteCode,
        inviteLink: buildCanonicalInviteUrlForServer(inviteCode),
        group: convRes.data,
        categories: createdCategories.map((c) => ({
          ...c,
          is_collapsed: Boolean(c.is_collapsed_default),
        })),
        channels: chRes.error ? [] : chRes.data ?? [],
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to create group.',
      });
    }
  });

  // 4. Join Group (Invite links with expiry & usage limits, bans, & join approval workflow)
  router.post('/join', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const rate = checkSlidingRateLimit(`join:${caller.id}`, 15, 60_000);
    if (!rate.allowed) {
      res.status(429).json({ error: `Too many join attempts. Retry in ${rate.retryAfterSec}s.` });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    let code = typeof body.codeOrId === 'string' ? body.codeOrId.trim() : '';
    const requestMessage = typeof body.message === 'string' ? body.message.trim().slice(0, 300) : '';
    if (!code) {
      res.status(400).json({ error: 'Invite code or group ID is required.' });
      return;
    }

    if (code.toLowerCase().includes('invite=')) {
      code = code.split(/invite=/i).pop()!.split('&')[0]!.trim();
    } else if (code.includes('/')) {
      code = code.split('/').filter(Boolean).pop()!.trim();
    }

    try {
      let inviteRow: Record<string, any> | null = null;
      let groupRow: Record<string, any> | null = null;

      const invRes = await supabase
        .from('group_invites')
        .select('*')
        .ilike('token', code)
        .maybeSingle();

      if (!invRes.error && invRes.data) {
        inviteRow = invRes.data as Record<string, any>;
        if (inviteRow.is_revoked) {
          res.status(410).json({ error: 'This invite link has been revoked.' });
          return;
        }
        if (inviteRow.expires_at && new Date(inviteRow.expires_at).getTime() <= Date.now()) {
          res.status(410).json({ error: 'This invite link has expired.' });
          return;
        }
        if (inviteRow.max_uses !== null && inviteRow.uses_count >= inviteRow.max_uses) {
          res.status(410).json({ error: 'This invite link has reached its maximum usage limit.' });
          return;
        }
        const gRes = await supabase
          .from('conversations')
          .select('*')
          .eq('id', inviteRow.conversation_id)
          .eq('type', 'group')
          .maybeSingle();
        groupRow = gRes.data;
      } else {
        const byCodeRes = await supabase
          .from('conversations')
          .select('*')
          .eq('type', 'group')
          .ilike('invite_code', code)
          .maybeSingle();
        if (byCodeRes.data) {
          groupRow = byCodeRes.data;
        } else if (/^[0-9a-f-]{36}$/i.test(code)) {
          const byIdRes = await supabase
            .from('conversations')
            .select('*')
            .eq('type', 'group')
            .eq('is_public', true)
            .eq('id', code)
            .maybeSingle();
          groupRow = byIdRes.data;
        }
      }

      if (!groupRow) {
        res.status(404).json({ error: 'Invalid group invite code or private group.' });
        return;
      }

      const banRes = await supabase
        .from('group_bans')
        .select('id, reason')
        .eq('conversation_id', groupRow.id)
        .eq('user_id', caller.id)
        .maybeSingle();
      if (!banRes.error && banRes.data) {
        res.status(403).json({
          error: `You are banned from this group${banRes.data.reason ? `: ${banRes.data.reason}` : '.'}`,
        });
        return;
      }

      const { data: existingMem } = await supabase
        .from('conversation_members')
        .select('user_id')
        .eq('conversation_id', groupRow.id)
        .eq('user_id', caller.id)
        .maybeSingle();

      if (existingMem) {
        res.json({ status: 'joined', conversationId: groupRow.id });
        return;
      }

      const secGate = await checkJoinSecurityGate(supabase, groupRow, caller, req.firebaseUser);
      if (secGate.blocked) {
        res.status(403).json({ error: secGate.reason || 'Verification requirements not met for this community.' });
        return;
      }

      if (
        (!inviteRow && (groupRow.require_approval || groupRow.privacy_level === 'approval')) ||
        secGate.requireApproval
      ) {
        const reqUpsert = await supabase
          .from('group_join_requests')
          .upsert(
            {
              conversation_id: groupRow.id,
              user_id: caller.id,
              message: requestMessage || secGate.reason || 'Requested to join community',
              status: 'pending',
            },
            { onConflict: 'conversation_id,user_id' }
          )
          .select('*')
          .single();

        if (reqUpsert.error && isMissingMigration009TableError(reqUpsert.error)) {
          res.status(503).json({
            error: 'Join request queue requires Migration 009 in Supabase SQL Editor.',
          });
          return;
        }
        if (reqUpsert.error) throw reqUpsert.error;

        res.status(202).json({
          status: 'pending_approval',
          conversationId: groupRow.id,
          request: reqUpsert.data,
          message: secGate.reason || 'Join request sent! A group moderator or admin will review your request.',
        });
        return;
      }

      const { error: joinErr } = await supabase.from('conversation_members').insert({
        conversation_id: groupRow.id,
        user_id: caller.id,
        role: 'member',
      });
      if (joinErr) throw joinErr;

      if (inviteRow) {
        let updateQuery = supabase
          .from('group_invites')
          .update({ uses_count: (inviteRow.uses_count ?? 0) + 1 })
          .eq('id', inviteRow.id);
        if (inviteRow.max_uses !== null && inviteRow.max_uses !== undefined) {
          updateQuery = updateQuery.lt('uses_count', inviteRow.max_uses);
        }
        await updateQuery;
      }

      // Mark any pending group_invite notifications for this user & group as read
      await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('user_id', caller.id)
        .eq('type', 'group_invite')
        .eq('entity_id', groupRow.id)
        .then(() => undefined, () => undefined);

      await dispatchWelcomeTemplate(supabase, groupRow, caller.id, caller.display_name);

      await recordAudit(supabase, {
        conversationId: groupRow.id,
        actorId: caller.id,
        action: 'member_joined',
        targetType: 'member',
        targetId: caller.id,
        details: { viaInvite: Boolean(inviteRow) },
      });

      res.json({ status: 'joined', conversationId: groupRow.id });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to join group.',
      });
    }
  });

  // 4b. Public / Optional-Auth Invite Preview (for /invite/:token & ?invite= landing page)
  router.get('/invites/:token/preview', async (req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    let rawToken = typeof req.params.token === 'string' ? req.params.token.trim() : '';
    if (rawToken.toLowerCase().includes('invite=')) {
      rawToken = rawToken.split(/invite=/i).pop()!.split('&')[0]!.trim();
    } else if (rawToken.includes('/')) {
      rawToken = rawToken.split('/').filter(Boolean).pop()!.trim();
    }
    if (!rawToken || rawToken.length < 3 || rawToken.length > 64) {
      res.status(400).json({
        valid: false,
        status: 'invalid',
        error: 'Invalid invite link format.',
      });
      return;
    }

    try {
      let viewerProfileId: string | null = null;
      if (deps.optionalAuthUser) {
        const fbUser = await deps.optionalAuthUser(req).catch(() => null);
        if (fbUser?.uid) {
          const { data: viewerProf } = await supabase
            .from('profiles')
            .select('id')
            .eq('firebase_uid', fbUser.uid)
            .maybeSingle();
          viewerProfileId = viewerProf?.id ? String(viewerProf.id) : null;
        }
      }

      let inviteRow: Record<string, any> | null = null;
      let groupRow: Record<string, any> | null = null;

      const invRes = await supabase
        .from('group_invites')
        .select('*')
        .ilike('token', rawToken)
        .maybeSingle();

      if (!invRes.error && invRes.data) {
        inviteRow = invRes.data as Record<string, any>;
        const { data: gData } = await supabase
          .from('conversations')
          .select('*')
          .eq('id', inviteRow.conversation_id)
          .eq('type', 'group')
          .maybeSingle();
        groupRow = gData;
      } else {
        const { data: byCode } = await supabase
          .from('conversations')
          .select('*')
          .eq('type', 'group')
          .ilike('invite_code', rawToken)
          .maybeSingle();
        if (byCode) {
          groupRow = byCode;
        } else {
          const byCustomSlugRes = await supabase
            .from('conversations')
            .select('*')
            .eq('type', 'group')
            .ilike('custom_invite_slug', rawToken.toLowerCase())
            .maybeSingle();
          if (!byCustomSlugRes.error && byCustomSlugRes.data) {
            groupRow = byCustomSlugRes.data;
          } else if (/^[0-9a-f-]{36}$/i.test(rawToken)) {
            const { data: byId } = await supabase
              .from('conversations')
              .select('*')
              .eq('type', 'group')
              .eq('is_public', true)
              .eq('id', rawToken)
              .maybeSingle();
            groupRow = byId;
          }
        }
      }

      if (!groupRow) {
        res.status(404).json({
          valid: false,
          status: 'not_found',
          error: 'Invite link is invalid or this server is no longer available.',
        });
        return;
      }

      const { count: memberCount } = await supabase
        .from('conversation_members')
        .select('user_id', { count: 'exact', head: true })
        .eq('conversation_id', groupRow.id);

      let status:
        | 'valid'
        | 'revoked'
        | 'expired'
        | 'exhausted'
        | 'banned'
        | 'already_member' = 'valid';

      if (inviteRow?.is_revoked) {
        status = 'revoked';
      } else if (inviteRow?.expires_at && new Date(inviteRow.expires_at).getTime() <= Date.now()) {
        status = 'expired';
      } else if (
        inviteRow?.max_uses !== null &&
        inviteRow?.max_uses !== undefined &&
        (inviteRow.uses_count ?? 0) >= inviteRow.max_uses
      ) {
        status = 'exhausted';
      }

      if (viewerProfileId) {
        const [{ data: ban }, { data: mem }] = await Promise.all([
          supabase
            .from('group_bans')
            .select('id')
            .eq('conversation_id', groupRow.id)
            .eq('user_id', viewerProfileId)
            .maybeSingle(),
          supabase
            .from('conversation_members')
            .select('user_id')
            .eq('conversation_id', groupRow.id)
            .eq('user_id', viewerProfileId)
            .maybeSingle(),
        ]);
        if (ban) {
          status = 'banned';
        } else if (mem) {
          status = 'already_member';
        }
      }

      let inviter: { display_name: string; avatar_url: string | null } | null = null;
      if (inviteRow?.created_by) {
        const { data: inviterProf } = await supabase
          .from('profiles')
          .select('display_name, avatar_url')
          .eq('id', inviteRow.created_by)
          .maybeSingle();
        if (inviterProf) {
          inviter = {
            display_name: String(inviterProf.display_name || 'Member'),
            avatar_url: (inviterProf.avatar_url as string | null) ?? null,
          };
        }
      }

      const mediaMap = await resolveChatMediaAssetUrlsBatch(supabase, [
        groupRow.icon_url,
        groupRow.banner_url,
        groupRow.invite_banner_url,
        groupRow.server_tag_icon_url,
      ]);
      const resolveUrl = (raw?: unknown): string | null => {
        if (typeof raw !== 'string' || !raw.trim()) return null;
        const clean = raw.trim();
        return mediaMap.get(clean) || clean;
      };

      const safeGroup = {
        id: groupRow.id,
        name: groupRow.name || 'Community Server',
        description: groupRow.description || '',
        icon_url: resolveUrl(groupRow.icon_url),
        banner_url: resolveUrl(groupRow.banner_url),
        invite_banner_url: resolveUrl(groupRow.invite_banner_url),
        custom_invite_slug: groupRow.custom_invite_slug ?? null,
        boost_count: typeof groupRow.boost_count === 'number' ? groupRow.boost_count : 0,
        boost_level: computeBoostLevel(Number(groupRow.boost_count ?? 0)),
        activated_boost_level: resolveServerActivatedBoostLevel(groupRow),
        icon_emoji: groupRow.icon_emoji ?? null,
        accent_color: groupRow.accent_color ?? '#FFFFFF',
        category: groupRow.category ?? 'Community',
        is_verified: Boolean(groupRow.is_verified),
        is_public: Boolean(groupRow.is_public),
        require_approval: Boolean(groupRow.require_approval),
        server_tag: groupRow.server_tag ?? null,
        server_tag_icon_key: groupRow.server_tag_icon_key ?? null,
        server_tag_icon_url: resolveUrl(groupRow.server_tag_icon_url),
        server_tag_bg_color: groupRow.server_tag_bg_color ?? null,
        server_tag_text_color: groupRow.server_tag_text_color ?? null,
        server_tag_size_config: sanitizeServerTagSizeConfig(groupRow.server_tag_size_config),
        server_tag_badge_pack: groupRow.server_tag_badge_pack ?? 'classic',
        member_count: typeof memberCount === 'number' ? memberCount : 1,
        canonical_url: buildCanonicalInviteUrlForServer(
          String(groupRow.custom_invite_slug ?? inviteRow?.token ?? rawToken)
        ),
      };

      res.json({
        valid: status === 'valid' || status === 'already_member',
        status,
        invite: {
          token: inviteRow?.token ?? rawToken,
          expires_at: inviteRow?.expires_at ?? null,
          max_uses: inviteRow?.max_uses ?? null,
          uses_count: inviteRow?.uses_count ?? 0,
        },
        inviter,
        group: safeGroup,
      });
    } catch (err) {
      res.status(500).json({
        valid: false,
        status: 'error',
        error: err instanceof Error ? err.message : 'Unable to load server invitation preview.',
      });
    }
  });

  // 4c. Accept / Decline Server Invitation Explicitly
  router.post('/invites/:token/accept', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const token = typeof req.params.token === 'string' ? req.params.token.trim() : '';
    const notificationId =
      typeof req.body?.notificationId === 'string' ? req.body.notificationId.trim() : null;
    if (!token) {
      res.status(400).json({ error: 'Invite token is required.' });
      return;
    }

    try {
      let inviteRow: Record<string, any> | null = null;
      let groupRow: Record<string, any> | null = null;

      const invRes = await supabase
        .from('group_invites')
        .select('*')
        .ilike('token', token)
        .maybeSingle();

      if (!invRes.error && invRes.data) {
        inviteRow = invRes.data as Record<string, any>;
        if (inviteRow.is_revoked) {
          res.status(410).json({ error: 'This invite link has been revoked.' });
          return;
        }
        if (inviteRow.expires_at && new Date(inviteRow.expires_at).getTime() <= Date.now()) {
          res.status(410).json({ error: 'This invite link has expired.' });
          return;
        }
        if (inviteRow.max_uses !== null && inviteRow.uses_count >= inviteRow.max_uses) {
          res.status(410).json({ error: 'This invite link has reached its maximum usage limit.' });
          return;
        }
        const gRes = await supabase
          .from('conversations')
          .select('*')
          .eq('id', inviteRow.conversation_id)
          .eq('type', 'group')
          .maybeSingle();
        groupRow = gRes.data;
      } else {
        const byCodeRes = await supabase
          .from('conversations')
          .select('*')
          .eq('type', 'group')
          .ilike('invite_code', token)
          .maybeSingle();
        groupRow = byCodeRes.data;
        if (!groupRow) {
          const byCustomSlug = await supabase
            .from('conversations')
            .select('*')
            .eq('type', 'group')
            .ilike('custom_invite_slug', token.toLowerCase())
            .maybeSingle();
          if (!byCustomSlug.error && byCustomSlug.data) {
            groupRow = byCustomSlug.data;
          }
        }
      }

      if (!groupRow) {
        res.status(404).json({ error: 'Invite link is invalid or the server no longer exists.' });
        return;
      }

      const { data: banRow } = await supabase
        .from('group_bans')
        .select('id, reason')
        .eq('conversation_id', groupRow.id)
        .eq('user_id', caller.id)
        .maybeSingle();

      if (banRow) {
        res.status(403).json({
          error: `You are banned from this group${banRow.reason ? `: ${banRow.reason}` : '.'}`,
        });
        return;
      }

      const { data: existingMem } = await supabase
        .from('conversation_members')
        .select('user_id')
        .eq('conversation_id', groupRow.id)
        .eq('user_id', caller.id)
        .maybeSingle();

      if (existingMem) {
        if (notificationId) {
          await supabase
            .from('notifications')
            .update({ is_read: true })
            .eq('id', notificationId)
            .eq('user_id', caller.id)
            .then(() => undefined, () => undefined);
        }
        res.json({ status: 'already_member', conversationId: groupRow.id });
        return;
      }

      if (typeof groupRow.max_members === 'number' && groupRow.max_members > 0) {
        const { count: currentMembers } = await supabase
          .from('conversation_members')
          .select('user_id', { count: 'exact', head: true })
          .eq('conversation_id', groupRow.id);
        if (typeof currentMembers === 'number' && currentMembers >= groupRow.max_members) {
          res.status(409).json({ error: 'This server has reached its maximum member capacity.' });
          return;
        }
      }

      const secGate = await checkJoinSecurityGate(supabase, groupRow, caller, req.firebaseUser);
      if (secGate.blocked) {
        res.status(403).json({ error: secGate.reason || 'Verification requirements not met for this server.' });
        return;
      }

      const { error: joinErr } = await supabase.from('conversation_members').insert({
        conversation_id: groupRow.id,
        user_id: caller.id,
        role: 'member',
      });
      if (joinErr) throw joinErr;

      if (inviteRow) {
        let updateQuery = supabase
          .from('group_invites')
          .update({ uses_count: (inviteRow.uses_count ?? 0) + 1 })
          .eq('id', inviteRow.id);
        if (inviteRow.max_uses !== null && inviteRow.max_uses !== undefined) {
          updateQuery = updateQuery.lt('uses_count', inviteRow.max_uses);
        }
        await updateQuery;
      }

      await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('user_id', caller.id)
        .eq('type', 'group_invite')
        .eq('entity_id', groupRow.id)
        .then(() => undefined, () => undefined);

      await dispatchWelcomeTemplate(supabase, groupRow, caller.id, caller.display_name);

      await recordAudit(supabase, {
        conversationId: groupRow.id,
        actorId: caller.id,
        action: 'member_joined',
        targetType: 'member',
        targetId: caller.id,
        details: { viaInvite: true },
      });

      res.json({ status: 'joined', conversationId: groupRow.id });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to accept group invite.',
      });
    }
  });

  router.post('/invites/:token/decline', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const token = typeof req.params.token === 'string' ? req.params.token.trim() : '';
    const notificationId =
      typeof req.body?.notificationId === 'string' ? req.body.notificationId.trim() : null;
    const groupId = typeof req.body?.groupId === 'string' ? req.body.groupId.trim() : null;

    if (notificationId) {
      await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('id', notificationId)
        .eq('user_id', caller.id)
        .then(() => undefined, () => undefined);
    } else if (groupId) {
      await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('user_id', caller.id)
        .eq('type', 'group_invite')
        .eq('entity_id', groupId)
        .then(() => undefined, () => undefined);
    } else if (token) {
      const { data: invRow } = await supabase
        .from('group_invites')
        .select('conversation_id')
        .ilike('token', token)
        .maybeSingle();
      if (invRow?.conversation_id) {
        await supabase
          .from('notifications')
          .update({ is_read: true })
          .eq('user_id', caller.id)
          .eq('type', 'group_invite')
          .eq('entity_id', invRow.conversation_id)
          .then(() => undefined, () => undefined);
      }
    }

    res.json({ declined: true });
  });

  // 5. Full Group Workspace & Dashboard (Permissions-filtered on server)
  router.get('/:groupId/workspace', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group) {
      res.status(404).json({ error: 'Group not found.' });
      return;
    }
    if (ctx.isBanned || !ctx.member) {
      res.status(403).json({ error: 'You do not have access to this group.' });
      return;
    }

    const isLite = req.query.lite === '1' || req.query.lite === 'true';
    const startedAt = Date.now();
    try {
      const emptyRows = Promise.resolve({ data: [] as Array<Record<string, any>>, error: null });
      const [
        { data: memRows },
        chRes,
        catRes,
        eventsRes,
        boostsRes,
        exprRes,
        soundRes,
        invRes,
        banRes,
        jrRes,
        repRes,
        auditRes,
        msgCountRes,
        msg24Res,
      ] = await Promise.all([
        supabase.from('conversation_members').select('*').eq('conversation_id', groupId),
        supabase.from('group_channels').select('*').eq('conversation_id', groupId).order('position', { ascending: true }),
        supabase.from('group_categories').select('*').eq('conversation_id', groupId).order('position', { ascending: true }),
        isLite ? emptyRows : supabase.from('community_events').select('*').eq('conversation_id', groupId).order('starts_at', { ascending: true }).limit(50),
        isLite ? emptyRows : supabase.from('community_boosts').select('*').eq('conversation_id', groupId).order('created_at', { ascending: false }).limit(5000),
        isLite ? emptyRows : supabase.from('community_expressions').select('*').eq('conversation_id', groupId).order('created_at', { ascending: false }).limit(260),
        isLite ? emptyRows : supabase.from('community_soundboard').select('*').eq('conversation_id', groupId).order('created_at', { ascending: false }).limit(64),
        !isLite && (ctx.permissions.invite_members || ctx.permissions.manage_invites || ctx.permissions.manage_group_settings)
          ? supabase.from('group_invites').select('*').eq('conversation_id', groupId).order('created_at', { ascending: false })
          : emptyRows,
        !isLite && (ctx.permissions.ban_members || ctx.permissions.view_audit_log)
          ? supabase.from('group_bans').select('*').eq('conversation_id', groupId).order('created_at', { ascending: false })
          : emptyRows,
        !isLite && ctx.permissions.manage_members
          ? supabase.from('group_join_requests').select('*').eq('conversation_id', groupId).order('created_at', { ascending: false })
          : emptyRows,
        !isLite && ctx.permissions.manage_messages
          ? supabase.from('reports').select('*').eq('conversation_id', groupId).order('created_at', { ascending: false }).limit(50)
          : emptyRows,
        !isLite && ctx.permissions.view_audit_log
          ? supabase.from('group_audit_logs').select('*').eq('conversation_id', groupId).order('created_at', { ascending: false }).limit(80)
          : emptyRows,
        isLite
          ? Promise.resolve({ count: 0 })
          : supabase.from('messages').select('id', { count: 'estimated', head: true }).eq('conversation_id', groupId).is('deleted_at', null),
        isLite
          ? Promise.resolve({ count: 0 })
          : supabase
              .from('messages')
              .select('id', { count: 'estimated', head: true })
              .eq('conversation_id', groupId)
              .is('deleted_at', null)
              .gte('created_at', new Date(Date.now() - 86_400_000).toISOString()),
      ]);

      const migration009Applied = !chRes.error || !isMissingMigration009TableError(chRes.error);
      const migration027Applied = !catRes.error || !isMissingMigration027Error(catRes.error);

      let workspaceCategories: Array<Record<string, any>> = catRes.error
        ? []
        : ((catRes.data ?? []) as Array<Record<string, any>>);
      let workspaceChannels: Array<Record<string, any>> = chRes.error
        ? []
        : ((chRes.data ?? []) as Array<Record<string, any>>);

      const canAutoHealWorkspace =
        ctx.member.role === 'owner' ||
        ctx.member.role === 'admin' ||
        Boolean(ctx.permissions.manage_channels) ||
        ctx.group.created_by === caller.id;

      // Auto-heal missing default categories first (if Migration 027 table exists)
      if (migration027Applied && workspaceCategories.length === 0 && canAutoHealWorkspace) {
        const seededCats = await supabase
          .from('group_categories')
          .insert([
            { conversation_id: groupId, name: 'INFORMATION', position: 0, is_collapsed_default: false },
            { conversation_id: groupId, name: 'TEXT CHANNELS', position: 1, is_collapsed_default: false },
            { conversation_id: groupId, name: 'VOICE CHANNELS', position: 2, is_collapsed_default: false },
          ])
          .select('*');
        if (!seededCats.error && Array.isArray(seededCats.data)) {
          workspaceCategories = seededCats.data as Array<Record<string, any>>;
        }
      }

      const infoId =
        workspaceCategories.find((c) => String(c.name).toUpperCase() === 'INFORMATION')?.id ??
        workspaceCategories[0]?.id ??
        null;
      const textId =
        workspaceCategories.find((c) => String(c.name).toUpperCase() === 'TEXT CHANNELS')?.id ??
        workspaceCategories[0]?.id ??
        null;
      const voiceId =
        workspaceCategories.find((c) => String(c.name).toUpperCase() === 'VOICE CHANNELS')?.id ??
        textId ??
        null;

      // Link any existing uncategorized channels cleanly
      if (migration027Applied && (textId || voiceId) && workspaceChannels.length > 0 && canAutoHealWorkspace) {
        for (const ch of workspaceChannels) {
          if (!ch.category_id) {
            const targetCat =
              ch.channel_type === 'voice'
                ? voiceId
                : ch.slug === 'rules' || ch.slug === 'welcome'
                ? infoId ?? textId
                : textId;
            if (targetCat) {
              await supabase
                .from('group_channels')
                .update({ category_id: targetCat })
                .eq('id', ch.id)
                .eq('conversation_id', groupId);
              ch.category_id = targetCat;
            }
          }
        }
      }

      // Auto-heal missing channels independently (fixes communities whose categories exist but channels failed to seed)
      if (migration009Applied && workspaceChannels.length === 0 && canAutoHealWorkspace) {
        const defChs = [
          { conversation_id: groupId, name: 'RULES', slug: 'rules', description: 'Community guidelines and expectations', channel_type: 'announcement', position: 0, is_private: false, allowed_roles: ['owner', 'admin', 'moderator', 'staff', 'member'], is_readonly: true, ...(infoId ? { category_id: infoId } : {}) },
          { conversation_id: groupId, name: 'WELCOME', slug: 'welcome', description: 'New member arrivals and introductions', channel_type: 'text', position: 1, is_private: false, allowed_roles: ['owner', 'admin', 'moderator', 'staff', 'member'], is_readonly: false, ...(infoId ? { category_id: infoId } : {}) },
          { conversation_id: groupId, name: 'GENERAL', slug: 'general', description: 'Main community chat & lobby', channel_type: 'general', position: 2, is_private: false, allowed_roles: ['owner', 'admin', 'moderator', 'staff', 'member'], is_readonly: false, ...(textId ? { category_id: textId } : {}) },
          { conversation_id: groupId, name: 'ANNOUNCEMENTS', slug: 'announcements', description: 'Official community updates and schedules', channel_type: 'announcement', position: 3, is_private: false, allowed_roles: ['owner', 'admin', 'moderator', 'staff', 'member'], is_readonly: true, ...(textId ? { category_id: textId } : {}) },
          { conversation_id: groupId, name: 'CHAT', slug: 'chat', description: 'Open daily conversations', channel_type: 'text', position: 4, is_private: false, allowed_roles: ['owner', 'admin', 'moderator', 'staff', 'member'], is_readonly: false, ...(textId ? { category_id: textId } : {}) },
          { conversation_id: groupId, name: 'MEDIA', slug: 'media', description: 'Screenshots, clips, and shared files', channel_type: 'media', position: 5, is_private: false, allowed_roles: ['owner', 'admin', 'moderator', 'staff', 'member'], is_readonly: false, ...(textId ? { category_id: textId } : {}) },
          { conversation_id: groupId, name: 'MEMES', slug: 'memes', description: 'Clips, jokes, and community reactions', channel_type: 'memes', position: 6, is_private: false, allowed_roles: ['owner', 'admin', 'moderator', 'staff', 'member'], is_readonly: false, ...(textId ? { category_id: textId } : {}) },
          { conversation_id: groupId, name: 'VOICE ROOM 1', slug: 'voice-room-1', description: 'Primary live voice room', channel_type: 'voice', position: 7, is_private: false, allowed_roles: ['owner', 'admin', 'moderator', 'staff', 'member'], is_readonly: false, ...(voiceId ? { category_id: voiceId } : {}) },
          { conversation_id: groupId, name: 'VOICE ROOM 2', slug: 'voice-room-2', description: 'Secondary live voice room', channel_type: 'voice', position: 8, is_private: false, allowed_roles: ['owner', 'admin', 'moderator', 'staff', 'member'], is_readonly: false, ...(voiceId ? { category_id: voiceId } : {}) },
        ];
        let seededChs = await supabase
          .from('group_channels')
          .upsert(defChs, { onConflict: 'conversation_id,slug' })
          .select('*');
        if (
          seededChs.error &&
          (isChannelTypeConstraintError(seededChs.error) || isMissingMigration027Error(seededChs.error))
        ) {
          const mappedDefChs = defChs.map((c) => ({
            ...c,
            channel_type: c.channel_type === 'memes' ? 'media' : c.channel_type,
          }));
          seededChs = await supabase
            .from('group_channels')
            .upsert(mappedDefChs, { onConflict: 'conversation_id,slug' })
            .select('*');
          if (seededChs.error && isMissingMigration027Error(seededChs.error)) {
            seededChs = await supabase
              .from('group_channels')
              .upsert(
                mappedDefChs.map(({ category_id: _c, ...rest }) => rest),
                { onConflict: 'conversation_id,slug' }
              )
              .select('*');
          }
        }
        if (!seededChs.error && Array.isArray(seededChs.data)) {
          workspaceChannels = seededChs.data as Array<Record<string, any>>;
        }
      }

      const rawEvents = eventsRes.error ? [] : ((eventsRes.data ?? []) as Array<Record<string, any>>);
      const eventIds = rawEvents.map((ev) => String(ev.id));
      const rsvpRes =
        eventIds.length > 0 && migration027Applied
          ? await supabase.from('community_event_rsvps').select('*').in('event_id', eventIds)
          : { data: [], error: null };
      const rsvpRows = rsvpRes.error ? [] : ((rsvpRes.data ?? []) as Array<Record<string, any>>);

      const members = (memRows ?? []) as Array<Record<string, any>>;
      const allProfileIds = [
        ...members.map((m) => m.user_id),
        ...rawEvents.map((ev) => ev.creator_id || ev.created_by),
        ...rsvpRows.map((r) => r.user_id),
        ...((boostsRes.data ?? []) as Array<Record<string, any>>).map((b) => b.user_id),
        ...((invRes.data ?? []) as Array<Record<string, any>>).map((i) => i.created_by),
        ...((banRes.data ?? []) as Array<Record<string, any>>).flatMap((b) => [b.user_id, b.banned_by]),
        ...((jrRes.data ?? []) as Array<Record<string, any>>).map((r) => r.user_id),
        ...((repRes.data ?? []) as Array<Record<string, any>>).flatMap((r) => [r.reporter_id, r.target_user_id]),
        ...((auditRes.data ?? []) as Array<Record<string, any>>).map((a) => a.actor_id),
      ].filter(Boolean);

      const profileMap = await fetchProfilesMap(supabase, allProfileIds);
      const roleById = new Map(ctx.roles.map((r) => [r.id as string, r]));
      const callerRole = ctx.member.role as GroupRole;
      const callerCustomSlug = ctx.member.custom_role_id
        ? roleById.get(ctx.member.custom_role_id)?.slug ?? null
        : null;

      const visibleChannels = workspaceChannels.filter((ch) => {
        if (!ch.is_private) return true;
        if (
          callerRole === 'owner' ||
          callerRole === 'admin' ||
          ctx.permissions.administrator ||
          ctx.permissions.manage_channels
        ) {
          return true;
        }
        const allowed = Array.isArray(ch.allowed_roles) ? ch.allowed_roles : [];
        return allowed.includes(callerRole) || (callerCustomSlug && allowed.includes(callerCustomSlug));
      });

      const categories = workspaceCategories.map((c) => ({
        ...c,
        is_collapsed: Boolean(c.is_collapsed_default),
      }));

      const events: Array<Record<string, any>> = rawEvents.map((ev) => {
        const evRsvps = rsvpRows.filter((r) => r.event_id === ev.id && r.status === 'going');
        const creatorId = ev.creator_id || ev.created_by;
        return {
          ...ev,
          creator_id: creatorId,
          location: ev.location_label || ev.location || '',
          creator: creatorId ? profileMap.get(creatorId) : undefined,
          attendees_count: evRsvps.length,
          attending_by_me: evRsvps.some((r) => r.user_id === caller.id),
          attendees: evRsvps.map((r) => ({
            ...r,
            profile: profileMap.get(r.user_id),
          })),
        };
      });

      const rawBoostRows = boostsRes.error ? [] : ((boostsRes.data ?? []) as Array<Record<string, any>>);
      const activeBoostRows = rawBoostRows.filter((b) => b.status !== 'removed' && b.status !== 'expired');
      const boosts = activeBoostRows.map((b) => ({
        ...b,
        profile: b.user_id ? profileMap.get(b.user_id) : undefined,
      }));

      const rawExprRows = exprRes.error
        ? []
        : ((exprRes.data ?? []) as Array<Record<string, any>>);
      const rawSoundRows = soundRes.error
        ? []
        : ((soundRes.data ?? []) as Array<Record<string, any>>);
      const signedWorkspaceMap = await resolveChatMediaAssetUrlsBatch(supabase, [
        ctx.group.server_tag_icon_url,
        ctx.group.icon_url,
        ctx.group.banner_url,
        ctx.group.invite_banner_url,
        ...rawExprRows.flatMap((ex) => [ex.url || ex.media_url, ex.thumbnail_url]),
        ...rawSoundRows.map((sd) => sd.audio_url),
      ]);
      const expressions = rawExprRows.map((ex) => {
        const rawUrl = String(ex.url || ex.media_url || '').trim();
        const rawThumb = typeof ex.thumbnail_url === 'string' ? ex.thumbnail_url.trim() : '';
        const resolvedUrl = rawUrl ? signedWorkspaceMap.get(rawUrl) || rawUrl : '';
        const resolvedThumb = rawThumb ? signedWorkspaceMap.get(rawThumb) || rawThumb : null;
        return {
          ...ex,
          url: resolvedUrl,
          media_url: resolvedUrl,
          thumbnail_url: resolvedThumb,
        };
      });
      const soundboard = rawSoundRows.map((sd) => {
        const rawAudio = String(sd.audio_url || '').trim();
        return {
          ...sd,
          audio_url: rawAudio ? signedWorkspaceMap.get(rawAudio) || rawAudio : '',
        };
      });

      const onlineMembers = members.filter((m) => {
        const prof = profileMap.get(m.user_id);
        return prof && prof.status && prof.status !== 'offline';
      }).length;

      const enrichedMembers = members.map((m) => ({
        ...m,
        role: m.user_id === ctx.group!.created_by ? 'owner' : m.role,
        profile: profileMap.get(m.user_id),
        custom_role: m.custom_role_id ? roleById.get(m.custom_role_id) ?? null : null,
      }));

      const invites: Array<Record<string, any>> = invRes.error
        ? []
        : ((invRes.data ?? []) as Array<Record<string, any>>).map((inv) => ({
            ...inv,
            creator: inv.created_by ? profileMap.get(inv.created_by) : undefined,
          }));

      const bans: Array<Record<string, any>> = banRes.error
        ? []
        : ((banRes.data ?? []) as Array<Record<string, any>>).map((b) => ({
            ...b,
            profile: profileMap.get(b.user_id),
            banner: b.banned_by ? profileMap.get(b.banned_by) : undefined,
          }));

      const joinRequests: Array<Record<string, any>> = jrRes.error
        ? []
        : ((jrRes.data ?? []) as Array<Record<string, any>>).map((jr) => ({
            ...jr,
            profile: profileMap.get(jr.user_id),
          }));

      const reports: Array<Record<string, any>> = repRes.error
        ? []
        : ((repRes.data ?? []) as Array<Record<string, any>>).map((r) => ({
            ...r,
            reporter: profileMap.get(r.reporter_id),
            target_user: r.target_user_id ? profileMap.get(r.target_user_id) : undefined,
          }));

      const auditLogs: Array<Record<string, any>> = auditRes.error
        ? []
        : ((auditRes.data ?? []) as Array<Record<string, any>>).map((a) => ({
            ...a,
            actor: a.actor_id ? profileMap.get(a.actor_id) : undefined,
          }));

      const totalBoosts =
        !isLite && !boostsRes.error
          ? computeActiveBoostCountFromRows(rawBoostRows)
          : typeof ctx.group.boost_count === 'number'
          ? Math.max(0, ctx.group.boost_count)
          : 0;
      const boostProgress = computeServerBoostProgress(totalBoosts, ctx.group.activated_boost_level);
      const eligibleBoostLevel = boostProgress.eligibleLevel;
      const activatedBoostLevel = boostProgress.activatedLevel;
      const boostEntitlements = getServerBoostEntitlements(activatedBoostLevel);

      const overridesRes = await supabase
        .from('channel_permission_overrides')
        .select('*')
        .eq('conversation_id', groupId);
      const migration028Applied = !overridesRes.error || !isMissingMigration028Error(overridesRes.error);
      const permissionOverrides = overridesRes.error ? [] : (overridesRes.data ?? []);

      const alertsRes =
        !isLite && (ctx.permissions.manage_security || ctx.permissions.view_audit_log)
          ? await supabase
              .from('group_security_alerts')
              .select('*')
              .eq('conversation_id', groupId)
              .order('created_at', { ascending: false })
              .limit(60)
          : { data: [], error: null };
      const securityAlerts = alertsRes.error
        ? []
        : ((alertsRes.data ?? []) as Array<Record<string, any>>).map((al) => ({
            ...al,
            user: al.user_id ? profileMap.get(String(al.user_id)) : undefined,
          }));

      const roleMemberCounts = computeRealRoleMemberCounts(
        ctx.roles.map((r) => ({
          id: String(r.id),
          slug: String(r.slug),
          name: String(r.name),
          is_system: Boolean(r.is_system),
        })),
        members.map((m) => ({
          user_id: String(m.user_id),
          role: String(m.role ?? 'member'),
          custom_role_id: (m.custom_role_id as string | null) ?? null,
          additional_role_ids: Array.isArray(m.additional_role_ids)
            ? (m.additional_role_ids as string[])
            : null,
        }))
      );
      const myActiveBoostsOnServer = rawBoostRows
        .filter((b) => b.status !== 'removed' && b.status !== 'expired' && String(b.user_id) === caller.id)
        .reduce((sum, b) => sum + Math.max(1, Number(b.quantity ?? 1)), 0);

      const roleIconUrls = ctx.roles
        .flatMap((r) => [r.icon_url, typeof r.icon_emoji === 'string' && /^https?:\/\//i.test(r.icon_emoji) ? r.icon_emoji : null])
        .filter((u): u is string => Boolean(u));
      if (roleIconUrls.length > 0) {
        const signedRoleMap = await resolveChatMediaAssetUrlsBatch(supabase, roleIconUrls);
        for (const [k, v] of signedRoleMap.entries()) {
          signedWorkspaceMap.set(k, v);
        }
      }

      const rolesWithCounts = ctx.roles.map((r) => ({
        ...r,
        icon_url:
          (r.icon_url && signedWorkspaceMap.get(String(r.icon_url).trim())) ||
          (typeof r.icon_url === 'string' ? r.icon_url : null),
        icon_emoji:
          typeof r.icon_emoji === 'string' && /^https?:\/\//i.test(r.icon_emoji)
            ? signedWorkspaceMap.get(r.icon_emoji.trim()) || r.icon_emoji
            : r.icon_emoji ?? null,
        member_count: roleMemberCounts[String(r.id)] ?? 0,
      }));

      if (process.env.NODE_ENV !== 'production') {
        const elapsedMs = Date.now() - startedAt;
        if (elapsedMs > 200) {
          console.warn(`[perf][groupsRouter] GET /${groupId}/workspace (lite=${isLite}) took ${elapsedMs}ms`);
        }
      }
      res.json({
        group: {
          ...ctx.group,
          icon_url:
            (ctx.group.icon_url && signedWorkspaceMap.get(String(ctx.group.icon_url).trim())) ||
            ctx.group.icon_url,
          banner_url:
            (ctx.group.banner_url && signedWorkspaceMap.get(String(ctx.group.banner_url).trim())) ||
            ctx.group.banner_url,
          invite_banner_url:
            (
              (ctx.group.invite_banner_url &&
                signedWorkspaceMap.get(String(ctx.group.invite_banner_url).trim())) ||
              ctx.group.invite_banner_url
            ) ?? null,
          server_tag_icon_url:
            (ctx.group.server_tag_icon_url &&
              signedWorkspaceMap.get(String(ctx.group.server_tag_icon_url).trim())) ||
            ctx.group.server_tag_icon_url,
          boost_count: totalBoosts,
          boost_level: eligibleBoostLevel,
          activated_boost_level: activatedBoostLevel,
          members: enrichedMembers,
          channels: visibleChannels,
          categories,
          roles: rolesWithCounts,
        },
        myPermissions: ctx.permissions,
        myActiveBoostsOnServer,
        stats: {
          totalMembers: members.length,
          onlineMembers,
          totalMessages: msgCountRes.count ?? 0,
          messagesLast24h: msg24Res.count ?? 0,
          pendingJoinRequests: joinRequests.filter((j) => j.status === 'pending').length,
          openReportsCount: reports.filter((r) => ['open', 'pending', 'under_review'].includes(String(r.status))).length,
          activeInvitesCount: invites.filter(
            (i) => !i.is_revoked && (!i.expires_at || new Date(i.expires_at).getTime() > Date.now())
          ).length,
          channelCount: visibleChannels.length,
          eventsCount: events.filter((e) => e.status !== 'cancelled').length,
          boostCount: totalBoosts,
        },
        roles: rolesWithCounts,
        categories,
        channels: visibleChannels,
        events,
        boosts,
        expressions,
        soundboard,
        boostEntitlements,
        boostProgress,
        invites,
        bans,
        joinRequests,
        reports,
        securityAlerts,
        auditLogs,
        permissionOverrides,
        migration009Applied,
        migration027Applied,
        migration028Applied,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load workspace.' });
    }
  });

  // 6. Update Group Overview, Personalization, Discovery, Notifications, Privacy & Security
  router.patch('/:groupId/settings', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group) {
      res.status(404).json({ error: 'Group not found.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const bodyKeys = Object.keys(body);
    if (bodyKeys.length === 0) {
      res.status(400).json({ error: 'No group settings fields provided.' });
      return;
    }

    const immutableKeys = ['id', 'type', 'dm_pair_key', 'created_by', 'created_at', 'invite_code'];
    if (bodyKeys.some((k) => immutableKeys.includes(k))) {
      res.status(403).json({ error: 'Forbidden: immutable or restricted conversation fields cannot be updated here.' });
      return;
    }

    const infoKeys = new Set([
      'name',
      'description',
      'accent_color',
      'icon_emoji',
      'category',
      'server_tag',
      'server_tag_icon_key',
      'server_tag_icon_url',
      'server_tag_bg_color',
      'server_tag_text_color',
      'server_tag_size_config',
      'server_tag_badge_pack',
      'server_template',
      'theme_preset',
      'community_type',
    ]);
    const bannerKeys = new Set(['banner_url', 'invite_banner_url']);
    const logoKeys = new Set(['icon_url']);
    const settingsKeys = new Set([
      'is_public',
      'discoverable',
      'require_approval',
      'voice_room_enabled',
      'announcements_only',
      'privacy_level',
      'default_notifications',
      'slowmode_seconds',
      'member_visibility',
      'welcome_message',
      'welcome_templates',
      'welcome_random_enabled',
      'message_settings',
      'member_rules',
      'allow_direct_messages',
      'allow_message_requests',
      'filter_unknown_members',
      'hide_muted_channels',
      'community_enabled',
      'inactive_channel_id',
      'inactive_timeout_seconds',
      'inactive_warning_seconds',
      'inactive_auto_archive',
      'system_channel_id',
      'system_welcome_messages',
      'system_welcome_stickers',
      'system_boost_messages',
      'system_setup_tips',
      'show_boost_progress_bar',
      'speech_alerts_config',
      'custom_invite_slug',
      'voice_bitrate_kbps',
      'hd_streaming_enabled',
    ]);
    const automodKeys = new Set([
      'automod_enabled',
      'automod_blocked_words',
      'automod_anti_spam',
      'automod_config',
    ]);
    const securityKeys = new Set([
      'security_verification_level',
      'security_join_protection',
      'security_suspicious_alerts',
    ]);
    const badgeKeys = new Set(['is_verified', 'is_featured']);

    const touchesBadges = bodyKeys.some((k) => badgeKeys.has(k));
    const touchesInfo = bodyKeys.some((k) => infoKeys.has(k));
    const touchesBanner = bodyKeys.some((k) => bannerKeys.has(k));
    const touchesLogo = bodyKeys.some((k) => logoKeys.has(k));
    const touchesSettings = bodyKeys.some((k) => settingsKeys.has(k));
    const touchesAutomod = bodyKeys.some((k) => automodKeys.has(k));
    const touchesSecurity = bodyKeys.some((k) => securityKeys.has(k));
    const hasRecognizedKey =
      touchesBadges ||
      touchesInfo ||
      touchesBanner ||
      touchesLogo ||
      touchesSettings ||
      touchesAutomod ||
      touchesSecurity;

    if (!hasRecognizedKey) {
      res.status(400).json({ error: 'No valid group settings fields provided.' });
      return;
    }

    const isPlatformAdmin = touchesBadges
      ? await deps.isVerifiedPlatformAdmin(req.firebaseUser!, supabase)
      : false;

    if (touchesBadges && !isPlatformAdmin) {
      res.status(403).json({
        error: 'Forbidden: Only verified PRIME FLICK platform admins may assign verification or featured badges.',
      });
      return;
    }

    if (touchesInfo && !ctx.permissions.edit_group_info && !ctx.permissions.manage_community) {
      res.status(403).json({ error: 'Forbidden: missing edit_group_info permission.' });
      return;
    }
    if (touchesBanner && !ctx.permissions.edit_group_info && !ctx.permissions.manage_banner) {
      res.status(403).json({ error: 'Forbidden: missing manage_banner permission.' });
      return;
    }
    if (touchesLogo && !ctx.permissions.edit_group_info && !ctx.permissions.manage_logo) {
      res.status(403).json({ error: 'Forbidden: missing manage_logo permission.' });
      return;
    }
    if (touchesSettings && !ctx.permissions.manage_group_settings && !ctx.permissions.manage_community) {
      res.status(403).json({ error: 'Forbidden: missing manage_group_settings permission.' });
      return;
    }
    if (touchesAutomod && !ctx.permissions.manage_automod && !ctx.permissions.manage_group_settings) {
      res.status(403).json({ error: 'Forbidden: missing manage_automod permission.' });
      return;
    }
    if (touchesSecurity && !ctx.permissions.manage_security && !ctx.permissions.manage_group_settings) {
      res.status(403).json({ error: 'Forbidden: missing manage_security permission.' });
      return;
    }

    const updatePayload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if ('name' in body) {
      if (typeof body.name !== 'string') {
        res.status(400).json({ error: 'Group name must be a text string.' });
        return;
      }
      const clean = body.name.trim();
      if (clean.length < 2 || clean.length > 48) {
        res.status(400).json({ error: 'Group name must be between 2 and 48 characters.' });
        return;
      }
      updatePayload.name = clean;
    }

    if ('description' in body) {
      if (typeof body.description !== 'string') {
        res.status(400).json({ error: 'Group description must be a text string.' });
        return;
      }
      updatePayload.description = body.description.trim().slice(0, 300);
    }

    const boostEntitlements = getServerBoostEntitlements(resolveServerActivatedBoostLevel(ctx.group));

    if ('icon_url' in body) {
      if (body.icon_url === null) {
        updatePayload.icon_url = null;
      } else {
        const safeUrl = isSafeHttpUrl(body.icon_url);
        if (!safeUrl) {
          res.status(400).json({ error: 'Invalid group icon URL.' });
          return;
        }
        if (isAnimatedGifUrl(safeUrl) && !boostEntitlements.animatedServerIcon) {
          res.status(403).json({
            error: 'Animated Server Icon unlocks at Server Boost Level 1 (2 boosts).',
            requiredBoostLevel: 1,
          });
          return;
        }
        updatePayload.icon_url = safeUrl;
      }
    }

    if ('banner_url' in body) {
      if (body.banner_url === null) {
        updatePayload.banner_url = null;
      } else {
        const safeUrl = isSafeHttpUrl(body.banner_url);
        if (!safeUrl) {
          res.status(400).json({ error: 'Invalid group banner URL.' });
          return;
        }
        if (!boostEntitlements.serverBanner) {
          res.status(403).json({
            error: 'Server Banner unlocks at Server Boost Level 2 (5 boosts).',
            requiredBoostLevel: 2,
          });
          return;
        }
        if (isAnimatedGifUrl(safeUrl) && !boostEntitlements.animatedServerBanner) {
          res.status(403).json({
            error: 'Animated Server Banner unlocks at Server Boost Level 2 (5 boosts).',
            requiredBoostLevel: 2,
          });
          return;
        }
        updatePayload.banner_url = safeUrl;
      }
    }

    if ('invite_banner_url' in body) {
      if (body.invite_banner_url === null || body.invite_banner_url === '') {
        updatePayload.invite_banner_url = null;
      } else {
        const safeUrl = isSafeHttpUrl(body.invite_banner_url);
        if (!safeUrl) {
          res.status(400).json({ error: 'Invalid custom server invite banner URL.' });
          return;
        }
        if (!boostEntitlements.customInviteBanner) {
          res.status(403).json({
            error: 'Custom Server Invite Banner unlocks at Server Boost Level 1 (2 boosts).',
            requiredBoostLevel: 1,
          });
          return;
        }
        updatePayload.invite_banner_url = safeUrl;
      }
    }

    if ('custom_invite_slug' in body) {
      if (body.custom_invite_slug === null || body.custom_invite_slug === '') {
        updatePayload.custom_invite_slug = null;
      } else {
        if (!boostEntitlements.customInviteLink) {
          res.status(403).json({
            error: 'Custom Server Invite Link unlocks at Server Boost Level 2 (5 boosts).',
            requiredBoostLevel: 2,
          });
          return;
        }
        const normalizedSlug = String(body.custom_invite_slug || '').trim().toLowerCase();
        const reserved = new Set(['invite', 'discover', 'settings', 'api', 'boosts', 'admin', 'flick']);
        if (!isValidCustomInviteSlug(normalizedSlug) || reserved.has(normalizedSlug)) {
          res.status(400).json({
            error: 'Custom invite slug must be 3–32 lowercase letters, numbers, or hyphens.',
          });
          return;
        }
        const conflictCheck = await supabase
          .from('conversations')
          .select('id')
          .ilike('custom_invite_slug', normalizedSlug)
          .neq('id', groupId)
          .maybeSingle();
        if (!conflictCheck.error && conflictCheck.data) {
          res.status(409).json({ error: 'That custom invite link is already claimed by another server.' });
          return;
        }
        updatePayload.custom_invite_slug = normalizedSlug;
      }
    }

    if ('voice_bitrate_kbps' in body) {
      const bitrate = Number(body.voice_bitrate_kbps);
      if (![64, 128, 256, 384].includes(bitrate)) {
        res.status(400).json({ error: 'voice_bitrate_kbps must be 64, 128, 256, or 384.' });
        return;
      }
      if (bitrate > boostEntitlements.voiceAudioBitrateKbps) {
        const reqLvl = bitrate === 384 ? 3 : bitrate === 256 ? 2 : 1;
        res.status(403).json({
          error: `${bitrate} kbps Voice Audio Quality requires Server Boost Level ${reqLvl}.`,
          requiredBoostLevel: reqLvl,
        });
        return;
      }
      updatePayload.voice_bitrate_kbps = bitrate;
    }

    if ('hd_streaming_enabled' in body) {
      if (typeof body.hd_streaming_enabled !== 'boolean') {
        res.status(400).json({ error: 'hd_streaming_enabled must be a boolean.' });
        return;
      }
      if (body.hd_streaming_enabled && !boostEntitlements.hdStreaming) {
        res.status(403).json({
          error: 'HD Streaming unlocks at Server Boost Level 2 (5 boosts).',
          requiredBoostLevel: 2,
        });
        return;
      }
      updatePayload.hd_streaming_enabled = body.hd_streaming_enabled;
    }

    if ('server_tag_badge_pack' in body) {
      if (body.server_tag_badge_pack === null || body.server_tag_badge_pack === '') {
        updatePayload.server_tag_badge_pack = 'classic';
      } else {
        const pack = String(body.server_tag_badge_pack).trim().toLowerCase() as ServerTagBadgePackId;
        const allowedPacks = new Set<ServerTagBadgePackId>([
          'classic',
          'volt_pulse',
          'sovereign_crest',
          'apex_monolith',
        ]);
        if (!allowedPacks.has(pack)) {
          res.status(400).json({ error: 'Invalid server_tag_badge_pack value.' });
          return;
        }
        if (!boostEntitlements.unlockedBadgePacks.includes(pack)) {
          const reqLvl = pack === 'apex_monolith' ? 3 : pack === 'sovereign_crest' ? 2 : 1;
          res.status(403).json({
            error: `Badge pack "${pack}" unlocks at Server Boost Level ${reqLvl}.`,
            requiredBoostLevel: reqLvl,
          });
          return;
        }
        updatePayload.server_tag_badge_pack = pack;
      }
    }

    if ('accent_color' in body) {
      if (typeof body.accent_color !== 'string' || !/^#[0-9A-Fa-f]{6}$/.test(body.accent_color)) {
        res.status(400).json({ error: 'Accent color must be a valid 6-digit hex color.' });
        return;
      }
      updatePayload.accent_color = body.accent_color;
    }

    if ('icon_emoji' in body) {
      if (body.icon_emoji !== null && typeof body.icon_emoji !== 'string') {
        res.status(400).json({ error: 'Invalid group icon emoji.' });
        return;
      }
      updatePayload.icon_emoji =
        typeof body.icon_emoji === 'string' ? body.icon_emoji.trim().slice(0, 8) || null : null;
    }

    if ('category' in body) {
      if (typeof body.category !== 'string' || !VALID_CATEGORIES.has(body.category)) {
        res.status(400).json({ error: 'Invalid community category.' });
        return;
      }
      updatePayload.category = body.category;
    }

    if ('is_public' in body) {
      if (typeof body.is_public !== 'boolean') {
        res.status(400).json({ error: 'is_public must be a boolean.' });
        return;
      }
      updatePayload.is_public = body.is_public;
    }

    if ('discoverable' in body) {
      if (typeof body.discoverable !== 'boolean') {
        res.status(400).json({ error: 'discoverable must be a boolean.' });
        return;
      }
      updatePayload.discoverable = body.discoverable;
    }

    if ('require_approval' in body) {
      if (typeof body.require_approval !== 'boolean') {
        res.status(400).json({ error: 'require_approval must be a boolean.' });
        return;
      }
      updatePayload.require_approval = body.require_approval;
    }

    if ('voice_room_enabled' in body) {
      if (typeof body.voice_room_enabled !== 'boolean') {
        res.status(400).json({ error: 'voice_room_enabled must be a boolean.' });
        return;
      }
      updatePayload.voice_room_enabled = body.voice_room_enabled;
    }

    if ('announcements_only' in body) {
      if (typeof body.announcements_only !== 'boolean') {
        res.status(400).json({ error: 'announcements_only must be a boolean.' });
        return;
      }
      updatePayload.announcements_only = body.announcements_only;
    }

    if ('privacy_level' in body) {
      if (
        body.privacy_level !== 'open' &&
        body.privacy_level !== 'approval' &&
        body.privacy_level !== 'invite_only'
      ) {
        res.status(400).json({ error: 'Invalid privacy_level value.' });
        return;
      }
      updatePayload.privacy_level = body.privacy_level;
    }

    if ('default_notifications' in body) {
      if (
        body.default_notifications !== 'all' &&
        body.default_notifications !== 'mentions' &&
        body.default_notifications !== 'none'
      ) {
        res.status(400).json({ error: 'Invalid default_notifications value.' });
        return;
      }
      updatePayload.default_notifications = body.default_notifications;
    }

    if ('slowmode_seconds' in body) {
      if (
        typeof body.slowmode_seconds !== 'number' ||
        !Number.isFinite(body.slowmode_seconds) ||
        body.slowmode_seconds < 0 ||
        body.slowmode_seconds > 21600
      ) {
        res.status(400).json({ error: 'slowmode_seconds must be between 0 and 21600.' });
        return;
      }
      updatePayload.slowmode_seconds = Math.round(body.slowmode_seconds);
    }

    if ('is_verified' in body) {
      if (typeof body.is_verified !== 'boolean') {
        res.status(400).json({ error: 'is_verified must be a boolean.' });
        return;
      }
      updatePayload.is_verified = body.is_verified;
    }

    if ('is_featured' in body) {
      if (typeof body.is_featured !== 'boolean') {
        res.status(400).json({ error: 'is_featured must be a boolean.' });
        return;
      }
      updatePayload.is_featured = body.is_featured;
    }

    // Migration 027 Community / AutoMod / Security fields
    if ('community_type' in body) {
      if (typeof body.community_type !== 'string' || !VALID_COMMUNITY_TYPES.has(body.community_type)) {
        res.status(400).json({ error: 'Invalid community_type value.' });
        return;
      }
      updatePayload.community_type = body.community_type;
    }
    if ('server_tag' in body) {
      updatePayload.server_tag =
        typeof body.server_tag === 'string' ? body.server_tag.trim().toUpperCase().slice(0, 12) || null : null;
    }
    if ('server_tag_icon_key' in body) {
      const allowedIcons = new Set(['shield', 'crown', 'zap', 'flame', 'star']);
      if (body.server_tag_icon_key === null || body.server_tag_icon_key === '') {
        updatePayload.server_tag_icon_key = null;
      } else {
        const key =
          typeof body.server_tag_icon_key === 'string'
            ? body.server_tag_icon_key.trim().toLowerCase()
            : '';
        if (!allowedIcons.has(key)) {
          res.status(400).json({ error: 'Invalid server_tag_icon_key. Allowed: shield, crown, zap, flame, star.' });
          return;
        }
        updatePayload.server_tag_icon_key = key;
      }
    }
    if ('server_tag_icon_url' in body) {
      if (body.server_tag_icon_url === null || body.server_tag_icon_url === '') {
        updatePayload.server_tag_icon_url = null;
      } else if (
        typeof body.server_tag_icon_url === 'string' &&
        /^https?:\/\/\S+$/i.test(body.server_tag_icon_url.trim()) &&
        body.server_tag_icon_url.trim().length <= 1024
      ) {
        updatePayload.server_tag_icon_url = body.server_tag_icon_url.trim();
      } else {
        res.status(400).json({ error: 'server_tag_icon_url must be a valid http(s) URL or null.' });
        return;
      }
    }
    if ('server_tag_bg_color' in body) {
      if (body.server_tag_bg_color === null || body.server_tag_bg_color === '') {
        updatePayload.server_tag_bg_color = null;
      } else if (
        typeof body.server_tag_bg_color === 'string' &&
        /^#[0-9A-Fa-f]{6}$/.test(body.server_tag_bg_color.trim())
      ) {
        updatePayload.server_tag_bg_color = body.server_tag_bg_color.trim().toUpperCase();
      } else {
        res.status(400).json({ error: 'server_tag_bg_color must be a #RRGGBB hex color or null.' });
        return;
      }
    }
    if ('server_tag_text_color' in body) {
      if (body.server_tag_text_color === null || body.server_tag_text_color === '') {
        updatePayload.server_tag_text_color = null;
      } else if (
        typeof body.server_tag_text_color === 'string' &&
        /^#[0-9A-Fa-f]{6}$/.test(body.server_tag_text_color.trim())
      ) {
        updatePayload.server_tag_text_color = body.server_tag_text_color.trim().toUpperCase();
      } else {
        res.status(400).json({ error: 'server_tag_text_color must be a #RRGGBB hex color or null.' });
        return;
      }
    }
    if ('server_tag_size_config' in body) {
      if (body.server_tag_size_config === null || body.server_tag_size_config === '') {
        updatePayload.server_tag_size_config = null;
      } else {
        const sanitizedSize = sanitizeServerTagSizeConfig(body.server_tag_size_config);
        if (!sanitizedSize) {
          res.status(400).json({ error: 'server_tag_size_config must be a valid size config object or null.' });
          return;
        }
        updatePayload.server_tag_size_config = sanitizedSize;
      }
    }
    if ('server_template' in body) {
      updatePayload.server_template =
        typeof body.server_template === 'string' ? body.server_template.trim().slice(0, 32) || null : null;
    }
    if ('theme_preset' in body) {
      const allowedThemes = new Set(['monochrome', 'obsidian', 'graphite', 'contrast']);
      updatePayload.theme_preset =
        typeof body.theme_preset === 'string' && allowedThemes.has(body.theme_preset)
          ? body.theme_preset
          : 'monochrome';
    }
    if ('member_visibility' in body) {
      if (
        body.member_visibility !== 'all' &&
        body.member_visibility !== 'members' &&
        body.member_visibility !== 'public' &&
        body.member_visibility !== 'staff' &&
        body.member_visibility !== 'admins' &&
        body.member_visibility !== 'hidden'
      ) {
        res.status(400).json({ error: 'Invalid member_visibility value.' });
        return;
      }
      updatePayload.member_visibility =
        body.member_visibility === 'all' ? 'members' : body.member_visibility === 'admins' || body.member_visibility === 'hidden' ? 'staff' : body.member_visibility;
    }
    if ('welcome_message' in body) {
      updatePayload.welcome_message =
        typeof body.welcome_message === 'string' ? body.welcome_message.trim().slice(0, 500) : '';
    }
    if ('welcome_templates' in body) {
      if (!Array.isArray(body.welcome_templates)) {
        res.status(400).json({ error: 'welcome_templates must be an array.' });
        return;
      }
      updatePayload.welcome_templates = body.welcome_templates
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t) => t.trim().slice(0, 500))
        .slice(0, 12);
    }
    if ('member_rules' in body) {
      updatePayload.member_rules =
        typeof body.member_rules === 'string' ? body.member_rules.trim().slice(0, 2000) : '';
    }
    for (const boolKey of [
      'allow_direct_messages',
      'allow_message_requests',
      'filter_unknown_members',
      'hide_muted_channels',
      'automod_enabled',
      'automod_anti_spam',
      'security_join_protection',
      'security_suspicious_alerts',
      'community_enabled',
      'system_welcome_messages',
      'system_welcome_stickers',
      'system_boost_messages',
      'system_setup_tips',
      'show_boost_progress_bar',
      'welcome_random_enabled',
      'inactive_auto_archive',
    ] as const) {
      if (boolKey in body) {
        if (typeof body[boolKey] !== 'boolean') {
          res.status(400).json({ error: `${boolKey} must be a boolean.` });
          return;
        }
        updatePayload[boolKey] = body[boolKey];
      }
    }
    if ('inactive_channel_id' in body) {
      updatePayload.inactive_channel_id =
        typeof body.inactive_channel_id === 'string' && body.inactive_channel_id.trim()
          ? body.inactive_channel_id.trim()
          : null;
    }
    if ('system_channel_id' in body) {
      updatePayload.system_channel_id =
        typeof body.system_channel_id === 'string' && body.system_channel_id.trim()
          ? body.system_channel_id.trim()
          : null;
    }
    if ('inactive_timeout_seconds' in body) {
      const n = Number(body.inactive_timeout_seconds);
      if (!Number.isFinite(n) || n < 60 || n > 3600) {
        res.status(400).json({ error: 'inactive_timeout_seconds must be between 60 and 3600.' });
        return;
      }
      updatePayload.inactive_timeout_seconds = Math.round(n);
    }
    if ('inactive_warning_seconds' in body) {
      const n = Number(body.inactive_warning_seconds);
      if (!Number.isFinite(n) || n < 60 || n > 86400) {
        res.status(400).json({ error: 'inactive_warning_seconds must be between 60 and 86400.' });
        return;
      }
      updatePayload.inactive_warning_seconds = Math.round(n);
    }
    if ('automod_blocked_words' in body) {
      if (!Array.isArray(body.automod_blocked_words)) {
        res.status(400).json({ error: 'automod_blocked_words must be an array.' });
        return;
      }
      updatePayload.automod_blocked_words = body.automod_blocked_words
        .filter((w): w is string => typeof w === 'string' && w.trim().length > 0)
        .map((w) => w.trim().slice(0, 40))
        .slice(0, 100);
    }
    if ('automod_config' in body && body.automod_config && typeof body.automod_config === 'object') {
      const cfg = body.automod_config as Record<string, unknown>;
      updatePayload.automod_config = {
        block_links: Boolean(cfg.block_links),
        max_mentions: Math.max(1, Math.min(25, Number(cfg.max_mentions) || 5)),
        duplicate_window_seconds: Math.max(5, Math.min(600, Number(cfg.duplicate_window_seconds) || 45)),
        spam_burst_limit: Math.max(3, Math.min(20, Number(cfg.spam_burst_limit) || 6)),
        spam_window_seconds: Math.max(5, Math.min(120, Number(cfg.spam_window_seconds) || 12)),
      };
    }
    if ('speech_alerts_config' in body && body.speech_alerts_config && typeof body.speech_alerts_config === 'object') {
      const scfg = body.speech_alerts_config as Record<string, unknown>;
      updatePayload.speech_alerts_config = {
        enabled: scfg.enabled !== false,
        threshold_seconds: Math.max(2, Math.min(60, Number(scfg.threshold_seconds) || 5)),
        notify_in_app: scfg.notify_in_app !== false,
        notify_sound: Boolean(scfg.notify_sound),
      };
    }
    if ('message_settings' in body) {
      const sanitized = sanitizeMessageSettingsPatch(body.message_settings);
      if (!sanitized.ok) {
        res.status(400).json({ error: sanitized.error });
        return;
      }
      // Atomic per-event merge so saving one event never overwrites another
      updatePayload.message_settings = mergeEventMessageSettings(
        ctx.group.message_settings,
        sanitized.patch
      );
    }
    if ('security_verification_level' in body) {
      const levels = new Set(['none', 'low', 'medium', 'high', 'highest']);
      if (
        typeof body.security_verification_level !== 'string' ||
        !levels.has(body.security_verification_level)
      ) {
        res.status(400).json({ error: 'Invalid security_verification_level value.' });
        return;
      }
      updatePayload.security_verification_level = body.security_verification_level;
    }

    try {
      let updateRes = await supabase
        .from('conversations')
        .update(updatePayload)
        .eq('id', groupId)
        .select('*')
        .single();

      if (updateRes.error && isMissingMigration041Error(updateRes.error)) {
        const m041Keys = [
          'welcome_templates',
          'welcome_random_enabled',
          'inactive_warning_seconds',
          'inactive_auto_archive',
          'automod_config',
          'speech_alerts_config',
        ];
        const fallbackPayload = { ...updatePayload };
        for (const k of m041Keys) delete fallbackPayload[k];
        if (fallbackPayload.security_verification_level === 'highest') {
          fallbackPayload.security_verification_level = 'high';
        }
        updateRes = await supabase
          .from('conversations')
          .update(fallbackPayload)
          .eq('id', groupId)
          .select('*')
          .single();
      }

      // Never fake success when saving message_settings without Migration 057 applied
      if (
        updateRes.error &&
        /message_settings|schema cache/i.test(String(updateRes.error.message || '')) &&
        'message_settings' in updatePayload
      ) {
        res.status(503).json({
          error:
            'Database Migration 057 is required to save Group Message Settings. Run supabase/migrations/057_group_message_settings.sql in Supabase SQL Editor.',
          migrationRequired: true,
        });
        return;
      }

      // Gracefully strip server_tag_size_config when null on older DBs without Migration 051,
      // and return an explicit migration error when saving a non-null custom size config.
      if (
        updateRes.error &&
        /server_tag_size_config|schema cache/i.test(String(updateRes.error.message || '')) &&
        'server_tag_size_config' in updatePayload
      ) {
        if (updatePayload.server_tag_size_config !== null) {
          res.status(503).json({
            error:
              'Database Migration 051 is required to save Custom Server Tag sizes. Run supabase/migrations/051_server_tag_size_config.sql in Supabase SQL Editor.',
            migrationRequired: true,
          });
          return;
        }
        const fallbackPayload = { ...updatePayload };
        delete fallbackPayload.server_tag_size_config;
        updateRes = await supabase
          .from('conversations')
          .update(fallbackPayload)
          .eq('id', groupId)
          .select('*')
          .single();
      }

      // Never fake success when explicitly saving Server Tag color fields without Migration 049 applied
      if (
        updateRes.error &&
        /server_tag_bg_color|server_tag_text_color|schema cache/i.test(
          String(updateRes.error.message || '')
        )
      ) {
        if ('server_tag_bg_color' in updatePayload || 'server_tag_text_color' in updatePayload) {
          res.status(503).json({
            error:
              'Database Migration 049 is required to save Server Tag background colors. Run supabase/migrations/049_server_tag_colors_and_perf_indexes.sql in Supabase SQL Editor.',
            migrationRequired: true,
          });
          return;
        }
      }

      // Never fake success when explicitly saving Server Tag icon fields without Migration 048 applied
      if (
        updateRes.error &&
        /server_tag_icon_key|server_tag_icon_url|schema cache/i.test(String(updateRes.error.message || ''))
      ) {
        if ('server_tag_icon_key' in updatePayload || 'server_tag_icon_url' in updatePayload) {
          res.status(503).json({
            error:
              'Database Migration 048 is required to save Server Tag icons. Run supabase/migrations/048_server_tags_official_tags_expressions.sql in Supabase SQL Editor.',
            migrationRequired: true,
          });
          return;
        }
      }

      if (
        updateRes.error &&
        /invite_banner_url|custom_invite_slug|voice_bitrate_kbps|hd_streaming_enabled|server_tag_badge_pack|schema cache/i.test(
          String(updateRes.error.message || '')
        )
      ) {
        const m052Keys = [
          'invite_banner_url',
          'custom_invite_slug',
          'voice_bitrate_kbps',
          'hd_streaming_enabled',
          'server_tag_badge_pack',
        ];
        const explicitNonDefault =
          (updatePayload.invite_banner_url !== undefined && updatePayload.invite_banner_url !== null) ||
          (updatePayload.custom_invite_slug !== undefined && updatePayload.custom_invite_slug !== null) ||
          updatePayload.hd_streaming_enabled === true ||
          (typeof updatePayload.voice_bitrate_kbps === 'number' && updatePayload.voice_bitrate_kbps > 64) ||
          (typeof updatePayload.server_tag_badge_pack === 'string' && updatePayload.server_tag_badge_pack !== 'classic');
        if (explicitNonDefault) {
          res.status(503).json({
            error:
              'Database Migration 052 is required for boosted server perks. Run supabase/migrations/052_server_boost_system.sql in Supabase SQL Editor.',
            migrationRequired: true,
          });
          return;
        }
        const fallbackPayload = { ...updatePayload };
        for (const k of m052Keys) delete fallbackPayload[k];
        if (Object.keys(fallbackPayload).some((k) => k !== 'updated_at')) {
          updateRes = await supabase
            .from('conversations')
            .update(fallbackPayload)
            .eq('id', groupId)
            .select('*')
            .single();
        }
      }

      if (updateRes.error && isMissingMigration029Error(updateRes.error)) {
        const m029Keys = [
          'community_enabled',
          'inactive_channel_id',
          'inactive_timeout_seconds',
          'system_channel_id',
          'system_welcome_messages',
          'system_welcome_stickers',
          'system_boost_messages',
          'system_setup_tips',
          'show_boost_progress_bar',
        ];
        const fallbackPayload = { ...updatePayload };
        for (const k of m029Keys) delete fallbackPayload[k];
        if (Object.keys(fallbackPayload).some((k) => k !== 'updated_at')) {
          updateRes = await supabase
            .from('conversations')
            .update(fallbackPayload)
            .eq('id', groupId)
            .select('*')
            .single();
        }
      }

      if (updateRes.error && isMissingMigration009TableError(updateRes.error)) {
        // Fallback cleanly to Migration 005 columns when Migration 009 columns aren't applied yet
        const legacyAllowedKeys = [
          'name',
          'description',
          'icon_url',
          'banner_url',
          'is_public',
          'voice_room_enabled',
          'announcements_only',
          'updated_at',
        ] as const;
        const legacyPayload: Record<string, unknown> = {};
        for (const k of legacyAllowedKeys) {
          if (k in updatePayload) {
            legacyPayload[k] = updatePayload[k];
          }
        }
        const meaningfulLegacyKeys = Object.keys(legacyPayload).filter((k) => k !== 'updated_at');
        if (meaningfulLegacyKeys.length === 0) {
          res.status(400).json({
            error:
              'These advanced community fields require database Migration 009 to be applied in Supabase SQL Editor.',
          });
          return;
        }
        updateRes = await supabase
          .from('conversations')
          .update(legacyPayload)
          .eq('id', groupId)
          .select('*')
          .single();
      }

      if (updateRes.error || !updateRes.data) {
        throw updateRes.error || new Error('Unable to update settings.');
      }

      await recordAudit(supabase, {
        conversationId: groupId,
        actorId: caller.id,
        action: 'settings_updated',
        targetType: 'group',
        targetId: groupId,
        details: { updatedKeys: Object.keys(updatePayload).filter((k) => k !== 'updated_at') },
      });

      res.json({ group: updateRes.data });
    } catch (err) {
      const errObj = err && typeof err === 'object' ? (err as { code?: string; message?: string }) : null;
      const status = errObj?.code === '42501' ? 403 : 500;
      const rawMessage =
        err instanceof Error
          ? err.message
          : typeof errObj?.message === 'string' && errObj.message.trim()
          ? errObj.code
            ? `[${errObj.code}] ${errObj.message}`
            : errObj.message
          : 'Unable to update settings.';
      const isTriggerMismatch =
        errObj?.code === '42501' &&
        /insufficient group permissions|only group owners or admins may update group settings/i.test(rawMessage);
      const message = isTriggerMismatch
        ? 'Database permission trigger blocked this update. Apply supabase/migrations/030_group_permissions_and_sb_secret_fix.sql in Supabase SQL Editor and retry.'
        : rawMessage;
      res.status(status).json({ error: message });
    }
  });

  // 7. Transfer Ownership (Owner Only)
  router.post('/:groupId/transfer-ownership', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const groupId = req.params.groupId;
    const newOwnerId = typeof req.body?.newOwnerId === 'string' ? req.body.newOwnerId.trim() : '';
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group || ctx.member?.role !== 'owner') {
      res.status(403).json({ error: 'Only the current group owner can transfer ownership.' });
      return;
    }
    if (!newOwnerId || newOwnerId === caller.id) {
      res.status(400).json({ error: 'Select another existing member to receive ownership.' });
      return;
    }

    const { data: targetMem } = await supabase
      .from('conversation_members')
      .select('user_id')
      .eq('conversation_id', groupId)
      .eq('user_id', newOwnerId)
      .maybeSingle();
    if (!targetMem) {
      res.status(404).json({ error: 'Target member does not belong to this group.' });
      return;
    }

    const demoteRes = await supabase
      .from('conversation_members')
      .update({ role: 'admin' })
      .eq('conversation_id', groupId)
      .eq('user_id', caller.id);
    if (demoteRes.error) {
      const msg =
        demoteRes.error.code === '42501'
          ? 'Database permission trigger blocked ownership transfer. Apply supabase/migrations/030_group_permissions_and_sb_secret_fix.sql in Supabase SQL Editor and retry.'
          : demoteRes.error.message;
      res.status(demoteRes.error.code === '42501' ? 403 : 500).json({ error: msg });
      return;
    }

    const promoteRes = await supabase
      .from('conversation_members')
      .update({ role: 'owner', can_post_announcements: true })
      .eq('conversation_id', groupId)
      .eq('user_id', newOwnerId);
    if (promoteRes.error) {
      await supabase
        .from('conversation_members')
        .update({ role: 'owner', can_post_announcements: true })
        .eq('conversation_id', groupId)
        .eq('user_id', caller.id);
      res.status(promoteRes.error.code === '42501' ? 403 : 500).json({ error: promoteRes.error.message });
      return;
    }

    const convOwnerRes = await supabase
      .from('conversations')
      .update({ created_by: newOwnerId, updated_at: new Date().toISOString() })
      .eq('id', groupId);
    if (convOwnerRes.error) {
      await supabase
        .from('conversation_members')
        .update({ role: 'owner', can_post_announcements: true })
        .eq('conversation_id', groupId)
        .eq('user_id', caller.id);
      await supabase
        .from('conversation_members')
        .update({ role: 'admin' })
        .eq('conversation_id', groupId)
        .eq('user_id', newOwnerId);
      const msg =
        convOwnerRes.error.code === '42501'
          ? 'Database permission trigger blocked ownership transfer. Apply supabase/migrations/030_group_permissions_and_sb_secret_fix.sql in Supabase SQL Editor and retry.'
          : convOwnerRes.error.message;
      res.status(convOwnerRes.error.code === '42501' ? 403 : 500).json({ error: msg });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'ownership_transferred',
      targetType: 'member',
      targetId: newOwnerId,
      details: { previousOwnerId: caller.id, newOwnerId },
    });

    res.json({ ok: true, newOwnerId });
  });

  // 8. Delete Group (Owner Only with Name Confirmation)
  router.delete('/:groupId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const groupId = req.params.groupId;
    const confirmName = typeof req.body?.confirmName === 'string' ? req.body.confirmName.trim() : '';
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group) {
      res.status(404).json({ error: 'Group not found.' });
      return;
    }
    if (ctx.member?.role !== 'owner') {
      res.status(403).json({ error: 'Only the group owner can permanently delete this group.' });
      return;
    }
    if (confirmName !== (ctx.group.name || '').trim()) {
      res.status(400).json({ error: 'Confirmation group name does not match.' });
      return;
    }

    const { error } = await supabase.from('conversations').delete().eq('id', groupId);
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    res.json({ deleted: true });
  });

  // 9. Leave Group (Blocks sole owner from leaving without transferring ownership)
  router.post('/:groupId/leave', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group || !ctx.member) {
      res.status(404).json({ error: 'Membership not found.' });
      return;
    }
    if (ctx.member.role === 'owner') {
      res.status(400).json({
        error: 'Group owners must transfer ownership to another member or delete the group before leaving.',
      });
      return;
    }

    await supabase
      .from('voice_room_participants')
      .delete()
      .eq('conversation_id', groupId)
      .eq('user_id', caller.id);
    const { error } = await supabase
      .from('conversation_members')
      .delete()
      .eq('conversation_id', groupId)
      .eq('user_id', caller.id);
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    await dispatchConfiguredGroupEventMessage(supabase, {
      eventKey: 'leave',
      groupRow: ctx.group,
      targetUserId: caller.id,
      targetDisplayName: caller.display_name,
    });

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'member_left',
      targetType: 'member',
      targetId: caller.id,
    });

    res.json({ left: true });
  });

  // 10. Custom Roles CRUD
  router.post('/:groupId/roles', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_roles) {
      res.status(403).json({ error: 'Missing manage_roles permission.' });
      return;
    }

    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (name.length < 2 || name.length > 32) {
      res.status(400).json({ error: 'Role name must be between 2 and 32 characters.' });
      return;
    }
    const color =
      typeof req.body?.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(req.body.color)
        ? req.body.color
        : '#FFFFFF';
    const description =
      typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 300) : '';
    const iconEmoji =
      typeof req.body?.icon_emoji === 'string' ? req.body.icon_emoji.trim().slice(0, 300) || null : null;
    const iconUrl = isSafeHttpUrl(req.body?.icon_url);
    if ((iconUrl || (iconEmoji && /^https?:\/\//i.test(iconEmoji)))) {
      const roleEnt = getServerBoostEntitlements(resolveServerActivatedBoostLevel(ctx.group));
      if (!roleEnt.customRoleIcons) {
        res.status(403).json({
          error: 'Custom Role Icons unlock at Server Boost Level 2 (5 boosts).',
          requiredBoostLevel: 2,
        });
        return;
      }
    }
    const displaySeparately = Boolean(req.body?.display_separately);
    const allowMention = req.body?.allow_mention !== false;
    const positionVal =
      typeof req.body?.position === 'number' && Number.isFinite(req.body.position)
        ? Math.max(0, Math.round(req.body.position))
        : 20;
    const slug = `${slugify(name).slice(0, 24)}-${crypto.randomBytes(2).toString('hex')}`;
    const permissions = normalizePermissions(req.body?.permissions, 'member');
    const isCallerOwnerOrAdmin =
      ctx.member?.role === 'owner' || ctx.group?.created_by === caller.id || Boolean(ctx.permissions.administrator);
    if (!isCallerOwnerOrAdmin) {
      permissions.administrator = false;
    }

    const roleInsert: Record<string, unknown> = {
      conversation_id: groupId,
      name,
      slug,
      description,
      color,
      position: positionVal,
      is_system: false,
      permissions,
      display_separately: displaySeparately,
      allow_mention: allowMention,
      ...(iconEmoji ? { icon_emoji: iconEmoji } : {}),
      ...(iconUrl ? { icon_url: iconUrl } : {}),
    };

    let { data, error } = await supabase
      .from('group_roles')
      .insert(roleInsert)
      .select('*')
      .single();

    if (error && (isMissingMigration028Error(error) || isMissingMigration029Error(error) || isMissingMigration041Error(error) || isMissingMigration053Error(error))) {
      delete roleInsert.icon_url;
      delete roleInsert.icon_emoji;
      delete roleInsert.display_separately;
      delete roleInsert.allow_mention;
      delete roleInsert.description;
      const retry = await supabase.from('group_roles').insert(roleInsert).select('*').single();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      res.status(isMissingMigration009TableError(error) ? 503 : 400).json({ error: error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'role_created',
      targetType: 'role',
      targetId: data.id,
      details: { name, color },
    });

    res.status(201).json({ role: data });
  });

  router.patch('/:groupId/roles/:roleId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, roleId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_roles) {
      res.status(403).json({ error: 'Missing manage_roles permission.' });
      return;
    }

    const { data: targetRole } = await supabase
      .from('group_roles')
      .select('*')
      .eq('id', roleId)
      .eq('conversation_id', groupId)
      .maybeSingle();

    if (!targetRole) {
      res.status(404).json({ error: 'Role not found.' });
      return;
    }
    if (targetRole.slug === 'owner') {
      res.status(403).json({ error: 'Owner role permissions are immutable.' });
      return;
    }
    if (targetRole.slug === 'admin' && ctx.member?.role !== 'owner' && ctx.group?.created_by !== caller.id) {
      res.status(403).json({ error: 'Only the group owner can modify Admin permissions.' });
      return;
    }

    const callerAuthority = computeEffectiveAuthorityScore(
      {
        user_id: caller.id,
        role: ctx.member?.role,
        custom_role_id: ctx.member?.custom_role_id,
        additional_role_ids: ctx.member?.additional_role_ids,
      },
      ctx.roles as any,
      ctx.group?.created_by ?? null
    );
    const isCallerOwner = ctx.member?.role === 'owner' || ctx.group?.created_by === caller.id;
    if (!isCallerOwner && !targetRole.is_system) {
      const targetRoleRankScore = 2000 + Math.max(0, 1000 - Number(targetRole.position ?? 50));
      if (callerAuthority < targetRoleRankScore && !ctx.permissions.administrator) {
        res.status(403).json({ error: 'Cannot edit a role positioned above your own authority.' });
        return;
      }
    }

    const updatePayload: Record<string, unknown> = {};
    if (!targetRole.is_system && typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) {
      updatePayload.name = req.body.name.trim().slice(0, 32);
    }
    if (typeof req.body?.description === 'string') {
      updatePayload.description = req.body.description.trim().slice(0, 300);
    }
    if (typeof req.body?.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(req.body.color)) {
      updatePayload.color = req.body.color;
    }
    if ('icon_emoji' in (req.body ?? {})) {
      const nextRoleIcon =
        typeof req.body.icon_emoji === 'string' ? req.body.icon_emoji.trim().slice(0, 300) || null : null;
      if (nextRoleIcon && /^https?:\/\//i.test(nextRoleIcon) && nextRoleIcon !== targetRole.icon_emoji && !targetRole.is_booster_role) {
        const roleEnt = getServerBoostEntitlements(resolveServerActivatedBoostLevel(ctx.group));
        if (!roleEnt.customRoleIcons) {
          res.status(403).json({
            error: 'Custom Role Icons unlock at Server Boost Level 2 (5 boosts).',
            requiredBoostLevel: 2,
          });
          return;
        }
      }
      updatePayload.icon_emoji = nextRoleIcon;
    }
    if ('icon_url' in (req.body ?? {})) {
      const nextIconUrl = isSafeHttpUrl(req.body.icon_url);
      if (nextIconUrl && nextIconUrl !== targetRole.icon_url && !targetRole.is_booster_role) {
        const roleEnt = getServerBoostEntitlements(resolveServerActivatedBoostLevel(ctx.group));
        if (!roleEnt.customRoleIcons) {
          res.status(403).json({
            error: 'Custom Role Icons unlock at Server Boost Level 2 (5 boosts).',
            requiredBoostLevel: 2,
          });
          return;
        }
      }
      updatePayload.icon_url = nextIconUrl;
    }
    if (typeof req.body?.display_separately === 'boolean') {
      updatePayload.display_separately = req.body.display_separately;
    }
    if (typeof req.body?.allow_mention === 'boolean') {
      updatePayload.allow_mention = req.body.allow_mention;
    }
    if (typeof req.body?.position === 'number' && Number.isFinite(req.body.position)) {
      updatePayload.position = Math.max(0, Math.round(req.body.position));
    }
    if (req.body?.permissions && typeof req.body.permissions === 'object') {
      if (targetRole.is_booster_role) {
        const badBoosterPerms = extractUnauthorizedBoosterPermissions(req.body.permissions);
        if (badBoosterPerms.length > 0) {
          res.status(403).json({
            error: `Booster roles cannot grant privileged permissions (${badBoosterPerms.join(', ')}).`,
          });
          return;
        }
        updatePayload.permissions = buildSafeBoosterPermissions(req.body.permissions);
      } else {
        const nextPerms = normalizePermissions(req.body.permissions, 'member');
        if (!isCallerOwner && !ctx.permissions.administrator) {
          nextPerms.administrator = Boolean((targetRole.permissions as Record<string, unknown> | undefined)?.administrator);
        }
        updatePayload.permissions = nextPerms;
      }
    }

    let { data, error } = await supabase
      .from('group_roles')
      .update(updatePayload)
      .eq('id', roleId)
      .select('*')
      .single();

    if (error && (isMissingMigration028Error(error) || isMissingMigration029Error(error) || isMissingMigration041Error(error) || isMissingMigration053Error(error))) {
      delete updatePayload.icon_url;
      delete updatePayload.icon_emoji;
      delete updatePayload.display_separately;
      delete updatePayload.allow_mention;
      delete updatePayload.description;
      const retry = await supabase.from('group_roles').update(updatePayload).eq('id', roleId).select('*').single();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'role_updated',
      targetType: 'role',
      targetId: roleId,
      details: { slug: targetRole.slug },
    });

    res.json({ role: data });
  });

  // 10-booster-icon: Upload cropped custom icon image for 3x Server Booster Role
  router.post('/:groupId/booster-role/icon', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group || !ctx.member || ctx.isBanned) {
      res.status(403).json({ error: 'Only server members can customize a booster role.' });
      return;
    }
    const { data: userBoostRows } = await supabase
      .from('community_boosts')
      .select('quantity, status')
      .eq('conversation_id', groupId)
      .eq('user_id', caller.id);
    const myBoosts = ((userBoostRows ?? []) as Array<Record<string, any>>)
      .filter((b) => b.status !== 'removed' && b.status !== 'expired')
      .reduce((sum, b) => sum + Math.max(1, Number(b.quantity ?? 1)), 0);
    if (myBoosts < 3) {
      res.status(403).json({
        error: `Special Booster Role requires at least 3 active boosts on this server (you have ${myBoosts}).`,
        requiredBoosts: 3,
        currentBoosts: myBoosts,
      });
      return;
    }

    const rawDataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl.trim() : '';
    const commaIdx = rawDataUrl.indexOf(',');
    if (!rawDataUrl.startsWith('data:image/') || commaIdx <= 0) {
      res.status(400).json({ error: 'Valid PNG, JPG, or WebP image data is required.' });
      return;
    }
    const header = rawDataUrl.slice(0, commaIdx);
    const b64 = rawDataUrl.slice(commaIdx + 1).replace(/\s+/g, '');
    const match = /^data:(image\/(?:png|jpeg|jpg|webp));base64$/i.exec(header);
    if (!match || !/^[A-Za-z0-9+/=]+$/.test(b64)) {
      res.status(400).json({ error: 'Only PNG, JPG, or WebP images are supported for booster role icons.' });
      return;
    }
    const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
    const buf = Buffer.from(b64, 'base64');
    if (buf.length <= 0 || buf.length > 2 * 1024 * 1024) {
      res.status(413).json({ error: 'Booster role icon must be 2 MB or smaller.' });
      return;
    }

    const ext = mimeType === 'image/webp' ? 'webp' : mimeType === 'image/png' ? 'png' : 'jpg';
    const objectPath = `booster-role-icons/${groupId}/${caller.id}/icon-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
    const bucket = supabase.storage.from('chat-media');
    const up = await bucket.upload(objectPath, buf, {
      contentType: mimeType,
      cacheControl: '86400',
      upsert: false,
    });
    if (up.error) {
      res.status(500).json({ error: up.error.message || 'Failed to upload booster role icon.' });
      return;
    }
    const signed = await bucket.createSignedUrl(objectPath, 31536000);
    const iconUrl = signed?.data?.signedUrl || bucket.getPublicUrl(objectPath)?.data?.publicUrl || '';
    if (!iconUrl) {
      res.status(500).json({ error: 'Unable to resolve uploaded booster role icon URL.' });
      return;
    }
    res.status(201).json({ iconUrl });
  });

  // 10-booster-create: Special 3x Server Booster Role creation
  router.post('/:groupId/booster-role', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group || !ctx.member || ctx.isBanned) {
      res.status(403).json({ error: 'Only server members can create a custom booster role.' });
      return;
    }

    const { data: userBoostRows } = await supabase
      .from('community_boosts')
      .select('quantity, status')
      .eq('conversation_id', groupId)
      .eq('user_id', caller.id);
    const myBoosts = ((userBoostRows ?? []) as Array<Record<string, any>>)
      .filter((b) => b.status !== 'removed' && b.status !== 'expired')
      .reduce((sum, b) => sum + Math.max(1, Number(b.quantity ?? 1)), 0);

    if (myBoosts < 3) {
      res.status(403).json({
        error: `Requires at least 3 active boosts on this server to create a custom Booster Role (currently ${myBoosts}/3).`,
        requiredBoosts: 3,
        currentBoosts: myBoosts,
      });
      return;
    }

    const unauthorizedPerms = extractUnauthorizedBoosterPermissions(req.body?.permissions);
    if (unauthorizedPerms.length > 0) {
      res.status(403).json({
        error: `Booster roles cannot grant privileged moderation or admin permissions (${unauthorizedPerms.join(', ')}).`,
      });
      return;
    }

    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (name.length < 2 || name.length > 32) {
      res.status(400).json({ error: 'Booster role name must be between 2 and 32 characters.' });
      return;
    }
    const color =
      typeof req.body?.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(req.body.color)
        ? req.body.color.toUpperCase()
        : '#FFFFFF';
    const iconEmoji =
      typeof req.body?.icon_emoji === 'string' ? req.body.icon_emoji.trim().slice(0, 64) || null : null;
    const iconUrl = isSafeHttpUrl(req.body?.icon_url);
    const displaySeparately = Boolean(req.body?.display_separately);
    const allowMention = req.body?.allow_mention !== false;
    const permissions = buildSafeBoosterPermissions(req.body?.permissions);

    const existingBooster = ctx.roles.find(
      (r) => Boolean(r.is_booster_role) && String(r.booster_owner_id) === caller.id
    );
    if (existingBooster) {
      res.status(409).json({
        error: 'You already created a custom Booster Role on this server. Edit your existing Booster Role instead.',
        roleId: existingBooster.id,
      });
      return;
    }

    const slug = `booster-${caller.id.slice(0, 8)}-${crypto.randomBytes(2).toString('hex')}`;
    const { data: created, error } = await supabase
      .from('group_roles')
      .insert({
        conversation_id: groupId,
        name,
        slug,
        description: 'Custom 3x Server Booster Role',
        color,
        position: 15,
        is_system: false,
        is_booster_role: true,
        booster_owner_id: caller.id,
        icon_emoji: iconEmoji,
        icon_url: iconUrl,
        display_separately: displaySeparately,
        allow_mention: allowMention,
        permissions,
      })
      .select('*')
      .single();

    if (error || !created) {
      res.status(400).json({ error: error?.message || 'Unable to create booster role.' });
      return;
    }

    // Assign booster role immediately to the creator member
    const existingAdditional = Array.isArray(ctx.member.additional_role_ids)
      ? (ctx.member.additional_role_ids as string[])
      : [];
    const nextAdditional = Array.from(new Set([...existingAdditional, String(created.id)]));
    await supabase
      .from('conversation_members')
      .update({
        additional_role_ids: nextAdditional,
        ...(ctx.member.custom_role_id ? {} : { custom_role_id: created.id }),
      })
      .eq('conversation_id', groupId)
      .eq('user_id', caller.id);

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'booster_role_created',
      targetType: 'role',
      targetId: String(created.id),
      details: { name, color, myBoosts },
    });

    res.status(201).json({ role: created, myActiveBoostsOnServer: myBoosts });
  });

  // 10-booster-update: Update own 3x Server Booster Role
  router.patch('/:groupId/booster-role/:roleId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const { groupId, roleId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group || !ctx.member || ctx.isBanned) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    const { data: targetRole } = await supabase
      .from('group_roles')
      .select('*')
      .eq('id', roleId)
      .eq('conversation_id', groupId)
      .maybeSingle();

    if (!targetRole || !targetRole.is_booster_role) {
      res.status(404).json({ error: 'Booster role not found.' });
      return;
    }
    if (String(targetRole.booster_owner_id) !== caller.id) {
      res.status(403).json({ error: 'Only the booster who owns this role can customize it.' });
      return;
    }

    const { data: userBoostRows } = await supabase
      .from('community_boosts')
      .select('quantity, status')
      .eq('conversation_id', groupId)
      .eq('user_id', caller.id);
    const myBoosts = ((userBoostRows ?? []) as Array<Record<string, any>>)
      .filter((b) => b.status !== 'removed' && b.status !== 'expired')
      .reduce((sum, b) => sum + Math.max(1, Number(b.quantity ?? 1)), 0);
    if (myBoosts < 3) {
      res.status(403).json({
        error: `Editing your Booster Role requires at least 3 active boosts on this server (currently ${myBoosts}/3).`,
        requiredBoosts: 3,
        currentBoosts: myBoosts,
      });
      return;
    }

    const unauthorizedPerms = extractUnauthorizedBoosterPermissions(req.body?.permissions);
    if (unauthorizedPerms.length > 0) {
      res.status(403).json({
        error: `Booster roles cannot grant privileged moderation or admin permissions (${unauthorizedPerms.join(', ')}).`,
      });
      return;
    }

    const patch: Record<string, unknown> = {};
    if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) {
      patch.name = req.body.name.trim().slice(0, 32);
    }
    if (typeof req.body?.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(req.body.color)) {
      patch.color = req.body.color.toUpperCase();
    }
    if ('icon_emoji' in (req.body ?? {})) {
      patch.icon_emoji =
        typeof req.body.icon_emoji === 'string' ? req.body.icon_emoji.trim().slice(0, 64) || null : null;
    }
    if ('icon_url' in (req.body ?? {})) {
      patch.icon_url = isSafeHttpUrl(req.body.icon_url);
    }
    if (typeof req.body?.display_separately === 'boolean') {
      patch.display_separately = req.body.display_separately;
    }
    if (typeof req.body?.allow_mention === 'boolean') {
      patch.allow_mention = req.body.allow_mention;
    }
    if (req.body?.permissions && typeof req.body.permissions === 'object') {
      patch.permissions = buildSafeBoosterPermissions(req.body.permissions);
    }

    const { data: updated, error } = await supabase
      .from('group_roles')
      .update(patch)
      .eq('id', roleId)
      .select('*')
      .single();

    if (error || !updated) {
      res.status(400).json({ error: error?.message || 'Unable to update booster role.' });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'booster_role_updated',
      targetType: 'role',
      targetId: roleId,
      details: { myBoosts },
    });

    res.json({ role: updated });
  });

  // 10a. Batch Assign Members to a Role (Assign Members screen after Create Role & Edit Role)
  router.post('/:groupId/roles/:roleId/members', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, roleId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group || !ctx.member || !ctx.permissions.manage_roles) {
      res.status(403).json({ error: 'Missing manage_roles permission.' });
      return;
    }

    const targetRole = ctx.roles.find((r) => String(r.id) === roleId);
    if (!targetRole) {
      res.status(404).json({ error: 'Role not found in this group.' });
      return;
    }
    const roleSlug = String(targetRole.slug ?? '').toLowerCase();
    const isCallerOwner = ctx.member.role === 'owner' || ctx.group.created_by === caller.id;
    if (roleSlug === 'owner') {
      res.status(403).json({ error: 'Owner role can only be assigned via Transfer Ownership.' });
      return;
    }
    if (roleSlug === 'admin' && !isCallerOwner) {
      res.status(403).json({ error: 'Only the group owner can assign the Admin role.' });
      return;
    }
    if (isEveryoneRole(targetRole as { slug?: string; name?: string })) {
      res.status(400).json({ error: 'All members already hold the @everyone role.' });
      return;
    }

    const memberIds = Array.isArray(req.body?.memberIds)
      ? Array.from(
          new Set(
            req.body.memberIds
              .filter((id: unknown): id is string => typeof id === 'string' && id.trim().length > 0)
              .map((id: string) => id.trim())
          )
        )
      : [];

    if (memberIds.length === 0) {
      res.json({ assignedCount: 0, memberIds: [] });
      return;
    }

    const { data: rows, error: fetchErr } = await supabase
      .from('conversation_members')
      .select('user_id, role, custom_role_id, additional_role_ids')
      .eq('conversation_id', groupId)
      .in('user_id', memberIds);

    if (fetchErr) {
      res.status(400).json({ error: fetchErr.message });
      return;
    }

    const existingRows = (rows ?? []) as Array<Record<string, any>>;
    const updatedUserIds: string[] = [];

    for (const mem of existingRows) {
      if (targetRole.is_system && VALID_ROLES.has(roleSlug as GroupRole)) {
        if (mem.user_id === ctx.group.created_by || mem.role === 'owner') continue;
        const { error: upErr } = await supabase
          .from('conversation_members')
          .update({ role: roleSlug })
          .eq('conversation_id', groupId)
          .eq('user_id', mem.user_id);
        if (!upErr) updatedUserIds.push(String(mem.user_id));
      } else {
        const curAdditional = Array.isArray(mem.additional_role_ids)
          ? (mem.additional_role_ids as string[])
          : [];
        if (mem.custom_role_id === roleId || curAdditional.includes(roleId)) {
          updatedUserIds.push(String(mem.user_id));
          continue;
        }
        const nextAdditional = Array.from(new Set([...curAdditional, roleId]));
        const updateFields: Record<string, unknown> = {
          additional_role_ids: nextAdditional,
          ...(mem.custom_role_id ? {} : { custom_role_id: roleId }),
        };
        const { error: upErr } = await supabase
          .from('conversation_members')
          .update(updateFields)
          .eq('conversation_id', groupId)
          .eq('user_id', mem.user_id);
        if (upErr && String(upErr.message ?? '').toLowerCase().includes('additional_role_ids')) {
          await supabase
            .from('conversation_members')
            .update({ custom_role_id: roleId })
            .eq('conversation_id', groupId)
            .eq('user_id', mem.user_id);
        }
        updatedUserIds.push(String(mem.user_id));
      }
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'role_members_assigned',
      targetType: 'role',
      targetId: roleId,
      details: { roleName: targetRole.name, count: updatedUserIds.length },
    });

    res.json({ assignedCount: updatedUserIds.length, memberIds: updatedUserIds });
  });

  router.delete('/:groupId/roles/:roleId/members/:userId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, roleId, userId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group || !ctx.member || !ctx.permissions.manage_roles) {
      res.status(403).json({ error: 'Missing manage_roles permission.' });
      return;
    }

    const targetRole = ctx.roles.find((r) => String(r.id) === roleId);
    if (!targetRole) {
      res.status(404).json({ error: 'Role not found.' });
      return;
    }
    const roleSlug = String(targetRole.slug ?? '').toLowerCase();
    if (roleSlug === 'owner') {
      res.status(403).json({ error: 'Owner role cannot be removed directly.' });
      return;
    }

    const { data: targetMem } = await supabase
      .from('conversation_members')
      .select('user_id, role, custom_role_id, additional_role_ids')
      .eq('conversation_id', groupId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!targetMem) {
      res.status(404).json({ error: 'Member not found.' });
      return;
    }

    if (targetRole.is_system && String(targetMem.role).toLowerCase() === roleSlug) {
      await supabase
        .from('conversation_members')
        .update({ role: 'member' })
        .eq('conversation_id', groupId)
        .eq('user_id', userId);
    } else {
      const nextAdditional = (Array.isArray(targetMem.additional_role_ids) ? (targetMem.additional_role_ids as string[]) : []).filter(
        (id) => id !== roleId
      );
      await supabase
        .from('conversation_members')
        .update({
          custom_role_id: targetMem.custom_role_id === roleId ? nextAdditional[0] ?? null : targetMem.custom_role_id,
          additional_role_ids: nextAdditional,
        })
        .eq('conversation_id', groupId)
        .eq('user_id', userId);
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'role_member_removed',
      targetType: 'role',
      targetId: roleId,
      details: { userId, roleName: targetRole.name },
    });

    res.json({ removed: true });
  });

  router.delete('/:groupId/roles/:roleId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, roleId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_roles) {
      res.status(403).json({ error: 'Missing manage_roles permission.' });
      return;
    }

    const { data: targetRole } = await supabase
      .from('group_roles')
      .select('id, is_system, name')
      .eq('id', roleId)
      .eq('conversation_id', groupId)
      .maybeSingle();

    if (!targetRole) {
      res.status(404).json({ error: 'Role not found.' });
      return;
    }
    if (targetRole.is_system) {
      res.status(403).json({ error: 'Built-in system roles cannot be deleted.' });
      return;
    }

    await supabase.from('group_roles').delete().eq('id', roleId);
    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'role_deleted',
      targetType: 'role',
      targetId: roleId,
      details: { name: targetRole.name },
    });

    res.json({ deleted: true });
  });

  // 10b. Reorder Roles (enforces hierarchy & persists positions)
  router.post('/:groupId/roles/reorder', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group || !ctx.member || !ctx.permissions.manage_roles) {
      res.status(403).json({ error: 'Missing manage_roles permission.' });
      return;
    }

    const roleIds: string[] = Array.isArray(req.body?.roleIds)
      ? req.body.roleIds.filter(
          (id: unknown): id is string => typeof id === 'string' && id.trim().length > 0
        )
      : [];
    if (roleIds.length === 0) {
      res.status(400).json({ error: 'roleIds array is required.' });
      return;
    }

    const validIds = new Set(ctx.roles.map((r) => String(r.id)));
    const orderedIds = roleIds.filter((id: string) => validIds.has(id));
    if (orderedIds.length === 0) {
      res.status(400).json({ error: 'No matching group roles provided.' });
      return;
    }

    const isOwner = ctx.member.role === 'owner' || ctx.group.created_by === caller.id;
    const callerRoleRank =
      ctx.member.role === 'owner'
        ? 0
        : ctx.member.role === 'admin'
        ? 1
        : ctx.member.role === 'moderator'
        ? 2
        : ctx.member.role === 'staff'
        ? 3
        : 4;
    const callerCustomRoleId = ctx.member.custom_role_id;
    const callerCustomPos = callerCustomRoleId
      ? Number(ctx.roles.find((r) => r.id === callerCustomRoleId)?.position ?? 999)
      : 999;

    const ownerRole = ctx.roles.find((r) => r.slug === 'owner');
    const nonOwnerIds = orderedIds.filter((id) => String(ownerRole?.id ?? '') !== id);

    // Keep owner locked at position 0; assign sequential positions starting from 1
    if (ownerRole) {
      await supabase
        .from('group_roles')
        .update({ position: 0 })
        .eq('id', ownerRole.id)
        .eq('conversation_id', groupId);
    }

    for (let i = 0; i < nonOwnerIds.length; i += 1) {
      const roleRow = ctx.roles.find((r) => String(r.id) === nonOwnerIds[i]);
      if (!roleRow) continue;
      // Non-owners cannot reorder roles strictly above their own custom role position
      if (!isOwner && callerRoleRank >= 2 && Number(roleRow.position ?? 999) < callerCustomPos) {
        continue;
      }
      const nextPos = i + 1;
      await supabase
        .from('group_roles')
        .update({ position: nextPos })
        .eq('id', nonOwnerIds[i])
        .eq('conversation_id', groupId);
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'roles_reordered',
      targetType: 'role',
      targetId: groupId,
      details: { count: orderedIds.length },
    });

    const { data: refreshed } = await supabase
      .from('group_roles')
      .select('*')
      .eq('conversation_id', groupId)
      .order('position', { ascending: true });

    res.json({ roles: refreshed ?? [] });
  });

  // 10c. Server-authoritative Channel Message Creation (enforces real channel & role permissions)
  router.post(
    '/:groupId/channels/:channelId/messages',
    deps.authMiddleware,
    async (req: GroupsAuthenticatedRequest, res) => {
      const supabase = deps.resolveSupabaseAdmin();
      if (!supabase) {
        res.status(503).json({ error: 'Database service unavailable.' });
        return;
      }
      const caller = await resolveCallerProfile(req, supabase);
      if (!caller) {
        res.status(401).json({ error: 'Authenticated profile not found.' });
        return;
      }

      const { groupId, channelId } = req.params;
      const ctx = await getGroupContext(supabase, groupId, caller.id);
      if (!ctx.group || !ctx.member || ctx.isBanned) {
        res.status(403).json({ error: "You don't have permission to send messages in this channel." });
        return;
      }

      const mutedUntil = ctx.member.muted_until ? new Date(String(ctx.member.muted_until)).getTime() : 0;
      if (mutedUntil && mutedUntil > Date.now()) {
        res.status(403).json({
          error: `You are muted until ${new Date(mutedUntil).toLocaleString()}.`,
        });
        return;
      }
      if (ctx.member.is_restricted) {
        res.status(403).json({
          error: 'Your messaging privileges in this group are currently restricted by security moderation.',
        });
        return;
      }

      const { data: channelRow } = await supabase
        .from('group_channels')
        .select('*')
        .eq('id', channelId)
        .eq('conversation_id', groupId)
        .maybeSingle();

      if (!channelRow) {
        res.status(404).json({ error: 'Channel not found.' });
        return;
      }
      if (channelRow.is_archived) {
        res.status(403).json({ error: 'This channel is archived. Restore it in Server Settings to post.' });
        return;
      }

      const [{ data: categoryRow }, overridesRes] = await Promise.all([
        channelRow.category_id
          ? supabase.from('group_categories').select('*').eq('id', channelRow.category_id).maybeSingle()
          : Promise.resolve({ data: null }),
        supabase.from('channel_permission_overrides').select('*').eq('conversation_id', groupId),
      ]);

      const overrides = (overridesRes.error ? [] : overridesRes.data ?? []) as ChannelPermissionOverrideRecord[];
      const customRoleRow = ctx.member.custom_role_id
        ? ctx.roles.find((r) => r.id === ctx.member?.custom_role_id) ?? null
        : null;
      const additionalRoleIds = Array.isArray(ctx.member.additional_role_ids)
        ? (ctx.member.additional_role_ids as string[])
        : [];
      const roleSlugs = [
        'member',
        'everyone',
        String(ctx.member.role ?? 'member'),
        ...(customRoleRow?.slug ? [String(customRoleRow.slug)] : []),
        ...(ctx.member.custom_role_id ? [String(ctx.member.custom_role_id)] : []),
        ...additionalRoleIds.flatMap((rid) => {
          const found = ctx.roles.find((r) => r.id === rid);
          return found?.slug ? [rid, String(found.slug)] : [rid];
        }),
      ];

      const isOwner = ctx.member.role === 'owner' || ctx.group.created_by === caller.id;
      const isModOrAdmin = isOwner || Boolean(ctx.permissions.administrator) || Boolean(ctx.permissions.manage_messages);
      const evaluated = resolveChannelPermissions({
        isOwner,
        userId: caller.id,
        roleSlugs,
        rolePermissions: ctx.permissions,
        channel: channelRow,
        category: categoryRow ?? null,
        overrides,
      });

      if (!evaluated.permissions.view_channel || !evaluated.permissions.send_messages) {
        res.status(403).json({ error: "You don't have permission to send messages in this channel." });
        return;
      }

      if (
        ctx.group.announcements_only &&
        !isOwner &&
        !ctx.permissions.administrator &&
        !ctx.permissions.manage_announcements
      ) {
        res.status(403).json({ error: "You don't have permission to send messages in this channel." });
        return;
      }

      const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
      const rawType = typeof req.body?.message_type === 'string' ? req.body.message_type : 'text';
      const allowedTypes = new Set(['text', 'image', 'video', 'voice', 'gif', 'sticker', 'file', 'announcement']);
      const messageType = allowedTypes.has(rawType) ? rawType : 'text';
      const attachmentUrl = typeof req.body?.attachment_url === 'string' ? req.body.attachment_url : null;

      if (attachmentUrl && !evaluated.permissions.attach_files && messageType !== 'gif' && messageType !== 'sticker') {
        res.status(403).json({ error: "You don't have permission to attach files in this channel." });
        return;
      }
      if (messageType === 'gif' && !evaluated.permissions.send_gifs) {
        res.status(403).json({ error: "You don't have permission to send GIFs in this channel." });
        return;
      }
      if (messageType === 'sticker' && !evaluated.permissions.use_stickers) {
        res.status(403).json({ error: "You don't have permission to use stickers in this channel." });
        return;
      }
      if (
        (content.includes('@everyone') || content.includes('@here')) &&
        !isOwner &&
        !ctx.permissions.administrator &&
        !ctx.permissions.mention_everyone
      ) {
        res.status(403).json({ error: "You don't have permission to mention @everyone in this channel." });
        return;
      }

      // Enforce per-role allow_mention
      if (content && !isOwner && !ctx.permissions.administrator && !ctx.permissions.mention_everyone) {
        const contentLower = content.toLowerCase();
        const disallowedMention = ctx.roles.find((r) => {
          if (r.allow_mention !== false || isEveryoneRole(r as { slug?: string; name?: string })) return false;
          const rName = String(r.name ?? '').toLowerCase().trim();
          const rSlug = String(r.slug ?? '').toLowerCase().trim();
          return (
            (rName && contentLower.includes(`@${rName}`)) ||
            (rSlug && contentLower.includes(`@${rSlug}`))
          );
        });
        if (disallowedMention) {
          res.status(403).json({
            error: `Mentioning the "${disallowedMention.name}" role is disabled.`,
          });
          return;
        }
      }

      // AutoMod Enforcement (blocked words, links, mention limits, anti-spam burst & duplicate detection)
      if (ctx.group.automod_enabled && !isModOrAdmin && content) {
        const contentLower = content.toLowerCase();
        const automodCfg = (ctx.group.automod_config ?? {}) as Record<string, unknown>;
        const blockedWords = Array.isArray(ctx.group.automod_blocked_words)
          ? (ctx.group.automod_blocked_words as string[])
          : [];
        const hitWord = blockedWords.find((w) => w && contentLower.includes(w.toLowerCase()));
        if (hitWord) {
          await recordSecurityAlert(supabase, {
            conversationId: groupId,
            userId: caller.id,
            alertType: 'automod_blocked_word',
            severity: 'low',
            title: `AutoMod blocked restricted term from ${caller.display_name || 'member'}`,
            details: { channelId, word: hitWord },
          });
          res.status(400).json({ error: `AutoMod blocked this message due to restricted word "${hitWord}".` });
          return;
        }

        if (automodCfg.block_links && /https?:\/\/|www\./i.test(content)) {
          await recordSecurityAlert(supabase, {
            conversationId: groupId,
            userId: caller.id,
            alertType: 'automod_link_blocked',
            severity: 'low',
            title: `AutoMod blocked unauthorized link from ${caller.display_name || 'member'}`,
            details: { channelId },
          });
          res.status(400).json({ error: 'AutoMod blocked external links in this server.' });
          return;
        }

        const maxMentions = Number(automodCfg.max_mentions) || 6;
        const mentionMatches = content.match(/@[a-zA-Z0-9_.-]+/g) ?? [];
        if (mentionMatches.length > maxMentions) {
          await recordSecurityAlert(supabase, {
            conversationId: groupId,
            userId: caller.id,
            alertType: 'automod_mention_spam',
            severity: 'medium',
            title: `Mention abuse blocked (${mentionMatches.length} mentions)`,
            details: { channelId, count: mentionMatches.length },
          });
          res.status(400).json({ error: `AutoMod limit: max ${maxMentions} mentions per message.` });
          return;
        }

        if (ctx.group.automod_anti_spam) {
          const burstLimit = Math.max(3, Number(automodCfg.spam_burst_limit) || 6);
          const burstWindowMs = Math.max(5000, (Number(automodCfg.spam_window_seconds) || 12) * 1000);
          const spamRate = checkSlidingRateLimit(`automod_spam:${groupId}:${caller.id}`, burstLimit, burstWindowMs);
          if (!spamRate.allowed) {
            await recordSecurityAlert(supabase, {
              conversationId: groupId,
              userId: caller.id,
              alertType: 'automod_spam_burst',
              severity: 'medium',
              title: `AutoMod rate-limited spam burst by ${caller.display_name || 'member'}`,
              details: { channelId, retryAfterSec: spamRate.retryAfterSec },
            });
            res.status(429).json({
              error: `AutoMod anti-spam: slow down and retry in ${spamRate.retryAfterSec}s.`,
            });
            return;
          }

          const { data: recentSame } = await supabase
            .from('messages')
            .select('id, created_at')
            .eq('conversation_id', groupId)
            .eq('sender_id', caller.id)
            .eq('content', content)
            .is('deleted_at', null)
            .gte('created_at', new Date(Date.now() - 30_000).toISOString())
            .limit(2);

          if (Array.isArray(recentSame) && recentSame.length >= 2) {
            res.status(400).json({ error: 'AutoMod blocked duplicate message spam.' });
            return;
          }
        }
      }

      if (!content && !attachmentUrl) {
        res.status(400).json({ error: 'Message content or attachment is required.' });
        return;
      }

      const insertPayload: Record<string, unknown> = {
        conversation_id: groupId,
        channel_id: channelId,
        sender_id: caller.id,
        content,
        message_type: messageType,
        attachment_url: attachmentUrl,
        attachment_name: typeof req.body?.attachment_name === 'string' ? req.body.attachment_name : null,
        attachment_mime: typeof req.body?.attachment_mime === 'string' ? req.body.attachment_mime : null,
        attachment_size: typeof req.body?.attachment_size === 'number' ? req.body.attachment_size : null,
        duration_seconds: typeof req.body?.duration_seconds === 'number' ? req.body.duration_seconds : null,
        reply_to_id: typeof req.body?.reply_to_id === 'string' ? req.body.reply_to_id : null,
        ...(Array.isArray(req.body?.waveform_peaks) ? { waveform_peaks: req.body.waveform_peaks } : {}),
      };

      let { data: created, error: insertError } = await supabase
        .from('messages')
        .insert(insertPayload)
        .select('*')
        .single();

      if (insertError && insertError.code === '42703') {
        delete insertPayload.waveform_peaks;
        const retry = await supabase.from('messages').insert(insertPayload).select('*').single();
        created = retry.data;
        insertError = retry.error;
      }

      if (
        insertError &&
        (messageType === 'gif' || messageType === 'sticker') &&
        insertError.code === '23514'
      ) {
        const retry = await supabase
          .from('messages')
          .insert({
            ...insertPayload,
            message_type: 'image',
            attachment_mime: insertPayload.attachment_mime || (messageType === 'gif' ? 'image/gif' : 'image/webp'),
          })
          .select('*')
          .single();
        created = retry.data;
        insertError = retry.error;
      }

      if (insertError) {
        res.status(400).json({ error: insertError.message });
        return;
      }

      // Touch channel activity timestamp (safe fallback if pre-041)
      supabase
        .from('group_channels')
        .update({ last_activity_at: new Date().toISOString() })
        .eq('id', channelId)
        .then(() => undefined, () => undefined);

      // Dispatch push alerts respecting per-user group & channel notification settings
      (async () => {
        try {
          const [{ data: mems }, { data: chPrefs }] = await Promise.all([
            supabase
              .from('conversation_members')
              .select('user_id, muted, notify_level')
              .eq('conversation_id', groupId)
              .neq('user_id', caller.id),
            supabase
              .from('channel_notification_prefs')
              .select('user_id, notify_level')
              .eq('channel_id', channelId),
          ]);
          const chPrefMap = new Map<string, string>(
            ((chPrefs ?? []) as Array<{ user_id: string; notify_level: string }>).map((p) => [
              p.user_id,
              p.notify_level,
            ])
          );
          const contentLower = content.toLowerCase();
          const hasEveryoneMention = contentLower.includes('@everyone') || contentLower.includes('@here');
          const memList = (mems ?? []) as Array<{ user_id: string; muted?: boolean; notify_level?: string }>;
          if (memList.length === 0) return;
          const profMap = await fetchProfilesMap(
            supabase,
            memList.map((m) => m.user_id)
          );
          for (const rec of memList) {
            const grpLevel = rec.muted ? 'mute' : String(rec.notify_level || 'all');
            if (grpLevel === 'mute' || grpLevel === 'nothing') continue;
            const effLevel = chPrefMap.get(rec.user_id) ?? grpLevel;
            if (effLevel === 'mute' || effLevel === 'nothing') continue;
            const prof = profMap.get(rec.user_id) as Record<string, any> | undefined;
            const dName = String(prof?.display_name ?? '').toLowerCase();
            const uName = String(prof?.username ?? '').toLowerCase();
            const mentioned =
              hasEveryoneMention ||
              (dName && contentLower.includes(`@${dName}`)) ||
              (uName && contentLower.includes(`@${uName}`));
            if (effLevel === 'mentions' && !mentioned) continue;
            await sendPushToUser(
              supabase,
              {
                recipientId: rec.user_id,
                actorId: caller.id,
                category: 'system',
                title: `${ctx.group?.name || 'Group'} • #${channelRow.name || 'channel'}`,
                body: `${caller.display_name || 'Member'}: ${content || 'Sent an attachment'}`.slice(0, 140),
                channelId: 'flick_messages',
                tag: `grp_${groupId}_${channelId}`,
                data: {
                  conversationId: groupId,
                  channelId,
                  messageId: String(created.id),
                },
              },
              { hasFirebaseAdminCredential: deps.hasFirebaseAdminCredential?.() }
            );
          }
        } catch {
          // Non-fatal push error
        }
      })();

      res.status(201).json({ message: created });
    }
  );

  // 11. Member Role Assignment & Self Notification Preference
  router.patch('/:groupId/members/:userId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, userId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group || !ctx.member) {
      res.status(403).json({ error: 'You are not a member of this group.' });
      return;
    }

    const { data: targetMem } = await supabase
      .from('conversation_members')
      .select('*')
      .eq('conversation_id', groupId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!targetMem) {
      res.status(404).json({ error: 'Target member not found.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const updatePayload: Record<string, unknown> = {};

    if (
      body.notify_level === 'all' ||
      body.notify_level === 'mentions' ||
      body.notify_level === 'nothing' ||
      body.notify_level === 'mute' ||
      body.action === 'unmute'
    ) {
      if (userId !== caller.id) {
        res.status(403).json({ error: 'Only members can change their own notification preferences.' });
        return;
      }
      if (body.action === 'unmute') {
        const prev =
          typeof targetMem.previous_notify_level === 'string' &&
          ['all', 'mentions', 'nothing'].includes(targetMem.previous_notify_level)
            ? targetMem.previous_notify_level
            : 'all';
        updatePayload.notify_level = prev;
        updatePayload.muted = false;
        updatePayload.previous_notify_level = null;
      } else {
        const nextLvl = String(body.notify_level);
        if (nextLvl === 'mute') {
          const curLvl = typeof targetMem.notify_level === 'string' ? targetMem.notify_level : 'all';
          if (curLvl !== 'mute') {
            updatePayload.previous_notify_level = curLvl;
          }
          updatePayload.muted = true;
        } else {
          updatePayload.muted = false;
          updatePayload.previous_notify_level = null;
        }
        updatePayload.notify_level = nextLvl;
      }
    }
    if (typeof body.hide_muted_channels === 'boolean') {
      if (userId !== caller.id) {
        res.status(403).json({ error: 'Only members can change their own channel display preferences.' });
        return;
      }
      updatePayload.hide_muted_channels = body.hide_muted_channels;
    }
    if (typeof body.speech_alerts_enabled === 'boolean') {
      if (userId !== caller.id) {
        res.status(403).json({ error: 'Only members can change their own speech alert preferences.' });
        return;
      }
      updatePayload.speech_alerts_enabled = body.speech_alerts_enabled;
    }

    const callerRole = ctx.member.role as GroupRole;
    const targetRole = (userId === ctx.group.created_by ? 'owner' : targetMem.role) as GroupRole;
    const callerAuthority = computeEffectiveAuthorityScore(
      {
        role: callerRole,
        custom_role_id: ctx.member.custom_role_id ?? null,
        additional_role_ids: Array.isArray(ctx.member.additional_role_ids) ? ctx.member.additional_role_ids : [],
      },
      ctx.roles as any[]
    );
    const targetAuthority = computeEffectiveAuthorityScore(
      {
        role: targetRole,
        custom_role_id: targetMem.custom_role_id ?? null,
        additional_role_ids: Array.isArray(targetMem.additional_role_ids) ? targetMem.additional_role_ids : [],
      },
      ctx.roles as any[]
    );
    const callerOutranksTarget = callerRole === 'owner' || callerAuthority > targetAuthority;

    if ('nickname' in body) {
      const isSelf = userId === caller.id;
      const canEditSelf =
        isSelf &&
        (callerRole === 'owner' ||
          ctx.permissions.administrator ||
          ctx.permissions.change_nicknames ||
          ctx.permissions.manage_members);
      const canEditOther =
        !isSelf &&
        (callerRole === 'owner' ||
          ((ctx.permissions.administrator || ctx.permissions.manage_members || ctx.permissions.change_nicknames) &&
            callerOutranksTarget));
      if (!canEditSelf && !canEditOther) {
        res.status(403).json({ error: 'Forbidden: insufficient permission to change this member nickname.' });
        return;
      }
      const rawNick = typeof body.nickname === 'string' ? body.nickname.trim() : '';
      if (rawNick.length > 32) {
        res.status(400).json({ error: 'Nickname must be 32 characters or fewer.' });
        return;
      }
      updatePayload.nickname = rawNick.length > 0 ? rawNick : null;
    }

    if ('is_verified' in body) {
      if (typeof body.is_verified !== 'boolean') {
        res.status(400).json({ error: 'is_verified must be a boolean.' });
        return;
      }
      if (
        callerRole !== 'owner' &&
        ((!ctx.permissions.manage_members && !ctx.permissions.administrator) ||
          targetRole === 'owner' ||
          !callerOutranksTarget)
      ) {
        res.status(403).json({ error: 'Forbidden: insufficient permission or rank to verify this member.' });
        return;
      }
      updatePayload.is_verified = body.is_verified;
      updatePayload.verified_by = body.is_verified ? caller.id : null;
      updatePayload.verified_at = body.is_verified ? new Date().toISOString() : null;
    }

    if ('is_restricted' in body) {
      if (typeof body.is_restricted !== 'boolean') {
        res.status(400).json({ error: 'is_restricted must be a boolean.' });
        return;
      }
      if (
        callerRole !== 'owner' &&
        ((!ctx.permissions.manage_members && !ctx.permissions.mute_members && !ctx.permissions.administrator) ||
          targetRole === 'owner' ||
          !callerOutranksTarget)
      ) {
        res.status(403).json({ error: 'Forbidden: insufficient permission or rank to restrict this member.' });
        return;
      }
      updatePayload.is_restricted = body.is_restricted;
    }

    if ('role' in body || 'custom_role_id' in body || 'additional_role_ids' in body) {
      if (callerRole !== 'owner' && !ctx.permissions.manage_roles && !ctx.permissions.administrator) {
        res.status(403).json({ error: 'Forbidden: missing manage_roles permission.' });
        return;
      }
      if (targetMem.role === 'owner' || userId === ctx.group.created_by) {
        res.status(403).json({ error: 'Owner role can only be changed via Transfer Ownership.' });
        return;
      }
      if (callerRole !== 'owner' && !callerOutranksTarget) {
        res.status(403).json({ error: 'Forbidden: cannot modify roles for a member with equal or higher rank.' });
        return;
      }
      if (typeof body.role === 'string') {
        if (!VALID_ROLES.has(body.role as GroupRole) || body.role === 'owner') {
          res.status(400).json({ error: 'Invalid assignable role.' });
          return;
        }
        const candidateBaseScore = computeEffectiveAuthorityScore({ role: body.role }, ctx.roles as any[]);
        if (callerRole !== 'owner' && (targetRole === 'admin' || body.role === 'admin' || candidateBaseScore >= callerAuthority)) {
          res.status(403).json({ error: 'Cannot assign a role equal to or higher than your own rank.' });
          return;
        }
        updatePayload.role = body.role;
      }
      if ('custom_role_id' in body) {
        const rawCustomId =
          typeof body.custom_role_id === 'string' && body.custom_role_id.trim()
            ? body.custom_role_id.trim()
            : null;
        if (rawCustomId) {
          const matchedRole = ctx.roles.find((r) => String(r.id) === rawCustomId);
          if (!matchedRole) {
            res.status(400).json({ error: 'Selected role does not belong to this group.' });
            return;
          }
          if (String(matchedRole.slug).toLowerCase() === 'owner') {
            res.status(403).json({ error: 'Owner role can only be assigned via Transfer Ownership.' });
            return;
          }
          if (callerRole !== 'owner' && String(matchedRole.slug).toLowerCase() === 'admin') {
            res.status(403).json({ error: 'Only the group owner can assign Admin role.' });
            return;
          }
          if (
            callerRole !== 'owner' &&
            Boolean((matchedRole.permissions as Record<string, unknown> | undefined)?.administrator)
          ) {
            res.status(403).json({ error: 'Only the group owner can assign an Administrator role.' });
            return;
          }
        }
        updatePayload.custom_role_id = rawCustomId;
      }
      if ('additional_role_ids' in body) {
        if (!Array.isArray(body.additional_role_ids)) {
          res.status(400).json({ error: 'additional_role_ids must be an array.' });
          return;
        }
        const uniqueIds = Array.from(
          new Set(
            body.additional_role_ids
              .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
              .map((id) => id.trim())
          )
        );
        const validIds: string[] = [];
        for (const rid of uniqueIds) {
          const matched = ctx.roles.find((r) => String(r.id) === rid);
          if (!matched) {
            res.status(400).json({ error: 'One or more selected roles do not belong to this group.' });
            return;
          }
          const slug = String(matched.slug ?? '').toLowerCase();
          if (slug === 'owner') {
            res.status(403).json({ error: 'Owner role can only be assigned via Transfer Ownership.' });
            return;
          }
          if (callerRole !== 'owner' && slug === 'admin') {
            res.status(403).json({ error: 'Only the group owner can assign Admin role.' });
            return;
          }
          if (
            callerRole !== 'owner' &&
            Boolean((matched.permissions as Record<string, unknown> | undefined)?.administrator)
          ) {
            res.status(403).json({ error: 'Only the group owner can assign an Administrator role.' });
            return;
          }
          validIds.push(rid);
        }
        updatePayload.additional_role_ids = validIds;
      }
    }

    if (Object.keys(updatePayload).length === 0) {
      res.status(400).json({ error: 'No valid member fields provided.' });
      return;
    }

    let { data, error } = await supabase
      .from('conversation_members')
      .update(updatePayload)
      .eq('conversation_id', groupId)
      .eq('user_id', userId)
      .select('*')
      .single();

    if (error && isMissingMigration041Error(error)) {
      const fallbackPayload = { ...updatePayload };
      delete fallbackPayload.previous_notify_level;
      delete fallbackPayload.speech_alerts_enabled;
      delete fallbackPayload.is_restricted;
      if (fallbackPayload.notify_level === 'nothing') fallbackPayload.notify_level = 'mute';
      const retry = await supabase
        .from('conversation_members')
        .update(fallbackPayload)
        .eq('conversation_id', groupId)
        .eq('user_id', userId)
        .select('*')
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      const msg = String(error.message ?? '').toLowerCase();
      if (
        msg.includes('nickname') ||
        msg.includes('is_verified') ||
        msg.includes('verified_by') ||
        msg.includes('additional_role_ids')
      ) {
        res.status(503).json({
          error: 'Apply supabase/migrations/040_channel_details_member_management.sql to enable nicknames, verification, and multi-role assignment.',
        });
        return;
      }
      res.status(400).json({ error: error.message });
      return;
    }

    if ('role' in updatePayload || 'custom_role_id' in updatePayload || 'additional_role_ids' in updatePayload) {
      await recordAudit(supabase, {
        conversationId: groupId,
        actorId: caller.id,
        action: 'member_role_updated',
        targetType: 'member',
        targetId: userId,
        details: {
          role: updatePayload.role,
          custom_role_id: updatePayload.custom_role_id,
          additional_role_ids: updatePayload.additional_role_ids,
        },
      });
    }
    if ('is_verified' in updatePayload) {
      await recordAudit(supabase, {
        conversationId: groupId,
        actorId: caller.id,
        action: updatePayload.is_verified ? 'member_verified' : 'member_unverified',
        targetType: 'member',
        targetId: userId,
      });
    }
    if ('is_restricted' in updatePayload) {
      await recordAudit(supabase, {
        conversationId: groupId,
        actorId: caller.id,
        action: updatePayload.is_restricted ? 'member_restricted' : 'member_unrestricted',
        targetType: 'member',
        targetId: userId,
      });
    }
    if ('nickname' in updatePayload) {
      await recordAudit(supabase, {
        conversationId: groupId,
        actorId: caller.id,
        action: 'member_nickname_updated',
        targetType: 'member',
        targetId: userId,
        details: { nickname: updatePayload.nickname },
      });
    }

    res.json({ member: data });
  });

  // 12. Mute, Kick, Ban, Unban
  router.post('/:groupId/members/:userId/mute', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const rate = checkSlidingRateLimit(`mod:${caller.id}`, 25, 60_000);
    if (!rate.allowed) {
      res.status(429).json({ error: `Rate limit reached. Retry in ${rate.retryAfterSec}s.` });
      return;
    }

    const { groupId, userId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.mute_members) {
      res.status(403).json({ error: 'Forbidden: missing mute_members permission.' });
      return;
    }

    const { data: targetMem } = await supabase
      .from('conversation_members')
      .select('role, custom_role_id, additional_role_ids')
      .eq('conversation_id', groupId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!targetMem) {
      res.status(404).json({ error: 'Member not found.' });
      return;
    }
    const targetRole = (userId === ctx.group?.created_by ? 'owner' : targetMem.role) as GroupRole;
    const callerAuthority = computeEffectiveAuthorityScore(
      {
        role: ctx.member!.role,
        custom_role_id: ctx.member!.custom_role_id ?? null,
        additional_role_ids: Array.isArray(ctx.member!.additional_role_ids) ? ctx.member!.additional_role_ids : [],
      },
      ctx.roles as any[]
    );
    const targetAuthority = computeEffectiveAuthorityScore(
      {
        role: targetRole,
        custom_role_id: targetMem.custom_role_id ?? null,
        additional_role_ids: Array.isArray(targetMem.additional_role_ids) ? targetMem.additional_role_ids : [],
      },
      ctx.roles as any[]
    );
    if (ctx.member!.role !== 'owner' && (targetRole === 'owner' || targetAuthority >= callerAuthority)) {
      res.status(403).json({ error: 'Cannot mute a member with equal or higher rank.' });
      return;
    }

    const minutes = Number(req.body?.minutes ?? 30);
    const mutedUntil =
      minutes > 0 ? new Date(Date.now() + Math.min(minutes, 43200) * 60_000).toISOString() : null;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 200) : null;

    const { error } = await supabase
      .from('conversation_members')
      .update({ muted_until: mutedUntil, muted_reason: mutedUntil ? reason : null })
      .eq('conversation_id', groupId)
      .eq('user_id', userId);

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: mutedUntil ? 'member_muted' : 'member_unmuted',
      targetType: 'member',
      targetId: userId,
      details: { minutes, reason },
    });

    res.json({ ok: true, mutedUntil });
  });

  router.post('/:groupId/members/:userId/kick', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const rate = checkSlidingRateLimit(`mod:${caller.id}`, 25, 60_000);
    if (!rate.allowed) {
      res.status(429).json({ error: `Rate limit reached. Retry in ${rate.retryAfterSec}s.` });
      return;
    }

    const { groupId, userId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.kick_members) {
      res.status(403).json({ error: 'Forbidden: missing kick_members permission.' });
      return;
    }

    const { data: targetMem } = await supabase
      .from('conversation_members')
      .select('role, custom_role_id, additional_role_ids')
      .eq('conversation_id', groupId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!targetMem) {
      res.status(404).json({ error: 'Member not found.' });
      return;
    }
    const targetRole = (userId === ctx.group?.created_by ? 'owner' : targetMem.role) as GroupRole;
    const callerAuthority = computeEffectiveAuthorityScore(
      {
        role: ctx.member!.role,
        custom_role_id: ctx.member!.custom_role_id ?? null,
        additional_role_ids: Array.isArray(ctx.member!.additional_role_ids) ? ctx.member!.additional_role_ids : [],
      },
      ctx.roles as any[]
    );
    const targetAuthority = computeEffectiveAuthorityScore(
      {
        role: targetRole,
        custom_role_id: targetMem.custom_role_id ?? null,
        additional_role_ids: Array.isArray(targetMem.additional_role_ids) ? targetMem.additional_role_ids : [],
      },
      ctx.roles as any[]
    );
    if (targetRole === 'owner' || (ctx.member!.role !== 'owner' && targetAuthority >= callerAuthority)) {
      res.status(403).json({ error: 'Cannot kick a member with equal or higher rank.' });
      return;
    }

    await supabase.from('voice_room_participants').delete().eq('conversation_id', groupId).eq('user_id', userId);
    const { error } = await supabase
      .from('conversation_members')
      .delete()
      .eq('conversation_id', groupId)
      .eq('user_id', userId);

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'member_kicked',
      targetType: 'member',
      targetId: userId,
    });

    res.json({ kicked: true });
  });

  router.post('/:groupId/members/:userId/ban', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const rate = checkSlidingRateLimit(`mod:${caller.id}`, 25, 60_000);
    if (!rate.allowed) {
      res.status(429).json({ error: `Rate limit reached. Retry in ${rate.retryAfterSec}s.` });
      return;
    }

    const { groupId, userId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.ban_members) {
      res.status(403).json({ error: 'Forbidden: missing ban_members permission.' });
      return;
    }

    const { data: targetMem } = await supabase
      .from('conversation_members')
      .select('role, custom_role_id, additional_role_ids')
      .eq('conversation_id', groupId)
      .eq('user_id', userId)
      .maybeSingle();

    if (targetMem) {
      const targetRole = (userId === ctx.group?.created_by ? 'owner' : targetMem.role) as GroupRole;
      const callerAuthority = computeEffectiveAuthorityScore(
        {
          role: ctx.member!.role,
          custom_role_id: ctx.member!.custom_role_id ?? null,
          additional_role_ids: Array.isArray(ctx.member!.additional_role_ids) ? ctx.member!.additional_role_ids : [],
        },
        ctx.roles as any[]
      );
      const targetAuthority = computeEffectiveAuthorityScore(
        {
          role: targetRole,
          custom_role_id: targetMem.custom_role_id ?? null,
          additional_role_ids: Array.isArray(targetMem.additional_role_ids) ? targetMem.additional_role_ids : [],
        },
        ctx.roles as any[]
      );
      if (targetRole === 'owner' || (ctx.member!.role !== 'owner' && targetAuthority >= callerAuthority)) {
        res.status(403).json({ error: 'Cannot ban the group owner or equal/higher ranked members.' });
        return;
      }
    }

    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';
    const { error: banErr } = await supabase.from('group_bans').upsert(
      {
        conversation_id: groupId,
        user_id: userId,
        banned_by: caller.id,
        reason,
      },
      { onConflict: 'conversation_id,user_id' }
    );
    if (banErr) {
      res.status(isMissingMigration009TableError(banErr) ? 503 : 400).json({ error: banErr.message });
      return;
    }

    const { data: bannedProf } = await supabase
      .from('profiles')
      .select('display_name, username, avatar_url')
      .eq('id', userId)
      .maybeSingle();

    await supabase.from('voice_room_participants').delete().eq('conversation_id', groupId).eq('user_id', userId);
    await supabase.from('conversation_members').delete().eq('conversation_id', groupId).eq('user_id', userId);

    if (ctx.group) {
      await dispatchConfiguredGroupEventMessage(supabase, {
        eventKey: 'ban',
        groupRow: ctx.group,
        targetUserId: userId,
        targetDisplayName: bannedProf?.display_name ? String(bannedProf.display_name) : null,
        targetUsername: bannedProf?.username ? String(bannedProf.username) : null,
        targetAvatarUrl: bannedProf?.avatar_url ? String(bannedProf.avatar_url) : null,
        banReason: reason || 'No reason provided',
      });
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'member_banned',
      targetType: 'member',
      targetId: userId,
      details: { reason },
    });

    res.json({ banned: true });
  });

  router.delete('/:groupId/bans/:userId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, userId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.ban_members) {
      res.status(403).json({ error: 'Forbidden: missing ban_members permission.' });
      return;
    }

    await supabase.from('group_bans').delete().eq('conversation_id', groupId).eq('user_id', userId);
    const { data: unbannedProf } = await supabase
      .from('profiles')
      .select('display_name, username')
      .eq('id', userId)
      .maybeSingle();
    const unbanChannelId = await resolveValidGroupChannelId(
      supabase,
      String(groupId),
      null,
      typeof ctx.group?.system_channel_id === 'string' ? ctx.group.system_channel_id : null,
      ['general', 'announcements', 'welcome']
    );
    await emitOfficialBotEvent(supabase, {
      eventType: 'member_unbanned',
      conversationId: String(groupId),
      channelId: unbanChannelId,
      actorUserId: caller.id,
      actorUsername: caller.display_name || caller.username || 'Moderator',
      targetUserId: userId,
      targetUsername: unbannedProf?.username ? String(unbannedProf.username) : null,
      targetDisplayName: unbannedProf?.display_name ? String(unbannedProf.display_name) : null,
      serverName: String(ctx.group?.name || 'the server'),
      fallbackSenderId: caller.id,
    });
    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'member_unbanned',
      targetType: 'member',
      targetId: userId,
    });
    res.json({ unbanned: true });
  });

  // 13. Join Requests Approve/Reject
  router.post('/:groupId/join-requests/:requestId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, requestId } = req.params;
    const action = req.body?.action === 'approved' ? 'approved' : req.body?.action === 'rejected' ? 'rejected' : null;
    if (!action) {
      res.status(400).json({ error: 'Invalid action; expected approved or rejected.' });
      return;
    }

    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_members) {
      res.status(403).json({ error: 'Forbidden: missing manage_members permission.' });
      return;
    }

    const { data: jr } = await supabase
      .from('group_join_requests')
      .select('*')
      .eq('id', requestId)
      .eq('conversation_id', groupId)
      .maybeSingle();

    if (!jr) {
      res.status(404).json({ error: 'Join request not found.' });
      return;
    }

    await supabase
      .from('group_join_requests')
      .update({ status: action, reviewed_by: caller.id, reviewed_at: new Date().toISOString() })
      .eq('id', requestId);

    if (action === 'approved') {
      await supabase
        .from('conversation_members')
        .upsert({ conversation_id: groupId, user_id: jr.user_id, role: 'member' }, { onConflict: 'conversation_id,user_id' });
      const { data: joinedProf } = await supabase
        .from('profiles')
        .select('display_name')
        .eq('id', jr.user_id)
        .maybeSingle();
      if (ctx.group) {
        await dispatchWelcomeTemplate(
          supabase,
          ctx.group,
          String(jr.user_id),
          String(joinedProf?.display_name ?? 'Member')
        );
      }
      await supabase.from('notifications').insert({
        user_id: jr.user_id,
        actor_id: caller.id,
        type: 'group_invite',
        title: `Approved for ${ctx.group?.name || 'Community'}`,
        body: 'Your request to join was approved. Welcome to the squad!',
        entity_id: groupId,
      });
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: `join_request_${action}`,
      targetType: 'member',
      targetId: jr.user_id,
    });

    res.json({ ok: true, status: action });
  });

  // 14. Invites List, Expiration/Usage Limits & Direct Friend Invitation
  router.get('/:groupId/invites', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group || !ctx.member) {
      res.status(404).json({ error: 'Group not found.' });
      return;
    }
    if (!ctx.permissions.invite_members && !ctx.permissions.manage_invites && !ctx.permissions.manage_group_settings) {
      res.status(403).json({ error: 'Forbidden: missing invite_members permission.' });
      return;
    }

    const { data: invites, error } = await supabase
      .from('group_invites')
      .select('*')
      .eq('conversation_id', groupId)
      .order('created_at', { ascending: false })
      .limit(25);

    if (error && !isMissingMigration009TableError(error)) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({
      invites: invites ?? [],
      fallbackInviteCode: ctx.group.invite_code ?? null,
    });
  });

  router.post('/:groupId/invites', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const rate = checkSlidingRateLimit(`invite:${caller.id}`, 10, 60_000);
    if (!rate.allowed) {
      res.status(429).json({ error: `Invite rate limit exceeded. Retry in ${rate.retryAfterSec}s.` });
      return;
    }

    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.invite_members && !ctx.permissions.manage_invites) {
      res.status(403).json({ error: 'Forbidden: missing invite_members permission.' });
      return;
    }

    const expiresInHours = req.body?.expiresInHours ? Number(req.body.expiresInHours) : null;
    const maxUses = req.body?.maxUses ? Number(req.body.maxUses) : null;

    const expiresAt =
      expiresInHours && Number.isFinite(expiresInHours) && expiresInHours > 0
        ? new Date(Date.now() + Math.min(expiresInHours, 720) * 3_600_000).toISOString()
        : null;
    const cleanMaxUses =
      maxUses && Number.isFinite(maxUses) && maxUses > 0 ? Math.min(1000, Math.round(maxUses)) : null;

    const token = makeInviteToken();
    const { data, error } = await supabase
      .from('group_invites')
      .insert({
        conversation_id: groupId,
        token,
        created_by: caller.id,
        max_uses: cleanMaxUses,
        expires_at: expiresAt,
      })
      .select('*')
      .single();

    if (error) {
      res.status(isMissingMigration009TableError(error) ? 503 : 400).json({ error: error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'invite_created',
      targetType: 'invite',
      targetId: data.id,
      details: { maxUses: cleanMaxUses, expiresAt },
    });

    res.status(201).json({ invite: data });
  });

  router.post('/:groupId/invites/send-friend', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const rate = checkSlidingRateLimit(`send-invite:${caller.id}`, 15, 60_000);
    if (!rate.allowed) {
      res.status(429).json({ error: `Invite rate limit exceeded. Retry in ${rate.retryAfterSec}s.` });
      return;
    }

    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group || !ctx.member) {
      res.status(404).json({ error: 'Group not found.' });
      return;
    }
    if (!ctx.permissions.invite_members && !ctx.permissions.manage_invites) {
      res.status(403).json({ error: 'Forbidden: missing invite_members permission.' });
      return;
    }

    const friendUserId = typeof req.body?.friendUserId === 'string' ? req.body.friendUserId.trim() : '';
    if (!/^[0-9a-f-]{36}$/i.test(friendUserId) || friendUserId === caller.id) {
      res.status(400).json({ error: 'Valid friendUserId is required.' });
      return;
    }

    try {
      const { data: targetUser } = await supabase
        .from('profiles')
        .select('id, display_name, username, avatar_url')
        .eq('id', friendUserId)
        .maybeSingle();

      if (!targetUser) {
        res.status(404).json({ error: 'Friend profile not found.' });
        return;
      }

      const blocked = await isBlockedPair(supabase, caller.id, friendUserId);
      if (blocked) {
        res.status(403).json({ error: 'Cannot invite a blocked user.' });
        return;
      }

      const [{ data: banRow }, { data: existingMem }] = await Promise.all([
        supabase
          .from('group_bans')
          .select('id')
          .eq('conversation_id', groupId)
          .eq('user_id', friendUserId)
          .maybeSingle(),
        supabase
          .from('conversation_members')
          .select('user_id')
          .eq('conversation_id', groupId)
          .eq('user_id', friendUserId)
          .maybeSingle(),
      ]);

      if (banRow) {
        res.status(403).json({ error: 'This user is banned from the server.' });
        return;
      }
      if (existingMem) {
        res.status(409).json({ error: `${targetUser.display_name || 'User'} is already a member.`, alreadyMember: true });
        return;
      }

      // Ensure an active invite token exists for this server first (needed for duplicate DM check too)
      const nowIso = new Date().toISOString();
      let inviteToken = typeof req.body?.inviteToken === 'string' ? req.body.inviteToken.trim() : '';
      let activeInviteRow: Record<string, any> | null = null;

      if (inviteToken) {
        const { data: found } = await supabase
          .from('group_invites')
          .select('*')
          .eq('conversation_id', groupId)
          .ilike('token', inviteToken)
          .eq('is_revoked', false)
          .maybeSingle();
        if (
          found &&
          (!found.expires_at || found.expires_at > nowIso) &&
          (found.max_uses === null || (found.uses_count ?? 0) < found.max_uses)
        ) {
          activeInviteRow = found;
          inviteToken = String(found.token);
        } else {
          inviteToken = '';
        }
      }

      if (!activeInviteRow) {
        const { data: existingInvites } = await supabase
          .from('group_invites')
          .select('*')
          .eq('conversation_id', groupId)
          .eq('is_revoked', false)
          .order('created_at', { ascending: false })
          .limit(5);

        const usable = (existingInvites ?? []).find(
          (inv) =>
            (!inv.expires_at || inv.expires_at > nowIso) &&
            (inv.max_uses === null || (inv.uses_count ?? 0) < inv.max_uses)
        );
        if (usable) {
          activeInviteRow = usable;
          inviteToken = String(usable.token);
        } else {
          inviteToken = makeInviteToken();
          const expiresAt = new Date(Date.now() + 7 * 24 * 3_600_000).toISOString();
          const { data: createdInv } = await supabase
            .from('group_invites')
            .insert({
              conversation_id: groupId,
              token: inviteToken,
              created_by: caller.id,
              expires_at: expiresAt,
            })
            .select('*')
            .maybeSingle();
          if (createdInv) activeInviteRow = createdInv;
        }
      }

      if (!inviteToken) {
        inviteToken = String(ctx.group.invite_code || makeInviteToken());
      }

      const { count: memberCount } = await supabase
        .from('conversation_members')
        .select('user_id', { count: 'exact', head: true })
        .eq('conversation_id', groupId);

      const notifMetadata = {
        group_id: groupId,
        group_name: ctx.group.name || 'Community Server',
        group_icon_url: ctx.group.icon_url ?? null,
        group_member_count: typeof memberCount === 'number' ? memberCount : 1,
        inviter_id: caller.id,
        inviter_name: caller.display_name || 'Member',
        inviter_avatar_url: caller.avatar_url ?? null,
        invite_token: inviteToken,
      };

      const notifBase = {
        user_id: friendUserId,
        actor_id: caller.id,
        type: 'group_invite',
        title: `Invited to ${ctx.group.name || 'Server'}`,
        body: `${caller.display_name || 'A friend'} invited you to join ${ctx.group.name || 'their server'}.`,
        entity_id: groupId,
      };

      const canonicalInviteUrl = buildCanonicalInviteUrlForServer(inviteToken);

      // Find or create the real 1-on-1 DM conversation so the invite arrives directly in chat!
      const pairKey = [caller.id, friendUserId].sort().join(':');
      let dmConvId: string | null = null;
      const existingDmRes = await supabase
        .from('conversations')
        .select('id')
        .eq('dm_pair_key', pairKey)
        .maybeSingle();

      if (existingDmRes.data?.id) {
        dmConvId = String(existingDmRes.data.id);
      } else {
        const upsertedDm = await supabase
          .from('conversations')
          .upsert(
            { type: 'dm', dm_pair_key: pairKey, created_by: caller.id, updated_at: nowIso },
            { onConflict: 'dm_pair_key' }
          )
          .select('id')
          .single();
        if (upsertedDm.error) {
          throw upsertedDm.error;
        }
        dmConvId = String(upsertedDm.data.id);
      }

      // Ensure both sender and recipient belong to the DM conversation
      await supabase
        .from('conversation_members')
        .upsert(
          [
            { conversation_id: dmConvId, user_id: caller.id, role: 'member' },
            { conversation_id: dmConvId, user_id: friendUserId, role: 'member' },
          ],
          { onConflict: 'conversation_id,user_id', ignoreDuplicates: true }
        );

      // Prevent duplicate invite messages within 5 minutes for the same token in this DM
      const dedupeWindowIso = new Date(Date.now() - 5 * 60_000).toISOString();
      const { data: recentMsg } = await supabase
        .from('messages')
        .select('id, content, created_at')
        .eq('conversation_id', dmConvId)
        .eq('sender_id', caller.id)
        .ilike('content', `%${inviteToken}%`)
        .gte('created_at', dedupeWindowIso)
        .limit(1)
        .maybeSingle();

      if (recentMsg) {
        res.status(409).json({
          error: `An invitation to ${ctx.group.name || 'this server'} was already sent to ${targetUser.display_name || 'this friend'}.`,
          duplicate: true,
          dmConversationId: dmConvId,
          inviteToken,
          inviteUrl: canonicalInviteUrl,
        });
        return;
      }

      // Insert the ACTUAL invitation message into public.messages so Realtime delivers it immediately
      const msgInsert = await supabase
        .from('messages')
        .insert({
          conversation_id: dmConvId,
          sender_id: caller.id,
          content: canonicalInviteUrl,
          message_type: 'text',
        })
        .select('*')
        .single();

      if (msgInsert.error) {
        throw msgInsert.error;
      }

      await supabase
        .from('conversations')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', dmConvId);

      // Best-effort notification & push (never fails the real DM invite delivery)
      let savedNotif: any = null;
      const notifRes = await supabase
        .from('notifications')
        .insert({ ...notifBase, metadata: { ...notifMetadata, invite_url: canonicalInviteUrl, dm_conversation_id: dmConvId } })
        .select('*')
        .maybeSingle();

      if (notifRes.error && (notifRes.error.code === '42703' || String(notifRes.error.message || '').includes('metadata'))) {
        const fbNotif = await supabase
          .from('notifications')
          .insert({
            ...notifBase,
            body: `${notifBase.body} [code:${inviteToken}]`,
          })
          .select('*')
          .maybeSingle();
        savedNotif = fbNotif.data ?? null;
      } else {
        savedNotif = notifRes.data ?? null;
      }

      const push = await sendPushToUser(
        supabase,
        {
          recipientId: friendUserId,
          actorId: caller.id,
          category: 'group_invite',
          title: `Server invite: ${ctx.group.name || 'FLICK CHAT'}`,
          body: `${caller.display_name || 'A friend'} invited you to join ${ctx.group.name || 'their server'}`,
          channelId: 'flick_invites',
          tag: `invite:${groupId}`,
          data: {
            type: 'group_invite',
            groupId,
            groupName: String(ctx.group.name || 'Server'),
            inviteToken,
            inviteUrl: canonicalInviteUrl,
            dmConversationId: dmConvId,
            notificationId: String(savedNotif?.id ?? ''),
          },
        },
        { hasFirebaseAdminCredential: deps.hasFirebaseAdminCredential?.() }
      ).catch(() => null);

      await recordAudit(supabase, {
        conversationId: groupId,
        actorId: caller.id,
        action: 'friend_invited',
        targetType: 'member',
        targetId: friendUserId,
        details: { inviteToken, dmConversationId: dmConvId, messageId: msgInsert.data?.id ?? null },
      });

      res.status(201).json({
        sent: true,
        inviteToken,
        inviteUrl: canonicalInviteUrl,
        dmConversationId: dmConvId,
        message: msgInsert.data,
        notification: savedNotif,
        push,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to send server invitation.',
      });
    }
  });

  router.delete('/:groupId/invites/:inviteId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, inviteId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.invite_members && !ctx.permissions.manage_invites && !ctx.permissions.manage_group_settings) {
      res.status(403).json({ error: 'Forbidden: missing permission to revoke invite links.' });
      return;
    }

    await supabase
      .from('group_invites')
      .update({ is_revoked: true })
      .eq('id', inviteId)
      .eq('conversation_id', groupId);

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'invite_revoked',
      targetType: 'invite',
      targetId: inviteId,
    });

    res.json({ revoked: true });
  });

  // 15. Channels CRUD & Reordering
  router.post('/:groupId/channels', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_channels && !ctx.permissions.create_channels) {
      res.status(403).json({ error: 'Forbidden: missing create_channels permission.' });
      return;
    }

    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (name.length < 1 || name.length > 48) {
      res.status(400).json({ error: 'Channel name must be between 1 and 48 characters.' });
      return;
    }
    const channelType = VALID_CHANNEL_TYPES.has(req.body?.channel_type)
      ? (req.body.channel_type as GroupChannelType)
      : 'text';
    const description =
      typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 240) : '';
    const isPrivate = Boolean(req.body?.is_private || channelType === 'staff');
    const isReadonly = Boolean(req.body?.is_readonly || channelType === 'announcement');
    const allowedRoles = Array.isArray(req.body?.allowed_roles)
      ? (req.body.allowed_roles as string[]).filter(Boolean)
      : isPrivate
      ? ['owner', 'admin', 'moderator', 'staff']
      : ['owner', 'admin', 'moderator', 'staff', 'member'];
    const categoryId =
      typeof req.body?.category_id === 'string' && req.body.category_id.trim()
        ? req.body.category_id.trim()
        : null;
    const slowmodeSeconds =
      typeof req.body?.slowmode_seconds === 'number' && Number.isFinite(req.body.slowmode_seconds)
        ? Math.max(0, Math.min(21600, Math.round(req.body.slowmode_seconds)))
        : 0;
    const slug = `${slugify(name)}-${crypto.randomBytes(2).toString('hex')}`;

    const { count: existingCount } = await supabase
      .from('group_channels')
      .select('id', { count: 'exact', head: true })
      .eq('conversation_id', groupId);

    const chInsert: Record<string, unknown> = {
      conversation_id: groupId,
      name,
      slug,
      description,
      channel_type: channelType,
      position: typeof existingCount === 'number' ? existingCount : 10,
      is_private: isPrivate,
      allowed_roles: allowedRoles,
      is_readonly: isReadonly,
      ...(categoryId ? { category_id: categoryId } : {}),
      ...(slowmodeSeconds > 0 ? { slowmode_seconds: slowmodeSeconds } : {}),
    };

    let { data, error } = await supabase
      .from('group_channels')
      .insert(chInsert)
      .select('*')
      .single();

    if (error && (isChannelTypeConstraintError(error) || isMissingMigration027Error(error))) {
      if (isMissingMigration027Error(error)) {
        delete chInsert.category_id;
        delete chInsert.slowmode_seconds;
      }
      if (chInsert.channel_type === 'memes') chInsert.channel_type = 'media';
      const retry = await supabase.from('group_channels').insert(chInsert).select('*').single();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      res.status(isMissingMigration009TableError(error) ? 503 : 400).json({ error: error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'channel_created',
      targetType: 'channel',
      targetId: data.id,
      details: { name, channelType, isPrivate, categoryId },
    });

    res.status(201).json({ channel: data });
  });

  router.patch('/:groupId/channels/:channelId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, channelId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_channels) {
      res.status(403).json({ error: 'Forbidden: missing manage_channels permission.' });
      return;
    }

    const updatePayload: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 1) {
      updatePayload.name = req.body.name.trim().slice(0, 48);
    }
    if (typeof req.body?.description === 'string') {
      updatePayload.description = req.body.description.trim().slice(0, 240);
    }
    if (
      typeof req.body?.channel_type === 'string' &&
      VALID_CHANNEL_TYPES.has(req.body.channel_type as GroupChannelType)
    ) {
      updatePayload.channel_type = req.body.channel_type;
    }
    if (typeof req.body?.is_private === 'boolean') {
      updatePayload.is_private = req.body.is_private;
    }
    if (typeof req.body?.is_readonly === 'boolean') {
      updatePayload.is_readonly = req.body.is_readonly;
    }
    if (Array.isArray(req.body?.allowed_roles)) {
      updatePayload.allowed_roles = req.body.allowed_roles.filter((r: unknown) => typeof r === 'string');
    }
    if ('category_id' in (req.body ?? {})) {
      updatePayload.category_id =
        typeof req.body.category_id === 'string' && req.body.category_id.trim()
          ? req.body.category_id.trim()
          : null;
    }
    if (typeof req.body?.position === 'number' && Number.isFinite(req.body.position)) {
      updatePayload.position = Math.max(0, Math.round(req.body.position));
    }
    if (typeof req.body?.slowmode_seconds === 'number' && Number.isFinite(req.body.slowmode_seconds)) {
      updatePayload.slowmode_seconds = Math.max(0, Math.min(21600, Math.round(req.body.slowmode_seconds)));
    }
    if (req.body?.permissions && typeof req.body.permissions === 'object') {
      updatePayload.permissions = req.body.permissions;
    }
    if (
      req.body?.notify_default === 'all' ||
      req.body?.notify_default === 'mentions' ||
      req.body?.notify_default === 'none'
    ) {
      updatePayload.notify_default = req.body.notify_default;
    }
    if (typeof req.body?.sync_permissions === 'boolean') {
      updatePayload.sync_permissions = req.body.sync_permissions;
    }

    let { data, error } = await supabase
      .from('group_channels')
      .update(updatePayload)
      .eq('id', channelId)
      .eq('conversation_id', groupId)
      .select('*')
      .single();

    if (error && (isMissingMigration027Error(error) || isMissingMigration028Error(error))) {
      delete updatePayload.category_id;
      delete updatePayload.slowmode_seconds;
      delete updatePayload.permissions;
      delete updatePayload.notify_default;
      delete updatePayload.sync_permissions;
      const retry = await supabase
        .from('group_channels')
        .update(updatePayload)
        .eq('id', channelId)
        .eq('conversation_id', groupId)
        .select('*')
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'channel_updated',
      targetType: 'channel',
      targetId: channelId,
    });

    res.json({ channel: data });
  });

  router.delete('/:groupId/channels/:channelId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, channelId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_channels && !ctx.permissions.delete_channels) {
      res.status(403).json({ error: 'Forbidden: missing delete_channels permission.' });
      return;
    }

    const { data: ch } = await supabase
      .from('group_channels')
      .select('slug, name')
      .eq('id', channelId)
      .eq('conversation_id', groupId)
      .maybeSingle();

    if (!ch) {
      res.status(404).json({ error: 'Channel not found.' });
      return;
    }
    if (ch.slug === 'general') {
      res.status(400).json({ error: 'The default #general channel cannot be deleted.' });
      return;
    }

    await supabase.from('group_channels').delete().eq('id', channelId).eq('conversation_id', groupId);
    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'channel_deleted',
      targetType: 'channel',
      targetId: channelId,
      details: { name: ch.name },
    });

    res.json({ deleted: true });
  });

  router.post('/:groupId/channels/reorder', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_channels) {
      res.status(403).json({ error: 'Forbidden: missing manage_channels permission.' });
      return;
    }

    const orderedIds = Array.isArray(req.body?.channelIds)
      ? (req.body.channelIds as unknown[]).filter((id): id is string => typeof id === 'string')
      : [];

    for (let i = 0; i < orderedIds.length; i++) {
      await supabase
        .from('group_channels')
        .update({ position: i })
        .eq('id', orderedIds[i])
        .eq('conversation_id', groupId);
    }

    res.json({ ok: true });
  });

  // Duplicate channel (copies metadata, privacy, category, and permission overrides)
  router.post('/:groupId/channels/:channelId/duplicate', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, channelId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_channels && !ctx.permissions.create_channels) {
      res.status(403).json({ error: 'Forbidden: missing create_channels permission.' });
      return;
    }

    const { data: src } = await supabase
      .from('group_channels')
      .select('*')
      .eq('id', channelId)
      .eq('conversation_id', groupId)
      .maybeSingle();

    if (!src) {
      res.status(404).json({ error: 'Source channel not found.' });
      return;
    }

    const dupName = `${String(src.name || 'channel').slice(0, 42)}-copy`;
    const dupSlug = `${slugify(dupName)}-${crypto.randomBytes(2).toString('hex')}`;
    const insertPayload: Record<string, unknown> = {
      conversation_id: groupId,
      name: dupName,
      slug: dupSlug,
      description: src.description ?? '',
      channel_type: src.channel_type === 'general' ? 'text' : (src.channel_type ?? 'text'),
      position: typeof src.position === 'number' ? src.position + 1 : 10,
      is_private: Boolean(src.is_private),
      allowed_roles: Array.isArray(src.allowed_roles) ? src.allowed_roles : ['owner', 'admin', 'moderator', 'staff', 'member'],
      is_readonly: Boolean(src.is_readonly),
      ...(src.category_id ? { category_id: src.category_id } : {}),
      ...(src.slowmode_seconds ? { slowmode_seconds: src.slowmode_seconds } : {}),
      ...(src.notify_default ? { notify_default: src.notify_default } : {}),
    };

    let { data: created, error } = await supabase
      .from('group_channels')
      .insert(insertPayload)
      .select('*')
      .single();

    if (error && (isMissingMigration027Error(error) || isMissingMigration028Error(error))) {
      delete insertPayload.notify_default;
      const retry = await supabase.from('group_channels').insert(insertPayload).select('*').single();
      created = retry.data;
      error = retry.error;
    }

    if (error || !created) {
      res.status(400).json({ error: error?.message || 'Unable to duplicate channel.' });
      return;
    }

    // Best-effort copy overrides
    const { data: srcOverrides } = await supabase
      .from('channel_permission_overrides')
      .select('target_type, subject_type, subject_id, overrides')
      .eq('conversation_id', groupId)
      .eq('target_type', 'channel')
      .eq('target_id', channelId);

    if (Array.isArray(srcOverrides) && srcOverrides.length > 0) {
      await supabase.from('channel_permission_overrides').insert(
        srcOverrides.map((ov) => ({
          conversation_id: groupId,
          target_type: 'channel',
          target_id: created.id,
          subject_type: ov.subject_type,
          subject_id: ov.subject_id,
          overrides: ov.overrides,
        }))
      );
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'channel_duplicated',
      targetType: 'channel',
      targetId: created.id,
      details: { sourceChannelId: channelId, name: dupName },
    });

    res.status(201).json({ channel: created });
  });

  // Archive / unarchive inactive channels without deleting messages
  router.post('/:groupId/channels/:channelId/archive', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, channelId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_channels && !ctx.permissions.administrator) {
      res.status(403).json({ error: 'Forbidden: missing manage_channels permission.' });
      return;
    }

    const archived = typeof req.body?.is_archived === 'boolean' ? req.body.is_archived : true;
    const { data, error } = await supabase
      .from('group_channels')
      .update({
        is_archived: archived,
        archived_at: archived ? new Date().toISOString() : null,
      })
      .eq('id', channelId)
      .eq('conversation_id', groupId)
      .select('*')
      .single();

    if (error) {
      res.status(isMissingMigration041Error(error) ? 503 : 400).json({ error: error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: archived ? 'channel_archived' : 'channel_unarchived',
      targetType: 'channel',
      targetId: channelId,
    });

    res.json({ channel: data });
  });

  // Group-level notification preference (All | Mentions | Nothing | Mute + Unmute restoring previous level)
  router.put('/:groupId/notifications', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group || !ctx.member || ctx.isBanned) {
      res.status(403).json({ error: 'You are not a member of this group.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const updatePayload: Record<string, unknown> = {};

    if (body.action === 'unmute') {
      const prev =
        typeof ctx.member.previous_notify_level === 'string' &&
        ['all', 'mentions', 'nothing'].includes(ctx.member.previous_notify_level)
          ? ctx.member.previous_notify_level
          : 'all';
      updatePayload.notify_level = prev;
      updatePayload.muted = false;
      updatePayload.previous_notify_level = null;
    } else if (
      body.notify_level === 'all' ||
      body.notify_level === 'mentions' ||
      body.notify_level === 'nothing' ||
      body.notify_level === 'mute'
    ) {
      const nextLvl = String(body.notify_level);
      if (nextLvl === 'mute') {
        const curLvl = typeof ctx.member.notify_level === 'string' ? ctx.member.notify_level : 'all';
        if (curLvl !== 'mute') updatePayload.previous_notify_level = curLvl;
        updatePayload.muted = true;
      } else {
        updatePayload.muted = false;
        updatePayload.previous_notify_level = null;
      }
      updatePayload.notify_level = nextLvl;
    }

    if (typeof body.hide_muted_channels === 'boolean') {
      updatePayload.hide_muted_channels = body.hide_muted_channels;
    }
    if (typeof body.speech_alerts_enabled === 'boolean') {
      updatePayload.speech_alerts_enabled = body.speech_alerts_enabled;
    }

    if (Object.keys(updatePayload).length === 0) {
      res.status(400).json({ error: 'No valid notification preferences supplied.' });
      return;
    }

    let { data, error } = await supabase
      .from('conversation_members')
      .update(updatePayload)
      .eq('conversation_id', groupId)
      .eq('user_id', caller.id)
      .select('*')
      .single();

    if (error && isMissingMigration041Error(error)) {
      const fallback = { ...updatePayload };
      delete fallback.previous_notify_level;
      delete fallback.speech_alerts_enabled;
      if (fallback.notify_level === 'nothing') fallback.notify_level = 'mute';
      const retry = await supabase
        .from('conversation_members')
        .update(fallback)
        .eq('conversation_id', groupId)
        .eq('user_id', caller.id)
        .select('*')
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    res.json({ member: data });
  });

  // 16. Reports Submission, Listing, Resolution & Message Pin / Forward
  router.get('/:groupId/reports', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (
      !ctx.permissions.manage_messages &&
      !ctx.permissions.manage_members &&
      !ctx.permissions.manage_security &&
      !ctx.permissions.administrator
    ) {
      res.status(403).json({ error: 'Forbidden: moderator permission required to view reports.' });
      return;
    }

    const { data, error } = await supabase
      .from('reports')
      .select('*')
      .eq('conversation_id', groupId)
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    const rows = (data ?? []) as Array<Record<string, any>>;
    const profileIds = Array.from(
      new Set(
        rows
          .flatMap((r) => [r.reporter_id, r.target_user_id, r.resolved_by])
          .filter((x): x is string => typeof x === 'string' && x.length > 0)
      )
    );
    const profMap = await fetchProfilesMap(supabase, profileIds);
    const enriched = rows.map((r) => ({
      ...r,
      reporter: r.reporter_id ? profMap.get(String(r.reporter_id)) : undefined,
      target_user: r.target_user_id ? profMap.get(String(r.target_user_id)) : undefined,
      resolver: r.resolved_by ? profMap.get(String(r.resolved_by)) : undefined,
    }));

    res.json({ reports: enriched });
  });

  router.post('/:groupId/reports', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const rate = checkSlidingRateLimit(`report:${caller.id}`, 8, 60_000);
    if (!rate.allowed) {
      res.status(429).json({ error: `Please wait ${rate.retryAfterSec}s before submitting another report.` });
      return;
    }

    const { groupId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group || !ctx.member || ctx.isBanned) {
      res.status(403).json({ error: 'Only group members can submit reports.' });
      return;
    }

    const rawType = String(req.body?.target_type ?? 'group').toLowerCase();
    const targetType =
      rawType === 'user' || rawType === 'message' || rawType === 'channel' || rawType === 'group'
        ? rawType
        : null;
    if (!targetType) {
      res.status(400).json({ error: 'target_type must be user, message, channel, or group.' });
      return;
    }

    const targetUserId =
      typeof req.body?.target_user_id === 'string' && req.body.target_user_id.trim()
        ? req.body.target_user_id.trim()
        : null;
    const targetMessageId =
      typeof req.body?.target_message_id === 'string' && req.body.target_message_id.trim()
        ? req.body.target_message_id.trim()
        : null;
    const targetChannelId =
      typeof req.body?.target_channel_id === 'string' && req.body.target_channel_id.trim()
        ? req.body.target_channel_id.trim()
        : null;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 120) : '';
    const description =
      typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 800) : '';
    const evidenceUrl = req.body?.evidence_url ? isSafeHttpUrl(req.body.evidence_url) : null;

    if (!reason) {
      res.status(400).json({ error: 'Please select or enter a report reason.' });
      return;
    }
    if (req.body?.evidence_url && !evidenceUrl) {
      res.status(400).json({ error: 'Evidence screenshot URL must be a valid HTTP/HTTPS URL.' });
      return;
    }

    // Duplicate open report check
    let dupQuery = supabase
      .from('reports')
      .select('id, status')
      .eq('conversation_id', groupId)
      .eq('reporter_id', caller.id)
      .in('status', ['open', 'pending', 'under_review']);
    if (targetMessageId) dupQuery = dupQuery.eq('target_message_id', targetMessageId);
    else if (targetUserId) dupQuery = dupQuery.eq('target_user_id', targetUserId);
    else if (targetChannelId) dupQuery = dupQuery.eq('target_channel_id', targetChannelId);

    const { data: existingDup } = await dupQuery.limit(1).maybeSingle();
    if (existingDup) {
      res.status(409).json({ error: 'You already have an active report for this target under review.' });
      return;
    }

    const insertPayload: Record<string, unknown> = {
      conversation_id: groupId,
      reporter_id: caller.id,
      target_user_id: targetUserId,
      target_message_id: targetMessageId,
      target_channel_id: targetChannelId,
      target_type: targetType,
      reason: description ? `${reason} — ${description}`.slice(0, 400) : reason,
      description,
      evidence_url: evidenceUrl,
      status: 'pending',
    };

    let { data, error } = await supabase.from('reports').insert(insertPayload).select('*').single();
    if (error && (String(error.message).toLowerCase().includes('target_type') || String(error.message).toLowerCase().includes('target_channel_id') || String(error.code) === '23514')) {
      const legacyPayload = {
        conversation_id: groupId,
        reporter_id: caller.id,
        target_user_id: targetUserId,
        target_message_id: targetMessageId,
        reason: description ? `${reason}: ${description}`.slice(0, 300) : reason,
        status: 'open',
      };
      const retry = await supabase.from('reports').insert(legacyPayload).select('*').single();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      if (String(error.code) === '23505') {
        res.status(409).json({ error: 'You already have an active report for this target.' });
        return;
      }
      res.status(400).json({ error: error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'report_submitted',
      targetType,
      targetId: targetMessageId || targetUserId || targetChannelId || groupId,
      details: { reason },
    });

    res.status(201).json({ report: data });
  });

  router.post('/:groupId/reports/:reportId/resolve', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, reportId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (
      !ctx.permissions.manage_messages &&
      !ctx.permissions.manage_members &&
      !ctx.permissions.manage_security &&
      !ctx.permissions.administrator
    ) {
      res.status(403).json({ error: 'Forbidden: moderator permission required to manage reports.' });
      return;
    }

    const allowedStatuses = new Set(['pending', 'under_review', 'reviewed', 'resolved', 'rejected', 'dismissed']);
    const rawStatus = String(req.body?.status ?? 'resolved').toLowerCase();
    const status = allowedStatuses.has(rawStatus) ? rawStatus : 'resolved';
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 300) : null;

    let { data, error } = await supabase
      .from('reports')
      .update({
        status,
        resolution_note: note,
        resolved_by: caller.id,
        resolved_at: new Date().toISOString(),
      })
      .eq('id', reportId)
      .eq('conversation_id', groupId)
      .select('*')
      .single();

    if (error && String(error.code) === '23514') {
      const legacyStatus = status === 'rejected' || status === 'dismissed' ? 'reviewed' : 'resolved';
      const retry = await supabase
        .from('reports')
        .update({
          status: legacyStatus,
          resolution_note: note,
          resolved_by: caller.id,
          resolved_at: new Date().toISOString(),
        })
        .eq('id', reportId)
        .eq('conversation_id', groupId)
        .select('*')
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'report_updated',
      targetType: 'report',
      targetId: reportId,
      details: { status },
    });

    res.json({ report: data });
  });

  router.post('/:groupId/messages/:messageId/pin', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, messageId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.pin_messages) {
      res.status(403).json({ error: 'Forbidden: missing pin_messages permission.' });
      return;
    }

    const { data: msg } = await supabase
      .from('messages')
      .select('id, pinned_at, deleted_at')
      .eq('id', messageId)
      .eq('conversation_id', groupId)
      .maybeSingle();

    if (!msg || msg.deleted_at) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }

    const nextPinnedAt = msg.pinned_at ? null : new Date().toISOString();
    const { data, error } = await supabase
      .from('messages')
      .update({
        pinned_at: nextPinnedAt,
        pinned_by: nextPinnedAt ? caller.id : null,
      })
      .eq('id', messageId)
      .select('*')
      .single();

    if (error) {
      res.status(isMissingMigration009TableError(error) ? 503 : 400).json({ error: error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: nextPinnedAt ? 'message_pinned' : 'message_unpinned',
      targetType: 'message',
      targetId: messageId,
    });

    res.json({ message: data });
  });

  // Fetch real reads & reactions for messages inside a verified conversation membership
  router.get('/conversations/:conversationId/message-meta', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const conversationId = String(req.params.conversationId || '').trim();
    if (!conversationId) {
      res.status(400).json({ error: 'conversationId is required.' });
      return;
    }

    const { data: membership, error: memErr } = await supabase
      .from('conversation_members')
      .select('user_id')
      .eq('conversation_id', conversationId)
      .eq('user_id', caller.id)
      .maybeSingle();
    if (memErr) {
      res.status(500).json({ error: 'Failed to verify conversation membership.' });
      return;
    }
    if (!membership) {
      res.status(403).json({ error: 'Forbidden: membership required in this conversation.' });
      return;
    }

    const rawIds = typeof req.query?.ids === 'string' ? req.query.ids : '';
    const requestedIds = Array.from(
      new Set(
        rawIds
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      )
    ).slice(0, 100);

    if (requestedIds.length === 0) {
      res.json({ reactions: [], reads: [] });
      return;
    }

    // Scope strictly to message IDs that belong to this conversation
    const { data: validMsgs, error: msgErr } = await supabase
      .from('messages')
      .select('id')
      .eq('conversation_id', conversationId)
      .in('id', requestedIds);
    if (msgErr) {
      res.status(500).json({ error: 'Failed to verify messages in conversation.' });
      return;
    }
    const validIds = (validMsgs ?? []).map((m) => String(m.id));
    if (validIds.length === 0) {
      res.json({ reactions: [], reads: [] });
      return;
    }

    const [{ data: reactions }, { data: reads }] = await Promise.all([
      supabase.from('message_reactions').select('id, message_id, user_id, emoji, created_at').in('message_id', validIds),
      supabase.from('message_reads').select('message_id, user_id, read_at').in('message_id', validIds),
    ]);

    res.json({
      reactions: reactions ?? [],
      reads: reads ?? [],
    });
  });

  // Mark incoming messages as read securely (never allows self-read receipts)
  router.post('/conversations/:conversationId/reads', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const conversationId = String(req.params.conversationId || '').trim();
    if (!conversationId) {
      res.status(400).json({ error: 'conversationId is required.' });
      return;
    }

    const { data: membership, error: memErr } = await supabase
      .from('conversation_members')
      .select('user_id')
      .eq('conversation_id', conversationId)
      .eq('user_id', caller.id)
      .maybeSingle();
    if (memErr) {
      res.status(500).json({ error: 'Failed to verify conversation membership.' });
      return;
    }
    if (!membership) {
      res.status(403).json({ error: 'Forbidden: membership required in this conversation.' });
      return;
    }

    const readAt = new Date().toISOString();
    await supabase
      .from('conversation_members')
      .update({ last_read_at: readAt })
      .eq('conversation_id', conversationId)
      .eq('user_id', caller.id);

    const rawIds = Array.isArray(req.body?.messageIds) ? req.body.messageIds : [];
    const candidateIds = Array.from(
      new Set(
        rawIds
          .filter((id: unknown): id is string => typeof id === 'string')
          .map((id: string) => id.trim())
          .filter(Boolean)
      )
    ).slice(0, 100);

    if (candidateIds.length === 0) {
      res.json({ markedIds: [], readAt });
      return;
    }

    // Only allow marking messages that belong to this conversation and were sent by someone else
    const { data: targetMsgs, error: msgErr } = await supabase
      .from('messages')
      .select('id, sender_id')
      .eq('conversation_id', conversationId)
      .in('id', candidateIds);
    if (msgErr) {
      res.status(500).json({ error: 'Failed to validate messages for read receipt.' });
      return;
    }

    const eligibleIds = (targetMsgs ?? [])
      .filter((m) => m.sender_id !== caller.id)
      .map((m) => String(m.id));

    if (eligibleIds.length === 0) {
      res.json({ markedIds: [], readAt });
      return;
    }

    const rows = eligibleIds.map((id) => ({
      message_id: id,
      user_id: caller.id,
      read_at: readAt,
    }));

    const { error: upsertErr } = await supabase
      .from('message_reads')
      .upsert(rows, { onConflict: 'message_id,user_id', ignoreDuplicates: true });
    if (upsertErr) {
      res.status(400).json({ error: upsertErr.message });
      return;
    }

    res.json({ markedIds: eligibleIds, readAt });
  });

  // Toggle a message reaction securely with duplicate prevention
  router.post('/messages/:messageId/reactions', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const messageId = String(req.params.messageId || '').trim();
    const emoji = typeof req.body?.emoji === 'string' ? req.body.emoji.trim() : '';
    if (!messageId || !emoji || emoji.length > 16) {
      res.status(400).json({ error: 'Valid messageId and emoji are required.' });
      return;
    }

    const { data: msgRow, error: msgErr } = await supabase
      .from('messages')
      .select('id, conversation_id, deleted_at')
      .eq('id', messageId)
      .maybeSingle();
    if (msgErr) {
      res.status(500).json({ error: 'Failed to load message.' });
      return;
    }
    if (!msgRow || msgRow.deleted_at) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }

    const { data: membership, error: memErr } = await supabase
      .from('conversation_members')
      .select('user_id')
      .eq('conversation_id', msgRow.conversation_id)
      .eq('user_id', caller.id)
      .maybeSingle();
    if (memErr) {
      res.status(500).json({ error: 'Failed to verify conversation membership.' });
      return;
    }
    if (!membership) {
      res.status(403).json({ error: 'Forbidden: membership required to react in this conversation.' });
      return;
    }

    const { data: existingRows, error: findErr } = await supabase
      .from('message_reactions')
      .select('id')
      .eq('message_id', messageId)
      .eq('user_id', caller.id)
      .eq('emoji', emoji);
    if (findErr) {
      res.status(500).json({ error: findErr.message });
      return;
    }

    let action: 'added' | 'removed' = 'added';
    if (existingRows && existingRows.length > 0) {
      const { error: delErr } = await supabase
        .from('message_reactions')
        .delete()
        .eq('message_id', messageId)
        .eq('user_id', caller.id)
        .eq('emoji', emoji);
      if (delErr) {
        res.status(400).json({ error: delErr.message });
        return;
      }
      action = 'removed';
    } else {
      const { error: insErr } = await supabase
        .from('message_reactions')
        .insert({ message_id: messageId, user_id: caller.id, emoji });
      if (insErr && insErr.code !== '23505') {
        res.status(400).json({ error: insErr.message });
        return;
      }
      action = 'added';
    }

    const { data: reactions } = await supabase
      .from('message_reactions')
      .select('id, message_id, user_id, emoji, created_at')
      .eq('message_id', messageId)
      .order('created_at', { ascending: true });

    res.json({
      action,
      messageId,
      conversationId: msgRow.conversation_id,
      reactions: reactions ?? [],
    });
  });

  router.post('/messages/:messageId/forward', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { messageId } = req.params;
    const targetConvId = typeof req.body?.targetConversationId === 'string' ? req.body.targetConversationId.trim() : '';
    const targetChannelId =
      typeof req.body?.targetChannelId === 'string' && req.body.targetChannelId.trim()
        ? req.body.targetChannelId.trim()
        : null;

    if (!targetConvId) {
      res.status(400).json({ error: 'targetConversationId is required.' });
      return;
    }

    const { data: srcMsg, error: srcErr } = await supabase
      .from('messages')
      .select('*')
      .eq('id', messageId)
      .maybeSingle();
    if (srcErr) {
      res.status(500).json({ error: 'Failed to load source message.' });
      return;
    }
    if (!srcMsg || srcMsg.deleted_at) {
      res.status(404).json({ error: 'Source message not found.' });
      return;
    }

    // Verify caller belongs to BOTH source and target conversations using base schema columns
    // so missing optional columns (like muted_until on pre-Migration-009 DBs) never cause false 403s.
    const [srcMemRes, dstMemRes] = await Promise.all([
      supabase
        .from('conversation_members')
        .select('user_id')
        .eq('conversation_id', srcMsg.conversation_id)
        .eq('user_id', caller.id)
        .maybeSingle(),
      supabase
        .from('conversation_members')
        .select('user_id')
        .eq('conversation_id', targetConvId)
        .eq('user_id', caller.id)
        .maybeSingle(),
    ]);

    if (srcMemRes.error || dstMemRes.error) {
      res.status(500).json({ error: 'Unable to verify conversation membership.' });
      return;
    }

    if (!srcMemRes.data) {
      res.status(403).json({ error: 'Forbidden: you are not a member of the source conversation.' });
      return;
    }
    if (!dstMemRes.data) {
      res.status(403).json({ error: 'Forbidden: you are not a member of the target conversation.' });
      return;
    }

    // Optional mute check only when muted_until column exists on this database schema
    const muteRes = await supabase
      .from('conversation_members')
      .select('muted_until')
      .eq('conversation_id', targetConvId)
      .eq('user_id', caller.id)
      .maybeSingle();
    if (!muteRes.error && muteRes.data?.muted_until) {
      if (new Date(String(muteRes.data.muted_until)).getTime() > Date.now()) {
        res.status(403).json({ error: 'You are currently muted in the target group.' });
        return;
      }
    }

    const { data: srcSender } = await supabase
      .from('profiles')
      .select('display_name')
      .eq('id', srcMsg.sender_id)
      .maybeSingle();

    const forwardedFromName =
      (typeof srcMsg.forwarded_from_name === 'string' && srcMsg.forwarded_from_name.trim()) ||
      srcSender?.display_name ||
      'FLICK Member';

    const insertPayload: Record<string, unknown> = {
      conversation_id: targetConvId,
      sender_id: caller.id,
      content: srcMsg.content || '',
      message_type: srcMsg.message_type === 'system' ? 'text' : srcMsg.message_type,
      attachment_url: srcMsg.attachment_url,
      attachment_name: srcMsg.attachment_name,
      attachment_mime: srcMsg.attachment_mime,
      attachment_size: srcMsg.attachment_size,
      duration_seconds: srcMsg.duration_seconds,
      ...(targetChannelId ? { channel_id: targetChannelId } : {}),
      forwarded_from_id: srcMsg.id,
      forwarded_from_name: forwardedFromName,
    };

    let created = await supabase.from('messages').insert(insertPayload).select('*').single();
    if (created.error && isMissingMigration009TableError(created.error)) {
      delete insertPayload.forwarded_from_id;
      delete insertPayload.forwarded_from_name;
      delete insertPayload.channel_id;
      created = await supabase.from('messages').insert(insertPayload).select('*').single();
    }

    if (created.error) {
      res.status(400).json({ error: created.error.message });
      return;
    }

    res.status(201).json({
      message: {
        ...created.data,
        forwarded_from_id: created.data.forwarded_from_id ?? srcMsg.id,
        forwarded_from_name: created.data.forwarded_from_name ?? forwardedFromName,
      },
    });
  });

  // 17. Channel Categories CRUD & Reorder
  router.post('/:groupId/categories', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_categories && !ctx.permissions.manage_channels) {
      res.status(403).json({ error: 'Forbidden: missing manage_categories permission.' });
      return;
    }

    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 48) : '';
    if (name.length < 1) {
      res.status(400).json({ error: 'Category name is required.' });
      return;
    }

    const { count } = await supabase
      .from('group_categories')
      .select('id', { count: 'exact', head: true })
      .eq('conversation_id', groupId);

    const catInsert: Record<string, unknown> = {
      conversation_id: groupId,
      name: name.toUpperCase(),
      position: typeof count === 'number' ? count : 0,
      is_collapsed_default: false,
      ...(typeof req.body?.is_private === 'boolean' ? { is_private: req.body.is_private } : {}),
      ...(typeof req.body?.description === 'string'
        ? { description: req.body.description.trim().slice(0, 240) }
        : {}),
      ...(req.body?.permissions && typeof req.body.permissions === 'object'
        ? { permissions: req.body.permissions }
        : {}),
    };

    let { data, error } = await supabase
      .from('group_categories')
      .insert(catInsert)
      .select('*')
      .single();

    if (error && isMissingMigration028Error(error)) {
      delete catInsert.is_private;
      delete catInsert.description;
      delete catInsert.permissions;
      const retry = await supabase.from('group_categories').insert(catInsert).select('*').single();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      res.status(isMissingMigration027Error(error) ? 503 : 400).json({
        error: isMissingMigration027Error(error)
          ? 'Channel categories require Migration 027 in Supabase SQL Editor.'
          : error.message,
      });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'category_created',
      targetType: 'category',
      targetId: data.id,
      details: { name: data.name },
    });

    res.status(201).json({
      category: { ...data, is_collapsed: Boolean(data.is_collapsed_default) },
    });
  });

  router.patch('/:groupId/categories/:categoryId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, categoryId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_categories && !ctx.permissions.manage_channels) {
      res.status(403).json({ error: 'Forbidden: missing manage_categories permission.' });
      return;
    }

    const updatePayload: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 1) {
      updatePayload.name = req.body.name.trim().toUpperCase().slice(0, 48);
    }
    if (typeof req.body?.description === 'string') {
      updatePayload.description = req.body.description.trim().slice(0, 240);
    }
    if (typeof req.body?.is_private === 'boolean') {
      updatePayload.is_private = req.body.is_private;
    }
    if (req.body?.permissions && typeof req.body.permissions === 'object') {
      updatePayload.permissions = req.body.permissions;
    }
    if (typeof req.body?.position === 'number' && Number.isFinite(req.body.position)) {
      updatePayload.position = Math.max(0, Math.round(req.body.position));
    }
    if (typeof req.body?.is_collapsed_default === 'boolean') {
      updatePayload.is_collapsed_default = req.body.is_collapsed_default;
    } else if (typeof req.body?.is_collapsed === 'boolean') {
      updatePayload.is_collapsed_default = req.body.is_collapsed;
    }

    let { data, error } = await supabase
      .from('group_categories')
      .update(updatePayload)
      .eq('id', categoryId)
      .eq('conversation_id', groupId)
      .select('*')
      .single();

    if (error && isMissingMigration028Error(error)) {
      delete updatePayload.description;
      delete updatePayload.is_private;
      delete updatePayload.permissions;
      const retry = await supabase
        .from('group_categories')
        .update(updatePayload)
        .eq('id', categoryId)
        .eq('conversation_id', groupId)
        .select('*')
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'category_updated',
      targetType: 'category',
      targetId: categoryId,
    });

    res.json({
      category: { ...data, is_collapsed: Boolean(data.is_collapsed_default) },
    });
  });

  // Sync category privacy & permission overrides to all child channels
  router.post('/:groupId/categories/:categoryId/sync-permissions', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, categoryId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_categories && !ctx.permissions.manage_channels && !ctx.permissions.manage_roles) {
      res.status(403).json({ error: 'Forbidden: missing manage permissions.' });
      return;
    }

    const { data: cat } = await supabase
      .from('group_categories')
      .select('*')
      .eq('id', categoryId)
      .eq('conversation_id', groupId)
      .maybeSingle();

    if (!cat) {
      res.status(404).json({ error: 'Category not found.' });
      return;
    }

    const { data: childChannels } = await supabase
      .from('group_channels')
      .select('id')
      .eq('conversation_id', groupId)
      .eq('category_id', categoryId);

    const { data: catOverrides } = await supabase
      .from('channel_permission_overrides')
      .select('*')
      .eq('conversation_id', groupId)
      .eq('target_type', 'category')
      .eq('target_id', categoryId);

    const childIds = (childChannels ?? []).map((c: { id: string }) => c.id);
    for (const chId of childIds) {
      await supabase
        .from('group_channels')
        .update({
          is_private: Boolean(cat.is_private),
          sync_permissions: true,
        })
        .eq('id', chId)
        .eq('conversation_id', groupId);

      // Replace child channel overrides with parent category overrides
      await supabase
        .from('channel_permission_overrides')
        .delete()
        .eq('conversation_id', groupId)
        .eq('target_type', 'channel')
        .eq('target_id', chId);

      if (Array.isArray(catOverrides) && catOverrides.length > 0) {
        await supabase.from('channel_permission_overrides').insert(
          catOverrides.map((ov: ChannelPermissionOverrideRecord) => ({
            conversation_id: groupId,
            target_type: 'channel',
            target_id: chId,
            subject_type: ov.subject_type,
            subject_id: ov.subject_id,
            overrides: ov.overrides,
          }))
        );
      }
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'category_permissions_synced',
      targetType: 'category',
      targetId: categoryId,
      details: { syncedChannels: childIds.length },
    });

    res.json({ ok: true, syncedChannels: childIds.length });
  });

  // 17b. Advanced Permission Overrides CRUD & Live Evaluator
  router.get('/:groupId/permission-overrides', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group || ctx.isBanned || !ctx.member) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    let query = supabase
      .from('channel_permission_overrides')
      .select('*')
      .eq('conversation_id', groupId);

    const targetType = typeof req.query?.target_type === 'string' ? req.query.target_type : null;
    const targetId = typeof req.query?.target_id === 'string' ? req.query.target_id : null;
    if (targetType === 'category' || targetType === 'channel') {
      query = query.eq('target_type', targetType);
    }
    if (targetId) {
      query = query.eq('target_id', targetId);
    }

    const { data, error } = await query;
    if (error) {
      if (isMissingMigration028Error(error)) {
        res.json({ overrides: [], migration028Applied: false });
        return;
      }
      res.status(400).json({ error: error.message });
      return;
    }

    res.json({ overrides: data ?? [], migration028Applied: true });
  });

  router.put('/:groupId/permission-overrides', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    const isOwner = ctx.group?.created_by === caller.id || ctx.member?.role === 'owner';
    if (!isOwner && !ctx.permissions.manage_roles && !ctx.permissions.manage_channels && !ctx.permissions.manage_group_settings) {
      res.status(403).json({ error: 'Forbidden: missing manage_permissions privilege.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const targetType = body.target_type;
    const targetId = typeof body.target_id === 'string' ? body.target_id.trim() : '';
    const subjectType = body.subject_type;
    const subjectId = typeof body.subject_id === 'string' ? body.subject_id.trim() : '';
    if (
      (targetType !== 'category' && targetType !== 'channel') ||
      !targetId ||
      (subjectType !== 'role' && subjectType !== 'member') ||
      !subjectId
    ) {
      res.status(400).json({ error: 'Invalid override target or subject.' });
      return;
    }

    const cleanOverrides = sanitizeOverrideMap(body.overrides);
    if (Object.keys(cleanOverrides).length === 0) {
      await supabase
        .from('channel_permission_overrides')
        .delete()
        .eq('conversation_id', groupId)
        .eq('target_type', targetType)
        .eq('target_id', targetId)
        .eq('subject_type', subjectType)
        .eq('subject_id', subjectId);

      res.json({ override: null, removed: true });
      return;
    }

    const { data, error } = await supabase
      .from('channel_permission_overrides')
      .upsert(
        {
          conversation_id: groupId,
          target_type: targetType,
          target_id: targetId,
          subject_type: subjectType,
          subject_id: subjectId,
          overrides: cleanOverrides,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'conversation_id,target_type,target_id,subject_type,subject_id' }
      )
      .select('*')
      .single();

    if (error) {
      res.status(isMissingMigration028Error(error) ? 503 : 400).json({
        error: isMissingMigration028Error(error)
          ? 'Permission overrides require Migration 028 in Supabase SQL Editor.'
          : error.message,
      });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'permission_override_updated',
      targetType,
      targetId,
      details: { subjectType, subjectId, overrides: cleanOverrides },
    });

    res.json({ override: data });
  });

  router.delete('/:groupId/permission-overrides/:overrideId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const { groupId, overrideId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    const isOwner = ctx.group?.created_by === caller.id || ctx.member?.role === 'owner';
    if (!isOwner && !ctx.permissions.manage_roles && !ctx.permissions.manage_channels && !ctx.permissions.manage_group_settings) {
      res.status(403).json({ error: 'Forbidden: missing manage_permissions privilege.' });
      return;
    }

    await supabase
      .from('channel_permission_overrides')
      .delete()
      .eq('id', overrideId)
      .eq('conversation_id', groupId);

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'permission_override_deleted',
      targetType: 'permission_override',
      targetId: overrideId,
    });

    res.json({ deleted: true });
  });

  router.post('/:groupId/permissions/evaluate', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group || ctx.isBanned || !ctx.member) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const targetUserId = typeof body.userId === 'string' && body.userId.trim() ? body.userId.trim() : caller.id;
    const channelId = typeof body.channelId === 'string' && body.channelId.trim() ? body.channelId.trim() : null;
    const categoryId = typeof body.categoryId === 'string' && body.categoryId.trim() ? body.categoryId.trim() : null;

    const targetCtx =
      targetUserId === caller.id ? ctx : await getGroupContext(supabase, groupId, targetUserId);
    const isTargetOwner =
      ctx.group.created_by === targetUserId || targetCtx.member?.role === 'owner';
    const roleSlugs: string[] = [];
    if (targetCtx.member?.role) roleSlugs.push(targetCtx.member.role);
    if (targetCtx.member?.custom_role_id) {
      const custom = (ctx.roles ?? []).find(
        (r: Record<string, unknown>) => String(r.id ?? '') === targetCtx.member?.custom_role_id
      );
      if (typeof custom?.slug === 'string' && custom.slug) roleSlugs.push(custom.slug);
      roleSlugs.push(targetCtx.member.custom_role_id);
    }

    const [{ data: ch }, { data: cat }, { data: ovRows }] = await Promise.all([
      channelId
        ? supabase.from('group_channels').select('*').eq('id', channelId).eq('conversation_id', groupId).maybeSingle()
        : Promise.resolve({ data: null }),
      categoryId
        ? supabase.from('group_categories').select('*').eq('id', categoryId).eq('conversation_id', groupId).maybeSingle()
        : Promise.resolve({ data: null }),
      supabase.from('channel_permission_overrides').select('*').eq('conversation_id', groupId),
    ]);

    const resolvedCat = cat ?? (ch?.category_id
      ? (await supabase.from('group_categories').select('*').eq('id', ch.category_id).eq('conversation_id', groupId).maybeSingle()).data
      : null);

    const evaluated = resolveChannelPermissions({
      isOwner: isTargetOwner,
      userId: targetUserId,
      roleSlugs,
      rolePermissions: targetCtx.permissions,
      channel: ch ?? null,
      category: resolvedCat ?? null,
      overrides: (ovRows ?? []) as ChannelPermissionOverrideRecord[],
    });

    res.json(evaluated);
  });

  router.delete('/:groupId/categories/:categoryId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, categoryId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_categories && !ctx.permissions.manage_channels) {
      res.status(403).json({ error: 'Forbidden: missing manage_categories permission.' });
      return;
    }

    await supabase
      .from('group_channels')
      .update({ category_id: null })
      .eq('conversation_id', groupId)
      .eq('category_id', categoryId);

    const { error } = await supabase
      .from('group_categories')
      .delete()
      .eq('id', categoryId)
      .eq('conversation_id', groupId);

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'category_deleted',
      targetType: 'category',
      targetId: categoryId,
    });

    res.json({ deleted: true });
  });

  router.post('/:groupId/categories/reorder', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_categories && !ctx.permissions.manage_channels) {
      res.status(403).json({ error: 'Forbidden: missing manage_categories permission.' });
      return;
    }

    const orderedIds = Array.isArray(req.body?.categoryIds)
      ? (req.body.categoryIds as unknown[]).filter((id): id is string => typeof id === 'string')
      : [];

    for (let i = 0; i < orderedIds.length; i++) {
      await supabase
        .from('group_categories')
        .update({ position: i })
        .eq('id', orderedIds[i])
        .eq('conversation_id', groupId);
    }

    res.json({ ok: true });
  });

  // 18. Community Events CRUD & RSVP
  router.get('/:groupId/events', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group || ctx.isBanned || !ctx.member) {
      res.status(403).json({ error: 'You do not have access to this community.' });
      return;
    }

    const evRes = await supabase
      .from('community_events')
      .select('*')
      .eq('conversation_id', groupId)
      .order('starts_at', { ascending: true });

    if (evRes.error) {
      if (isMissingMigration027Error(evRes.error)) {
        res.json({ events: [], migration027Applied: false });
        return;
      }
      res.status(500).json({ error: evRes.error.message });
      return;
    }

    const rawEvents = (evRes.data ?? []) as Array<Record<string, any>>;
    const evIds = rawEvents.map((e) => String(e.id));
    const rsvpRes =
      evIds.length > 0
        ? await supabase.from('community_event_rsvps').select('*').in('event_id', evIds)
        : { data: [], error: null };
    const rsvps = (rsvpRes.data ?? []) as Array<Record<string, any>>;
    const pIds = [
      ...rawEvents.map((e) => e.creator_id || e.created_by),
      ...rsvps.map((r) => r.user_id),
    ].filter(Boolean);
    const profMap = await fetchProfilesMap(supabase, pIds);

    const events = rawEvents.map((ev) => {
      const going = rsvps.filter((r) => r.event_id === ev.id && r.status === 'going');
      const creatorId = ev.creator_id || ev.created_by;
      return {
        ...ev,
        creator_id: creatorId,
        location: ev.location_label || ev.location || '',
        creator: creatorId ? profMap.get(creatorId) : undefined,
        attendees_count: going.length,
        attending_by_me: going.some((r) => r.user_id === caller.id),
        attendees: going.map((r) => ({ ...r, profile: profMap.get(r.user_id) })),
      };
    });

    res.json({ events, migration027Applied: true });
  });

  router.post('/:groupId/events', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_events && !ctx.permissions.manage_community) {
      res.status(403).json({ error: 'Forbidden: missing manage_events permission.' });
      return;
    }

    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 100) : '';
    const description =
      typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 600) : '';
    const location =
      typeof req.body?.location === 'string' ? req.body.location.trim().slice(0, 120) : '';
    const startsAtRaw = typeof req.body?.starts_at === 'string' ? req.body.starts_at : '';
    const endsAtRaw = typeof req.body?.ends_at === 'string' ? req.body.ends_at : null;
    if (title.length < 2) {
      res.status(400).json({ error: 'Event title must be at least 2 characters.' });
      return;
    }
    const startsAtDate = new Date(startsAtRaw);
    if (Number.isNaN(startsAtDate.getTime())) {
      res.status(400).json({ error: 'A valid start date and time is required.' });
      return;
    }
    const coverUrl = isSafeHttpUrl(req.body?.cover_url);

    const { data, error } = await supabase
      .from('community_events')
      .insert({
        conversation_id: groupId,
        creator_id: caller.id,
        title,
        description,
        location_label: location || '',
        starts_at: startsAtDate.toISOString(),
        ends_at: endsAtRaw && !Number.isNaN(new Date(endsAtRaw).getTime()) ? new Date(endsAtRaw).toISOString() : null,
        status: 'scheduled',
      })
      .select('*')
      .single();

    if (error) {
      res.status(isMissingMigration027Error(error) ? 503 : 400).json({
        error: isMissingMigration027Error(error)
          ? 'Community events require Migration 027 in Supabase SQL Editor.'
          : error.message,
      });
      return;
    }

    // Creator automatically RSVPs going
    await supabase.from('community_event_rsvps').upsert(
      { event_id: data.id, user_id: caller.id, status: 'going' },
      { onConflict: 'event_id,user_id' }
    );

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'event_created',
      targetType: 'event',
      targetId: data.id,
      details: { title },
    });

    res.status(201).json({
      event: {
        ...data,
        attendees_count: 1,
        attending_by_me: true,
        attendees: [],
      },
    });
  });

  router.patch('/:groupId/events/:eventId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, eventId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_events && !ctx.permissions.manage_community) {
      res.status(403).json({ error: 'Forbidden: missing manage_events permission.' });
      return;
    }

    const updatePayload: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof req.body?.title === 'string' && req.body.title.trim().length >= 2) {
      updatePayload.title = req.body.title.trim().slice(0, 100);
    }
    if (typeof req.body?.description === 'string') {
      updatePayload.description = req.body.description.trim().slice(0, 600);
    }
    if ('location' in (req.body ?? {}) || 'location_label' in (req.body ?? {})) {
      const rawLoc = req.body.location_label ?? req.body.location;
      updatePayload.location_label = typeof rawLoc === 'string' ? rawLoc.trim().slice(0, 120) : '';
    }
    if (typeof req.body?.starts_at === 'string' && !Number.isNaN(new Date(req.body.starts_at).getTime())) {
      updatePayload.starts_at = new Date(req.body.starts_at).toISOString();
    }
    if (req.body?.status === 'scheduled' || req.body?.status === 'cancelled' || req.body?.status === 'completed') {
      updatePayload.status = req.body.status;
    }

    const { data, error } = await supabase
      .from('community_events')
      .update(updatePayload)
      .eq('id', eventId)
      .eq('conversation_id', groupId)
      .select('*')
      .single();

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'event_updated',
      targetType: 'event',
      targetId: eventId,
      details: { status: data.status },
    });

    res.json({ event: data });
  });

  router.delete('/:groupId/events/:eventId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, eventId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_events && !ctx.permissions.manage_community) {
      res.status(403).json({ error: 'Forbidden: missing manage_events permission.' });
      return;
    }

    const { error } = await supabase
      .from('community_events')
      .delete()
      .eq('id', eventId)
      .eq('conversation_id', groupId);

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'event_deleted',
      targetType: 'event',
      targetId: eventId,
    });

    res.json({ deleted: true });
  });

  router.post('/:groupId/events/:eventId/rsvp', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, eventId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group || ctx.isBanned || !ctx.member) {
      res.status(403).json({ error: 'You must be a member to RSVP.' });
      return;
    }

    const { data: ev } = await supabase
      .from('community_events')
      .select('id, status')
      .eq('id', eventId)
      .eq('conversation_id', groupId)
      .maybeSingle();

    if (!ev) {
      res.status(404).json({ error: 'Event not found.' });
      return;
    }
    if (ev.status === 'cancelled') {
      res.status(400).json({ error: 'Cannot RSVP to a cancelled event.' });
      return;
    }

    const action = req.body?.action === 'leave' ? 'leave' : 'join';
    if (action === 'leave') {
      await supabase
        .from('community_event_rsvps')
        .delete()
        .eq('event_id', eventId)
        .eq('user_id', caller.id);
    } else {
      const { error } = await supabase
        .from('community_event_rsvps')
        .upsert(
          { event_id: eventId, user_id: caller.id, status: 'going' },
          { onConflict: 'event_id,user_id' }
        );
      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }
    }

    const { count } = await supabase
      .from('community_event_rsvps')
      .select('id', { count: 'exact', head: true })
      .eq('event_id', eventId)
      .eq('status', 'going');

    res.json({
      attending: action === 'join',
      attendees_count: typeof count === 'number' ? count : 0,
    });
  });

  // 19. Complete Server Boost Endpoints (Overview, Allocate, Remove, Reallocate, Sequential Activation)
  router.get('/:groupId/boosts', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group) {
      res.status(404).json({ error: 'Server not found.' });
      return;
    }
    if (ctx.isBanned || !ctx.member) {
      res.status(403).json({ error: 'You must be a member to view Server Boosts.' });
      return;
    }
    const startedAt = Date.now();
    try {
      const overview = await buildServerBoostOverview(supabase, groupId, caller.id, {
        group: ctx.group,
        member: ctx.member,
        permissions: ctx.permissions,
      });
      if (process.env.NODE_ENV !== 'production') {
        const elapsedMs = Date.now() - startedAt;
        if (elapsedMs > 200) {
          console.warn(`[perf][groupsRouter] GET /${groupId}/boosts took ${elapsedMs}ms`);
        }
      }
      res.json(overview);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to load Server Boosts.' });
    }
  });

  const handleAllocateBoost = async (req: GroupsAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group) {
      res.status(404).json({ error: 'Server not found.' });
      return;
    }
    if (ctx.isBanned || !ctx.member) {
      res.status(403).json({ error: 'You must be a member to boost this community.' });
      return;
    }

    const rate = checkSlidingRateLimit(`boost:${caller.id}:${groupId}`, 10, 60_000);
    if (!rate.allowed) {
      res.status(429).json({ error: `Boost limit reached. Retry in ${rate.retryAfterSec}s.` });
      return;
    }

    const quantity =
      typeof req.body?.quantity === 'number' && Number.isFinite(req.body.quantity)
        ? Math.max(1, Math.min(25, Math.floor(req.body.quantity)))
        : 1;
    const idempotencyKey =
      typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
        ? req.body.idempotencyKey.trim().slice(0, 128)
        : null;

    try {
      const result = await allocateBoostsToServerCore({
        supabase,
        userId: caller.id,
        groupId,
        quantity,
        idempotencyKey,
      });

      if (!result.alreadyProcessed) {
        await dispatchConfiguredGroupEventMessage(supabase, {
          eventKey: 'boost',
          groupRow: ctx.group,
          targetUserId: caller.id,
          targetDisplayName: caller.display_name,
          boostCount: result.serverBoostCount,
          boostLevel: result.eligibleLevel,
          fallbackContent: `Boosted the server with +${quantity} boost${quantity > 1 ? 's' : ''}! (Total: ${result.serverBoostCount} boosts · Eligible Level ${result.eligibleLevel})`,
          dedupSuffix: `alloc:${result.serverBoostCount}`,
        });
      }

      if (!result.alreadyProcessed) {
        await recordAudit(supabase, {
          conversationId: groupId,
          actorId: caller.id,
          action: 'community_boosted',
          targetType: 'boost',
          targetId: groupId,
          details: {
            quantity,
            boostCount: result.serverBoostCount,
            eligibleLevel: result.eligibleLevel,
          },
        });
      }

      const refreshedCtx = await getGroupContext(supabase, groupId, caller.id);
      const overview = await buildServerBoostOverview(supabase, groupId, caller.id, {
        group: refreshedCtx.group ?? ctx.group,
        member: refreshedCtx.member ?? ctx.member,
        permissions: refreshedCtx.permissions,
      });

      res.status(result.alreadyProcessed ? 200 : 201).json({
        ...overview,
        boost_count: overview.boostCount,
        boost_level: overview.eligibleLevel,
        activated_boost_level: overview.activatedLevel,
        alreadyProcessed: result.alreadyProcessed,
      });
    } catch (err) {
      const status = (err as { status?: number })?.status ?? 400;
      res.status(status).json({ error: err instanceof Error ? err.message : 'Unable to allocate boosts.' });
    }
  };

  router.post('/:groupId/boost/allocate', deps.authMiddleware, handleAllocateBoost);
  router.post('/:groupId/boosts/allocate', deps.authMiddleware, handleAllocateBoost);
  router.post('/:groupId/boost', deps.authMiddleware, handleAllocateBoost);

  // Atomic one-step Boost A Server flow: supports free credit (0 coins) or 10,000 coins per boost
  router.post('/:groupId/boosts/quick', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group) {
      res.status(404).json({ error: 'Server not found.' });
      return;
    }
    if (ctx.isBanned || !ctx.member) {
      res.status(403).json({ error: 'You must join this server before boosting it.' });
      return;
    }

    const rate = checkSlidingRateLimit(`boost-quick:${caller.id}`, 12, 60_000);
    if (!rate.allowed) {
      res.status(429).json({ error: `Rate limit reached. Retry in ${rate.retryAfterSec}s.` });
      return;
    }

    const quantity =
      typeof req.body?.quantity === 'number' && Number.isFinite(req.body.quantity)
        ? Math.max(1, Math.min(10, Math.floor(req.body.quantity)))
        : 1;
    const paymentSource: 'credit' | 'coins' = req.body?.paymentSource === 'coins' ? 'coins' : 'credit';
    const idempotencyKey =
      typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
        ? req.body.idempotencyKey.trim().slice(0, 128)
        : null;

    try {
      const wallet = await syncAndFetchBoostWallet(supabase, caller.id);
      let coinsCharged = 0;

      if (paymentSource === 'coins') {
        const totalCost = quantity * BOOST_ACQUIRE_COIN_COST;
        if (wallet.coinBalance < totalCost) {
          res.status(400).json({
            error: `Insufficient FLICK Coins. Boosting requires ${totalCost.toLocaleString()} coins (you have ${wallet.coinBalance.toLocaleString()}).`,
          });
          return;
        }
        // Step 1: Acquire boost atomically via boost_acquire_with_coins RPC (deducts only in DB transaction)
        const acquireKey = idempotencyKey ? `${idempotencyKey}:acq` : null;
        if (typeof (supabase as { rpc?: unknown }).rpc === 'function') {
          const acqRes = await (supabase as any).rpc('boost_acquire_with_coins', {
            p_user_id: caller.id,
            p_quantity: quantity,
            p_coin_cost_per_boost: BOOST_ACQUIRE_COIN_COST,
            p_idempotency_key: acquireKey,
          });
          if (acqRes.error) {
            res.status(400).json({ error: String(acqRes.error.message || 'Coin purchase failed.') });
            return;
          }
          coinsCharged = totalCost;
        } else {
          res.status(503).json({ error: 'Boost purchase RPC unavailable.' });
          return;
        }
      } else {
        if (wallet.available < quantity) {
          res.status(400).json({
            error: `Not enough free boost credits (need ${quantity}, available ${wallet.available}). You can boost using ${BOOST_ACQUIRE_COIN_COST.toLocaleString()} coins instead.`,
          });
          return;
        }
      }

      // Step 2: Allocate onto the server
      const result = await allocateBoostsToServerCore({
        supabase,
        userId: caller.id,
        groupId,
        quantity,
        idempotencyKey: idempotencyKey ? `${idempotencyKey}:alloc` : null,
      });

      if (!result.alreadyProcessed) {
        await dispatchConfiguredGroupEventMessage(supabase, {
          eventKey: 'boost',
          groupRow: ctx.group,
          targetUserId: caller.id,
          targetDisplayName: caller.display_name,
          boostCount: result.serverBoostCount,
          boostLevel: result.eligibleLevel,
          fallbackContent: `Boosted the server with +${quantity} boost${quantity > 1 ? 's' : ''}! (Total: ${result.serverBoostCount} boosts · Eligible Level ${result.eligibleLevel})`,
          dedupSuffix: `buy:${result.serverBoostCount}`,
        });
      }

      if (!result.alreadyProcessed) {
        await recordAudit(supabase, {
          conversationId: groupId,
          actorId: caller.id,
          action: 'community_boosted',
          targetType: 'boost',
          targetId: groupId,
          details: {
            quantity,
            paymentSource,
            coinsCharged,
            boostCount: result.serverBoostCount,
            eligibleLevel: result.eligibleLevel,
          },
        });
      }

      const refreshedCtx = await getGroupContext(supabase, groupId, caller.id);
      const overview = await buildServerBoostOverview(supabase, groupId, caller.id, {
        group: refreshedCtx.group ?? ctx.group,
        member: refreshedCtx.member ?? ctx.member,
        permissions: refreshedCtx.permissions,
      });

      res.status(result.alreadyProcessed ? 200 : 201).json({
        ...overview,
        paymentSource,
        coinsCharged,
        alreadyProcessed: result.alreadyProcessed,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to boost server.' });
    }
  });

  const handleRemoveBoost = async (req: GroupsAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group || ctx.isBanned || !ctx.member) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    const quantity =
      typeof req.body?.quantity === 'number' && Number.isFinite(req.body.quantity)
        ? Math.max(1, Math.min(25, Math.floor(req.body.quantity)))
        : 1;
    const idempotencyKey =
      typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
        ? req.body.idempotencyKey.trim().slice(0, 128)
        : null;

    try {
      const result = await removeBoostsFromServerCore({
        supabase,
        userId: caller.id,
        groupId,
        quantity,
        idempotencyKey,
      });

      if (!result.alreadyProcessed) {
        await recordAudit(supabase, {
          conversationId: groupId,
          actorId: caller.id,
          action: 'community_boost_removed',
          targetType: 'boost',
          targetId: groupId,
          details: {
            quantity,
            boostCount: result.serverBoostCount,
            eligibleLevel: result.eligibleLevel,
            activatedLevel: result.activatedLevel,
          },
        });
      }

      const refreshedCtx = await getGroupContext(supabase, groupId, caller.id);
      const overview = await buildServerBoostOverview(supabase, groupId, caller.id, {
        group: refreshedCtx.group ?? ctx.group,
        member: refreshedCtx.member ?? ctx.member,
        permissions: refreshedCtx.permissions,
      });

      res.json({
        ...overview,
        alreadyProcessed: result.alreadyProcessed,
      });
    } catch (err) {
      const status = (err as { status?: number })?.status ?? 400;
      res.status(status).json({ error: err instanceof Error ? err.message : 'Unable to remove boosts.' });
    }
  };
  router.post('/:groupId/boost/remove', deps.authMiddleware, handleRemoveBoost);
  router.post('/:groupId/boosts/remove', deps.authMiddleware, handleRemoveBoost);

  const handleReallocateBoost = async (req: GroupsAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const targetGroupId = req.params.groupId;
    const sourceGroupId = typeof req.body?.sourceGroupId === 'string' ? req.body.sourceGroupId.trim() : '';
    const quantity =
      typeof req.body?.quantity === 'number' && Number.isFinite(req.body.quantity)
        ? Math.max(1, Math.min(25, Math.floor(req.body.quantity)))
        : 1;
    const baseKey =
      typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
        ? req.body.idempotencyKey.trim().slice(0, 100)
        : null;

    if (!sourceGroupId || sourceGroupId === targetGroupId) {
      res.status(400).json({ error: 'Select a different source server to reallocate boosts from.' });
      return;
    }

    const [sourceCtx, targetCtx] = await Promise.all([
      getGroupContext(supabase, sourceGroupId, caller.id),
      getGroupContext(supabase, targetGroupId, caller.id),
    ]);

    if (!sourceCtx.group || !sourceCtx.member) {
      res.status(403).json({ error: 'You do not have active membership in the source server.' });
      return;
    }
    if (!targetCtx.group || targetCtx.isBanned || !targetCtx.member) {
      res.status(403).json({ error: 'You must be a member of the target server to reallocate boosts here.' });
      return;
    }

    try {
      const removeRes = await removeBoostsFromServerCore({
        supabase,
        userId: caller.id,
        groupId: sourceGroupId,
        quantity,
        idempotencyKey: baseKey ? `${baseKey}:out` : null,
      });

      let allocateRes;
      try {
        allocateRes = await allocateBoostsToServerCore({
          supabase,
          userId: caller.id,
          groupId: targetGroupId,
          quantity,
          idempotencyKey: baseKey ? `${baseKey}:in` : null,
        });
      } catch (allocErr) {
        // Attempt rollback back into source server
        await allocateBoostsToServerCore({
          supabase,
          userId: caller.id,
          groupId: sourceGroupId,
          quantity,
          idempotencyKey: baseKey ? `${baseKey}:rollback` : null,
        }).catch(() => undefined);
        throw allocErr;
      }

      if (!allocateRes.alreadyProcessed) {
        await Promise.all([
          recordAudit(supabase, {
            conversationId: sourceGroupId,
            actorId: caller.id,
            action: 'community_boost_reallocated_out',
            targetType: 'boost',
            targetId: targetGroupId,
            details: { quantity, remainingBoosts: removeRes.serverBoostCount },
          }),
          recordAudit(supabase, {
            conversationId: targetGroupId,
            actorId: caller.id,
            action: 'community_boost_reallocated_in',
            targetType: 'boost',
            targetId: sourceGroupId,
            details: { quantity, newBoostCount: allocateRes.serverBoostCount },
          }),
        ]);
      }

      const refreshedTarget = await getGroupContext(supabase, targetGroupId, caller.id);
      const overview = await buildServerBoostOverview(supabase, targetGroupId, caller.id, {
        group: refreshedTarget.group ?? targetCtx.group,
        member: refreshedTarget.member ?? targetCtx.member,
        permissions: refreshedTarget.permissions,
      });

      res.json({
        ...overview,
        sourceUpdate: removeRes,
        targetUpdate: allocateRes,
        alreadyProcessed: allocateRes.alreadyProcessed,
      });
    } catch (err) {
      const status = (err as { status?: number })?.status ?? 400;
      res.status(status).json({ error: err instanceof Error ? err.message : 'Unable to reallocate boosts.' });
    }
  };
  router.post('/:groupId/boost/reallocate', deps.authMiddleware, handleReallocateBoost);
  router.post('/:groupId/boosts/reallocate', deps.authMiddleware, handleReallocateBoost);

  const handleActivateBoostLevel = async (req: GroupsAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group) {
      res.status(404).json({ error: 'Server not found.' });
      return;
    }
    if (ctx.isBanned || !ctx.member) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    const canActivate =
      ctx.group.created_by === caller.id ||
      ctx.member.role === 'owner' ||
      ctx.member.role === 'admin' ||
      Boolean(
        ctx.permissions.administrator ||
          ctx.permissions.manage_community ||
          ctx.permissions.manage_group_settings
      );
    if (!canActivate) {
      res.status(403).json({
        error: 'Only the server owner or authorized admins can activate Server Boost levels.',
      });
      return;
    }

    const targetLevel = Number(req.body?.level) as TargetBoostLevelNumber;
    if (targetLevel !== 1 && targetLevel !== 2 && targetLevel !== 3) {
      res.status(400).json({ error: 'Target boost level must be 1, 2, or 3.' });
      return;
    }
    const idempotencyKey =
      typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
        ? req.body.idempotencyKey.trim().slice(0, 128)
        : null;

    try {
      // Pre-validate sequential unlock & active boosts cleanly
      const boostsRes = await supabase
        .from('community_boosts')
        .select('id, quantity, status')
        .eq('conversation_id', groupId)
        .limit(5000);
      const activeCount = !boostsRes.error
        ? computeActiveBoostCountFromRows((boostsRes.data ?? []) as Array<Record<string, any>>)
        : Math.max(0, Number(ctx.group.boost_count ?? 0));
      const currentActivated = resolveServerActivatedBoostLevel({
        ...ctx.group,
        boost_count: activeCount,
      });

      const gateCheck = canActivateBoostLevel(targetLevel, activeCount, currentActivated);
      if (!gateCheck.ok) {
        if (gateCheck.code === 'ALREADY_ACTIVATED') {
          const overview = await buildServerBoostOverview(supabase, groupId, caller.id, {
            group: ctx.group,
            member: ctx.member,
            permissions: ctx.permissions,
          });
          res.json({ ...overview, alreadyActivated: true });
          return;
        }
        res.status(400).json({ error: gateCheck.message, code: gateCheck.code });
        return;
      }

      let usedFallback = true;
      if (typeof (supabase as { rpc?: unknown }).rpc === 'function') {
        const rpcRes = await (supabase as any).rpc('boost_activate_server_level', {
          p_user_id: caller.id,
          p_conversation_id: groupId,
          p_target_level: targetLevel,
          p_idempotency_key: idempotencyKey,
        });
        if (!rpcRes.error) {
          usedFallback = false;
        } else if (!isMissingMigration052Error(rpcRes.error)) {
          res.status(400).json({ error: String(rpcRes.error.message || 'Unable to activate boost level.') });
          return;
        }
      }

      if (usedFallback) {
        const nextBitrate = targetLevel === 3 ? 384 : targetLevel === 2 ? 256 : 128;
        const hdStreaming = targetLevel >= 2 ? true : Boolean(ctx.group.hd_streaming_enabled);
        const upd = await supabase
          .from('conversations')
          .update({
            boost_count: activeCount,
            boost_level: computeBoostLevelFromCount(activeCount),
            activated_boost_level: targetLevel,
            voice_bitrate_kbps: nextBitrate,
            hd_streaming_enabled: hdStreaming,
            updated_at: new Date().toISOString(),
          })
          .eq('id', groupId);
        if (upd.error) {
          res.status(400).json({ error: upd.error.message });
          return;
        }

        await supabase
          .from('boost_level_activations')
          .upsert(
            {
              conversation_id: groupId,
              level: targetLevel,
              activated_by: caller.id,
              status: 'active',
              activated_at: new Date().toISOString(),
              deactivated_at: null,
            },
            { onConflict: 'conversation_id,level' }
          )
          .then(() => undefined, () => undefined);

        const wallet = await syncAndFetchBoostWallet(supabase, caller.id);
        if (wallet.schemaReady) {
          await supabase
            .from('boost_transactions')
            .insert({
              user_id: caller.id,
              conversation_id: groupId,
              tx_type: 'level_activate',
              boost_delta: 0,
              balance_available_after: wallet.available,
              balance_spent_after: wallet.spent,
              balance_total_after: wallet.total,
              level_affected: targetLevel,
              idempotency_key: idempotencyKey,
              metadata: { activated_level: targetLevel, boost_count: activeCount },
            })
            .then(() => undefined, () => undefined);
        }
      }

      await dispatchConfiguredGroupEventMessage(supabase, {
        eventKey: 'boost',
        groupRow: ctx.group,
        targetUserId: caller.id,
        targetDisplayName: caller.display_name,
        boostCount: activeCount,
        boostLevel: targetLevel,
        fallbackContent: `Server Boost Level ${targetLevel} activated! New server perks are now live.`,
        dedupSuffix: `level:${targetLevel}`,
      });

      await recordAudit(supabase, {
        conversationId: groupId,
        actorId: caller.id,
        action: 'boost_level_activated',
        targetType: 'group',
        targetId: groupId,
        details: { level: targetLevel, activeBoostCount: activeCount },
      });

      const refreshedCtx = await getGroupContext(supabase, groupId, caller.id);
      const overview = await buildServerBoostOverview(supabase, groupId, caller.id, {
        group: refreshedCtx.group ?? ctx.group,
        member: refreshedCtx.member ?? ctx.member,
        permissions: refreshedCtx.permissions,
      });

      res.json({
        ...overview,
        activatedLevel: targetLevel,
        alreadyActivated: false,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to activate boost level.' });
    }
  };
  router.post('/:groupId/boost/activate-level', deps.authMiddleware, handleActivateBoostLevel);
  router.post('/:groupId/boosts/activate', deps.authMiddleware, handleActivateBoostLevel);

  // 19b. Community Soundboard (8 base / 24 L1 / 36 L2 / 48 L3 slots)
  router.get('/:groupId/soundboard', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group || ctx.isBanned || !ctx.member) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    const { data, error } = await supabase
      .from('community_soundboard')
      .select('*')
      .eq('conversation_id', groupId)
      .order('created_at', { ascending: false })
      .limit(64);
    if (error) {
      if (isMissingMigration052Error(error) || isMissingMigration027Error(error)) {
        res.json({ sounds: [], entitlements: getServerBoostEntitlements(resolveServerActivatedBoostLevel(ctx.group)) });
        return;
      }
      res.status(400).json({ error: error.message });
      return;
    }

    const rows = (data ?? []) as Array<Record<string, any>>;
    const signed = await resolveChatMediaAssetUrlsBatch(
      supabase,
      rows.map((r) => r.audio_url)
    );
    res.json({
      sounds: rows.map((r) => ({
        ...r,
        audio_url: signed.get(String(r.audio_url || '').trim()) || r.audio_url,
      })),
      entitlements: getServerBoostEntitlements(resolveServerActivatedBoostLevel(ctx.group)),
    });
  });

  router.post('/:groupId/soundboard/upload', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (
      !ctx.group ||
      (!ctx.permissions.manage_community &&
        !ctx.permissions.edit_group_info &&
        !ctx.permissions.manage_voice_rooms &&
        !ctx.permissions.administrator)
    ) {
      res.status(403).json({ error: 'Forbidden: missing permission to manage soundboard clips.' });
      return;
    }

    const entitlements = getServerBoostEntitlements(resolveServerActivatedBoostLevel(ctx.group));
    const existingRes = await supabase
      .from('community_soundboard')
      .select('id')
      .eq('conversation_id', groupId);
    if (existingRes.error) {
      res.status(isMissingMigration052Error(existingRes.error) ? 503 : 400).json({
        error: isMissingMigration052Error(existingRes.error)
          ? 'Soundboard requires Migration 052 in Supabase SQL Editor.'
          : existingRes.error.message,
      });
      return;
    }
    const currentCount = (existingRes.data ?? []).length;
    if (currentCount >= entitlements.maxSoundboardSlots) {
      res.status(403).json({
        error: `Soundboard slot limit reached (${currentCount}/${entitlements.maxSoundboardSlots}). Boost this server to unlock up to 48 slots.`,
        limit: entitlements.maxSoundboardSlots,
        used: currentCount,
      });
      return;
    }

    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 32) : '';
    const emoji = typeof req.body?.emoji === 'string' && req.body.emoji.trim() ? req.body.emoji.trim().slice(0, 8) : '🔊';
    const rawDataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl.trim() : '';
    const durationSeconds =
      typeof req.body?.durationSeconds === 'number' && Number.isFinite(req.body.durationSeconds)
        ? Math.max(1, Math.min(10, Math.round(req.body.durationSeconds)))
        : 3;
    const volume =
      typeof req.body?.volume === 'number' && Number.isFinite(req.body.volume)
        ? Math.max(10, Math.min(100, Math.round(req.body.volume)))
        : 80;

    const commaIdx = rawDataUrl.indexOf(',');
    if (name.length < 2 || !rawDataUrl.startsWith('data:audio/') || commaIdx <= 0) {
      res.status(400).json({ error: 'Sound name (2+ chars) and valid MP3/WAV/OGG/WebM audio data are required.' });
      return;
    }
    const header = rawDataUrl.slice(0, commaIdx);
    const b64 = rawDataUrl.slice(commaIdx + 1).replace(/\s+/g, '');
    const match = /^data:(audio\/(?:mpeg|mp3|wav|x-wav|ogg|webm|mp4));base64$/i.exec(header);
    if (!match || !/^[A-Za-z0-9+/=]+$/.test(b64)) {
      res.status(400).json({ error: 'Supported audio formats: MP3, WAV, OGG, WebM, M4A.' });
      return;
    }
    const mimeType = match[1].toLowerCase();
    const audioBuf = Buffer.from(b64, 'base64');
    if (audioBuf.length <= 0 || audioBuf.length > 3 * 1024 * 1024) {
      res.status(413).json({ error: 'Soundboard clip must be 3 MB or smaller.' });
      return;
    }

    const ext = mimeType.includes('wav')
      ? 'wav'
      : mimeType.includes('ogg')
      ? 'ogg'
      : mimeType.includes('webm')
      ? 'webm'
      : mimeType.includes('mp4')
      ? 'm4a'
      : 'mp3';
    const objectPath = `soundboard/${groupId}/clip-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
    const bucket = supabase.storage.from('chat-media');
    const up = await bucket.upload(objectPath, audioBuf, {
      contentType: mimeType,
      cacheControl: '86400',
      upsert: false,
    });
    if (up.error) {
      res.status(500).json({ error: up.error.message || 'Failed to upload soundboard clip.' });
      return;
    }

    const signed = await bucket.createSignedUrl(objectPath, 31536000);
    const audioUrl = signed?.data?.signedUrl || bucket.getPublicUrl(objectPath)?.data?.publicUrl || '';
    if (!audioUrl) {
      await bucket.remove([objectPath]).catch(() => {});
      res.status(500).json({ error: 'Unable to resolve soundboard audio URL.' });
      return;
    }

    const ins = await supabase
      .from('community_soundboard')
      .insert({
        conversation_id: groupId,
        created_by: caller.id,
        name,
        emoji,
        audio_url: audioUrl,
        mime_type: mimeType,
        duration_seconds: durationSeconds,
        volume,
      })
      .select('*')
      .single();

    if (ins.error) {
      await bucket.remove([objectPath]).catch(() => {});
      res.status(400).json({ error: ins.error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'soundboard_clip_uploaded',
      targetType: 'soundboard',
      targetId: String(ins.data.id),
      details: { name, emoji },
    });

    res.status(201).json({ sound: ins.data });
  });

  router.delete('/:groupId/soundboard/:soundId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const { groupId, soundId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (
      !ctx.group ||
      (!ctx.permissions.manage_community &&
        !ctx.permissions.edit_group_info &&
        !ctx.permissions.manage_voice_rooms &&
        !ctx.permissions.administrator)
    ) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    const { error } = await supabase
      .from('community_soundboard')
      .delete()
      .eq('id', soundId)
      .eq('conversation_id', groupId);
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    res.json({ deleted: true });
  });

  // 20. Community Expressions (Custom Emoji / Stickers / Icons)
  router.post('/:groupId/expressions', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_community && !ctx.permissions.edit_group_info) {
      res.status(403).json({ error: 'Forbidden: missing manage_community permission.' });
      return;
    }

    const kind =
      req.body?.kind === 'sticker' || req.body?.kind === 'icon' ? req.body.kind : 'emoji';
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 32) : '';
    const mediaUrl = isSafeHttpUrl(req.body?.media_url);
    if (!name || !mediaUrl) {
      res.status(400).json({ error: 'Valid name and safe image URL are required.' });
      return;
    }

    const exprEnt = getServerBoostEntitlements(resolveServerActivatedBoostLevel(ctx.group));
    if (kind === 'icon' && isAnimatedGifUrl(mediaUrl) && !exprEnt.animatedServerIcon) {
      res.status(403).json({
        error: 'Animated Server Icon unlocks at Server Boost Level 1 (2 boosts).',
        requiredBoostLevel: 1,
      });
      return;
    }
    if (kind === 'emoji' || kind === 'sticker') {
      const existingKindRes = await supabase
        .from('community_expressions')
        .select('id')
        .eq('conversation_id', groupId)
        .eq('kind', kind);
      const usedCount = existingKindRes.error ? 0 : (existingKindRes.data ?? []).length;
      const maxSlots = kind === 'sticker' ? exprEnt.maxStickerSlots : exprEnt.maxEmojiSlots;
      if (usedCount >= maxSlots) {
        res.status(403).json({
          error: `${kind === 'sticker' ? 'Sticker' : 'Emoji'} slot limit reached (${usedCount}/${maxSlots}). Boost this server to unlock more slots.`,
          used: usedCount,
          limit: maxSlots,
        });
        return;
      }
    }

    const { data, error } = await supabase
      .from('community_expressions')
      .insert({
        conversation_id: groupId,
        kind,
        name,
        url: mediaUrl,
        created_by: caller.id,
      })
      .select('*')
      .single();

    if (error) {
      res.status(isMissingMigration027Error(error) ? 503 : 400).json({ error: error.message });
      return;
    }

    res.status(201).json({ expression: { ...data, media_url: data.url } });
  });

  // Upload custom group emoji / sticker / icon directly from device image
  router.post('/:groupId/expressions/upload', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_community && !ctx.permissions.edit_group_info && !ctx.permissions.administrator) {
      res.status(403).json({ error: 'Forbidden: missing manage_community permission.' });
      return;
    }

    const kind =
      req.body?.kind === 'sticker' || req.body?.kind === 'icon' ? req.body.kind : 'emoji';
    const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const cleanName = rawName.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').slice(0, 32);
    const rawDataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl.trim() : '';

    if (!cleanName || !rawDataUrl.startsWith('data:image/')) {
      res.status(400).json({ error: 'Valid name and image file data are required.' });
      return;
    }

    const commaIdx = rawDataUrl.indexOf(',');
    if (commaIdx <= 0) {
      res.status(400).json({ error: 'Malformed image data URL.' });
      return;
    }
    const header = rawDataUrl.slice(0, commaIdx);
    const base64Body = rawDataUrl.slice(commaIdx + 1).replace(/\s+/g, '');
    const match = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64$/i.exec(header);
    if (!match || !/^[A-Za-z0-9+/=]+$/.test(base64Body)) {
      res.status(400).json({ error: 'Only PNG, JPG, WEBP, or GIF images are allowed.' });
      return;
    }
    const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
    const isAnimated = mimeType === 'image/gif';

    const exprEnt = getServerBoostEntitlements(resolveServerActivatedBoostLevel(ctx.group));
    if (kind === 'icon' && isAnimated && !exprEnt.animatedServerIcon) {
      res.status(403).json({
        error: 'Animated Server Icon unlocks at Server Boost Level 1 (2 boosts).',
        requiredBoostLevel: 1,
      });
      return;
    }
    if (kind === 'emoji' || kind === 'sticker') {
      const existingKindRes = await supabase
        .from('community_expressions')
        .select('id')
        .eq('conversation_id', groupId)
        .eq('kind', kind);
      const usedCount = existingKindRes.error ? 0 : (existingKindRes.data ?? []).length;
      const maxSlots = kind === 'sticker' ? exprEnt.maxStickerSlots : exprEnt.maxEmojiSlots;
      if (usedCount >= maxSlots) {
        res.status(403).json({
          error: `${kind === 'sticker' ? 'Sticker' : 'Emoji'} slot limit reached (${usedCount}/${maxSlots}). Boost this server to unlock more slots.`,
          used: usedCount,
          limit: maxSlots,
        });
        return;
      }
    }

    const fileBuf = Buffer.from(base64Body, 'base64');
    const maxBytes = kind === 'sticker' ? 4 * 1024 * 1024 : 2 * 1024 * 1024;
    if (fileBuf.length <= 0 || fileBuf.length > maxBytes) {
      res.status(413).json({ error: `Image must be ${kind === 'sticker' ? '4 MB' : '2 MB'} or smaller.` });
      return;
    }

    const ext = mimeType === 'image/gif' ? 'gif' : mimeType === 'image/webp' ? 'webp' : mimeType === 'image/png' ? 'png' : 'jpg';
    const objectPath = `group-expressions/${groupId}/${kind}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
    const bucket = supabase.storage.from('chat-media');
    const uploadRes = await bucket.upload(objectPath, fileBuf, {
      contentType: mimeType,
      cacheControl: '86400',
      upsert: false,
    });

    if (uploadRes.error) {
      res.status(500).json({ error: uploadRes.error.message || 'Failed to upload image to storage bucket chat-media.' });
      return;
    }

    // Always prefer a signed URL so assets render identically whether chat-media is PUBLIC or PRIVATE
    let finalUrl = '';
    const signed = await bucket.createSignedUrl(objectPath, 31536000);
    if (signed?.data?.signedUrl) {
      finalUrl = signed.data.signedUrl;
    } else {
      finalUrl = bucket.getPublicUrl(objectPath)?.data?.publicUrl || '';
    }
    if (!finalUrl) {
      res.status(500).json({ error: 'Unable to resolve uploaded expression URL.' });
      return;
    }

    const parseOptionalImage = (raw: unknown, allowGif: boolean, maxSizeBytes: number) => {
      if (typeof raw !== 'string' || !raw.trim().startsWith('data:image/')) return null;
      const trimmed = raw.trim();
      const cIdx = trimmed.indexOf(',');
      if (cIdx <= 0) return null;
      const h = trimmed.slice(0, cIdx);
      const b64 = trimmed.slice(cIdx + 1).replace(/\s+/g, '');
      const re = allowGif
        ? /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64$/i
        : /^data:(image\/(?:png|jpeg|jpg|webp));base64$/i;
      const m = re.exec(h);
      if (!m || !/^[A-Za-z0-9+/=]+$/.test(b64)) return null;
      const mt = m[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : m[1].toLowerCase();
      const buf = Buffer.from(b64, 'base64');
      if (buf.length <= 0 || buf.length > maxSizeBytes) return null;
      const e = mt === 'image/gif' ? 'gif' : mt === 'image/webp' ? 'webp' : mt === 'image/png' ? 'png' : 'jpg';
      return { buf, mimeType: mt, ext: e };
    };

    const uploadedPaths: string[] = [objectPath];
    let originalUrl: string | null = null;
    let thumbnailUrl: string | null = null;

    const origParsed = parseOptionalImage(req.body?.originalDataUrl, true, 4 * 1024 * 1024);
    if (origParsed) {
      const origPath = `group-expressions/${groupId}/originals/${kind}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${origParsed.ext}`;
      const origUp = await bucket.upload(origPath, origParsed.buf, {
        contentType: origParsed.mimeType,
        cacheControl: '86400',
        upsert: false,
      });
      if (!origUp.error) {
        uploadedPaths.push(origPath);
        originalUrl = bucket.getPublicUrl(origPath)?.data?.publicUrl || null;
      }
    }

    const thumbParsed = parseOptionalImage(req.body?.thumbnailDataUrl, false, 1 * 1024 * 1024);
    if (thumbParsed) {
      const thumbPath = `group-expressions/${groupId}/thumbs/${kind}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${thumbParsed.ext}`;
      const thumbUp = await bucket.upload(thumbPath, thumbParsed.buf, {
        contentType: thumbParsed.mimeType,
        cacheControl: '86400',
        upsert: false,
      });
      if (!thumbUp.error) {
        uploadedPaths.push(thumbPath);
        const signedThumb = await bucket.createSignedUrl(thumbPath, 31536000);
        thumbnailUrl =
          signedThumb?.data?.signedUrl ||
          bucket.getPublicUrl(thumbPath)?.data?.publicUrl ||
          null;
      }
    }

    let insertRes = await supabase
      .from('community_expressions')
      .insert({
        conversation_id: groupId,
        kind,
        name: cleanName,
        url: finalUrl,
        original_url: originalUrl,
        thumbnail_url: thumbnailUrl,
        is_animated: isAnimated,
        mime_type: mimeType,
        created_by: caller.id,
      })
      .select('*')
      .single();

    // Compatibility if Migration 048 columns aren't applied yet
    if (insertRes.error && /original_url|thumbnail_url|schema cache/i.test(String(insertRes.error.message || ''))) {
      insertRes = await supabase
        .from('community_expressions')
        .insert({
          conversation_id: groupId,
          kind,
          name: cleanName,
          url: finalUrl,
          is_animated: isAnimated,
          mime_type: mimeType,
          created_by: caller.id,
        })
        .select('*')
        .single();
    }

    // Compatibility if Migration 047 columns aren't applied yet
    if (insertRes.error && /is_animated|mime_type|schema cache/i.test(String(insertRes.error.message || ''))) {
      insertRes = await supabase
        .from('community_expressions')
        .insert({
          conversation_id: groupId,
          kind,
          name: cleanName,
          url: finalUrl,
          created_by: caller.id,
        })
        .select('*')
        .single();
    }

    const { data, error } = insertRes;
    if (error) {
      await bucket.remove(uploadedPaths).catch(() => {});
      res.status(isMissingMigration027Error(error) ? 503 : 400).json({ error: error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'expression_uploaded',
      targetType: 'expression',
      targetId: String(data.id),
      details: { kind, name: cleanName, is_animated: isAnimated, has_original: Boolean(originalUrl) },
    });

    res.status(201).json({
      expression: {
        ...data,
        media_url: data.url,
        original_url: data.original_url ?? originalUrl,
        thumbnail_url: data.thumbnail_url ?? thumbnailUrl,
        is_animated: isAnimated,
      },
    });
  });

  // Upload custom Server Tag icon (PNG, JPG, WebP) to Supabase Storage
  router.post('/:groupId/server-tag/icon', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_community && !ctx.permissions.edit_group_info && !ctx.permissions.administrator) {
      res.status(403).json({ error: 'Forbidden: missing permission to update server tag icon.' });
      return;
    }

    const rawDataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl.trim() : '';
    const commaIdx = rawDataUrl.indexOf(',');
    if (!rawDataUrl.startsWith('data:image/') || commaIdx <= 0) {
      res.status(400).json({ error: 'Valid PNG, JPG, or WebP image data is required.' });
      return;
    }
    const header = rawDataUrl.slice(0, commaIdx);
    const b64 = rawDataUrl.slice(commaIdx + 1).replace(/\s+/g, '');
    const match = /^data:(image\/(?:png|jpeg|jpg|webp));base64$/i.exec(header);
    if (!match || !/^[A-Za-z0-9+/=]+$/.test(b64)) {
      res.status(400).json({ error: 'Only PNG, JPG, or WebP images are supported for server tag icons.' });
      return;
    }
    const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
    const buf = Buffer.from(b64, 'base64');
    if (buf.length <= 0 || buf.length > 2 * 1024 * 1024) {
      res.status(413).json({ error: 'Server tag icon must be 2 MB or smaller.' });
      return;
    }

    const ext = mimeType === 'image/webp' ? 'webp' : mimeType === 'image/png' ? 'png' : 'jpg';
    const objectPath = `server-tags/${groupId}/icon-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
    const bucket = supabase.storage.from('chat-media');
    const up = await bucket.upload(objectPath, buf, {
      contentType: mimeType,
      cacheControl: '86400',
      upsert: false,
    });
    if (up.error) {
      res.status(500).json({ error: up.error.message || 'Failed to upload server tag icon.' });
      return;
    }

    // Always prefer signed URL so custom Server Tag icons load cleanly on BOTH private & public buckets
    let iconUrl = '';
    const signedIcon = await bucket.createSignedUrl(objectPath, 31536000);
    if (signedIcon?.data?.signedUrl) {
      iconUrl = signedIcon.data.signedUrl;
    } else {
      iconUrl = bucket.getPublicUrl(objectPath)?.data?.publicUrl || '';
    }
    if (!iconUrl) {
      res.status(500).json({ error: 'Unable to resolve uploaded icon URL.' });
      return;
    }

    let originalUrl: string | null = null;
    if (typeof req.body?.originalDataUrl === 'string' && req.body.originalDataUrl.startsWith('data:image/')) {
      const origRaw = req.body.originalDataUrl.trim();
      const oc = origRaw.indexOf(',');
      const om = oc > 0 ? /^data:(image\/(?:png|jpeg|jpg|webp));base64$/i.exec(origRaw.slice(0, oc)) : null;
      const ob64 = oc > 0 ? origRaw.slice(oc + 1).replace(/\s+/g, '') : '';
      if (om && /^[A-Za-z0-9+/=]+$/.test(ob64)) {
        const omt = om[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : om[1].toLowerCase();
        const obuf = Buffer.from(ob64, 'base64');
        if (obuf.length > 0 && obuf.length <= 2 * 1024 * 1024) {
          const oext = omt === 'image/webp' ? 'webp' : omt === 'image/png' ? 'png' : 'jpg';
          const origPath = `server-tags/${groupId}/originals/icon-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${oext}`;
          const oup = await bucket.upload(origPath, obuf, { contentType: omt, cacheControl: '86400', upsert: false });
          if (!oup.error) {
            originalUrl = bucket.getPublicUrl(origPath)?.data?.publicUrl || null;
          }
        }
      }
    }

    // Explicitly persist custom icon URL on conversations row (never fake success!)
    const persistRes = await supabase
      .from('conversations')
      .update({ server_tag_icon_url: iconUrl, updated_at: new Date().toISOString() })
      .eq('id', groupId)
      .select('id, server_tag_icon_url')
      .single();

    if (persistRes.error) {
      await bucket.remove([objectPath]).catch(() => {});
      const missingCol = /server_tag_icon_url|schema cache|42703/i.test(
        String(persistRes.error.message || persistRes.error.code || '')
      );
      res.status(missingCol ? 503 : 500).json({
        error: missingCol
          ? 'Database Migration 048 is required to save custom Server Tag icons. Run supabase/migrations/048_server_tags_official_tags_expressions.sql in Supabase SQL Editor.'
          : persistRes.error.message || 'Failed to save custom Server Tag icon URL.',
        migrationRequired: missingCol,
      });
      return;
    }

    res.status(201).json({
      iconUrl: persistRes.data?.server_tag_icon_url || iconUrl,
      originalUrl,
    });
  });

  // Fetch server-scoped expressions for authorized members
  router.get('/:groupId/expressions', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (ctx.isBanned || (!ctx.member && !ctx.permissions.administrator)) {
      res.status(403).json({ error: 'Forbidden: you are not a member of this server.' });
      return;
    }
    const { data, error } = await supabase
      .from('community_expressions')
      .select('*')
      .eq('conversation_id', groupId)
      .order('created_at', { ascending: false })
      .limit(120);
    if (error) {
      if (isMissingMigration027Error(error)) {
        res.json({ expressions: [] });
        return;
      }
      res.status(400).json({ error: error.message });
      return;
    }
    const exprRows = (data ?? []) as any[];
    const signedExprMap = await resolveChatMediaAssetUrlsBatch(
      supabase,
      exprRows.flatMap((e) => [e.url, e.thumbnail_url])
    );

    res.json({
      expressions: exprRows.map((e: any) => {
        const rawUrl = String(e.url || '').trim();
        const rawThumb = typeof e.thumbnail_url === 'string' ? e.thumbnail_url.trim() : '';
        const resolvedUrl = rawUrl ? signedExprMap.get(rawUrl) || rawUrl : '';
        const resolvedThumb = rawThumb ? signedExprMap.get(rawThumb) || rawThumb : null;
        return {
          ...e,
          url: resolvedUrl,
          media_url: resolvedUrl,
          thumbnail_url: resolvedThumb,
          is_animated: Boolean(e.is_animated || /\.gif(\?|$)/i.test(resolvedUrl)),
        };
      }),
    });
  });

  // Server-enforced validation before using a server emoji or sticker in a DM or server
  router.post('/:groupId/validate-expression-use', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (ctx.isBanned || (!ctx.member && !ctx.permissions.administrator)) {
      res.status(403).json({ allowed: false, error: 'You are not an authorized member of this server.' });
      return;
    }

    const expressionId = typeof req.body?.expressionId === 'string' ? req.body.expressionId.trim() : '';
    const targetType = req.body?.targetType === 'dm' ? 'dm' : 'group';
    const targetGroupId = typeof req.body?.targetGroupId === 'string' ? req.body.targetGroupId.trim() : groupId;

    if (!expressionId) {
      res.status(400).json({ allowed: false, error: 'expressionId is required.' });
      return;
    }

    const { data: expr, error } = await supabase
      .from('community_expressions')
      .select('id, conversation_id, kind, name, url, is_animated, mime_type')
      .eq('id', expressionId)
      .eq('conversation_id', groupId)
      .maybeSingle();

    if (error || !expr) {
      res.status(404).json({ allowed: false, error: 'Server expression not found.' });
      return;
    }

    const isAnimated = Boolean(
      (expr as any).is_animated ||
      (expr as any).mime_type === 'image/gif' ||
      /\.gif(\?|$)/i.test(String(expr.url || ''))
    );

    // Same server usage is always allowed for authorized members
    if (targetType === 'group' && targetGroupId === groupId) {
      res.json({ allowed: true, expression: { ...expr, is_animated: isAnimated } });
      return;
    }

    // Cross-server / DM usage checks Shards entitlements strictly on backend
    const effective = await resolveUserEffectiveShardsTier(supabase, caller.id);
    const tier = effective.effectiveTier;
    const ent = getTierEntitlements(tier);

    if (expr.kind === 'emoji') {
      if (targetType === 'dm' && isAnimated) {
        res.status(403).json({
          allowed: false,
          code: 'ANIMATED_SERVER_EMOJI_BLOCKED_IN_DM',
          error: 'Animated server emojis cannot be used in Direct Messages.',
        });
        return;
      }
      if (!ent.customEmojiAnywhere) {
        res.status(403).json({
          allowed: false,
          code: 'SHARDS_REQUIRED_FOR_DM_EMOJI',
          error: 'Using static server emojis outside this server requires Basic or Shards plan.',
        });
        return;
      }
      res.json({ allowed: true, expression: { ...expr, is_animated: isAnimated } });
      return;
    }

    if (expr.kind === 'sticker') {
      if (targetType === 'dm' && tier !== 'shards') {
        res.status(403).json({
          allowed: false,
          code: 'SHARDS_PLAN_REQUIRED_FOR_DM_STICKER',
          error: 'Using server stickers in Direct Messages requires the Shards plan.',
        });
        return;
      }
      if (targetType === 'group' && tier !== 'shards') {
        res.status(403).json({
          allowed: false,
          code: 'SHARDS_PLAN_REQUIRED_FOR_CROSS_SERVER_STICKER',
          error: 'Using server stickers in another server requires the Shards plan.',
        });
        return;
      }
      res.json({ allowed: true, expression: { ...expr, is_animated: isAnimated } });
      return;
    }

    res.json({ allowed: true, expression: { ...expr, is_animated: isAnimated } });
  });

  // Security alerts log & resolution
  router.get('/:groupId/security-alerts', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_security && !ctx.permissions.manage_group_settings && !ctx.permissions.administrator) {
      res.status(403).json({ error: 'Forbidden: missing manage_security permission.' });
      return;
    }

    const { data, error } = await supabase
      .from('group_security_alerts')
      .select('*')
      .eq('conversation_id', groupId)
      .order('created_at', { ascending: false })
      .limit(80);

    if (error) {
      if (isMissingMigration041Error(error) || isMissingMigration009TableError(error)) {
        res.json({ alerts: [] });
        return;
      }
      res.status(400).json({ error: error.message });
      return;
    }

    res.json({ alerts: data ?? [] });
  });

  router.patch('/:groupId/security-alerts/:alertId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, alertId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_security && !ctx.permissions.manage_group_settings && !ctx.permissions.administrator) {
      res.status(403).json({ error: 'Forbidden: missing manage_security permission.' });
      return;
    }

    const status =
      req.body?.status === 'acknowledged' || req.body?.status === 'resolved' || req.body?.status === 'open'
        ? req.body.status
        : 'resolved';

    const { data, error } = await supabase
      .from('group_security_alerts')
      .update({
        status,
        resolved_by: status === 'open' ? null : caller.id,
        resolved_at: status === 'open' ? null : new Date().toISOString(),
      })
      .eq('id', alertId)
      .eq('conversation_id', groupId)
      .select('*')
      .single();

    if (error) {
      res.status(isMissingMigration041Error(error) ? 503 : 400).json({ error: error.message });
      return;
    }

    res.json({ alert: data });
  });

  // Rename an existing server emoji/sticker/icon without deleting or re-uploading its image
  router.patch('/:groupId/expressions/:exprId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, exprId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_community && !ctx.permissions.edit_group_info && !ctx.permissions.administrator) {
      res.status(403).json({ error: 'Forbidden: only authorized server administrators can rename emojis.' });
      return;
    }

    const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const cleanName = rawName.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32);
    if (cleanName.length < 2) {
      res.status(400).json({ error: 'Emoji name must be 2–32 letters, numbers, hyphens, or underscores.' });
      return;
    }

    const updateRes = await supabase
      .from('community_expressions')
      .update({ name: cleanName })
      .eq('id', exprId)
      .eq('conversation_id', groupId)
      .select('*')
      .single();

    if (updateRes.error || !updateRes.data) {
      const notFound = updateRes.error?.code === 'PGRST116';
      res.status(notFound ? 404 : 400).json({
        error: notFound ? 'Emoji not found in this server.' : updateRes.error?.message || 'Unable to rename emoji.',
      });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'expression_renamed',
      targetType: 'expression',
      targetId: String(updateRes.data.id),
      details: { name: cleanName },
    });

    res.json({
      expression: {
        ...updateRes.data,
        media_url: updateRes.data.url,
      },
    });
  });

  router.delete('/:groupId/expressions/:exprId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, exprId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_community && !ctx.permissions.edit_group_info && !ctx.permissions.administrator) {
      res.status(403).json({ error: 'Forbidden: missing manage_community permission.' });
      return;
    }

    const delRes = await supabase
      .from('community_expressions')
      .delete()
      .eq('id', exprId)
      .eq('conversation_id', groupId)
      .select('id, url, original_url, thumbnail_url')
      .maybeSingle();

    if (delRes.error) {
      res.status(400).json({ error: delRes.error.message || 'Unable to delete expression.' });
      return;
    }

    const deletedRow = delRes.data as {
      id?: string;
      url?: string | null;
      original_url?: string | null;
      thumbnail_url?: string | null;
    } | null;

    if (!deletedRow) {
      res.status(404).json({ error: 'Expression not found in this server.' });
      return;
    }

    // Safely remove orphaned files scoped strictly to this server's expression folder
    const marker = `/chat-media/group-expressions/${groupId}/`;
    const objectPaths = [deletedRow.url, deletedRow.original_url, deletedRow.thumbnail_url]
      .filter((u): u is string => typeof u === 'string' && u.includes(marker))
      .map((u) => {
        const clean = u.split('?')[0];
        const idx = clean.indexOf('/chat-media/');
        return idx >= 0 ? clean.slice(idx + '/chat-media/'.length) : '';
      })
      .filter((p) => p.startsWith(`group-expressions/${groupId}/`));

    if (objectPaths.length > 0 && supabase.storage?.from) {
      void supabase.storage
        .from('chat-media')
        .remove(Array.from(new Set(objectPaths)))
        .catch(() => {});
    }

    res.json({ deleted: true, id: String(deletedRow.id) });
  });

  // Legacy /commands route replaced by unified mountCommandsAndEconomyRoutes() below.

  // --------------------------------------------------------------------------
  // CHANNEL DETAILS, THREADS, CHANNEL NOTIFICATIONS & MEMBER PROFILE PANEL
  // --------------------------------------------------------------------------

  function buildAssignedRolesForMember(
    mem: Record<string, any>,
    roles: Array<Record<string, any>>,
    groupCreatedBy: string | null
  ): Array<Record<string, any>> {
    const isOwner = mem.user_id === groupCreatedBy || mem.role === 'owner';
    const memberRoleSlug = (isOwner ? 'owner' : String(mem.role || 'member')).toLowerCase();
    const additionalIds = new Set<string>(
      Array.isArray(mem.additional_role_ids) ? (mem.additional_role_ids as string[]) : []
    );
    const matched = roles.filter((r) => {
      const slug = String(r.slug ?? '').toLowerCase();
      if (isEveryoneRole(r as { slug?: string; name?: string })) return false;
      if (r.is_system && slug === memberRoleSlug) return true;
      if (mem.custom_role_id && String(r.id) === String(mem.custom_role_id)) return true;
      if (additionalIds.has(String(r.id))) return true;
      return false;
    });
    matched.sort((a, b) => Number(a.position ?? 99) - Number(b.position ?? 99));
    return matched;
  }

  function extractSafeUrlsFromText(text: string): Array<{ url: string; hostname: string }> {
    const out: Array<{ url: string; hostname: string }> = [];
    const seen = new Set<string>();
    const matches = text.match(/https?:\/\/[^\s<>()"']+/gi) ?? [];
    for (const raw of matches) {
      const cleaned = raw.replace(/[.,;:!?)\]]+$/, '');
      const safe = isSafeHttpUrl(cleaned);
      if (!safe || seen.has(safe)) continue;
      seen.add(safe);
      try {
        const parsed = new URL(safe);
        out.push({ url: safe, hostname: parsed.hostname.replace(/^www\./, '') });
      } catch {
        // skip invalid URL
      }
    }
    return out;
  }

  // Lazy-loaded Channel Details endpoint (overview + 6 functional tabs)
  router.get(
    '/:groupId/channels/:channelId/details',
    deps.authMiddleware,
    async (req: GroupsAuthenticatedRequest, res) => {
      const supabase = deps.resolveSupabaseAdmin();
      if (!supabase) {
        res.status(503).json({ error: 'Database service unavailable.' });
        return;
      }
      const caller = await resolveCallerProfile(req, supabase);
      if (!caller) {
        res.status(401).json({ error: 'Authenticated profile not found.' });
        return;
      }

      const { groupId, channelId } = req.params;
      const tab = String(req.query.tab ?? 'overview').toLowerCase();
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const limit = Math.max(1, Math.min(60, Number.parseInt(String(req.query.limit ?? '30'), 10) || 30));
      const offset = Math.max(0, Number.parseInt(String(req.query.offset ?? '0'), 10) || 0);

      const ctx = await getGroupContext(supabase, groupId, caller.id);
      if (!ctx.group || !ctx.member || ctx.isBanned) {
        res.status(403).json({ error: 'You do not have access to this group.' });
        return;
      }

      const { data: channel } = await supabase
        .from('group_channels')
        .select('*')
        .eq('id', channelId)
        .eq('conversation_id', groupId)
        .maybeSingle();

      if (!channel) {
        res.status(404).json({ error: 'Channel not found.' });
        return;
      }

      // Enforce private channel access
      const allowedRoles = Array.isArray(channel.allowed_roles) ? (channel.allowed_roles as string[]) : [];
      const canBypassPrivate =
        ctx.member.role === 'owner' ||
        ctx.member.role === 'admin' ||
        Boolean(ctx.permissions.administrator) ||
        Boolean(ctx.permissions.manage_channels);
      if (channel.is_private && !canBypassPrivate && !allowedRoles.includes(String(ctx.member.role))) {
        res.status(403).json({ error: 'You do not have permission to view this private channel.' });
        return;
      }

      try {
        if (tab === 'overview') {
          const [catRes, memCountRes, mediaCountRes, pinCountRes, fileCountRes, threadCountRes, prefRes] =
            await Promise.all([
              channel.category_id
                ? supabase.from('group_categories').select('*').eq('id', channel.category_id).maybeSingle()
                : Promise.resolve({ data: null, error: null }),
              supabase
                .from('conversation_members')
                .select('user_id', { count: 'exact', head: true })
                .eq('conversation_id', groupId),
              supabase
                .from('messages')
                .select('id', { count: 'exact', head: true })
                .eq('conversation_id', groupId)
                .eq('channel_id', channelId)
                .is('deleted_at', null)
                .in('message_type', ['image', 'video']),
              supabase
                .from('messages')
                .select('id', { count: 'exact', head: true })
                .eq('conversation_id', groupId)
                .eq('channel_id', channelId)
                .is('deleted_at', null)
                .not('pinned_at', 'is', null),
              supabase
                .from('messages')
                .select('id', { count: 'exact', head: true })
                .eq('conversation_id', groupId)
                .eq('channel_id', channelId)
                .is('deleted_at', null)
                .in('message_type', ['file', 'voice']),
              supabase
                .from('channel_threads')
                .select('id', { count: 'exact', head: true })
                .eq('conversation_id', groupId)
                .eq('channel_id', channelId),
              supabase
                .from('channel_notification_prefs')
                .select('notify_level')
                .eq('channel_id', channelId)
                .eq('user_id', caller.id)
                .maybeSingle(),
            ]);

          const fallbackNotify =
            ctx.member.notify_level === 'mentions' || ctx.member.notify_level === 'mute'
              ? ctx.member.notify_level
              : channel.notify_default === 'mentions'
              ? 'mentions'
              : channel.notify_default === 'none'
              ? 'mute'
              : 'all';

          res.json({
            tab: 'overview',
            overview: {
              channel,
              category: catRes.data ?? null,
              member_count: memCountRes.count ?? 0,
              my_notify_level: prefRes.error || !prefRes.data ? fallbackNotify : prefRes.data.notify_level,
              can_manage_channel: Boolean(ctx.member.role === 'owner' || ctx.permissions.manage_channels),
              can_pin_messages: Boolean(ctx.member.role === 'owner' || ctx.permissions.pin_messages || ctx.permissions.manage_messages),
              counts: {
                members: memCountRes.count ?? 0,
                media: mediaCountRes.count ?? 0,
                pins: pinCountRes.count ?? 0,
                threads: threadCountRes.error ? 0 : threadCountRes.count ?? 0,
                files: fileCountRes.count ?? 0,
              },
            },
            roles: ctx.roles,
            total: 1,
            hasMore: false,
          });
          return;
        }

        if (tab === 'members') {
          const { data: memRows, error: memErr } = await supabase
            .from('conversation_members')
            .select('*')
            .eq('conversation_id', groupId)
            .order('joined_at', { ascending: true });

          if (memErr) throw memErr;
          const allMembers = (memRows ?? []) as Array<Record<string, any>>;
          const profMap = await fetchProfilesMap(
            supabase,
            allMembers.map((m) => String(m.user_id))
          );

          const enriched = allMembers
            .map((m) => {
              const profile = profMap.get(String(m.user_id));
              const isOwner = m.user_id === ctx.group?.created_by || m.role === 'owner';
              const role = (isOwner ? 'owner' : String(m.role || 'member')) as GroupRole;
              const assignedRoles = buildAssignedRolesForMember(m, ctx.roles, ctx.group?.created_by ?? null);
              return {
                user_id: String(m.user_id),
                role,
                nickname: typeof m.nickname === 'string' ? m.nickname : null,
                is_verified: Boolean(m.is_verified),
                is_restricted: Boolean(m.is_restricted),
                verified_at: m.verified_at ?? null,
                custom_role_id: m.custom_role_id ?? null,
                additional_role_ids: Array.isArray(m.additional_role_ids) ? m.additional_role_ids : [],
                joined_at: String(m.joined_at),
                muted_until: m.muted_until ?? null,
                muted_reason: m.muted_reason ?? null,
                profile,
                assigned_roles: assignedRoles,
              };
            })
            .filter((item) => {
              if (!q) return true;
              const p = item.profile as Record<string, any> | undefined;
              const hay = `${p?.display_name || ''} ${p?.username || ''} ${p?.flick_id || ''} ${item.nickname || ''} ${item.role}`.toLowerCase();
              return hay.includes(q);
            })
            .sort((a, b) => {
              const authDiff =
                computeEffectiveAuthorityScore(b, ctx.roles as any[]) -
                computeEffectiveAuthorityScore(a, ctx.roles as any[]);
              if (authDiff !== 0) return authDiff;
              const nameA = String((a.profile as Record<string, any> | undefined)?.display_name || '');
              const nameB = String((b.profile as Record<string, any> | undefined)?.display_name || '');
              return nameA.localeCompare(nameB);
            });

          const slice = enriched.slice(offset, offset + limit);
          res.json({
            tab: 'members',
            members: slice,
            roles: ctx.roles,
            total: enriched.length,
            hasMore: offset + slice.length < enriched.length,
          });
          return;
        }

        if (tab === 'media') {
          const { data: rows, error, count } = await supabase
            .from('messages')
            .select('*', { count: 'exact' })
            .eq('conversation_id', groupId)
            .eq('channel_id', channelId)
            .is('deleted_at', null)
            .in('message_type', ['image', 'video'])
            .order('created_at', { ascending: false })
            .range(offset, offset + limit - 1);

          if (error) throw error;
          const items = (rows ?? []) as Array<Record<string, any>>;
          const profMap = await fetchProfilesMap(supabase, items.map((m) => String(m.sender_id)));
          const filtered = items
            .map((m): Record<string, any> => ({ ...m, sender: profMap.get(String(m.sender_id)) }))
            .filter((m) => !q || `${m.attachment_name || ''} ${m.content || ''}`.toLowerCase().includes(q));

          res.json({
            tab: 'media',
            media: filtered,
            total: count ?? filtered.length,
            hasMore: offset + items.length < (count ?? 0),
          });
          return;
        }

        if (tab === 'pins') {
          const { data: rows, error, count } = await supabase
            .from('messages')
            .select('*', { count: 'exact' })
            .eq('conversation_id', groupId)
            .eq('channel_id', channelId)
            .is('deleted_at', null)
            .not('pinned_at', 'is', null)
            .order('pinned_at', { ascending: false })
            .range(offset, offset + limit - 1);

          if (error) throw error;
          const items = (rows ?? []) as Array<Record<string, any>>;
          const profMap = await fetchProfilesMap(supabase, items.map((m) => String(m.sender_id)));
          const filtered = items
            .map((m): Record<string, any> => ({ ...m, sender: profMap.get(String(m.sender_id)) }))
            .filter((m) => !q || `${m.content || ''} ${(m.sender as Record<string, any> | undefined)?.display_name || ''}`.toLowerCase().includes(q));

          res.json({
            tab: 'pins',
            pins: filtered,
            total: count ?? filtered.length,
            hasMore: offset + items.length < (count ?? 0),
          });
          return;
        }

        if (tab === 'threads') {
          const [explicitRes, repliesRes] = await Promise.all([
            supabase
              .from('channel_threads')
              .select('*')
              .eq('conversation_id', groupId)
              .eq('channel_id', channelId)
              .order('last_message_at', { ascending: false })
              .limit(60),
            supabase
              .from('messages')
              .select('id, sender_id, reply_to_id, content, created_at')
              .eq('conversation_id', groupId)
              .eq('channel_id', channelId)
              .is('deleted_at', null)
              .not('reply_to_id', 'is', null)
              .order('created_at', { ascending: false })
              .limit(200),
          ]);

          const explicitRows = explicitRes.error ? [] : ((explicitRes.data ?? []) as Array<Record<string, any>>);
          const replyRows = repliesRes.error ? [] : ((repliesRes.data ?? []) as Array<Record<string, any>>);
          const starterMsgIds = Array.from(
            new Set(
              replyRows
                .map((r) => String(r.reply_to_id))
                .filter((id) => !explicitRows.some((t) => t.starter_message_id === id))
            )
          );

          const starterMap = new Map<string, Record<string, any>>();
          if (starterMsgIds.length > 0) {
            const { data: starters } = await supabase
              .from('messages')
              .select('id, sender_id, content, created_at')
              .in('id', starterMsgIds.slice(0, 40));
            for (const s of (starters ?? []) as Array<Record<string, any>>) {
              starterMap.set(String(s.id), s);
            }
          }

          const derivedGroups = new Map<string, { count: number; lastAt: string }>();
          for (const r of replyRows) {
            const pid = String(r.reply_to_id);
            if (explicitRows.some((t) => t.starter_message_id === pid)) continue;
            const cur = derivedGroups.get(pid);
            const ts = String(r.created_at);
            if (!cur) derivedGroups.set(pid, { count: 1, lastAt: ts });
            else {
              cur.count += 1;
              if (ts > cur.lastAt) cur.lastAt = ts;
            }
          }

          const creatorIds = [
            ...explicitRows.map((t) => String(t.created_by ?? '')),
            ...Array.from(starterMap.values()).map((s) => String(s.sender_id ?? '')),
          ];
          const profMap = await fetchProfilesMap(supabase, creatorIds);

          const combined = [
            ...explicitRows.map((t) => ({
              id: String(t.id),
              conversation_id: groupId,
              channel_id: channelId,
              starter_message_id: t.starter_message_id ?? null,
              title: String(t.title),
              reply_count: Number(t.reply_count ?? 0),
              last_message_at: String(t.last_message_at ?? t.created_at),
              created_at: String(t.created_at),
              created_by: t.created_by ?? null,
              creator: t.created_by ? profMap.get(String(t.created_by)) : undefined,
              is_derived: false,
            })),
            ...Array.from(derivedGroups.entries()).map(([starterId, agg]) => {
              const s = starterMap.get(starterId);
              const preview = String(s?.content ?? 'Message thread').trim().slice(0, 80) || 'Message thread';
              return {
                id: `reply-${starterId}`,
                conversation_id: groupId,
                channel_id: channelId,
                starter_message_id: starterId,
                title: preview,
                reply_count: agg.count,
                last_message_at: agg.lastAt,
                created_at: String(s?.created_at ?? agg.lastAt),
                created_by: s?.sender_id ? String(s.sender_id) : null,
                creator: s?.sender_id ? profMap.get(String(s.sender_id)) : undefined,
                is_derived: true,
              };
            }),
          ]
            .filter((t) => !q || t.title.toLowerCase().includes(q))
            .sort((a, b) => (b.last_message_at > a.last_message_at ? 1 : -1));

          const slice = combined.slice(offset, offset + limit);
          res.json({
            tab: 'threads',
            threads: slice,
            total: combined.length,
            hasMore: offset + slice.length < combined.length,
          });
          return;
        }

        if (tab === 'links') {
          const { data: rows, error } = await supabase
            .from('messages')
            .select('id, sender_id, content, created_at')
            .eq('conversation_id', groupId)
            .eq('channel_id', channelId)
            .is('deleted_at', null)
            .ilike('content', '%http%')
            .order('created_at', { ascending: false })
            .limit(200);

          if (error) throw error;
          const items = (rows ?? []) as Array<Record<string, any>>;
          const profMap = await fetchProfilesMap(supabase, items.map((m) => String(m.sender_id)));

          const links: Array<Record<string, any>> = [];
          for (const msg of items) {
            const urls = extractSafeUrlsFromText(String(msg.content ?? ''));
            for (const entry of urls) {
              const ctxText = String(msg.content ?? '').replace(entry.url, '').trim().slice(0, 140);
              if (q && !`${entry.url} ${entry.hostname} ${ctxText}`.toLowerCase().includes(q)) continue;
              links.push({
                id: `${msg.id}:${entry.url}`,
                message_id: String(msg.id),
                url: entry.url,
                hostname: entry.hostname,
                context: ctxText,
                created_at: String(msg.created_at),
                sender: profMap.get(String(msg.sender_id)),
              });
            }
          }

          const slice = links.slice(offset, offset + limit);
          res.json({
            tab: 'links',
            links: slice,
            total: links.length,
            hasMore: offset + slice.length < links.length,
          });
          return;
        }

        if (tab === 'files') {
          const { data: rows, error, count } = await supabase
            .from('messages')
            .select('*', { count: 'exact' })
            .eq('conversation_id', groupId)
            .eq('channel_id', channelId)
            .is('deleted_at', null)
            .in('message_type', ['file', 'voice'])
            .order('created_at', { ascending: false })
            .range(offset, offset + limit - 1);

          if (error) throw error;
          const items = (rows ?? []) as Array<Record<string, any>>;
          const profMap = await fetchProfilesMap(supabase, items.map((m) => String(m.sender_id)));
          const filtered = items
            .map((m): Record<string, any> => ({ ...m, sender: profMap.get(String(m.sender_id)) }))
            .filter((m) => !q || `${m.attachment_name || ''} ${m.attachment_mime || ''}`.toLowerCase().includes(q));

          res.json({
            tab: 'files',
            files: filtered,
            total: count ?? filtered.length,
            hasMore: offset + items.length < (count ?? 0),
          });
          return;
        }

        res.status(400).json({ error: 'Invalid channel details tab.' });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Failed to load channel details.',
        });
      }
    }
  );

  // Per-user channel notification preference
  router.put(
    '/:groupId/channels/:channelId/notifications',
    deps.authMiddleware,
    async (req: GroupsAuthenticatedRequest, res) => {
      const supabase = deps.resolveSupabaseAdmin();
      if (!supabase) {
        res.status(503).json({ error: 'Database service unavailable.' });
        return;
      }
      const caller = await resolveCallerProfile(req, supabase);
      if (!caller) {
        res.status(401).json({ error: 'Authenticated profile not found.' });
        return;
      }

      const { groupId, channelId } = req.params;
      const ctx = await getGroupContext(supabase, groupId, caller.id);
      if (!ctx.group || !ctx.member || ctx.isBanned) {
        res.status(403).json({ error: 'You are not a member of this group.' });
        return;
      }

      const rawAction = String(req.body?.action ?? '');
      const rawLevel = String(req.body?.notify_level ?? '');
      if (
        rawAction !== 'unmute' &&
        rawLevel !== 'all' &&
        rawLevel !== 'mentions' &&
        rawLevel !== 'nothing' &&
        rawLevel !== 'mute'
      ) {
        res.status(400).json({ error: 'notify_level must be all, mentions, nothing, or mute.' });
        return;
      }

      const { data: channel } = await supabase
        .from('group_channels')
        .select('id')
        .eq('id', channelId)
        .eq('conversation_id', groupId)
        .maybeSingle();
      if (!channel) {
        res.status(404).json({ error: 'Channel not found.' });
        return;
      }

      const { data: existingPref } = await supabase
        .from('channel_notification_prefs')
        .select('notify_level, previous_notify_level')
        .eq('channel_id', channelId)
        .eq('user_id', caller.id)
        .maybeSingle();

      let nextLevel = rawLevel;
      let prevLevelToSave: string | null = null;
      if (rawAction === 'unmute') {
        const storedPrev = existingPref?.previous_notify_level;
        nextLevel =
          typeof storedPrev === 'string' && ['all', 'mentions', 'nothing'].includes(storedPrev)
            ? storedPrev
            : 'all';
        prevLevelToSave = null;
      } else if (rawLevel === 'mute') {
        const cur = existingPref?.notify_level;
        prevLevelToSave =
          typeof cur === 'string' && cur !== 'mute' ? cur : existingPref?.previous_notify_level ?? 'all';
      }

      let { error } = await supabase.from('channel_notification_prefs').upsert(
        {
          channel_id: channelId,
          user_id: caller.id,
          notify_level: nextLevel,
          previous_notify_level: prevLevelToSave,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'channel_id,user_id' }
      );

      if (error && (isMissingMigration041Error(error) || String(error.code) === '23514')) {
        const retryLevel = nextLevel === 'nothing' ? 'mute' : nextLevel;
        const retry = await supabase.from('channel_notification_prefs').upsert(
          {
            channel_id: channelId,
            user_id: caller.id,
            notify_level: retryLevel,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'channel_id,user_id' }
        );
        error = retry.error;
      }

      if (error) {
        // Fallback: save group-level notification preference if Migration 040 is not yet applied
        if (isMissingMigration009TableError(error)) {
          await supabase
            .from('conversation_members')
            .update({ notify_level: nextLevel === 'nothing' ? 'mute' : nextLevel, muted: nextLevel === 'mute' })
            .eq('conversation_id', groupId)
            .eq('user_id', caller.id);
          res.json({ notify_level: nextLevel, scope: 'group_fallback' });
          return;
        }
        res.status(400).json({ error: error.message });
        return;
      }

      res.json({ notify_level: nextLevel, scope: 'channel' });
    }
  );

  // Create a thread inside a group channel
  router.post(
    '/:groupId/channels/:channelId/threads',
    deps.authMiddleware,
    async (req: GroupsAuthenticatedRequest, res) => {
      const supabase = deps.resolveSupabaseAdmin();
      if (!supabase) {
        res.status(503).json({ error: 'Database service unavailable.' });
        return;
      }
      const caller = await resolveCallerProfile(req, supabase);
      if (!caller) {
        res.status(401).json({ error: 'Authenticated profile not found.' });
        return;
      }

      const { groupId, channelId } = req.params;
      const ctx = await getGroupContext(supabase, groupId, caller.id);
      if (!ctx.group || !ctx.member || ctx.isBanned) {
        res.status(403).json({ error: 'You are not a member of this group.' });
        return;
      }

      const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 100) : '';
      const starterMessageId =
        typeof req.body?.starterMessageId === 'string' && req.body.starterMessageId.trim()
          ? req.body.starterMessageId.trim()
          : null;
      if (!title) {
        res.status(400).json({ error: 'Thread title is required.' });
        return;
      }

      const { data: channel } = await supabase
        .from('group_channels')
        .select('id, is_readonly, is_private, allowed_roles')
        .eq('id', channelId)
        .eq('conversation_id', groupId)
        .maybeSingle();
      if (!channel) {
        res.status(404).json({ error: 'Channel not found.' });
        return;
      }
      const allowedRoles = Array.isArray(channel.allowed_roles) ? (channel.allowed_roles as string[]) : [];
      const canBypass =
        ctx.member.role === 'owner' ||
        ctx.member.role === 'admin' ||
        Boolean(ctx.permissions.administrator) ||
        Boolean(ctx.permissions.manage_channels);
      if (channel.is_private && !canBypass && !allowedRoles.includes(String(ctx.member.role))) {
        res.status(403).json({ error: 'You do not have permission to access this channel.' });
        return;
      }
      if (
        channel.is_readonly &&
        !canBypass &&
        !ctx.permissions.manage_announcements &&
        ctx.member.role !== 'moderator'
      ) {
        res.status(403).json({ error: 'Only authorized staff can create threads in this read-only channel.' });
        return;
      }

      let resolvedStarterId = starterMessageId;
      if (!resolvedStarterId) {
        const msgRes = await supabase
          .from('messages')
          .insert({
            conversation_id: groupId,
            channel_id: channelId,
            sender_id: caller.id,
            content: `Thread: ${title}`,
            message_type: 'text',
          })
          .select('id')
          .single();
        if (msgRes.error) {
          res.status(400).json({ error: msgRes.error.message });
          return;
        }
        resolvedStarterId = String(msgRes.data.id);
      }

      const insertRes = await supabase
        .from('channel_threads')
        .insert({
          conversation_id: groupId,
          channel_id: channelId,
          starter_message_id: resolvedStarterId,
          created_by: caller.id,
          title,
          reply_count: 0,
          last_message_at: new Date().toISOString(),
        })
        .select('*')
        .single();

      if (insertRes.error) {
        if (isMissingMigration009TableError(insertRes.error)) {
          res.status(503).json({
            error: 'Apply supabase/migrations/040_channel_details_member_management.sql to create dedicated threads.',
          });
          return;
        }
        res.status(400).json({ error: insertRes.error.message });
        return;
      }

      await recordAudit(supabase, {
        conversationId: groupId,
        actorId: caller.id,
        action: 'thread_created',
        targetType: 'channel',
        targetId: channelId,
        details: { threadId: insertRes.data.id, title },
      });

      res.status(201).json({
        thread: {
          ...insertRes.data,
          creator: {
            id: caller.id,
            display_name: caller.display_name,
            username: caller.username ?? null,
            avatar_url: caller.avatar_url ?? null,
          },
        },
      });
    }
  );

  // Rich Member Profile Panel endpoint (safe fields only, mutual groups, friendship status, caller permissions)
  router.get(
    '/:groupId/members/:userId/profile',
    deps.authMiddleware,
    async (req: GroupsAuthenticatedRequest, res) => {
      const supabase = deps.resolveSupabaseAdmin();
      if (!supabase) {
        res.status(503).json({ error: 'Database service unavailable.' });
        return;
      }
      const caller = await resolveCallerProfile(req, supabase);
      if (!caller) {
        res.status(401).json({ error: 'Authenticated profile not found.' });
        return;
      }

      const { groupId, userId } = req.params;
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
        res.status(400).json({ error: 'Invalid member ID.' });
        return;
      }
      const ctx = await getGroupContext(supabase, groupId, caller.id);
      if (!ctx.group || !ctx.member || ctx.isBanned) {
        res.status(403).json({ error: 'You are not a member of this group.' });
        return;
      }

      const { data: targetMem } = await supabase
        .from('conversation_members')
        .select('*')
        .eq('conversation_id', groupId)
        .eq('user_id', userId)
        .maybeSingle();

      if (!targetMem) {
        res.status(404).json({ error: 'Member not found in this group.' });
        return;
      }

      try {
        const [profMap, myConvsRes, targetConvsRes, frRes] = await Promise.all([
          fetchProfilesMap(supabase, [userId]),
          supabase.from('conversation_members').select('conversation_id').eq('user_id', caller.id),
          supabase.from('conversation_members').select('conversation_id').eq('user_id', userId),
          userId === caller.id
            ? Promise.resolve({ data: null, error: null })
            : supabase
                .from('friendships')
                .select('id, requester_id, addressee_id, status')
                .or(
                  `and(requester_id.eq.${caller.id},addressee_id.eq.${userId}),and(requester_id.eq.${userId},addressee_id.eq.${caller.id})`
                )
                .maybeSingle(),
        ]);

        const myConvSet = new Set(
          ((myConvsRes.data ?? []) as Array<{ conversation_id: string }>).map((r) => r.conversation_id)
        );
        const mutualIds = ((targetConvsRes.data ?? []) as Array<{ conversation_id: string }>)
          .map((r) => r.conversation_id)
          .filter((cid) => myConvSet.has(cid));

        let mutualGroups: Array<{ id: string; name: string; icon_url: string | null; member_count: number }> = [];
        if (mutualIds.length > 0) {
          const { data: mConvs } = await supabase
            .from('conversations')
            .select('id, name, icon_url')
            .eq('type', 'group')
            .in('id', mutualIds.slice(0, 12));
          const groupIds = ((mConvs ?? []) as Array<{ id: string }>).map((g) => g.id);
          const countMap = new Map<string, number>();
          if (groupIds.length > 0) {
            const { data: cRows } = await supabase
              .from('conversation_members')
              .select('conversation_id')
              .in('conversation_id', groupIds);
            for (const row of (cRows ?? []) as Array<{ conversation_id: string }>) {
              countMap.set(row.conversation_id, (countMap.get(row.conversation_id) ?? 0) + 1);
            }
          }
          mutualGroups = ((mConvs ?? []) as Array<{ id: string; name: string | null; icon_url: string | null }>).map(
            (g) => ({
              id: g.id,
              name: g.name || 'Community',
              icon_url: g.icon_url,
              member_count: countMap.get(g.id) ?? 0,
            })
          );
        }

        let friendshipStatus: 'none' | 'pending_outgoing' | 'pending_incoming' | 'accepted' | 'blocked' = 'none';
        let friendshipId: string | null = null;
        if (frRes.data) {
          const fr = frRes.data as { id: string; requester_id: string; status: string };
          friendshipId = fr.id;
          if (fr.status === 'accepted') friendshipStatus = 'accepted';
          else if (fr.status === 'blocked') friendshipStatus = 'blocked';
          else if (fr.status === 'pending') {
            friendshipStatus = fr.requester_id === caller.id ? 'pending_outgoing' : 'pending_incoming';
          }
        }

        const callerRole = ctx.member.role as GroupRole;
        const targetRole = (userId === ctx.group.created_by ? 'owner' : targetMem.role) as GroupRole;
        const callerRank = computeEffectiveAuthorityScore(
          {
            role: callerRole,
            custom_role_id: ctx.member.custom_role_id ?? null,
            additional_role_ids: Array.isArray(ctx.member.additional_role_ids) ? ctx.member.additional_role_ids : [],
          },
          ctx.roles as any[]
        );
        const targetRank = computeEffectiveAuthorityScore(
          {
            role: targetRole,
            custom_role_id: targetMem.custom_role_id ?? null,
            additional_role_ids: Array.isArray(targetMem.additional_role_ids) ? targetMem.additional_role_ids : [],
          },
          ctx.roles as any[]
        );
        const isSelf = userId === caller.id;
        const outranks = callerRole === 'owner' || callerRank > targetRank;

        const assignedRoles = buildAssignedRolesForMember(
          targetMem,
          ctx.roles,
          ctx.group.created_by ?? null
        );

        res.json({
          member: {
            user_id: userId,
            role: targetRole,
            nickname: typeof targetMem.nickname === 'string' ? targetMem.nickname : null,
            is_verified: Boolean(targetMem.is_verified),
            is_restricted: Boolean(targetMem.is_restricted),
            verified_at: targetMem.verified_at ?? null,
            custom_role_id: targetMem.custom_role_id ?? null,
            additional_role_ids: Array.isArray(targetMem.additional_role_ids) ? targetMem.additional_role_ids : [],
            joined_at: String(targetMem.joined_at),
            muted_until: targetMem.muted_until ?? null,
            muted_reason: targetMem.muted_reason ?? null,
            profile: profMap.get(userId),
            assigned_roles: assignedRoles,
          },
          mutualGroups,
          friendshipStatus,
          friendshipId,
          availableRoles: ctx.roles,
          permissions: {
            canManage:
              !isSelf &&
              targetRole !== 'owner' &&
              outranks &&
              Boolean(
                callerRole === 'owner' ||
                  ctx.permissions.administrator ||
                  ctx.permissions.manage_members ||
                  ctx.permissions.manage_roles ||
                  ctx.permissions.kick_members ||
                  ctx.permissions.ban_members ||
                  ctx.permissions.mute_members ||
                  ctx.permissions.change_nicknames
              ),
            canChangeNickname:
              (isSelf && Boolean(callerRole === 'owner' || ctx.permissions.administrator || ctx.permissions.change_nicknames || ctx.permissions.manage_members)) ||
              (!isSelf && outranks && Boolean(callerRole === 'owner' || ctx.permissions.administrator || ctx.permissions.change_nicknames || ctx.permissions.manage_members)),
            canManageRoles:
              !isSelf &&
              targetRole !== 'owner' &&
              outranks &&
              Boolean(callerRole === 'owner' || ctx.permissions.administrator || ctx.permissions.manage_roles),
            canVerify:
              !isSelf &&
              targetRole !== 'owner' &&
              outranks &&
              Boolean(callerRole === 'owner' || ctx.permissions.administrator || ctx.permissions.manage_members),
            canTimeout:
              !isSelf &&
              targetRole !== 'owner' &&
              outranks &&
              Boolean(callerRole === 'owner' || ctx.permissions.administrator || ctx.permissions.mute_members),
            canKick:
              !isSelf &&
              targetRole !== 'owner' &&
              outranks &&
              Boolean(callerRole === 'owner' || ctx.permissions.administrator || ctx.permissions.kick_members),
            canBan:
              !isSelf &&
              targetRole !== 'owner' &&
              outranks &&
              Boolean(callerRole === 'owner' || ctx.permissions.administrator || ctx.permissions.ban_members),
            canTransferOwnership: !isSelf && callerRole === 'owner',
            callerRank,
            targetRank,
            callerRole,
          },
        });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Failed to load member profile.',
        });
      }
    }
  );

  // Discord-style Community Activation Endpoint (never duplicates existing channels)
  router.post('/:groupId/community/activate', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const { groupId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group) {
      res.status(404).json({ error: 'Server not found.' });
      return;
    }
    if (
      ctx.group.created_by !== caller.id &&
      !ctx.permissions.manage_community &&
      !ctx.permissions.administrator
    ) {
      res.status(403).json({ error: 'Forbidden: only the server owner or community managers can configure Community.' });
      return;
    }

    const disable = Boolean(req.body?.disable);
    if (disable) {
      const offRes = await supabase
        .from('conversations')
        .update({ community_enabled: false, updated_at: new Date().toISOString() })
        .eq('id', groupId)
        .select('*')
        .single();
      if (offRes.error) {
        res.status(400).json({ error: offRes.error.message });
        return;
      }
      await recordAudit(supabase, {
        conversationId: groupId,
        actorId: caller.id,
        action: 'community_disabled',
        targetType: 'group',
        targetId: groupId,
        details: {},
      });
      res.json({ ok: true, group: offRes.data, createdChannels: [] });
      return;
    }

    const createMissing = Boolean(req.body?.createMissingChannels);
    const welcomeMessage =
      typeof req.body?.welcomeMessage === 'string'
        ? req.body.welcomeMessage.trim().slice(0, 500)
        : undefined;
    const memberRules =
      typeof req.body?.memberRules === 'string'
        ? req.body.memberRules.trim().slice(0, 2000)
        : undefined;
    const verificationLevel =
      typeof req.body?.verificationLevel === 'string' &&
      ['none', 'low', 'medium', 'high', 'highest'].includes(req.body.verificationLevel)
        ? req.body.verificationLevel
        : undefined;

    let rulesChannelId =
      typeof req.body?.rulesChannelId === 'string' && req.body.rulesChannelId.trim()
        ? req.body.rulesChannelId.trim()
        : null;
    let announcementsChannelId =
      typeof req.body?.announcementsChannelId === 'string' && req.body.announcementsChannelId.trim()
        ? req.body.announcementsChannelId.trim()
        : null;

    const existingChsRes = await supabase
      .from('group_channels')
      .select('id, name, slug, channel_type, position, category_id')
      .eq('conversation_id', groupId)
      .order('position', { ascending: true });
    const existingChs = (existingChsRes.data ?? []) as any[];
    const existingIds = new Set(existingChs.map((c) => String(c.id)));
    const createdChannels: any[] = [];

    if (rulesChannelId && !existingIds.has(rulesChannelId)) rulesChannelId = null;
    if (announcementsChannelId && !existingIds.has(announcementsChannelId)) announcementsChannelId = null;

    if (!rulesChannelId) {
      const existingRules = existingChs.find((c) =>
        /^(rules|guidelines)$/i.test(String(c.slug || c.name || ''))
      );
      if (existingRules) rulesChannelId = String(existingRules.id);
    }
    if (!announcementsChannelId) {
      const existingAnn = existingChs.find(
        (c) =>
          c.channel_type === 'announcement' ||
          /^announcements?$/i.test(String(c.slug || c.name || ''))
      );
      if (existingAnn) announcementsChannelId = String(existingAnn.id);
    }

    if (createMissing) {
      const catRes = await supabase
        .from('group_categories')
        .select('id, name')
        .eq('conversation_id', groupId)
        .order('position', { ascending: true })
        .limit(5);
      const infoCatId =
        (catRes.data ?? []).find((c: any) => /info|general/i.test(String(c.name || '')))?.id ??
        (catRes.data ?? [])[0]?.id ??
        null;

      if (!rulesChannelId) {
        const ins = await supabase
          .from('group_channels')
          .upsert(
            {
              conversation_id: groupId,
              name: 'rules',
              slug: 'rules',
              description: 'Community guidelines and expectations',
              channel_type: 'announcement',
              position: 0,
              is_private: false,
              is_readonly: true,
              allowed_roles: ['owner', 'admin', 'moderator', 'staff', 'member'],
              ...(infoCatId ? { category_id: infoCatId } : {}),
            },
            { onConflict: 'conversation_id,slug' }
          )
          .select('*')
          .single();
        if (!ins.error && ins.data) {
          rulesChannelId = String((ins.data as any).id);
          createdChannels.push(ins.data);
        }
      }

      if (!announcementsChannelId) {
        const ins = await supabase
          .from('group_channels')
          .upsert(
            {
              conversation_id: groupId,
              name: 'announcements',
              slug: 'announcements',
              description: 'Official community updates and news',
              channel_type: 'announcement',
              position: 1,
              is_private: false,
              is_readonly: true,
              allowed_roles: ['owner', 'admin', 'moderator', 'staff', 'member'],
              ...(infoCatId ? { category_id: infoCatId } : {}),
            },
            { onConflict: 'conversation_id,slug' }
          )
          .select('*')
          .single();
        if (!ins.error && ins.data) {
          announcementsChannelId = String((ins.data as any).id);
          createdChannels.push(ins.data);
        }
      }
    }

    if (!rulesChannelId || !announcementsChannelId) {
      res.status(400).json({
        error: 'Select both a Rules channel and an Announcements channel (or choose to create missing channels).',
        missing: {
          rules: !rulesChannelId,
          announcements: !announcementsChannelId,
        },
      });
      return;
    }

    // Ensure rules & announcements channels are read-only for regular members
    await supabase
      .from('group_channels')
      .update({ is_readonly: true, channel_type: 'announcement' })
      .in('id', Array.from(new Set([rulesChannelId, announcementsChannelId])))
      .eq('conversation_id', groupId);

    const nowIso = new Date().toISOString();
    const updatePayload: Record<string, unknown> = {
      community_enabled: true,
      rules_channel_id: rulesChannelId,
      announcements_channel_id: announcementsChannelId,
      community_activated_at: nowIso,
      updated_at: nowIso,
    };
    if (welcomeMessage !== undefined) updatePayload.welcome_message = welcomeMessage;
    if (memberRules !== undefined) updatePayload.member_rules = memberRules;
    if (verificationLevel) updatePayload.security_verification_level = verificationLevel;

    let updRes = await supabase
      .from('conversations')
      .update(updatePayload)
      .eq('id', groupId)
      .select('*')
      .single();

    if (
      updRes.error &&
      /rules_channel_id|announcements_channel_id|community_activated_at|schema cache/i.test(
        String(updRes.error.message || '')
      )
    ) {
      delete updatePayload.rules_channel_id;
      delete updatePayload.announcements_channel_id;
      delete updatePayload.community_activated_at;
      updRes = await supabase
        .from('conversations')
        .update(updatePayload)
        .eq('id', groupId)
        .select('*')
        .single();
    }

    if (updRes.error) {
      res.status(400).json({ error: updRes.error.message || 'Failed to activate Community.' });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'community_activated',
      targetType: 'group',
      targetId: groupId,
      details: {
        rulesChannelId,
        announcementsChannelId,
        createdChannelsCount: createdChannels.length,
      },
    });

    res.json({
      ok: true,
      group: updRes.data,
      rulesChannelId,
      announcementsChannelId,
      createdChannels,
    });
  });

  // Register complete Server Templates endpoints
  registerServerTemplateRoutes(router, {
    authMiddleware: deps.authMiddleware,
    resolveSupabaseAdmin: deps.resolveSupabaseAdmin,
    resolveCallerProfile,
    getGroupContext,
    recordAudit,
  });

  // Register unified slash command system (/ban, /kick, /help, /announce, /poll)
  // and separate server economy system (?balance .. ?gamble)
  mountCommandsAndEconomyRoutes({
    router,
    authMiddleware: deps.authMiddleware,
    resolveSupabaseAdmin: deps.resolveSupabaseAdmin,
    resolveCallerProfile: async (req, supabase) =>
      resolveCallerProfile(req as GroupsAuthenticatedRequest, supabase),
    getGroupContext: async (supabase, groupId, userId) => {
      const ctx = await getGroupContext(supabase, groupId, userId);
      return {
        group: (ctx.group as Record<string, any> | null) ?? null,
        member: (ctx.member as Record<string, any> | null) ?? null,
        roles: (ctx.roles as Array<Record<string, any>>) ?? [],
        permissions: ctx.permissions as unknown as Record<string, boolean>,
        isBanned: Boolean(ctx.isBanned),
      };
    },
    recordAudit: async (supabase, entry) => {
      await recordAudit(supabase, {
        conversationId: entry.conversationId,
        actorId: entry.actorId,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId,
        details: entry.details,
      });
    },
    fetchProfilesMap: async (supabase, ids) =>
      (await fetchProfilesMap(supabase, ids)) as unknown as Map<string, Record<string, any>>,
  });

  return router;
}
