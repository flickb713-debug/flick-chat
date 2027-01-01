import express, { type NextFunction, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ALL_AVATAR_DECORATIONS,
  ALL_PROFILE_EFFECTS,
  DEFAULT_AVATAR_DECORATIONS,
  DEFAULT_PROFILE_EFFECTS,
} from '../src/data/shopCatalog.ts';
import {
  applyNewYearConfigToDecorations,
  applyNewYearConfigToEffects,
  isNewYear2027ItemId,
} from '../src/data/newYear2027Catalog.ts';
import { loadNewYearFestivalConfig } from './festivalRouter.ts';
import type {
  AvatarDecoration,
  ProfileEffect,
  ShopStatePayload,
  UserDecoration,
  UserProfileEffect,
} from '../src/types/flick.ts';

import {
  DAILY_LOGIN_REWARD_COINS,
  INITIAL_STARTER_COINS as SHARED_INITIAL_STARTER_COINS,
  buildDailyLoginIdempotencyKey,
  evaluateDailyLoginStatus,
  getNextUtcMidnightIso,
  getUtcDateKey,
} from '../src/lib/dailyLoginReward.ts';

export interface ShopVerifiedUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
  role?: string | null;
}

export interface ShopAuthenticatedRequest extends Request {
  firebaseUser?: ShopVerifiedUser;
}

const DAILY_COIN_REWARD = DAILY_LOGIN_REWARD_COINS; // 50 Coins per UTC day
const INITIAL_STARTER_COINS = SHARED_INITIAL_STARTER_COINS; // 0 Coins for new accounts
const ALLOWED_DECORATION_IDS = new Set(ALL_AVATAR_DECORATIONS.map((d) => d.id));
const ALLOWED_PROFILE_EFFECT_IDS = new Set(ALL_PROFILE_EFFECTS.map((e) => e.id));

interface FallbackShopBlob {
  coins: number;
  shards: number;
  equipped_decoration_id: string | null;
  owned_decorations: Array<{
    decoration_id: string;
    purchase_price: number;
    purchased_at: string;
  }>;
  equipped_profile_effect_id: string | null;
  owned_profile_effects: Array<{
    effect_id: string;
    purchase_price: number;
    purchased_at: string;
  }>;
  last_coin_claim_at: string | null;
  unlimited_coins?: boolean;
}

function isMissingShopSchemaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as { code?: unknown; message?: unknown };
  const code = typeof obj.code === 'string' ? obj.code : '';
  const msg = typeof obj.message === 'string' ? obj.message.toLowerCase() : '';
  return (
    code === '42P01' ||
    code === '42703' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    msg.includes('avatar_decorations') ||
    msg.includes('user_decorations') ||
    msg.includes('profile_effects') ||
    msg.includes('user_profile_effects') ||
    msg.includes('equipped_decoration_id') ||
    msg.includes('equipped_profile_effect_id') ||
    msg.includes('last_coin_claim_at') ||
    (msg.includes('coins') && (msg.includes('column') || msg.includes('schema cache'))) ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

function readFallbackShopBlob(prefs: unknown): FallbackShopBlob {
  const root = prefs && typeof prefs === 'object' ? (prefs as Record<string, unknown>) : {};
  const raw =
    root.shop && typeof root.shop === 'object'
      ? (root.shop as Record<string, unknown>)
      : {};

  const coins =
    typeof raw.coins === 'number' && Number.isFinite(raw.coins) && raw.coins >= 0
      ? Math.floor(raw.coins)
      : INITIAL_STARTER_COINS;
  const shards =
    typeof raw.shards === 'number' && Number.isFinite(raw.shards) && raw.shards >= 0
      ? Math.floor(raw.shards)
      : 0;
  const equipped_decoration_id =
    typeof raw.equipped_decoration_id === 'string' && raw.equipped_decoration_id.trim()
      ? raw.equipped_decoration_id.trim()
      : null;
  const equipped_profile_effect_id =
    typeof raw.equipped_profile_effect_id === 'string' &&
    ALLOWED_PROFILE_EFFECT_IDS.has(raw.equipped_profile_effect_id.trim())
      ? raw.equipped_profile_effect_id.trim()
      : null;
  const last_coin_claim_at =
    typeof raw.last_coin_claim_at === 'string' && raw.last_coin_claim_at.trim()
      ? raw.last_coin_claim_at.trim()
      : null;
  const owned_decorations = Array.isArray(raw.owned_decorations)
    ? raw.owned_decorations
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => ({
          decoration_id: String(item.decoration_id || '').trim(),
          purchase_price:
            typeof item.purchase_price === 'number' && item.purchase_price >= 0
              ? Math.floor(item.purchase_price)
              : 0,
          purchased_at:
            typeof item.purchased_at === 'string' && item.purchased_at
              ? item.purchased_at
              : new Date().toISOString(),
        }))
        .filter((item) => Boolean(item.decoration_id))
    : [];
  const owned_profile_effects = Array.isArray(raw.owned_profile_effects)
    ? raw.owned_profile_effects
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => ({
          effect_id: String(item.effect_id || '').trim(),
          purchase_price:
            typeof item.purchase_price === 'number' && item.purchase_price >= 0
              ? Math.floor(item.purchase_price)
              : 0,
          purchased_at:
            typeof item.purchased_at === 'string' && item.purchased_at
              ? item.purchased_at
              : new Date().toISOString(),
        }))
        .filter((item) => ALLOWED_PROFILE_EFFECT_IDS.has(item.effect_id))
    : [];

  return {
    coins,
    shards,
    equipped_decoration_id,
    owned_decorations,
    equipped_profile_effect_id,
    owned_profile_effects,
    last_coin_claim_at,
    unlimited_coins: raw.unlimited_coins === true,
  };
}

function computeNextClaimIso(lastClaimAt: string | null): string | null {
  const status = evaluateDailyLoginStatus(lastClaimAt);
  return status.claimedToday ? status.nextClaimAt : null;
}

