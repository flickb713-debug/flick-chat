import crypto from 'node:crypto';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import express from 'express';
import { describe, expect, it } from 'vitest';
import { createShardsRouter, verifyWebhookHmacSignature } from '../../server/shardsRouter.ts';
import { createMediaRouter } from '../../server/mediaRouter.ts';
import { createShopRouter } from '../../server/shopRouter.ts';
import {
  formatRegionalPrice,
  GB,
  getEffectiveShardsTier,
  MB,
  PICK_YOUR_PLAN_ROWS,
  SHARDS_PLAN_DEFINITIONS,
  TIER_ENTITLEMENTS,
} from '../lib/shardsConfig.ts';
import { validateAttachmentFile } from '../lib/validation.ts';
import { ShardsView } from '../components/ShardsView.tsx';
import { HomeWorkspace } from '../components/HomeWorkspace.tsx';
import { ProfileView } from '../components/ProfileView.tsx';
import { ShopView } from '../components/ShopView.tsx';
import { DEFAULT_AVATAR_DECORATIONS } from '../data/shopCatalog.ts';
import type { Profile, ShardsStatePayload } from '../types/flick.ts';

function buildProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    firebase_uid: 'fb_sender',
    display_name: 'Blaze',
    username: 'blaze',
    email: 'blaze@example.com',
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
    last_seen_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

