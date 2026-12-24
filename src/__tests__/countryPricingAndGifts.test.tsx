import crypto from 'node:crypto';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import express from 'express';
import { describe, expect, it } from 'vitest';
import { createShardsRouter } from '../../server/shardsRouter.ts';
import { createShopRouter } from '../../server/shopRouter.ts';
import {
  ALL_COUNTRIES,
  countryCodeToFlag,
  findCountryByCode,
  isValidCountryCode,
  searchCountries,
} from '../data/countries.ts';
import {
  DEFAULT_COUNTRY_SHARDS_PRICING,
  formatRegionalPrice,
  GB,
} from '../lib/shardsConfig.ts';
import { DEFAULT_AVATAR_DECORATIONS } from '../data/shopCatalog.ts';
import { ShardsView } from '../components/ShardsView.tsx';
import { GiftModal } from '../components/GiftModal.tsx';
import type { Profile, ShardsStatePayload } from '../types/flick.ts';

function buildProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    firebase_uid: 'fb_sender',
    display_name: 'Blaze',
    username: 'blaze',
    email: 'private-sender@example.com',
    avatar_url: null,
    banner_url: null,
    bio: 'Test bio',
    gender: 'prefer_not_to_say',
    status: 'online',
    favorite_games: [],
    privacy_profile: 'public',
    show_online_status: true,
    notification_prefs: {
      messages: true,
      friend_requests: true,
      group_invites: true,
      mentions: true,
      system: true,
    },
    coins: 2000,
    shards: 0,
    country: null,
    country_code: null,
    last_seen_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

function buildFreeShardsState(userId: string): ShardsStatePayload {
  return {
    subscription: {
      id: null,
      user_id: userId,
      plan_id: null,
      tier: 'free',
      billing_cycle: null,
      status: 'free',
      started_at: null,
      expires_at: null,
      renew_at: null,
      provider: 'none',
      gifted_by: null,
    },
    effectiveTier: 'free',
    uploadLimitBytes: 100 * 1024 * 1024,
    uploadLimitLabel: '100 MB',
    entitlements: {
      customEmojiAnywhere: false,
      specialBadge: false,
      unlimitedSuperReactions: false,
      hdScreenSharing: false,
      profileCustomization: 'none',
      premiumGifsAndStickers: false,
      customMediaUploads: false,
      giftSubscriptions: false,
    },
    gifts: [],
    migration023Applied: true,
  };
}

