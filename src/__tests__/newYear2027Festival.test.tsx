import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import express from 'express';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  ALL_AVATAR_DECORATIONS,
  ALL_PROFILE_EFFECTS,
  DEFAULT_AVATAR_DECORATIONS,
  DEFAULT_PROFILE_EFFECTS,
} from '../data/shopCatalog';
import {
  DEFAULT_FESTIVAL_END_ISO,
  NEW_YEAR_2027_DECORATIONS,
  NEW_YEAR_2027_DECORATION_IDS,
  NEW_YEAR_2027_EFFECTS,
  NEW_YEAR_2027_EFFECT_IDS,
  NEW_YEAR_2027_MISSIONS,
  getDefaultNewYearFestivalConfig,
  isFestivalActive,
  isFestivalExpired,
} from '../data/newYear2027Catalog';
import { AnimatedAvatarDecoration } from '../components/AnimatedAvatarDecoration';
import { ProfileEffectOverlay } from '../components/ProfileEffectOverlay';
import { NewYear2027FireworksOverlay } from '../components/NewYear2027FireworksOverlay';
import { NewYearLaunchPopup } from '../components/NewYearLaunchPopup';
import { NewYearFestivalPanel } from '../components/NewYearFestivalPanel';
import { ShopView } from '../components/ShopView';
import { CoinCenterView } from '../components/CoinCenterView';
import { OwnerNewYearEventSection } from '../components/OwnerPanel/OwnerNewYearEventSection';
import { createShopRouter, type ShopAuthenticatedRequest } from '../../server/shopRouter';
import {
  createFestivalRouter,
  loadNewYearFestivalConfig,
  type FestivalAuthenticatedRequest,
} from '../../server/festivalRouter';
import type { NewYearFestivalState, Profile } from '../types/flick';

function createMockSupabase(seed: Record<string, any[]> = {}) {
  const tables = new Map<string, any[]>();
  for (const [k, rows] of Object.entries(seed)) {
    tables.set(k, rows.map((r) => ({ ...r })));
  }
  let seq = 1;
  const nextId = (prefix: string) => `${prefix}-${seq++}`;

  const getRows = (table: string) => {
    if (!tables.has(table)) tables.set(table, []);
    return tables.get(table)!;
  };

  function makeBuilder(table: string) {
    let op: 'select' | 'insert' | 'update' | 'upsert' = 'select';
    let payload: any = null;
    let upsertOpts: { onConflict?: string } | undefined;
    const filters: Array<(row: any) => boolean> = [];
    let orderCol: string | null = null;
    let orderAsc = true;
    let limitCount: number | null = null;

    const matches = (row: any) => filters.every((fn) => fn(row));

    const exec = async () => {
      const rows = getRows(table);
      if (op === 'insert') {
        const list = Array.isArray(payload) ? payload : [payload];
        const inserted: any[] = [];
        for (const item of list) {
          const copy = { id: item.id || nextId(table.slice(0, 4)), ...item };
          rows.push(copy);
          inserted.push(copy);
        }
        return { data: Array.isArray(payload) ? inserted : inserted[0], error: null };
      }
      if (op === 'upsert') {
        const list = Array.isArray(payload) ? payload : [payload];
        const conflictKey = upsertOpts?.onConflict || 'id';
        const out: any[] = [];
        for (const item of list) {
          const existing = rows.find((r) => r[conflictKey] === item[conflictKey]);
          if (existing) {
            Object.assign(existing, item);
            out.push(existing);
          } else {
            const copy = { id: item.id || nextId(table.slice(0, 4)), ...item };
            rows.push(copy);
            out.push(copy);
          }
        }
        return { data: Array.isArray(payload) ? out : out[0], error: null };
      }
      if (op === 'update') {
        const matched = rows.filter(matches);
        for (const r of matched) {
          Object.assign(r, payload);
        }
        return { data: matched, error: null };
      }

      let matched = rows.filter(matches);
      if (orderCol) {
        const col = orderCol;
        matched = [...matched].sort((a, b) => {
          const av = a[col];
          const bv = b[col];
          if (av === bv) return 0;
          if (av === undefined || av === null) return 1;
          if (bv === undefined || bv === null) return -1;
          return (av < bv ? -1 : 1) * (orderAsc ? 1 : -1);
        });
      }
      if (limitCount !== null) {
        matched = matched.slice(0, limitCount);
      }
      return { data: matched, count: matched.length, error: null };
    };

    const builder: any = {
      select: () => builder,
      insert: (row: any) => {
        op = 'insert';
        payload = row;
        return builder;
      },
      upsert: (row: any, opts?: { onConflict?: string }) => {
        op = 'upsert';
        payload = row;
        upsertOpts = opts;
        return builder;
      },
      update: (patch: any) => {
        op = 'update';
        payload = patch;
        return builder;
      },
      eq: (k: string, v: any) => {
        filters.push((row) => row[k] === v);
        return builder;
      },
      is: (k: string, v: any) => {
        filters.push((row) => (v === null ? row[k] === null || row[k] === undefined : row[k] === v));
        return builder;
      },
      gte: (k: string, v: any) => {
        filters.push((row) => Number(row[k]) >= Number(v));
        return builder;
      },
      in: (k: string, vals: any[]) => {
        filters.push((row) => vals.includes(row[k]));
        return builder;
      },
      order: (col: string, opts?: { ascending?: boolean }) => {
        orderCol = col;
        orderAsc = opts?.ascending !== false;
        return builder;
      },
      limit: (n: number) => {
        limitCount = n;
        return builder;
      },
      maybeSingle: async () => {
        const res = await exec();
        if (res.error) return res;
        const first = Array.isArray(res.data) ? (res.data[0] ?? null) : res.data;
        return { data: first, error: null };
      },
      single: async () => {
        const res = await exec();
        if (res.error) return res;
        const first = Array.isArray(res.data) ? (res.data[0] ?? null) : res.data;
        if (!first) return { data: null, error: { message: 'Row not found' } };
        return { data: first, error: null };
      },
      then: (resolve: any, reject: any) => exec().then(resolve, reject),
    };
    return builder;
  }

  return {
    from: (table: string) => makeBuilder(table),
    _tables: tables,
  };
}

