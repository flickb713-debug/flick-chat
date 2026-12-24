import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it, vi } from 'vitest';
import {
  buildUnityAdsS2SSigningString,
  createCoinsRouter,
  getKarachiDateString,
  verifyUnityAdsS2SSignature,
  type CoinsAuthenticatedRequest,
} from '../../server/coinsRouter.ts';

function computeUnityHmac(params: Record<string, string>, secret: string): string {
  const keys = Object.keys(params)
    .filter((k) => k !== 'hmac')
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const canonical = keys.map((k) => `${k}=${params[k]}`).join(',');
  return crypto.createHmac('md5', secret).update(canonical, 'utf8').digest('hex');
}

function buildTestApp(options: {
  supabaseAdmin: any;
  userUid?: string;
  userEmail?: string;
}) {
  const app = express();
  app.use(express.json());
  app.use(
    '/api/coins',
    createCoinsRouter({
      authMiddleware: (req: CoinsAuthenticatedRequest, _res, next) => {
        req.firebaseUser = {
          uid: options.userUid || 'fb-user-1',
          email: options.userEmail || 'player1@flickchat.gg',
          emailVerified: true,
          name: 'PlayerOne',
          picture: null,
        };
        next();
      },
      resolveSupabaseAdmin: () => options.supabaseAdmin,
    })
  );
  return app;
}