function createFakeSupabase(seed: {
  profiles: Record<string, any>[];
  friendships?: Record<string, any>[];
  subscriptions?: Record<string, any>[];
  subscriptionGifts?: Record<string, any>[];
  shopGifts?: Record<string, any>[];
  userDecorations?: Record<string, any>[];
  notifications?: Record<string, any>[];
  countryPricing?: Record<string, any>[];
  simulateMissingProfileCols?: string[];
}) {
  const db: Record<string, Record<string, any>[]> = {
    profiles: seed.profiles.map((p) => ({ ...p })),
    friendships: (seed.friendships ?? []).map((f) => ({ ...f })),
    user_subscriptions: (seed.subscriptions ?? []).map((s) => ({ ...s })),
    subscription_gifts: (seed.subscriptionGifts ?? []).map((g) => ({ ...g })),
    shop_gifts: (seed.shopGifts ?? []).map((g) => ({ ...g })),
    user_decorations: (seed.userDecorations ?? []).map((d) => ({ ...d })),
    user_profile_effects: [],
    avatar_decorations: DEFAULT_AVATAR_DECORATIONS.map((d) => ({ ...d })),
    profile_effects: [],
    notifications: (seed.notifications ?? []).map((n) => ({ ...n })),
    shards_plans: [],
    country_shards_pricing: (seed.countryPricing ?? []).map((c) => ({ ...c })),
  };
  const missingCols = new Set(seed.simulateMissingProfileCols ?? []);

  function makeQuery(table: keyof typeof db) {
    const filters: Array<(r: Record<string, any>) => boolean> = [];
    let selectedCols = '*';
    let pendingUpdate: Record<string, any> | null = null;
    let pendingInsert: Record<string, any> | Record<string, any>[] | null = null;
    let pendingUpsert: Record<string, any> | null = null;
    let pendingDelete = false;
    let limitCount: number | null = null;

    const applyFilters = (list: Record<string, any>[]) =>
      list.filter((r) => filters.every((fn) => fn(r)));

    const projectRow = (row: Record<string, any>) => {
      if (selectedCols.trim() === '*') return { ...row };
      const keys = selectedCols
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const out: Record<string, any> = {};
      for (const k of keys) {
        if (k in row) out[k] = row[k];
      }
      return out;
    };

    const execute = () => {
      if (table === 'profiles' && pendingInsert === null && pendingUpdate === null) {
        const reqCols = selectedCols
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        for (const c of reqCols) {
          if (missingCols.has(c)) {
            return {
              data: null,
              error: {
                code: '42703',
                message: `column profiles.${c} does not exist`,
              },
            };
          }
        }
      }

      if (pendingInsert !== null) {
        const items = Array.isArray(pendingInsert) ? pendingInsert : [pendingInsert];
        const inserted: Record<string, any>[] = [];
        for (const item of items) {
          if (table === 'shop_gifts' && item.idempotency_key) {
            if (db.shop_gifts.some((g) => g.idempotency_key === item.idempotency_key)) {
              return { data: null, error: { code: '23505', message: 'duplicate key' } };
            }
          }
          if (table === 'user_decorations') {
            if (
              db.user_decorations.some(
                (d) => d.user_id === item.user_id && d.decoration_id === item.decoration_id
              )
            ) {
              return { data: null, error: { code: '23505', message: 'duplicate key' } };
            }
          }
          const rec = { id: item.id || `${table}_${Date.now()}_${Math.random()}`, ...item };
          db[table].push(rec);
          inserted.push(projectRow(rec));
        }
        return { data: Array.isArray(pendingInsert) ? inserted : inserted[0], error: null };
      }

      if (pendingUpsert !== null) {
        const rec = {
          id: pendingUpsert.id || `${table}_${Date.now()}_${Math.random()}`,
          ...pendingUpsert,
        };
        const idx = db[table].findIndex(
          (r) =>
            (pendingUpsert!.id && r.id === pendingUpsert!.id) ||
            (table === 'user_subscriptions' &&
              pendingUpsert!.provider_subscription_id &&
              r.provider_subscription_id === pendingUpsert!.provider_subscription_id) ||
            (table === 'subscription_gifts' &&
              pendingUpsert!.provider_payment_id &&
              r.provider_payment_id === pendingUpsert!.provider_payment_id)
        );
        if (idx >= 0) db[table][idx] = { ...db[table][idx], ...rec };
        else db[table].push(rec);
        return { data: rec, error: null };
      }

      const matched = applyFilters(db[table]);
      if (pendingUpdate !== null) {
        const updated = matched.map((r) => {
          Object.assign(r, pendingUpdate);
          return projectRow(r);
        });
        return { data: updated, error: null };
      }
      if (pendingDelete) {
        db[table] = db[table].filter((r) => !filters.every((fn) => fn(r)));
        return { data: matched.map(projectRow), error: null };
      }
      const sliced = limitCount !== null ? matched.slice(0, limitCount) : matched;
      return { data: sliced.map(projectRow), error: null };
    };

    const builder: any = {
      select: (cols = '*') => {
        selectedCols = cols;
        return builder;
      },
      eq: (col: string, val: any) => {
        filters.push((r) => r[col] === val);
        return builder;
      },
      neq: (col: string, val: any) => {
        filters.push((r) => r[col] !== val);
        return builder;
      },
      gte: (col: string, val: any) => {
        filters.push((r) => Number(r[col]) >= Number(val));
        return builder;
      },
      in: (col: string, vals: any[]) => {
        filters.push((r) => vals.includes(r[col]));
        return builder;
      },
      or: (expr: string) => {
        const parts = expr.split(',').map((p) => p.trim());
        filters.push((r) =>
          parts.some((p) => {
            const m = p.match(/^([a-z0-9_]+)\.eq\.(.+)$/i);
            if (m) return String(r[m[1]]) === m[2];
            return true;
          })
        );
        return builder;
      },
      order: () => builder,
      limit: (n: number) => {
        limitCount = n;
        return builder;
      },
      insert: (payload: any) => {
        pendingInsert = payload;
        return builder;
      },
      upsert: (payload: any) => {
        pendingUpsert = payload;
        return builder;
      },
      update: (payload: any) => {
        pendingUpdate = payload;
        return builder;
      },
      delete: () => {
        pendingDelete = true;
        return builder;
      },
      maybeSingle: async () => {
        const res = execute();
        if (res.error) return res;
        return {
          data: Array.isArray(res.data) ? res.data[0] ?? null : res.data,
          error: null,
        };
      },
      single: async () => {
        const res = execute();
        if (res.error) return res;
        const first = Array.isArray(res.data) ? res.data[0] : res.data;
        if (!first) return { data: null, error: { code: 'PGRST116', message: 'not found' } };
        return { data: first, error: null };
      },
      then: (resolve: any, reject: any) => Promise.resolve(execute()).then(resolve, reject),
    };
    return builder;
  }

  return {
    db,
    client: { from: (t: keyof typeof db) => makeQuery(t) } as any,
  };
}

