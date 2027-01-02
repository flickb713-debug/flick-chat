import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import {
  createCoinsRouter,
  getKarachiDateString,
  type CoinsAuthenticatedRequest,
} from '../../server/coinsRouter.ts';
import { CoinCenterView } from '../components/CoinCenterView.tsx';
import { CoinLeaderboardView } from '../components/CoinLeaderboardView.tsx';
import { ChatStreakModal, StreakFlameBadge } from '../components/ChatStreakModal.tsx';
import type { ChatStreakState, CoinCenterStatePayload } from '../types/flick.ts';

describe('Coins, Daily Tasks, Unity Rewarded Ads & Mutual Chat Streaks', () => {
  it('executes migration 032 in PGlite and verifies Asia/Karachi daily tasks (20 day-1 vs 10 next-day), rollover expiration, atomic idempotent claims, and mutual DM chat streaks including 100-day purple streak', async () => {
    const db = new PGlite();

    // Minimal prerequisite tables & helpers from prior migrations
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

    const migration032Sql = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/032_coins_tasks_streaks.sql'),
      'utf8'
    );
    await db.exec(migration032Sql);

    const newUserId = '11111111-1111-4111-8111-111111111111';
    const olderUserId = '22222222-2222-4222-8222-222222222222';
    const convId = '33333333-3333-4333-8333-333333333333';

    await db.query(
      `insert into public.profiles (id, firebase_uid, username, display_name, coins, created_at)
       values
         ($1, 'fb-new', 'new_player', 'NewPlayer', 1000, now()),
         ($2, 'fb-old', 'vet_player', 'VetPlayer', 1500, now() - interval '3 days')`,
      [newUserId, olderUserId]
    );

    // 1. Account creation day -> 20 tasks; subsequent day -> 10 tasks
    const newDayTasks = await db.query<{ id: string; status: string; reward_coins: number }>(
      `select * from public.generate_daily_tasks_karachi($1)`,
      [newUserId]
    );
    expect(newDayTasks.rows).toHaveLength(20);
    expect(newDayTasks.rows.every((r) => r.reward_coins === 250 && r.status === 'pending')).toBe(true);

    const oldDayTasks = await db.query<{ id: string }>(
      `select * from public.generate_daily_tasks_karachi($1)`,
      [olderUserId]
    );
    expect(oldDayTasks.rows).toHaveLength(10);

    // Calling again on the same day is strictly idempotent (still 20 tasks)
    const repeatGen = await db.query<{ id: string }>(
      `select * from public.generate_daily_tasks_karachi($1)`,
      [newUserId]
    );
    expect(repeatGen.rows).toHaveLength(20);

    // 2. Previous-day expired task handling + completed history preservation
    await db.query(
      `insert into public.daily_tasks (
        user_id, task_date, task_index, title, reward_coins, status, expires_at
      ) values (
        $1, ((now() at time zone 'Asia/Karachi')::date - 2), 99, 'Old Unclaimed Task', 250, 'pending', now() - interval '1 day'
      )`,
      [olderUserId]
    );
    const afterRollover = await db.query<{ id: string; title: string }>(
      `select * from public.generate_daily_tasks_karachi($1)`,
      [olderUserId]
    );
    expect(afterRollover.rows.some((t) => t.title === 'Old Unclaimed Task')).toBe(false);
    const expiredRow = await db.query<{ status: string }>(
      `select status from public.daily_tasks where user_id = $1 and title = 'Old Unclaimed Task'`,
      [olderUserId]
    );
    expect(expiredRow.rows[0]?.status).toBe('expired');

    // 3. Incomplete ad & claim rejection + verified atomic claim + duplicate prevention
    const targetTaskId = newDayTasks.rows[0]!.id;
    await expect(
      db.query(`select public.claim_daily_task_reward($1, $2, 'idem-key-123456', null)`, [
        newUserId,
        targetTaskId,
      ])
    ).rejects.toThrow(/TASK_NOT_COMPLETED/);

    // Insert skipped ad session -> still cannot claim
    const skippedSessRes = await db.query<{ id: string }>(
      `insert into public.rewarded_ad_sessions (user_id, task_id, nonce, status, completion_state, expires_at)
       values ($1, $2, 'n1', 'skipped', 'SKIPPED', now() + interval '5 minutes')
       returning id`,
      [newUserId, targetTaskId]
    );
    await expect(
      db.query(`select public.claim_daily_task_reward($1, $2, 'idem-key-123456', $3)`, [
        newUserId,
        targetTaskId,
        skippedSessRes.rows[0]!.id,
      ])
    ).rejects.toThrow(/TASK_NOT_COMPLETED/);

    // Mark completed session & task cleanly
    const completedSessRes = await db.query<{ id: string }>(
      `insert into public.rewarded_ad_sessions (user_id, task_id, nonce, status, completion_state, completed_at, expires_at)
       values ($1, $2, 'n2', 'completed', 'COMPLETED', now(), now() + interval '5 minutes')
       returning id`,
      [newUserId, targetTaskId]
    );
    const validSessId = completedSessRes.rows[0]!.id;
    await db.query(
      `update public.daily_tasks set status = 'completed', completed_at = now(), ad_session_id = $2 where id = $1`,
      [targetTaskId, validSessId]
    );

    const claimRes = await db.query<{
      claim_daily_task_reward: { coins: number; awarded: number; alreadyClaimed: boolean };
    }>(`select public.claim_daily_task_reward($1, $2, 'idem-claim-valid-001', $3)`, [
      newUserId,
      targetTaskId,
      validSessId,
    ]);
    expect(claimRes.rows[0]!.claim_daily_task_reward.coins).toBe(1250);
    expect(claimRes.rows[0]!.claim_daily_task_reward.awarded).toBe(250);
    expect(claimRes.rows[0]!.claim_daily_task_reward.alreadyClaimed).toBe(false);

    // Balance synchronized in user_coin_balances & profiles
    const syncedBal = await db.query<{ balance: number }>(
      `select balance from public.user_coin_balances where user_id = $1`,
      [newUserId]
    );
    expect(syncedBal.rows[0]?.balance).toBe(1250);

    // Same idempotency key replay returns cached claim without adding coins again
    const idempotentReplay = await db.query<{
      claim_daily_task_reward: { coins: number; alreadyClaimed: boolean };
    }>(`select public.claim_daily_task_reward($1, $2, 'idem-claim-valid-001', $3)`, [
      newUserId,
      targetTaskId,
      validSessId,
    ]);
    expect(idempotentReplay.rows[0]!.claim_daily_task_reward.alreadyClaimed).toBe(true);
    expect(idempotentReplay.rows[0]!.claim_daily_task_reward.coins).toBe(1250);

    // New idempotency key for same claimed task fails cleanly
    await expect(
      db.query(`select public.claim_daily_task_reward($1, $2, 'idem-claim-second-002', $3)`, [
        newUserId,
        targetTaskId,
        validSessId,
      ])
    ).rejects.toThrow(/TASK_ALREADY_CLAIMED/);

    // 4. Mutual DM Chat Streak Engine (via trigger on public.messages)
    await db.query(`insert into public.conversations (id, type) values ($1, 'dm')`, [convId]);
    await db.query(
      `insert into public.conversation_members (conversation_id, user_id) values ($1, $2), ($1, $3)`,
      [convId, newUserId, olderUserId]
    );

    // One-sided messaging -> streak stays 0
    await db.query(
      `insert into public.messages (conversation_id, sender_id, content) values ($1, $2, 'Hey there!')`,
      [convId, newUserId]
    );
    // System message & deleted message from peer -> ignored!
    await db.query(
      `insert into public.messages (conversation_id, sender_id, content, message_type)
       values ($1, $2, 'Joined call', 'system')`,
      [convId, olderUserId]
    );
    await db.query(
      `insert into public.messages (conversation_id, sender_id, content, deleted_at)
       values ($1, $2, 'deleted msg', now())`,
      [convId, olderUserId]
    );

    let streakState = await db.query<{ current_streak: number; status: string; is_purple: boolean }>(
      `select current_streak, status, is_purple from public.chat_streaks where conversation_id = $1`,
      [convId]
    );
    expect(streakState.rows[0]?.current_streak).toBe(0);
    expect(streakState.rows[0]?.status).toBe('pending_today');

    // Genuine peer message same day -> mutual streak increments to 1!
    await db.query(
      `insert into public.messages (conversation_id, sender_id, content) values ($1, $2, 'Hello back!')`,
      [convId, olderUserId]
    );
    streakState = await db.query(
      `select current_streak, status, is_purple from public.chat_streaks where conversation_id = $1`,
      [convId]
    );
    expect(streakState.rows[0]?.current_streak).toBe(1);
    expect(streakState.rows[0]?.status).toBe('active');
    expect(streakState.rows[0]?.is_purple).toBe(false);

    // Extra messages on same day do NOT duplicate increment
    await db.query(
      `insert into public.messages (conversation_id, sender_id, content) values ($1, $2, 'Another msg today')`,
      [convId, newUserId]
    );
    streakState = await db.query(
      `select current_streak from public.chat_streaks where conversation_id = $1`,
      [convId]
    );
    expect(streakState.rows[0]?.current_streak).toBe(1);

    // Simulate Day 99 ending yesterday -> mutual messages today trigger Day 100 Purple Streak!
    await db.query(
      `delete from public.chat_streak_daily_activity where conversation_id = $1 and activity_date = (now() at time zone 'Asia/Karachi')::date`,
      [convId]
    );
    await db.query(
      `update public.chat_streaks
       set current_streak = 99,
           best_streak = 99,
           last_qualified_date = ((now() at time zone 'Asia/Karachi')::date - 1),
           is_purple = false
       where conversation_id = $1`,
      [convId]
    );
    await db.query(
      `insert into public.messages (conversation_id, sender_id, content) values ($1, $2, 'Day 100 part 1')`,
      [convId, newUserId]
    );
    await db.query(
      `insert into public.messages (conversation_id, sender_id, content) values ($1, $2, 'Day 100 part 2!')`,
      [convId, olderUserId]
    );

    streakState = await db.query(
      `select current_streak, status, is_purple from public.chat_streaks where conversation_id = $1`,
      [convId]
    );
    expect(streakState.rows[0]?.current_streak).toBe(100);
    expect(streakState.rows[0]?.is_purple).toBe(true);

    // Simulate missed day (last qualified = 3 days ago) -> one message resets streak to 0 cleanly
    await db.query(
      `delete from public.chat_streak_daily_activity where conversation_id = $1 and activity_date = (now() at time zone 'Asia/Karachi')::date`,
      [convId]
    );
    await db.query(
      `update public.chat_streaks
       set last_qualified_date = ((now() at time zone 'Asia/Karachi')::date - 3)
       where conversation_id = $1`,
      [convId]
    );
    await db.query(
      `insert into public.messages (conversation_id, sender_id, content) values ($1, $2, 'After missing a day')`,
      [convId, newUserId]
    );
    streakState = await db.query(
      `select current_streak, is_purple from public.chat_streaks where conversation_id = $1`,
      [convId]
    );
    expect(streakState.rows[0]?.current_streak).toBe(0);
    expect(streakState.rows[0]?.is_purple).toBe(false);
  }, 15_000);

  it('enforces platform guards, S2S HMAC signature verification, zero-PII leaderboard, and duplicate claim blocking in /api/coins/*', async () => {
    const todayKarachi = getKarachiDateString();
    const userA = 'aaaa0000-0000-4000-8000-000000000001';
    const userB = 'bbbb0000-0000-4000-8000-000000000002';

    const profileRows: Array<Record<string, any>> = [
      {
        id: userA,
        firebase_uid: 'fb-user-a',
        email: 'secret-a@flickchat.gg',
        phone_number: '+923001112233',
        username: 'alpha_flick',
        display_name: 'Alpha',
        avatar_url: null,
        equipped_decoration_id: null,
        coins: 1200,
        created_at: new Date().toISOString(),
      },
      {
        id: userB,
        firebase_uid: 'fb-user-b',
        email: 'secret-b@flickchat.gg',
        phone_number: '+923009998877',
        username: 'bravo_flick',
        display_name: 'Bravo',
        avatar_url: null,
        equipped_decoration_id: null,
        coins: 3400,
        created_at: new Date(Date.now() - 86_400_000 * 3).toISOString(),
      },
    ];
    const dailyTasksRows: Array<Record<string, any>> = [];
    const adSessionRows: Array<Record<string, any>> = [];
    const txRows: Array<Record<string, any>> = [];
    const completionRows: Array<Record<string, any>> = [];
    const streakRows: Array<Record<string, any>> = [
      {
        id: 'streak-1',
        conversation_id: 'dm-conv-1',
        user_a_id: userA,
        user_b_id: userB,
        current_streak: 5,
        best_streak: 10,
        last_qualified_date: '2020-01-01', // missed day -> should roll over to 0 on read
        streak_started_date: '2020-01-01',
        is_purple: false,
        status: 'active',
        updated_at: new Date().toISOString(),
      },
    ];

    const fakeSupabase: any = {
      rpc: async () => ({ data: null, error: { code: '42883', message: 'no rpc in mock' } }),
      from: (table: string) => {
        const store =
          table === 'profiles'
            ? profileRows
            : table === 'daily_tasks'
            ? dailyTasksRows
            : table === 'rewarded_ad_sessions'
            ? adSessionRows
            : table === 'coin_transactions'
            ? txRows
            : table === 'daily_task_completions'
            ? completionRows
            : table === 'chat_streaks'
            ? streakRows
            : table === 'conversations'
            ? [{ id: 'dm-conv-1', type: 'dm' }]
            : table === 'conversation_members'
            ? [
                { conversation_id: 'dm-conv-1', user_id: userA },
                { conversation_id: 'dm-conv-1', user_id: userB },
              ]
            : [];

        const state: { filters: Array<(r: Record<string, any>) => boolean>; selectCols?: string; orderCol?: string; asc?: boolean; limitN?: number } = {
          filters: [],
        };

        const runRows = () => {
          let rows = store.filter((r) => state.filters.every((f) => f(r)));
          if (state.orderCol) {
            rows = [...rows].sort((a, b) => {
              const av = a[state.orderCol!];
              const bv = b[state.orderCol!];
              if (av === bv) return 0;
              return state.asc ? (av > bv ? 1 : -1) : av < bv ? 1 : -1;
            });
          }
          if (state.limitN) rows = rows.slice(0, state.limitN);
          return rows;
        };

        const builder: any = {
          select: (cols?: string) => {
            state.selectCols = cols;
            return builder;
          },
          eq: (col: string, val: unknown) => {
            state.filters.push((r) => r[col] === val);
            return builder;
          },
          neq: (col: string, val: unknown) => {
            state.filters.push((r) => r[col] !== val);
            return builder;
          },
          lt: (col: string, val: unknown) => {
            state.filters.push((r) => (r[col] as string | number) < (val as string | number));
            return builder;
          },
          in: (col: string, vals: unknown[]) => {
            state.filters.push((r) => vals.includes(r[col]));
            return builder;
          },
          gt: (col: string, val: unknown) => {
            state.filters.push((r) => (r[col] as string | number) > (val as string | number));
            return builder;
          },
          or: () => builder,
          order: (col: string, opts?: { ascending?: boolean }) => {
            state.orderCol = col;
            state.asc = opts?.ascending !== false;
            return builder;
          },
          limit: (n: number) => {
            state.limitN = n;
            return builder;
          },
          maybeSingle: async () => ({ data: runRows()[0] ?? null, error: null }),
          single: async () => ({ data: runRows()[0] ?? null, error: null }),
          insert: (payload: Record<string, any> | Array<Record<string, any>>) => {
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
          upsert: async (payload: Array<Record<string, any>>) => {
            for (const p of payload) {
              if (
                table === 'daily_tasks' &&
                store.some(
                  (e) =>
                    e.user_id === p.user_id &&
                    e.task_date === p.task_date &&
                    e.task_index === p.task_index
                )
              ) {
                continue;
              }
              store.push({ id: p.id || crypto.randomUUID(), ...p });
            }
            return { data: payload, error: null };
          },
          update: (patch: Record<string, any>) => {
            const updFilters: Array<(r: Record<string, any>) => boolean> = [];
            const updBuilder: any = {
              eq: (col: string, val: unknown) => {
                updFilters.push((r) => r[col] === val);
                return updBuilder;
              },
              lt: (col: string, val: unknown) => {
                updFilters.push((r) => (r[col] as string | number) < (val as string | number));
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
              then: (resolve: (val: { error: null }) => void) => {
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
          then: (resolve: (val: { data: any[]; count: number; error: null }) => void) => {
            const rows = runRows();
            resolve({ data: rows, count: rows.length, error: null });
          },
        };
        return builder;
      },
    };

    const prevS2sSecret = process.env.UNITY_ADS_S2S_SECRET;
    process.env.UNITY_ADS_S2S_SECRET = 'test_unity_s2s_secret_123';

    const app = express();
    app.use(express.json());
    app.use(
      '/api/coins',
      createCoinsRouter({
        authMiddleware: (req: CoinsAuthenticatedRequest, _res, next) => {
          req.firebaseUser = {
            uid: 'fb-user-a',
            email: 'secret-a@flickchat.gg',
            emailVerified: true,
            name: 'Alpha',
            picture: null,
          };
          next();
        },
        resolveSupabaseAdmin: () => fakeSupabase,
      })
    );

    const server = await new Promise<import('node:http').Server>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });

    try {
      const addr = server.address() as { port: number };
      const baseUrl = `http://127.0.0.1:${addr.port}/api/coins`;

      // 1. Center returns 20 tasks for new day-1 user
      const centerRes = await fetch(`${baseUrl}/center`);
      const centerJson = (await centerRes.json()) as CoinCenterStatePayload;
      expect(centerRes.status).toBe(200);
      expect(centerJson.tasks).toHaveLength(20);
      expect(centerJson.balance).toBe(1200);
      expect(centerJson.karachiDate).toBe(todayKarachi);
      expect(centerJson.unityAds.androidGameId).toBe('800554800');
      expect(centerJson.unityAds.rewardedPlacementId).toBe('BP_Rewarded_Android');
      expect(centerJson.unityAds.supportsPause).toBe(false);

      // 2. Leaderboard exposes zero private PII
      const lbRes = await fetch(`${baseUrl}/leaderboard`);
      const lbText = await lbRes.text();
      expect(lbRes.status).toBe(200);
      expect(lbText).not.toContain('secret-a@flickchat.gg');
      expect(lbText).not.toContain('+923001112233');
      expect(lbText).not.toContain('fb-user-a');
      expect(lbText).toContain('alpha_flick');
      expect(lbText).toContain('bravo_flick');

      // 3. Rejects web simulation attempts
      const webSess = await fetch(`${baseUrl}/ads/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId: centerJson.tasks[0]!.id, platform: 'web' }),
      });
      expect(webSess.status).toBe(422);

      // 4. Start valid Android rewarded session & test S2S HMAC single-credit webhook
      const sessRes = await fetch(`${baseUrl}/ads/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId: centerJson.tasks[0]!.id, platform: 'android' }),
      });
      const sessJson = (await sessRes.json()) as {
        sessionId: string;
        sessionToken: string;
      };
      expect(sessRes.status).toBe(201);

      // Forged S2S callback rejected with 403
      const badS2s = await fetch(
        `${baseUrl}/ads/unity-callback?oid=order1&sid=${sessJson.sessionId}&hmac=deadbeefdeadbeefdeadbeefdeadbeef`
      );
      expect(badS2s.status).toBe(403);
      expect(await badS2s.text()).not.toBe('1');

      // Authentic Unity HMAC-MD5 callback accepted, credits 250 Coins, and returns "1"
      const paramStr = `oid=order1,sid=${sessJson.sessionId}`;
      const validHmac = crypto
        .createHmac('md5', 'test_unity_s2s_secret_123')
        .update(paramStr, 'utf8')
        .digest('hex');
      const goodS2s = await fetch(
        `${baseUrl}/ads/unity-callback?oid=order1&sid=${sessJson.sessionId}&hmac=${validHmac}`
      );
      expect(goodS2s.status).toBe(200);
      expect(await goodS2s.text()).toBe('1');

      // Duplicate oid callback is rejected cleanly (never credits twice)
      const dupOidRes = await fetch(
        `${baseUrl}/ads/unity-callback?oid=order1&sid=${sessJson.sessionId}&hmac=${validHmac}`
      );
      expect(dupOidRes.status).toBe(409);

      // Subsequent manual claim on same S2S-credited task is blocked (single credit guarantee)
      const postS2sClaim = await fetch(`${baseUrl}/tasks/${centerJson.tasks[0]!.id}/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: sessJson.sessionId,
          idempotencyKey: 'claim-http-key-s2s-001',
        }),
      });
      expect(postS2sClaim.status).toBe(409);

      // 5. Existing non-S2S rewarded ad flow preserved on task #2 (complete -> claim once -> reject duplicate)
      const sess2Res = await fetch(`${baseUrl}/ads/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId: centerJson.tasks[1]!.id, platform: 'android' }),
      });
      const sess2Json = (await sess2Res.json()) as { sessionId: string; sessionToken: string };
      expect(sess2Res.status).toBe(201);

      const complete2Res = await fetch(`${baseUrl}/ads/session/${sess2Json.sessionId}/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionToken: sess2Json.sessionToken,
          completionState: 'COMPLETED',
          placementId: 'BP_Rewarded_Android',
        }),
      });
      expect(complete2Res.status).toBe(200);

      const claimRes = await fetch(`${baseUrl}/tasks/${centerJson.tasks[1]!.id}/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: sess2Json.sessionId,
          idempotencyKey: 'claim-http-key-001',
        }),
      });
      const claimData = (await claimRes.json()) as { coins: number; awarded: number };
      expect(claimRes.status).toBe(200);
      expect(claimData.awarded).toBe(250);
      expect(claimData.coins).toBe(1700);

      // Duplicate claim rejected
      const dupClaim = await fetch(`${baseUrl}/tasks/${centerJson.tasks[1]!.id}/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: sess2Json.sessionId,
          idempotencyKey: 'claim-http-key-002',
        }),
      });
      expect(dupClaim.status).toBe(409);

      // Streak missed day resets to 0 on read
      const streakRes = await fetch(`${baseUrl}/streaks/dm-conv-1`);
      const streakData = (await streakRes.json()) as ChatStreakState;
      expect(streakData.currentStreak).toBe(0);
      expect(streakData.status).toBe('broken');
    } finally {
      if (prevS2sSecret === undefined) delete process.env.UNITY_ADS_S2S_SECRET;
      else process.env.UNITY_ADS_S2S_SECRET = prevS2sSecret;
      server.close();
    }
  });

  it('renders CoinCenterView, CoinLeaderboardView, and orange/purple StreakFlameBadge & ChatStreakModal cleanly', () => {
    const mockCenterState: CoinCenterStatePayload = {
      balance: 2750,
      karachiDate: '2026-12-24',
      nextResetAt: '2026-12-25T00:00:00+05:00',
      isAccountCreationDay: true,
      dailyQuota: 20,
      tasks: [
        {
          id: 't1',
          user_id: 'u1',
          task_date: '2026-12-24',
          task_index: 1,
          task_type: 'rewarded_video',
          title: 'Daily Video Challenge #1',
          description: 'Watch a verified Unity rewarded video to unlock 250 Coins.',
          reward_coins: 250,
          provider: 'unity_ads',
          placement_id: 'BP_Rewarded_Android',
          status: 'pending',
          expires_at: '2026-12-25T00:00:00+05:00',
          completed_at: null,
          claimed_at: null,
          ad_session_id: null,
          created_at: '2026-12-24T00:00:00Z',
          updated_at: '2026-12-24T00:00:00Z',
        },
        {
          id: 't2',
          user_id: 'u1',
          task_date: '2026-12-24',
          task_index: 2,
          task_type: 'rewarded_video',
          title: 'Daily Video Challenge #2',
          description: 'Verified completion waiting for claim.',
          reward_coins: 250,
          provider: 'unity_ads',
          placement_id: 'BP_Rewarded_Android',
          status: 'completed',
          expires_at: '2026-12-25T00:00:00+05:00',
          completed_at: '2026-12-24T02:00:00Z',
          claimed_at: null,
          ad_session_id: 's2',
          created_at: '2026-12-24T00:00:00Z',
          updated_at: '2026-12-24T02:00:00Z',
        },
      ],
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

    const centerHtml = renderToStaticMarkup(
      React.createElement(CoinCenterView, {
        currentBalance: 2750,
        reducedMotion: true,
        initialState: mockCenterState,
        onBalanceUpdated: () => {},
        onClose: () => {},
      })
    );
    expect(centerHtml).toContain('Coin Center');
    expect(centerHtml).toContain('2750');
    expect(centerHtml).toContain('Play Now');
    expect(centerHtml).toContain('Claim Now');
    expect(centerHtml).toContain('Open Coin Leaderboard');

    const lbHtml = renderToStaticMarkup(
      React.createElement(CoinLeaderboardView, {
        data: {
          entries: [
            {
              rank: 1,
              userId: 'u1',
              username: 'flickblaze',
              displayName: 'FlickBlaze',
              avatarUrl: null,
              equippedDecorationId: null,
              coins: 12000,
              isCurrentUser: true,
            },
          ],
          myPosition: {
            rank: 1,
            userId: 'u1',
            username: 'flickblaze',
            displayName: 'FlickBlaze',
            avatarUrl: null,
            equippedDecorationId: null,
            coins: 12000,
            isCurrentUser: true,
          },
          totalRanked: 1,
          updatedAt: '2026-12-24T00:00:00Z',
        },
        loading: false,
        error: null,
        onBack: () => {},
        onRetry: () => {},
      })
    );
    expect(lbHtml).toContain('Coin Leaderboard');
    expect(lbHtml).toContain('@flickblaze');
    expect(lbHtml).toContain('#1');

    const purpleStreak: ChatStreakState = {
      conversationId: 'c1',
      currentStreak: 100,
      bestStreak: 100,
      lastQualifiedDate: '2026-12-24',
      streakStartedDate: '2026-09-16',
      isPurple: true,
      status: 'active',
      todayDate: '2026-12-24',
      iSentToday: true,
      peerSentToday: true,
      qualifiedToday: true,
      historyDays: [{ date: '2026-12-24', iSent: true, peerSent: true, qualified: true, streakAfterDay: 100 }],
      updatedAt: '2026-12-24T00:00:00Z',
    };

    const badgeHtml = renderToStaticMarkup(
      React.createElement(StreakFlameBadge, { streak: purpleStreak, reducedMotion: true })
    );
    expect(badgeHtml).toContain('text-purple-400');
    expect(badgeHtml).toContain('100');

    const modalHtml = renderToStaticMarkup(
      React.createElement(ChatStreakModal, {
        open: true,
        peerName: 'Kai',
        streak: purpleStreak,
        reducedMotion: true,
        onClose: () => {},
      })
    );
    expect(modalHtml).toContain('100-Day Purple Streak Unlocked');
    expect(modalHtml).toContain('Mutual streak secured for today!');

    // Verify Capacitor Android Unity Ads integration files statically
    const unityJava = fs.readFileSync(
      path.join(process.cwd(), 'android/app/src/main/java/com/flickchat/app/UnityAdsPlugin.java'),
      'utf8'
    );
    const mainActivity = fs.readFileSync(
      path.join(process.cwd(), 'android/app/src/main/java/com/flickchat/app/MainActivity.java'),
      'utf8'
    );
    const appGradle = fs.readFileSync(
      path.join(process.cwd(), 'android/app/build.gradle'),
      'utf8'
    );
    const manifestXml = fs.readFileSync(
      path.join(process.cwd(), 'android/app/src/main/AndroidManifest.xml'),
      'utf8'
    );
    const debugWorkflow = fs.readFileSync(
      path.join(process.cwd(), '.github/workflows/android-debug.yml'),
      'utf8'
    );
    const releaseWorkflow = fs.readFileSync(
      path.join(process.cwd(), '.github/workflows/android-release.yml'),
      'utf8'
    );
    const migration032Sql = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/032_coins_tasks_streaks.sql'),
      'utf8'
    );

    expect(unityJava).toContain('800554800');
    expect(unityJava).toContain('BP_Rewarded_Android');
    expect(unityJava).toContain('IUnityAdsShowListener');
    expect(mainActivity).toContain('UnityAdsPlugin.class');
    expect(appGradle).toContain('com.unity3d.ads:unity-ads');
    expect(appGradle).toContain('applicationId "com.flickchat.app"');
    expect(manifestXml).toContain('android.permission.ACCESS_NETWORK_STATE');

    // CI workflows must configure JDK 21 + Android SDK, output Flick-chat.apk, verify com.flickchat.app, and omit secrets
    for (const wf of [debugWorkflow, releaseWorkflow]) {
      expect(wf).toContain("java-version: '21'");
      expect(wf).toContain('platforms;android-37');
      expect(wf).toContain('ANDROID_BUILD_TOOLS_DIR');
      expect(wf).toContain('Flick-chat.apk');
      expect(wf.includes("package: name='com.flickchat.app'") || wf.includes("package: name='com.***.app'")).toBe(true);
      expect(wf).not.toContain('UNITY_ADS_S2S_SECRET');
      expect(wf).not.toContain('COINS_SESSION_HMAC_SECRET');
      expect(wf).not.toContain('SUPABASE_SERVICE_ROLE_KEY');
    }
    expect(debugWorkflow).toContain('assembleDebug');

    // Migration 032 must be standalone-safe and restrict SECURITY DEFINER RPC execution
    expect(migration032Sql).toContain('add column if not exists coins');
    expect(migration032Sql).toContain(
      'revoke execute on function public.claim_daily_task_reward(uuid, uuid, text, uuid) from public, authenticated'
    );
    expect(migration032Sql).toContain(
      'revoke execute on function public.claim_daily_task_reward(uuid, uuid, text, uuid) from anon'
    );
    expect(migration032Sql).toContain('IDEMPOTENCY_KEY_CONFLICT');
  });
});