describe('Unity Ads S2S Redeem Callback Support', () => {
  it('follows exact alphabetical parameter ordering and HMAC-MD5 verification rules', () => {
    const secret = 'unity_s2s_secret_abc_999';
    const params = {
      userid: 'user-42',
      sid: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
      productid: 'BP_Rewarded_Android',
      oid: 'unity-order-7788',
      currency: 'coins',
      amount: '250',
    };

    const canonical = buildUnityAdsS2SSigningString(params);
    expect(canonical).toBe(
      'amount=250,currency=coins,oid=unity-order-7788,productid=BP_Rewarded_Android,sid=aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee,userid=user-42'
    );

    const hmac = computeUnityHmac(params, secret);
    expect(verifyUnityAdsS2SSignature({ ...params, hmac }, secret)).toBe(true);
    expect(verifyUnityAdsS2SSignature({ ...params, hmac: hmac.toUpperCase() }, secret)).toBe(true);

    // Tampered param, wrong secret, missing hmac, and HTTP Parameter Pollution arrays fail
    expect(verifyUnityAdsS2SSignature({ ...params, amount: '9999', hmac }, secret)).toBe(false);
    expect(verifyUnityAdsS2SSignature({ ...params, hmac }, 'wrong_secret')).toBe(false);
    expect(verifyUnityAdsS2SSignature(params, secret)).toBe(false);
    expect(verifyUnityAdsS2SSignature({ ...params, hmac: 'not-hex' }, secret)).toBe(false);
    expect(
      verifyUnityAdsS2SSignature({ ...params, oid: ['order-a', 'order-b'], hmac }, secret)
    ).toBe(false);
  });

  it('executes Migration 035 atomic redeem_unity_s2s_reward RPC in PGlite with duplicate oid, user mismatch, and single-credit enforcement', async () => {
    const db = new PGlite();

    await db.exec(`
      create schema if not exists auth;
      create table if not exists auth.users (id uuid primary key);
      create table if not exists public.profiles (
        id uuid primary key,
        firebase_uid text unique,
        email text,
        username text,
        display_name text not null,
        avatar_url text,
        equipped_decoration_id text,
        coins integer not null default 1000,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      );
      create table if not exists public.conversations (
        id uuid primary key default gen_random_uuid(),
        type text not null check (type in ('dm', 'group')),
        name text,
        created_at timestamptz not null default now()
      );
      create table if not exists public.conversation_members (
        conversation_id uuid not null references public.conversations(id) on delete cascade,
        user_id uuid not null references public.profiles(id) on delete cascade,
        role text not null default 'member',
        primary key (conversation_id, user_id)
      );
      create table if not exists public.messages (
        id uuid primary key default gen_random_uuid(),
        conversation_id uuid not null references public.conversations(id) on delete cascade,
        sender_id uuid not null references public.profiles(id) on delete cascade,
        content text not null default '',
        message_type text not null default 'text',
        attachment_url text,
        deleted_at timestamptz,
        created_at timestamptz not null default now()
      );
      create or replace function public.get_my_profile_id()
      returns uuid language sql stable as $$ select null::uuid; $$;
      do $$ begin
        if not exists (select 1 from pg_roles where rolname = 'authenticated') then
          create role authenticated;
        end if;
      end $$;
    `);

    const m032 = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/032_coins_tasks_streaks.sql'),
      'utf8'
    );
    const m035 = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/035_unity_s2s_callbacks.sql'),
      'utf8'
    );
    await db.exec(m032);
    await db.exec(m035);

    const userId = '11111111-2222-4333-8444-555555555555';
    await db.query(
      `insert into public.profiles (id, firebase_uid, username, display_name, coins)
       values ($1, 'fb-pglite-1', 's2s_player', 'S2SPlayer', 1000)`,
      [userId]
    );
    const tasks = await db.query<{ id: string }>(
      `select * from public.generate_daily_tasks_karachi($1)`,
      [userId]
    );
    const taskId = tasks.rows[0]!.id;
    const task2Id = tasks.rows[1]!.id;

    const sess1Res = await db.query<{ id: string }>(
      `insert into public.rewarded_ad_sessions (user_id, task_id, nonce, status, expires_at)
       values ($1, $2, 'nonce-1', 'started', now() + interval '5 minutes')
       returning id`,
      [userId, taskId]
    );
    const sid1 = sess1Res.rows[0]!.id;

    // Wrong user ID rejected
    await expect(
      db.query(
        `select public.redeem_unity_s2s_reward($1, 'oid-bad-user', 'wrong-user-id', '800554800', 'BP_Rewarded_Android', '{}'::jsonb)`,
        [sid1]
      )
    ).rejects.toThrow(/USER_MISMATCH/);

    // Valid S2S redeem succeeds atomically and credits +250 Coins
    const okRes = await db.query<{
      redeem_unity_s2s_reward: { coins: number; awarded: number; transactionId: string };
    }>(
      `select public.redeem_unity_s2s_reward($1, 'oid-valid-1', $2, '800554800', 'BP_Rewarded_Android', '{"productid":"BP_Rewarded_Android"}'::jsonb)`,
      [sid1, userId]
    );
    expect(okRes.rows[0]!.redeem_unity_s2s_reward.coins).toBe(1250);
    expect(okRes.rows[0]!.redeem_unity_s2s_reward.awarded).toBe(250);

    const syncedBal = await db.query<{ balance: number }>(
      `select balance from public.user_coin_balances where user_id = $1`,
      [userId]
    );
    expect(syncedBal.rows[0]?.balance).toBe(1250);

    // Same oid replay fails with DUPLICATE_OID
    await expect(
      db.query(
        `select public.redeem_unity_s2s_reward($1, 'oid-valid-1', $2, '800554800', 'BP_Rewarded_Android', '{}'::jsonb)`,
        [sid1, userId]
      )
    ).rejects.toThrow(/DUPLICATE_OID/);

    // Different oid on already-credited session fails with REWARD_ALREADY_CREDITED
    await expect(
      db.query(
        `select public.redeem_unity_s2s_reward($1, 'oid-second-attempt', $2, '800554800', 'BP_Rewarded_Android', '{}'::jsonb)`,
        [sid1, userId]
      )
    ).rejects.toThrow(/REWARD_ALREADY_CREDITED/);

    // Different session using same oid ALSO fails with DUPLICATE_OID (global oid replay block)
    const sess2Res = await db.query<{ id: string }>(
      `insert into public.rewarded_ad_sessions (user_id, task_id, nonce, status, expires_at)
       values ($1, $2, 'nonce-2', 'started', now() + interval '5 minutes')
       returning id`,
      [userId, task2Id]
    );
    await expect(
      db.query(
        `select public.redeem_unity_s2s_reward($1, 'oid-valid-1', $2, '800554800', 'BP_Rewarded_Android', '{}'::jsonb)`,
        [sess2Res.rows[0]!.id, userId]
      )
    ).rejects.toThrow(/DUPLICATE_OID/);

    // Verify balance stayed at 1250
    const profRes = await db.query<{ coins: number }>(
      `select coins from public.profiles where id = $1`,
      [userId]
    );
    expect(profRes.rows[0]?.coins).toBe(1250);
  }, 15_000);

  it('handles valid callbacks, invalid signatures, duplicate callbacks, user/session mismatches, failed rewards, and safe logs over HTTP', async () => {
    const today = getKarachiDateString();
    const tomorrowIso = new Date(Date.now() + 86_400_000).toISOString();
    const userId = 'aaaa1111-1111-4111-8111-111111111111';
    const taskId = 'bbbb1111-1111-4111-8111-111111111111';
    const task2Id = 'bbbb2222-2222-4222-8222-222222222222';
    const task3Id = 'bbbb3333-3333-4333-8333-333333333333';
    const skippedSessId = 'cccc3333-3333-4333-8333-333333333333';

    const profiles: Array<Record<string, any>> = [
      {
        id: userId,
        firebase_uid: 'fb-user-1',
        username: 'unity_tester',
        display_name: 'UnityTester',
        coins: 1000,
        created_at: new Date().toISOString(),
      },
    ];
    const dailyTasks: Array<Record<string, any>> = [
      {
        id: taskId,
        user_id: userId,
        task_date: today,
        task_index: 1,
        task_type: 'rewarded_video',
        title: 'Daily Video Challenge #1',
        description: 'Watch rewarded ad',
        reward_coins: 250,
        provider: 'unity_ads',
        placement_id: 'BP_Rewarded_Android',
        status: 'pending',
        expires_at: tomorrowIso,
        completed_at: null,
        claimed_at: null,
        ad_session_id: null,
      },
      {
        id: task2Id,
        user_id: userId,
        task_date: today,
        task_index: 2,
        task_type: 'rewarded_video',
        title: 'Daily Video Challenge #2',
        description: 'Watch rewarded ad',
        reward_coins: 250,
        provider: 'unity_ads',
        placement_id: 'BP_Rewarded_Android',
        status: 'pending',
        expires_at: tomorrowIso,
        completed_at: null,
        claimed_at: null,
        ad_session_id: null,
      },
      {
        id: task3Id,
        user_id: userId,
        task_date: today,
        task_index: 3,
        task_type: 'rewarded_video',
        title: 'Daily Video Challenge #3',
        description: 'Skipped ad task',
        reward_coins: 250,
        provider: 'unity_ads',
        placement_id: 'BP_Rewarded_Android',
        status: 'pending',
        expires_at: tomorrowIso,
        completed_at: null,
        claimed_at: null,
        ad_session_id: null,
      },
    ];
    const sessions: Array<Record<string, any>> = [
      {
        id: skippedSessId,
        user_id: userId,
        task_id: task3Id,
        provider: 'unity_ads',
        game_id: '800554800',
        placement_id: 'BP_Rewarded_Android',
        test_mode: true,
        nonce: 'skip-nonce',
        status: 'skipped',
        completion_state: 'SKIPPED',
        s2s_verified: false,
        s2s_oid: null,
        expires_at: tomorrowIso,
      },
    ];
    const transactions: Array<Record<string, any>> = [];
    const completions: Array<Record<string, any>> = [];
    const callbacks: Array<Record<string, any>> = [];

    let forceTxInsertFailure = false;

    const fakeSupabase: any = {
      rpc: async () => ({ data: null, error: { code: '42883', message: 'function does not exist' } }),
      from: (table: string) => {
        const store =
          table === 'profiles'
            ? profiles
            : table === 'daily_tasks'
            ? dailyTasks
            : table === 'rewarded_ad_sessions'
            ? sessions
            : table === 'coin_transactions'
            ? transactions
            : table === 'daily_task_completions'
            ? completions
            : table === 'unity_s2s_callbacks'
            ? callbacks
            : [];

        const filters: Array<(r: Record<string, any>) => boolean> = [];
        const run = () => store.filter((r) => filters.every((f) => f(r)));

        const builder: any = {
          select: () => builder,
          eq: (col: string, val: unknown) => {
            filters.push((r) => r[col] === val);
            return builder;
          },
          neq: (col: string, val: unknown) => {
            filters.push((r) => r[col] !== val);
            return builder;
          },
          lt: (col: string, val: unknown) => {
            filters.push((r) => (r[col] as string | number) < (val as string | number));
            return builder;
          },
          in: (col: string, vals: unknown[]) => {
            filters.push((r) => vals.includes(r[col]));
            return builder;
          },
          order: () => builder,
          limit: () => builder,
          maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
          single: async () => ({ data: run()[0] ?? null, error: null }),
          insert: (payload: Record<string, any> | Array<Record<string, any>>) => {
            if (table === 'coin_transactions' && forceTxInsertFailure) {
              return {
                select: () => ({
                  single: async () => ({
                    data: null,
                    error: { code: '23514', message: 'Simulated ledger failure' },
                  }),
                }),
              };
            }
            const arr = Array.isArray(payload) ? payload : [payload];
            const inserted = arr.map((p) => {
              const row = { id: p.id || crypto.randomUUID(), ...p };
              store.push(row);
              return row;
            });
            return {
              select: () => ({
                single: async () => ({ data: inserted[0], error: null }),
              }),
            };
          },
          update: (patch: Record<string, any>) => {
            const updFilters: Array<(r: Record<string, any>) => boolean> = [];
            const updBuilder: any = {
              eq: (col: string, val: unknown) => {
                updFilters.push((r) => r[col] === val);
                return updBuilder;
              },
              in: (col: string, vals: unknown[]) => {
                updFilters.push((r) => vals.includes(r[col]));
                return updBuilder;
              },
              select: () => ({
                maybeSingle: async () => {
                  const target = store.find((r) => updFilters.every((f) => f(r)));
                  if (!target) return { data: null, error: null };
                  Object.assign(target, patch);
                  return { data: target, error: null };
                },
              }),
              then: (resolve: (v: { error: null }) => void) => {
                for (const row of store) {
                  if (updFilters.every((f) => f(row))) {
                    Object.assign(row, patch);
                  }
                }
                resolve({ error: null });
              },
            };
            return updBuilder;
          },
          then: (resolve: (v: { data: any[]; error: null }) => void) => {
            resolve({ data: run(), error: null });
          },
        };
        return builder;
      },
    };

    const secret = 'super_secret_unity_s2s_key_do_not_leak';
    const prevSecret = process.env.UNITY_ADS_S2S_SECRET;
    process.env.UNITY_ADS_S2S_SECRET = secret;

    const logMessages: string[] = [];
    const infoSpy = vi.spyOn(console, 'info').mockImplementation((...args) => {
      logMessages.push(args.map(String).join(' '));
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation((...args) => {
      logMessages.push(args.map(String).join(' '));
    });
    const errSpy = vi.spyOn(console, 'error').mockImplementation((...args) => {
      logMessages.push(args.map(String).join(' '));
    });

    const app = buildTestApp({ supabaseAdmin: fakeSupabase });
    const server = await new Promise<import('node:http').Server>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });

    try {
      const addr = server.address() as { port: number };
      const baseUrl = `http://127.0.0.1:${addr.port}/api/coins`;

      // Start session #1 via authenticated endpoint
      const s1Res = await fetch(`${baseUrl}/ads/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId, platform: 'android' }),
      });
      const s1 = (await s1Res.json()) as { sessionId: string; sessionToken: string };
      expect(s1Res.status).toBe(201);

      // Start session #2 via authenticated endpoint
      const s2Res = await fetch(`${baseUrl}/ads/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId: task2Id, platform: 'android' }),
      });
      const s2 = (await s2Res.json()) as { sessionId: string; sessionToken: string };
      expect(s2Res.status).toBe(201);

      // A. Invalid signature -> 403, NOT "1"
      const invalidSigRes = await fetch(
        `${baseUrl}/ads/unity-callback?sid=${s1.sessionId}&oid=oid-forged&hmac=00000000000000000000000000000000`
      );
      expect(invalidSigRes.status).toBe(403);
      expect(await invalidSigRes.text()).not.toBe('1');
      expect(profiles[0]!.coins).toBe(1000);

      // B. User mismatch -> 403, NOT "1"
      const mismatchParams = {
        oid: 'oid-wrong-user',
        productid: 'BP_Rewarded_Android',
        sid: s1.sessionId,
        userid: 'other-user-999',
      };
      const mismatchHmac = computeUnityHmac(mismatchParams, secret);
      const mismatchRes = await fetch(
        `${baseUrl}/ads/unity-callback?${new URLSearchParams({ ...mismatchParams, hmac: mismatchHmac }).toString()}`
      );
      expect(mismatchRes.status).toBe(403);
      expect(await mismatchRes.text()).not.toBe('1');
      expect(profiles[0]!.coins).toBe(1000);

      // C. Skipped session -> 409, NOT "1"
      const skippedParams = { oid: 'oid-skipped', sid: skippedSessId };
      const skippedRes = await fetch(
        `${baseUrl}/ads/unity-callback?${new URLSearchParams({
          ...skippedParams,
          hmac: computeUnityHmac(skippedParams, secret),
        }).toString()}`
      );
      expect(skippedRes.status).toBe(409);
      expect(await skippedRes.text()).not.toBe('1');

      // D. Failed reward processing (ledger insert fails) -> 500, NOT "1", clean rollback!
      forceTxInsertFailure = true;
      const failParams = {
        oid: 'oid-fail-then-retry',
        productid: 'BP_Rewarded_Android',
        sid: s1.sessionId,
        userid: userId,
      };
      const failHmac = computeUnityHmac(failParams, secret);
      const failRes = await fetch(
        `${baseUrl}/ads/unity-callback?${new URLSearchParams({ ...failParams, hmac: failHmac }).toString()}`
      );
      expect(failRes.status).toBe(500);
      expect(await failRes.text()).not.toBe('1');
      // Verify rollback restored coins, task status, and session state
      expect(profiles[0]!.coins).toBe(1000);
      expect(dailyTasks[0]!.status).toBe('pending');
      expect(sessions.find((s) => s.id === s1.sessionId)?.s2s_oid).toBeNull();
      forceTxInsertFailure = false;

      // E. Valid callback with extra documented parameters in non-alphabetical query order -> 200 & "1"
      const validParams = {
        userid: userId,
        timestamp: '1735050000',
        sid: s1.sessionId,
        productid: 'BP_Rewarded_Android',
        oid: 'oid-fail-then-retry',
        currency: 'coins',
        amount: '250',
      };
      const validHmac = computeUnityHmac(validParams, secret);
      const validRes = await fetch(
        `${baseUrl}/ads/unity-callback?userid=${encodeURIComponent(validParams.userid)}&timestamp=${validParams.timestamp}&sid=${validParams.sid}&productid=${validParams.productid}&oid=${validParams.oid}&currency=${validParams.currency}&amount=${validParams.amount}&hmac=${validHmac}`
      );
      expect(validRes.status).toBe(200);
      expect(validRes.headers.get('content-type')).toContain('text/plain');
      expect(await validRes.text()).toBe('1');
      expect(profiles[0]!.coins).toBe(1250);
      expect(transactions).toHaveLength(1);
      expect(callbacks).toHaveLength(1);

      // F. Duplicate oid replay -> rejected with 409, balance stays 1250
      const dupRes = await fetch(
        `${baseUrl}/ads/unity-callback?userid=${encodeURIComponent(validParams.userid)}&timestamp=${validParams.timestamp}&sid=${validParams.sid}&productid=${validParams.productid}&oid=${validParams.oid}&currency=${validParams.currency}&amount=${validParams.amount}&hmac=${validHmac}`
      );
      expect(dupRes.status).toBe(409);
      expect(await dupRes.text()).not.toBe('1');
      expect(profiles[0]!.coins).toBe(1250);

      // G. Same sid with a DIFFERENT oid -> rejected with 409 (only 1 credit per session)
      const secondOidParams = {
        oid: 'oid-different-for-same-sid',
        sid: s1.sessionId,
      };
      const secondOidRes = await fetch(
        `${baseUrl}/ads/unity-callback?${new URLSearchParams({
          ...secondOidParams,
          hmac: computeUnityHmac(secondOidParams, secret),
        }).toString()}`
      );
      expect(secondOidRes.status).toBe(409);
      expect(profiles[0]!.coins).toBe(1250);

      // H. Reuse same oid on session #2 -> rejected with 409 (oid globally single-use)
      const reuseOidParams = {
        oid: 'oid-fail-then-retry',
        sid: s2.sessionId,
      };
      const reuseOidRes = await fetch(
        `${baseUrl}/ads/unity-callback?${new URLSearchParams({
          ...reuseOidParams,
          hmac: computeUnityHmac(reuseOidParams, secret),
        }).toString()}`
      );
      expect(reuseOidRes.status).toBe(409);
      expect(profiles[0]!.coins).toBe(1250);

      // I. Client /complete call after S2S already credited reports alreadyCreditedByS2S cleanly
      const completeAfterS2s = await fetch(`${baseUrl}/ads/session/${s1.sessionId}/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionToken: s1.sessionToken,
          completionState: 'COMPLETED',
          placementId: 'BP_Rewarded_Android',
        }),
      });
      const completeJson = (await completeAfterS2s.json()) as {
        ok: boolean;
        alreadyCreditedByS2S?: boolean;
        coins?: number;
      };
      expect(completeAfterS2s.status).toBe(200);
      expect(completeJson.ok).toBe(true);
      expect(completeJson.alreadyCreditedByS2S).toBe(true);
      expect(completeJson.coins).toBe(1250);

      // J. Missing secret -> 503 fail closed
      delete process.env.UNITY_ADS_S2S_SECRET;
      const noSecretRes = await fetch(
        `${baseUrl}/ads/unity-callback?oid=oid-nosecret&sid=${s2.sessionId}&hmac=${validHmac}`
      );
      expect(noSecretRes.status).toBe(503);
      expect(await noSecretRes.text()).not.toBe('1');

      // K. Verify logs recorded events cleanly WITHOUT ever exposing secret or hmac values
      expect(logMessages.length).toBeGreaterThan(0);
      const joinedLogs = logMessages.join('\n');
      expect(joinedLogs).toContain('[UnityS2S]');
      expect(joinedLogs).not.toContain(secret);
      expect(joinedLogs).not.toContain(validHmac);
      expect(joinedLogs).not.toContain(mismatchHmac);
    } finally {
      infoSpy.mockRestore();
      warnSpy.mockRestore();
      errSpy.mockRestore();
      if (prevSecret === undefined) delete process.env.UNITY_ADS_S2S_SECRET;
      else process.env.UNITY_ADS_S2S_SECRET = prevSecret;
      server.close();
    }
  });
});