async function withServer(
  setup: (app: express.Express) => void,
  fn: (baseUrl: string) => Promise<void>
) {
  const app = express();
  app.use(
    express.json({
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    })
  );
  setup(app);
  const server = app.listen(0);
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
}

describe('Country catalog and regional pricing definitions', () => {
  it('contains all 249 ISO 3166-1 countries/territories with unique codes and flags', () => {
    expect(ALL_COUNTRIES.length).toBe(249);
    const codes = new Set(ALL_COUNTRIES.map((c) => c.code));
    expect(codes.size).toBe(249);
    expect(isValidCountryCode('PK')).toBe(true);
    expect(isValidCountryCode('IN')).toBe(true);
    expect(isValidCountryCode('ZZ')).toBe(false);
    expect(findCountryByCode('pk')?.name).toBe('Pakistan');
    expect(findCountryByCode('in')?.currency).toBe('INR');
    expect(countryCodeToFlag('PK')).toBe('🇵🇰');
    expect(countryCodeToFlag('IN')).toBe('🇮🇳');
    expect(searchCountries('pakist').map((c) => c.code)).toContain('PK');
    expect(searchCountries('inr').map((c) => c.code)).toContain('IN');
  });

  it('defines exact Pakistan (PKR) and India (INR) pricing with yearly = 12x monthly and no invented prices elsewhere', () => {
    expect(DEFAULT_COUNTRY_SHARDS_PRICING.PK.shards_monthly.amountMinor).toBe(120000);
    expect(DEFAULT_COUNTRY_SHARDS_PRICING.PK.shards_yearly.amountMinor).toBe(
      DEFAULT_COUNTRY_SHARDS_PRICING.PK.shards_monthly.amountMinor * 12
    );
    expect(DEFAULT_COUNTRY_SHARDS_PRICING.PK.shards_basic_monthly.amountMinor).toBe(59900);
    expect(DEFAULT_COUNTRY_SHARDS_PRICING.PK.shards_basic_yearly.amountMinor).toBe(
      DEFAULT_COUNTRY_SHARDS_PRICING.PK.shards_basic_monthly.amountMinor * 12
    );

    expect(DEFAULT_COUNTRY_SHARDS_PRICING.IN.shards_monthly.amountMinor).toBe(120000);
    expect(DEFAULT_COUNTRY_SHARDS_PRICING.IN.shards_yearly.amountMinor).toBe(1440000);
    expect(DEFAULT_COUNTRY_SHARDS_PRICING.IN.shards_basic_monthly.amountMinor).toBe(59900);
    expect(DEFAULT_COUNTRY_SHARDS_PRICING.IN.shards_basic_yearly.amountMinor).toBe(718800);

    expect(DEFAULT_COUNTRY_SHARDS_PRICING.DE).toBeUndefined();
    expect(DEFAULT_COUNTRY_SHARDS_PRICING.ET).toBeUndefined();

    expect(formatRegionalPrice(120000, 'PKR')).toBe('PKR 1,200');
    expect(formatRegionalPrice(1440000, 'PKR')).toBe('PKR 14,400');
    expect(formatRegionalPrice(59900, 'PKR')).toBe('PKR 599');
    expect(formatRegionalPrice(718800, 'PKR')).toBe('PKR 7,188');
    expect(formatRegionalPrice(120000, 'INR')).toBe('INR 1,200');
    expect(formatRegionalPrice(1440000, 'INR')).toBe('INR 14,400');
    expect(formatRegionalPrice(59900, 'INR')).toBe('INR 599');
    expect(formatRegionalPrice(718800, 'INR')).toBe('INR 7,188');
    expect(formatRegionalPrice(null, 'EUR')).toBeNull();
  });
});

