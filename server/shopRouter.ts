import express, { type NextFunction, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_AVATAR_DECORATIONS,
  DEFAULT_PROFILE_EFFECTS,
} from '../src/data/shopCatalog';
import type {
  AvatarDecoration,
  ProfileEffect,
  ShopStatePayload,
  UserDecoration,
  UserProfileEffect,
} from '../src/types/flick';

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

const DAILY_COIN_REWARD = 250;
const CLAIM_COOLDOWN_MS = 12 * 60 * 60 * 1000;
const INITIAL_STARTER_COINS = 1000;
const ALLOWED_PROFILE_EFFECT_IDS = new Set([
  '1481391006199971951',
]);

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
  };
}

function computeNextClaimIso(lastClaimAt: string | null): string | null {
  if (!lastClaimAt) return null;
  const ms = new Date(lastClaimAt).getTime();
  if (!Number.isFinite(ms)) return null;
  const nextMs = ms + CLAIM_COOLDOWN_MS;
  if (nextMs <= Date.now()) return null;
  return new Date(nextMs).toISOString();
}

export function createShopRouter(deps: {
  authMiddleware: (req: ShopAuthenticatedRequest, res: Response, next: NextFunction) => Promise<void>;
  resolveSupabaseAdmin: () => SupabaseClient | null;
}) {
  const router = express.Router();

  router.use(deps.authMiddleware);

  async function resolveUserProfileRow(supabaseAdmin: SupabaseClient, firebaseUid: string) {
    const full = await supabaseAdmin
      .from('profiles')
      .select(
        'id, coins, shards, equipped_decoration_id, equipped_profile_effect_id, last_coin_claim_at, notification_prefs'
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

    if (!res.error && Array.isArray(res.data) && res.data.length > 0) {
      const fireAuraOnly = (res.data as AvatarDecoration[])
        .filter((item) => item.id === 'inferno_eternal_fire')
        .map((item) => ({
          ...item,
          name: 'FIRE AURA',
          description:
            'Blazing obsidian-crimson halo crowned with living white-hot cel flames, rising sparks, and a pulsing ember medallion.',
          is_available: true,
          is_trending: true,
          sort_order: 1,
          accent_color: '#EF4444',
        }));

      return {
        catalog: fireAuraOnly.length > 0 ? fireAuraOnly : DEFAULT_AVATAR_DECORATIONS,
        hasCatalogTable: true,
      };
    }

    if (res.error && !isMissingShopSchemaError(res.error)) {
      throw res.error;
    }

    return {
      catalog: DEFAULT_AVATAR_DECORATIONS,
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

    if (!res.error && Array.isArray(res.data) && res.data.length > 0) {
      const filtered = (res.data as ProfileEffect[]).filter((item) =>
        ALLOWED_PROFILE_EFFECT_IDS.has(item.id)
      );
      return {
        profileEffectsCatalog: filtered.length > 0 ? filtered : DEFAULT_PROFILE_EFFECTS,
        hasEffectsTable: true,
      };
    }

    if (res.error && !isMissingShopSchemaError(res.error)) {
      throw res.error;
    }

    return {
      profileEffectsCatalog: DEFAULT_PROFILE_EFFECTS,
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
          ownedDecorationRecords = ((invRes.data ?? []) as UserDecoration[]).filter(
            (r) => r.decoration_id === 'inferno_eternal_fire'
          );
          const rawEquipped =
            typeof profileRow.equipped_decoration_id === 'string'
              ? profileRow.equipped_decoration_id.trim()
              : null;
          equippedDecorationId =
            rawEquipped === 'inferno_eternal_fire' ? 'inferno_eternal_fire' : null;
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
          .filter((item) => item.decoration_id === 'inferno_eternal_fire')
          .map((item, idx) => ({
            id: `${userId}:${item.decoration_id}:${idx}`,
            user_id: userId,
            decoration_id: item.decoration_id,
            purchase_price: item.purchase_price,
            purchased_at: item.purchased_at,
          }));
        equippedDecorationId =
          blob.equipped_decoration_id === 'inferno_eternal_fire'
            ? 'inferno_eternal_fire'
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
      const updatedBlob: FallbackShopBlob = {
        ...blob,
        coins: blob.coins - price,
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

      const nextCoins = activeCoins - price;
      const purchasedAt = new Date().toISOString();
      const updatedBlob: FallbackShopBlob = {
        ...blob,
        coins: nextCoins,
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
      const { row: profileRow, hasMigrationColumns } = await resolveUserProfileRow(
        supabaseAdmin,
        fbUser.uid
      );

      if (!profileRow || typeof profileRow.id !== 'string') {
        res.status(404).json({ error: 'Player profile not found.' });
        return;
      }

      const userId = profileRow.id;
      const nowIso = new Date().toISOString();

      if (hasMigrationColumns) {
        const lastClaim =
          typeof profileRow.last_coin_claim_at === 'string'
            ? profileRow.last_coin_claim_at
            : null;
        const nextClaimAt = computeNextClaimIso(lastClaim);
        if (nextClaimAt) {
          res.status(429).json({
            error: 'Daily coin reward already claimed. Come back later for more coins.',
            nextCoinClaimAt: nextClaimAt,
          });
          return;
        }

        const currentCoins =
          typeof profileRow.coins === 'number' && Number.isFinite(profileRow.coins)
            ? profileRow.coins
            : INITIAL_STARTER_COINS;

        const upd = await supabaseAdmin
          .from('profiles')
          .update({
            coins: currentCoins + DAILY_COIN_REWARD,
            last_coin_claim_at: nowIso,
            updated_at: nowIso,
          })
          .eq('id', userId)
          .eq('coins', currentCoins)
          .select('coins')
          .single();

        if (!upd.error && upd.data) {
          const nextIso = new Date(Date.now() + CLAIM_COOLDOWN_MS).toISOString();
          res.json({
            ok: true,
            coins: Number(upd.data.coins),
            awarded: DAILY_COIN_REWARD,
            lastCoinClaimAt: nowIso,
            nextClaimAt: nextIso,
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
          error: 'Daily coin reward already claimed. Come back later for more coins.',
          nextCoinClaimAt: nextClaimAt,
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

      const nextIso = new Date(Date.now() + CLAIM_COOLDOWN_MS).toISOString();
      res.json({
        ok: true,
        coins: updatedBlob.coins,
        awarded: DAILY_COIN_REWARD,
        lastCoinClaimAt: nowIso,
        nextClaimAt: nextIso,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to claim coins.',
      });
    }
  });

  return router;
}