export function createShopRouter(deps: {
  authMiddleware: (req: ShopAuthenticatedRequest, res: Response, next: NextFunction) => Promise<void>;
  resolveSupabaseAdmin: () => SupabaseClient | null;
}) {
  const router = express.Router();

  router.use(deps.authMiddleware);

  async function resolveUserProfileRow(supabaseAdmin: SupabaseClient, firebaseUid: string) {
    const withUsername = await supabaseAdmin
      .from('profiles')
      .select(
        'id, display_name, username, avatar_url, coins, shards, equipped_decoration_id, equipped_profile_effect_id, last_coin_claim_at, notification_prefs'
      )
      .eq('firebase_uid', firebaseUid)
      .maybeSingle();

    if (!withUsername.error) {
      return {
        row: withUsername.data as Record<string, unknown> | null,
        hasMigrationColumns: true,
        hasProfileEffectsColumn: true,
      };
    }

    if (!isMissingShopSchemaError(withUsername.error)) {
      const msg = String((withUsername.error as { message?: unknown }).message || '').toLowerCase();
      if (!msg.includes('username') && !msg.includes('column')) {
        throw withUsername.error;
      }
    }

    const full = await supabaseAdmin
      .from('profiles')
      .select(
        'id, display_name, coins, shards, equipped_decoration_id, equipped_profile_effect_id, last_coin_claim_at, notification_prefs'
      )
      .eq('firebase_uid', firebaseUid)
      .maybeSingle();

    if (!full.error) {
      return {
        row: full.data as Record<string, unknown> | null,
        hasMigrationColumns: true,
        hasProfileEffectsColumn: true,
      };
    }

    if (!isMissingShopSchemaError(full.error)) {
      throw full.error;
    }

    const mig016 = await supabaseAdmin
      .from('profiles')
      .select('id, coins, shards, equipped_decoration_id, last_coin_claim_at, notification_prefs')
      .eq('firebase_uid', firebaseUid)
      .maybeSingle();

    if (!mig016.error) {
      return {
        row: mig016.data as Record<string, unknown> | null,
        hasMigrationColumns: true,
        hasProfileEffectsColumn: false,
      };
    }

    if (!isMissingShopSchemaError(mig016.error)) {
      throw mig016.error;
    }

    const fallback = await supabaseAdmin
      .from('profiles')
      .select('id, notification_prefs')
      .eq('firebase_uid', firebaseUid)
      .maybeSingle();

    if (fallback.error) throw fallback.error;
    return {
      row: fallback.data as Record<string, unknown> | null,
      hasMigrationColumns: false,
      hasProfileEffectsColumn: false,
    };
  }

  async function loadCatalog(supabaseAdmin: SupabaseClient): Promise<{
    catalog: AvatarDecoration[];
    hasCatalogTable: boolean;
  }> {
    const res = await supabaseAdmin
      .from('avatar_decorations')
      .select('*')
      .order('sort_order', { ascending: true });

    if (!res.error) {
      const existingRows = Array.isArray(res.data) ? (res.data as AvatarDecoration[]) : [];
      const existingIds = new Set(existingRows.map((item) => item.id));

      // Clean obsolete decorations that are no longer in the 9 curated entries
      const obsoleteIds = existingRows
        .map((item) => item.id)
        .filter((id) => !ALLOWED_DECORATION_IDS.has(id));

      for (const oldId of obsoleteIds) {
        await supabaseAdmin
          .from('profiles')
          .update({ equipped_decoration_id: null, updated_at: new Date().toISOString() })
          .eq('equipped_decoration_id', oldId);

        if (typeof supabaseAdmin.from('avatar_decorations').delete === 'function') {
          await supabaseAdmin.from('avatar_decorations').delete().eq('id', oldId);
        }
      }

      const missingOrOutdated = ALL_AVATAR_DECORATIONS.filter((defItem) => {
        if (!existingIds.has(defItem.id)) return true;
        const dbRow = existingRows.find((r) => r.id === defItem.id);
        return (
          !dbRow ||
          dbRow.name !== defItem.name ||
          dbRow.price_coins !== defItem.price_coins ||
          dbRow.sort_order !== defItem.sort_order
        );
      });

      if (
        missingOrOutdated.length > 0 &&
        typeof supabaseAdmin.from('avatar_decorations').upsert === 'function'
      ) {
        const dbRows = missingOrOutdated.map(({ image_url: _omitImg, ...rest }) => rest);
        const upsertRes = await supabaseAdmin
          .from('avatar_decorations')
          .upsert(dbRows, { onConflict: 'id' });

        // Compatibility fallback if pre-020 schema constraint does not allow 'exclusive'
        if (upsertRes.error) {
          const compatRows = dbRows.map((row) => ({
            ...row,
            rarity: row.rarity === 'exclusive' ? 'mythic' : row.rarity,
          }));
          await supabaseAdmin
            .from('avatar_decorations')
            .upsert(compatRows, { onConflict: 'id' });
        }
      }

      const byId = new Map(existingRows.map((item) => [item.id, item]));
      const { config: festivalConfig } = await loadNewYearFestivalConfig(supabaseAdmin);

      const mergedCatalog = applyNewYearConfigToDecorations(
        ALL_AVATAR_DECORATIONS.map((defItem) => {
          const dbRow = byId.get(defItem.id);
          return dbRow
            ? {
                ...dbRow,
                name: defItem.name,
                description: defItem.description,
                category: defItem.category,
                price_coins: defItem.price_coins,
                rarity: defItem.rarity,
                is_available: true,
                is_trending: defItem.is_trending,
                sort_order: defItem.sort_order,
                accent_color: defItem.accent_color,
                image_url: defItem.image_url,
              }
            : defItem;
        }),
        festivalConfig
      );

      return {
        catalog: mergedCatalog,
        hasCatalogTable: true,
      };
    }

    if (res.error && !isMissingShopSchemaError(res.error)) {
      throw res.error;
    }

    const { config: festivalConfig } = await loadNewYearFestivalConfig(supabaseAdmin);
    return {
      catalog: applyNewYearConfigToDecorations(ALL_AVATAR_DECORATIONS, festivalConfig),
      hasCatalogTable: false,
    };
  }

  async function loadProfileEffectsCatalog(supabaseAdmin: SupabaseClient): Promise<{
    profileEffectsCatalog: ProfileEffect[];
    hasEffectsTable: boolean;
  }> {
    const res = await supabaseAdmin
      .from('profile_effects')
      .select('*')
      .order('sort_order', { ascending: true });

    const { config: festivalConfig } = await loadNewYearFestivalConfig(supabaseAdmin);

    if (!res.error && Array.isArray(res.data) && res.data.length > 0) {
      const existingRows = res.data as ProfileEffect[];
      const existingIds = new Set(existingRows.map((r) => r.id));
      const missingEffects = ALL_PROFILE_EFFECTS.filter((fx) => !existingIds.has(fx.id));

      if (
        missingEffects.length > 0 &&
        typeof supabaseAdmin.from('profile_effects').upsert === 'function'
      ) {
        const upRes = await supabaseAdmin
          .from('profile_effects')
          .upsert(missingEffects, { onConflict: 'id' });
        if (upRes.error) {
          const compatFx = missingEffects.map((fx) => ({
            ...fx,
            rarity: fx.rarity === 'exclusive' ? 'mythic' : fx.rarity,
          }));
          await supabaseAdmin
            .from('profile_effects')
            .upsert(compatFx, { onConflict: 'id' });
        }
      }

      const byId = new Map(existingRows.map((item) => [item.id, item]));
      const mergedEffects = applyNewYearConfigToEffects(
        ALL_PROFILE_EFFECTS.map((defItem) => {
          const dbRow = byId.get(defItem.id);
          return dbRow
            ? {
                ...dbRow,
                name: defItem.name,
                description: defItem.description,
                category: defItem.category,
                price_coins: defItem.price_coins,
                rarity: defItem.rarity,
                badge: defItem.badge,
                accent_color: defItem.accent_color,
                preview_key: defItem.preview_key,
                is_available: true,
                sort_order: defItem.sort_order,
              }
            : defItem;
        }),
        festivalConfig
      );

      return {
        profileEffectsCatalog: mergedEffects.length > 0 ? mergedEffects : DEFAULT_PROFILE_EFFECTS,
        hasEffectsTable: true,
      };
    }

    if (res.error && !isMissingShopSchemaError(res.error)) {
      throw res.error;
    }

    return {
      profileEffectsCatalog: applyNewYearConfigToEffects(ALL_PROFILE_EFFECTS, festivalConfig),
      hasEffectsTable: false,
    };
  }

  router.get('/state', async (req: ShopAuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    try {
      const [
        { row: profileRow, hasMigrationColumns, hasProfileEffectsColumn },
        { catalog, hasCatalogTable },
        { profileEffectsCatalog, hasEffectsTable },
      ] = await Promise.all([
        resolveUserProfileRow(supabaseAdmin, fbUser.uid),
        loadCatalog(supabaseAdmin),
        loadProfileEffectsCatalog(supabaseAdmin),
      ]);

      if (!profileRow || typeof profileRow.id !== 'string') {
        res.status(404).json({ error: 'Player profile not found.' });
        return;
      }

      const userId = profileRow.id;
      const blob = readFallbackShopBlob(profileRow.notification_prefs);

      // Resolve Avatar Decorations (Fire Aura only)
      let ownedDecorationRecords: UserDecoration[] = [];
      let equippedDecorationId: string | null = null;
      let coins = blob.coins;
      let shards = blob.shards;
      let lastCoinClaimAt = blob.last_coin_claim_at;
      let migration016Applied = false;

      if (hasMigrationColumns && hasCatalogTable) {
        const invRes = await supabaseAdmin
          .from('user_decorations')
          .select('*')
          .eq('user_id', userId)
          .order('purchased_at', { ascending: false });

        if (!invRes.error) {
          ownedDecorationRecords = ((invRes.data ?? []) as UserDecoration[]).filter((r) =>
            ALLOWED_DECORATION_IDS.has(r.decoration_id)
          );
          const rawEquipped =
            typeof profileRow.equipped_decoration_id === 'string'
              ? profileRow.equipped_decoration_id.trim()
              : null;
          equippedDecorationId =
            rawEquipped && ALLOWED_DECORATION_IDS.has(rawEquipped) ? rawEquipped : null;
          coins = typeof profileRow.coins === 'number' ? profileRow.coins : INITIAL_STARTER_COINS;
          shards = typeof profileRow.shards === 'number' ? profileRow.shards : 0;
          lastCoinClaimAt =
            typeof profileRow.last_coin_claim_at === 'string'
              ? profileRow.last_coin_claim_at
              : null;
          migration016Applied = true;
        } else if (!isMissingShopSchemaError(invRes.error)) {
          throw invRes.error;
        }
      }

      if (!migration016Applied) {
        ownedDecorationRecords = blob.owned_decorations
          .filter((item) => ALLOWED_DECORATION_IDS.has(item.decoration_id))
          .map((item, idx) => ({
            id: `${userId}:${item.decoration_id}:${idx}`,
            user_id: userId,
            decoration_id: item.decoration_id,
            purchase_price: item.purchase_price,
            purchased_at: item.purchased_at,
          }));
        equippedDecorationId =
          blob.equipped_decoration_id && ALLOWED_DECORATION_IDS.has(blob.equipped_decoration_id)
            ? blob.equipped_decoration_id
            : null;
      }

      // Resolve Profile Effects
      let ownedProfileEffectRecords: UserProfileEffect[] = [];
      let equippedProfileEffectId: string | null = null;
      let effectsLoadedFromTable = false;

      if (hasProfileEffectsColumn && hasEffectsTable) {
        const fxRes = await supabaseAdmin
          .from('user_profile_effects')
          .select('*')
          .eq('user_id', userId)
          .order('purchased_at', { ascending: false });

        if (!fxRes.error) {
          ownedProfileEffectRecords = ((fxRes.data ?? []) as UserProfileEffect[]).filter((r) =>
            ALLOWED_PROFILE_EFFECT_IDS.has(r.effect_id)
          );
          const rawFx =
            typeof profileRow.equipped_profile_effect_id === 'string'
              ? profileRow.equipped_profile_effect_id.trim()
              : '';
          equippedProfileEffectId = ALLOWED_PROFILE_EFFECT_IDS.has(rawFx) ? rawFx : null;
          effectsLoadedFromTable = true;
        } else if (!isMissingShopSchemaError(fxRes.error)) {
          throw fxRes.error;
        }
      }

      if (!effectsLoadedFromTable) {
        ownedProfileEffectRecords = blob.owned_profile_effects.map((item, idx) => ({
          id: `${userId}:fx:${item.effect_id}:${idx}`,
          user_id: userId,
          effect_id: item.effect_id,
          purchase_price: item.purchase_price,
          purchased_at: item.purchased_at,
        }));
        equippedProfileEffectId = blob.equipped_profile_effect_id;
      }

      const payload: ShopStatePayload = {
        catalog,
        ownedDecorationIds: ownedDecorationRecords.map((r) => r.decoration_id),
        ownedRecords: ownedDecorationRecords,
        profileEffectsCatalog,
        ownedProfileEffectIds: ownedProfileEffectRecords.map((r) => r.effect_id),
        ownedProfileEffectRecords,
        coins,
        shards,
        equippedDecorationId,
        equippedProfileEffectId,
        lastCoinClaimAt,
        nextCoinClaimAt: computeNextClaimIso(lastCoinClaimAt),
        migration016Applied,
      };
      res.json(payload);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load shop catalog.',
      });
    }
  });

  router.post('/purchase', async (req: ShopAuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const decorationId =
      typeof (req.body as { decorationId?: unknown })?.decorationId === 'string'
        ? (req.body as { decorationId: string }).decorationId.trim()
        : '';

    if (!decorationId || !/^[a-z0-9_-]{2,64}$/i.test(decorationId)) {
      res.status(400).json({ error: 'Valid decorationId is required.' });
      return;
    }

    try {
      const [{ row: profileRow, hasMigrationColumns }, { catalog, hasCatalogTable }] =
        await Promise.all([
          resolveUserProfileRow(supabaseAdmin, fbUser.uid),
          loadCatalog(supabaseAdmin),
        ]);

      if (!profileRow || typeof profileRow.id !== 'string') {
        res.status(404).json({ error: 'Player profile not found.' });
        return;
      }

      const userId = profileRow.id;
      const item = catalog.find((d) => d.id === decorationId);
      if (!item) {
        res.status(404).json({ error: 'Avatar decoration not found.' });
        return;
      }
      if (!item.is_available) {
        res.status(400).json({ error: 'This decoration is not currently available.' });
        return;
      }

      const price = Math.max(0, Math.floor(item.price_coins));

      if (hasMigrationColumns && hasCatalogTable) {
        const existingInv = await supabaseAdmin
          .from('user_decorations')
          .select('id')
          .eq('user_id', userId)
          .eq('decoration_id', decorationId)
          .maybeSingle();

        if (existingInv.error && !isMissingShopSchemaError(existingInv.error)) {
          throw existingInv.error;
        }

        if (!existingInv.error) {
          if (existingInv.data) {
            res.status(409).json({
              error: 'You already own this avatar decoration.',
              code: 'ALREADY_OWNED',
            });
            return;
          }

          const currentCoins =
            typeof profileRow.coins === 'number' && Number.isFinite(profileRow.coins)
              ? profileRow.coins
              : INITIAL_STARTER_COINS;

          if (currentCoins < price) {
            res.status(400).json({
              error: `Insufficient coins. You need ${price} Coins (${price - currentCoins} more).`,
              code: 'INSUFFICIENT_COINS',
              requiredCoins: price,
              currentCoins,
              shortfall: price - currentCoins,
            });
            return;
          }

          const nextCoins = currentCoins - price;
          if (nextCoins < 0) {
            res.status(400).json({ error: 'Balance cannot be negative.' });
            return;
          }

          // Atomic conditional coin deduction (guards against concurrent spend)
          const deductRes = await supabaseAdmin
            .from('profiles')
            .update({ coins: nextCoins, updated_at: new Date().toISOString() })
            .eq('id', userId)
            .eq('coins', currentCoins)
            .gte('coins', price)
            .select('coins')
            .single();

          if (deductRes.error || !deductRes.data) {
            res.status(409).json({
              error: 'Your coin balance changed during checkout. Please try again.',
              code: 'BALANCE_CONFLICT',
            });
            return;
          }

          const purchasedAt = new Date().toISOString();
          const insertInv = await supabaseAdmin
            .from('user_decorations')
            .insert({
              user_id: userId,
              decoration_id: decorationId,
              purchase_price: price,
              purchased_at: purchasedAt,
            })
            .select('*')
            .single();

          if (insertInv.error) {
            // Roll back deducted coins if inventory insert failed (e.g. duplicate race)
            await supabaseAdmin
              .from('profiles')
              .update({ coins: currentCoins, updated_at: new Date().toISOString() })
              .eq('id', userId)
              .eq('coins', nextCoins);

            if (insertInv.error.code === '23505') {
              res.status(409).json({
                error: 'You already own this avatar decoration.',
                code: 'ALREADY_OWNED',
              });
              return;
            }
            throw insertInv.error;
          }

          if (isNewYear2027ItemId(decorationId) && price > 0) {
            await supabaseAdmin.from('coin_transactions').insert({
              user_id: userId,
              amount: -price,
              balance_before: currentCoins,
              balance_after: nextCoins,
              tx_type: 'shop_purchase',
              source_type: 'new_year_2027_shop',
              source_id: decorationId,
              idempotency_key: `ny2027_buy_dec_${userId}_${decorationId}`,
              metadata: { itemType: 'decoration', itemId: decorationId, name: item.name },
            });
          }

          const allOwnedRes = await supabaseAdmin
            .from('user_decorations')
            .select('id, user_id, decoration_id, purchase_price, purchased_at')
            .eq('user_id', userId)
            .order('purchased_at', { ascending: false });

          const inventory = ((allOwnedRes.data ?? [insertInv.data]) as UserDecoration[]).map(
            (r) => ({
              id: r.id,
              user_id: r.user_id,
              decoration_id: r.decoration_id,
              purchase_price: r.purchase_price,
              purchased_at: r.purchased_at,
            })
          );

          res.json({
            ok: true,
            decorationId,
            decoration: item,
            coins: Number(deductRes.data.coins),
            ownedDecorationIds: inventory.map((r) => r.decoration_id),
            equippedDecorationId:
              typeof profileRow.equipped_decoration_id === 'string' &&
              profileRow.equipped_decoration_id.trim()
                ? profileRow.equipped_decoration_id.trim()
                : null,
            inventory,
            purchasePrice: price,
            purchasedAt,
            record: insertInv.data,
          });
          return;
        }
      }

      // Pre-Migration 016 server-authoritative persistence inside notification_prefs.shop
      const existingPrefs =
        profileRow.notification_prefs && typeof profileRow.notification_prefs === 'object'
          ? { ...(profileRow.notification_prefs as Record<string, unknown>) }
          : {};
      const blob = readFallbackShopBlob(existingPrefs);

      if (blob.owned_decorations.some((d) => d.decoration_id === decorationId)) {
        res.status(409).json({
          error: 'You already own this avatar decoration.',
          code: 'ALREADY_OWNED',
        });
        return;
      }

      if (blob.coins < price) {
        res.status(400).json({
          error: `Insufficient coins. You need ${price} Coins (${price - blob.coins} more).`,
          code: 'INSUFFICIENT_COINS',
          requiredCoins: price,
          currentCoins: blob.coins,
          shortfall: price - blob.coins,
        });
        return;
      }

      const purchasedAt = new Date().toISOString();
      const isUnlimited = blob.unlimited_coins === true;
      const updatedBlob: FallbackShopBlob = {
        ...blob,
        coins: isUnlimited ? Math.max(blob.coins, 999_999_999) : blob.coins - price,
        unlimited_coins: isUnlimited || undefined,
        owned_decorations: [
          ...blob.owned_decorations,
          {
            decoration_id: decorationId,
            purchase_price: price,
            purchased_at: purchasedAt,
          },
        ],
      };

      const { error: updErr } = await supabaseAdmin
        .from('profiles')
        .update({
          notification_prefs: {
            ...existingPrefs,
            shop: updatedBlob,
          },
          updated_at: purchasedAt,
        })
        .eq('id', userId);

      if (updErr) throw updErr;

      const fallbackInventory: UserDecoration[] = updatedBlob.owned_decorations.map(
        (entry, idx) => ({
          id: `${userId}:${entry.decoration_id}:${idx}`,
          user_id: userId,
          decoration_id: entry.decoration_id,
          purchase_price: entry.purchase_price,
          purchased_at: entry.purchased_at,
        })
      );

      res.json({
        ok: true,
        decorationId,
        decoration: item,
        coins: updatedBlob.coins,
        ownedDecorationIds: fallbackInventory.map((r) => r.decoration_id),
        equippedDecorationId: updatedBlob.equipped_decoration_id ?? null,
        inventory: fallbackInventory,
        purchasePrice: price,
        purchasedAt,
        record: fallbackInventory[fallbackInventory.length - 1],
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to complete purchase.',
      });
    }
  });

  router.post('/equip', async (req: ShopAuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const rawId = (req.body as { decorationId?: unknown })?.decorationId;
    const decorationId =
      rawId === null || rawId === undefined || rawId === ''
        ? null
        : typeof rawId === 'string'
        ? rawId.trim()
        : '';

    if (decorationId === '' || (decorationId && !/^[a-z0-9_-]{2,64}$/i.test(decorationId))) {
      res.status(400).json({ error: 'Invalid decorationId.' });
      return;
    }

    try {
      const [{ row: profileRow, hasMigrationColumns }, { catalog, hasCatalogTable }] =
        await Promise.all([
          resolveUserProfileRow(supabaseAdmin, fbUser.uid),
          loadCatalog(supabaseAdmin),
        ]);

      if (!profileRow || typeof profileRow.id !== 'string') {
        res.status(404).json({ error: 'Player profile not found.' });
        return;
      }

      const userId = profileRow.id;

      if (decorationId && !catalog.some((c) => c.id === decorationId)) {
        res.status(404).json({ error: 'Decoration not found.' });
        return;
      }

      if (hasMigrationColumns && hasCatalogTable) {
        if (decorationId) {
          const ownRes = await supabaseAdmin
            .from('user_decorations')
            .select('id')
            .eq('user_id', userId)
            .eq('decoration_id', decorationId)
            .maybeSingle();

          if (!ownRes.error) {
            if (!ownRes.data) {
              res.status(403).json({
                error: 'Purchase this avatar decoration before equipping it.',
              });
              return;
            }
            const upd = await supabaseAdmin
              .from('profiles')
              .update({
                equipped_decoration_id: decorationId,
                updated_at: new Date().toISOString(),
              })
              .eq('id', userId);
            if (upd.error) throw upd.error;
            res.json({ ok: true, equippedDecorationId: decorationId });
            return;
          }
          if (!isMissingShopSchemaError(ownRes.error)) {
            throw ownRes.error;
          }
        } else {
          const upd = await supabaseAdmin
            .from('profiles')
            .update({
              equipped_decoration_id: null,
              updated_at: new Date().toISOString(),
            })
            .eq('id', userId);
          if (!upd.error) {
            res.json({ ok: true, equippedDecorationId: null });
            return;
          }
          if (!isMissingShopSchemaError(upd.error)) {
            throw upd.error;
          }
        }
      }

      const existingPrefs =
        profileRow.notification_prefs && typeof profileRow.notification_prefs === 'object'
          ? { ...(profileRow.notification_prefs as Record<string, unknown>) }
          : {};
      const blob = readFallbackShopBlob(existingPrefs);

      if (decorationId && !blob.owned_decorations.some((d) => d.decoration_id === decorationId)) {
        res.status(403).json({
          error: 'Purchase this avatar decoration before equipping it.',
        });
        return;
      }

      const updatedBlob: FallbackShopBlob = {
        ...blob,
        equipped_decoration_id: decorationId,
      };

      const { error: updErr } = await supabaseAdmin
        .from('profiles')
        .update({
          notification_prefs: {
            ...existingPrefs,
            shop: updatedBlob,
          },
          updated_at: new Date().toISOString(),
        })
        .eq('id', userId);

      if (updErr) throw updErr;

      res.json({ ok: true, equippedDecorationId: decorationId });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to equip decoration.',
      });
    }
  });

  router.post('/effects/purchase', async (req: ShopAuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const effectId =
      typeof (req.body as { effectId?: unknown })?.effectId === 'string'
        ? (req.body as { effectId: string }).effectId.trim()
        : '';

    if (!effectId || !ALLOWED_PROFILE_EFFECT_IDS.has(effectId)) {
      res.status(400).json({ error: 'Valid effectId is required.' });
      return;
    }

    try {
      const [
        { row: profileRow, hasMigrationColumns, hasProfileEffectsColumn },
        { profileEffectsCatalog, hasEffectsTable },
      ] = await Promise.all([
        resolveUserProfileRow(supabaseAdmin, fbUser.uid),
        loadProfileEffectsCatalog(supabaseAdmin),
      ]);

      if (!profileRow || typeof profileRow.id !== 'string') {
        res.status(404).json({ error: 'Player profile not found.' });
        return;
      }

      const userId = profileRow.id;
      const item = profileEffectsCatalog.find((e) => e.id === effectId);
      if (!item) {
        res.status(404).json({ error: 'Profile effect not found.' });
        return;
      }
      if (!item.is_available) {
        res.status(400).json({ error: 'This profile effect is not currently available.' });
        return;
      }

      const price = Math.max(0, Math.floor(item.price_coins));

      // Path A: Full Migration 018 DB tables + atomic profiles.coins column
      if (hasMigrationColumns && hasProfileEffectsColumn && hasEffectsTable) {
        const existingInv = await supabaseAdmin
          .from('user_profile_effects')
          .select('id')
          .eq('user_id', userId)
          .eq('effect_id', effectId)
          .maybeSingle();

        if (existingInv.error && !isMissingShopSchemaError(existingInv.error)) {
          throw existingInv.error;
        }

        if (!existingInv.error) {
          if (existingInv.data) {
            res.status(409).json({
              error: 'You already own this profile effect.',
              code: 'ALREADY_OWNED',
            });
            return;
          }

          const currentCoins =
            typeof profileRow.coins === 'number' && Number.isFinite(profileRow.coins)
              ? profileRow.coins
              : INITIAL_STARTER_COINS;

          if (currentCoins < price) {
            res.status(400).json({
              error: `Insufficient coins. You need ${price} Coins (${price - currentCoins} more).`,
              code: 'INSUFFICIENT_COINS',
              requiredCoins: price,
              currentCoins,
              shortfall: price - currentCoins,
            });
            return;
          }

          const nextCoins = currentCoins - price;
          const deductRes = await supabaseAdmin
            .from('profiles')
            .update({ coins: nextCoins, updated_at: new Date().toISOString() })
            .eq('id', userId)
            .eq('coins', currentCoins)
            .gte('coins', price)
            .select('coins')
            .single();

          if (deductRes.error || !deductRes.data) {
            res.status(409).json({
              error: 'Your coin balance changed during checkout. Please try again.',
              code: 'BALANCE_CONFLICT',
            });
            return;
          }

          const purchasedAt = new Date().toISOString();
          const insertInv = await supabaseAdmin
            .from('user_profile_effects')
            .insert({
              user_id: userId,
              effect_id: effectId,
              purchase_price: price,
              purchased_at: purchasedAt,
            })
            .select('*')
            .single();

          if (insertInv.error) {
            await supabaseAdmin
              .from('profiles')
              .update({ coins: currentCoins, updated_at: new Date().toISOString() })
              .eq('id', userId)
              .eq('coins', nextCoins);

            if (insertInv.error.code === '23505') {
              res.status(409).json({
                error: 'You already own this profile effect.',
                code: 'ALREADY_OWNED',
              });
              return;
            }
            throw insertInv.error;
          }

          if (isNewYear2027ItemId(effectId) && price > 0) {
            await supabaseAdmin.from('coin_transactions').insert({
              user_id: userId,
              amount: -price,
              balance_before: currentCoins,
              balance_after: nextCoins,
              tx_type: 'shop_purchase',
              source_type: 'new_year_2027_shop',
              source_id: effectId,
              idempotency_key: `ny2027_buy_fx_${userId}_${effectId}`,
              metadata: { itemType: 'profile_effect', itemId: effectId, name: item.name },
            });
          }

          const allOwnedRes = await supabaseAdmin
            .from('user_profile_effects')
            .select('id, user_id, effect_id, purchase_price, purchased_at')
            .eq('user_id', userId)
            .order('purchased_at', { ascending: false });

          const inventory = (
            (allOwnedRes.data ?? [insertInv.data]) as UserProfileEffect[]
          ).map((r) => ({
            id: r.id,
            user_id: r.user_id,
            effect_id: r.effect_id,
            purchase_price: r.purchase_price,
            purchased_at: r.purchased_at,
          }));

          res.json({
            ok: true,
            effectId,
            effect: item,
            coins: Number(deductRes.data.coins),
            ownedProfileEffectIds: inventory.map((r) => r.effect_id),
            equippedProfileEffectId:
              typeof profileRow.equipped_profile_effect_id === 'string' &&
              profileRow.equipped_profile_effect_id.trim()
                ? profileRow.equipped_profile_effect_id.trim()
                : null,
            inventory,
            purchasePrice: price,
            purchasedAt,
          });
          return;
        }
      }

      // Path B: Fallback using notification_prefs.shop (while deducting from profiles.coins if 016 exists!)
      const existingPrefs =
        profileRow.notification_prefs && typeof profileRow.notification_prefs === 'object'
          ? { ...(profileRow.notification_prefs as Record<string, unknown>) }
          : {};
      const blob = readFallbackShopBlob(existingPrefs);

      if (blob.owned_profile_effects.some((e) => e.effect_id === effectId)) {
        res.status(409).json({
          error: 'You already own this profile effect.',
          code: 'ALREADY_OWNED',
        });
        return;
      }

      const activeCoins =
        hasMigrationColumns &&
        typeof profileRow.coins === 'number' &&
        Number.isFinite(profileRow.coins)
          ? profileRow.coins
          : blob.coins;

      if (activeCoins < price) {
        res.status(400).json({
          error: `Insufficient coins. You need ${price} Coins (${price - activeCoins} more).`,
          code: 'INSUFFICIENT_COINS',
          requiredCoins: price,
          currentCoins: activeCoins,
          shortfall: price - activeCoins,
        });
        return;
      }

      const isUnlimitedFx = blob.unlimited_coins === true;
      const nextCoins = isUnlimitedFx ? Math.max(activeCoins, 999_999_999) : activeCoins - price;
      const purchasedAt = new Date().toISOString();
      const updatedBlob: FallbackShopBlob = {
        ...blob,
        coins: nextCoins,
        unlimited_coins: isUnlimitedFx || undefined,
        owned_profile_effects: [
          ...blob.owned_profile_effects,
          {
            effect_id: effectId,
            purchase_price: price,
            purchased_at: purchasedAt,
          },
        ],
      };

      const updateFields: Record<string, unknown> = {
        notification_prefs: {
          ...existingPrefs,
          shop: updatedBlob,
        },
        updated_at: purchasedAt,
      };
      if (hasMigrationColumns) {
        updateFields.coins = nextCoins;
      }

      const updateQuery = hasMigrationColumns
        ? supabaseAdmin
            .from('profiles')
            .update(updateFields)
            .eq('id', userId)
            .eq('coins', activeCoins)
            .gte('coins', price)
            .select('id')
            .single()
        : supabaseAdmin.from('profiles').update(updateFields).eq('id', userId).select('id').single();

      const { error: updErr } = await updateQuery;
      if (updErr) throw updErr;

      const fallbackInventory: UserProfileEffect[] = updatedBlob.owned_profile_effects.map(
        (entry, idx) => ({
          id: `${userId}:fx:${entry.effect_id}:${idx}`,
          user_id: userId,
          effect_id: entry.effect_id,
          purchase_price: entry.purchase_price,
          purchased_at: entry.purchased_at,
        })
      );

      res.json({
        ok: true,
        effectId,
        effect: item,
        coins: nextCoins,
        ownedProfileEffectIds: fallbackInventory.map((r) => r.effect_id),
        equippedProfileEffectId: updatedBlob.equipped_profile_effect_id ?? null,
        inventory: fallbackInventory,
        purchasePrice: price,
        purchasedAt,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to complete profile effect purchase.',
      });
    }
  });

  router.post('/effects/equip', async (req: ShopAuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const rawId = (req.body as { effectId?: unknown })?.effectId;
    const effectId =
      rawId === null || rawId === undefined || rawId === ''
        ? null
        : typeof rawId === 'string'
        ? rawId.trim()
        : '';

    if (effectId === '' || (effectId && !ALLOWED_PROFILE_EFFECT_IDS.has(effectId))) {
      res.status(400).json({ error: 'Invalid effectId.' });
      return;
    }

    try {
      const [
        { row: profileRow, hasProfileEffectsColumn },
        { profileEffectsCatalog, hasEffectsTable },
      ] = await Promise.all([
        resolveUserProfileRow(supabaseAdmin, fbUser.uid),
        loadProfileEffectsCatalog(supabaseAdmin),
      ]);

      if (!profileRow || typeof profileRow.id !== 'string') {
        res.status(404).json({ error: 'Player profile not found.' });
        return;
      }

      const userId = profileRow.id;
      if (effectId && !profileEffectsCatalog.some((e) => e.id === effectId)) {
        res.status(404).json({ error: 'Profile effect not found.' });
        return;
      }

      if (hasProfileEffectsColumn && hasEffectsTable) {
        if (effectId) {
          const ownRes = await supabaseAdmin
            .from('user_profile_effects')
            .select('id')
            .eq('user_id', userId)
            .eq('effect_id', effectId)
            .maybeSingle();

          if (!ownRes.error) {
            if (!ownRes.data) {
              res.status(403).json({
                error: 'Purchase this profile effect before equipping it.',
              });
              return;
            }
            const upd = await supabaseAdmin
              .from('profiles')
              .update({
                equipped_profile_effect_id: effectId,
                updated_at: new Date().toISOString(),
              })
              .eq('id', userId);
            if (upd.error) throw upd.error;
            res.json({ ok: true, equippedProfileEffectId: effectId });
            return;
          }
          if (!isMissingShopSchemaError(ownRes.error)) {
            throw ownRes.error;
          }
        } else {
          const upd = await supabaseAdmin
            .from('profiles')
            .update({
              equipped_profile_effect_id: null,
              updated_at: new Date().toISOString(),
            })
            .eq('id', userId);
          if (!upd.error) {
            res.json({ ok: true, equippedProfileEffectId: null });
            return;
          }
          if (!isMissingShopSchemaError(upd.error)) {
            throw upd.error;
          }
        }
      }

      const existingPrefs =
        profileRow.notification_prefs && typeof profileRow.notification_prefs === 'object'
          ? { ...(profileRow.notification_prefs as Record<string, unknown>) }
          : {};
      const blob = readFallbackShopBlob(existingPrefs);

      if (effectId && !blob.owned_profile_effects.some((e) => e.effect_id === effectId)) {
        res.status(403).json({
          error: 'Purchase this profile effect before equipping it.',
        });
        return;
      }

      const updatedBlob: FallbackShopBlob = {
        ...blob,
        equipped_profile_effect_id: effectId,
      };

      const { error: updErr } = await supabaseAdmin
        .from('profiles')
        .update({
          notification_prefs: {
            ...existingPrefs,
            shop: updatedBlob,
          },
          updated_at: new Date().toISOString(),
        })
        .eq('id', userId);

      if (updErr) throw updErr;

      res.json({ ok: true, equippedProfileEffectId: effectId });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to equip profile effect.',
      });
    }
  });

  router.post('/claim-coins', async (req: ShopAuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    try {
      const ownerCfgRes = await supabaseAdmin
        .from('platform_owner_settings')
        .select('settings')
        .eq('id', 'global')
        .maybeSingle();
      const rawCoinsCfg = (ownerCfgRes.data as any)?.settings?.coins;
      if (rawCoinsCfg && (rawCoinsCfg.coinsEnabled === false || rawCoinsCfg.dailyClaimEnabled === false)) {
        res.status(403).json({ error: 'Daily coin claims are currently disabled by application settings.' });
        return;
      }

      const { row: profileRow, hasMigrationColumns } = await resolveUserProfileRow(
        supabaseAdmin,
        fbUser.uid
      );

      if (!profileRow || typeof profileRow.id !== 'string') {
        res.status(404).json({ error: 'Player profile not found.' });
        return;
      }

      const userId = profileRow.id;
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const utcDate = getUtcDateKey(nowMs);
      const nextResetIso = getNextUtcMidnightIso(nowMs);
      const idempotencyKey = buildDailyLoginIdempotencyKey(userId, utcDate);

      if (hasMigrationColumns) {
        // 1. Preferred atomic database transaction via SECURITY DEFINER RPC (migration 039)
        if (typeof supabaseAdmin.rpc === 'function') {
          const rpcRes = await supabaseAdmin.rpc('claim_daily_coins_for_user', {
            p_user_id: userId,
          });
          if (!rpcRes.error && rpcRes.data && typeof rpcRes.data === 'object') {
            const payload = rpcRes.data as {
              coins?: number;
              added?: number;
              awarded?: number;
              transaction_id?: string | null;
              last_coin_claim_at?: string;
              next_claim_at?: string;
              utc_date?: string;
            };
            res.json({
              ok: true,
              coins: Number(payload.coins ?? 0),
              awarded: Number(payload.awarded ?? payload.added ?? DAILY_COIN_REWARD),
              transactionId: payload.transaction_id ?? null,
              lastCoinClaimAt: payload.last_coin_claim_at || nowIso,
              nextClaimAt: payload.next_claim_at || nextResetIso,
              utcDate: payload.utc_date || utcDate,
            });
            return;
          }
          if (rpcRes.error) {
            const rpcCode = String((rpcRes.error as { code?: unknown }).code || '');
            const rpcMsg = String(rpcRes.error.message || '');
            const isMissingRpc =
              rpcCode === '42883' ||
              rpcCode === 'PGRST202' ||
              rpcMsg.toLowerCase().includes('could not find the function') ||
              rpcMsg.toLowerCase().includes('does not exist');
            if (
              !isMissingRpc &&
              (rpcCode === 'P0001' ||
                rpcCode === '23505' ||
                rpcMsg.toLowerCase().includes('already claimed'))
            ) {
              res.status(429).json({
                error: 'Daily login reward already claimed today. Next claim resets at 00:00 UTC.',
                nextCoinClaimAt: nextResetIso,
                utcDate,
              });
              return;
            }
            if (!isMissingRpc) {
              throw rpcRes.error;
            }
          }
        }

        // 2. Fallback CAS update when migration 039 RPC is not yet installed (preserves 00:00 UTC rule & ledger)
        const lastClaim =
          typeof profileRow.last_coin_claim_at === 'string'
            ? profileRow.last_coin_claim_at
            : null;
        const nextClaimAt = computeNextClaimIso(lastClaim);
        if (nextClaimAt) {
          res.status(429).json({
            error: 'Daily login reward already claimed today. Next claim resets at 00:00 UTC.',
            nextCoinClaimAt: nextClaimAt,
            utcDate,
          });
          return;
        }

        const currentCoins =
          typeof profileRow.coins === 'number' && Number.isFinite(profileRow.coins)
            ? Math.max(0, Math.floor(profileRow.coins))
            : INITIAL_STARTER_COINS;

        const utcStartIso = `${utcDate}T00:00:00.000Z`;
        const upd = await supabaseAdmin
          .from('profiles')
          .update({
            coins: currentCoins + DAILY_COIN_REWARD,
            last_coin_claim_at: nowIso,
            updated_at: nowIso,
          })
          .eq('id', userId)
          .eq('coins', currentCoins)
          .or(`last_coin_claim_at.is.null,last_coin_claim_at.lt.${utcStartIso}`)
          .select('coins')
          .maybeSingle();

        if (!upd.error && upd.data) {
          let txId: string | null = null;
          try {
            const txRes = await supabaseAdmin
              .from('coin_transactions')
              .insert({
                user_id: userId,
                amount: DAILY_COIN_REWARD,
                balance_before: currentCoins,
                balance_after: Number(upd.data.coins),
                tx_type: 'daily_bonus',
                source_type: 'daily_login',
                source_id: utcDate,
                idempotency_key: idempotencyKey,
                metadata: {
                  reward_type: 'daily_login',
                  utc_date: utcDate,
                  reset_at: nextResetIso,
                },
                created_at: nowIso,
              })
              .select('id')
              .maybeSingle();
            if (txRes.data && typeof txRes.data.id === 'string') {
              txId = txRes.data.id;
            }
          } catch {
            // Optional table fallback when migration 032/039 is not yet installed
          }

          res.json({
            ok: true,
            coins: Number(upd.data.coins),
            awarded: DAILY_COIN_REWARD,
            transactionId: txId,
            lastCoinClaimAt: nowIso,
            nextClaimAt: nextResetIso,
            utcDate,
          });
          return;
        }
        if (!upd.error && !upd.data) {
          res.status(429).json({
            error: 'Daily login reward already claimed today. Next claim resets at 00:00 UTC.',
            nextCoinClaimAt: nextResetIso,
            utcDate,
          });
          return;
        }
        if (upd.error && !isMissingShopSchemaError(upd.error)) {
          throw upd.error;
        }
      }

      const existingPrefs =
        profileRow.notification_prefs && typeof profileRow.notification_prefs === 'object'
          ? { ...(profileRow.notification_prefs as Record<string, unknown>) }
          : {};
      const blob = readFallbackShopBlob(existingPrefs);
      const nextClaimAt = computeNextClaimIso(blob.last_coin_claim_at);
      if (nextClaimAt) {
        res.status(429).json({
          error: 'Daily login reward already claimed today. Next claim resets at 00:00 UTC.',
          nextCoinClaimAt: nextClaimAt,
          utcDate,
        });
        return;
      }

      const updatedBlob: FallbackShopBlob = {
        ...blob,
        coins: blob.coins + DAILY_COIN_REWARD,
        last_coin_claim_at: nowIso,
      };

      const { error: updErr } = await supabaseAdmin
        .from('profiles')
        .update({
          notification_prefs: {
            ...existingPrefs,
            shop: updatedBlob,
          },
          updated_at: nowIso,
        })
        .eq('id', userId);

      if (updErr) throw updErr;

      res.json({
        ok: true,
        coins: updatedBlob.coins,
        awarded: DAILY_COIN_REWARD,
        transactionId: null,
        lastCoinClaimAt: nowIso,
        nextClaimAt: nextResetIso,
        utcDate,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to claim coins.',
      });
    }
  });

  router.post('/admin/coin-adjustment', async (req: ShopAuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const body = (req.body ?? {}) as {
      targetEmail?: unknown;
      amount?: unknown;
      adjustmentKey?: unknown;
      reason?: unknown;
    };

    const targetEmail =
      typeof body.targetEmail === 'string' ? body.targetEmail.trim().toLowerCase() : '';
    const amount =
      typeof body.amount === 'number' && Number.isInteger(body.amount) ? body.amount : NaN;
    const rawKey = typeof body.adjustmentKey === 'string' ? body.adjustmentKey.trim() : '';
    const reason =
      typeof body.reason === 'string' && body.reason.trim()
        ? body.reason.trim().slice(0, 240)
        : 'Verified admin coin adjustment';

    if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      res.status(400).json({ error: 'Valid targetEmail is required.' });
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100000) {
      res.status(400).json({ error: 'amount must be an integer between 1 and 100000.' });
      return;
    }

    const adjustmentKey =
      rawKey ||
      `admin_grant_${targetEmail.replace(/[^a-z0-9]/gi, '_')}_${amount}_v1`;
    if (!/^[a-z0-9_.:-]{4,120}$/i.test(adjustmentKey)) {
      res.status(400).json({ error: 'Invalid adjustmentKey format.' });
      return;
    }

    try {
      // 1. Strict server-side admin verification from persisted profile app_role
      const callerRes = await supabaseAdmin
        .from('profiles')
        .select('id, email, app_role')
        .eq('firebase_uid', fbUser.uid)
        .maybeSingle();

      if (callerRes.error) throw callerRes.error;

      const caller = callerRes.data as {
        id?: string;
        email?: string | null;
        app_role?: string | null;
      } | null;

      if (!caller || caller.app_role !== 'admin') {
        res.status(403).json({
          error: 'Forbidden: administrator privileges are required for coin adjustments.',
          code: 'ADMIN_REQUIRED',
        });
        return;
      }

      // 2. Verify target account exists
      const targetQueryBase = supabaseAdmin
        .from('profiles')
        .select('id, email, coins, notification_prefs');
      const targetQuery =
        typeof (targetQueryBase as unknown as { ilike?: unknown }).ilike === 'function'
          ? (targetQueryBase as unknown as {
              ilike: (col: string, val: string) => typeof targetQueryBase;
            }).ilike('email', targetEmail)
          : targetQueryBase.eq('email', targetEmail);

      const targetRes = await targetQuery.maybeSingle();
      if (targetRes.error) throw targetRes.error;

      const target = targetRes.data as {
        id?: string;
        email?: string | null;
        coins?: number | null;
        notification_prefs?: unknown;
      } | null;

      if (!target || typeof target.id !== 'string') {
        res.status(404).json({
          error: `Account ${targetEmail} was not found.`,
          code: 'TARGET_NOT_FOUND',
        });
        return;
      }

      // 3. Enforce single-use idempotency via coin_audit_log table (or fallback prefs log)
      const existingAuditRes = await supabaseAdmin
        .from('coin_audit_log')
        .select('*')
        .eq('adjustment_key', adjustmentKey)
        .maybeSingle();

      const useAuditTable =
        !existingAuditRes.error ||
        (!isMissingShopSchemaError(existingAuditRes.error) &&
          existingAuditRes.error.code !== '42P01');

      if (existingAuditRes.error && useAuditTable) {
        throw existingAuditRes.error;
      }

      if (useAuditTable && existingAuditRes.data) {
        res.status(409).json({
          error: 'This coin adjustment has already been applied once.',
          code: 'ALREADY_APPLIED',
          auditRecord: existingAuditRes.data,
        });
        return;
      }

      const prefsRoot =
        target.notification_prefs && typeof target.notification_prefs === 'object'
          ? { ...(target.notification_prefs as Record<string, unknown>) }
          : {};
      const fallbackAuditList = Array.isArray(prefsRoot.coin_audit_log)
        ? (prefsRoot.coin_audit_log as Array<Record<string, unknown>>)
        : [];

      if (!useAuditTable) {
        const existingFallback = fallbackAuditList.find(
          (entry) => entry.adjustment_key === adjustmentKey
        );
        if (existingFallback) {
          res.status(409).json({
            error: 'This coin adjustment has already been applied once.',
            code: 'ALREADY_APPLIED',
            auditRecord: existingFallback,
          });
          return;
        }
      }

      const previousBalance =
        typeof target.coins === 'number' && Number.isFinite(target.coins)
          ? Math.floor(target.coins)
          : INITIAL_STARTER_COINS;
      const newBalance = previousBalance + amount;
      const nowIso = new Date().toISOString();

      if (useAuditTable) {
        const updRes = await supabaseAdmin
          .from('profiles')
          .update({ coins: newBalance, updated_at: nowIso })
          .eq('id', target.id)
          .eq('coins', previousBalance)
          .select('coins')
          .single();

        if (updRes.error || !updRes.data) {
          res.status(409).json({
            error: 'Target balance changed concurrently. Retry to verify latest balance.',
            code: 'BALANCE_CONFLICT',
          });
          return;
        }

        const auditInsert = await supabaseAdmin
          .from('coin_audit_log')
          .insert({
            adjustment_key: adjustmentKey,
            target_user_id: target.id,
            target_email: targetEmail,
            actor_user_id: caller.id ?? null,
            actor_email: caller.email ?? fbUser.email ?? null,
            amount,
            previous_balance: previousBalance,
            new_balance: newBalance,
            reason,
            created_at: nowIso,
          })
          .select('*')
          .single();

        if (auditInsert.error) {
          await supabaseAdmin
            .from('profiles')
            .update({ coins: previousBalance, updated_at: new Date().toISOString() })
            .eq('id', target.id)
            .eq('coins', newBalance);

          if (auditInsert.error.code === '23505') {
            res.status(409).json({
              error: 'This coin adjustment has already been applied once.',
              code: 'ALREADY_APPLIED',
            });
            return;
          }
          throw auditInsert.error;
        }

        res.json({
          ok: true,
          targetEmail,
          amount,
          previousBalance,
          newBalance,
          adjustmentKey,
          auditRecord: auditInsert.data,
        });
        return;
      }

      const fallbackRecord = {
        id: `audit_${Date.now()}`,
        adjustment_key: adjustmentKey,
        target_user_id: target.id,
        target_email: targetEmail,
        actor_user_id: caller.id ?? null,
        actor_email: caller.email ?? fbUser.email ?? null,
        amount,
        previous_balance: previousBalance,
        new_balance: newBalance,
        reason,
        created_at: nowIso,
      };

      const updFallback = await supabaseAdmin
        .from('profiles')
        .update({
          coins: newBalance,
          notification_prefs: {
            ...prefsRoot,
            coin_audit_log: [...fallbackAuditList, fallbackRecord],
          },
          updated_at: nowIso,
        })
        .eq('id', target.id)
        .eq('coins', previousBalance)
        .select('coins')
        .single();

      if (updFallback.error || !updFallback.data) {
        res.status(409).json({
          error: 'Target balance changed concurrently. Retry to verify latest balance.',
          code: 'BALANCE_CONFLICT',
        });
        return;
      }

      res.json({
        ok: true,
        targetEmail,
        amount,
        previousBalance,
        newBalance,
        adjustmentKey,
        auditRecord: fallbackRecord,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to process admin coin adjustment.',
      });
    }
  });

  /**
   * GET /api/shop/recipients?q=&limit=&offset=
   * Returns valid registered FLICK CHAT users eligible to receive gifts.
   * Excludes caller and blocked users; never exposes private emails.
   * Resilient to pre-Migration-008/016 schemas where `username` or
   * `equipped_decoration_id` columns may not exist yet.
   */
  router.get('/recipients', async (req: ShopAuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 48) : '';
    const cleanedQ = rawQ.replace(/^@+/, '').trim().toLowerCase();
    const limitRaw = Number(req.query.limit ?? 30);
    const offsetRaw = Number(req.query.offset ?? 0);
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(50, Math.floor(limitRaw))) : 30;
    const offset = Number.isFinite(offsetRaw) ? Math.max(0, Math.floor(offsetRaw)) : 0;

    try {
      const callerLookup = await supabaseAdmin
        .from('profiles')
        .select('id')
        .eq('firebase_uid', fbUser.uid)
        .maybeSingle();

      if (callerLookup.error) throw callerLookup.error;
      const callerId =
        callerLookup.data && typeof (callerLookup.data as { id?: unknown }).id === 'string'
          ? (callerLookup.data as { id: string }).id
          : null;

      if (!callerId) {
        res.status(404).json({ error: 'Player profile not found.' });
        return;
      }

      // Exclude users with blocked friendships in either direction
      const blockedIds = new Set<string>();
      try {
        const relRes = await supabaseAdmin
          .from('friendships')
          .select('requester_id, addressee_id, status')
          .or(`requester_id.eq.${callerId},addressee_id.eq.${callerId}`);
        if (!relRes.error && Array.isArray(relRes.data)) {
          for (const rel of relRes.data as Array<{
            requester_id: string;
            addressee_id: string;
            status: string;
          }>) {
            if (rel.status === 'blocked') {
              blockedIds.add(rel.requester_id === callerId ? rel.addressee_id : rel.requester_id);
            }
          }
        }
      } catch {
        // Non-fatal if friendships table query fails on minimal setup
      }

      // Query profiles with progressive schema fallback (never selects email)
      const selectAttempts = [
        'id, display_name, username, avatar_url, status, equipped_decoration_id, notification_prefs',
        'id, display_name, username, avatar_url, status, notification_prefs',
        'id, display_name, avatar_url, status, notification_prefs',
        'id, display_name, avatar_url',
      ];

      let rawRows: Array<Record<string, unknown>> | null = null;
      let lastErr: unknown = null;

      for (const cols of selectAttempts) {
        const attempt = await supabaseAdmin
          .from('profiles')
          .select(cols)
          .neq('id', callerId)
          .order('display_name', { ascending: true })
          .limit(300);

        if (!attempt.error) {
          rawRows = (Array.isArray(attempt.data) ? attempt.data : []) as unknown as Array<
            Record<string, unknown>
          >;
          lastErr = null;
          break;
        }
        lastErr = attempt.error;
        if (!isMissingShopSchemaError(attempt.error)) {
          const msg = String((attempt.error as { message?: unknown }).message || '').toLowerCase();
          if (!msg.includes('username') && !msg.includes('status') && !msg.includes('column')) {
            break;
          }
        }
      }

      if (rawRows === null) {
        throw lastErr || new Error('Unable to load gift recipients.');
      }

      const normalized = rawRows
        .filter((row) => {
          const id = typeof row.id === 'string' ? row.id : '';
          return Boolean(id && id !== callerId && !blockedIds.has(id));
        })
        .map((row) => {
          const prefs =
            row.notification_prefs && typeof row.notification_prefs === 'object'
              ? (row.notification_prefs as Record<string, unknown>)
              : null;
          const colUsername = typeof row.username === 'string' ? row.username.trim() : '';
          const prefsUsername =
            typeof prefs?.username === 'string' ? prefs.username.trim() : '';
          const displayName =
            typeof row.display_name === 'string' && row.display_name.trim()
              ? row.display_name.trim()
              : colUsername || prefsUsername || 'Player';
          const colDeco =
            typeof row.equipped_decoration_id === 'string'
              ? row.equipped_decoration_id.trim()
              : '';
          const prefsShop =
            prefs?.shop && typeof prefs.shop === 'object'
              ? (prefs.shop as Record<string, unknown>)
              : null;
          const prefsDeco =
            typeof prefsShop?.equipped_decoration_id === 'string'
              ? prefsShop.equipped_decoration_id.trim()
              : '';

          return {
            id: String(row.id),
            display_name: displayName,
            username: colUsername || prefsUsername || null,
            avatar_url: typeof row.avatar_url === 'string' ? row.avatar_url : null,
            status:
              row.status === 'online' ||
              row.status === 'away' ||
              row.status === 'dnd' ||
              row.status === 'offline'
                ? row.status
                : 'offline',
            equipped_decoration_id: colDeco || prefsDeco || null,
          };
        })
        .filter((user) => {
          if (!cleanedQ) return true;
          const uname = (user.username || '').toLowerCase();
          const dname = (user.display_name || '').toLowerCase();
          return uname.includes(cleanedQ) || dname.includes(cleanedQ);
        });

      const total = normalized.length;
      const page = normalized.slice(offset, offset + limit);

      res.json({
        recipients: page,
        total,
        hasMore: offset + page.length < total,
        offset,
        limit,
      });
    } catch (err) {
      console.warn('[ShopRecipients] Error loading recipients:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load gift recipients.',
      });
    }
  });

  async function hydrateGiftRecords(
    supabaseAdmin: SupabaseClient,
    rawGifts: Array<Record<string, unknown>>
  ): Promise<Array<Record<string, unknown>>> {
    const ids = Array.from(
      new Set(
        rawGifts
          .flatMap((g) => [String(g.sender_id || ''), String(g.recipient_id || '')])
          .filter(Boolean)
      )
    );
    const profMap = new Map<
      string,
      {
        id: string;
        display_name: string;
        username: string | null;
        avatar_url: string | null;
        equipped_decoration_id: string | null;
      }
    >();

    if (ids.length > 0) {
      const selectAttempts = [
        'id, display_name, username, avatar_url, equipped_decoration_id, notification_prefs',
        'id, display_name, username, avatar_url, notification_prefs',
        'id, display_name, avatar_url, notification_prefs',
        'id, display_name, avatar_url',
      ];
      for (const cols of selectAttempts) {
        const res = await supabaseAdmin.from('profiles').select(cols).in('id', ids);
        if (!res.error && Array.isArray(res.data)) {
          for (const row of res.data as unknown as Array<Record<string, unknown>>) {
            const prefs =
              row.notification_prefs && typeof row.notification_prefs === 'object'
                ? (row.notification_prefs as Record<string, unknown>)
                : null;
            const colUsername = typeof row.username === 'string' ? row.username.trim() : '';
            const prefsUsername =
              typeof prefs?.username === 'string' ? prefs.username.trim() : '';
            const colDeco =
              typeof row.equipped_decoration_id === 'string'
                ? row.equipped_decoration_id.trim()
                : '';
            const prefsShop =
              prefs?.shop && typeof prefs.shop === 'object'
                ? (prefs.shop as Record<string, unknown>)
                : null;
            const prefsDeco =
              typeof prefsShop?.equipped_decoration_id === 'string'
                ? prefsShop.equipped_decoration_id.trim()
                : '';
            const username = colUsername || prefsUsername || null;
            const displayName =
              typeof row.display_name === 'string' && row.display_name.trim()
                ? row.display_name.trim()
                : username || 'Player';
            profMap.set(String(row.id), {
              id: String(row.id),
              display_name: displayName,
              username,
              avatar_url: typeof row.avatar_url === 'string' ? row.avatar_url : null,
              equipped_decoration_id: colDeco || prefsDeco || null,
            });
          }
          break;
        }
      }
    }

    return rawGifts.map((g) => ({
      ...g,
      sender: profMap.get(String(g.sender_id || '')) ?? null,
      recipient: profMap.get(String(g.recipient_id || '')) ?? null,
    }));
  }

  /**
   * POST /api/shop/gift
   * Atomically deducts sender coins and creates a pending gift + notification for the recipient.
   * The recipient claims the item into their inventory via POST /api/shop/gifts/:giftId/receive.
   */
  router.post('/gift', async (req: ShopAuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const body = (req.body ?? {}) as {
      itemType?: unknown;
      itemId?: unknown;
      recipientUserId?: unknown;
      recipientUsername?: unknown;
      message?: unknown;
      idempotencyKey?: unknown;
    };

    const itemType =
      body.itemType === 'decoration' || body.itemType === 'profile_effect'
        ? body.itemType
        : 'decoration';
    const itemId = typeof body.itemId === 'string' ? body.itemId.trim() : '';
    let recipientUserId =
      typeof body.recipientUserId === 'string' ? body.recipientUserId.trim() : '';
    const recipientUsername =
      typeof body.recipientUsername === 'string'
        ? body.recipientUsername.trim().replace(/^@+/, '').toLowerCase()
        : '';
    const message =
      typeof body.message === 'string' ? body.message.trim().slice(0, 200) : '';
    const idempotencyKey =
      typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim().length >= 8
        ? body.idempotencyKey.trim().slice(0, 128)
        : `gift_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

    if (!itemId || (!recipientUserId && !recipientUsername)) {
      res.status(400).json({ error: 'itemId and a valid recipient are required.' });
      return;
    }

    try {
      const [
        { row: senderRow, hasMigrationColumns },
        { catalog, hasCatalogTable },
        { profileEffectsCatalog, hasEffectsTable },
      ] = await Promise.all([
        resolveUserProfileRow(supabaseAdmin, fbUser.uid),
        loadCatalog(supabaseAdmin),
        loadProfileEffectsCatalog(supabaseAdmin),
      ]);

      if (!senderRow || typeof senderRow.id !== 'string') {
        res.status(404).json({ error: 'Sender profile not found.' });
        return;
      }

      const senderId = senderRow.id;

      // Support lookup by @username if recipientUserId was not directly provided
      if (!recipientUserId && recipientUsername) {
        const profBase = supabaseAdmin.from('profiles').select('id, username');
        const byCol =
          typeof (profBase as unknown as { ilike?: unknown }).ilike === 'function'
            ? await (profBase as unknown as {
                ilike: (col: string, val: string) => typeof profBase;
              })
                .ilike('username', recipientUsername)
                .maybeSingle()
            : await profBase.eq('username', recipientUsername).maybeSingle();
        if (!byCol.error && byCol.data && typeof (byCol.data as { id?: unknown }).id === 'string') {
          recipientUserId = (byCol.data as { id: string }).id;
        }
      }

      if (!recipientUserId) {
        res.status(404).json({ error: 'Selected gift recipient does not exist.' });
        return;
      }

      if (senderId === recipientUserId) {
        res.status(400).json({
          error: 'You cannot send a gift to yourself.',
          code: 'SELF_GIFT_FORBIDDEN',
        });
        return;
      }

      // Enforce block boundaries
      try {
        const blockCheck = await supabaseAdmin
          .from('friendships')
          .select('requester_id, addressee_id, status')
          .or(`requester_id.eq.${senderId},addressee_id.eq.${senderId}`);
        if (
          !blockCheck.error &&
          Array.isArray(blockCheck.data) &&
          blockCheck.data.some((row) => {
            const r = row as { requester_id?: string; addressee_id?: string; status?: string };
            return (
              r.status === 'blocked' &&
              (r.requester_id === recipientUserId || r.addressee_id === recipientUserId)
            );
          })
        ) {
          res.status(403).json({ error: 'Unable to send gifts to this user.' });
          return;
        }
      } catch {
        // Non-fatal on minimal schemas
      }

      const recipientAttempts = [
        'id, display_name, username, avatar_url, equipped_decoration_id, notification_prefs',
        'id, display_name, avatar_url, notification_prefs',
      ];
      let recipientData: Record<string, unknown> | null = null;
      let lastRecipientErr: unknown = null;
      for (const cols of recipientAttempts) {
        const resRec = await supabaseAdmin
          .from('profiles')
          .select(cols)
          .eq('id', recipientUserId)
          .maybeSingle();
        if (!resRec.error) {
          recipientData = resRec.data as Record<string, unknown> | null;
          lastRecipientErr = null;
          break;
        }
        lastRecipientErr = resRec.error;
      }
      if (lastRecipientErr) throw lastRecipientErr;
      if (!recipientData) {
        res.status(404).json({ error: 'Selected gift recipient does not exist.' });
        return;
      }
      const recipientPrefs =
        recipientData.notification_prefs && typeof recipientData.notification_prefs === 'object'
          ? (recipientData.notification_prefs as Record<string, unknown>)
          : null;
      const recipient = {
        id: String(recipientData.id),
        display_name:
          typeof recipientData.display_name === 'string' && recipientData.display_name.trim()
            ? recipientData.display_name.trim()
            : 'Player',
        username:
          typeof recipientData.username === 'string' && recipientData.username.trim()
            ? recipientData.username.trim()
            : typeof recipientPrefs?.username === 'string' && recipientPrefs.username.trim()
            ? recipientPrefs.username.trim()
            : null,
        avatar_url:
          typeof recipientData.avatar_url === 'string' ? recipientData.avatar_url : null,
        equipped_decoration_id:
          typeof recipientData.equipped_decoration_id === 'string'
            ? recipientData.equipped_decoration_id
            : null,
        notification_prefs: recipientData.notification_prefs,
      };

      // Resolve item & authoritative DB/catalog price
      let itemName = '';
      let price = 0;
      if (itemType === 'decoration') {
        const item = catalog.find((d) => d.id === itemId);
        if (!item) {
          res.status(404).json({ error: 'Shop decoration not found.' });
          return;
        }
        if (!item.is_available) {
          res.status(400).json({ error: 'This decoration is not available for gifting.' });
          return;
        }
        itemName = item.name;
        price = Math.max(0, Math.floor(item.price_coins));
      } else {
        const effect = profileEffectsCatalog.find((e) => e.id === itemId);
        if (!effect) {
          res.status(404).json({ error: 'Profile effect not found.' });
          return;
        }
        if (!effect.is_available) {
          res.status(400).json({ error: 'This profile effect is not available for gifting.' });
          return;
        }
        itemName = effect.name;
        price = Math.max(0, Math.floor(effect.price_coins));
      }

      // Duplicate idempotency check
      const dupCheck = await supabaseAdmin
        .from('shop_gifts')
        .select('*')
        .eq('idempotency_key', idempotencyKey)
        .maybeSingle();

      const hasGiftsTable =
        !dupCheck.error ||
        !(
          dupCheck.error.code === '42P01' ||
          dupCheck.error.code === 'PGRST205' ||
          String(dupCheck.error.message || '').toLowerCase().includes('shop_gifts')
        );

      if (hasGiftsTable && dupCheck.data) {
        res.status(409).json({
          error: 'This gift transaction has already been processed.',
          code: 'DUPLICATE_GIFT',
          gift: dupCheck.data,
        });
        return;
      }

      // Verify recipient doesn't already own the item or have a pending unclaimed gift for it
      if (hasMigrationColumns) {
        const invTable = itemType === 'decoration' ? 'user_decorations' : 'user_profile_effects';
        const fkCol = itemType === 'decoration' ? 'decoration_id' : 'effect_id';
        const hasInvTable = itemType === 'decoration' ? hasCatalogTable : hasEffectsTable;

        if (hasInvTable) {
          const ownRes = await supabaseAdmin
            .from(invTable)
            .select('id')
            .eq('user_id', recipient.id)
            .eq(fkCol, itemId)
            .maybeSingle();
          if (!ownRes.error && ownRes.data) {
            res.status(409).json({
              error: `${recipient.display_name} already owns ${itemName}.`,
              code: 'RECIPIENT_ALREADY_OWNS',
            });
            return;
          }
        }
      } else {
        const recBlob = readFallbackShopBlob(recipient.notification_prefs);
        const alreadyOwned =
          itemType === 'decoration'
            ? recBlob.owned_decorations.some((d) => d.decoration_id === itemId)
            : recBlob.owned_profile_effects.some((e) => e.effect_id === itemId);
        if (alreadyOwned) {
          res.status(409).json({
            error: `${recipient.display_name} already owns ${itemName}.`,
            code: 'RECIPIENT_ALREADY_OWNS',
          });
          return;
        }
      }

      if (hasGiftsTable) {
        const pendingSameRes = await supabaseAdmin
          .from('shop_gifts')
          .select('id')
          .eq('recipient_id', recipient.id)
          .eq('item_id', itemId)
          .eq('status', 'pending')
          .maybeSingle();
        if (!pendingSameRes.error && pendingSameRes.data) {
          res.status(409).json({
            error: `${recipient.display_name} already has a pending gift for ${itemName}.`,
            code: 'PENDING_GIFT_EXISTS',
          });
          return;
        }
      }

      const senderBlob = readFallbackShopBlob(senderRow.notification_prefs);
      const currentCoins =
        hasMigrationColumns && typeof senderRow.coins === 'number' && Number.isFinite(senderRow.coins)
          ? senderRow.coins
          : senderBlob.coins;
      const unlimitedCoins = Boolean(senderBlob.unlimited_coins) || currentCoins >= 999_000_000;

      if (!unlimitedCoins && currentCoins < price) {
        res.status(400).json({
          error: `Insufficient coins to gift ${itemName}. You need ${price} Coins (${price - currentCoins} more).`,
          code: 'INSUFFICIENT_COINS',
          requiredCoins: price,
          currentCoins,
        });
        return;
      }

      const nextCoins = unlimitedCoins ? currentCoins : currentCoins - price;
      const nowIso = new Date().toISOString();

      // Atomic coin deduction for sender (if not unlimited)
      if (!unlimitedCoins) {
        if (hasMigrationColumns) {
          const deductRes = await supabaseAdmin
            .from('profiles')
            .update({ coins: nextCoins, updated_at: nowIso })
            .eq('id', senderId)
            .eq('coins', currentCoins)
            .gte('coins', price)
            .select('coins')
            .single();

          if (deductRes.error || !deductRes.data) {
            res.status(409).json({
              error: 'Your coin balance changed during gift checkout. Please retry.',
              code: 'BALANCE_CONFLICT',
            });
            return;
          }
        } else {
          const prefsRoot =
            senderRow.notification_prefs && typeof senderRow.notification_prefs === 'object'
              ? (senderRow.notification_prefs as Record<string, unknown>)
              : {};
          await supabaseAdmin
            .from('profiles')
            .update({
              notification_prefs: {
                ...prefsRoot,
                shop: { ...senderBlob, coins: nextCoins },
              },
              updated_at: nowIso,
            })
            .eq('id', senderId);
        }
      }

      const rollbackSenderCoins = async () => {
        if (!unlimitedCoins && hasMigrationColumns) {
          await supabaseAdmin
            .from('profiles')
            .update({ coins: currentCoins, updated_at: new Date().toISOString() })
            .eq('id', senderId)
            .eq('coins', nextCoins);
        }
      };

      // Record pending gift transaction (recipient claims item into inventory via /receive)
      let giftRecord: Record<string, unknown> = {
        id: `gift_${Date.now()}`,
        sender_id: senderId,
        recipient_id: recipient.id,
        gift_type: itemType,
        item_id: itemId,
        item_name: itemName,
        price_coins: price,
        payment_method: 'coins',
        message,
        idempotency_key: idempotencyKey,
        status: 'pending',
        received_at: null,
        created_at: nowIso,
      };

      if (hasGiftsTable) {
        const baseInsert = {
          sender_id: senderId,
          recipient_id: recipient.id,
          gift_type: itemType,
          item_id: itemId,
          item_name: itemName,
          price_coins: price,
          message,
          idempotency_key: idempotencyKey,
          status: 'pending',
          created_at: nowIso,
        };
        let giftIns = await supabaseAdmin
          .from('shop_gifts')
          .insert({ ...baseInsert, payment_method: 'coins' })
          .select('*')
          .single();
        if (
          giftIns.error &&
          String(giftIns.error.message || '').toLowerCase().includes('payment_method')
        ) {
          giftIns = await supabaseAdmin
            .from('shop_gifts')
            .insert(baseInsert)
            .select('*')
            .single();
        }
        if (giftIns.error) {
          await rollbackSenderCoins();
          if (giftIns.error.code === '23505') {
            res.status(409).json({
              error: 'This gift transaction has already been processed.',
              code: 'DUPLICATE_GIFT',
            });
            return;
          }
          if (giftIns.error.code === '23514') {
            res.status(503).json({
              error: 'Gift claiming requires database migration 034_pending_gift_receiving.sql.',
              code: 'MIGRATION_034_REQUIRED',
            });
            return;
          }
          throw giftIns.error;
        }
        if (giftIns.data) {
          giftRecord = giftIns.data as Record<string, unknown>;
        }
      }

      const senderPrefs =
        senderRow.notification_prefs && typeof senderRow.notification_prefs === 'object'
          ? (senderRow.notification_prefs as Record<string, unknown>)
          : null;
      const senderUsername =
        (typeof senderRow.username === 'string' && senderRow.username.trim()) ||
        (typeof senderPrefs?.username === 'string' && senderPrefs.username.trim()) ||
        null;
      const senderDisplay =
        typeof senderRow.display_name === 'string' && senderRow.display_name.trim()
          ? senderRow.display_name.trim()
          : fbUser.name || 'A friend';
      const senderHandle = senderUsername || senderDisplay;

      // Insert instant gift notification (entity_id stores gift UUID when available)
      const giftIdStr = String(giftRecord.id || '');
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        giftIdStr
      );
      const notifPayload = {
        user_id: recipient.id,
        actor_id: senderId,
        type: 'gift_received',
        title: `🎁 You received a gift from @${senderHandle}!`,
        body: message
          ? `@${senderHandle} sent you ${itemName}: "${message}"`
          : `@${senderHandle} sent you ${itemName}. Tap Receive to add it to your inventory!`,
        entity_id: isUuid ? giftIdStr : null,
        is_read: false,
      };
      const notifRes = await supabaseAdmin.from('notifications').insert(notifPayload);
      if (notifRes.error && notifRes.error.code === '23514') {
        await supabaseAdmin
          .from('notifications')
          .insert({ ...notifPayload, type: 'system' });
      }

      res.json({
        ok: true,
        coins: nextCoins,
        gift: {
          ...giftRecord,
          sender: {
            id: senderId,
            display_name: senderDisplay,
            username: senderUsername,
            avatar_url: typeof senderRow.avatar_url === 'string' ? senderRow.avatar_url : null,
            equipped_decoration_id:
              typeof senderRow.equipped_decoration_id === 'string'
                ? senderRow.equipped_decoration_id
                : null,
          },
          recipient: {
            id: recipient.id,
            display_name: recipient.display_name,
            username: recipient.username,
            avatar_url: recipient.avatar_url,
            equipped_decoration_id: recipient.equipped_decoration_id,
          },
        },
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to send gift.',
      });
    }
  });

  /**
   * POST /api/shop/gifts/:giftId/receive
   * Allows the intended recipient to claim a pending gift into their account inventory once.
   */
  router.post('/gifts/:giftId/receive', async (req: ShopAuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const giftId = typeof req.params.giftId === 'string' ? req.params.giftId.trim() : '';
    if (!giftId) {
      res.status(400).json({ error: 'Valid giftId is required.' });
      return;
    }

    try {
      const [
        { row: recipientRow, hasMigrationColumns, hasProfileEffectsColumn },
        { hasCatalogTable },
        { hasEffectsTable },
      ] = await Promise.all([
        resolveUserProfileRow(supabaseAdmin, fbUser.uid),
        loadCatalog(supabaseAdmin),
        loadProfileEffectsCatalog(supabaseAdmin),
      ]);

      if (!recipientRow || typeof recipientRow.id !== 'string') {
        res.status(404).json({ error: 'Player profile not found.' });
        return;
      }

      const recipientId = recipientRow.id;

      const giftRes = await supabaseAdmin
        .from('shop_gifts')
        .select('*')
        .eq('id', giftId)
        .maybeSingle();

      if (giftRes.error) {
        if (
          giftRes.error.code === '42P01' ||
          giftRes.error.code === 'PGRST205' ||
          String(giftRes.error.message || '').toLowerCase().includes('shop_gifts')
        ) {
          res.status(404).json({ error: 'Gift not found.' });
          return;
        }
        throw giftRes.error;
      }

      const gift = giftRes.data as Record<string, unknown> | null;
      if (!gift) {
        res.status(404).json({ error: 'Gift not found.' });
        return;
      }

      if (gift.recipient_id !== recipientId) {
        res.status(403).json({
          error: 'Only the gift recipient can receive this gift.',
          code: 'FORBIDDEN',
        });
        return;
      }

      if (gift.status === 'received' || gift.status === 'completed') {
        res.status(409).json({
          error: 'This gift has already been received.',
          code: 'ALREADY_RECEIVED',
        });
        return;
      }

      if (gift.status !== 'pending') {
        res.status(400).json({
          error: 'This gift cannot be claimed in its current status.',
          code: 'INVALID_GIFT_STATUS',
        });
        return;
      }

      const itemType =
        gift.gift_type === 'profile_effect' ? 'profile_effect' : 'decoration';
      const itemId = String(gift.item_id || '').trim();
      const itemName = String(gift.item_name || itemId);
      const priceCoins =
        typeof gift.price_coins === 'number' && Number.isFinite(gift.price_coins)
          ? Math.max(0, Math.floor(gift.price_coins))
          : 0;
      const nowIso = new Date().toISOString();

      // Atomic conditional transition pending -> received (blocks duplicate/concurrent claims)
      let claimRes = await supabaseAdmin
        .from('shop_gifts')
        .update({ status: 'received', received_at: nowIso })
        .eq('id', giftId)
        .eq('recipient_id', recipientId)
        .eq('status', 'pending')
        .select('*')
        .maybeSingle();

      if (
        claimRes.error &&
        String(claimRes.error.message || '').toLowerCase().includes('received_at')
      ) {
        claimRes = await supabaseAdmin
          .from('shop_gifts')
          .update({ status: 'received' })
          .eq('id', giftId)
          .eq('recipient_id', recipientId)
          .eq('status', 'pending')
          .select('*')
          .maybeSingle();
      }

      if (claimRes.error) throw claimRes.error;
      if (!claimRes.data) {
        res.status(409).json({
          error: 'This gift has already been received.',
          code: 'ALREADY_RECEIVED',
        });
        return;
      }

      const claimedGift = claimRes.data as Record<string, unknown>;
      const revertClaim = async () => {
        await supabaseAdmin
          .from('shop_gifts')
          .update({ status: 'pending', received_at: null })
          .eq('id', giftId)
          .eq('recipient_id', recipientId);
      };

      try {
        if (
          hasMigrationColumns &&
          (itemType === 'decoration' ? hasCatalogTable : hasProfileEffectsColumn && hasEffectsTable)
        ) {
          const grantRes =
            itemType === 'decoration'
              ? await supabaseAdmin.from('user_decorations').insert({
                  user_id: recipientId,
                  decoration_id: itemId,
                  purchase_price: priceCoins,
                  purchased_at: nowIso,
                })
              : await supabaseAdmin.from('user_profile_effects').insert({
                  user_id: recipientId,
                  effect_id: itemId,
                  purchase_price: priceCoins,
                  purchased_at: nowIso,
                });

          if (grantRes.error && grantRes.error.code !== '23505') {
            throw grantRes.error;
          }
        } else {
          const recPrefsRoot =
            recipientRow.notification_prefs && typeof recipientRow.notification_prefs === 'object'
              ? (recipientRow.notification_prefs as Record<string, unknown>)
              : {};
          const recBlob = readFallbackShopBlob(recPrefsRoot);
          const alreadyInBlob =
            itemType === 'decoration'
              ? recBlob.owned_decorations.some((d) => d.decoration_id === itemId)
              : recBlob.owned_profile_effects.some((e) => e.effect_id === itemId);

          if (!alreadyInBlob) {
            const updatedBlob =
              itemType === 'decoration'
                ? {
                    ...recBlob,
                    owned_decorations: [
                      ...recBlob.owned_decorations,
                      { decoration_id: itemId, purchase_price: priceCoins, purchased_at: nowIso },
                    ],
                  }
                : {
                    ...recBlob,
                    owned_profile_effects: [
                      ...recBlob.owned_profile_effects,
                      { effect_id: itemId, purchase_price: priceCoins, purchased_at: nowIso },
                    ],
                  };

            const updErr = await supabaseAdmin
              .from('profiles')
              .update({
                notification_prefs: { ...recPrefsRoot, shop: updatedBlob },
                updated_at: nowIso,
              })
              .eq('id', recipientId);
            if (updErr.error) throw updErr.error;
          }
        }
      } catch (grantErr) {
        await revertClaim();
        throw grantErr;
      }

      // Mark corresponding notification read (non-fatal)
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(giftId)) {
        try {
          await supabaseAdmin
            .from('notifications')
            .update({ is_read: true })
            .eq('user_id', recipientId)
            .eq('entity_id', giftId);
        } catch {
          // Non-fatal
        }
      }

      // Return refreshed inventory
      let ownedDecorationRecords: UserDecoration[] = [];
      let ownedProfileEffectRecords: UserProfileEffect[] = [];

      if (hasMigrationColumns && hasCatalogTable) {
        const invRes = await supabaseAdmin
          .from('user_decorations')
          .select('*')
          .eq('user_id', recipientId)
          .order('purchased_at', { ascending: false });
        if (!invRes.error && Array.isArray(invRes.data)) {
          ownedDecorationRecords = (invRes.data as UserDecoration[]).filter((r) =>
            ALLOWED_DECORATION_IDS.has(r.decoration_id)
          );
        }
      }
      if (hasProfileEffectsColumn && hasEffectsTable) {
        const fxRes = await supabaseAdmin
          .from('user_profile_effects')
          .select('*')
          .eq('user_id', recipientId)
          .order('purchased_at', { ascending: false });
        if (!fxRes.error && Array.isArray(fxRes.data)) {
          ownedProfileEffectRecords = (fxRes.data as UserProfileEffect[]).filter((r) =>
            ALLOWED_PROFILE_EFFECT_IDS.has(r.effect_id)
          );
        }
      }

      if (ownedDecorationRecords.length === 0 && itemType === 'decoration') {
        const freshProf = await supabaseAdmin
          .from('profiles')
          .select('notification_prefs')
          .eq('id', recipientId)
          .maybeSingle();
        const blob = readFallbackShopBlob(freshProf.data?.notification_prefs ?? recipientRow.notification_prefs);
        ownedDecorationRecords = blob.owned_decorations
          .filter((item) => ALLOWED_DECORATION_IDS.has(item.decoration_id))
          .map((item, idx) => ({
            id: `${recipientId}:${item.decoration_id}:${idx}`,
            user_id: recipientId,
            decoration_id: item.decoration_id,
            purchase_price: item.purchase_price,
            purchased_at: item.purchased_at,
          }));
      }

      const [hydratedGift] = await hydrateGiftRecords(supabaseAdmin, [claimedGift]);

      res.json({
        ok: true,
        gift: hydratedGift ?? claimedGift,
        itemType,
        itemId,
        itemName,
        ownedDecorationIds: ownedDecorationRecords.map((r) => r.decoration_id),
        ownedRecords: ownedDecorationRecords,
        ownedProfileEffectIds: ownedProfileEffectRecords.map((r) => r.effect_id),
        ownedProfileEffectRecords,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to receive gift.',
      });
    }
  });

  /**
   * GET /api/shop/gifts
   * Returns hydrated gift history (pendingReceived, sentGifts, receivedGifts) for the authenticated user.
   */
  router.get('/gifts', async (req: ShopAuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    try {
      const { row: profileRow } = await resolveUserProfileRow(supabaseAdmin, fbUser.uid);
      if (!profileRow || typeof profileRow.id !== 'string') {
        res.status(404).json({ error: 'Player profile not found.' });
        return;
      }

      const userId = profileRow.id;
      const giftRes = await supabaseAdmin
        .from('shop_gifts')
        .select('*')
        .or(`sender_id.eq.${userId},recipient_id.eq.${userId}`)
        .order('created_at', { ascending: false })
        .limit(100);

      if (giftRes.error) {
        if (
          giftRes.error.code === '42P01' ||
          giftRes.error.code === 'PGRST205' ||
          String(giftRes.error.message || '').toLowerCase().includes('shop_gifts')
        ) {
          res.json({ gifts: [], pendingReceived: [], sentGifts: [], receivedGifts: [] });
          return;
        }
        throw giftRes.error;
      }

      const rawList = Array.isArray(giftRes.data)
        ? (giftRes.data as Array<Record<string, unknown>>)
        : [];
      const hydrated = await hydrateGiftRecords(supabaseAdmin, rawList);

      res.json({
        gifts: hydrated,
        pendingReceived: hydrated.filter(
          (g) => g.recipient_id === userId && g.status === 'pending'
        ),
        sentGifts: hydrated.filter((g) => g.sender_id === userId),
        receivedGifts: hydrated.filter((g) => g.recipient_id === userId),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load shop gifts.',
      });
    }
  });

  return router;
}
