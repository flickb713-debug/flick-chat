import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  CoinCenterStatePayload,
  CoinLeaderboardEntry,
  CoinLeaderboardPayload,
  CoinTransactionRecord,
  DailyTaskCompletionRecord,
  DailyTaskRecord,
  ChatStreakCalendarDay,
  ChatStreakState,
  UnityRewardedAdsStatus,
} from '../src/types/flick.ts';
import {
  evaluateDailyLoginStatus,
  INITIAL_STARTER_COINS as SHARED_INITIAL_STARTER_COINS,
} from '../src/lib/dailyLoginReward.ts';
import { loadPlatformOwnerSettings } from './ownerExtensionRouter.ts';

export interface CoinsVerifiedUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
  role?: string | null;
}

export interface CoinsAuthenticatedRequest extends Request {
  firebaseUser?: CoinsVerifiedUser;
}

export const KARACHI_TIMEZONE = 'Asia/Karachi';
export const DAILY_TASK_REWARD_COINS = 250;
export const FIRST_DAY_TASK_QUOTA = 20;
export const SUBSEQUENT_DAY_TASK_QUOTA = 10;
export const INITIAL_STARTER_COINS = SHARED_INITIAL_STARTER_COINS; // 0 Coins for new accounts
export const UNITY_ANDROID_GAME_ID =
  (process.env.UNITY_ANDROID_GAME_ID || '800554800').trim() || '800554800';
export const UNITY_REWARDED_PLACEMENT_ID =
  (process.env.UNITY_REWARDED_PLACEMENT_ID || 'BP_Rewarded_Android').trim() ||
  'BP_Rewarded_Android';
export const UNITY_ORG_CORE_ID = '18968577091386';

const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionHmacSecret(): string {
  return (
    process.env.COINS_SESSION_HMAC_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    EPHEMERAL_SESSION_SECRET
  );
}

export function isUnityLiveMonetizationEnabled(): boolean {
  return process.env.UNITY_LIVE_MONETIZATION_ENABLED?.trim().toLowerCase() === 'true';
}

export function isUnityTestModeEnabled(): boolean {
  const liveEnabled = isUnityLiveMonetizationEnabled();
  const rawTestMode = process.env.UNITY_ADS_TEST_MODE?.trim().toLowerCase();
  if (!liveEnabled) return true;
  if (rawTestMode === 'false') return false;
  return true;
}

export function isUnityS2SRequired(): boolean {
  const secretConfigured = Boolean(process.env.UNITY_ADS_S2S_SECRET?.trim());
  const requireFlag = process.env.UNITY_REQUIRE_S2S_FOR_REWARD?.trim().toLowerCase() === 'true';
  return secretConfigured && (requireFlag || isUnityLiveMonetizationEnabled());
}

export function getUnityAdsPublicStatus(): UnityRewardedAdsStatus {
  const s2sConfigured = Boolean(process.env.UNITY_ADS_S2S_SECRET?.trim());
  return {
    provider: 'unity_ads',
    androidGameId: UNITY_ANDROID_GAME_ID,
    rewardedPlacementId: UNITY_REWARDED_PLACEMENT_ID,
    orgCoreId: UNITY_ORG_CORE_ID,
    testMode: isUnityTestModeEnabled(),
    liveMonetizationEnabled: isUnityLiveMonetizationEnabled(),
    s2sConfigured,
    statsApiConfigured: false,
    supportsPause: false,
    requiresNativeAndroid: true,
  };
}

/**
 * Compute YYYY-MM-DD in Asia/Karachi (UTC+05:00, no DST).
 */
export function getKarachiDateString(date: Date | string | number = new Date()): string {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) {
    return getKarachiDateString(new Date());
  }
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: KARACHI_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(d);
}

/**
 * Compute UTC ISO timestamp for the next 00:00:00 Asia/Karachi (+05:00) cutoff.
 */
export function getNextKarachiMidnightIso(karachiDateStr: string): string {
  const startOfDayUtcMs = Date.parse(`${karachiDateStr}T00:00:00+05:00`);
  if (Number.isNaN(startOfDayUtcMs)) {
    const today = getKarachiDateString();
    return new Date(Date.parse(`${today}T00:00:00+05:00`) + 24 * 60 * 60 * 1000).toISOString();
  }
  return new Date(startOfDayUtcMs + 24 * 60 * 60 * 1000).toISOString();
}