function createFakeSupabase(seed: {
  profiles: Record<string, any>[];
  subscriptions?: Record<string, any>[];
  gifts?: Record<string, any>[];
  userDecorations?: Record<string, any>[];
  customMedia?: Record<string, any>[];
  notifications?: Record<string, any>[];
}) {
  const db: Record<string, Record<string, any>[]> = {
    profiles: seed.profiles.map((p) => ({ ...p })),
    user_subscriptions: (seed.subscriptions ?? []).map((s) => ({ ...s })),
    shop_gifts: (seed.gifts ?? []).map((g) => ({ ...g })),
    user_decorations: (seed.userDecorations ?? []).map((d) => ({ ...d })),
    user_profile_effects: [],
    avatar_decorations: DEFAULT_AVATAR_DECORATIONS.map((d) => ({ ...d })),
    profile_effects: [],
    custom_media_items: (seed.customMedia ?? []).map((m) => ({ ...m })),
    notifications: (seed.notifications ?? []).map((n) => ({ ...n })),
    shards_plans: [],
  };

  function makeQuery(table: keyof typeof db) {
    let rows = db[table] ? [...db[table]] : [];
    const filters: Array<(r: Record<string, any>) => boolean> = [];
    let pendingUpdate: Record<string, any> | null = null;
    let pendingInsert: Record<string, any> | Record<string, any>[] | null = null;
    let pendingUpsert: Record<string, any> | null = null;
    let pendingDelete = false;

    const applyFilters = (list: Record<string, any>[]) =>
      list.filter((r) => filters.every((fn) => fn(r)));

    const execute = () => {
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
          inserted.push(rec);
        }
        return { data: Array.isArray(pendingInsert) ? inserted : inserted[0], error: null };
      }

      if (pendingUpsert !== null) {
        const rec = {
          id: pendingUpsert.id || `${table}_${Date.now()}`,
          ...pendingUpsert,
        };
        const idx = db[table].findIndex(
          (r) =>
            (pendingUpsert!.id && r.id === pendingUpsert!.id) ||
            (table === 'user_subscriptions' &&
              pendingUpsert!.provider_subscription_id &&
              r.provider_subscription_id === pendingUpsert!.provider_subscription_id)
        );
        if (idx >= 0) db[table][idx] = { ...db[table][idx], ...rec };
        else db[table].push(rec);
        return { data: rec, error: null };
      }

      const matched = applyFilters(db[table]);
      if (pendingUpdate !== null) {
        const updated = matched.map((r) => {
          Object.assign(r, pendingUpdate);
          return { ...r };
        });
        return { data: updated, error: null };
      }
      if (pendingDelete) {
        db[table] = db[table].filter((r) => !filters.every((fn) => fn(r)));
        return { data: matched, error: null };
      }
      return { data: matched, error: null };
    };

    const builder: any = {
      select: () => builder,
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
      limit: () => builder,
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
    void rows;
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

describe('Shards configuration and upload limits', () => {
  it('defines exact tier limits (100 MB, 550 MB, 2 GB) and 4 plans', () => {
    expect(TIER_ENTITLEMENTS.free.uploadLimitBytes).toBe(100 * MB);
    expect(TIER_ENTITLEMENTS.basic.uploadLimitBytes).toBe(550 * MB);
    expect(TIER_ENTITLEMENTS.shards.uploadLimitBytes).toBe(2 * GB);
    expect(SHARDS_PLAN_DEFINITIONS.map((p) => p.planId)).toEqual([
      'shards_monthly',
      'shards_yearly',
      'shards_basic_monthly',
      'shards_basic_yearly',
    ]);
    expect(PICK_YOUR_PLAN_ROWS.length).toBeGreaterThanOrEqual(7);
  });

  it('never formats null or zero prices as fake currency amounts', () => {
    expect(formatRegionalPrice(null, 'USD', 'en-US')).toBeNull();
    expect(formatRegionalPrice(0, 'USD', 'en-US')).toBeNull();
    expect(formatRegionalPrice(999, 'USD', 'en-US')).toContain('9.99');
  });

  it('expires subscriptions accurately when expiresAt is in the past', () => {
    expect(
      getEffectiveShardsTier({
        tier: 'shards',
        status: 'active',
        expiresAt: new Date(Date.now() - 60_000).toISOString(),
      })
    ).toBe('free');
    expect(
      getEffectiveShardsTier({
        tier: 'basic',
        status: 'gifted',
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      })
    ).toBe('basic');
  });

  it('validates client attachment sizes against tier limit override', () => {
    const bigFile = new File([new Uint8Array(10)], 'clip.mp4', { type: 'video/mp4' });
    Object.defineProperty(bigFile, 'size', { value: 150 * MB });
    expect(validateAttachmentFile(bigFile, 'chat', { maxBytes: 100 * MB }).ok).toBe(false);
    expect(validateAttachmentFile(bigFile, 'chat', { maxBytes: 550 * MB }).ok).toBe(true);
  });
});

describe('Shards, Media, and Shop Gift backend routes', () => {
  it('verifies HMAC webhook signatures accurately', () => {
    const secret = 'test_secret_123';
    const payload = JSON.stringify({ eventType: 'subscription.activated' });
    const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
    expect(verifyWebhookHmacSignature(payload, `sha256=${sig}`, secret)).toBe(true);
    expect(verifyWebhookHmacSignature(payload, 'sha256=' + '0'.repeat(64), secret)).toBe(false);
  });

  it('returns honest unconfigured config & 503 checkout, and enforces signed webhooks', async () => {
    const prevSecret = process.env.PAYMENT_WEBHOOK_SECRET;
    process.env.PAYMENT_WEBHOOK_SECRET = 'wh_test_secret';
    const prevStripe = process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_SECRET_KEY;

    const fake = createFakeSupabase({
      profiles: [buildProfile({ id: 'u1', firebase_uid: 'fb1' })],
    });

    await withServer(
      (app) => {
        app.use(
          '/api/shards',
          createShardsRouter({
            authMiddleware: (req, _res, next) => {
              (req as any).firebaseUser = {
                uid: 'fb1',
                email: 'a@test.com',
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
        const cfg = await fetch(`${baseUrl}/api/shards/config?country=US`).then((r) => r.json());
        expect(cfg.paymentProviderConfigured).toBe(false);
        expect(cfg.plans[0].amountMinor).toBeNull();

        const unconfCountryCheckout = await fetch(`${baseUrl}/api/shards/checkout`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ planId: 'shards_monthly', countryCode: 'US' }),
        });
        expect(unconfCountryCheckout.status).toBe(400);

        const checkout = await fetch(`${baseUrl}/api/shards/checkout`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ planId: 'shards_monthly', countryCode: 'PK' }),
        });
        expect(checkout.status).toBe(503);

        // Unsigned webhook rejected 401
        const unsigned = await fetch(`${baseUrl}/api/shards/webhook`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            eventType: 'subscription.activated',
            userId: 'u1',
            planId: 'shards_monthly',
          }),
        });
        expect(unsigned.status).toBe(401);

        // Signed webhook activates subscription
        const hookBody = JSON.stringify({
          eventType: 'subscription.activated',
          userId: 'u1',
          planId: 'shards_monthly',
          providerSubscriptionId: 'sub_verified_1',
        });
        const sig = crypto
          .createHmac('sha256', 'wh_test_secret')
          .update(hookBody)
          .digest('hex');
        const signed = await fetch(`${baseUrl}/api/shards/webhook`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-flick-signature': `sha256=${sig}`,
          },
          body: hookBody,
        });
        expect(signed.status).toBe(200);
        expect(fake.db.user_subscriptions.length).toBe(1);
        expect(fake.db.user_subscriptions[0].tier).toBe('shards');
      }
    );

    if (prevSecret === undefined) delete process.env.PAYMENT_WEBHOOK_SECRET;
    else process.env.PAYMENT_WEBHOOK_SECRET = prevSecret;
    if (prevStripe !== undefined) process.env.STRIPE_SECRET_KEY = prevStripe;
  });

  it('enforces server-side upload limits, honest empty trending GIFs, and Shards-gated custom uploads', async () => {
    delete process.env.KLIPY_API_KEY;

    let currentFb = 'fb_free';
    const fake = createFakeSupabase({
      profiles: [
        buildProfile({ id: 'u_free', firebase_uid: 'fb_free' }),
        buildProfile({ id: 'u_shards', firebase_uid: 'fb_shards' }),
      ],
      subscriptions: [
        {
          id: 'sub_1',
          user_id: 'u_shards',
          plan_id: 'shards_monthly',
          tier: 'shards',
          billing_cycle: 'monthly',
          status: 'active',
          expires_at: new Date(Date.now() + 86_400_000).toISOString(),
        },
      ],
    });

    await withServer(
      (app) => {
        app.use(
          '/api/media',
          createMediaRouter({
            authMiddleware: (req, _res, next) => {
              (req as any).firebaseUser = {
                uid: currentFb,
                email: 'x@test.com',
                emailVerified: true,
                name: 'User',
                picture: null,
              };
              next();
            },
            resolveSupabaseAdmin: () => fake.client,
          })
        );
      },
      async (baseUrl) => {
        // Free user blocked at 120 MB
        currentFb = 'fb_free';
        const overFree = await fetch(`${baseUrl}/api/media/validate-upload`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileName: 'video.mp4',
            mimeType: 'video/mp4',
            fileSize: 120 * MB,
          }),
        });
        expect(overFree.status).toBe(413);

        // Executable blocked 415
        const exeRes = await fetch(`${baseUrl}/api/media/validate-upload`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileName: 'hack.exe',
            mimeType: 'application/octet-stream',
            fileSize: 1024,
          }),
        });
        expect(exeRes.status).toBe(415);

        // Shards user allowed at 1.5 GB
        currentFb = 'fb_shards';
        const okShards = await fetch(`${baseUrl}/api/media/validate-upload`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileName: 'gameplay.mp4',
            mimeType: 'video/mp4',
            fileSize: 1500 * MB,
          }),
        });
        expect(okShards.status).toBe(200);

        // GIF endpoint returns empty trending + providerConfigured: false when unconfigured
        const gifs = await fetch(`${baseUrl}/api/media/gifs`).then((r) => r.json());
        expect(gifs.providerConfigured).toBe(false);
        expect(gifs.trending).toEqual([]);

        // Free user cannot upload custom GIF
        currentFb = 'fb_free';
        const freeCustom = await fetch(`${baseUrl}/api/media/custom`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            kind: 'gif',
            title: 'Squad GG',
            url: 'https://example.com/gg.gif',
            mimeType: 'image/gif',
          }),
        });
        expect(freeCustom.status).toBe(403);

        // Shards user can upload custom GIF
        currentFb = 'fb_shards';
        const shardsCustom = await fetch(`${baseUrl}/api/media/custom`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            kind: 'gif',
            title: 'Squad GG',
            url: 'https://example.com/gg.gif',
            mimeType: 'image/gif',
          }),
        });
        expect(shardsCustom.status).toBe(201);
      }
    );
  });

  it('prevents self-gifting, duplicates, insufficient coins, and atomically delivers valid gifts', async () => {
    const deco = DEFAULT_AVATAR_DECORATIONS[0];
    const fake = createFakeSupabase({
      profiles: [
        buildProfile({ id: 'sender_1', firebase_uid: 'fb_sender', coins: deco.price_coins + 50 }),
        buildProfile({ id: 'recip_1', firebase_uid: 'fb_recip', display_name: 'Nova', coins: 0 }),
      ],
    });

    let activeUid = 'fb_sender';

    await withServer(
      (app) => {
        app.use(
          '/api/shop',
          createShopRouter({
            authMiddleware: async (req, _res, next) => {
              (req as any).firebaseUser = {
                uid: activeUid,
                email: activeUid === 'fb_sender' ? 's@test.com' : 'r@test.com',
                emailVerified: true,
                name: activeUid === 'fb_sender' ? 'Sender' : 'Recipient',
                picture: null,
              };
              next();
            },
            resolveSupabaseAdmin: () => fake.client,
          })
        );
      },
      async (baseUrl) => {
        // Self-gift blocked
        const selfRes = await fetch(`${baseUrl}/api/shop/gift`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            itemType: 'decoration',
            itemId: deco.id,
            recipientUserId: 'sender_1',
            idempotencyKey: 'key_self_001',
          }),
        });
        expect(selfRes.status).toBe(400);

        // Valid gift succeeds, deducts coins, marks pending, notifies recipient without auto-granting
        const validRes = await fetch(`${baseUrl}/api/shop/gift`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            itemType: 'decoration',
            itemId: deco.id,
            recipientUserId: 'recip_1',
            message: 'Enjoy!',
            idempotencyKey: 'key_gift_001',
          }),
        });
        expect(validRes.status).toBe(200);
        const validJson = await validRes.json();
        expect(validJson.gift.status).toBe('pending');
        expect(fake.db.profiles.find((p) => p.id === 'sender_1')!.coins).toBe(50);
        expect(
          fake.db.user_decorations.some(
            (d) => d.user_id === 'recip_1' && d.decoration_id === deco.id
          )
        ).toBe(false);
        expect(fake.db.notifications.some((n) => n.user_id === 'recip_1')).toBe(true);

        // Duplicate idempotencyKey blocked
        const dupRes = await fetch(`${baseUrl}/api/shop/gift`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            itemType: 'decoration',
            itemId: deco.id,
            recipientUserId: 'recip_1',
            idempotencyKey: 'key_gift_001',
          }),
        });
        expect(dupRes.status).toBe(409);

        // Recipient claims the pending gift via Receive endpoint
        activeUid = 'fb_recip';
        const receiveRes = await fetch(`${baseUrl}/api/shop/gifts/${validJson.gift.id}/receive`, {
          method: 'POST',
        });
        expect(receiveRes.status).toBe(200);
        expect(
          fake.db.user_decorations.some(
            (d) => d.user_id === 'recip_1' && d.decoration_id === deco.id
          )
        ).toBe(true);

        // Repeat claim blocked 409
        const repeatReceive = await fetch(
          `${baseUrl}/api/shop/gifts/${validJson.gift.id}/receive`,
          { method: 'POST' }
        );
        expect(repeatReceive.status).toBe(409);

        // Sender cannot re-gift already owned item
        activeUid = 'fb_sender';
        const ownedRes = await fetch(`${baseUrl}/api/shop/gift`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            itemType: 'decoration',
            itemId: deco.id,
            recipientUserId: 'recip_1',
            idempotencyKey: 'key_gift_002',
          }),
        });
        expect(ownedRes.status).toBe(409);
      }
    );
  });
});

