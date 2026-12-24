import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createShopRouter } from '../../server/shopRouter.ts';
import { DEFAULT_AVATAR_DECORATIONS } from '../data/shopCatalog.ts';
import { NextUpdateNoticeModal } from '../components/NextUpdateNoticeModal.tsx';
import { GiftReceivePopup } from '../components/GiftReceivePopup.tsx';
import { GiftHistoryPanel, GiftHistoryModal } from '../components/GiftHistoryModal.tsx';
import { GiftModal } from '../components/GiftModal.tsx';
import { NotificationsView } from '../components/NotificationsView.tsx';
import type { Profile, ShopGiftRecord } from '../types/flick.ts';

function buildProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: 'user_1',
    display_name: 'Blaze',
    username: 'blaze',
    email: 'blaze@test.com',
    avatar_url: null,
    banner_url: null,
    bio: '',
    status: 'online',
    gender: 'male',
    favorite_games: [],
    privacy_profile: 'public',
    show_online_status: true,
    push_token: null,
    coins: 2000,
    equipped_decoration_id: null,
    last_coin_claim_at: null,
    notification_prefs: {
      messages: true,
      friend_requests: true,
      group_invites: true,
      mentions: true,
      system: true,
    },
    last_seen_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

function createFakeSupabase(seed: {
  profiles: Record<string, any>[];
  friendships?: Record<string, any>[];
  gifts?: Record<string, any>[];
  userDecorations?: Record<string, any>[];
  notifications?: Record<string, any>[];
}) {
  const db: Record<string, Record<string, any>[]> = {
    profiles: seed.profiles.map((p) => ({ ...p })),
    friendships: (seed.friendships ?? []).map((f) => ({ ...f })),
    shop_gifts: (seed.gifts ?? []).map((g) => ({ ...g })),
    user_decorations: (seed.userDecorations ?? []).map((d) => ({ ...d })),
    user_profile_effects: [],
    avatar_decorations: DEFAULT_AVATAR_DECORATIONS.map((d) => ({ ...d })),
    profile_effects: [],
    notifications: (seed.notifications ?? []).map((n) => ({ ...n })),
  };

  function makeQuery(table: keyof typeof db) {
    const filters: Array<(r: Record<string, any>) => boolean> = [];
    let pendingUpdate: Record<string, any> | null = null;
    let pendingInsert: Record<string, any> | Record<string, any>[] | null = null;
    let limitCount: number | null = null;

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
          const rec = {
            id:
              item.id ||
              (table === 'shop_gifts'
                ? `00000000-0000-4000-8000-${String(db[table].length + 1).padStart(12, '0')}`
                : `${table}_${db[table].length + 1}`),
            ...item,
          };
          db[table].push(rec);
          inserted.push(rec);
        }
        return { data: Array.isArray(pendingInsert) ? inserted : inserted[0], error: null };
      }

      const matched = applyFilters(db[table] ?? []);
      if (pendingUpdate !== null) {
        const updated = matched.map((r) => {
          Object.assign(r, pendingUpdate);
          return { ...r };
        });
        return { data: updated, error: null };
      }

      const sliced = limitCount !== null ? matched.slice(0, limitCount) : matched;
      return { data: sliced, error: null };
    };

    const builder: any = {
      select: () => builder,
      eq: (col: string, val: any) => {
        filters.push((r) => r[col] === val);
        return builder;
      },
      ilike: (col: string, val: any) => {
        const needle = String(val).toLowerCase();
        filters.push((r) => String(r[col] ?? '').toLowerCase() === needle);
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
            return false;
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
      update: (payload: any) => {
        pendingUpdate = payload;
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
    client: {
      from: (table: keyof typeof db) => makeQuery(table),
    } as any,
  };
}

async function withServer(
  configure: (app: express.Express) => void,
  run: (baseUrl: string) => Promise<void>
) {
  const app = express();
  app.use(express.json());
  configure(app);
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as import('node:net').AddressInfo;
  try {
    await run(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
}

describe('Database Migration 034: Pending Gift Receiving & Realtime', () => {
  it('applies 034_pending_gift_receiving.sql cleanly on Postgres and supports pending/received gift states', async () => {
    const pg = new PGlite();
    await pg.exec(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          CREATE ROLE authenticated NOLOGIN;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          CREATE ROLE anon NOLOGIN;
        END IF;
      END $$;
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT NULL::uuid;
      $$;

      CREATE TABLE IF NOT EXISTS public.profiles (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        display_name text NOT NULL,
        username text,
        coins integer NOT NULL DEFAULT 1000
      );

      CREATE TABLE IF NOT EXISTS public.notifications (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
        actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
        type text NOT NULL CHECK (
          type IN ('dm_message', 'friend_request', 'friend_accepted', 'group_invite', 'mention', 'group_role', 'voice_started', 'system')
        ),
        title text NOT NULL,
        body text NOT NULL DEFAULT '',
        entity_id uuid,
        is_read boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS public.shop_gifts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        sender_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
        recipient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
        gift_type text NOT NULL CHECK (gift_type IN ('decoration', 'profile_effect', 'shards_subscription')),
        item_id text NOT NULL,
        item_name text NOT NULL,
        price_coins integer NOT NULL DEFAULT 0,
        payment_method text NOT NULL DEFAULT 'coins',
        message text NOT NULL DEFAULT '',
        idempotency_key text NOT NULL UNIQUE,
        status text NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'pending_payment', 'refunded')),
        created_at timestamptz NOT NULL DEFAULT now()
      );
    `);

    const mig034 = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/034_pending_gift_receiving.sql'),
      'utf8'
    );
    await pg.exec(mig034);

    // Insert sender & recipient profiles
    await pg.exec(`
      INSERT INTO public.profiles (id, display_name, username, coins)
      VALUES
        ('11111111-1111-4111-8111-111111111111', 'Alice', 'alice', 2000),
        ('22222222-2222-4222-8222-222222222222', 'Bob', 'bob', 500);
    `);

    // Insert pending gift & gift_received notification
    await pg.exec(`
      INSERT INTO public.shop_gifts (
        id, sender_id, recipient_id, gift_type, item_id, item_name,
        price_coins, payment_method, message, idempotency_key, status
      )
      VALUES (
        '33333333-3333-4333-8333-333333333333',
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222',
        'decoration',
        'winter_frozen_icicles',
        'Frozen Icicles',
        600,
        'coins',
        'Stay frosty!',
        'pg_mig034_key_1',
        'pending'
      );

      INSERT INTO public.notifications (user_id, actor_id, type, title, body, entity_id)
      VALUES (
        '22222222-2222-4222-8222-222222222222',
        '11111111-1111-4111-8111-111111111111',
        'gift_received',
        'You received a gift!',
        'Stay frosty!',
        '33333333-3333-4333-8333-333333333333'
      );
    `);

    await pg.exec(`
      UPDATE public.shop_gifts
      SET status = 'received', received_at = now()
      WHERE id = '33333333-3333-4333-8333-333333333333';
    `);

    const check = await pg.query<{ status: string; received_at: string | null }>(
      `SELECT status, received_at::text FROM public.shop_gifts WHERE id = '33333333-3333-4333-8333-333333333333'`
    );
    expect(check.rows[0].status).toBe('received');
    expect(check.rows[0].received_at).toBeTruthy();

    await pg.close();
  }, 15_000);
});

describe('Gift Sending, Offline Pending Delivery, Receiving, and Security', () => {
  it('supports @username gifting, pending delivery, cross-user protection, inventory unlock, and duplicate claim block', async () => {
    const deco = DEFAULT_AVATAR_DECORATIONS[0];
    const fake = createFakeSupabase({
      profiles: [
        buildProfile({
          id: 'sender_id',
          firebase_uid: 'fb_sender',
          display_name: 'Sender Pro',
          username: 'senderpro',
          coins: deco.price_coins + 500,
        }),
        buildProfile({
          id: 'recipient_id',
          firebase_uid: 'fb_recipient',
          display_name: 'Winter Fox',
          username: 'winterfox',
          coins: 100,
        }),
        buildProfile({
          id: 'stranger_id',
          firebase_uid: 'fb_stranger',
          display_name: 'Intruder',
          username: 'intruder',
          coins: 100,
        }),
      ],
    });

    let currentUid = 'fb_sender';

    await withServer(
      (app) => {
        app.use(
          '/api/shop',
          createShopRouter({
            authMiddleware: async (req, _res, next) => {
              (req as any).firebaseUser = {
                uid: currentUid,
                email: `${currentUid}@test.com`,
                emailVerified: true,
                name: currentUid,
                picture: null,
              };
              next();
            },
            resolveSupabaseAdmin: () => fake.client,
          })
        );
      },
      async (baseUrl) => {
        // 1. Send gift using recipientUsername (@winterfox)
        const sendRes = await fetch(`${baseUrl}/api/shop/gift`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            itemType: 'decoration',
            itemId: deco.id,
            recipientUsername: '@winterfox',
            message: 'Happy Winter Gaming!',
            idempotencyKey: 'unique_tx_001',
          }),
        });
        expect(sendRes.status).toBe(200);
        const sendBody = await sendRes.json();
        expect(sendBody.ok).toBe(true);
        expect(sendBody.gift.status).toBe('pending');
        expect(sendBody.gift.sender.username).toBe('senderpro');
        expect(sendBody.gift.recipient.username).toBe('winterfox');
        expect(sendBody.coins).toBe(500);

        // Inventory is NOT yet populated until recipient taps Receive
        expect(fake.db.user_decorations.length).toBe(0);
        // Notification created with type 'gift_received' and entity_id referencing gift.id
        expect(fake.db.notifications[0].type).toBe('gift_received');
        expect(fake.db.notifications[0].entity_id).toBe(sendBody.gift.id);

        // 2. Duplicate transaction idempotency key is rejected (409)
        const dupSendRes = await fetch(`${baseUrl}/api/shop/gift`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            itemType: 'decoration',
            itemId: deco.id,
            recipientUsername: '@winterfox',
            message: 'Happy Winter Gaming!',
            idempotencyKey: 'unique_tx_001',
          }),
        });
        expect(dupSendRes.status).toBe(409);

        // 3. Another pending gift of the same item to same recipient is blocked
        const duplicatePending = await fetch(`${baseUrl}/api/shop/gift`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            itemType: 'decoration',
            itemId: deco.id,
            recipientUsername: '@winterfox',
            idempotencyKey: 'unique_tx_002',
          }),
        });
        expect(duplicatePending.status).toBe(409);

        // 4. Unauthorized third user cannot claim someone else's gift (403 FORBIDDEN)
        currentUid = 'fb_stranger';
        const stealRes = await fetch(`${baseUrl}/api/shop/gifts/${sendBody.gift.id}/receive`, {
          method: 'POST',
        });
        expect(stealRes.status).toBe(403);
        expect(fake.db.user_decorations.length).toBe(0);

        // 5. Recipient opens app offline -> GET /api/shop/gifts returns pendingReceived
        currentUid = 'fb_recipient';
        const histBefore = await fetch(`${baseUrl}/api/shop/gifts`).then((r) => r.json());
        expect(histBefore.pendingReceived).toHaveLength(1);
        expect(histBefore.receivedGifts).toHaveLength(1);
        expect(histBefore.receivedGifts[0].sender.username).toBe('senderpro');

        // 6. Recipient taps Receive -> unlocks inventory, marks notification read, sets status received
        const claimRes = await fetch(`${baseUrl}/api/shop/gifts/${sendBody.gift.id}/receive`, {
          method: 'POST',
        });
        expect(claimRes.status).toBe(200);
        const claimBody = await claimRes.json();
        expect(claimBody.ok).toBe(true);
        expect(claimBody.gift.status).toBe('received');
        expect(claimBody.ownedDecorationIds).toContain(deco.id);
        expect(fake.db.notifications[0].is_read).toBe(true);

        // 7. Claiming the same gift twice fails cleanly (409 ALREADY_RECEIVED)
        const doubleClaim = await fetch(`${baseUrl}/api/shop/gifts/${sendBody.gift.id}/receive`, {
          method: 'POST',
        });
        expect(doubleClaim.status).toBe(409);
        expect((await doubleClaim.json()).code).toBe('ALREADY_RECEIVED');

        // 8. Recipient Gift History shows 0 pendingReceived and 1 received gift; Sender sees 1 sent gift
        const histAfter = await fetch(`${baseUrl}/api/shop/gifts`).then((r) => r.json());
        expect(histAfter.pendingReceived).toHaveLength(0);
        expect(histAfter.receivedGifts[0].status).toBe('received');

        currentUid = 'fb_sender';
        const senderHist = await fetch(`${baseUrl}/api/shop/gifts`).then((r) => r.json());
        expect(senderHist.sentGifts).toHaveLength(1);
        expect(senderHist.sentGifts[0].status).toBe('received');
      }
    );
  });
});

describe('UI Components for Next Update Notice, Gift Receive Popup, and Gift History', () => {
  const sampleGift: ShopGiftRecord = {
    id: 'gift_ui_1',
    sender_id: 'sender_id',
    recipient_id: 'user_1',
    gift_type: 'decoration',
    item_id: DEFAULT_AVATAR_DECORATIONS[0].id,
    item_name: DEFAULT_AVATAR_DECORATIONS[0].name,
    price_coins: DEFAULT_AVATAR_DECORATIONS[0].price_coins,
    payment_method: 'coins',
    message: 'Enjoy your new winter frame!',
    status: 'pending',
    received_at: null,
    created_at: new Date().toISOString(),
    sender: {
      id: 'sender_id',
      display_name: 'Sender Pro',
      username: 'SenderUsername',
      avatar_url: null,
    },
    recipient: {
      id: 'user_1',
      display_name: 'Blaze',
      username: 'blaze',
      avatar_url: null,
    },
  };

  it('renders NextUpdateNoticeModal with the exact Shards & Basic update notice and OK button', () => {
    const html = renderToStaticMarkup(
      <NextUpdateNoticeModal open onClose={() => {}} reducedMotion />
    );
    expect(html).toContain('Coming in the Next Update! 🚀');
    expect(html).toContain(
      'This feature is currently being prepared. Shards and Basic purchases will be available in an upcoming FLICK CHAT update.'
    );
    expect(html).toContain('OK');
  });

  it('renders GiftReceivePopup with sender @username, item preview, note, Receive, and Close buttons', () => {
    const html = renderToStaticMarkup(
      <GiftReceivePopup
        gift={sampleGift}
        recipientDisplayName="Blaze"
        reducedMotion
        onReceiveGift={async () => {}}
        onClose={() => {}}
      />
    );
    expect(html).toContain('🎁 YOU RECEIVED A GIFT!');
    expect(html).toContain('You received a gift from:');
    expect(html).toContain('@SenderUsername');
    expect(html).toContain('Gift:');
    expect(html).toContain(DEFAULT_AVATAR_DECORATIONS[0].name);
    expect(html).toContain('Personal Note:');
    expect(html).toContain('Enjoy your new winter frame!');
    expect(html).toContain('Receive');
    expect(html).toContain('Close');
  });

  it('renders GiftHistoryPanel and GiftHistoryModal with Received and Sent tabs', () => {
    const sentGift: ShopGiftRecord = {
      ...sampleGift,
      id: 'gift_ui_2',
      sender_id: 'user_1',
      recipient_id: 'friend_2',
      status: 'received',
      recipient: {
        id: 'friend_2',
        display_name: 'Frost',
        username: 'frost',
        avatar_url: null,
      },
    };
    const panelHtml = renderToStaticMarkup(
      <GiftHistoryPanel
        currentUserId="user_1"
        gifts={[sampleGift, sentGift]}
        reducedMotion
        onReceiveGift={async () => {}}
      />
    );
    expect(panelHtml).toContain('Received (1)');
    expect(panelHtml).toContain('Sent (1)');
    expect(panelHtml).toContain('From @SenderUsername');
    expect(panelHtml).toContain('Receive');

    const modalHtml = renderToStaticMarkup(
      <GiftHistoryModal
        open
        currentUserId="user_1"
        gifts={[sampleGift, sentGift]}
        reducedMotion
        onClose={() => {}}
      />
    );
    expect(modalHtml).toContain('Gift History');
  });

  it('renders GiftModal with pure black-and-white design and username search', () => {
    const html = renderToStaticMarkup(
      <GiftModal
        open
        mode="coins"
        currentUserId="user_1"
        itemId={DEFAULT_AVATAR_DECORATIONS[0].id}
        itemName={DEFAULT_AVATAR_DECORATIONS[0].name}
        catalogItems={DEFAULT_AVATAR_DECORATIONS}
        priceLabel="500 Coins"
        priceCoins={500}
        userCoins={2000}
        reducedMotion
        initialRecipients={[
          { id: 'u2', display_name: 'Frost', username: 'frost', status: 'online' },
        ]}
        onClose={() => {}}
        onConfirmGift={async () => {}}
      />
    );
    expect(html).toContain('Gift FLICK CHAT');
    expect(html).toContain('@frost');
    expect(html).toContain('Select Gift Item');
    expect(html).toContain('Personal Note (optional)');
  });

  it('renders gift_received notifications with Open Gift CTA in NotificationsView', () => {
    const html = renderToStaticMarkup(
      <NotificationsView
        notifications={[
          {
            id: 'notif_1',
            user_id: 'user_1',
            actor_id: 'sender_id',
            type: 'gift_received',
            title: 'You received a gift from @SenderUsername!',
            body: 'Enjoy your new winter frame!',
            entity_id: 'gift_ui_1',
            is_read: false,
            created_at: new Date().toISOString(),
          },
        ]}
        reducedMotion
        onMarkRead={async () => {}}
        onMarkAllRead={async () => {}}
        onClearAll={async () => {}}
        onOpenEntity={() => {}}
        onOpenPreferences={() => {}}
        onAcceptFriendFromNotif={async () => {}}
        onDeclineFriendFromNotif={async () => {}}
      />
    );
    expect(html).toContain('Open Gift');
    expect(html).toContain('@SenderUsername');
  });
});