describe('Country-based Shards pricing API & verified subscription gift flow', () => {
  it('returns PK/IN configured prices, Price unavailable for unconfigured countries, and enforces replay-safe gift webhooks', async () => {
    const prevSecret = process.env.PAYMENT_WEBHOOK_SECRET;
    process.env.PAYMENT_WEBHOOK_SECRET = 'wh_country_test_secret';
    const prevStripe = process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_SECRET_KEY;

    const fake = createFakeSupabase({
      profiles: [
        buildProfile({ id: 'sender_pk', firebase_uid: 'fb_sender', country: 'Pakistan', country_code: 'PK' }),
        buildProfile({ id: 'recip_in', firebase_uid: 'fb_recip', display_name: 'Aarav', country: 'India', country_code: 'IN' }),
      ],
    });

    await withServer(
      (app) => {
        app.use(
          '/api/shards',
          createShardsRouter({
            authMiddleware: (req, _res, next) => {
              (req as any).firebaseUser = {
                uid: 'fb_sender',
                email: 'private-sender@example.com',
                emailVerified: true,
                name: 'Blaze',
                picture: null,
              };
              next();
            },
            resolveSupabaseAdmin: () => fake.client,
          })
        );
      },
      async (baseUrl) => {
        // Pakistan config
        const pkCfg = await fetch(`${baseUrl}/api/shards/config?country=PK`).then((r) => r.json());
        expect(pkCfg.country).toBe('PK');
        expect(pkCfg.countryName).toBe('Pakistan');
        expect(pkCfg.plans.find((p: any) => p.planId === 'shards_monthly')).toMatchObject({
          currency: 'PKR',
          amountMinor: 120000,
          pricingConfigured: true,
        });
        expect(pkCfg.plans.find((p: any) => p.planId === 'shards_yearly')).toMatchObject({
          currency: 'PKR',
          amountMinor: 1440000,
          pricingConfigured: true,
        });
        expect(pkCfg.plans.find((p: any) => p.planId === 'shards_basic_monthly')).toMatchObject({
          currency: 'PKR',
          amountMinor: 59900,
          pricingConfigured: true,
        });
        expect(pkCfg.plans.find((p: any) => p.planId === 'shards_basic_yearly')).toMatchObject({
          currency: 'PKR',
          amountMinor: 718800,
          pricingConfigured: true,
        });

        // India config
        const inCfg = await fetch(`${baseUrl}/api/shards/config?country=IN`).then((r) => r.json());
        expect(inCfg.country).toBe('IN');
        expect(inCfg.countryName).toBe('India');
        expect(inCfg.plans.find((p: any) => p.planId === 'shards_monthly')).toMatchObject({
          currency: 'INR',
          amountMinor: 120000,
          pricingConfigured: true,
        });
        expect(inCfg.plans.find((p: any) => p.planId === 'shards_basic_yearly')).toMatchObject({
          currency: 'INR',
          amountMinor: 718800,
          pricingConfigured: true,
        });

        // Unconfigured country (Germany / DE) -> never invents prices
        const deCfg = await fetch(`${baseUrl}/api/shards/config?country=DE`).then((r) => r.json());
        expect(deCfg.country).toBe('DE');
        expect(deCfg.plans.every((p: any) => p.amountMinor === null && p.pricingConfigured === false)).toBe(true);

        // Checkout for unconfigured country returns 400 PRICE_UNAVAILABLE
        const deCheckout = await fetch(`${baseUrl}/api/shards/checkout`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ planId: 'shards_monthly', countryCode: 'DE' }),
        });
        expect(deCheckout.status).toBe(400);
        const deErr = await deCheckout.json();
        expect(deErr.code).toBe('PRICE_UNAVAILABLE');

        // Self-gift subscription blocked
        const selfGift = await fetch(`${baseUrl}/api/shards/checkout`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            planId: 'shards_monthly',
            countryCode: 'PK',
            recipientUserId: 'sender_pk',
          }),
        });
        expect(selfGift.status).toBe(400);
        expect((await selfGift.json()).code).toBe('SELF_GIFT_FORBIDDEN');

        // Subscription gift without live provider returns 503 and activates NOTHING
        const unconfGift = await fetch(`${baseUrl}/api/shards/checkout`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            planId: 'shards_monthly',
            countryCode: 'PK',
            recipientUserId: 'recip_in',
          }),
        });
        expect(unconfGift.status).toBe(503);
        expect((await unconfGift.json()).code).toBe('PAYMENT_PROVIDER_UNCONFIGURED');
        expect(fake.db.user_subscriptions.length).toBe(0);
        expect(fake.db.subscription_gifts.length).toBe(0);

        // Verified HMAC-signed gift.completed webhook activates recipient subscription + gift + notification
        const hookBody = JSON.stringify({
          eventType: 'gift.completed',
          userId: 'recip_in',
          giftedByUserId: 'sender_pk',
          planId: 'shards_monthly',
          countryCode: 'PK',
          currency: 'PKR',
          amountMinor: 120000,
          message: 'Enjoy Shards!',
          provider: 'stripe',
          providerSubscriptionId: 'pay_gift_pk_001',
        });
        const sig = crypto
          .createHmac('sha256', 'wh_country_test_secret')
          .update(hookBody)
          .digest('hex');

        const firstHook = await fetch(`${baseUrl}/api/shards/webhook`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-flick-signature': `sha256=${sig}`,
          },
          body: hookBody,
        });
        expect(firstHook.status).toBe(200);
        expect(fake.db.user_subscriptions.length).toBe(1);
        expect(fake.db.user_subscriptions[0]).toMatchObject({
          user_id: 'recip_in',
          status: 'gifted',
          gifted_by: 'sender_pk',
          tier: 'shards',
        });
        expect(fake.db.subscription_gifts.length).toBe(1);
        expect(fake.db.subscription_gifts[0]).toMatchObject({
          sender_id: 'sender_pk',
          recipient_id: 'recip_in',
          country_code: 'PK',
          currency: 'PKR',
          amount_minor: 120000,
          status: 'completed',
        });
        expect(fake.db.notifications.filter((n) => n.user_id === 'recip_in').length).toBe(1);

        // Replay of exact same providerSubscriptionId must be deduplicated (no duplicate notification)
        const replayHook = await fetch(`${baseUrl}/api/shards/webhook`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-flick-signature': `sha256=${sig}`,
          },
          body: hookBody,
        });
        expect(replayHook.status).toBe(200);
        expect((await replayHook.json()).replayed).toBe(true);
        expect(fake.db.notifications.filter((n) => n.user_id === 'recip_in').length).toBe(1);
      }
    );

    if (prevSecret === undefined) delete process.env.PAYMENT_WEBHOOK_SECRET;
    else process.env.PAYMENT_WEBHOOK_SECRET = prevSecret;
    if (prevStripe !== undefined) process.env.STRIPE_SECRET_KEY = prevStripe;
  });
});

