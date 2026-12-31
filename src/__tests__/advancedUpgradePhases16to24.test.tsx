import React from 'react';
import express from 'express';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  clearCachedCoinSnapshot,
  dedupeCoinBalanceRefresh,
  readCachedCoinSnapshot,
  recordConfirmedCoinBalance,
  writeCachedCoinSnapshot,
} from '../lib/coinCache';
import {
  BUILT_IN_TAG_OPTIONS,
  buildDisplayTagPayload,
  getReadableTextColor,
  isValidHexColor,
  resolveProfileDisplayTag,
  sanitizeCustomTagName,
  sanitizeTagIconKey,
} from '../lib/displayTags';
import {
  DEFAULT_PLATFORM_OWNER_SETTINGS,
  PERMISSION_DEFINITIONS,
  ROLE_PERMISSION_CATEGORIES,
} from '../lib/ownerSettingsSchema';
import { ProfileTagBadge } from '../components/ProfileTagBadge';
import { OwnerCustomTagEditor } from '../components/OwnerPanel/OwnerCustomTagBuilder';
import {
  OwnerCoinReportsCard,
  OwnerCurrencyGrantSection,
} from '../components/OwnerPanel/OwnerEconomySections';
import { OwnerRolesPermissionsSection } from '../components/OwnerPanel/OwnerRolesPermissionsSection';
import { OwnerUserModerationControls } from '../components/OwnerPanel/OwnerModerationSections';
import { OwnerAdvancedSettingsSection } from '../components/OwnerPanel/OwnerAdvancedSettingsSection';
import { createCoinsRouter, type CoinsAuthenticatedRequest } from '../../server/coinsRouter';
import { createOwnerRouter, type OwnerAuthenticatedRequest } from '../../server/ownerRouter';

const OWNER_ID = '11111111-1111-4111-8111-111111111111';
const PLAYER_ID = '22222222-2222-4222-8222-222222222222';
const ROLE_MOD_ID = '55555555-5555-4555-8555-555555555555';

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    get length() {
      return map.size;
    },
  };
}