async function withTestServer(
  configureApp: (app: express.Express) => void,
  run: (baseUrl: string) => Promise<void>
) {
  const app = express();
  app.use(express.json());
  configureApp(app);
  const server = await new Promise<ReturnType<express.Express['listen']>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await run(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

describe('Flick Chat New Year 2027 Mega Event & Profile Fireworks Festival', () => {
  it('preserves base shop catalog counts while extending ALL_AVATAR_DECORATIONS and ALL_PROFILE_EFFECTS with 4+4 NY2027 items', () => {
    expect(DEFAULT_AVATAR_DECORATIONS).toHaveLength(16);
    expect(DEFAULT_PROFILE_EFFECTS).toHaveLength(1);
    expect(NEW_YEAR_2027_DECORATIONS).toHaveLength(4);
    expect(NEW_YEAR_2027_EFFECTS).toHaveLength(4);
    expect(ALL_AVATAR_DECORATIONS).toHaveLength(20);
    expect(ALL_PROFILE_EFFECTS).toHaveLength(5);
    expect(NEW_YEAR_2027_MISSIONS).toHaveLength(2);
    expect(NEW_YEAR_2027_MISSIONS[0].timed).toBe(true);
    expect(NEW_YEAR_2027_MISSIONS[0].durationSeconds).toBe(90);
    expect(NEW_YEAR_2027_MISSIONS[0].requiresAd).toBe(false);
    expect(NEW_YEAR_2027_MISSIONS[1].requiresAd).toBe(true);
    expect(NEW_YEAR_2027_MISSIONS[1].unlockOffsetDays).toBe(2);
  });

  it('removes the group channel header toolbar icons (Boost, Search, Events, Pin, Broadcast, Notification, Settings) cleanly from ChatThread', () => {
    const chatThreadPath = path.resolve(process.cwd(), 'src/components/ChatThread.tsx');
    const source = fs.readFileSync(chatThreadPath, 'utf8');
    const headerStart = source.indexOf('<header');
    const headerEnd = source.indexOf('</header>', headerStart);
    expect(headerStart).toBeGreaterThan(-1);
    expect(headerEnd).toBeGreaterThan(headerStart);
    const headerBlock = source.slice(headerStart, headerEnd);

    expect(headerBlock).toContain('Back to channels');
    expect(headerBlock).toContain('Open channel details');
    expect(headerBlock).not.toContain('Open Server Boosts');
    expect(headerBlock).not.toContain('Search messages');
    expect(headerBlock).not.toContain('Channel notification preferences');
    expect(headerBlock).not.toContain('Pinned messages');
    expect(headerBlock).not.toContain('Open voice room');
    expect(headerBlock).not.toContain('Group info and settings');
    expect(headerBlock).toContain('{isPrivateDm && (');
  });

  it('renders all 4 New Year 2027 3D HDR profile decorations across circular and square shapes without adding avatar borders', () => {
    for (const id of NEW_YEAR_2027_DECORATION_IDS) {
      for (const shape of ['circle', 'rounded'] as const) {
        const html = renderToStaticMarkup(
          React.createElement(AnimatedAvatarDecoration, {
            decorationId: id,
            shape,
            size: 'hero',
            name: 'Aria',
          })
        );
        expect(html).toContain('data-decoration-id="' + id + '"');
        expect(html).toContain('<svg');
      }
    }
  });

  it('renders legacy Web Slingers and all 4 New Year 2027 profile effects as non-blocking overlays', () => {
    const legacyHtml = renderToStaticMarkup(
      React.createElement(ProfileEffectOverlay, { effectId: '1481391006199971951' })
    );
    expect(legacyHtml).toContain('data-profile-effect="1481391006199971951"');
    expect(legacyHtml).toContain('pointer-events-none');

    for (const fxId of NEW_YEAR_2027_EFFECT_IDS) {
      const html = renderToStaticMarkup(
        React.createElement(ProfileEffectOverlay, {
          effectId: fxId,
          durationSec: 5,
          playOnce: true,
          active: true,
          replayKey: 1,
        })
      );
      expect(html).toContain(`data-profile-effect="${fxId}"`);
      expect(html).toContain('data-effect-duration="5"');
      expect(html).toContain('pointer-events-none');

      const inactiveHtml = renderToStaticMarkup(
        React.createElement(ProfileEffectOverlay, {
          effectId: fxId,
          durationSec: 5,
          playOnce: true,
          active: false,
          replayKey: 1,
        })
      );
      expect(inactiveHtml).toBe('');
    }
  });

  it('renders NewYear2027FireworksOverlay and NewYearLaunchPopup with golden 2027 typography and dynamic username greeting', () => {
    const overlayHtml = renderToStaticMarkup(
      React.createElement(NewYear2027FireworksOverlay, {
        open: true,
        userName: 'Nova',
        reducedMotion: false,
      })
    );
    expect(overlayHtml).toContain('2027');
    expect(overlayHtml).toContain('Happy New Year, Nova!');
    expect(overlayHtml).toContain('pointer-events-none');

    const popupHtml = renderToStaticMarkup(
      React.createElement(NewYearLaunchPopup, {
        open: true,
        userName: 'Zed',
        username: 'zed_official',
        reducedMotion: true,
        onDismiss: () => {},
        onOpenFestival: () => {},
      })
    );
    expect(popupHtml).toContain('2027');
    expect(popupHtml).toContain('Happy New Year 2027!');
    expect(popupHtml).toContain('Happy New Year, @zed_official!');
    expect(popupHtml).toContain('ny2027-launch-popup-close');
  });

  it('renders NEW YEAR 2027 COLLECTION (decorations + effects) alongside legacy Coming Soon items in ShopView', () => {
    const profile: Profile = {
      id: 'user-1',
      firebase_uid: 'fb-user-1',
      display_name: 'Aria',
      username: 'aria',
      avatar_url: null,
      coins: 9000,
      shards: 0,
      equipped_decoration_id: null,
      equipped_profile_effect_id: null,
      created_at: '2026-01-01T00:00:00.000Z',
    } as Profile;

    const html = renderToStaticMarkup(
      React.createElement(ShopView, {
        profile,
        catalog: ALL_AVATAR_DECORATIONS,
        profileEffectsCatalog: ALL_PROFILE_EFFECTS,
        ownedDecorationIds: [],
        ownedProfileEffectIds: [],
        coins: 9000,
        lastCoinClaimAt: null,
        equippedDecorationId: null,
        equippedProfileEffectId: null,
        festivalConfig: getDefaultNewYearFestivalConfig(),
        reducedMotion: true,
        onClose: () => {},
        onPurchase: async () => {},
        onEquip: async () => {},
        onPurchaseProfileEffect: async () => {},
        onEquipProfileEffect: async () => {},
        onClaimCoins: async () => ({ awarded: 50, coins: 9050, nextClaimAt: '' }),
      })
    );

    expect(html).toContain('HAPPY NEW YEAR FESTIVAL');
    expect(html).toContain('New Year Avatar Decorations');
    expect(html).toContain('New Year Profile Effects');
    expect(html).toContain('aria-label="Avatar Decoration"');
    expect(html).toContain('BANNER STORE');
    expect(html).toContain('NAMEPLATES');
    expect(html).toContain('PROFILE EFFECTS');
    expect(html).toContain('Golden Fireworks 2027');
    expect(html).toContain('Royal Golden Crown 2027');
    expect(html).toContain('Golden Fireworks');
    expect(html).toContain('Royal Celebration');
    expect(html).toContain('Celestial Stardust');
    expect(html).toContain('Monochrome Aura');
    expect(html).not.toContain('aria-label="PROFILE DECORATIONS"');
  });

  it('renders Daily Video Challenge #2 card and New Year Festival 2027 hub inside CoinCenterView', () => {
    const config = getDefaultNewYearFestivalConfig();
    const festivalState: NewYearFestivalState = {
      config,
      isActive: true,
      isExpired: false,
      currentDay: 1,
      shouldShowPopup: false,
      popupDismissedAt: null,
      lastDailyBonusDate: null,
      canClaimDailyBonusToday: true,
      missions: NEW_YEAR_2027_MISSIONS.map((m) => ({
        day: m.day,
        startedAt: null,
        completedAt: null,
        claimedAt: null,
        unlockMode: m.unlockMode,
        requiresAd: m.requiresAd,
        unlocksAt: '2027-01-03T00:00:00.000Z',
        rewardCoins: m.defaultRewardCoins,
        unlockItemId: m.unlockItemId,
        unlockItemName: m.unlockItemName,
        unlockItemType: m.unlockItemType,
        title: m.title,
        description: m.description,
        durationSeconds: m.durationSeconds,
        accentColor: m.accentColor,
        status: m.day === 1 ? 'available' : 'locked',
      })),
      rewardHistory: [],
      festivalCoinsEarned: 0,
      unlockedItemIds: [],
      balance: 1000,
      migration060Applied: true,
    };

    const html = renderToStaticMarkup(
      React.createElement(CoinCenterView, {
        currentBalance: 1000,
        reducedMotion: true,
        festivalState,
        initialState: {
          balance: 1000,
          karachiDate: '2027-01-01',
          nextResetAt: '2027-01-01T19:00:00.000Z',
          isAccountCreationDay: false,
          dailyQuota: 10,
          tasks: [
            {
              id: 'task-1',
              user_id: 'user-1',
              task_date: '2027-01-01',
              task_index: 1,
              task_type: 'rewarded_video',
              title: 'Daily Video Challenge #1',
              description: 'Watch a verified Unity rewarded video to earn 250 Coins.',
              reward_coins: 250,
              provider: 'unity_ads',
              placement_id: 'Rewarded_Android',
              status: 'pending',
              ad_session_id: null,
              completed_at: null,
              claimed_at: null,
              expires_at: '2027-01-01T19:00:00.000Z',
              created_at: '2027-01-01T00:00:00.000Z',
              updated_at: '2027-01-01T00:00:00.000Z',
            },
            {
              id: 'task-2',
              user_id: 'user-1',
              task_date: '2027-01-01',
              task_index: 2,
              task_type: 'rewarded_video',
              title: 'Daily Video Challenge #2',
              description: 'Watch a verified Unity rewarded video to unlock 250 Coins.',
              reward_coins: 250,
              provider: 'unity_ads',
              placement_id: 'Rewarded_Android',
              status: 'pending',
              ad_session_id: null,
              completed_at: null,
              claimed_at: null,
              expires_at: '2027-01-01T19:00:00.000Z',
              created_at: '2027-01-01T00:00:00.000Z',
              updated_at: '2027-01-01T00:00:00.000Z',
            },
          ],
          claimedHistory: [],
          transactions: [],
          unityAds: {
            provider: 'unity_ads',
            androidGameId: '800554800',
            rewardedPlacementId: 'Rewarded_Android',
            orgCoreId: '',
            testMode: false,
            liveMonetizationEnabled: true,
            s2sConfigured: false,
            statsApiConfigured: false,
            supportsPause: false,
            requiresNativeAndroid: true,
          },
          migration032Applied: true,
        },
        onBalanceUpdated: () => {},
        onClose: () => {},
      })
    );

    expect(html).toContain('Daily Video Challenge #2');
    expect(html).toContain('Watch a verified Unity rewarded video to unlock 250 Coins.');
    expect(html).toContain('Play Now');
    expect(html).toContain('Flick Chat New Year Festival 2027');
    expect(html).toContain('Day 1 — Midnight Fireworks Salute');
    expect(html).toContain('1m 30s');
    expect(html).toContain('Festival Daily Login Gift');
    expect(html).toContain('Claim +150 Coins');

    const panelHtml = renderToStaticMarkup(
      React.createElement(NewYearFestivalPanel, {
        festivalState,
        reducedMotion: true,
        currentBalance: 1000,
        onStateUpdated: () => {},
        onBalanceUpdated: () => {},
      })
    );
    expect(panelHtml).toContain('Golden Fireworks 2027');
    expect(panelHtml).toContain('Diamond Blue 2027');
    expect(panelHtml).not.toContain('Purple Galaxy 2027');
    expect(panelHtml).toContain('Unlocks Tomorrow (Jan 3)');
  });

  it('renders OwnerNewYearEventSection controls and live metrics', () => {
    const html = renderToStaticMarkup(
      React.createElement(OwnerNewYearEventSection, {
        config: getDefaultNewYearFestivalConfig(),
        metrics: {
          totalPurchases: 14,
          totalCoinsSpent: 48200,
          completedMissionsCount: 9,
          claimedMissionsCount: 7,
          dailyChallenge2Completions: 22,
          itemBreakdown: [],
        },
        migration060Applied: true,
        onRefresh: async () => {},
        onSave: async () => {},
      })
    );

    expect(html).toContain('New Year 2027 Event Manager');
    expect(html).toContain('48,200');
    expect(html).toContain('Profile Opening Fireworks');
    expect(html).toContain('Save Event Configuration');
  });

  it('enforces single-purchase idempotency, balance checks, equip/unequip, and festival expiration lock on NY2027 shop items', async () => {
    const db = createMockSupabase({
      profiles: [
        {
          id: 'p-shop-1',
          firebase_uid: 'fb-shop-1',
          display_name: 'Buyer',
          coins: 7000,
          shards: 0,
          equipped_decoration_id: null,
          equipped_profile_effect_id: null,
          last_coin_claim_at: null,
          notification_prefs: {},
        },
      ],
      avatar_decorations: ALL_AVATAR_DECORATIONS.map((d) => ({ ...d })),
      profile_effects: ALL_PROFILE_EFFECTS.map((e) => ({ ...e })),
      user_decorations: [],
      user_profile_effects: [],
      new_year_festival_config: [
        {
          id: 'ny_2027',
          enabled: true,
          event_name: 'Flick Chat New Year Festival 2027',
          start_date: '2027-01-01T00:00:00.000Z',
          end_date: '2099-01-03T23:59:59.999Z',
          popup_enabled: true,
          popup_start_date: '2027-01-01T00:00:00.000Z',
          popup_end_date: '2099-01-06T23:59:59.999Z',
          force_show_popup: false,
          profile_opening_fireworks_enabled: true,
          daily_bonus_coins: 150,
          mission_reward_coins: { '1': 300, '2': 400, '3': 550 },
          item_overrides: getDefaultNewYearFestivalConfig().itemOverrides,
          updated_at: '2027-01-01T00:00:00.000Z',
        },
      ],
    });

    await withTestServer(
      (app) => {
        app.use(
          '/api/shop',
          createShopRouter({
            authMiddleware: async (req: ShopAuthenticatedRequest, _res, next) => {
              req.firebaseUser = {
                uid: 'fb-shop-1',
                email: 'buyer@example.com',
                emailVerified: true,
                name: 'Buyer',
                picture: null,
              };
              next();
            },
            resolveSupabaseAdmin: () => db as any,
          })
        );
      },
      async (baseUrl) => {
        // 1. Purchase Golden Fireworks 2027 (4,800 Coins)
        const buyDec = await fetch(`${baseUrl}/api/shop/purchase`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ decorationId: 'ny2027_golden_fireworks' }),
        });
        expect(buyDec.status).toBe(200);
        const buyDecData = await buyDec.json();
        expect(buyDecData.coins).toBe(2200);
        expect(buyDecData.ownedDecorationIds).toContain('ny2027_golden_fireworks');

        // 2. Duplicate purchase must return 409 ALREADY_OWNED and not charge twice
        const dupDec = await fetch(`${baseUrl}/api/shop/purchase`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ decorationId: 'ny2027_golden_fireworks' }),
        });
        expect(dupDec.status).toBe(409);

        // 3. Purchase Fireworks Explosion effect (1,200 Coins)
        const buyFx = await fetch(`${baseUrl}/api/shop/effects/purchase`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ effectId: 'ny2027_fx_fireworks' }),
        });
        expect(buyFx.status).toBe(200);
        const buyFxData = await buyFx.json();
        expect(buyFxData.coins).toBe(1000);

        // 4. Insufficient coins blocked (Royal Crown costs 5,200, user has 1,000)
        const lowCoins = await fetch(`${baseUrl}/api/shop/purchase`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ decorationId: 'ny2027_royal_crown' }),
        });
        expect(lowCoins.status).toBe(400);

        // 5. Equip and unequip purchased effect
        const eqFx = await fetch(`${baseUrl}/api/shop/effects/equip`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ effectId: 'ny2027_fx_fireworks' }),
        });
        expect(eqFx.status).toBe(200);

        const unEqFx = await fetch(`${baseUrl}/api/shop/effects/equip`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ effectId: null }),
        });
        expect(unEqFx.status).toBe(200);
        const unEqData = await unEqFx.json();
        expect(unEqData.equippedProfileEffectId).toBeNull();

        // 6. Expire festival -> new NY2027 purchase returns 400 while equipping owned item still succeeds
        const cfgRow = db._tables.get('new_year_festival_config')![0];
        cfgRow.enabled = false;
        const expiredBuy = await fetch(`${baseUrl}/api/shop/effects/purchase`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ effectId: 'ny2027_fx_starfall' }),
        });
        expect(expiredBuy.status).toBe(400);

        const reEquipOwned = await fetch(`${baseUrl}/api/shop/equip`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ decorationId: 'ny2027_golden_fireworks' }),
        });
        expect(reEquipOwned.status).toBe(200);
      }
    );
  });

  it('enforces server-side 90s mission timer, single atomic coin + decoration claim, popup dismissal persistence, and owner-only festival config routes', async () => {
    const db = createMockSupabase({
      profiles: [
        {
          id: 'p-fest-1',
          firebase_uid: 'fb-fest-1',
          display_name: 'FestivalUser',
          coins: 500,
          shards: 0,
          notification_prefs: {},
        },
        {
          id: 'p-owner-1',
          firebase_uid: 'fb-owner-1',
          display_name: 'OwnerUser',
          coins: 5000,
          shards: 0,
          notification_prefs: {},
        },
      ],
      new_year_festival_config: [
        {
          id: 'ny_2027',
          enabled: true,
          event_name: 'Flick Chat New Year Festival 2027',
          start_date: '2027-01-01T00:00:00.000Z',
          end_date: '2099-01-03T23:59:59.999Z',
          popup_enabled: true,
          popup_start_date: '2027-01-01T00:00:00.000Z',
          popup_end_date: '2099-01-06T23:59:59.999Z',
          force_show_popup: false,
          profile_opening_fireworks_enabled: true,
          daily_bonus_coins: 150,
          mission_reward_coins: { '1': 300, '2': 400, '3': 550 },
          item_overrides: getDefaultNewYearFestivalConfig().itemOverrides,
          updated_at: '2027-01-01T00:00:00.000Z',
        },
      ],
      new_year_festival_progress: [],
      new_year_reward_history: [],
      user_decorations: [],
      coin_transactions: [],
    });

    await withTestServer(
      (app) => {
        app.use(
          '/api/festival',
          createFestivalRouter({
            authMiddleware: async (req: FestivalAuthenticatedRequest, _res, next) => {
              const role = req.headers['x-test-role'] === 'owner' ? 'owner' : 'user';
              req.firebaseUser =
                role === 'owner'
                  ? {
                      uid: 'fb-owner-1',
                      email: 'owner@example.com',
                      emailVerified: true,
                      name: 'OwnerUser',
                      picture: null,
                      role: 'owner',
                    }
                  : {
                      uid: 'fb-fest-1',
                      email: 'user@example.com',
                      emailVerified: true,
                      name: 'FestivalUser',
                      picture: null,
                      role: 'user',
                    };
              next();
            },
            resolveSupabaseAdmin: () => db as any,
            isVerifiedPlatformAdmin: (u) => u.role === 'owner',
          })
        );
      },
      async (baseUrl) => {
        // 1. State shows popup open initially
        const stateRes = await fetch(`${baseUrl}/api/festival/state`);
        expect(stateRes.status).toBe(200);
        const statePayload = await stateRes.json();
        expect(statePayload.shouldShowPopup).toBe(true);

        // 2. Dismiss popup persists and sets shouldShowPopup = false
        const dismissRes = await fetch(`${baseUrl}/api/festival/popup/dismiss`, {
          method: 'POST',
        });
        expect(dismissRes.status).toBe(200);
        const stateAfterDismiss = await (await fetch(`${baseUrl}/api/festival/state`)).json();
        expect(stateAfterDismiss.shouldShowPopup).toBe(false);
        expect(stateAfterDismiss.popupDismissedAt).toBeTruthy();

        // 3. Start Day 1 mission -> immediate complete attempt must fail (<90s)
        const startRes = await fetch(`${baseUrl}/api/festival/missions/1/start`, {
          method: 'POST',
        });
        expect(startRes.status).toBe(200);

        const earlyComplete = await fetch(`${baseUrl}/api/festival/missions/1/complete`, {
          method: 'POST',
        });
        expect(earlyComplete.status).toBe(400);

        // 4. Advance mission startedAt back by 95s -> complete succeeds -> claim grants +300 Coins & Golden Fireworks 2027
        const progRow = db._tables.get('new_year_festival_progress')![0];
        progRow.missions['1'].startedAt = new Date(Date.now() - 95_000).toISOString();

        const okComplete = await fetch(`${baseUrl}/api/festival/missions/1/complete`, {
          method: 'POST',
        });
        expect(okComplete.status).toBe(200);

        const claimRes = await fetch(`${baseUrl}/api/festival/missions/1/claim`, {
          method: 'POST',
        });
        expect(claimRes.status).toBe(200);
        const claimData = await claimRes.json();
        expect(claimData.rewardCoins).toBe(300);
        expect(claimData.unlockedItemId).toBe('ny2027_golden_fireworks');
        expect(claimData.state.balance).toBe(800);
        expect(claimData.state.unlockedItemIds).toContain('ny2027_golden_fireworks');

        // 5. Duplicate mission claim blocked with 409 ALREADY_CLAIMED
        const dupClaim = await fetch(`${baseUrl}/api/festival/missions/1/claim`, {
          method: 'POST',
        });
        expect(dupClaim.status).toBe(409);

        // 6. Regular user blocked from owner config endpoint; verified owner allowed
        const forbiddenCfg = await fetch(`${baseUrl}/api/festival/admin/config`);
        expect(forbiddenCfg.status).toBe(403);

        const ownerUpdate = await fetch(`${baseUrl}/api/festival/admin/config`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'x-test-role': 'owner',
          },
          body: JSON.stringify({
            profileOpeningFireworksEnabled: false,
            dailyBonusCoins: 225,
          }),
        });
        expect(ownerUpdate.status).toBe(200);
        const ownerUpdateData = await ownerUpdate.json();
        expect(ownerUpdateData.config.profileOpeningFireworksEnabled).toBe(false);
        expect(ownerUpdateData.config.dailyBonusCoins).toBe(225);
      }
    );
  });

  it('keeps the 2027 festival active through January 6, 2027 and upgrades untouched legacy Jan 3 rows', async () => {
    expect(DEFAULT_FESTIVAL_END_ISO).toBe('2027-01-06T23:59:59.999Z');
    const cfg = getDefaultNewYearFestivalConfig();
    expect(cfg.endDate).toBe('2027-01-06T23:59:59.999Z');

    const jan4 = new Date('2027-01-04T12:00:00.000Z');
    const jan6End = new Date('2027-01-06T23:59:59.000Z');
    const jan7 = new Date('2027-01-07T00:00:00.000Z');

    expect(isFestivalActive(cfg, jan4)).toBe(true);
    expect(isFestivalExpired(cfg, jan4)).toBe(false);
    expect(isFestivalActive(cfg, jan6End)).toBe(true);
    expect(isFestivalExpired(cfg, jan6End)).toBe(false);
    expect(isFestivalActive(cfg, jan7)).toBe(false);
    expect(isFestivalExpired(cfg, jan7)).toBe(true);

    const legacyDb = createMockSupabase({
      new_year_festival_config: [
        {
          id: 'ny_2027',
          enabled: true,
          event_name: 'Flick Chat New Year Festival 2027',
          start_date: '2027-01-01T00:00:00.000Z',
          end_date: '2027-01-03T23:59:59.999Z',
          popup_enabled: true,
          popup_start_date: '2027-01-01T00:00:00.000Z',
          popup_end_date: '2027-01-06T23:59:59.999Z',
          force_show_popup: false,
          profile_opening_fireworks_enabled: true,
          daily_bonus_coins: 150,
          mission_reward_coins: { '1': 300, '2': 400, '3': 550 },
          item_overrides: {},
          updated_by: null,
          updated_at: '2027-01-01T00:00:00.000Z',
        },
      ],
    });

    const loaded = await loadNewYearFestivalConfig(legacyDb as any);
    expect(loaded.config.endDate).toBe('2027-01-06T23:59:59.999Z');
    expect(isFestivalActive(loaded.config, jan6End)).toBe(true);
  });

  it('locks the 2nd decoration until tomorrow and unlocks Diamond Blue 2027 only after a verified rewarded ad', async () => {
    const db = createMockSupabase({
      profiles: [
        {
          id: 'p-ad-1',
          firebase_uid: 'fb-ad-1',
          display_name: 'AdPlayer',
          coins: 500,
          shards: 0,
          notification_prefs: {},
        },
      ],
      new_year_festival_config: [
        {
          id: 'ny_2027',
          enabled: true,
          event_name: 'Flick Chat New Year Festival 2027',
          start_date: '2027-01-01T00:00:00.000Z',
          end_date: '2099-01-06T23:59:59.999Z',
          popup_enabled: true,
          popup_start_date: '2027-01-01T00:00:00.000Z',
          popup_end_date: '2099-01-06T23:59:59.999Z',
          force_show_popup: false,
          profile_opening_fireworks_enabled: true,
          daily_bonus_coins: 150,
          mission_reward_coins: { '1': 300, '2': 400 },
          item_overrides: getDefaultNewYearFestivalConfig().itemOverrides,
          updated_by: 'p-owner-1',
          updated_at: '2027-01-01T00:00:00.000Z',
        },
      ],
      new_year_festival_progress: [],
      new_year_reward_history: [],
      user_decorations: [],
      coin_transactions: [],
    });

    await withTestServer(
      (app) => {
        app.use(
          '/api/festival',
          createFestivalRouter({
            authMiddleware: async (req: FestivalAuthenticatedRequest, _res, next) => {
              req.firebaseUser = {
                uid: 'fb-ad-1',
                email: 'ad@example.com',
                emailVerified: true,
                name: 'AdPlayer',
                picture: null,
                role: 'user',
              };
              next();
            },
            resolveSupabaseAdmin: () => db as any,
            isVerifiedPlatformAdmin: () => false,
          })
        );
      },
      async (baseUrl) => {
        // Set start_date to now (simulating today is Day 1 so Mission 2 unlocks +2 days = tomorrow)
        const cfgRow = db._tables.get('new_year_festival_config')![0];
        cfgRow.start_date = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

        const lockedState = await (await fetch(`${baseUrl}/api/festival/state`)).json();
        expect(lockedState.missions).toHaveLength(2);
        expect(lockedState.missions[0].status).toBe('available');
        expect(lockedState.missions[1].status).toBe('locked');
        expect(lockedState.missions[1].requiresAd).toBe(true);

        const lockedAdRes = await fetch(`${baseUrl}/api/festival/missions/2/ad-session`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ platform: 'android' }),
        });
        expect(lockedAdRes.status).toBe(400);

        // Advance start_date so Mission 2 is now unlocked (tomorrow arrived)
        cfgRow.start_date = new Date(Date.now() - 49 * 60 * 60 * 1000).toISOString();

        // /start cannot bypass rewarded ad on Mission 2
        const bypassRes = await fetch(`${baseUrl}/api/festival/missions/2/start`, { method: 'POST' });
        expect(bypassRes.status).toBe(400);

        // Start rewarded ad session -> skip rejects -> full completion allows claim
        const adStartSkip = await (
          await fetch(`${baseUrl}/api/festival/missions/2/ad-session`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ platform: 'android' }),
          })
        ).json();
        expect(adStartSkip.sessionId).toBeTruthy();

        const skipComplete = await (
          await fetch(`${baseUrl}/api/festival/missions/2/ad-complete`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sessionId: adStartSkip.sessionId,
              sessionToken: adStartSkip.sessionToken,
              completionState: 'SKIPPED',
              placementId: adStartSkip.placementId,
            }),
          })
        ).json();
        expect(skipComplete.rewardEligible).toBe(false);

        const adStartOk = await (
          await fetch(`${baseUrl}/api/festival/missions/2/ad-session`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ platform: 'android' }),
          })
        ).json();

        const okComplete = await (
          await fetch(`${baseUrl}/api/festival/missions/2/ad-complete`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sessionId: adStartOk.sessionId,
              sessionToken: adStartOk.sessionToken,
              completionState: 'COMPLETED',
              placementId: adStartOk.placementId,
            }),
          })
        ).json();
        expect(okComplete.rewardEligible).toBe(true);
        expect(okComplete.state.missions[1].status).toBe('completed');

        const claimRes = await fetch(`${baseUrl}/api/festival/missions/2/claim`, { method: 'POST' });
        expect(claimRes.status).toBe(200);
        const claimData = await claimRes.json();
        expect(claimData.rewardCoins).toBe(400);
        expect(claimData.unlockedItemId).toBe('ny2027_diamond_blue');
        expect(claimData.state.balance).toBe(900);
        expect(claimData.state.unlockedItemIds).toContain('ny2027_diamond_blue');
      }
    );
  });
});