export function addDaysToDateString(dateStr: string, deltaDays: number): string {
  const baseMs = Date.parse(`${dateStr}T12:00:00Z`);
  if (Number.isNaN(baseMs)) return dateStr;
  return new Date(baseMs + deltaDays * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function diffDateDays(earlierDateStr: string, laterDateStr: string): number {
  const a = Date.parse(`${earlierDateStr}T00:00:00Z`);
  const b = Date.parse(`${laterDateStr}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 9999;
  return Math.round((b - a) / (24 * 60 * 60 * 1000));
}

export function signAdSessionToken(payload: {
  sessionId: string;
  userId: string;
  taskId: string;
  nonce: string;
  expiresAt: string;
}): string {
  const canonical = [
    payload.sessionId,
    payload.userId,
    payload.taskId,
    payload.nonce,
    payload.expiresAt,
  ].join('|');
  return crypto.createHmac('sha256', getSessionHmacSecret()).update(canonical).digest('hex');
}

export function verifyAdSessionToken(
  payload: {
    sessionId: string;
    userId: string;
    taskId: string;
    nonce: string;
    expiresAt: string;
  },
  signature: string
): boolean {
  if (!signature || typeof signature !== 'string') return false;
  const expected = signAdSessionToken(payload);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signature.trim(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX_MD5_RE = /^[0-9a-f]{32}$/i;

function maskIdForLog(value: string | null | undefined): string {
  const clean = typeof value === 'string' ? value.trim() : '';
  if (!clean) return 'none';
  if (clean.length <= 8) return clean;
  return `${clean.slice(0, 8)}...`;
}

function sanitizeUnityS2SQueryForLog(query: Record<string, unknown>): Record<string, string> {
  const sanitized: Record<string, string> = {};
  for (const key of Object.keys(query).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
    const lower = key.toLowerCase();
    if (lower === 'hmac' || lower.includes('secret') || lower.includes('signature') || lower.includes('token')) {
      continue;
    }
    const raw = query[key];
    if (Array.isArray(raw)) {
      sanitized[key] = String(raw[0] ?? '').slice(0, 128);
    } else if (raw !== undefined && raw !== null) {
      sanitized[key] = String(raw).slice(0, 128);
    }
  }
  return sanitized;
}

function logUnityS2S(
  level: 'info' | 'warn' | 'error',
  event: string,
  meta: Record<string, unknown>
): void {
  const safeMeta: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    const lower = k.toLowerCase();
    if (lower.includes('secret') || lower === 'hmac' || lower.includes('signature') || lower === 'email') {
      continue;
    }
    safeMeta[k] = v;
  }
  const line = `[UnityS2S] ${event} ${JSON.stringify(safeMeta)}`;
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.info(line);
}

/**
 * Official Unity Ads S2S Redeem Callback canonical parameter string:
 * Exclude `hmac`, sort remaining query parameters strictly in alphabetical order by key,
 * and join `key=value` pairs separated by commas (`,`).
 * Returns null if duplicate/HPP array values are supplied.
 */
export function buildUnityAdsS2SSigningString(query: Record<string, unknown>): string | null {
  if (!query || typeof query !== 'object') return null;

  const keys = Object.keys(query)
    .filter((k) => k !== 'hmac')
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  const pairs: string[] = [];
  for (const key of keys) {
    const val = query[key];
    if (Array.isArray(val)) {
      if (val.length !== 1) return null;
      pairs.push(`${key}=${String(val[0] ?? '')}`);
    } else {
      pairs.push(`${key}=${String(val ?? '')}`);
    }
  }

  return pairs.join(',');
}

/**
 * Official Unity Ads S2S Redeem Callback HMAC-MD5 verification:
 * Exclude `hmac`, sort remaining query params alphabetically by key, join `k=v` with commas,
 * and verify `hmac_md5(paramString, secret)` using constant-time comparison.
 */
export function verifyUnityAdsS2SSignature(
  query: Record<string, unknown>,
  secretKey: string
): boolean {
  const cleanSecret = typeof secretKey === 'string' ? secretKey.trim() : '';
  if (!cleanSecret || !query || typeof query !== 'object') return false;

  const incomingRaw = query.hmac;
  if (Array.isArray(incomingRaw)) return false;
  const incoming = typeof incomingRaw === 'string' ? incomingRaw.trim() : '';
  if (!incoming || !HEX_MD5_RE.test(incoming)) return false;

  const paramString = buildUnityAdsS2SSigningString(query);
  if (paramString === null) return false;

  const expectedHex = crypto
    .createHmac('md5', cleanSecret)
    .update(paramString, 'utf8')
    .digest('hex');

  const a = Buffer.from(expectedHex.toLowerCase(), 'utf8');
  const b = Buffer.from(incoming.toLowerCase(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function isMissingCoinsSchemaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as { code?: unknown; message?: unknown };
  const code = typeof obj.code === 'string' ? obj.code : '';
  const msg = typeof obj.message === 'string' ? obj.message.toLowerCase() : '';
  return (
    code === '42P01' ||
    code === '42883' ||
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

async function resolveProfileByFirebaseUid(
  supabaseAdmin: SupabaseClient,
  fbUser: CoinsVerifiedUser
): Promise<{
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  coins: number | null;
  created_at: string;
} | null> {
  const byUid = await supabaseAdmin
    .from('profiles')
    .select('id, username, display_name, avatar_url, coins, created_at')
    .eq('firebase_uid', fbUser.uid)
    .maybeSingle();

  if (byUid.data) {
    return byUid.data as {
      id: string;
      username: string | null;
      display_name: string | null;
      avatar_url: string | null;
      coins: number | null;
      created_at: string;
    };
  }

  if (fbUser.email) {
    const normalizedEmail = fbUser.email.trim().toLowerCase();
    const byEmail = await supabaseAdmin
      .from('profiles')
      .select('id, username, display_name, avatar_url, coins, created_at')
      .eq('email', normalizedEmail)
      .maybeSingle();
    if (byEmail.data) {
      return byEmail.data as {
        id: string;
        username: string | null;
        display_name: string | null;
        avatar_url: string | null;
        coins: number | null;
        created_at: string;
      };
    }
  }

  return null;
}

async function generateOrFetchTodaysTasks(
  supabaseAdmin: SupabaseClient,
  userProfile: { id: string; created_at: string },
  now: Date = new Date()
): Promise<{
  tasks: DailyTaskRecord[];
  karachiDate: string;
  nextResetAt: string;
  isAccountCreationDay: boolean;
  dailyQuota: number;
  migration032Applied: boolean;
}> {
  const karachiDate = getKarachiDateString(now);
  const nextResetAt = getNextKarachiMidnightIso(karachiDate);
  const createdDay = getKarachiDateString(userProfile.created_at || now);
  const isAccountCreationDay = createdDay === karachiDate;
  const dailyQuota = isAccountCreationDay
    ? FIRST_DAY_TASK_QUOTA
    : SUBSEQUENT_DAY_TASK_QUOTA;

  // Attempt atomic DB RPC first
  const rpcRes = await supabaseAdmin.rpc('generate_daily_tasks_karachi', {
    p_user_id: userProfile.id,
  });

  if (!rpcRes.error && Array.isArray(rpcRes.data)) {
    const rows = (rpcRes.data as DailyTaskRecord[])
      .filter((t) => t.task_date === karachiDate && t.status !== 'expired')
      .sort((a, b) => a.task_index - b.task_index);
    return {
      tasks: rows,
      karachiDate,
      nextResetAt,
      isAccountCreationDay,
      dailyQuota,
      migration032Applied: true,
    };
  }

  if (rpcRes.error && isMissingCoinsSchemaError(rpcRes.error)) {
    // Check if daily_tasks table exists directly even if RPC missing (e.g., partial/mock DB)
    const tableProbe = await supabaseAdmin
      .from('daily_tasks')
      .select('*')
      .eq('user_id', userProfile.id)
      .eq('task_date', karachiDate)
      .order('task_index', { ascending: true });

    if (tableProbe.error && isMissingCoinsSchemaError(tableProbe.error)) {
      return {
        tasks: [],
        karachiDate,
        nextResetAt,
        isAccountCreationDay,
        dailyQuota,
        migration032Applied: false,
      };
    }

    // Expire previous-day pending/completed tasks cleanly
    await supabaseAdmin
      .from('daily_tasks')
      .update({ status: 'expired', updated_at: now.toISOString() })
      .eq('user_id', userProfile.id)
      .lt('task_date', karachiDate)
      .in('status', ['pending', 'completed']);

    const existing = Array.isArray(tableProbe.data)
      ? (tableProbe.data as DailyTaskRecord[])
      : [];
    const existingIndexes = new Set(existing.map((t) => t.task_index));
    const missingPayloads: Array<Record<string, unknown>> = [];

    for (let idx = 1; idx <= dailyQuota; idx += 1) {
      if (!existingIndexes.has(idx)) {
        missingPayloads.push({
          user_id: userProfile.id,
          task_date: karachiDate,
          task_index: idx,
          task_type: 'rewarded_video',
          title: `Daily Video Challenge #${idx}`,
          description: 'Watch a verified Unity rewarded video to unlock 250 Coins.',
          reward_coins: DAILY_TASK_REWARD_COINS,
          provider: 'unity_ads',
          placement_id: UNITY_REWARDED_PLACEMENT_ID,
          status: 'pending',
          expires_at: nextResetAt,
        });
      }
    }

    if (missingPayloads.length > 0) {
      await supabaseAdmin
        .from('daily_tasks')
        .upsert(missingPayloads, { onConflict: 'user_id,task_date,task_index', ignoreDuplicates: true });
    }

    const refreshed = await supabaseAdmin
      .from('daily_tasks')
      .select('*')
      .eq('user_id', userProfile.id)
      .eq('task_date', karachiDate)
      .neq('status', 'expired')
      .order('task_index', { ascending: true });

    const finalRows = Array.isArray(refreshed.data)
      ? (refreshed.data as DailyTaskRecord[]).filter((t) => t.status !== 'expired')
      : existing.filter((t) => t.status !== 'expired');

    return {
      tasks: finalRows,
      karachiDate,
      nextResetAt,
      isAccountCreationDay,
      dailyQuota,
      migration032Applied: true,
    };
  }

  // Unexpected RPC error fallback: query direct table cleanly
  const direct = await supabaseAdmin
    .from('daily_tasks')
    .select('*')
    .eq('user_id', userProfile.id)
    .eq('task_date', karachiDate)
    .neq('status', 'expired')
    .order('task_index', { ascending: true });

  return {
    tasks: Array.isArray(direct.data) ? (direct.data as DailyTaskRecord[]) : [],
    karachiDate,
    nextResetAt,
    isAccountCreationDay,
    dailyQuota,
    migration032Applied: !direct.error,
  };
}

function buildStreakCalendarDays(
  todayKarachi: string,
  myUserId: string,
  userAId: string,
  activityRows: Array<{
    activity_date: string;
    user_a_sent_at: string | null;
    user_b_sent_at: string | null;
    qualified: boolean;
    streak_after_day: number | null;
  }>,
  daysCount = 28
): ChatStreakCalendarDay[] {
  const byDate = new Map(activityRows.map((row) => [row.activity_date, row]));
  const iAmA = myUserId === userAId;
  const days: ChatStreakCalendarDay[] = [];
  for (let offset = -(daysCount - 1); offset <= 0; offset += 1) {
    const date = addDaysToDateString(todayKarachi, offset);
    const row = byDate.get(date);
    const iSent = Boolean(row && (iAmA ? row.user_a_sent_at : row.user_b_sent_at));
    const peerSent = Boolean(row && (iAmA ? row.user_b_sent_at : row.user_a_sent_at));
    days.push({
      date,
      iSent,
      peerSent,
      qualified: Boolean(row?.qualified),
      streakAfterDay: row?.streak_after_day ?? null,
    });
  }
  return days;
}

