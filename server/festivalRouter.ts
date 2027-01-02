import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ALL_AVATAR_DECORATIONS,
  ALL_PROFILE_EFFECTS,
} from '../src/data/shopCatalog.ts';
import {
  NEW_YEAR_2027_DECORATIONS,
  NEW_YEAR_2027_DECORATION_IDS,
  NEW_YEAR_2027_EFFECTS,
  NEW_YEAR_2027_EFFECT_IDS,
  NEW_YEAR_2027_MISSIONS,
  DEFAULT_FESTIVAL_END_ISO,
  getCurrentFestivalDay,
  getDefaultNewYearFestivalConfig,
  getFestivalMissionUnlockMs,
  isFestivalActive,
  isFestivalExpired,
  isFestivalMissionUnlocked,
  isWithinNewYearPopupWindow,
} from '../src/data/newYear2027Catalog.ts';
import type {
  NewYearFestivalConfig,
  NewYearFestivalState,
  NewYearMissionProgress,
  NewYearRewardRecord,
  OwnerNewYearMetrics,
} from '../src/types/flick.ts';
import { getUtcDateKey } from '../src/lib/dailyLoginReward.ts';
import {
  UNITY_ANDROID_GAME_ID,
  UNITY_REWARDED_PLACEMENT_ID,
  isUnityLiveMonetizationEnabled,
  isUnityTestModeEnabled,
  signAdSessionToken,
  verifyAdSessionToken,
} from './coinsRouter.ts';

export interface FestivalVerifiedUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
  role?: string | null;
}

export interface FestivalAuthenticatedRequest extends Request {
  firebaseUser?: FestivalVerifiedUser;
}

interface StoredMissionState {
  startedAt: string | null;
  completedAt: string | null;
  claimedAt: string | null;
  adSessionId?: string | null;
  adNonce?: string | null;
  adExpiresAt?: string | null;
}

interface FallbackFestivalBlob {
  popupDismissedAt: string | null;
  lastDailyBonusDate: string | null;
  missions: Record<string, StoredMissionState>;
  festivalCoinsEarned: number;
  rewardHistory: NewYearRewardRecord[];
}

const DEFAULT_CONFIG_ID = 'ny_2027';

function isMissingFestivalSchemaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as { code?: unknown; message?: unknown };
  const code = typeof obj.code === 'string' ? obj.code : '';
  const msg = typeof obj.message === 'string' ? obj.message.toLowerCase() : '';
  return (
    code === '42P01' ||
    code === '42703' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    msg.includes('new_year_festival_config') ||
    msg.includes('new_year_festival_progress') ||
    msg.includes('new_year_reward_history') ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

function normalizeConfigRow(raw: Record<string, unknown> | null | undefined): NewYearFestivalConfig {
  const defaults = getDefaultNewYearFestivalConfig();
  if (!raw) return defaults;

  const rawRewards =
    raw.mission_reward_coins && typeof raw.mission_reward_coins === 'object'
      ? (raw.mission_reward_coins as Record<string, unknown>)
      : raw.missionRewardCoins && typeof raw.missionRewardCoins === 'object'
      ? (raw.missionRewardCoins as Record<string, unknown>)
      : {};

  const parseReward = (day: 1 | 2 | 3) => {
    const val = Number(rawRewards[String(day)]);
    return Number.isFinite(val) && val >= 0
      ? Math.min(50_000, Math.round(val))
      : defaults.missionRewardCoins[day];
  };

  const rawOverrides =
    raw.item_overrides && typeof raw.item_overrides === 'object'
      ? (raw.item_overrides as Record<string, unknown>)
      : raw.itemOverrides && typeof raw.itemOverrides === 'object'
      ? (raw.itemOverrides as Record<string, unknown>)
      : {};

  const itemOverrides: NewYearFestivalConfig['itemOverrides'] = { ...defaults.itemOverrides };
  for (const [id, val] of Object.entries(rawOverrides)) {
    if (!itemOverrides[id] || !val || typeof val !== 'object') continue;
    const v = val as Record<string, unknown>;
    const price = Number(v.priceCoins ?? v.price_coins);
    const avail = v.isAvailable ?? v.is_available;
    itemOverrides[id] = {
      priceCoins:
        Number.isFinite(price) && price >= 0
          ? Math.min(1_000_000, Math.round(price))
          : itemOverrides[id].priceCoins,
      isAvailable: typeof avail === 'boolean' ? avail : itemOverrides[id].isAvailable,
    };
  }

  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : defaults.enabled,
    eventName:
      typeof raw.event_name === 'string' && raw.event_name.trim()
        ? raw.event_name.trim().slice(0, 120)
        : typeof raw.eventName === 'string' && raw.eventName.trim()
        ? raw.eventName.trim().slice(0, 120)
        : defaults.eventName,
    startDate:
      typeof raw.start_date === 'string' && !Number.isNaN(Date.parse(raw.start_date))
        ? raw.start_date
        : typeof raw.startDate === 'string' && !Number.isNaN(Date.parse(raw.startDate))
        ? raw.startDate
        : defaults.startDate,
    endDate:
      typeof raw.end_date === 'string' && !Number.isNaN(Date.parse(raw.end_date))
        ? raw.end_date
        : typeof raw.endDate === 'string' && !Number.isNaN(Date.parse(raw.endDate))
        ? raw.endDate
        : defaults.endDate,
    popupEnabled:
      typeof raw.popup_enabled === 'boolean'
        ? raw.popup_enabled
        : typeof raw.popupEnabled === 'boolean'
        ? raw.popupEnabled
        : defaults.popupEnabled,
    popupStartDate:
      typeof raw.popup_start_date === 'string' && !Number.isNaN(Date.parse(raw.popup_start_date))
        ? raw.popup_start_date
        : typeof raw.popupStartDate === 'string' && !Number.isNaN(Date.parse(raw.popupStartDate))
        ? raw.popupStartDate
        : defaults.popupStartDate,
    popupEndDate:
      typeof raw.popup_end_date === 'string' && !Number.isNaN(Date.parse(raw.popup_end_date))
        ? raw.popup_end_date
        : typeof raw.popupEndDate === 'string' && !Number.isNaN(Date.parse(raw.popupEndDate))
        ? raw.popupEndDate
        : defaults.popupEndDate,
    forceShowPopup:
      typeof raw.force_show_popup === 'boolean'
        ? raw.force_show_popup
        : typeof raw.forceShowPopup === 'boolean'
        ? raw.forceShowPopup
        : defaults.forceShowPopup,
    profileOpeningFireworksEnabled:
      typeof raw.profile_opening_fireworks_enabled === 'boolean'
        ? raw.profile_opening_fireworks_enabled
        : typeof raw.profileOpeningFireworksEnabled === 'boolean'
        ? raw.profileOpeningFireworksEnabled
        : defaults.profileOpeningFireworksEnabled,
    dailyBonusCoins:
      Number.isFinite(Number(raw.daily_bonus_coins ?? raw.dailyBonusCoins))
        ? Math.max(0, Math.min(50_000, Math.round(Number(raw.daily_bonus_coins ?? raw.dailyBonusCoins))))
        : defaults.dailyBonusCoins,
    missionRewardCoins: {
      1: parseReward(1),
      2: parseReward(2),
      3: parseReward(3),
    },
    itemOverrides,
    updatedAt:
      typeof raw.updated_at === 'string'
        ? raw.updated_at
        : typeof raw.updatedAt === 'string'
        ? raw.updatedAt
        : defaults.updatedAt,
  };
}

