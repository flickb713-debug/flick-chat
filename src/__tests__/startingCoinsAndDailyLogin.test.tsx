import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import express from 'express';
import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DAILY_LOGIN_REWARD_COINS,
  INITIAL_STARTER_COINS,
  buildDailyLoginIdempotencyKey,
  evaluateDailyLoginStatus,
  getNextUtcMidnightIso,
  getUtcDateKey,
} from '../lib/dailyLoginReward';
import { createShopRouter } from '../../server/shopRouter';
import { DAILY_TASK_REWARD_COINS } from '../../server/coinsRouter';
import { CoinCenterView } from '../components/CoinCenterView';
import type { CoinCenterStatePayload } from '../types/flick';

const rootDir = path.resolve(__dirname, '../..');

function createInMemoryDailySupabase(initialProfiles: Array<{
  id: string;
  firebase_uid: string;
  email: string;
  coins: number;
  last_coin_claim_at: string | null;
}>) {
  const profiles = new Map(initialProfiles.map((p) => [p.id, { ...p }]));
  const transactions: Array<Record<string, unknown>> = [];
  const usedKeys = new Set<string>();
  let rpcLocked = false;

  const findByUid = (uid: string) =>
    [...profiles.values()].find((p) => p.firebase_uid === uid) ?? null;

  const client = {
    rpc: vi.fn(async (fnName: string, args: { p_user_id?: string }) => {
      if (fnName !== 'claim_daily_coins_for_user') {
        return { data: null, error: { code: '42883', message: 'function does not exist' } };
      }
      // Simulate PostgreSQL row-level FOR UPDATE lock serialization
      while (rpcLocked) {
        await new Promise((r) => setTimeout(r, 1));
      }
      rpcLocked = true;
      try {
        const userId = args.p_user_id || '';
        const profile = profiles.get(userId);
        if (!profile) {
          return { data: null, error: { code: 'P0002', message: 'Profile not found' } };
        }
        const now = new Date();
        const nowIso = now.toISOString();
        const status = evaluateDailyLoginStatus(profile.last_coin_claim_at, now.getTime());
        const key = buildDailyLoginIdempotencyKey(userId, status.utcDate);
        if (status.claimedToday || usedKeys.has(key)) {
          return {
            data: null,
            error: {
              code: 'P0001',
              message: `Daily login reward already claimed. Next claim available at ${status.nextClaimAt}`,
            },
          };
        }
        const before = Math.max(0, Number(profile.coins ?? 0));
        const after = before + 50;
        profile.coins = after;
        profile.last_coin_claim_at = nowIso;
        usedKeys.add(key);
        const tx = {
          id: `tx-${transactions.length + 1}`,
          user_id: userId,
          amount: 50,
          balance_before: before,
          balance_after: after,
          tx_type: 'daily_bonus',
          source_type: 'daily_login',
          source_id: status.utcDate,
          idempotency_key: key,
          created_at: nowIso,
        };
        transactions.push(tx);
        return {
          data: {
            coins: after,
            added: 50,
            awarded: 50,
            transaction_id: tx.id,
            last_coin_claim_at: nowIso,
            next_claim_at: status.nextClaimAt,
            utc_date: status.utcDate,
          },
          error: null,
        };
      } finally {
        rpcLocked = false;
      }
    }),
    from: (table: string) => {
      if (table === 'profiles') {
        const filters: Record<string, unknown> = {};
        const builder = {
          select: () => builder,
          eq: (col: string, val: unknown) => {
            filters[col] = val;
            return builder;
          },
          maybeSingle: async () => {
            if (typeof filters.firebase_uid === 'string') {
              return { data: findByUid(filters.firebase_uid), error: null };
            }
            if (typeof filters.id === 'string') {
              return { data: profiles.get(filters.id) ?? null, error: null };
            }
            return { data: null, error: null };
          },
          single: async () => builder.maybeSingle(),
        };
        return builder;
      }
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      };
    },
  } as unknown as SupabaseClient;

  return { client, profiles, transactions };
}