describe('UI SSR smoke checks for Shards, Gift, Home Groups, Profile, and Shop', () => {
  const user = buildProfile();
  const activeShardsState: ShardsStatePayload = {
    subscription: {
      id: 'sub1',
      user_id: user.id,
      plan_id: 'shards_monthly',
      tier: 'shards',
      billing_cycle: 'monthly',
      status: 'active',
      started_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 86_400_000 * 30).toISOString(),
      renew_at: null,
      provider: 'stripe',
      gifted_by: null,
    },
    effectiveTier: 'shards',
    uploadLimitBytes: 2 * GB,
    uploadLimitLabel: '2 GB',
    entitlements: {
      customEmojiAnywhere: true,
      specialBadge: true,
      unlimitedSuperReactions: true,
      hdScreenSharing: true,
      profileCustomization: 'full',
      premiumGifsAndStickers: true,
      customMediaUploads: true,
      giftSubscriptions: true,
    },
    gifts: [],
    migration023Applied: true,
  };

  it('renders ShardsView with 4 plans, Favorite Shard Perks, and Pick Your Plan', () => {
    const html = renderToStaticMarkup(
      <ShardsView
        profile={user}
        shardsState={activeShardsState}
        reducedMotion
        onClose={() => {}}
        onRefreshState={async () => {}}
      />
    );
    expect(html).toContain('Shards Monthly');
    expect(html).toContain('Shards Yearly');
    expect(html).toContain('Shards Basic Monthly');
    expect(html).toContain('Shards Basic Yearly');
    expect(html).toContain('Favorite Shard Perks');
    expect(html).toContain('Pick Your Plan');
    expect(html).toContain('Restore Purchase');
  });

  it('renders HomeWorkspace with restored Friends, Chats, and Groups tabs', () => {
    const html = renderToStaticMarkup(
      <HomeWorkspace
        currentUser={user}
        friendships={[]}
        conversations={[]}
        publicGroups={[]}
        recommendedPlayers={[]}
        gamingEvents={[]}
        teamRecruitments={[]}
        communityAnnouncements={[]}
        unreadNotifications={0}
        activeConversationId={null}
        messagesByConv={{}}
        loadingMessages={false}
        hasMoreByConv={{}}
        typingUsersByConv={{}}
        voiceByConv={{}}
        activeVoiceConvId={null}
        isMuted={false}
        isDeafened={false}
        isSpeaking={false}
        reducedMotion
        redGlowBorders={false}
        onSelectConversation={() => {}}
        onJumpToNotifications={() => {}}
        onJumpToProfile={() => {}}
        onOpenAddFriend={() => {}}
        onOpenCreateGroup={() => {}}
        onOpenJoinGroup={() => {}}
        onOpenDiscoverCreate={() => {}}
        onOpenFriendProfile={() => {}}
        onStartDm={async () => {}}
        onSendFriendRequest={async () => {}}
        onRespondFriendRequest={async () => {}}
        onLoadOlderMessages={async () => {}}
        onSendMessage={async () => {}}
        onEditMessage={async () => {}}
        onDeleteMessage={async () => {}}
        onToggleReaction={async () => {}}
        onTypingSignal={() => {}}
        onOpenGroupSettings={() => {}}
        onJoinVoice={async () => {}}
        onLeaveVoice={async () => {}}
        onToggleMute={() => {}}
        onToggleDeafen={() => {}}
        onPreviewMedia={() => {}}
        onJoinPublicGroup={async () => {}}
      />
    );
    expect(html).toContain('Friends');
    expect(html).toContain('Chats');
    expect(html).toContain('Groups');
  });

  it('renders ProfileView with restored Edit profile button and active Shards section', () => {
    const html = renderToStaticMarkup(
      <ProfileView
        profile={user}
        friendsCount={0}
        communitiesCount={0}
        blockedFriendships={[]}
        motionPrefs={{ reducedMotion: true, redGlowBorders: false, soundEffects: false }}
        shardsState={activeShardsState}
        onUpdateMotionPrefs={() => {}}
        onOpenShards={() => {}}
        onSaveProfile={async () => {}}
        onUploadAvatar={async () => {}}
        onUploadBanner={async () => {}}
        onUnblockUser={async () => {}}
        onSavePushToken={async () => {}}
        onChangePassword={async () => {}}
        onLogout={async () => {}}
        onDeleteAccount={async () => {}}
      />
    );
    expect(html).toContain('aria-label="Edit banner and avatar"');
    expect(html).toContain('Shards Active');
    expect(html).toContain('2 GB');
  });

  it('renders ShopView detail popup with both Buy and Gift buttons', () => {
    const html = renderToStaticMarkup(
      <ShopView
        profile={user}
        catalog={DEFAULT_AVATAR_DECORATIONS}
        coins={5000}
        ownedDecorationIds={[]}
        equippedDecorationId={null}
        lastCoinClaimAt={null}
        reducedMotion
        initialView="detail"
        initialDecorationId={DEFAULT_AVATAR_DECORATIONS[0].id}
        onClose={() => {}}
        onPurchase={async () => {}}
        onEquip={async () => {}}
        onClaimCoins={async () => ({ awarded: 250, coins: 5250, nextClaimAt: '' })}
      />
    );
    expect(html).toContain('BUY NOW —');
    expect(html).toContain('>Gift<');
  });
});