let inMemoryConfigFallback: NewYearFestivalConfig | null = null;

export async function loadNewYearFestivalConfig(supabaseAdmin: SupabaseClient): Promise<{
  config: NewYearFestivalConfig;
  migration060Applied: boolean;
}> {
  try {
    const res = await supabaseAdmin
      .from('new_year_festival_config')
      .select('*')
      .eq('id', DEFAULT_CONFIG_ID)
      .maybeSingle();

    if (!res.error) {
      if (res.data) {
        const row = { ...(res.data as Record<string, unknown>) };
        const LEGACY_JAN3_END_MS = Date.parse('2027-01-03T23:59:59.999Z');
        const rowEndMs = typeof row.end_date === 'string' ? Date.parse(row.end_date) : NaN;
        if (row.updated_by == null && rowEndMs === LEGACY_JAN3_END_MS) {
          row.end_date = DEFAULT_FESTIVAL_END_ISO;
          void supabaseAdmin
            .from('new_year_festival_config')
            .update({ end_date: DEFAULT_FESTIVAL_END_ISO })
            .eq('id', DEFAULT_CONFIG_ID)
            .is('updated_by', null);
        }
        return {
          config: normalizeConfigRow(row),
          migration060Applied: true,
        };
      }
      const defaults = getDefaultNewYearFestivalConfig();
      return { config: defaults, migration060Applied: true };
    }

    if (!isMissingFestivalSchemaError(res.error)) {
      return {
        config: inMemoryConfigFallback ?? getDefaultNewYearFestivalConfig(),
        migration060Applied: false,
      };
    }

    // Fallback: check app_config.feature_flags.newYear2027Config if 060 table doesn't exist
    const appCfg = await supabaseAdmin
      .from('app_config')
      .select('feature_flags')
      .eq('id', 'global')
      .maybeSingle();
    if (!appCfg.error && appCfg.data && typeof appCfg.data.feature_flags === 'object') {
      const ff = appCfg.data.feature_flags as Record<string, unknown>;
      if (ff?.newYear2027Config && typeof ff.newYear2027Config === 'object') {
        const rawCfg = { ...(ff.newYear2027Config as Record<string, unknown>) };
        if (
          rawCfg.endDate === '2027-01-03T23:59:59.999Z' &&
          rawCfg.updatedAt === '2027-01-01T00:00:00.000Z'
        ) {
          rawCfg.endDate = DEFAULT_FESTIVAL_END_ISO;
        }
        return {
          config: normalizeConfigRow(rawCfg),
          migration060Applied: false,
        };
      }
    }

    return {
      config: inMemoryConfigFallback ?? getDefaultNewYearFestivalConfig(),
      migration060Applied: false,
    };
  } catch {
    return {
      config: inMemoryConfigFallback ?? getDefaultNewYearFestivalConfig(),
      migration060Applied: false,
    };
  }
}

export async function saveNewYearFestivalConfig(
  supabaseAdmin: SupabaseClient,
  adminProfileId: string | null,
  patch: Partial<NewYearFestivalConfig>
): Promise<{
  config: NewYearFestivalConfig;
  migration060Applied: boolean;
}> {
  const { config: current, migration060Applied } = await loadNewYearFestivalConfig(supabaseAdmin);
  const nowIso = new Date().toISOString();
  const next = normalizeConfigRow({
    ...current,
    ...patch,
    missionRewardCoins: {
      ...current.missionRewardCoins,
      ...(patch.missionRewardCoins ?? {}),
    },
    itemOverrides: {
      ...current.itemOverrides,
      ...(patch.itemOverrides ?? {}),
    },
    updatedAt: nowIso,
  } as unknown as Record<string, unknown>);

  inMemoryConfigFallback = next;

  if (migration060Applied) {
    const dbRow = {
      id: DEFAULT_CONFIG_ID,
      enabled: next.enabled,
      event_name: next.eventName,
      start_date: next.startDate,
      end_date: next.endDate,
      popup_enabled: next.popupEnabled,
      popup_start_date: next.popupStartDate,
      popup_end_date: next.popupEndDate,
      force_show_popup: next.forceShowPopup,
      profile_opening_fireworks_enabled: next.profileOpeningFireworksEnabled,
      daily_bonus_coins: next.dailyBonusCoins,
      mission_reward_coins: {
        '1': next.missionRewardCoins[1],
        '2': next.missionRewardCoins[2],
        '3': next.missionRewardCoins[3],
      },
      item_overrides: next.itemOverrides,
      updated_by: adminProfileId,
      updated_at: nowIso,
    };

    const up = await supabaseAdmin
      .from('new_year_festival_config')
      .upsert(dbRow, { onConflict: 'id' });
    if (!up.error) {
      // Also sync price overrides cleanly into avatar_decorations / profile_effects if desired
      for (const dec of NEW_YEAR_2027_DECORATIONS) {
        const ov = next.itemOverrides[dec.id];
        if (!ov) continue;
        await supabaseAdmin
          .from('avatar_decorations')
          .update({ price_coins: ov.priceCoins, is_available: ov.isAvailable })
          .eq('id', dec.id);
      }
      for (const fx of NEW_YEAR_2027_EFFECTS) {
        const ov = next.itemOverrides[fx.id];
        if (!ov) continue;
        await supabaseAdmin
          .from('profile_effects')
          .update({ price_coins: ov.priceCoins, is_available: ov.isAvailable })
          .eq('id', fx.id);
      }
      return { config: next, migration060Applied: true };
    }
  }

  // Fallback persistence into app_config.feature_flags
  const existingAppCfg = await supabaseAdmin
    .from('app_config')
    .select('feature_flags')
    .eq('id', 'global')
    .maybeSingle();
  if (!existingAppCfg.error) {
    const ff =
      existingAppCfg.data?.feature_flags && typeof existingAppCfg.data.feature_flags === 'object'
        ? { ...(existingAppCfg.data.feature_flags as Record<string, unknown>) }
        : {};
    await supabaseAdmin
      .from('app_config')
      .update({
        feature_flags: {
          ...ff,
          newYear2027Config: next,
        },
        updated_at: nowIso,
      })
      .eq('id', 'global');
  }

  return { config: next, migration060Applied };
}