describe('Starting Coins (0) & Daily Login Reward (50 Coins, 00:00 UTC)', () => {
  it('1 & 2. New account defaults to 0 coins and migration 039 never resets existing balances', () => {
    expect(INITIAL_STARTER_COINS).toBe(0);
    expect(DAILY_LOGIN_REWARD_COINS).toBe(50);

    const serverSrc = fs.readFileSync(path.join(rootDir, 'server.ts'), 'utf8');
    expect(serverSrc).toContain('coins: 0,');

    const migrationSql = fs.readFileSync(
      path.join(rootDir, 'supabase/migrations/039_starting_coins_zero_and_daily_login_50.sql'),
      'utf8'
    );
    expect(migrationSql).toContain('alter table public.profiles alter column coins set default 0;');
    expect(migrationSql).toContain('alter table public.user_coin_balances alter column balance set default 0;');
    expect(migrationSql).toContain('v_reward integer := 50;');
    expect(migrationSql).toContain("at time zone 'UTC'");
    expect(migrationSql).toContain('for update;');
    expect(migrationSql).toContain('insert into public.coin_transactions');
    expect(migrationSql).toContain("'daily_bonus'");
    expect(migrationSql).toContain("'daily_login'");
    expect(migrationSql).toContain('claim_daily_coins_for_user');
    // Must never reset existing user balances globally
    expect(migrationSql.toLowerCase()).not.toMatch(/update\s+public\.profiles\s+set\s+coins\s*=\s*0/);
  });

  it('3, 4 & 5. Daily claim grants exactly 50 coins, records ledger, blocks duplicates and concurrent races', async () => {
    const db = createInMemoryDailySupabase([
      {
        id: 'new-user-1',
        firebase_uid: 'fb-new-1',
        email: 'new@example.com',
        coins: 0,
        last_coin_claim_at: null,
      },
      {
        id: 'existing-user-1',
        firebase_uid: 'fb-existing-1',
        email: 'existing@example.com',
        coins: 1250,
        last_coin_claim_at: null,
      },
    ]);

    const app = express();
    app.use(express.json());
    app.use(
      '/api/shop',
      createShopRouter({
        resolveSupabaseAdmin: () => db.client,
        authMiddleware: async (req, _res, next) => {
          const auth = req.header('authorization') || '';
          const uid = auth.replace('Bearer ', '').trim();
          req.firebaseUser = {
            uid,
            email: uid === 'fb-new-1' ? 'new@example.com' : 'existing@example.com',
            emailVerified: true,
            name: 'Player',
            picture: null,
          };
          next();
        },
      })
    );

    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      // Existing user balance starts untouched at 1250
      expect(db.profiles.get('existing-user-1')?.coins).toBe(1250);
      // New user starts at 0
      expect(db.profiles.get('new-user-1')?.coins).toBe(0);

      // Fire 5 concurrent claim requests for the new user
      const concurrent = await Promise.all(
        Array.from({ length: 5 }, () =>
          fetch(`${baseUrl}/api/shop/claim-coins`, {
            method: 'POST',
            headers: { Authorization: 'Bearer fb-new-1' },
          })
        )
      );

      const statuses = concurrent.map((r) => r.status);
      expect(statuses.filter((s) => s === 200)).toHaveLength(1);
      expect(statuses.filter((s) => s === 429)).toHaveLength(4);
      expect(db.profiles.get('new-user-1')?.coins).toBe(50);

      // Ledger recorded exactly one 50-coin daily_login transaction
      expect(db.transactions).toHaveLength(1);
      expect(db.transactions[0]).toMatchObject({
        user_id: 'new-user-1',
        amount: 50,
        balance_before: 0,
        balance_after: 50,
        tx_type: 'daily_bonus',
        source_type: 'daily_login',
      });

      // Duplicate claim later the same UTC day grants nothing
      const dupRes = await fetch(`${baseUrl}/api/shop/claim-coins`, {
        method: 'POST',
        headers: { Authorization: 'Bearer fb-new-1' },
      });
      expect(dupRes.status).toBe(429);
      expect(db.profiles.get('new-user-1')?.coins).toBe(50);
      expect(db.transactions).toHaveLength(1);

      // Existing user claims 50 coins on top of their preserved 1250 balance
      const existingRes = await fetch(`${baseUrl}/api/shop/claim-coins`, {
        method: 'POST',
        headers: { Authorization: 'Bearer fb-existing-1' },
      });
      expect(existingRes.status).toBe(200);
      const existingJson = (await existingRes.json()) as { coins: number; awarded: number };
      expect(existingJson.awarded).toBe(50);
      expect(existingJson.coins).toBe(1300);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('6. Daily eligibility resets cleanly at 00:00 UTC', () => {
    const lateNightUtc = Date.parse('2026-12-26T23:59:59.000Z');
    const nextMidnightUtc = Date.parse('2026-12-27T00:00:00.000Z');

    expect(getUtcDateKey(lateNightUtc)).toBe('2026-12-26');
    expect(getNextUtcMidnightIso(lateNightUtc)).toBe('2026-12-27T00:00:00.000Z');

    // Claimed earlier on Dec 26 -> blocked at 23:59:59Z
    const blocked = evaluateDailyLoginStatus('2026-12-26T00:05:00.000Z', lateNightUtc);
    expect(blocked.claimedToday).toBe(true);
    expect(blocked.canClaim).toBe(false);
    expect(blocked.remainingMs).toBe(1000);

    // One second later at 00:00:00Z Dec 27 -> eligible again!
    const reset = evaluateDailyLoginStatus('2026-12-26T00:05:00.000Z', nextMidnightUtc);
    expect(reset.claimedToday).toBe(false);
    expect(reset.canClaim).toBe(true);
    expect(reset.remainingMs).toBe(0);
  });

  it('7. Unity Ads 250-coin rewards remain functional and untouched', () => {
    expect(DAILY_TASK_REWARD_COINS).toBe(250);
    const coinsRouterSrc = fs.readFileSync(path.join(rootDir, 'server/coinsRouter.ts'), 'utf8');
    expect(coinsRouterSrc).toContain('DAILY_TASK_REWARD_COINS = 250');
  });

  it('renders Daily Login Reward card in CoinCenterView with Available and Claimed Today states', () => {
    const baseState: CoinCenterStatePayload = {
      balance: 0,
      karachiDate: '2026-12-26',
      nextResetAt: '2026-12-26T19:00:00.000Z',
      isAccountCreationDay: true,
      dailyQuota: 20,
      tasks: [],
      claimedHistory: [],
      transactions: [],
      unityAds: {
        provider: 'unity_ads',
        androidGameId: '800554800',
        rewardedPlacementId: 'BP_Rewarded_Android',
        orgCoreId: '18968577091386',
        testMode: true,
        liveMonetizationEnabled: false,
        s2sConfigured: false,
        statsApiConfigured: false,
        supportsPause: false,
        requiresNativeAndroid: true,
      },
      migration032Applied: true,
    };

    const availableHtml = renderToStaticMarkup(
      React.createElement(CoinCenterView, {
        currentBalance: 0,
        lastCoinClaimAt: null,
        reducedMotion: false,
        initialState: baseState,
        onBalanceUpdated: () => {},
        onClose: () => {},
      })
    );
    expect(availableHtml).toContain('Daily Login Reward');
    expect(availableHtml).toContain('50 Coins');
    expect(availableHtml).toContain('Available');
    expect(availableHtml).toContain('Claim 50 Coins');
    expect(availableHtml).toContain('00:00 UTC');

    const claimedHtml = renderToStaticMarkup(
      React.createElement(CoinCenterView, {
        currentBalance: 50,
        lastCoinClaimAt: new Date().toISOString(),
        reducedMotion: false,
        initialState: {
          ...baseState,
          balance: 50,
          dailyLogin: evaluateDailyLoginStatus(new Date().toISOString()),
        },
        onBalanceUpdated: () => {},
        onClose: () => {},
      })
    );
    expect(claimedHtml).toContain('Claimed Today');
    expect(claimedHtml).toContain('Next in');
  });
});