describe('Gift recipients loading, schema fallbacks, search, pagination, and coin gifting', () => {
  it('loads real users, excludes caller & blocked users, hides emails, supports search & pagination, and survives missing columns', async () => {
    const fake = createFakeSupabase({
      profiles: [
        buildProfile({ id: 'me', firebase_uid: 'fb_me', display_name: 'Caller', email: 'me@secret.com' }),
        buildProfile({
          id: 'u1',
          firebase_uid: 'fb_1',
          display_name: 'Zain Khan',
          username: undefined,
          email: 'zain@secret.com',
          notification_prefs: { username: 'zaink' } as any,
        }),
        buildProfile({
          id: 'u2',
          firebase_uid: 'fb_2',
          display_name: 'Maya Patel',
          username: undefined,
          email: 'maya@secret.com',
          notification_prefs: { username: 'mayap' } as any,
        }),
        buildProfile({
          id: 'u3',
          firebase_uid: 'fb_3',
          display_name: 'Blocked Player',
          email: 'blocked@secret.com',
        }),
      ],
      friendships: [
        { requester_id: 'me', addressee_id: 'u3', status: 'blocked' },
      ],
      simulateMissingProfileCols: ['username', 'equipped_decoration_id'],
    });

    await withServer(
      (app) => {
        app.use(
          '/api/shop',
          createShopRouter({
            authMiddleware: async (req, _res, next) => {
              (req as any).firebaseUser = {
                uid: 'fb_me',
                email: 'me@secret.com',
                emailVerified: true,
                name: 'Caller',
                picture: null,
              };
              next();
            },
            resolveSupabaseAdmin: () => fake.client,
          })
        );
      },
      async (baseUrl) => {
        // Page 1 (limit=1)
        const page1 = await fetch(`${baseUrl}/api/shop/recipients?limit=1&offset=0`).then((r) =>
          r.json()
        );
        expect(page1.total).toBe(2);
        expect(page1.hasMore).toBe(true);
        expect(page1.recipients.length).toBe(1);
        expect(page1.recipients[0].email).toBeUndefined();
        expect(page1.recipients.some((r: any) => r.id === 'me')).toBe(false);
        expect(page1.recipients.some((r: any) => r.id === 'u3')).toBe(false);

        // Search with @ prefix matches legacy notification_prefs.username
        const searchRes = await fetch(`${baseUrl}/api/shop/recipients?q=${encodeURIComponent('@zaink')}`).then(
          (r) => r.json()
        );
        expect(searchRes.total).toBe(1);
        expect(searchRes.recipients[0].id).toBe('u1');
        expect(searchRes.recipients[0].username).toBe('zaink');
        expect(searchRes.recipients[0].email).toBeUndefined();

        // Special characters in search must not crash filter parsing
        const weirdSearch = await fetch(
          `${baseUrl}/api/shop/recipients?q=${encodeURIComponent('a,b(c)%')}`
        );
        expect(weirdSearch.status).toBe(200);
        expect((await weirdSearch.json()).recipients).toEqual([]);
      }
    );
  });

  it('blocks insufficient coins and completes atomic coin gifts separated by payment_method="coins"', async () => {
    const deco = DEFAULT_AVATAR_DECORATIONS[0];
    const fake = createFakeSupabase({
      profiles: [
        buildProfile({ id: 'poor_sender', firebase_uid: 'fb_poor', coins: 10 }),
        buildProfile({ id: 'rich_sender', firebase_uid: 'fb_rich', coins: deco.price_coins + 250 }),
        buildProfile({ id: 'recip_2', firebase_uid: 'fb_recip2', display_name: 'Riya', coins: 0 }),
      ],
    });
    let currentUid = 'fb_poor';

    await withServer(
      (app) => {
        app.use(
          '/api/shop',
          createShopRouter({
            authMiddleware: async (req, _res, next) => {
              (req as any).firebaseUser = {
                uid: currentUid,
                email: 'x@test.com',
                emailVerified: true,
                name: 'Sender',
                picture: null,
              };
              next();
            },
            resolveSupabaseAdmin: () => fake.client,
          })
        );
      },
      async (baseUrl) => {
        // Insufficient coins blocked
        const poorRes = await fetch(`${baseUrl}/api/shop/gift`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            itemType: 'decoration',
            itemId: deco.id,
            recipientUserId: 'recip_2',
            idempotencyKey: 'coin_key_poor_1',
          }),
        });
        expect(poorRes.status).toBe(400);
        expect((await poorRes.json()).code).toBe('INSUFFICIENT_COINS');
        expect(fake.db.user_decorations.length).toBe(0);

        // Rich sender succeeds with payment_method='coins' and creates pending gift
        currentUid = 'fb_rich';
        const okRes = await fetch(`${baseUrl}/api/shop/gift`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            itemType: 'decoration',
            itemId: deco.id,
            recipientUserId: 'recip_2',
            message: 'GG!',
            idempotencyKey: 'coin_key_rich_1',
          }),
        });
        expect(okRes.status).toBe(200);
        const okBody = await okRes.json();
        expect(fake.db.profiles.find((p) => p.id === 'rich_sender')!.coins).toBe(250);
        expect(fake.db.shop_gifts[0].payment_method).toBe('coins');
        expect(fake.db.shop_gifts[0].status).toBe('pending');
        expect(fake.db.user_decorations.some((d) => d.user_id === 'recip_2' && d.decoration_id === deco.id)).toBe(false);
        expect(fake.db.notifications.some((n) => n.user_id === 'recip_2')).toBe(true);

        // Recipient taps Receive to claim item into inventory
        currentUid = 'fb_recip2';
        const recRes = await fetch(`${baseUrl}/api/shop/gifts/${okBody.gift.id}/receive`, {
          method: 'POST',
        });
        expect(recRes.status).toBe(200);
        expect(fake.db.shop_gifts[0].status).toBe('received');
        expect(fake.db.user_decorations.some((d) => d.user_id === 'recip_2' && d.decoration_id === deco.id)).toBe(true);
      }
    );
  });
});