function readFallbackFestivalBlob(prefs: unknown): FallbackFestivalBlob {
  const root = prefs && typeof prefs === 'object' ? (prefs as Record<string, unknown>) : {};
  const raw =
    root.festival2027 && typeof root.festival2027 === 'object'
      ? (root.festival2027 as Record<string, unknown>)
      : {};

  const missionsRaw =
    raw.missions && typeof raw.missions === 'object'
      ? (raw.missions as Record<string, unknown>)
      : {};

  const missions: Record<string, StoredMissionState> = {};
  for (const day of ['1', '2', '3']) {
    const m =
      missionsRaw[day] && typeof missionsRaw[day] === 'object'
        ? (missionsRaw[day] as Record<string, unknown>)
        : {};
    missions[day] = {
      startedAt: typeof m.startedAt === 'string' ? m.startedAt : null,
      completedAt: typeof m.completedAt === 'string' ? m.completedAt : null,
      claimedAt: typeof m.claimedAt === 'string' ? m.claimedAt : null,
      adSessionId: typeof m.adSessionId === 'string' ? m.adSessionId : null,
      adNonce: typeof m.adNonce === 'string' ? m.adNonce : null,
      adExpiresAt: typeof m.adExpiresAt === 'string' ? m.adExpiresAt : null,
    };
  }

  return {
    popupDismissedAt: typeof raw.popupDismissedAt === 'string' ? raw.popupDismissedAt : null,
    lastDailyBonusDate: typeof raw.lastDailyBonusDate === 'string' ? raw.lastDailyBonusDate : null,
    missions,
    festivalCoinsEarned:
      typeof raw.festivalCoinsEarned === 'number' && Number.isFinite(raw.festivalCoinsEarned)
        ? Math.max(0, Math.floor(raw.festivalCoinsEarned))
        : 0,
    rewardHistory: Array.isArray(raw.rewardHistory) ? (raw.rewardHistory as NewYearRewardRecord[]) : [],
  };
}

function buildMissionProgressList(
  config: NewYearFestivalConfig,
  storedMissions: Record<string, StoredMissionState>,
  now: Date
): NewYearMissionProgress[] {
  const active = isFestivalActive(config, now);
  const expired = isFestivalExpired(config, now);

  return NEW_YEAR_2027_MISSIONS.map((spec) => {
    const m = storedMissions[String(spec.day)] ?? {
      startedAt: null,
      completedAt: null,
      claimedAt: null,
    };

    const rewardCoins = config.missionRewardCoins[spec.day] ?? spec.defaultRewardCoins;
    const unlockMs = getFestivalMissionUnlockMs(config, spec);
    const unlocked = isFestivalMissionUnlocked(config, spec, now);
    let status: NewYearMissionProgress['status'] = 'locked';

    if (m.claimedAt) {
      status = 'claimed';
    } else if (expired) {
      status = 'expired';
    } else if (!active || !unlocked) {
      status = 'locked';
    } else if (m.completedAt) {
      status = 'completed';
    } else if (!spec.requiresAd && m.startedAt) {
      status = 'in_progress';
    } else {
      status = 'available';
    }

    return {
      day: spec.day,
      startedAt: m.startedAt,
      completedAt: m.completedAt,
      claimedAt: m.claimedAt,
      unlockMode: spec.unlockMode,
      requiresAd: spec.requiresAd,
      unlocksAt: new Date(unlockMs).toISOString(),
      rewardCoins,
      unlockItemId: spec.unlockItemId,
      unlockItemName: spec.unlockItemName,
      unlockItemType: spec.unlockItemType,
      title: spec.title,
      description: spec.description,
      durationSeconds: spec.durationSeconds,
      accentColor: spec.accentColor,
      status,
    };
  });
}