function makeStatefulSupabase() {
  const db: Record<string, Array<Record<string, any>>> = {
    profiles: [
      {
        id: OWNER_ID,
        firebase_uid: 'uid-owner',
        username: 'flickowner',
        display_name: 'Owner',
        app_role: 'admin',
        account_status: 'active',
        is_staff: true,
        staff_badge_label: 'STAFF TEAM',
        display_tag_type: 'owner',
        display_tag_label: 'Owner',
        display_tag_bg: '#FFFFFF',
        display_tag_text: '#000000',
        display_tag_icon: 'crown',
        display_tag_show_icon: true,
        coins: 1200,
        shards: 50,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
      {
        id: PLAYER_ID,
        firebase_uid: 'uid-player',
        username: 'playerone',
        display_name: 'Player One',
        app_role: 'user',
        account_status: 'active',
        is_staff: false,
        staff_badge_label: null,
        display_tag_type: 'none',
        display_tag_label: null,
        display_tag_bg: null,
        display_tag_text: null,
        display_tag_icon: null,
        display_tag_show_icon: true,
        coins: 300,
        shards: 10,
        created_at: '2026-01-02T00:00:00.000Z',
        updated_at: '2026-01-02T00:00:00.000Z',
      },
    ],
    user_coin_balances: [
      { user_id: OWNER_ID, balance: 1200, total_earned: 1500, total_spent: 300, updated_at: '2026-01-01T00:00:00.000Z' },
      { user_id: PLAYER_ID, balance: 300, total_earned: 500, total_spent: 200, updated_at: '2026-01-02T00:00:00.000Z' },
    ],
    coin_transactions: [
      {
        id: 'ctx-1',
        user_id: PLAYER_ID,
        amount: 250,
        tx_type: 'earn',
        source_type: 'daily_reward',
        reason: 'Daily check-in',
        balance_after: 300,
        created_at: '2026-06-01T10:00:00.000Z',
      },
    ],
    admin_currency_transactions: [],
    admin_roles: [
      {
        id: ROLE_MOD_ID,
        name: 'Moderator',
        slug: 'moderator',
        description: 'Mod role',
        is_protected: false,
        is_staff_role: true,
        color: '#22C55E',
        permissions: { 'users.view': true, 'users.mute': true },
      },
    ],
    admin_role_assignments: [{ id: 'ra-1', user_id: PLAYER_ID, role_id: ROLE_MOD_ID }],
    admin_panels: [],
    admin_audit_logs: [],
    custom_tags: [],
    platform_owner_settings: [
      { id: 'global', settings: DEFAULT_PLATFORM_OWNER_SETTINGS, version: 1, updated_at: '2026-01-01T00:00:00.000Z' },
    ],
    platform_owner_settings_history: [],
    app_config: [{ id: 'global', maintenance_mode: false, registration_enabled: true }],
    user_moderation_events: [],
    platform_bans: [],
    platform_mutes: [],
    app_logs: [],
  };

  function makeChain(table: string) {
    let filters: Array<(row: Record<string, any>) => boolean> = [];
    let pendingUpdate: Record<string, any> | null = null;
    let pendingDelete = false;
    let pendingInsert: Array<Record<string, any>> | null = null;
    let pendingUpsert: Record<string, any> | null = null;
    let limitN: number | null = null;
    let orderCol: string | null = null;
    let orderAsc = true;

    const getMatches = () => {
      const rows = (db[table] ?? []).filter((row) => filters.every((fn) => fn(row)));
      if (orderCol) {
        rows.sort((a, b) => {
          const av = String(a[orderCol!] ?? '');
          const bv = String(b[orderCol!] ?? '');
          return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
        });
      }
      return limitN !== null ? rows.slice(0, limitN) : rows;
    };

    const exec = () => {
      if (!db[table]) db[table] = [];
      if (pendingInsert) {
        const created = pendingInsert.map((item) => ({
          id: item.id || crypto.randomUUID(),
          created_at: item.created_at || new Date().toISOString(),
          updated_at: item.updated_at || new Date().toISOString(),
          ...item,
        }));
        db[table].push(...created);
        return { data: created, count: created.length, error: null };
      }
      if (pendingUpsert) {
        const keyField = pendingUpsert.user_id && !pendingUpsert.id ? 'user_id' : 'id';
        const idx = db[table].findIndex((r) => r[keyField] === pendingUpsert![keyField]);
        if (idx >= 0) {
          db[table][idx] = { ...db[table][idx], ...pendingUpsert };
          return { data: [db[table][idx]], count: 1, error: null };
        }
        const row = {
          id: pendingUpsert.id || `${table}-${Date.now()}`,
          created_at: new Date().toISOString(),
          ...pendingUpsert,
        };
        db[table].push(row);
        return { data: [row], count: 1, error: null };
      }
      if (pendingUpdate) {
        const matched = getMatches();
        for (const r of matched) {
          Object.assign(r, pendingUpdate);
        }
        return { data: matched, count: matched.length, error: null };
      }
      if (pendingDelete) {
        const matched = new Set(getMatches());
        db[table] = db[table].filter((r) => !matched.has(r));
        return { data: Array.from(matched), count: matched.size, error: null };
      }
      const matched = getMatches();
      return { data: matched, count: matched.length, error: null };
    };

    const chain: any = {
      select: () => chain,
      eq: (col: string, val: any) => {
        filters.push((r) => r[col] === val);
        return chain;
      },
      neq: (col: string, val: any) => {
        filters.push((r) => r[col] !== val);
        return chain;
      },
      in: (col: string, vals: any[]) => {
        filters.push((r) => vals.includes(r[col]));
        return chain;
      },
      gte: (col: string, val: any) => {
        filters.push((r) => String(r[col] ?? '') >= String(val));
        return chain;
      },
      lte: (col: string, val: any) => {
        filters.push((r) => String(r[col] ?? '') <= String(val));
        return chain;
      },
      ilike: (col: string, pattern: string) => {
        const needle = pattern.replace(/%/g, '').toLowerCase();
        filters.push((r) => String(r[col] ?? '').toLowerCase().includes(needle));
        return chain;
      },
      or: (expr: string) => {
        const parts = expr.split(',');
        filters.push((r) =>
          parts.some((p) => {
            const [col, op, rawVal] = p.split('.');
            if (op === 'ilike') {
              const needle = (rawVal || '').replace(/%/g, '').toLowerCase();
              return String(r[col] ?? '').toLowerCase().includes(needle);
            }
            if (op === 'eq') return String(r[col] ?? '') === String(rawVal ?? '');
            return false;
          })
        );
        return chain;
      },
      order: (col: string, opts?: { ascending?: boolean }) => {
        orderCol = col;
        orderAsc = opts?.ascending !== false;
        return chain;
      },
      range: () => chain,
      limit: (n: number) => {
        limitN = n;
        return chain;
      },
      insert: (payload: any) => {
        pendingInsert = Array.isArray(payload) ? payload : [payload];
        return chain;
      },
      upsert: (payload: any) => {
        pendingUpsert = payload;
        return chain;
      },
      update: (payload: any) => {
        pendingUpdate = payload;
        return chain;
      },
      delete: () => {
        pendingDelete = true;
        return chain;
      },
      maybeSingle: () => {
        const res = exec();
        return Promise.resolve({ data: res.data[0] ?? null, error: null });
      },
      single: () => {
        const res = exec();
        return Promise.resolve({
          data: res.data[0] ?? null,
          error: res.data[0] ? null : { message: 'Not found' },
        });
      },
      then: (resolve: any, reject: any) => Promise.resolve(exec()).then(resolve, reject),
    };
    return chain;
  }

  return {
    db,
    from: (table: string) => makeChain(table),
    rpc: async (name: string, args: Record<string, any>) => {
      if (name === 'owner_adjust_user_coins') {
        const user = db.profiles.find((p) => p.id === args.p_target_user_id);
        if (!user) return { data: null, error: { message: 'USER_NOT_FOUND' } };
        const existing = db.coin_transactions.find(
          (t) => t.idempotency_key === args.p_idempotency_key
        );
        if (existing) {
          return {
            data: {
              alreadyProcessed: true,
              transactionId: existing.id,
              userId: existing.user_id,
              amount: existing.amount,
              balanceBefore: existing.balance_before,
              balanceAfter: existing.balance_after,
              status: 'completed',
              createdAt: existing.created_at,
            },
            error: null,
          };
        }
        const amount = Number(args.p_amount || 0);
        const before = Number(user.coins ?? 0);
        const after = before + amount;
        if (after < 0) return { data: null, error: { message: 'NEGATIVE_BALANCE_NOT_ALLOWED' } };
        user.coins = after;
        const bal = db.user_coin_balances.find((b) => b.user_id === user.id);
        if (bal) bal.balance = after;
        const tx = {
          id: `ctx-adm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          user_id: user.id,
          amount,
          tx_type: 'admin_adjustment',
          source_type: 'owner_panel',
          metadata: { reason: args.p_reason || 'Adjustment' },
          balance_before: before,
          balance_after: after,
          idempotency_key: args.p_idempotency_key,
          created_at: new Date().toISOString(),
        };
        db.coin_transactions.push(tx);
        return {
          data: {
            alreadyProcessed: false,
            transactionId: tx.id,
            userId: user.id,
            amount,
            balanceBefore: before,
            balanceAfter: after,
            status: 'completed',
            createdAt: tx.created_at,
          },
          error: null,
        };
      }
      return { data: null, error: { code: '42883', message: `RPC ${name} not stubbed` } };
    },
  };
}

function makeTestServer(
  supabase: ReturnType<typeof makeStatefulSupabase>,
  user: { uid: string; email: string; emailVerified: boolean; name: string },
  isOwner: boolean
) {
  const app = express();
  app.use(express.json());

  app.use(
    '/api/coins',
    createCoinsRouter({
      authMiddleware: (req: CoinsAuthenticatedRequest, _res, next) => {
        req.firebaseUser = {
          uid: user.uid,
          email: user.email,
          emailVerified: user.emailVerified,
          name: user.name,
          picture: null,
        };
        next();
      },
      resolveSupabaseAdmin: () => supabase as never,
    })
  );

  app.use(
    '/api/owner',
    createOwnerRouter({
      authMiddleware: (req: OwnerAuthenticatedRequest, _res, next) => {
        req.firebaseUser = {
          uid: user.uid,
          email: user.email,
          emailVerified: user.emailVerified,
          name: user.name,
          picture: null,
        };
        next();
      },
      resolveSupabaseAdmin: () => supabase as never,
      isVerifiedOwner: async (u) => Boolean(isOwner && u.email?.toLowerCase() === 'flickblaze7@gmail.com'),
    })
  );

  return app;
}

describe('FLICK CHAT Phases 16–24: Coins, 20-Category RBAC, Custom Tag Builder & Owner Settings', () => {
  it('Phase 16: coinCache returns unconfirmed cached reads, dedupes concurrent fetches, and guards monotonic updates', async () => {
    const origStorage = (globalThis as any).localStorage;
    const mockStorage = makeMemoryStorage();
    (globalThis as any).localStorage = mockStorage;

    try {
      clearCachedCoinSnapshot(PLAYER_ID);
      expect(readCachedCoinSnapshot(PLAYER_ID)).toBeNull();

      writeCachedCoinSnapshot({
        userId: PLAYER_ID,
        balance: 420,
        shards: 5,
        confirmed: false,
        syncing: false,
        updatedAt: new Date(1000).toISOString(),
        source: 'cache',
      });
      const cached = readCachedCoinSnapshot(PLAYER_ID);
      expect(cached).not.toBeNull();
      expect(cached!.balance).toBe(420);
      expect(cached!.confirmed).toBe(false);
      expect(cached!.source).toBe('cache');

      // Monotonic guard blocks older timestamp from overwriting newer confirmed balance
      const confirmedNew = recordConfirmedCoinBalance(PLAYER_ID, 750, {
        source: 'realtime',
        updatedAt: new Date(2000).toISOString(),
      });
      expect(confirmedNew.balance).toBe(750);
      expect(confirmedNew.confirmed).toBe(true);
      const stale = recordConfirmedCoinBalance(PLAYER_ID, 100, {
        source: 'fast_balance',
        updatedAt: new Date(1500).toISOString(),
      });
      expect(stale.balance).toBe(750);

      // Single-flight deduplication
      let callCount = 0;
      const fetcher = async () => {
        callCount += 1;
        await new Promise((r) => setTimeout(r, 15));
        return { balance: 888, updatedAt: new Date(3000).toISOString() };
      };
      const [r1, r2, r3] = await Promise.all([
        dedupeCoinBalanceRefresh(PLAYER_ID, fetcher),
        dedupeCoinBalanceRefresh(PLAYER_ID, fetcher),
        dedupeCoinBalanceRefresh(PLAYER_ID, fetcher),
      ]);
      expect(callCount).toBe(1);
      expect(r1.balance).toBe(888);
      expect(r2.balance).toBe(888);
      expect(r3.balance).toBe(888);

      clearCachedCoinSnapshot(PLAYER_ID);
      expect(readCachedCoinSnapshot(PLAYER_ID)).toBeNull();
    } finally {
      (globalThis as any).localStorage = origStorage;
    }
  });

  it('Phase 17 & 18: validates 11 built-in tags, custom tag XSS sanitization, hex validation, icons, and badge rendering', () => {
    expect(BUILT_IN_TAG_OPTIONS).toHaveLength(11);
    const slugs = BUILT_IN_TAG_OPTIONS.map((t) => t.slug);
    for (const expected of [
      'staff_team',
      'admin',
      'moderator',
      'vip',
      'youtuber',
      'content_creator',
      'founder',
      'owner',
      'official',
      'none',
      'custom',
    ]) {
      expect(slugs).toContain(expected);
    }

    expect(isValidHexColor('#00C853')).toBe(true);
    expect(isValidHexColor('not-a-color')).toBe(false);
    expect(getReadableTextColor('#000000')).toBe('#FFFFFF');
    expect(getReadableTextColor('#FFFFFF')).toBe('#0B0B0B');
    expect(sanitizeCustomTagName('<script>alert(1)</script>VIP').valid).toBe(false);
    expect(sanitizeCustomTagName('Pro Gamer').valid).toBe(true);
    expect(sanitizeCustomTagName('Pro Gamer').value).toBe('Pro Gamer');
    expect(sanitizeTagIconKey('evil_icon')).toBe('star');
    expect(sanitizeTagIconKey('crown')).toBe('crown');

    const payload = buildDisplayTagPayload({
      type: 'custom',
      label: 'Founder Club',
      bgColor: '#7C3AED',
      iconKey: 'crown',
      showIcon: true,
    });
    expect(payload.ok).toBe(true);
    expect(payload.tag.display_tag_type).toBe('custom');
    expect(payload.tag.display_tag_bg).toBe('#7C3AED');

    expect(renderToStaticMarkup(<ProfileTagBadge tag={null} />)).toBe('');
    expect(
      renderToStaticMarkup(
        <ProfileTagBadge
          profile={{ display_tag_type: 'none', is_staff: false } as any}
        />
      )
    ).toBe('');

    const renderedWithIcon = renderToStaticMarkup(
      <ProfileTagBadge
        tag={{
          type: 'custom',
          label: 'Creator',
          bgColor: '#E11D48',
          textColor: '#FFFFFF',
          iconKey: 'video',
          showIcon: true,
        }}
        skipIfStaffShown={false}
      />
    );
    expect(renderedWithIcon).toContain('Creator');
    expect(renderedWithIcon).toContain('<svg');
    expect(renderedWithIcon).toContain('rounded-[6px]');

    const renderedNoIcon = renderToStaticMarkup(
      <ProfileTagBadge
        tag={{
          type: 'custom',
          label: 'CleanTag',
          bgColor: '#111111',
          textColor: '#FFFFFF',
          iconKey: 'crown',
          showIcon: false,
        }}
        skipIfStaffShown={false}
      />
    );
    expect(renderedNoIcon).toContain('CleanTag');
    expect(renderedNoIcon).not.toContain('<svg');

    expect(
      resolveProfileDisplayTag({
        display_tag_type: 'vip',
        display_tag_label: 'VIP',
        display_tag_bg: '#F59E0B',
        display_tag_text: '#000000',
        display_tag_icon: 'gem',
        display_tag_show_icon: true,
      } as any)?.label
    ).toBe('VIP');
  });

  it('Phases 16–22 APIs: enforces fast balance, deduct coins negative guard, decorative tag RBAC isolation, custom tag CRUD, 20-cat permissions, and settings history', async () => {
    const supabase = makeStatefulSupabase();

    // 1. Regular player (even if decorated with 'owner' tag!) CANNOT access owner APIs
    const playerRow = supabase.db.profiles.find((p) => p.id === PLAYER_ID)!;
    playerRow.display_tag_type = 'owner';
    playerRow.display_tag_label = 'Owner';

    const playerApp = makeTestServer(
      supabase,
      { uid: 'uid-player', email: 'player@example.com', emailVerified: true, name: 'Player One' },
      false
    );
    const playerSrv = playerApp.listen(0);
    try {
      const port = (playerSrv.address() as { port: number }).port;

      const balRes = await fetch(`http://127.0.0.1:${port}/api/coins/balance`);
      expect(balRes.status).toBe(200);
      const balJson = (await balRes.json()) as { userId: string; balance: number; shards: number };
      expect(balJson.userId).toBe(PLAYER_ID);
      expect(balJson.balance).toBe(300);

      const txRes = await fetch(`http://127.0.0.1:${port}/api/coins/transactions`);
      expect(txRes.status).toBe(200);
      const txJson = (await txRes.json()) as { transactions: any[] };
      expect(txJson.transactions.length).toBeGreaterThanOrEqual(1);

      const deductDenied = await fetch(`http://127.0.0.1:${port}/api/owner/economy/coins/deduct`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: PLAYER_ID, amount: 10, reason: 'Try', idempotencyKey: 'k1' }),
      });
      expect(deductDenied.status).toBe(403);

      const accessRes = await fetch(`http://127.0.0.1:${port}/api/owner/access`);
      expect(accessRes.status).toBe(200);
      const accessJson = (await accessRes.json()) as { isOwner: boolean; permissions: Record<string, boolean> };
      expect(accessJson.isOwner).toBe(false);
      expect(accessJson.permissions?.['owner_settings.manage']).toBeFalsy();

      const settingsDenied = await fetch(`http://127.0.0.1:${port}/api/owner/owner-settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: { application: { appName: 'SPOOFED' } } }),
      });
      expect(settingsDenied.status).toBe(403);
    } finally {
      playerSrv.close();
    }

    // 2. Verified owner full workflow
    const ownerApp = makeTestServer(
      supabase,
      { uid: 'uid-owner', email: 'flickblaze7@gmail.com', emailVerified: true, name: 'Owner' },
      true
    );
    const ownerSrv = ownerApp.listen(0);
    try {
      const port = (ownerSrv.address() as { port: number }).port;

      // Grant coins
      const grantRes = await fetch(`http://127.0.0.1:${port}/api/owner/economy/coins/grant`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: PLAYER_ID,
          amount: 200,
          reason: 'Event prize',
          idempotencyKey: 'grant_key_001',
        }),
      });
      expect(grantRes.status).toBe(201);
      expect(supabase.db.profiles.find((p) => p.id === PLAYER_ID)!.coins).toBe(500);

      // Deduct requires reason & blocks negative balance
      const noReason = await fetch(`http://127.0.0.1:${port}/api/owner/economy/coins/deduct`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: PLAYER_ID, amount: 50, idempotencyKey: 'deduct_no_reason' }),
      });
      expect(noReason.status).toBe(400);

      const tooHigh = await fetch(`http://127.0.0.1:${port}/api/owner/economy/coins/deduct`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: PLAYER_ID,
          amount: 99999,
          reason: 'Overdraw attempt',
          idempotencyKey: 'deduct_overdraw',
        }),
      });
      expect(tooHigh.status).toBe(400);

      const deductOk = await fetch(`http://127.0.0.1:${port}/api/owner/economy/coins/deduct`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: PLAYER_ID,
          amount: 150,
          reason: 'Duplicate reversal',
          idempotencyKey: 'deduct_key_001',
        }),
      });
      expect(deductOk.status).toBe(201);
      expect(supabase.db.profiles.find((p) => p.id === PLAYER_ID)!.coins).toBe(350);

      // Coin reports
      const reportRes = await fetch(`http://127.0.0.1:${port}/api/owner/economy/coins/report`);
      expect(reportRes.status).toBe(200);
      const reportJson = (await reportRes.json()) as {
        report: { totalCirculation: number; adminGrantsTotal: number; adminDeductsTotal: number };
      };
      expect(reportJson.report.adminGrantsTotal).toBe(200);
      expect(reportJson.report.adminDeductsTotal).toBe(150);
      expect(reportJson.report.totalCirculation).toBe(1550);

      // Custom Tag CRUD + XSS/HEX validation
      const xssTag = await fetch(`http://127.0.0.1:${port}/api/owner/tags`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '<script>x</script>', bgColor: '#FF0000' }),
      });
      expect(xssTag.status).toBe(400);

      const badHex = await fetch(`http://127.0.0.1:${port}/api/owner/tags`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'ValidName', bgColor: 'purple' }),
      });
      expect(badHex.status).toBe(400);

      const createTag = await fetch(`http://127.0.0.1:${port}/api/owner/tags`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Early Supporter', bgColor: '#0EA5E9', iconKey: 'star', showIcon: true }),
      });
      expect(createTag.status).toBe(201);
      const createdId = ((await createTag.json()) as { tag: { id: string } }).tag.id;

      const patchTag = await fetch(`http://127.0.0.1:${port}/api/owner/tags/${createdId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'OG Supporter', showIcon: false }),
      });
      expect(patchTag.status).toBe(200);

      const listTags = await fetch(`http://127.0.0.1:${port}/api/owner/tags`);
      expect(listTags.status).toBe(200);
      const listJson = (await listTags.json()) as { customTags: any[] };
      expect(listJson.customTags[0].name).toBe('OG Supporter');
      expect(listJson.customTags[0].show_icon).toBe(false);

      // Assign decorative tag to player & verify effective permissions remain strictly role-based
      const assignTag = await fetch(`http://127.0.0.1:${port}/api/owner/users/${PLAYER_ID}/display-tag`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'custom', label: 'OG Supporter', bgColor: '#0EA5E9', showIcon: false }),
      });
      expect(assignTag.status).toBe(200);

      const effPerms = await fetch(`http://127.0.0.1:${port}/api/owner/users/${PLAYER_ID}/permissions`);
      expect(effPerms.status).toBe(200);
      const effJson = (await effPerms.json()) as {
        isProtectedOwner: boolean;
        effectivePermissions: string[];
        displayTag: { display_tag_type: string; display_tag_label: string | null };
      };
      expect(effJson.isProtectedOwner).toBe(false);
      expect(Array.isArray(effJson.effectivePermissions)).toBe(true);
      expect(effJson.effectivePermissions).not.toContain('owner_settings.manage');
      expect(effJson.displayTag.display_tag_label).toBe('OG Supporter');

      const delTag = await fetch(`http://127.0.0.1:${port}/api/owner/tags/${createdId}`, { method: 'DELETE' });
      expect(delTag.status).toBe(200);

      // Owner Settings PATCH + Change History
      const settingsPatch = await fetch(`http://127.0.0.1:${port}/api/owner/owner-settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: { coins: { leaderboardEnabled: false } } }),
      });
      expect(settingsPatch.status).toBe(200);

      const histRes = await fetch(`http://127.0.0.1:${port}/api/owner/owner-settings/history`);
      expect(histRes.status).toBe(200);
      const histJson = (await histRes.json()) as { history: any[] };
      expect(histJson.history.length).toBeGreaterThanOrEqual(1);
    } finally {
      ownerSrv.close();
    }

    // 3. Verify coins.leaderboardEnabled=false is enforced on coins router
    const playerAppAfter = makeTestServer(
      supabase,
      { uid: 'uid-player', email: 'player@example.com', emailVerified: true, name: 'Player One' },
      false
    );
    const srvAfter = playerAppAfter.listen(0);
    try {
      const port = (srvAfter.address() as { port: number }).port;
      const lbRes = await fetch(`http://127.0.0.1:${port}/api/coins/leaderboard`);
      expect(lbRes.status).toBe(403);
    } finally {
      srvAfter.close();
    }
  });

  it('Phases 17–23 UI: renders 20 RBAC categories, Custom Tag Builder, Give/Deduct + Coin Reports, and 14 Settings categories with Change History', () => {
    expect(ROLE_PERMISSION_CATEGORIES).toHaveLength(20);
    expect(PERMISSION_DEFINITIONS.length).toBeGreaterThanOrEqual(50);

    const rolesHtml = renderToStaticMarkup(
      <OwnerRolesPermissionsSection
        mode="permissions"
        roles={[{ id: 'r1', name: 'VIP', slug: 'vip', color: '#FFFFFF', permissions: {} }]}
        roleAssignments={[]}
        roleSearch=""
        onRoleSearchChange={vi.fn()}
        loading={false}
        canManageRoles={true}
        onReload={async () => {}}
        onOpenCustomTags={vi.fn()}
        onToast={vi.fn()}
        onError={vi.fn()}
        onConfirmDialog={vi.fn()}
      />
    );
    for (const cat of ROLE_PERMISSION_CATEGORIES) {
      expect(rolesHtml).toContain(cat.name);
    }
    expect(rolesHtml).toContain('20-category RBAC capability index');

    const editorHtml = renderToStaticMarkup(
      <OwnerCustomTagEditor
        initialValue={{ name: 'Creator Pro', bgColor: '#7C3AED', iconKey: 'crown', showIcon: true }}
        previewUsername="FlickBoss"
        onSave={vi.fn()}
      />
    );
    expect(editorHtml).toContain('Creator Pro');
    expect(editorHtml).toContain('FlickBoss');
    expect(editorHtml).toContain('Reset Color');
    expect(editorHtml).toContain('Show Icon');

    const coinUiHtml = renderToStaticMarkup(
      <div>
        <OwnerCurrencyGrantSection
          currency="coins"
          initialMode="deduct"
          onConfirmDialog={vi.fn()}
          onToast={vi.fn()}
          onMigration038Missing={vi.fn()}
        />
        <OwnerCoinReportsCard
          report={{
            totalUsers: 2,
            totalCirculation: 1550,
            creditsTotal: 2000,
            debitsTotal: 450,
            netFlow: 1550,
            transactionsCount: 5,
            adminGrantsTotal: 200,
            adminDeductsTotal: 150,
            rewardsTotal: 500,
            purchasesTotal: 300,
            byType: {},
          }}
          recentTransactions={[]}
        />
      </div>
    );
    expect(coinUiHtml).toContain('Give Coins');
    expect(coinUiHtml).toContain('Deduct Coins');
    expect(coinUiHtml).toContain('Coin Transaction Reports');
    expect(coinUiHtml).toContain('1,550');

    const userCtrlHtml = renderToStaticMarkup(
      <OwnerUserModerationControls
        user={{ id: PLAYER_ID, username: 'playerone', display_name: 'Player One', assigned_roles: [], display_tag_type: 'vip' }}
        availableRoles={[{ id: ROLE_MOD_ID, name: 'Moderator' }]}
        customTags={[]}
        isOwner={true}
        canBan={true}
        canMute={true}
        canManageStaff={true}
        canManageTags={true}
        modReason=""
        onRefreshUser={async () => {}}
        onToast={vi.fn()}
        onError={vi.fn()}
        onConfirmDialog={vi.fn()}
      />
    );
    expect(userCtrlHtml).toContain('Display Tag (Decorative)');
    expect(userCtrlHtml).toContain('View Effective Permissions');

    const settingsHtml = renderToStaticMarkup(
      <OwnerAdvancedSettingsSection
        focusMode="all"
        initialSettings={DEFAULT_PLATFORM_OWNER_SETTINGS}
        version={2}
        updatedAt="2026-06-01T00:00:00.000Z"
        historyEntries={[]}
        onLoadHistory={async () => {}}
        activeProfileId={OWNER_ID}
        onSave={async () => {}}
        onResetDefaults={async () => {}}
        onConfirmDialog={vi.fn()}
      />
    );
    expect(settingsHtml).toContain('Owner Settings (14 Categories)');
    expect(settingsHtml).toContain('8. Coin &amp; Economy Settings');
    expect(settingsHtml).toContain('View Settings JSON');
    expect(settingsHtml).toContain('Change History');
  });
});