describe('UI SSR checks for country pricing and GiftModal redesign', () => {
  it('renders Pakistan PKR prices in ShardsView when profile.country_code is PK', () => {
    const pkUser = buildProfile({ country: 'Pakistan', country_code: 'PK' });
    const html = renderToStaticMarkup(
      <ShardsView
        profile={pkUser}
        shardsState={buildFreeShardsState(pkUser.id)}
        reducedMotion
        onClose={() => {}}
        onRefreshState={async () => {}}
      />
    );
    expect(html).toContain('PKR 1,200');
    expect(html).toContain('PKR 14,400');
    expect(html).toContain('PKR 599');
    expect(html).toContain('PKR 7,188');
  });

  it('renders India INR prices in ShardsView when profile.country_code is IN', () => {
    const inUser = buildProfile({ country: 'India', country_code: 'IN' });
    const html = renderToStaticMarkup(
      <ShardsView
        profile={inUser}
        shardsState={buildFreeShardsState(inUser.id)}
        reducedMotion
        onClose={() => {}}
        onRefreshState={async () => {}}
      />
    );
    expect(html).toContain('INR 1,200');
    expect(html).toContain('INR 14,400');
    expect(html).toContain('INR 599');
    expect(html).toContain('INR 7,188');
  });

  it('renders Price unavailable (never invented amounts) for unconfigured country DE', () => {
    const deUser = buildProfile({ country: 'Germany', country_code: 'DE' });
    const html = renderToStaticMarkup(
      <ShardsView
        profile={deUser}
        shardsState={buildFreeShardsState(deUser.id)}
        reducedMotion
        onClose={() => {}}
        onRefreshState={async () => {}}
      />
    );
    expect(html).toContain('Price unavailable');
    expect(html).not.toContain('PKR 1,200');
    expect(html).not.toContain('INR 1,200');
  });

  it('renders GiftModal with header Gift FLICK CHAT, Cancel & Continue buttons, and subscription copy', () => {
    const html = renderToStaticMarkup(
      <GiftModal
        open
        mode="subscription"
        currentUserId="me"
        itemName="Shards Monthly"
        priceLabel="PKR 1,200"
        planDuration="1 month"
        countryLabel="🇵🇰 Pakistan"
        priceAvailable
        reducedMotion
        initialRecipients={[
          { id: 'u1', display_name: 'Zain Khan', username: 'zaink', status: 'online' },
        ]}
        onClose={() => {}}
        onConfirmGift={async () => {}}
      />
    );
    expect(html).toContain('Gift FLICK CHAT');
    expect(html).toContain('Cancel');
    expect(html).toContain('Continue');
    expect(html).toContain('Zain Khan');
    expect(html).not.toContain('secret.com');
  });

  it('keeps upload limit constants intact', () => {
    expect(2 * GB).toBe(2 * 1024 * 1024 * 1024);
  });
});