export function createFestivalRouter(deps: {
  authMiddleware: (req: FestivalAuthenticatedRequest, res: Response, next: NextFunction) => Promise<void>;
  resolveSupabaseAdmin: () => SupabaseClient | null;
  isVerifiedPlatformAdmin: (
    user: FestivalVerifiedUser,
    supabaseAdmin: SupabaseClient | null
  ) => boolean | Promise<boolean>;
}) {
  const router = express.Router();
  router.use(deps.authMiddleware);

  async function resolveProfile(supabaseAdmin: SupabaseClient, uid: string) {
    const res = await supabaseAdmin
      .from('profiles')
      .select('id, coins, notification_prefs')
      .eq('firebase_uid', uid)
      .maybeSingle();

    if (!res.error) {
      return {
        row: res.data as Record<string, unknown> | null,
        hasCoinsCol: true,
      };
    }

    const fb = await supabaseAdmin
      .from('profiles')
      .select('id, notification_prefs')
      .eq('firebase_uid', uid)
      .maybeSingle();
    if (fb.error) throw fb.error;
    return {
      row: fb.data as Record<string, unknown> | null,
      hasCoinsCol: false,
    };
  }

  async function loadUserProgress(
    supabaseAdmin: SupabaseClient,
    userId: string,
    prefs: unknown,
    migration060Applied: boolean
  ): Promise<{
    popupDismissedAt: string | null;
    lastDailyBonusDate: string | null;
    missions: Record<string, StoredMissionState>;
    festivalCoinsEarned: number;
    rewardHistory: NewYearRewardRecord[];
    usingTable: boolean;
  }> {
    const blob = readFallbackFestivalBlob(prefs);
    if (!migration060Applied) {
      return { ...blob, usingTable: false };
    }

    const [progRes, histRes] = await Promise.all([
      supabaseAdmin
        .from('new_year_festival_progress')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle(),
      supabaseAdmin
        .from('new_year_reward_history')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(50),
    ]);

    if (progRes.error && isMissingFestivalSchemaError(progRes.error)) {
      return { ...blob, usingTable: false };
    }

    const progRow = progRes.data as Record<string, unknown> | null;
    const rawMissions =
      progRow?.missions && typeof progRow.missions === 'object'
        ? (progRow.missions as Record<string, unknown>)
        : {};
    const missions: Record<string, StoredMissionState> = {};
    for (const day of ['1', '2', '3']) {
      const m =
        rawMissions[day] && typeof rawMissions[day] === 'object'
          ? (rawMissions[day] as Record<string, unknown>)
          : {};
      missions[day] = {
        startedAt: typeof m.startedAt === 'string' ? m.startedAt : blob.missions[day]?.startedAt ?? null,
        completedAt: typeof m.completedAt === 'string' ? m.completedAt : blob.missions[day]?.completedAt ?? null,
        claimedAt: typeof m.claimedAt === 'string' ? m.claimedAt : blob.missions[day]?.claimedAt ?? null,
        adSessionId: typeof m.adSessionId === 'string' ? m.adSessionId : blob.missions[day]?.adSessionId ?? null,
        adNonce: typeof m.adNonce === 'string' ? m.adNonce : blob.missions[day]?.adNonce ?? null,
        adExpiresAt: typeof m.adExpiresAt === 'string' ? m.adExpiresAt : blob.missions[day]?.adExpiresAt ?? null,
      };
    }

    const rewardHistory: NewYearRewardRecord[] = Array.isArray(histRes.data)
      ? histRes.data.map((r: Record<string, unknown>) => ({
          id: String(r.id),
          userId: String(r.user_id),
          rewardType: r.reward_type as NewYearRewardRecord['rewardType'],
          missionDay: typeof r.mission_day === 'number' ? r.mission_day : null,
          coinsAwarded: Number(r.coins_awarded ?? 0),
          unlockedItemType: (r.unlocked_item_type as 'decoration' | 'effect' | null) ?? null,
          unlockedItemId: typeof r.unlocked_item_id === 'string' ? r.unlocked_item_id : null,
          transactionId: typeof r.transaction_id === 'string' ? r.transaction_id : null,
          title: String(r.title ?? ''),
          createdAt: String(r.created_at ?? new Date().toISOString()),
        }))
      : blob.rewardHistory;

    return {
      popupDismissedAt:
        typeof progRow?.popup_dismissed_at === 'string'
          ? progRow.popup_dismissed_at
          : blob.popupDismissedAt,
      lastDailyBonusDate:
        typeof progRow?.last_daily_bonus_date === 'string'
          ? progRow.last_daily_bonus_date
          : blob.lastDailyBonusDate,
      missions,
      festivalCoinsEarned:
        typeof progRow?.festival_coins_earned === 'number'
          ? progRow.festival_coins_earned
          : blob.festivalCoinsEarned,
      rewardHistory,
      usingTable: true,
    };
  }

  async function saveUserProgress(
    supabaseAdmin: SupabaseClient,
    userId: string,
    existingPrefs: unknown,
    next: {
      popupDismissedAt: string | null;
      lastDailyBonusDate: string | null;
      missions: Record<string, StoredMissionState>;
      festivalCoinsEarned: number;
      rewardHistory: NewYearRewardRecord[];
    },
    usingTable: boolean
  ) {
    const nowIso = new Date().toISOString();
    if (usingTable) {
      await supabaseAdmin.from('new_year_festival_progress').upsert(
        {
          user_id: userId,
          popup_dismissed_at: next.popupDismissedAt,
          last_daily_bonus_date: next.lastDailyBonusDate,
          missions: next.missions,
          festival_coins_earned: next.festivalCoinsEarned,
          updated_at: nowIso,
        },
        { onConflict: 'user_id' }
      );
      return;
    }

    const prefsObj =
      existingPrefs && typeof existingPrefs === 'object'
        ? { ...(existingPrefs as Record<string, unknown>) }
        : {};
    await supabaseAdmin
      .from('profiles')
      .update({
        notification_prefs: {
          ...prefsObj,
          festival2027: {
            popupDismissedAt: next.popupDismissedAt,
            lastDailyBonusDate: next.lastDailyBonusDate,
            missions: next.missions,
            festivalCoinsEarned: next.festivalCoinsEarned,
            rewardHistory: next.rewardHistory.slice(0, 50),
          },
        },
        updated_at: nowIso,
      })
      .eq('id', userId);
  }

  async function loadOwnedNyItems(supabaseAdmin: SupabaseClient, userId: string, prefs: unknown) {
    const ids = new Set<string>();
    const [decRes, fxRes] = await Promise.all([
      supabaseAdmin
        .from('user_decorations')
        .select('decoration_id')
        .eq('user_id', userId)
        .in('decoration_id', [...NEW_YEAR_2027_DECORATION_IDS]),
      supabaseAdmin
        .from('user_profile_effects')
        .select('effect_id')
        .eq('user_id', userId)
        .in('effect_id', [...NEW_YEAR_2027_EFFECT_IDS]),
    ]);

    if (!decRes.error && Array.isArray(decRes.data)) {
      for (const r of decRes.data) ids.add(String(r.decoration_id));
    }
    if (!fxRes.error && Array.isArray(fxRes.data)) {
      for (const r of fxRes.data) ids.add(String(r.effect_id));
    }

    const root = prefs && typeof prefs === 'object' ? (prefs as Record<string, unknown>) : {};
    const shopRaw = root.shop && typeof root.shop === 'object' ? (root.shop as Record<string, unknown>) : {};
    if (Array.isArray(shopRaw.owned_decorations)) {
      for (const r of shopRaw.owned_decorations as Array<Record<string, unknown>>) {
        const dId = String(r?.decoration_id ?? '');
        if ((NEW_YEAR_2027_DECORATION_IDS as readonly string[]).includes(dId)) ids.add(dId);
      }
    }
    if (Array.isArray(shopRaw.owned_profile_effects)) {
      for (const r of shopRaw.owned_profile_effects as Array<Record<string, unknown>>) {
        const eId = String(r?.effect_id ?? '');
        if ((NEW_YEAR_2027_EFFECT_IDS as readonly string[]).includes(eId)) ids.add(eId);
      }
    }
    return [...ids];
  }

  async function buildStateForUser(supabaseAdmin: SupabaseClient, firebaseUid: string): Promise<NewYearFestivalState | null> {
    const [{ config, migration060Applied }, { row: profileRow, hasCoinsCol }] = await Promise.all([
      loadNewYearFestivalConfig(supabaseAdmin),
      resolveProfile(supabaseAdmin, firebaseUid),
    ]);

    if (!profileRow || typeof profileRow.id !== 'string') return null;

    const userId = profileRow.id;
    const now = new Date();
    const todayUtc = getUtcDateKey(now);
    const prog = await loadUserProgress(supabaseAdmin, userId, profileRow.notification_prefs, migration060Applied);
    const unlockedItemIds = await loadOwnedNyItems(supabaseAdmin, userId, profileRow.notification_prefs);

    const active = isFestivalActive(config, now);
    const expired = isFestivalExpired(config, now);
    const currentDay = getCurrentFestivalDay(config, now);

    const inPopupWindow = isWithinNewYearPopupWindow(config, now);
    const shouldShowPopup = Boolean(
      inPopupWindow && (config.forceShowPopup || !prog.popupDismissedAt)
    );

    const shopBlob =
      profileRow.notification_prefs &&
      typeof profileRow.notification_prefs === 'object' &&
      typeof (profileRow.notification_prefs as Record<string, unknown>).shop === 'object'
        ? ((profileRow.notification_prefs as Record<string, unknown>).shop as Record<string, unknown>)
        : {};
    const balance = hasCoinsCol && typeof profileRow.coins === 'number'
      ? profileRow.coins
      : typeof shopBlob.coins === 'number'
      ? shopBlob.coins
      : 0;

    return {
      config,
      isActive: active,
      isExpired: expired,
      currentDay,
      shouldShowPopup,
      popupDismissedAt: prog.popupDismissedAt,
      lastDailyBonusDate: prog.lastDailyBonusDate,
      canClaimDailyBonusToday: active && config.dailyBonusCoins > 0 && prog.lastDailyBonusDate !== todayUtc,
      missions: buildMissionProgressList(config, prog.missions, now),
      rewardHistory: prog.rewardHistory,
      festivalCoinsEarned: prog.festivalCoinsEarned,
      unlockedItemIds,
      balance,
      migration060Applied,
    };
  }

  router.get('/state', async (req: FestivalAuthenticatedRequest, res) => {
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    try {
      const state = await buildStateForUser(supabaseAdmin, req.firebaseUser!.uid);
      if (!state) {
        res.status(404).json({ error: 'Player profile not found.' });
        return;
      }
      res.json(state);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load New Year 2027 festival state.',
      });
    }
  });

  router.post('/popup/dismiss', async (req: FestivalAuthenticatedRequest, res) => {
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    try {
      const [{ config, migration060Applied }, { row: profileRow }] = await Promise.all([
        loadNewYearFestivalConfig(supabaseAdmin),
        resolveProfile(supabaseAdmin, req.firebaseUser!.uid),
      ]);
      if (!profileRow || typeof profileRow.id !== 'string') {
        res.status(404).json({ error: 'Player profile not found.' });
        return;
      }
      const userId = profileRow.id;
      const prog = await loadUserProgress(supabaseAdmin, userId, profileRow.notification_prefs, migration060Applied);
      const dismissedAt = prog.popupDismissedAt || new Date().toISOString();

      await saveUserProgress(
        supabaseAdmin,
        userId,
        profileRow.notification_prefs,
        {
          popupDismissedAt: dismissedAt,
          lastDailyBonusDate: prog.lastDailyBonusDate,
          missions: prog.missions,
          festivalCoinsEarned: prog.festivalCoinsEarned,
          rewardHistory: prog.rewardHistory,
        },
        prog.usingTable
      );

      res.json({ ok: true, popupDismissedAt: dismissedAt, eventName: config.eventName });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to dismiss festival popup.',
      });
    }
  });

  router.post('/missions/:day/start', async (req: FestivalAuthenticatedRequest, res) => {
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const day = Number(req.params.day);
    const spec = NEW_YEAR_2027_MISSIONS.find((m) => m.day === day);
    if (!spec) {
      res.status(400).json({ error: 'This festival mission is not active.' });
      return;
    }
    if (spec.requiresAd) {
      res.status(400).json({ error: 'Watch a full rewarded video ad on Android to unlock this mission.' });
      return;
    }

    try {
      const [{ config, migration060Applied }, { row: profileRow }] = await Promise.all([
        loadNewYearFestivalConfig(supabaseAdmin),
        resolveProfile(supabaseAdmin, req.firebaseUser!.uid),
      ]);
      if (!profileRow || typeof profileRow.id !== 'string') {
        res.status(404).json({ error: 'Player profile not found.' });
        return;
      }
      const now = new Date();
      if (!isFestivalActive(config, now)) {
        res.status(400).json({ error: 'Flick Chat New Year Festival 2027 is not currently active.' });
        return;
      }
      if (!isFestivalMissionUnlocked(config, spec, now)) {
        res.status(400).json({ error: `Day ${day} mission unlocks tomorrow.` });
        return;
      }

      const userId = profileRow.id;
      const prog = await loadUserProgress(supabaseAdmin, userId, profileRow.notification_prefs, migration060Applied);
      const currentMission = prog.missions[String(day)] ?? { startedAt: null, completedAt: null, claimedAt: null };
      if (!currentMission.startedAt && !currentMission.claimedAt) {
        prog.missions[String(day)] = {
          ...currentMission,
          startedAt: now.toISOString(),
        };
        await saveUserProgress(supabaseAdmin, userId, profileRow.notification_prefs, prog, prog.usingTable);
      }

      const state = await buildStateForUser(supabaseAdmin, req.firebaseUser!.uid);
      res.json({ ok: true, state });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to start mission.',
      });
    }
  });

  router.post('/missions/:day/ad-session', async (req: FestivalAuthenticatedRequest, res) => {
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const day = Number(req.params.day);
    const spec = NEW_YEAR_2027_MISSIONS.find((m) => m.day === day);
    if (!spec) {
      res.status(404).json({ error: 'Festival mission not found.' });
      return;
    }
    if (!spec.requiresAd) {
      res.status(400).json({ error: 'This festival mission does not require a rewarded ad.' });
      return;
    }

    const platform = typeof req.body?.platform === 'string' ? req.body.platform.trim() : 'android';
    if (platform !== 'android') {
      res.status(422).json({
        error: 'Unity Rewarded Ads require the native FLICK CHAT Android app.',
        code: 'UNSUPPORTED_PLATFORM',
      });
      return;
    }

    try {
      const [{ config, migration060Applied }, { row: profileRow }] = await Promise.all([
        loadNewYearFestivalConfig(supabaseAdmin),
        resolveProfile(supabaseAdmin, req.firebaseUser!.uid),
      ]);
      if (!profileRow || typeof profileRow.id !== 'string') {
        res.status(404).json({ error: 'Player profile not found.' });
        return;
      }

      const now = new Date();
      if (!isFestivalActive(config, now)) {
        res.status(400).json({ error: 'Flick Chat New Year Festival 2027 is not currently active.' });
        return;
      }
      if (!isFestivalMissionUnlocked(config, spec, now)) {
        res.status(400).json({
          error: 'This decoration mission unlocks tomorrow (Jan 3).',
          code: 'MISSION_LOCKED_UNTIL_TOMORROW',
        });
        return;
      }

      const userId = profileRow.id;
      const prog = await loadUserProgress(supabaseAdmin, userId, profileRow.notification_prefs, migration060Applied);
      const currentMission = prog.missions[String(day)] ?? { startedAt: null, completedAt: null, claimedAt: null };
      if (currentMission.claimedAt) {
        res.status(409).json({ error: 'Mission reward has already been claimed.', code: 'ALREADY_CLAIMED' });
        return;
      }
      if (currentMission.completedAt) {
        res.status(409).json({ error: 'Mission ad already verified — tap Claim Reward.', code: 'ALREADY_COMPLETED' });
        return;
      }

      const sessionId = crypto.randomUUID();
      const nonce = crypto.randomBytes(16).toString('hex');
      const expiresAt = new Date(now.getTime() + 5 * 60 * 1000).toISOString();
      const sessionToken = signAdSessionToken({
        sessionId,
        userId,
        taskId: spec.id,
        nonce,
        expiresAt,
      });

      prog.missions[String(day)] = {
        ...currentMission,
        startedAt: currentMission.startedAt || now.toISOString(),
        adSessionId: sessionId,
        adNonce: nonce,
        adExpiresAt: expiresAt,
      };
      await saveUserProgress(supabaseAdmin, userId, profileRow.notification_prefs, prog, prog.usingTable);

      res.status(201).json({
        sessionId,
        taskId: spec.id,
        provider: 'unity_ads',
        gameId: UNITY_ANDROID_GAME_ID,
        placementId: UNITY_REWARDED_PLACEMENT_ID,
        testMode: isUnityTestModeEnabled(),
        liveMonetizationEnabled: isUnityLiveMonetizationEnabled(),
        expiresAt,
        sessionToken,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to start festival ad session.',
      });
    }
  });

  router.post('/missions/:day/ad-complete', async (req: FestivalAuthenticatedRequest, res) => {
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const day = Number(req.params.day);
    const spec = NEW_YEAR_2027_MISSIONS.find((m) => m.day === day);
    if (!spec || !spec.requiresAd) {
      res.status(400).json({ error: 'Rewarded ad verification is not valid for this mission.' });
      return;
    }

    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
    const sessionToken = typeof req.body?.sessionToken === 'string' ? req.body.sessionToken.trim() : '';
    const completionState = String(req.body?.completionState ?? '').trim().toUpperCase();
    const placementId = typeof req.body?.placementId === 'string' ? req.body.placementId.trim() : '';

    if (!sessionId || !sessionToken) {
      res.status(400).json({ error: 'Valid ad session credentials are required.', rewardEligible: false });
      return;
    }

    try {
      const [{ config, migration060Applied }, { row: profileRow }] = await Promise.all([
        loadNewYearFestivalConfig(supabaseAdmin),
        resolveProfile(supabaseAdmin, req.firebaseUser!.uid),
      ]);
      if (!profileRow || typeof profileRow.id !== 'string') {
        res.status(404).json({ error: 'Player profile not found.' });
        return;
      }

      const now = new Date();
      if (!isFestivalActive(config, now)) {
        res.status(400).json({ error: 'Festival has ended.', rewardEligible: false });
        return;
      }

      const userId = profileRow.id;
      const prog = await loadUserProgress(supabaseAdmin, userId, profileRow.notification_prefs, migration060Applied);
      const currentMission = prog.missions[String(day)] ?? { startedAt: null, completedAt: null, claimedAt: null };

      if (currentMission.claimedAt || currentMission.completedAt) {
        const state = await buildStateForUser(supabaseAdmin, req.firebaseUser!.uid);
        res.json({ ok: true, rewardEligible: true, state });
        return;
      }

      if (
        !currentMission.adSessionId ||
        currentMission.adSessionId !== sessionId ||
        !currentMission.adNonce ||
        !currentMission.adExpiresAt
      ) {
        res.status(404).json({ error: 'Festival ad session not found.', rewardEligible: false });
        return;
      }

      const validToken = verifyAdSessionToken(
        {
          sessionId,
          userId,
          taskId: spec.id,
          nonce: currentMission.adNonce,
          expiresAt: currentMission.adExpiresAt,
        },
        sessionToken
      );
      if (!validToken) {
        res.status(403).json({ error: 'Invalid ad session verification token.', rewardEligible: false });
        return;
      }

      if (Date.parse(currentMission.adExpiresAt) <= now.getTime()) {
        res.status(410).json({ error: 'Ad session expired. Please watch the ad again.', rewardEligible: false });
        return;
      }

      if (placementId && placementId !== UNITY_REWARDED_PLACEMENT_ID) {
        res.status(400).json({ error: 'Placement mismatch.', rewardEligible: false });
        return;
      }

      if (completionState !== 'COMPLETED') {
        prog.missions[String(day)] = {
          ...currentMission,
          adSessionId: null,
          adNonce: null,
          adExpiresAt: null,
        };
        await saveUserProgress(supabaseAdmin, userId, profileRow.notification_prefs, prog, prog.usingTable);
        res.json({
          ok: true,
          rewardEligible: false,
          message: 'Advertisement was closed before completion. Watch the full ad to unlock Diamond Blue 2027.',
        });
        return;
      }

      prog.missions[String(day)] = {
        ...currentMission,
        completedAt: now.toISOString(),
        adNonce: null,
      };
      await saveUserProgress(supabaseAdmin, userId, profileRow.notification_prefs, prog, prog.usingTable);

      const state = await buildStateForUser(supabaseAdmin, req.firebaseUser!.uid);
      res.json({ ok: true, rewardEligible: true, state });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to verify festival ad completion.',
      });
    }
  });

  router.post('/missions/:day/complete', async (req: FestivalAuthenticatedRequest, res) => {
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const day = Number(req.params.day);
    const spec = NEW_YEAR_2027_MISSIONS.find((m) => m.day === day);
    if (!spec) {
      res.status(404).json({ error: 'Mission specification not found.' });
      return;
    }
    if (spec.requiresAd) {
      res.status(400).json({ error: 'Watch and complete the rewarded video ad on Android first.' });
      return;
    }

    try {
      const [{ config, migration060Applied }, { row: profileRow }] = await Promise.all([
        loadNewYearFestivalConfig(supabaseAdmin),
        resolveProfile(supabaseAdmin, req.firebaseUser!.uid),
      ]);
      if (!profileRow || typeof profileRow.id !== 'string') {
        res.status(404).json({ error: 'Player profile not found.' });
        return;
      }
      const now = new Date();
      if (!isFestivalActive(config, now)) {
        res.status(400).json({ error: 'Festival has ended.' });
        return;
      }

      const userId = profileRow.id;
      const prog = await loadUserProgress(supabaseAdmin, userId, profileRow.notification_prefs, migration060Applied);
      const currentMission = prog.missions[String(day)] ?? { startedAt: null, completedAt: null, claimedAt: null };

      if (currentMission.claimedAt || currentMission.completedAt) {
        const state = await buildStateForUser(supabaseAdmin, req.firebaseUser!.uid);
        res.json({ ok: true, state });
        return;
      }

      if (!currentMission.startedAt) {
        res.status(400).json({ error: 'Start the mission timer before completing it.' });
        return;
      }

      const startedMs = Date.parse(currentMission.startedAt);
      const elapsedSec = Math.floor((now.getTime() - startedMs) / 1000);
      if (spec.timed && elapsedSec < spec.durationSeconds) {
        const remaining = spec.durationSeconds - Math.max(0, elapsedSec);
        res.status(400).json({
          error: `Mission timer still running (${remaining}s remaining).`,
          remainingSeconds: remaining,
        });
        return;
      }

      prog.missions[String(day)] = {
        ...currentMission,
        completedAt: now.toISOString(),
      };
      await saveUserProgress(supabaseAdmin, userId, profileRow.notification_prefs, prog, prog.usingTable);

      const state = await buildStateForUser(supabaseAdmin, req.firebaseUser!.uid);
      res.json({ ok: true, state });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to verify mission completion.',
      });
    }
  });

  router.post('/missions/:day/claim', async (req: FestivalAuthenticatedRequest, res) => {
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const day = Number(req.params.day) as 1 | 2 | 3;
    const spec = NEW_YEAR_2027_MISSIONS.find((m) => m.day === day);
    if (!spec) {
      res.status(400).json({ error: 'This festival mission is not active.' });
      return;
    }

    try {
      const [{ config, migration060Applied }, { row: profileRow, hasCoinsCol }] = await Promise.all([
        loadNewYearFestivalConfig(supabaseAdmin),
        resolveProfile(supabaseAdmin, req.firebaseUser!.uid),
      ]);
      if (!profileRow || typeof profileRow.id !== 'string') {
        res.status(404).json({ error: 'Player profile not found.' });
        return;
      }
      const now = new Date();
      if (!isFestivalActive(config, now)) {
        res.status(400).json({ error: 'Festival rewards are disabled because the festival is not active.' });
        return;
      }
      const userId = profileRow.id;
      const prog = await loadUserProgress(supabaseAdmin, userId, profileRow.notification_prefs, migration060Applied);
      const currentMission = prog.missions[String(day)] ?? { startedAt: null, completedAt: null, claimedAt: null };

      if (currentMission.claimedAt) {
        res.status(409).json({ error: `Day ${day} festival reward already claimed.`, code: 'ALREADY_CLAIMED' });
        return;
      }
      if (!currentMission.completedAt) {
        res.status(400).json({ error: 'Please complete the verified mission task first.' });
        return;
      }

      const rewardCoins = Math.max(0, Math.round(config.missionRewardCoins[day] ?? spec.defaultRewardCoins));
      const nowIso = now.toISOString();
      const idempotencyKey = `ny2027_mission_${userId}_day_${day}`;

      const prefsObj =
        profileRow.notification_prefs && typeof profileRow.notification_prefs === 'object'
          ? { ...(profileRow.notification_prefs as Record<string, unknown>) }
          : {};
      const shopBlob =
        prefsObj.shop && typeof prefsObj.shop === 'object'
          ? { ...(prefsObj.shop as Record<string, unknown>) }
          : {};

      const currentCoins =
        hasCoinsCol && typeof profileRow.coins === 'number'
          ? profileRow.coins
          : typeof shopBlob.coins === 'number'
          ? shopBlob.coins
          : 0;
      const nextCoins = currentCoins + rewardCoins;

      let transactionId: string | null = null;
      if (rewardCoins > 0) {
        if (hasCoinsCol) {
          const updCoins = await supabaseAdmin
            .from('profiles')
            .update({ coins: nextCoins, updated_at: nowIso })
            .eq('id', userId)
            .eq('coins', currentCoins)
            .select('coins')
            .single();
          if (updCoins.error || !updCoins.data) {
            res.status(409).json({ error: 'Coin balance updated concurrently. Please retry.' });
            return;
          }
          const txIns = await supabaseAdmin
            .from('coin_transactions')
            .insert({
              user_id: userId,
              amount: rewardCoins,
              balance_before: currentCoins,
              balance_after: nextCoins,
              tx_type: 'daily_task',
              source_type: 'festival_reward',
              source_id: spec.id,
              idempotency_key: idempotencyKey,
              metadata: {
                festival: 'new_year_2027',
                missionDay: day,
                unlockedItemId: spec.unlockItemId,
              },
            })
            .select('id')
            .maybeSingle();
          if (!txIns.error && txIns.data?.id) {
            transactionId = String(txIns.data.id);
          }
        }
      }

      // Grant unlocked decoration or effect permanently without charging coins
      if (spec.unlockItemType === 'decoration') {
        const decCheck = await supabaseAdmin
          .from('user_decorations')
          .select('id')
          .eq('user_id', userId)
          .eq('decoration_id', spec.unlockItemId)
          .maybeSingle();
        if (!decCheck.error && !decCheck.data) {
          await supabaseAdmin.from('user_decorations').insert({
            user_id: userId,
            decoration_id: spec.unlockItemId,
            purchase_price: 0,
            purchased_at: nowIso,
          });
        }
        // Mirror into fallback blob if DB tables missing
        if (decCheck.error) {
          const existingOwned = Array.isArray(shopBlob.owned_decorations)
            ? (shopBlob.owned_decorations as Array<Record<string, unknown>>)
            : [];
          if (!existingOwned.some((d) => d.decoration_id === spec.unlockItemId)) {
            prefsObj.shop = {
              ...shopBlob,
              coins: nextCoins,
              owned_decorations: [
                ...existingOwned,
                { decoration_id: spec.unlockItemId, purchase_price: 0, purchased_at: nowIso },
              ],
            };
          }
        }
      } else {
        const fxCheck = await supabaseAdmin
          .from('user_profile_effects')
          .select('id')
          .eq('user_id', userId)
          .eq('effect_id', spec.unlockItemId)
          .maybeSingle();
        if (!fxCheck.error && !fxCheck.data) {
          await supabaseAdmin.from('user_profile_effects').insert({
            user_id: userId,
            effect_id: spec.unlockItemId,
            purchase_price: 0,
            purchased_at: nowIso,
          });
        }
      }

      prog.missions[String(day)] = {
        ...currentMission,
        claimedAt: nowIso,
      };
      prog.festivalCoinsEarned += rewardCoins;

      const rewardRecord: NewYearRewardRecord = {
        id: idempotencyKey,
        userId,
        rewardType: 'mission_reward',
        missionDay: day,
        coinsAwarded: rewardCoins,
        unlockedItemType: spec.unlockItemType,
        unlockedItemId: spec.unlockItemId,
        transactionId,
        title: `${spec.title} (+${rewardCoins} Coins & ${spec.unlockItemName})`,
        createdAt: nowIso,
      };
      prog.rewardHistory = [rewardRecord, ...prog.rewardHistory].slice(0, 50);

      if (prog.usingTable) {
        await supabaseAdmin.from('new_year_reward_history').insert({
          user_id: userId,
          reward_type: 'mission_reward',
          mission_day: day,
          coins_awarded: rewardCoins,
          unlocked_item_type: spec.unlockItemType,
          unlocked_item_id: spec.unlockItemId,
          transaction_id: transactionId,
          idempotency_key: idempotencyKey,
          title: rewardRecord.title,
          created_at: nowIso,
        });
      }

      // If no coins column or fallback shop update needed, persist shop blob cleanly
      if (!hasCoinsCol || prefsObj.shop) {
        await supabaseAdmin
          .from('profiles')
          .update({
            notification_prefs: prefsObj,
            updated_at: nowIso,
          })
          .eq('id', userId);
      }

      await saveUserProgress(supabaseAdmin, userId, prefsObj, prog, prog.usingTable);

      const state = await buildStateForUser(supabaseAdmin, req.firebaseUser!.uid);
      res.json({
        ok: true,
        rewardCoins,
        unlockedItemId: spec.unlockItemId,
        unlockedItemName: spec.unlockItemName,
        state,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to claim mission reward.',
      });
    }
  });

  router.post('/daily-bonus/claim', async (req: FestivalAuthenticatedRequest, res) => {
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    try {
      const [{ config, migration060Applied }, { row: profileRow, hasCoinsCol }] = await Promise.all([
        loadNewYearFestivalConfig(supabaseAdmin),
        resolveProfile(supabaseAdmin, req.firebaseUser!.uid),
      ]);
      if (!profileRow || typeof profileRow.id !== 'string') {
        res.status(404).json({ error: 'Player profile not found.' });
        return;
      }

      const now = new Date();
      if (!isFestivalActive(config, now)) {
        res.status(400).json({ error: 'Festival daily bonus is unavailable outside festival dates.' });
        return;
      }

      const bonusCoins = Math.max(0, Math.round(config.dailyBonusCoins));
      if (bonusCoins <= 0) {
        res.status(400).json({ error: 'Daily festival coin bonus is currently disabled.' });
        return;
      }

      const userId = profileRow.id;
      const todayUtc = getUtcDateKey(now);
      const prog = await loadUserProgress(supabaseAdmin, userId, profileRow.notification_prefs, migration060Applied);
      if (prog.lastDailyBonusDate === todayUtc) {
        res.status(409).json({ error: "You have already claimed today's New Year daily bonus.", code: 'ALREADY_CLAIMED' });
        return;
      }

      const nowIso = now.toISOString();
      const idempotencyKey = `ny2027_daily_${userId}_${todayUtc}`;

      const prefsObj =
        profileRow.notification_prefs && typeof profileRow.notification_prefs === 'object'
          ? { ...(profileRow.notification_prefs as Record<string, unknown>) }
          : {};
      const shopBlob =
        prefsObj.shop && typeof prefsObj.shop === 'object'
          ? { ...(prefsObj.shop as Record<string, unknown>) }
          : {};
      const currentCoins =
        hasCoinsCol && typeof profileRow.coins === 'number'
          ? profileRow.coins
          : typeof shopBlob.coins === 'number'
          ? shopBlob.coins
          : 0;
      const nextCoins = currentCoins + bonusCoins;

      let transactionId: string | null = null;
      if (hasCoinsCol) {
        const updCoins = await supabaseAdmin
          .from('profiles')
          .update({ coins: nextCoins, updated_at: nowIso })
          .eq('id', userId)
          .eq('coins', currentCoins)
          .select('coins')
          .single();
        if (updCoins.error || !updCoins.data) {
          res.status(409).json({ error: 'Coin balance changed during claim. Please try again.' });
          return;
        }
        const txIns = await supabaseAdmin
          .from('coin_transactions')
          .insert({
            user_id: userId,
            amount: bonusCoins,
            balance_before: currentCoins,
            balance_after: nextCoins,
            tx_type: 'daily_bonus',
            source_type: 'festival_reward',
            source_id: `daily_${todayUtc}`,
            idempotency_key: idempotencyKey,
            metadata: { festival: 'new_year_2027', utcDate: todayUtc },
          })
          .select('id')
          .maybeSingle();
        if (!txIns.error && txIns.data?.id) {
          transactionId = String(txIns.data.id);
        }
      } else {
        prefsObj.shop = { ...shopBlob, coins: nextCoins };
        await supabaseAdmin
          .from('profiles')
          .update({ notification_prefs: prefsObj, updated_at: nowIso })
          .eq('id', userId);
      }

      prog.lastDailyBonusDate = todayUtc;
      prog.festivalCoinsEarned += bonusCoins;
      const rewardRecord: NewYearRewardRecord = {
        id: idempotencyKey,
        userId,
        rewardType: 'daily_bonus',
        missionDay: null,
        coinsAwarded: bonusCoins,
        unlockedItemType: null,
        unlockedItemId: null,
        transactionId,
        title: `New Year Daily Gift (${todayUtc})`,
        createdAt: nowIso,
      };
      prog.rewardHistory = [rewardRecord, ...prog.rewardHistory].slice(0, 50);

      if (prog.usingTable) {
        await supabaseAdmin.from('new_year_reward_history').insert({
          user_id: userId,
          reward_type: 'daily_bonus',
          mission_day: null,
          coins_awarded: bonusCoins,
          unlocked_item_type: null,
          unlocked_item_id: null,
          transaction_id: transactionId,
          idempotency_key: idempotencyKey,
          title: rewardRecord.title,
          created_at: nowIso,
        });
      }

      await saveUserProgress(supabaseAdmin, userId, prefsObj, prog, prog.usingTable);
      const state = await buildStateForUser(supabaseAdmin, req.firebaseUser!.uid);
      res.json({ ok: true, bonusCoins, state });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to claim daily festival bonus.',
      });
    }
  });

  // ── Owner / Platform Admin Event Management Endpoints ─────────────────────

  async function loadOwnerMetrics(supabaseAdmin: SupabaseClient): Promise<OwnerNewYearMetrics> {
    const breakdownMap = new Map<
      string,
      { itemId: string; itemType: 'decoration' | 'effect'; purchasesCount: number; coinsVolume: number }
    >();
    for (const id of NEW_YEAR_2027_DECORATION_IDS) {
      breakdownMap.set(id, { itemId: id, itemType: 'decoration', purchasesCount: 0, coinsVolume: 0 });
    }
    for (const id of NEW_YEAR_2027_EFFECT_IDS) {
      breakdownMap.set(id, { itemId: id, itemType: 'effect', purchasesCount: 0, coinsVolume: 0 });
    }

    let totalPurchases = 0;
    let totalCoinsSpent = 0;
    let completedMissionsCount = 0;
    let claimedMissionsCount = 0;
    let dailyChallenge2Completions = 0;

    const [decRes, fxRes, progRes, challengeRes] = await Promise.all([
      supabaseAdmin
        .from('user_decorations')
        .select('decoration_id, purchase_price')
        .in('decoration_id', [...NEW_YEAR_2027_DECORATION_IDS]),
      supabaseAdmin
        .from('user_profile_effects')
        .select('effect_id, purchase_price')
        .in('effect_id', [...NEW_YEAR_2027_EFFECT_IDS]),
      supabaseAdmin.from('new_year_festival_progress').select('missions'),
      supabaseAdmin
        .from('daily_tasks')
        .select('id, status')
        .eq('task_index', 2)
        .in('status', ['completed', 'claimed']),
    ]);

    if (!decRes.error && Array.isArray(decRes.data)) {
      for (const row of decRes.data) {
        const entry = breakdownMap.get(String(row.decoration_id));
        const price = Number(row.purchase_price ?? 0);
        if (entry && price > 0) {
          entry.purchasesCount += 1;
          entry.coinsVolume += price;
          totalPurchases += 1;
          totalCoinsSpent += price;
        }
      }
    }

    if (!fxRes.error && Array.isArray(fxRes.data)) {
      for (const row of fxRes.data) {
        const entry = breakdownMap.get(String(row.effect_id));
        const price = Number(row.purchase_price ?? 0);
        if (entry && price > 0) {
          entry.purchasesCount += 1;
          entry.coinsVolume += price;
          totalPurchases += 1;
          totalCoinsSpent += price;
        }
      }
    }

    if (!progRes.error && Array.isArray(progRes.data)) {
      for (const row of progRes.data) {
        const mMap = (row.missions ?? {}) as Record<string, { completedAt?: unknown; claimedAt?: unknown }>;
        for (const day of ['1', '2', '3']) {
          if (mMap[day]?.completedAt) completedMissionsCount += 1;
          if (mMap[day]?.claimedAt) claimedMissionsCount += 1;
        }
      }
    }

    if (!challengeRes.error && Array.isArray(challengeRes.data)) {
      dailyChallenge2Completions = challengeRes.data.length;
    }

    return {
      totalPurchases,
      totalCoinsSpent,
      completedMissionsCount,
      claimedMissionsCount,
      dailyChallenge2Completions,
      itemBreakdown: [...breakdownMap.values()],
    };
  }

  router.get('/admin/config', async (req: FestivalAuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!(await deps.isVerifiedPlatformAdmin(fbUser, supabaseAdmin))) {
      res.status(403).json({ error: 'Platform Owner access required.' });
      return;
    }
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    try {
      const [{ config, migration060Applied }, metrics] = await Promise.all([
        loadNewYearFestivalConfig(supabaseAdmin),
        loadOwnerMetrics(supabaseAdmin),
      ]);
      res.json({
        config,
        metrics,
        migration060Applied,
        catalogDecorations: ALL_AVATAR_DECORATIONS.filter((d) =>
          (NEW_YEAR_2027_DECORATION_IDS as readonly string[]).includes(d.id)
        ),
        catalogEffects: ALL_PROFILE_EFFECTS.filter((e) =>
          (NEW_YEAR_2027_EFFECT_IDS as readonly string[]).includes(e.id)
        ),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load New Year admin configuration.',
      });
    }
  });

  router.put('/admin/config', async (req: FestivalAuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!(await deps.isVerifiedPlatformAdmin(fbUser, supabaseAdmin))) {
      res.status(403).json({ error: 'Platform Owner access required.' });
      return;
    }
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    try {
      const { row: profileRow } = await resolveProfile(supabaseAdmin, fbUser.uid);
      const adminProfileId = typeof profileRow?.id === 'string' ? profileRow.id : null;
      const body = (req.body ?? {}) as Partial<NewYearFestivalConfig>;
      const { config, migration060Applied } = await saveNewYearFestivalConfig(
        supabaseAdmin,
        adminProfileId,
        body
      );
      const metrics = await loadOwnerMetrics(supabaseAdmin);
      res.json({ ok: true, config, metrics, migration060Applied });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to update New Year event configuration.',
      });
    }
  });

  router.get('/admin/metrics', async (req: FestivalAuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!(await deps.isVerifiedPlatformAdmin(fbUser, supabaseAdmin))) {
      res.status(403).json({ error: 'Platform Owner access required.' });
      return;
    }
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    try {
      const metrics = await loadOwnerMetrics(supabaseAdmin);
      res.json({ metrics });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load New Year metrics.',
      });
    }
  });

  return router;
}