export function createCoinsRouter(deps: {
  authMiddleware: (req: CoinsAuthenticatedRequest, res: Response, next: NextFunction) => void;
  resolveSupabaseAdmin: () => SupabaseClient | null;
}) {
  const router = express.Router();

  // --------------------------------------------------------------------------
  // PUBLIC S2S REDEEM CALLBACK FOR UNITY ADS (Verified strictly with HMAC-MD5)
  // GET /api/coins/ads/unity-callback?sid=...&oid=...&hmac=...
  // --------------------------------------------------------------------------
  router.get('/ads/unity-callback', async (req, res) => {
    const queryObj = (req.query && typeof req.query === 'object' ? req.query : {}) as Record<string, unknown>;
    const rawOid = typeof queryObj.oid === 'string' ? queryObj.oid.trim() : '';
    const rawSid = typeof queryObj.sid === 'string' ? queryObj.sid.trim() : '';

    try {
      const secret = process.env.UNITY_ADS_S2S_SECRET?.trim();
      if (!secret) {
        logUnityS2S('warn', 'callback_rejected_secret_unconfigured', {
          oid: rawOid || 'missing',
          sidPrefix: maskIdForLog(rawSid),
        });
        res.status(503).type('text/plain').send('Unity S2S secret not configured');
        return;
      }

      if (!verifyUnityAdsS2SSignature(queryObj, secret)) {
        logUnityS2S('warn', 'callback_rejected_invalid_signature', {
          oid: rawOid || 'missing',
          sidPrefix: maskIdForLog(rawSid),
          paramKeys: Object.keys(queryObj).filter((k) => k !== 'hmac').sort(),
        });
        res.status(403).type('text/plain').send('Invalid HMAC signature');
        return;
      }

      if (!rawOid || rawOid.length > 128 || !rawSid || !UUID_RE.test(rawSid)) {
        logUnityS2S('warn', 'callback_rejected_invalid_params', {
          oid: rawOid || 'missing',
          sidPrefix: maskIdForLog(rawSid),
        });
        res.status(400).type('text/plain').send('Missing or invalid sid or oid');
        return;
      }

      const rawGameId =
        typeof queryObj.gameid === 'string'
          ? queryObj.gameid.trim()
          : typeof queryObj.gameId === 'string'
          ? queryObj.gameId.trim()
          : typeof queryObj.appid === 'string'
          ? queryObj.appid.trim()
          : '';
      if (rawGameId && rawGameId !== UNITY_ANDROID_GAME_ID) {
        logUnityS2S('warn', 'callback_rejected_game_mismatch', {
          oid: rawOid,
          sidPrefix: maskIdForLog(rawSid),
          gameId: rawGameId,
        });
        res.status(400).type('text/plain').send('Game ID mismatch');
        return;
      }

      const rawPlacementId =
        typeof queryObj.placementid === 'string'
          ? queryObj.placementid.trim()
          : typeof queryObj.placement_id === 'string'
          ? queryObj.placement_id.trim()
          : typeof queryObj.placementId === 'string'
          ? queryObj.placementId.trim()
          : '';
      if (rawPlacementId && rawPlacementId !== UNITY_REWARDED_PLACEMENT_ID) {
        logUnityS2S('warn', 'callback_rejected_placement_mismatch', {
          oid: rawOid,
          sidPrefix: maskIdForLog(rawSid),
          placementId: rawPlacementId,
        });
        res.status(400).type('text/plain').send('Placement ID mismatch');
        return;
      }

      const rawProductId = typeof queryObj.productid === 'string' ? queryObj.productid.trim() : '';
      const configuredProductId = process.env.UNITY_S2S_PRODUCT_ID?.trim();
      if (rawProductId) {
        if (configuredProductId && rawProductId !== configuredProductId) {
          logUnityS2S('warn', 'callback_rejected_product_mismatch', {
            oid: rawOid,
            sidPrefix: maskIdForLog(rawSid),
            productId: rawProductId,
          });
          res.status(400).type('text/plain').send('Product ID mismatch');
          return;
        }
        if (
          !configuredProductId &&
          (rawProductId === 'BP_Interstitial_Android' || rawProductId === 'BP_Banner_Android')
        ) {
          logUnityS2S('warn', 'callback_rejected_non_rewarded_product', {
            oid: rawOid,
            sidPrefix: maskIdForLog(rawSid),
            productId: rawProductId,
          });
          res.status(400).type('text/plain').send('Invalid rewarded product ID');
          return;
        }
      }

      const expectedUserId =
        typeof queryObj.userid === 'string'
          ? queryObj.userid.trim()
          : typeof queryObj.user_id === 'string'
          ? queryObj.user_id.trim()
          : '';

      const supabaseAdmin = deps.resolveSupabaseAdmin();
      if (!supabaseAdmin) {
        logUnityS2S('error', 'callback_failed_db_unavailable', {
          oid: rawOid,
          sidPrefix: maskIdForLog(rawSid),
        });
        res.status(503).type('text/plain').send('Database unavailable');
        return;
      }

      const safeCallbackParams = sanitizeUnityS2SQueryForLog(queryObj);

      // 1. Attempt atomic Migration 035 RPC first (handles locking, validation, crediting, & audit atomically)
      const rpcRes = await supabaseAdmin.rpc('redeem_unity_s2s_reward', {
        p_sid: rawSid,
        p_oid: rawOid,
        p_expected_user_id: expectedUserId || null,
        p_expected_game_id: UNITY_ANDROID_GAME_ID,
        p_expected_placement_id: UNITY_REWARDED_PLACEMENT_ID,
        p_callback_params: safeCallbackParams,
      });

      if (!rpcRes.error && rpcRes.data) {
        const result = rpcRes.data as {
          coins?: number;
          awarded?: number;
          transactionId?: string;
          taskId?: string;
          userId?: string;
        };
        logUnityS2S('info', 'callback_reward_credited', {
          oid: rawOid,
          sidPrefix: maskIdForLog(rawSid),
          userId: result.userId ?? null,
          taskId: result.taskId ?? null,
          awarded: result.awarded ?? DAILY_TASK_REWARD_COINS,
          balanceAfter: result.coins ?? null,
          transactionId: result.transactionId ?? null,
          via: 'rpc',
        });
        res.status(200).type('text/plain').send('1');
        return;
      }

      if (rpcRes.error && !isMissingCoinsSchemaError(rpcRes.error)) {
        const errCode = (rpcRes.error as { code?: string }).code || '';
        const errMsg = rpcRes.error.message || 'Reward processing failed';
        if (errMsg.includes('DUPLICATE_OID') || errCode === '23505') {
          logUnityS2S('warn', 'callback_rejected_duplicate_oid', {
            oid: rawOid,
            sidPrefix: maskIdForLog(rawSid),
          });
          res.status(409).type('text/plain').send('Duplicate oid');
          return;
        }
        if (errMsg.includes('REWARD_ALREADY_CREDITED')) {
          logUnityS2S('warn', 'callback_rejected_already_credited', {
            oid: rawOid,
            sidPrefix: maskIdForLog(rawSid),
          });
          res.status(409).type('text/plain').send('Reward already credited');
          return;
        }
        if (errMsg.includes('USER_MISMATCH')) {
          logUnityS2S('warn', 'callback_rejected_user_mismatch', {
            oid: rawOid,
            sidPrefix: maskIdForLog(rawSid),
          });
          res.status(403).type('text/plain').send('User mismatch');
          return;
        }
        if (
          errMsg.includes('AD_SESSION_NOT_FOUND') ||
          errMsg.includes('TASK_NOT_FOUND') ||
          errMsg.includes('PROFILE_NOT_FOUND')
        ) {
          logUnityS2S('warn', 'callback_rejected_not_found', {
            oid: rawOid,
            sidPrefix: maskIdForLog(rawSid),
            reason: errMsg,
          });
          res.status(404).type('text/plain').send('Session or task not found');
          return;
        }
        if (errMsg.includes('SESSION_EXPIRED') || errMsg.includes('TASK_EXPIRED')) {
          logUnityS2S('warn', 'callback_rejected_expired', {
            oid: rawOid,
            sidPrefix: maskIdForLog(rawSid),
            reason: errMsg,
          });
          res.status(410).type('text/plain').send('Session expired');
          return;
        }
        if (
          errMsg.includes('SESSION_INVALID_STATE') ||
          errMsg.includes('SESSION_PROVIDER_MISMATCH') ||
          errMsg.includes('SESSION_GAME_MISMATCH') ||
          errMsg.includes('SESSION_PLACEMENT_MISMATCH')
        ) {
          logUnityS2S('warn', 'callback_rejected_invalid_session', {
            oid: rawOid,
            sidPrefix: maskIdForLog(rawSid),
            reason: errMsg,
          });
          res.status(409).type('text/plain').send('Invalid ad session state');
          return;
        }

        logUnityS2S('error', 'callback_failed_rpc_error', {
          oid: rawOid,
          sidPrefix: maskIdForLog(rawSid),
          code: errCode || 'RPC_ERROR',
          reason: errMsg,
        });
        res.status(500).type('text/plain').send('Reward processing failed');
        return;
      }

      // 2. Fallback CAS path (when Migration 035 RPC is not deployed or using unit-test mocks)
      const existingOidSessionRes = await supabaseAdmin
        .from('rewarded_ad_sessions')
        .select('id, status')
        .eq('s2s_oid', rawOid)
        .maybeSingle();

      if (existingOidSessionRes.error) {
        logUnityS2S('error', 'callback_failed_oid_lookup', {
          oid: rawOid,
          sidPrefix: maskIdForLog(rawSid),
          reason: existingOidSessionRes.error.message,
        });
        res.status(500).type('text/plain').send('Reward lookup failed');
        return;
      }

      if (existingOidSessionRes.data) {
        logUnityS2S('warn', 'callback_rejected_duplicate_oid', {
          oid: rawOid,
          sidPrefix: maskIdForLog(rawSid),
        });
        res.status(409).type('text/plain').send('Duplicate oid');
        return;
      }

      const existingOidLedgerRes = await supabaseAdmin
        .from('unity_s2s_callbacks')
        .select('id')
        .eq('oid', rawOid)
        .maybeSingle();

      if (existingOidLedgerRes.error && !isMissingCoinsSchemaError(existingOidLedgerRes.error)) {
        logUnityS2S('error', 'callback_failed_ledger_lookup', {
          oid: rawOid,
          sidPrefix: maskIdForLog(rawSid),
          reason: existingOidLedgerRes.error.message,
        });
        res.status(500).type('text/plain').send('Reward lookup failed');
        return;
      }

      if (existingOidLedgerRes.data) {
        logUnityS2S('warn', 'callback_rejected_duplicate_oid', {
          oid: rawOid,
          sidPrefix: maskIdForLog(rawSid),
        });
        res.status(409).type('text/plain').send('Duplicate oid');
        return;
      }

      const sessionRes = await supabaseAdmin
        .from('rewarded_ad_sessions')
        .select('id, task_id, user_id, provider, game_id, placement_id, status, s2s_verified, s2s_oid, expires_at')
        .eq('id', rawSid)
        .maybeSingle();

      if (sessionRes.error) {
        logUnityS2S('error', 'callback_failed_session_lookup', {
          oid: rawOid,
          sidPrefix: maskIdForLog(rawSid),
          reason: sessionRes.error.message,
        });
        res.status(500).type('text/plain').send('Session lookup failed');
        return;
      }

      if (!sessionRes.data) {
        logUnityS2S('warn', 'callback_rejected_session_not_found', {
          oid: rawOid,
          sidPrefix: maskIdForLog(rawSid),
        });
        res.status(404).type('text/plain').send('Session not found');
        return;
      }

      const sessionRow = sessionRes.data as {
        id: string;
        task_id: string;
        user_id: string;
        provider?: string;
        game_id?: string;
        placement_id?: string;
        status: string;
        s2s_verified?: boolean;
        s2s_oid?: string | null;
        expires_at?: string;
      };

      if (sessionRow.provider && sessionRow.provider !== 'unity_ads') {
        res.status(400).type('text/plain').send('Invalid ad provider');
        return;
      }
      if (sessionRow.game_id && sessionRow.game_id !== UNITY_ANDROID_GAME_ID) {
        res.status(400).type('text/plain').send('Game ID mismatch');
        return;
      }
      if (sessionRow.placement_id && sessionRow.placement_id !== UNITY_REWARDED_PLACEMENT_ID) {
        res.status(400).type('text/plain').send('Placement ID mismatch');
        return;
      }
      if (sessionRow.s2s_verified || sessionRow.s2s_oid || sessionRow.status === 'claimed') {
        logUnityS2S('warn', 'callback_rejected_already_credited', {
          oid: rawOid,
          sidPrefix: maskIdForLog(rawSid),
          userId: sessionRow.user_id,
        });
        res.status(409).type('text/plain').send('Reward already credited');
        return;
      }
      if (
        sessionRow.status === 'skipped' ||
        sessionRow.status === 'failed' ||
        sessionRow.status === 'expired'
      ) {
        logUnityS2S('warn', 'callback_rejected_invalid_session_state', {
          oid: rawOid,
          sidPrefix: maskIdForLog(rawSid),
          status: sessionRow.status,
        });
        res.status(409).type('text/plain').send('Session is not eligible');
        return;
      }
      if (sessionRow.expires_at && Date.parse(sessionRow.expires_at) <= Date.now()) {
        logUnityS2S('warn', 'callback_rejected_session_expired', {
          oid: rawOid,
          sidPrefix: maskIdForLog(rawSid),
        });
        res.status(410).type('text/plain').send('Ad session expired');
        return;
      }

      const profileRes = await supabaseAdmin
        .from('profiles')
        .select('id, firebase_uid, coins')
        .eq('id', sessionRow.user_id)
        .maybeSingle();

      if (profileRes.error) {
        logUnityS2S('error', 'callback_failed_profile_lookup', {
          oid: rawOid,
          sidPrefix: maskIdForLog(rawSid),
          reason: profileRes.error.message,
        });
        res.status(500).type('text/plain').send('Profile lookup failed');
        return;
      }

      const profile = profileRes.data as {
        id: string;
        firebase_uid?: string | null;
        coins: number | null;
      } | null;

      if (!profile) {
        logUnityS2S('warn', 'callback_rejected_profile_not_found', {
          oid: rawOid,
          sidPrefix: maskIdForLog(rawSid),
        });
        res.status(404).type('text/plain').send('User profile not found');
        return;
      }

      if (
        expectedUserId &&
        expectedUserId !== profile.id &&
        expectedUserId !== (profile.firebase_uid ?? '')
      ) {
        logUnityS2S('warn', 'callback_rejected_user_mismatch', {
          oid: rawOid,
          sidPrefix: maskIdForLog(rawSid),
          expectedUserId: maskIdForLog(expectedUserId),
          sessionUserId: maskIdForLog(profile.id),
        });
        res.status(403).type('text/plain').send('User mismatch');
        return;
      }

      const taskRes = await supabaseAdmin
        .from('daily_tasks')
        .select('*')
        .eq('id', sessionRow.task_id)
        .eq('user_id', profile.id)
        .maybeSingle();

      if (taskRes.error) {
        logUnityS2S('error', 'callback_failed_task_lookup', {
          oid: rawOid,
          sidPrefix: maskIdForLog(rawSid),
          reason: taskRes.error.message,
        });
        res.status(500).type('text/plain').send('Task lookup failed');
        return;
      }

      const task = taskRes.data as DailyTaskRecord | null;
      if (!task) {
        logUnityS2S('warn', 'callback_rejected_task_not_found', {
          oid: rawOid,
          sidPrefix: maskIdForLog(rawSid),
        });
        res.status(404).type('text/plain').send('Task not found');
        return;
      }

      if (task.status === 'claimed') {
        logUnityS2S('warn', 'callback_rejected_task_already_claimed', {
          oid: rawOid,
          sidPrefix: maskIdForLog(rawSid),
          taskId: task.id,
        });
        res.status(409).type('text/plain').send('Reward already credited');
        return;
      }

      const todayKarachi = getKarachiDateString();
      if (
        task.status === 'expired' ||
        task.task_date < todayKarachi ||
        (task.expires_at && Date.parse(task.expires_at) <= Date.now())
      ) {
        logUnityS2S('warn', 'callback_rejected_task_expired', {
          oid: rawOid,
          sidPrefix: maskIdForLog(rawSid),
          taskId: task.id,
        });
        res.status(410).type('text/plain').send('Task expired');
        return;
      }

      const nowIso = new Date().toISOString();
      const rewardCoins = Math.min(
        DAILY_TASK_REWARD_COINS,
        Math.max(1, Number(task.reward_coins || DAILY_TASK_REWARD_COINS))
      );
      const prevCoins =
        typeof profile.coins === 'number' && Number.isFinite(profile.coins)
          ? Math.max(0, Math.floor(profile.coins))
          : INITIAL_STARTER_COINS;
      const nextCoins = prevCoins + rewardCoins;
      const prevTaskStatus = task.status;
      const prevSessionStatus = sessionRow.status;

      // Step A: Claim daily task atomically
      const taskClaimUpd = await supabaseAdmin
        .from('daily_tasks')
        .update({
          status: 'claimed',
          ad_session_id: sessionRow.id,
          completed_at: task.completed_at || nowIso,
          claimed_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', task.id)
        .eq('user_id', profile.id)
        .in('status', ['pending', 'completed'])
        .select('id')
        .maybeSingle();

      if (taskClaimUpd.error) {
        logUnityS2S('error', 'callback_failed_task_update', {
          oid: rawOid,
          sidPrefix: maskIdForLog(rawSid),
          reason: taskClaimUpd.error.message,
        });
        res.status(500).type('text/plain').send('Reward processing failed');
        return;
      }

      if (!taskClaimUpd.data) {
        res.status(409).type('text/plain').send('Reward already credited');
        return;
      }

      const txId = crypto.randomUUID();
      try {
        // Step B: Mark rewarded_ad_sessions verified & claimed atomically
        const sessUpd = await supabaseAdmin
          .from('rewarded_ad_sessions')
          .update({
            s2s_verified: true,
            s2s_oid: rawOid,
            status: 'claimed',
            completion_state: 'COMPLETED',
            completed_at: nowIso,
            claimed_at: nowIso,
            provider_payload: safeCallbackParams,
          })
          .eq('id', sessionRow.id)
          .eq('s2s_verified', false)
          .in('status', ['started', 'completed'])
          .select('id')
          .maybeSingle();

        if (sessUpd.error || !sessUpd.data) {
          await supabaseAdmin
            .from('daily_tasks')
            .update({ status: prevTaskStatus, claimed_at: null, updated_at: nowIso })
            .eq('id', task.id);
          const isConflict = !sessUpd.error && !sessUpd.data;
          logUnityS2S(isConflict ? 'warn' : 'error', 'callback_failed_session_update', {
            oid: rawOid,
            sidPrefix: maskIdForLog(rawSid),
            reason: sessUpd.error?.message || 'concurrent_session_conflict',
          });
          res
            .status(isConflict ? 409 : 500)
            .type('text/plain')
            .send(isConflict ? 'Reward already credited' : 'Reward processing failed');
          return;
        }

        // Step C: Credit user coin balance with CAS check
        const profUpd = await supabaseAdmin
          .from('profiles')
          .update({ coins: nextCoins, updated_at: nowIso })
          .eq('id', profile.id)
          .eq('coins', prevCoins)
          .select('coins')
          .maybeSingle();

        if (profUpd.error || !profUpd.data) {
          await Promise.all([
            supabaseAdmin
              .from('daily_tasks')
              .update({ status: prevTaskStatus, claimed_at: null, updated_at: nowIso })
              .eq('id', task.id),
            supabaseAdmin
              .from('rewarded_ad_sessions')
              .update({
                s2s_verified: false,
                s2s_oid: null,
                status: prevSessionStatus,
                claimed_at: null,
              })
              .eq('id', sessionRow.id),
          ]);
          const isConflict = !profUpd.error && !profUpd.data;
          logUnityS2S(isConflict ? 'warn' : 'error', 'callback_failed_balance_credit', {
            oid: rawOid,
            sidPrefix: maskIdForLog(rawSid),
            reason: profUpd.error?.message || 'balance_cas_conflict',
          });
          res
            .status(isConflict ? 409 : 500)
            .type('text/plain')
            .send(isConflict ? 'Balance conflict' : 'Reward processing failed');
          return;
        }

        // Step D: Record immutable coin transaction ledger entry
        const txInsertRes = await supabaseAdmin
          .from('coin_transactions')
          .insert({
            id: txId,
            user_id: profile.id,
            amount: rewardCoins,
            balance_before: prevCoins,
            balance_after: nextCoins,
            tx_type: 'rewarded_ad',
            source_type: 'daily_task',
            source_id: task.id,
            idempotency_key: `unity_s2s:${rawOid}`,
            metadata: {
              task_date: task.task_date,
              task_index: task.task_index,
              ad_session_id: sessionRow.id,
              s2s_oid: rawOid,
              provider: 'unity_ads',
              placement_id: sessionRow.placement_id || UNITY_REWARDED_PLACEMENT_ID,
              verified_via: 'unity_s2s',
            },
            created_at: nowIso,
          })
          .select('id')
          .single();

        if (txInsertRes && typeof txInsertRes === 'object' && 'error' in txInsertRes && txInsertRes.error) {
          await Promise.all([
            supabaseAdmin
              .from('profiles')
              .update({ coins: prevCoins, updated_at: nowIso })
              .eq('id', profile.id),
            supabaseAdmin
              .from('daily_tasks')
              .update({ status: prevTaskStatus, claimed_at: null, updated_at: nowIso })
              .eq('id', task.id),
            supabaseAdmin
              .from('rewarded_ad_sessions')
              .update({
                s2s_verified: false,
                s2s_oid: null,
                status: prevSessionStatus,
                claimed_at: null,
              })
              .eq('id', sessionRow.id),
          ]);
          logUnityS2S('error', 'callback_failed_tx_insert', {
            oid: rawOid,
            sidPrefix: maskIdForLog(rawSid),
            reason: txInsertRes.error.message,
          });
          res.status(500).type('text/plain').send('Reward ledger failed');
          return;
        }

        // Step E: Record completion & optional unity_s2s_callbacks audit row
        await supabaseAdmin
          .from('daily_task_completions')
          .insert({
            task_id: task.id,
            user_id: profile.id,
            task_date: task.task_date,
            reward_coins: rewardCoins,
            ad_session_id: sessionRow.id,
            transaction_id: txId,
            idempotency_key: `unity_s2s:${rawOid}`,
            completed_at: task.completed_at || nowIso,
            claimed_at: nowIso,
          })
          .select('id')
          .single();
      } catch (rewardErr) {
        await Promise.all([
          supabaseAdmin
            .from('profiles')
            .update({ coins: prevCoins, updated_at: nowIso })
            .eq('id', profile.id),
          supabaseAdmin
            .from('daily_tasks')
            .update({ status: prevTaskStatus, claimed_at: null, updated_at: nowIso })
            .eq('id', task.id),
          supabaseAdmin
            .from('rewarded_ad_sessions')
            .update({
              s2s_verified: false,
              s2s_oid: null,
              status: prevSessionStatus,
              claimed_at: null,
            })
            .eq('id', sessionRow.id),
        ]).catch(() => undefined);
        throw rewardErr;
      }

      const cbAuditRes = await supabaseAdmin
        .from('unity_s2s_callbacks')
        .insert({
          oid: rawOid,
          session_id: sessionRow.id,
          user_id: profile.id,
          task_id: task.id,
          game_id: sessionRow.game_id || UNITY_ANDROID_GAME_ID,
          placement_id: sessionRow.placement_id || UNITY_REWARDED_PLACEMENT_ID,
          reward_coins: rewardCoins,
          transaction_id: txId,
          callback_params: safeCallbackParams,
          processed_at: nowIso,
        })
        .select('id')
        .single();

      if (
        cbAuditRes &&
        typeof cbAuditRes === 'object' &&
        'error' in cbAuditRes &&
        cbAuditRes.error &&
        !isMissingCoinsSchemaError(cbAuditRes.error)
      ) {
        logUnityS2S('warn', 'callback_audit_insert_warning', {
          oid: rawOid,
          sidPrefix: maskIdForLog(rawSid),
          reason: cbAuditRes.error.message,
        });
      }

      logUnityS2S('info', 'callback_reward_credited', {
        oid: rawOid,
        sidPrefix: maskIdForLog(rawSid),
        userId: profile.id,
        taskId: task.id,
        awarded: rewardCoins,
        balanceAfter: nextCoins,
        transactionId: txId,
        via: 'cas',
      });

      res.status(200).type('text/plain').send('1');
    } catch (err) {
      logUnityS2S('error', 'callback_unhandled_error', {
        oid: rawOid || 'missing',
        sidPrefix: maskIdForLog(rawSid),
        reason: err instanceof Error ? err.message : 'unexpected_error',
      });
      res.status(500).type('text/plain').send('Callback error');
    }
  });

  // Require Firebase Authentication on all user Coin Center, Leaderboard, Ad & Streak endpoints
  router.use(deps.authMiddleware);

  // --------------------------------------------------------------------------
  // FAST LIGHTWEIGHT COIN BALANCE FETCH (No daily task generation overhead)
  // GET /api/coins/balance
  // --------------------------------------------------------------------------
  router.get('/balance', async (req: CoinsAuthenticatedRequest, res) => {
    try {
      const supabaseAdmin = deps.resolveSupabaseAdmin();
      const fbUser = req.firebaseUser;
      if (!supabaseAdmin || !fbUser) {
        res.status(503).json({ error: 'Database or authentication unavailable.' });
        return;
      }

      const byUid = await supabaseAdmin
        .from('profiles')
        .select('id, coins, shards, updated_at')
        .eq('firebase_uid', fbUser.uid)
        .maybeSingle();

      let row: any = byUid.data;
      if (byUid.error && isMissingCoinsSchemaError(byUid.error)) {
        const fb = await supabaseAdmin
          .from('profiles')
          .select('id, coins')
          .eq('firebase_uid', fbUser.uid)
          .maybeSingle();
        row = fb.data;
      }

      if (!row && fbUser.email) {
        const byEmail = await supabaseAdmin
          .from('profiles')
          .select('id, coins, shards, updated_at')
          .eq('email', fbUser.email.trim().toLowerCase())
          .maybeSingle();
        row = byEmail.data;
      }

      if (!row) {
        res.status(404).json({ error: 'Profile not found.' });
        return;
      }

      const balance =
        typeof row.coins === 'number' && Number.isFinite(row.coins)
          ? Math.max(0, Math.floor(row.coins))
          : INITIAL_STARTER_COINS;
      const shards =
        typeof row.shards === 'number' && Number.isFinite(row.shards)
          ? Math.max(0, Math.floor(row.shards))
          : 0;

      res.set('Cache-Control', 'no-store');
      res.json({
        userId: row.id,
        balance,
        shards,
        updatedAt: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to fetch coin balance.',
      });
    }
  });

  // --------------------------------------------------------------------------
  // USER COIN TRANSACTION HISTORY (Paginated & filterable by txType)
  // GET /api/coins/transactions
  // --------------------------------------------------------------------------
  router.get('/transactions', async (req: CoinsAuthenticatedRequest, res) => {
    try {
      const supabaseAdmin = deps.resolveSupabaseAdmin();
      const fbUser = req.firebaseUser;
      if (!supabaseAdmin || !fbUser) {
        res.status(503).json({ error: 'Database or authentication unavailable.' });
        return;
      }

      const profile = await resolveProfileByFirebaseUid(supabaseAdmin, fbUser);
      if (!profile) {
        res.status(404).json({ error: 'Profile not found.' });
        return;
      }

      const limit = Math.min(100, Math.max(5, Number(req.query.limit) || 40));
      const txType = typeof req.query.txType === 'string' ? req.query.txType.trim() : '';

      let query = supabaseAdmin
        .from('coin_transactions')
        .select('*')
        .eq('user_id', profile.id)
        .order('created_at', { ascending: false })
        .limit(limit);

      if (txType && txType !== 'all') {
        query = query.eq('tx_type', txType);
      }

      const txRes = await query;
      const balance =
        typeof profile.coins === 'number' && Number.isFinite(profile.coins)
          ? Math.max(0, Math.floor(profile.coins))
          : INITIAL_STARTER_COINS;

      res.json({
        balance,
        transactions: Array.isArray(txRes.data) ? (txRes.data as CoinTransactionRecord[]) : [],
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load coin transactions.',
      });
    }
  });

  // --------------------------------------------------------------------------
  // MODULE 1 & 4: COIN CENTER STATE + ASIA/KARACHI DAILY TASKS
  // GET /api/coins/center
  // --------------------------------------------------------------------------
  router.get('/center', async (req: CoinsAuthenticatedRequest, res) => {
    try {
      const supabaseAdmin = deps.resolveSupabaseAdmin();
      const fbUser = req.firebaseUser;
      if (!supabaseAdmin || !fbUser) {
        res.status(503).json({ error: 'Database or authentication unavailable.' });
        return;
      }

      const profile = await resolveProfileByFirebaseUid(supabaseAdmin, fbUser);
      if (!profile) {
        res.status(404).json({ error: 'Profile not found.' });
        return;
      }

      const balance =
        typeof profile.coins === 'number' && Number.isFinite(profile.coins)
          ? Math.max(0, Math.floor(profile.coins))
          : INITIAL_STARTER_COINS;

      const dailyState = await generateOrFetchTodaysTasks(supabaseAdmin, {
        id: profile.id,
        created_at: profile.created_at,
      });

      const [completionsRes, txRes, claimRowRes] = await Promise.all([
        supabaseAdmin
          .from('daily_task_completions')
          .select('*')
          .eq('user_id', profile.id)
          .order('claimed_at', { ascending: false })
          .limit(30),
        supabaseAdmin
          .from('coin_transactions')
          .select('*')
          .eq('user_id', profile.id)
          .order('created_at', { ascending: false })
          .limit(25),
        supabaseAdmin
          .from('profiles')
          .select('last_coin_claim_at')
          .eq('id', profile.id)
          .maybeSingle(),
      ]);

      const rawLastClaimAt =
        claimRowRes.data && typeof (claimRowRes.data as { last_coin_claim_at?: unknown }).last_coin_claim_at === 'string'
          ? ((claimRowRes.data as { last_coin_claim_at: string }).last_coin_claim_at || null)
          : null;
      const dailyLogin = evaluateDailyLoginStatus(rawLastClaimAt);

      const payload: CoinCenterStatePayload = {
        balance,
        karachiDate: dailyState.karachiDate,
        nextResetAt: dailyState.nextResetAt,
        isAccountCreationDay: dailyState.isAccountCreationDay,
        dailyQuota: dailyState.dailyQuota,
        tasks: dailyState.tasks,
        claimedHistory: Array.isArray(completionsRes.data)
          ? (completionsRes.data as DailyTaskCompletionRecord[])
          : [],
        transactions: Array.isArray(txRes.data)
          ? (txRes.data as CoinTransactionRecord[])
          : [],
        unityAds: getUnityAdsPublicStatus(),
        migration032Applied: dailyState.migration032Applied,
        dailyLogin,
      };

      res.json(payload);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load Coin Center.',
      });
    }
  });

  // --------------------------------------------------------------------------
  // MODULE 5: COIN LEADERBOARD (Privacy-safe — zero email/phone/UID exposed)
  // GET /api/coins/leaderboard
  // --------------------------------------------------------------------------
  router.get('/leaderboard', async (req: CoinsAuthenticatedRequest, res) => {
    try {
      const supabaseAdmin = deps.resolveSupabaseAdmin();
      const fbUser = req.firebaseUser;
      if (!supabaseAdmin || !fbUser) {
        res.status(503).json({ error: 'Database or authentication unavailable.' });
        return;
      }

      const me = await resolveProfileByFirebaseUid(supabaseAdmin, fbUser);
      if (!me) {
        res.status(404).json({ error: 'Profile not found.' });
        return;
      }

      const ownerCfg = await loadPlatformOwnerSettings(supabaseAdmin);
      if (!ownerCfg.settings.coins.leaderboardEnabled) {
        res.status(403).json({ error: 'Coin leaderboard is currently disabled by application settings.' });
        return;
      }

      const limit = Math.min(100, Math.max(10, Number(req.query.limit) || 50));

      const profilesRes = await supabaseAdmin
        .from('profiles')
        .select('id, username, display_name, avatar_url, equipped_decoration_id, coins, created_at')
        .order('coins', { ascending: false })
        .order('created_at', { ascending: true })
        .limit(limit);

      if (profilesRes.error) throw profilesRes.error;

      const rows = (profilesRes.data ?? []) as Array<{
        id: string;
        username: string | null;
        display_name: string | null;
        avatar_url: string | null;
        equipped_decoration_id: string | null;
        coins: number | null;
      }>;

      const entries: CoinLeaderboardEntry[] = rows.map((row, idx) => ({
        rank: idx + 1,
        userId: row.id,
        username: row.username || 'player',
        displayName: row.display_name || row.username || 'FLICK Player',
        avatarUrl: row.avatar_url ?? null,
        equippedDecorationId: row.equipped_decoration_id ?? null,
        coins:
          typeof row.coins === 'number' && Number.isFinite(row.coins)
            ? Math.max(0, Math.floor(row.coins))
            : INITIAL_STARTER_COINS,
        isCurrentUser: row.id === me.id,
      }));

      let myRank: number | null = entries.find((e) => e.isCurrentUser)?.rank ?? null;
      const myCoins =
        typeof me.coins === 'number' && Number.isFinite(me.coins)
          ? Math.max(0, Math.floor(me.coins))
          : INITIAL_STARTER_COINS;

      if (myRank === null) {
        const higherCountRes = await supabaseAdmin
          .from('profiles')
          .select('id', { count: 'exact', head: true })
          .gt('coins', myCoins);
        if (!higherCountRes.error && typeof higherCountRes.count === 'number') {
          myRank = higherCountRes.count + 1;
        }
      }

      const payload: CoinLeaderboardPayload = {
        entries,
        myPosition: {
          rank: myRank ?? entries.length + 1,
          userId: me.id,
          username: me.username || 'player',
          displayName: me.display_name || me.username || 'You',
          avatarUrl: me.avatar_url ?? null,
          equippedDecorationId: null,
          coins: myCoins,
          isCurrentUser: true,
        },
        totalRanked: entries.length,
        updatedAt: new Date().toISOString(),
      };

      res.json(payload);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load Coin Leaderboard.',
      });
    }
  });

  // --------------------------------------------------------------------------
  // MODULE 2: CREATE REWARDED AD SESSION (Prevents replay/fake completions)
  // POST /api/coins/ads/session
  // --------------------------------------------------------------------------
  router.post('/ads/session', async (req: CoinsAuthenticatedRequest, res) => {
    try {
      const supabaseAdmin = deps.resolveSupabaseAdmin();
      const fbUser = req.firebaseUser;
      if (!supabaseAdmin || !fbUser) {
        res.status(503).json({ error: 'Database or authentication unavailable.' });
        return;
      }

      const me = await resolveProfileByFirebaseUid(supabaseAdmin, fbUser);
      if (!me) {
        res.status(404).json({ error: 'Profile not found.' });
        return;
      }

      const taskId = typeof req.body?.taskId === 'string' ? req.body.taskId.trim() : '';
      const platform = typeof req.body?.platform === 'string' ? req.body.platform.trim() : 'android';
      if (!taskId) {
        res.status(400).json({ error: 'taskId is required.' });
        return;
      }

      if (platform !== 'android') {
        res.status(422).json({
          error:
            'Unity Rewarded Ads require the native FLICK CHAT Android app. Web browsers cannot simulate rewarded ads.',
          code: 'UNSUPPORTED_PLATFORM',
        });
        return;
      }

      const taskRes = await supabaseAdmin
        .from('daily_tasks')
        .select('*')
        .eq('id', taskId)
        .eq('user_id', me.id)
        .maybeSingle();

      if (taskRes.error) throw taskRes.error;
      const task = taskRes.data as DailyTaskRecord | null;
      if (!task) {
        res.status(404).json({ error: 'Daily task not found.' });
        return;
      }

      const todayKarachi = getKarachiDateString();
      if (task.status === 'claimed') {
        res.status(409).json({ error: 'This task reward has already been claimed.', code: 'ALREADY_CLAIMED' });
        return;
      }
      if (task.status === 'expired' || task.task_date < todayKarachi || Date.parse(task.expires_at) <= Date.now()) {
        res.status(410).json({ error: 'This daily task has expired.', code: 'TASK_EXPIRED' });
        return;
      }
      if (task.status === 'completed') {
        res.status(409).json({
          error: 'Task already completed — claim your 250 Coins reward.',
          code: 'ALREADY_COMPLETED',
        });
        return;
      }

      const now = new Date();
      const expiresAt = new Date(now.getTime() + 5 * 60 * 1000).toISOString();
      const nonce = crypto.randomBytes(16).toString('hex');
      const sessionId = crypto.randomUUID();
      const testMode = isUnityTestModeEnabled();

      const insertRes = await supabaseAdmin
        .from('rewarded_ad_sessions')
        .insert({
          id: sessionId,
          user_id: me.id,
          task_id: task.id,
          provider: 'unity_ads',
          game_id: UNITY_ANDROID_GAME_ID,
          placement_id: UNITY_REWARDED_PLACEMENT_ID,
          test_mode: testMode,
          nonce,
          status: 'started',
          s2s_verified: false,
          s2s_oid: null,
          expires_at: expiresAt,
          created_at: now.toISOString(),
        })
        .select('*')
        .single();

      if (insertRes.error) throw insertRes.error;

      const sessionToken = signAdSessionToken({
        sessionId,
        userId: me.id,
        taskId: task.id,
        nonce,
        expiresAt,
      });

      res.status(201).json({
        sessionId,
        taskId: task.id,
        provider: 'unity_ads',
        gameId: UNITY_ANDROID_GAME_ID,
        placementId: UNITY_REWARDED_PLACEMENT_ID,
        testMode,
        liveMonetizationEnabled: isUnityLiveMonetizationEnabled(),
        supportsPause: false,
        expiresAt,
        sessionToken,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to start rewarded ad session.',
      });
    }
  });

  // --------------------------------------------------------------------------
  // MODULE 2: VERIFY REWARDED AD COMPLETION CALLBACK
  // POST /api/coins/ads/session/:sessionId/complete
  // --------------------------------------------------------------------------
  router.post('/ads/session/:sessionId/complete', async (req: CoinsAuthenticatedRequest, res) => {
    try {
      const supabaseAdmin = deps.resolveSupabaseAdmin();
      const fbUser = req.firebaseUser;
      if (!supabaseAdmin || !fbUser) {
        res.status(503).json({ error: 'Database or authentication unavailable.' });
        return;
      }

      const me = await resolveProfileByFirebaseUid(supabaseAdmin, fbUser);
      if (!me) {
        res.status(404).json({ error: 'Profile not found.' });
        return;
      }

      const sessionId = req.params.sessionId;
      const completionState = String(req.body?.completionState ?? '').trim().toUpperCase();
      const sessionToken = String(req.body?.sessionToken ?? '').trim();
      const placementId = String(req.body?.placementId ?? '').trim();
      const providerError = typeof req.body?.errorMessage === 'string' ? req.body.errorMessage : null;

      const sessRes = await supabaseAdmin
        .from('rewarded_ad_sessions')
        .select('*')
        .eq('id', sessionId)
        .eq('user_id', me.id)
        .maybeSingle();

      if (sessRes.error) throw sessRes.error;
      const session = sessRes.data as {
        id: string;
        user_id: string;
        task_id: string;
        placement_id: string;
        nonce: string;
        status: string;
        s2s_verified: boolean;
        expires_at: string;
        created_at: string;
      } | null;

      if (!session) {
        res.status(404).json({ error: 'Ad session not found.' });
        return;
      }

      const validToken = verifyAdSessionToken(
        {
          sessionId: session.id,
          userId: session.user_id,
          taskId: session.task_id,
          nonce: session.nonce,
          expiresAt: session.expires_at,
        },
        sessionToken
      );

      if (!validToken) {
        res.status(403).json({ error: 'Invalid ad session verification token.' });
        return;
      }

      if (Date.parse(session.expires_at) <= Date.now()) {
        await supabaseAdmin
          .from('rewarded_ad_sessions')
          .update({ status: 'expired', completion_state: 'EXPIRED' })
          .eq('id', session.id);
        res.status(410).json({ error: 'Ad session expired.', rewardEligible: false });
        return;
      }

      const nowIso = new Date().toISOString();

      // Strictly reject any incomplete, skipped, cancelled, or failed ad
      if (completionState !== 'COMPLETED') {
        const failedStatus = completionState === 'SKIPPED' ? 'skipped' : 'failed';
        await supabaseAdmin
          .from('rewarded_ad_sessions')
          .update({
            status: failedStatus,
            completion_state: completionState || 'FAILED',
            provider_payload: {
              placementId,
              providerError,
              reportedAt: nowIso,
            },
          })
          .eq('id', session.id);

        res.json({
          ok: true,
          rewardEligible: false,
          status: failedStatus,
          completionState: completionState || 'FAILED',
          message:
            completionState === 'SKIPPED'
              ? 'Ad was skipped before completion. No coins were rewarded.'
              : providerError || 'Advertisement did not complete. No coins were rewarded.',
        });
        return;
      }

      if (placementId && placementId !== session.placement_id) {
        res.status(400).json({ error: 'Placement mismatch.', rewardEligible: false });
        return;
      }

      if (session.status === 'claimed' && session.s2s_verified) {
        const taskRes = await supabaseAdmin
          .from('daily_tasks')
          .select('*')
          .eq('id', session.task_id)
          .eq('user_id', me.id)
          .maybeSingle();
        const latestBalance =
          typeof me.coins === 'number' && Number.isFinite(me.coins)
            ? Math.max(0, Math.floor(me.coins))
            : INITIAL_STARTER_COINS;
        res.json({
          ok: true,
          rewardEligible: true,
          alreadyCreditedByS2S: true,
          status: 'claimed',
          completionState: 'COMPLETED',
          sessionId: session.id,
          task: taskRes.data ?? null,
          rewardCoins: DAILY_TASK_REWARD_COINS,
          coins: latestBalance,
        });
        return;
      }

      if (session.status === 'claimed') {
        res.status(409).json({
          error: 'This ad session reward has already been claimed.',
          code: 'ALREADY_CLAIMED',
          rewardEligible: false,
        });
        return;
      }

      if (session.status === 'completed') {
        const existingTaskRes = await supabaseAdmin
          .from('daily_tasks')
          .select('*')
          .eq('id', session.task_id)
          .eq('user_id', me.id)
          .maybeSingle();
        res.json({
          ok: true,
          rewardEligible: true,
          alreadyCompleted: true,
          status: 'completed',
          completionState: 'COMPLETED',
          sessionId: session.id,
          task: existingTaskRes.data ?? null,
          rewardCoins: DAILY_TASK_REWARD_COINS,
        });
        return;
      }

      if (session.status === 'skipped' || session.status === 'failed') {
        res.status(409).json({
          error: 'This ad session was already closed without completing.',
          code: 'SESSION_CLOSED',
          rewardEligible: false,
        });
        return;
      }

      if (isUnityS2SRequired() && !session.s2s_verified) {
        res.status(202).json({
          ok: false,
          rewardEligible: false,
          awaitingS2SVerification: true,
          message: 'Awaiting Unity Server-to-Server (S2S) completion confirmation.',
        });
        return;
      }

      await supabaseAdmin
        .from('rewarded_ad_sessions')
        .update({
          status: 'completed',
          completion_state: 'COMPLETED',
          completed_at: nowIso,
          provider_payload: {
            placementId: placementId || session.placement_id,
            reportedAt: nowIso,
          },
        })
        .eq('id', session.id);

      const updatedTaskRes = await supabaseAdmin
        .from('daily_tasks')
        .update({
          status: 'completed',
          completed_at: nowIso,
          ad_session_id: session.id,
          updated_at: nowIso,
        })
        .eq('id', session.task_id)
        .eq('user_id', me.id)
        .eq('status', 'pending')
        .select('*')
        .maybeSingle();

      res.json({
        ok: true,
        rewardEligible: true,
        status: 'completed',
        completionState: 'COMPLETED',
        sessionId: session.id,
        task: updatedTaskRes.data ?? null,
        rewardCoins: DAILY_TASK_REWARD_COINS,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to verify ad completion.',
      });
    }
  });

  // --------------------------------------------------------------------------
  // MODULE 3: CLAIM TASK REWARD (250 COINS, ATOMIC & IDEMPOTENT)
  // POST /api/coins/tasks/:taskId/claim
  // --------------------------------------------------------------------------
  router.post('/tasks/:taskId/claim', async (req: CoinsAuthenticatedRequest, res) => {
    try {
      const supabaseAdmin = deps.resolveSupabaseAdmin();
      const fbUser = req.firebaseUser;
      if (!supabaseAdmin || !fbUser) {
        res.status(503).json({ error: 'Database or authentication unavailable.' });
        return;
      }

      const me = await resolveProfileByFirebaseUid(supabaseAdmin, fbUser);
      if (!me) {
        res.status(404).json({ error: 'Profile not found.' });
        return;
      }

      const taskId = req.params.taskId;
      const idempotencyKey =
        typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey.trim() : '';
      const sessionId =
        typeof req.body?.sessionId === 'string' && req.body.sessionId.trim()
          ? req.body.sessionId.trim()
          : null;

      if (!idempotencyKey || idempotencyKey.length < 8) {
        res.status(400).json({
          error: 'A valid idempotencyKey (min 8 chars) is required to claim coins.',
          code: 'INVALID_IDEMPOTENCY_KEY',
        });
        return;
      }

      // 1. Try atomic Postgres RPC first
      const rpcRes = await supabaseAdmin.rpc('claim_daily_task_reward', {
        p_user_id: me.id,
        p_task_id: taskId,
        p_idempotency_key: idempotencyKey,
        p_ad_session_id: sessionId,
      });

      if (!rpcRes.error && rpcRes.data) {
        const rpcData = rpcRes.data as {
          alreadyClaimed?: boolean;
          coins: number;
          awarded: number;
          transactionId: string;
          claimedAt: string;
        };
        res.json({
          ok: true,
          ...rpcData,
        });
        return;
      }

      if (rpcRes.error && !isMissingCoinsSchemaError(rpcRes.error)) {
        const errMsg = rpcRes.error.message || 'Unable to claim task reward.';
        if (errMsg.includes('TASK_ALREADY_CLAIMED')) {
          res.status(409).json({ error: 'Task reward has already been claimed.', code: 'TASK_ALREADY_CLAIMED' });
          return;
        }
        if (errMsg.includes('TASK_EXPIRED')) {
          res.status(410).json({ error: 'Daily task has expired.', code: 'TASK_EXPIRED' });
          return;
        }
        if (errMsg.includes('TASK_NOT_COMPLETED') || errMsg.includes('AD_NOT_COMPLETED')) {
          res.status(400).json({ error: 'Watch and finish the rewarded video before claiming coins.', code: 'TASK_NOT_COMPLETED' });
          return;
        }
        if (errMsg.includes('IDEMPOTENCY_KEY_CONFLICT')) {
          res.status(409).json({ error: 'Idempotency key belongs to another transaction.', code: 'IDEMPOTENCY_KEY_CONFLICT' });
          return;
        }
        if (errMsg.includes('TASK_NOT_FOUND') || errMsg.includes('AD_SESSION_NOT_FOUND')) {
          res.status(404).json({ error: 'Task or ad session was not found.', code: 'NOT_FOUND' });
          return;
        }
        res.status(400).json({ error: errMsg });
        return;
      }

      // 2. Fallback transactional-style CAS path for mocked / legacy test DBs
      const existingTx = await supabaseAdmin
        .from('coin_transactions')
        .select('*')
        .eq('idempotency_key', idempotencyKey)
        .maybeSingle();

      if (existingTx.data) {
        const tx = existingTx.data as CoinTransactionRecord;
        if (tx.user_id !== me.id || tx.source_id !== taskId) {
          res.status(409).json({
            error: 'Idempotency key belongs to another transaction.',
            code: 'IDEMPOTENCY_KEY_CONFLICT',
          });
          return;
        }
        res.json({
          ok: true,
          alreadyClaimed: true,
          coins: tx.balance_after,
          awarded: tx.amount,
          transactionId: tx.id,
          claimedAt: tx.created_at,
        });
        return;
      }

      const taskRes = await supabaseAdmin
        .from('daily_tasks')
        .select('*')
        .eq('id', taskId)
        .eq('user_id', me.id)
        .maybeSingle();
      const task = taskRes.data as DailyTaskRecord | null;
      if (!task) {
        res.status(404).json({ error: 'Task not found.', code: 'TASK_NOT_FOUND' });
        return;
      }
      if (task.status === 'claimed') {
        res.status(409).json({ error: 'Task reward has already been claimed.', code: 'TASK_ALREADY_CLAIMED' });
        return;
      }
      const todayKarachi = getKarachiDateString();
      if (task.status === 'expired' || task.task_date < todayKarachi) {
        res.status(410).json({ error: 'Daily task has expired.', code: 'TASK_EXPIRED' });
        return;
      }
      if (task.status !== 'completed') {
        res.status(400).json({ error: 'Complete the rewarded ad before claiming.', code: 'TASK_NOT_COMPLETED' });
        return;
      }

      const effectiveSessionId = sessionId || task.ad_session_id;
      if (!effectiveSessionId) {
        res.status(400).json({ error: 'Verified ad session is required.', code: 'AD_SESSION_REQUIRED' });
        return;
      }

      const sessRes = await supabaseAdmin
        .from('rewarded_ad_sessions')
        .select('*')
        .eq('id', effectiveSessionId)
        .eq('user_id', me.id)
        .eq('task_id', task.id)
        .maybeSingle();

      const sess = sessRes.data as {
        status: string;
        completion_state: string | null;
        s2s_verified?: boolean;
      } | null;
      if (!sess || sess.status !== 'completed' || sess.completion_state !== 'COMPLETED') {
        res.status(400).json({ error: 'Advertisement completion could not be verified.', code: 'AD_NOT_COMPLETED' });
        return;
      }
      if (isUnityS2SRequired() && !sess.s2s_verified) {
        res.status(403).json({
          error: 'Unity Server-to-Server (S2S) verification is required before claiming.',
          code: 'S2S_VERIFICATION_REQUIRED',
        });
        return;
      }

      const rewardCoins = Math.min(DAILY_TASK_REWARD_COINS, Math.max(1, Number(task.reward_coins || DAILY_TASK_REWARD_COINS)));
      const prevCoins =
        typeof me.coins === 'number' && Number.isFinite(me.coins)
          ? Math.max(0, Math.floor(me.coins))
          : INITIAL_STARTER_COINS;
      const nextCoins = prevCoins + rewardCoins;
      const nowIso = new Date().toISOString();

      const claimedTaskUpdate = await supabaseAdmin
        .from('daily_tasks')
        .update({ status: 'claimed', claimed_at: nowIso, updated_at: nowIso })
        .eq('id', task.id)
        .eq('status', 'completed')
        .select('id')
        .maybeSingle();

      if (!claimedTaskUpdate.data) {
        res.status(409).json({ error: 'Task reward has already been claimed.', code: 'TASK_ALREADY_CLAIMED' });
        return;
      }

      const profUpd = await supabaseAdmin
        .from('profiles')
        .update({ coins: nextCoins, updated_at: nowIso })
        .eq('id', me.id)
        .eq('coins', prevCoins)
        .select('coins')
        .maybeSingle();

      if (profUpd.error || !profUpd.data) {
        await supabaseAdmin
          .from('daily_tasks')
          .update({ status: 'completed', claimed_at: null, updated_at: nowIso })
          .eq('id', task.id);
        res.status(409).json({ error: 'Balance changed concurrently. Please retry.', code: 'BALANCE_CONFLICT' });
        return;
      }

      const txId = crypto.randomUUID();
      await supabaseAdmin.from('coin_transactions').insert({
        id: txId,
        user_id: me.id,
        amount: rewardCoins,
        balance_before: prevCoins,
        balance_after: nextCoins,
        tx_type: 'rewarded_ad',
        source_type: 'daily_task',
        source_id: task.id,
        idempotency_key: idempotencyKey,
        metadata: {
          task_date: task.task_date,
          task_index: task.task_index,
          ad_session_id: effectiveSessionId,
        },
        created_at: nowIso,
      });

      await supabaseAdmin
        .from('rewarded_ad_sessions')
        .update({ status: 'claimed', claimed_at: nowIso })
        .eq('id', effectiveSessionId);

      await supabaseAdmin.from('daily_task_completions').insert({
        task_id: task.id,
        user_id: me.id,
        task_date: task.task_date,
        reward_coins: rewardCoins,
        ad_session_id: effectiveSessionId,
        transaction_id: txId,
        idempotency_key: idempotencyKey,
        completed_at: task.completed_at || nowIso,
        claimed_at: nowIso,
      });

      res.json({
        ok: true,
        alreadyClaimed: false,
        coins: nextCoins,
        awarded: rewardCoins,
        transactionId: txId,
        claimedAt: nowIso,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to claim task reward.',
      });
    }
  });

  // --------------------------------------------------------------------------
  // MODULE 6 & 7: MUTUAL CHAT STREAKS (DM conversations)
  // GET /api/coins/streaks/:conversationId
  // --------------------------------------------------------------------------
  router.get('/streaks/:conversationId', async (req: CoinsAuthenticatedRequest, res) => {
    try {
      const supabaseAdmin = deps.resolveSupabaseAdmin();
      const fbUser = req.firebaseUser;
      if (!supabaseAdmin || !fbUser) {
        res.status(503).json({ error: 'Database or authentication unavailable.' });
        return;
      }

      const me = await resolveProfileByFirebaseUid(supabaseAdmin, fbUser);
      if (!me) {
        res.status(404).json({ error: 'Profile not found.' });
        return;
      }

      const convId = req.params.conversationId;
      const convRes = await supabaseAdmin
        .from('conversations')
        .select('id, type')
        .eq('id', convId)
        .maybeSingle();

      const conv = convRes.data as { id: string; type: string } | null;
      if (!conv || conv.type !== 'dm') {
        res.status(404).json({ error: 'Direct message conversation not found.' });
        return;
      }

      const membersRes = await supabaseAdmin
        .from('conversation_members')
        .select('user_id')
        .eq('conversation_id', convId);

      const memberIds = Array.isArray(membersRes.data)
        ? (membersRes.data as Array<{ user_id: string }>).map((m) => m.user_id).sort()
        : [];

      if (!memberIds.includes(me.id) || memberIds.length < 2) {
        res.status(403).json({ error: 'You are not a participant in this DM.' });
        return;
      }

      const [userAId, userBId] = [memberIds[0], memberIds[1]];
      const todayKarachi = getKarachiDateString();

      const [streakRes, activityRes] = await Promise.all([
        supabaseAdmin
          .from('chat_streaks')
          .select('*')
          .eq('conversation_id', convId)
          .maybeSingle(),
        supabaseAdmin
          .from('chat_streak_daily_activity')
          .select('*')
          .eq('conversation_id', convId)
          .order('activity_date', { ascending: false })
          .limit(35),
      ]);

      let streakRow = streakRes.data as {
        id: string;
        conversation_id: string;
        user_a_id: string;
        user_b_id: string;
        current_streak: number;
        best_streak: number;
        last_qualified_date: string | null;
        streak_started_date: string | null;
        is_purple: boolean;
        status: 'active' | 'pending_today' | 'broken' | 'inactive';
        updated_at: string;
      } | null;

      // Read-time rollover: reset streak to 0 if a full Karachi day has passed without mutual activity
      if (
        streakRow &&
        streakRow.last_qualified_date &&
        streakRow.current_streak > 0 &&
        diffDateDays(streakRow.last_qualified_date, todayKarachi) > 1
      ) {
        const nowIso = new Date().toISOString();
        await supabaseAdmin
          .from('chat_streaks')
          .update({
            current_streak: 0,
            is_purple: false,
            status: 'broken',
            updated_at: nowIso,
          })
          .eq('id', streakRow.id);

        streakRow = {
          ...streakRow,
          current_streak: 0,
          is_purple: false,
          status: 'broken',
          updated_at: nowIso,
        };
      }

      const activityRows = Array.isArray(activityRes.data)
        ? (activityRes.data as Array<{
            activity_date: string;
            user_a_sent_at: string | null;
            user_b_sent_at: string | null;
            qualified: boolean;
            streak_after_day: number | null;
          }>)
        : [];

      const todayRow = activityRows.find((r) => r.activity_date === todayKarachi) ?? null;
      const iAmA = me.id === userAId;
      const iSentToday = Boolean(todayRow && (iAmA ? todayRow.user_a_sent_at : todayRow.user_b_sent_at));
      const peerSentToday = Boolean(todayRow && (iAmA ? todayRow.user_b_sent_at : todayRow.user_a_sent_at));

      const payload: ChatStreakState = {
        conversationId: convId,
        currentStreak: streakRow?.current_streak ?? 0,
        bestStreak: streakRow?.best_streak ?? 0,
        lastQualifiedDate: streakRow?.last_qualified_date ?? null,
        streakStartedDate: streakRow?.streak_started_date ?? null,
        isPurple: (streakRow?.current_streak ?? 0) >= 100 || Boolean(streakRow?.is_purple),
        status: streakRow?.status ?? 'inactive',
        todayDate: todayKarachi,
        iSentToday,
        peerSentToday,
        qualifiedToday: Boolean(todayRow?.qualified),
        historyDays: buildStreakCalendarDays(todayKarachi, me.id, userAId, activityRows, 28),
        updatedAt: streakRow?.updated_at ?? new Date().toISOString(),
      };

      res.json(payload);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load chat streak.',
      });
    }
  });

  // --------------------------------------------------------------------------
  // BATCH SUMMARY OF MY DM STREAKS (for DM list & quick lookup)
  // GET /api/coins/streaks
  // --------------------------------------------------------------------------
  router.get('/streaks', async (req: CoinsAuthenticatedRequest, res) => {
    try {
      const supabaseAdmin = deps.resolveSupabaseAdmin();
      const fbUser = req.firebaseUser;
      if (!supabaseAdmin || !fbUser) {
        res.status(503).json({ error: 'Database or authentication unavailable.' });
        return;
      }

      const me = await resolveProfileByFirebaseUid(supabaseAdmin, fbUser);
      if (!me) {
        res.status(404).json({ error: 'Profile not found.' });
        return;
      }

      const todayKarachi = getKarachiDateString();
      const streaksRes = await supabaseAdmin
        .from('chat_streaks')
        .select('*')
        .or(`user_a_id.eq.${me.id},user_b_id.eq.${me.id}`);

      if (streaksRes.error && isMissingCoinsSchemaError(streaksRes.error)) {
        res.json({ streaks: [] });
        return;
      }
      if (streaksRes.error) throw streaksRes.error;

      const list = Array.isArray(streaksRes.data)
        ? (streaksRes.data as Array<{
            id: string;
            conversation_id: string;
            current_streak: number;
            best_streak: number;
            last_qualified_date: string | null;
            streak_started_date: string | null;
            is_purple: boolean;
            status: 'active' | 'pending_today' | 'broken' | 'inactive';
            updated_at: string;
          }>).map((row) => {
            const expired =
              Boolean(row.last_qualified_date) &&
              row.current_streak > 0 &&
              diffDateDays(row.last_qualified_date!, todayKarachi) > 1;
            const currentStreak = expired ? 0 : row.current_streak;
            return {
              conversationId: row.conversation_id,
              currentStreak,
              bestStreak: row.best_streak,
              lastQualifiedDate: row.last_qualified_date,
              streakStartedDate: row.streak_started_date,
              isPurple: currentStreak >= 100,
              status: expired ? ('broken' as const) : row.status,
              todayDate: todayKarachi,
              updatedAt: row.updated_at,
            };
          })
        : [];

      res.json({ streaks: list });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load chat streaks.',
      });
    }
  });

  return router;
}
