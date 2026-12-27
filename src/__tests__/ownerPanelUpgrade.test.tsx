import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  createOwnerRouter,
  type OwnerAuthenticatedRequest,
  type OwnerVerifiedUser,
} from '../../server/ownerRouter';
import {
  OwnerCurrencyGrantSection,
  OwnerShardPlansSection,
  OwnerTransactionsSection,
} from '../components/OwnerPanel/OwnerEconomySections';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const MOD_ID = '33333333-3333-4333-8333-333333333333';
const OWNER_ID = '44444444-4444-4444-8444-444444444444';
const REPORT_ID = '55555555-5555-4555-8555-555555555555';
const PLAN_ROLE_ID = '66666666-6666-4666-8666-666666666666';

interface QueryLogEntry {
  table: string;
  op: string;
  selectCols?: string;
  orderCols?: string[];
  eqFilters: Array<[string, unknown]>;
}

function makeInMemorySupabase() {
  const queryLog: QueryLogEntry[] = [];
  const usedIdempotency = new Map<string, any>();

  const tables: Record<string, Array<Record<string, any>>> = {
    profiles: [
      {
        id: USER_A,
        firebase_uid: 'fb-user-a',
        username: 'alpha',
        display_name: 'Alpha Player',
        email: 'alpha@example.com',
        coins: 100,
        shards: 20,
        status: 'online',
        app_role: 'user',
        account_status: 'active',
        password_hash: 'NEVER_EXPOSE_HASH',
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
        last_seen_at: '2026-01-10T00:00:00.000Z',
      },
      {
        id: USER_B,
        firebase_uid: 'fb-user-b',
        username: 'bravo',
        display_name: 'Bravo Player',
        email: 'bravo@example.com',
        coins: 250,
        shards: 0,
        status: 'offline',
        app_role: 'user',
        account_status: 'suspended',
        created_at: '2026-01-02T00:00:00.000Z',
        updated_at: '2026-01-02T00:00:00.000Z',
        last_seen_at: '2026-01-09T00:00:00.000Z',
      },
      {
        id: MOD_ID,
        firebase_uid: 'fb-mod',
        username: 'moduser',
        display_name: 'Moderator',
        email: 'mod@example.com',
        coins: 50,
        shards: 5,
        status: 'online',
        app_role: 'user',
        account_status: 'active',
        created_at: '2026-01-03T00:00:00.000Z',
        updated_at: '2026-01-03T00:00:00.000Z',
      },
      {
        id: OWNER_ID,
        firebase_uid: 'fb-owner',
        username: 'flickowner',
        display_name: 'FLICK Owner',
        email: 'flickblaze7@gmail.com',
        coins: 9999,
        shards: 500,
        status: 'online',
        app_role: 'admin',
        account_status: 'active',
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
    ],
    conversations: [
      {
        id: '77777777-7777-4777-8777-777777777777',
        type: 'group',
        name: 'Elite Squad',
        description: 'Squad chat',
        icon_url: 'https://cdn.example.com/icon.png',
        is_public: true,
        created_by: USER_A,
        created_at: '2026-01-05T00:00:00.000Z',
        updated_at: '2026-01-05T00:00:00.000Z',
      },
    ],
    user_subscriptions: [
      {
        id: '88888888-8888-4888-8888-888888888888',
        user_id: USER_A,
        plan_id: 'shards_monthly',
        tier: 'shards',
        status: 'active',
        started_at: '2026-01-01T00:00:00.000Z',
        expires_at: '2026-02-01T00:00:00.000Z',
        updated_at: '2026-01-05T00:00:00.000Z',
      },
    ],
    reports: [
      {
        id: REPORT_ID,
        reporter_id: USER_B,
        target_user_id: USER_A,
        target_message_id: null,
        reason: 'Spam check',
        status: 'open',
        created_at: '2026-01-06T00:00:00.000Z',
      },
    ],
    support_requests: [
      {
        id: '99999999-9999-4999-8999-999999999999',
        user_id: USER_A,
        category: 'account',
        subject: 'Help needed',
        status: 'open',
        created_at: '2026-01-06T01:00:00.000Z',
      },
    ],
    admin_role_assignments: [
      {
        id: 'assign-1',
        user_id: MOD_ID,
        role_id: PLAN_ROLE_ID,
        admin_roles: {
          id: PLAN_ROLE_ID,
          name: 'Moderator',
          slug: 'moderator',
          is_protected: false,
          permissions: { 'users.view': true, 'economy.view': true, 'reports.view': true },
        },
      },
    ],
    admin_panels: [],
    admin_audit_logs: [],
    user_moderation_events: [],
    notifications: [],
    messages: [{ id: 'm1', sender_id: USER_A }, { id: 'm2', sender_id: USER_A }],
    conversation_members: [{ conversation_id: 'c1', user_id: USER_A }],
    coin_transactions: [],
    shard_transactions: [],
    shard_reward_plans: [],
  };

  function makeChain(table: string) {
    const entry: QueryLogEntry = { table, op: 'select', eqFilters: [], orderCols: [] };
    queryLog.push(entry);
    let op: 'select' | 'insert' | 'update' | 'delete' = 'select';
    let payload: any = null;
    let isHeadCount = false;
    let rangeBounds: [number, number] | null = null;
    let limitCount: number | null = null;
    const predicates: Array<(row: Record<string, any>) => boolean> = [];
    const orders: Array<{ col: string; asc: boolean }> = [];

    function execute() {
      const list = tables[table] ?? [];

      // Validate strict known column mismatches from the real schema bugs
      if (table === 'conversations' && entry.selectCols?.includes('avatar_url')) {
        return { data: null, count: null, error: { code: '42703', message: 'column conversations.avatar_url does not exist' } };
      }
      if (table === 'user_subscriptions' && (entry.selectCols?.includes('created_at') || entry.orderCols?.includes('created_at'))) {
        return { data: null, count: null, error: { code: '42703', message: 'column user_subscriptions.created_at does not exist' } };
      }
      if (table === 'group_reports' || table === 'support_tickets') {
        return { data: null, count: null, error: { code: '42P01', message: `relation "public.${table}" does not exist` } };
      }

      if (op === 'insert') {
        const created = {
          id: payload.id ?? `${table.slice(0, 4)}-${Math.random().toString(16).slice(2, 10)}-4000-8000-000000000001`,
          created_at: payload.created_at ?? new Date().toISOString(),
          updated_at: payload.updated_at ?? new Date().toISOString(),
          ...payload,
        };
        if (table === 'shard_reward_plans') {
          created.id = crypto.randomUUID();
        }
        if (!tables[table]) tables[table] = [];
        tables[table].push(created);
        return { data: created, count: 1, error: null };
      }

      let matched = list.filter((row) => predicates.every((fn) => fn(row)));

      if (op === 'update') {
        const updated: Record<string, any>[] = [];
        for (const row of matched) {
          Object.assign(row, payload);
          updated.push({ ...row });
        }
        return { data: updated, count: updated.length, error: null };
      }

      if (op === 'delete') {
        tables[table] = list.filter((row) => !predicates.every((fn) => fn(row)));
        return { data: matched, count: matched.length, error: null };
      }

      if (orders.length > 0) {
        matched = [...matched].sort((a, b) => {
          for (const ord of orders) {
            const av = a[ord.col];
            const bv = b[ord.col];
            if (av === bv) continue;
            if (av === undefined || av === null) return 1;
            if (bv === undefined || bv === null) return -1;
            const cmp = av < bv ? -1 : 1;
            return ord.asc ? cmp : -cmp;
          }
          return 0;
        });
      }

      const totalCount = matched.length;
      if (isHeadCount) {
        return { data: null, count: totalCount, error: null };
      }
      if (rangeBounds) {
        matched = matched.slice(rangeBounds[0], rangeBounds[1] + 1);
      } else if (limitCount !== null) {
        matched = matched.slice(0, limitCount);
      }
      return { data: matched.map((r) => ({ ...r })), count: totalCount, error: null };
    }

    const chain: Record<string, any> = {
      select: (cols = '*', opts?: { head?: boolean }) => {
        entry.selectCols = cols;
        if (opts?.head) isHeadCount = true;
        return chain;
      },
      insert: (data: Record<string, any>) => {
        op = 'insert';
        entry.op = 'insert';
        payload = data;
        return chain;
      },
      update: (data: Record<string, any>) => {
        op = 'update';
        entry.op = 'update';
        payload = data;
        return chain;
      },
      delete: () => {
        op = 'delete';
        entry.op = 'delete';
        return chain;
      },
      eq: (col: string, val: unknown) => {
        entry.eqFilters.push([col, val]);
        predicates.push((row) => row[col] === val);
        return chain;
      },
      in: (col: string, vals: unknown[]) => {
        predicates.push((row) => vals.includes(row[col]));
        return chain;
      },
      gte: (col: string, val: string) => {
        predicates.push((row) => String(row[col] ?? '') >= val);
        return chain;
      },
      lte: (col: string, val: string) => {
        predicates.push((row) => String(row[col] ?? '') <= val);
        return chain;
      },
      or: (expr: string) => {
        const clauses = expr.split(',').map((c) => {
          const [col, opName, ...rest] = c.split('.');
          const term = rest.join('.').replace(/^%|%$/g, '').toLowerCase();
          return { col, opName, term };
        });
        predicates.push((row) =>
          clauses.some(({ col, term }) => String(row[col] ?? '').toLowerCase().includes(term))
        );
        return chain;
      },
      order: (col: string, opts?: { ascending?: boolean }) => {
        entry.orderCols?.push(col);
        orders.push({ col, asc: opts?.ascending !== false });
        return chain;
      },
      range: (from: number, to: number) => {
        rangeBounds = [from, to];
        return Promise.resolve(execute());
      },
      limit: (n: number) => {
        limitCount = n;
        return Promise.resolve(execute());
      },
      maybeSingle: () => {
        const res = execute();
        if (res.error) return Promise.resolve({ data: null, error: res.error });
        const row = Array.isArray(res.data) ? res.data[0] ?? null : res.data ?? null;
        return Promise.resolve({ data: row, error: null });
      },
      single: () => {
        const res = execute();
        if (res.error) return Promise.resolve({ data: null, error: res.error });
        const row = Array.isArray(res.data) ? res.data[0] ?? null : res.data ?? null;
        return Promise.resolve({ data: row, error: row ? null : { code: 'PGRST116', message: 'Row not found' } });
      },
      then: (resolve: (v: unknown) => unknown) => resolve(execute()),
    };
    return chain;
  }

  return {
    queryLog,
    tables,
    from: (table: string) => makeChain(table),
    rpc: async (fnName: string, args: Record<string, any>) => {
      const key = `${fnName}:${args.p_idempotency_key}`;
      if (usedIdempotency.has(key)) {
        return { data: { ...usedIdempotency.get(key), alreadyProcessed: true }, error: null };
      }
      const user = tables.profiles.find((p) => p.id === args.p_target_user_id);
      if (!user) return { data: null, error: { message: 'USER_NOT_FOUND' } };

      const isCoins = fnName === 'owner_adjust_user_coins';
      const field = isCoins ? 'coins' : 'shards';
      const before = Number(user[field] ?? 0);
      const after = before + Number(args.p_amount);
      if (after < 0) return { data: null, error: { message: 'NEGATIVE_BALANCE_NOT_ALLOWED' } };

      user[field] = after;
      const txId = crypto.randomUUID();
      const now = new Date().toISOString();

      if (isCoins) {
        tables.coin_transactions.push({
          id: txId,
          user_id: user.id,
          amount: args.p_amount,
          balance_before: before,
          balance_after: after,
          tx_type: 'admin_adjustment',
          source_type: 'owner_panel',
          source_id: args.p_admin_uid,
          metadata: { reason: args.p_reason, admin_user_id: args.p_admin_user_id, admin_uid: args.p_admin_uid, status: 'completed' },
          created_at: now,
        });
      } else {
        tables.shard_transactions.push({
          id: txId,
          user_id: user.id,
          amount: args.p_amount,
          balance_before: before,
          balance_after: after,
          tx_type: args.p_tx_type || 'admin_adjustment',
          source_type: args.p_source_type || 'owner_panel',
          plan_id: args.p_plan_id ?? null,
          reason: args.p_reason,
          admin_user_id: args.p_admin_user_id,
          admin_uid: args.p_admin_uid,
          status: 'completed',
          created_at: now,
        });
      }

      tables.admin_audit_logs.push({
        id: crypto.randomUUID(),
        actor_user_id: args.p_admin_user_id,
        actor_uid: args.p_admin_uid,
        action: isCoins ? 'economy.coins_adjusted' : args.p_plan_id ? 'economy.shard_plan_assigned' : 'economy.shards_adjusted',
        target_type: 'user',
        target_id: user.id,
        category: 'economy',
        details: { amount: args.p_amount, balance_before: before, balance_after: after, reason: args.p_reason },
        created_at: now,
      });

      const result = {
        alreadyProcessed: false,
        userId: user.id,
        amount: args.p_amount,
        balanceBefore: before,
        balanceAfter: after,
        transactionId: txId,
        status: 'completed',
        createdAt: now,
      };
      usedIdempotency.set(key, result);
      return { data: result, error: null };
    },
  };
}

function buildTestServer(db: ReturnType<typeof makeInMemorySupabase>, fbUser: OwnerVerifiedUser | null) {
  const app = express();
  app.use(express.json());
  const authMiddleware = (
    req: OwnerAuthenticatedRequest,
    res: express.Response,
    next: express.NextFunction
  ) => {
    if (!fbUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    req.firebaseUser = fbUser;
    next();
  };
  app.use(
    '/api/owner',
    createOwnerRouter({
      authMiddleware,
      resolveSupabaseAdmin: () => db as never,
      hasFirebaseAdminCredential: () => true,
      isVerifiedOwner: async (u) => u.email === 'flickblaze7@gmail.com' && u.emailVerified,
    })
  );
  return app;
}

describe('Advanced Owner Panel Upgrade & Schema Bug Fixes', () => {
  it('fixes conversations.icon_url, user_subscriptions.started_at/updated_at, reports, and support_requests queries', async () => {
    const db = makeInMemorySupabase();
    const app = buildTestServer(db, {
      uid: 'fb-owner',
      email: 'flickblaze7@gmail.com',
      emailVerified: true,
      name: 'Owner',
      picture: null,
    });
    const server = app.listen(0);
    try {
      const port = (server.address() as { port: number }).port;

      const groupsRes = await fetch(`http://127.0.0.1:${port}/api/owner/groups`);
      expect(groupsRes.status).toBe(200);
      const groupsJson = (await groupsRes.json()) as { groups: Array<Record<string, any>> };
      expect(groupsJson.groups).toHaveLength(1);
      expect(groupsJson.groups[0].icon_url).toBe('https://cdn.example.com/icon.png');

      const subsRes = await fetch(`http://127.0.0.1:${port}/api/owner/subscriptions`);
      expect(subsRes.status).toBe(200);
      const subsJson = (await subsRes.json()) as { subscriptions: Array<Record<string, any>>; available: boolean };
      expect(subsJson.available).toBe(true);
      expect(subsJson.subscriptions).toHaveLength(1);
      expect(subsJson.subscriptions[0].started_at).toBeTruthy();

      const reportsRes = await fetch(`http://127.0.0.1:${port}/api/owner/reports`);
      expect(reportsRes.status).toBe(200);
      const reportsJson = (await reportsRes.json()) as { groupReports: any[]; supportTickets: any[] };
      expect(reportsJson.groupReports).toHaveLength(1);
      expect(reportsJson.supportTickets).toHaveLength(1);

      const badStatus = await fetch(`http://127.0.0.1:${port}/api/owner/reports/${REPORT_ID}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'group', status: 'hacked_status' }),
      });
      expect(badStatus.status).toBe(400);

      const resolveOk = await fetch(`http://127.0.0.1:${port}/api/owner/reports/${REPORT_ID}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'group', status: 'resolved' }),
      });
      expect(resolveOk.status).toBe(200);
    } finally {
      server.close();
    }
  });

  it('blocks delegated moderators from all owner-only economy, shard plan, transaction, and email endpoints', async () => {
    const db = makeInMemorySupabase();
    const app = buildTestServer(db, {
      uid: 'fb-mod',
      email: 'mod@example.com',
      emailVerified: true,
      name: 'Moderator',
      picture: null,
    });
    const server = app.listen(0);
    try {
      const port = (server.address() as { port: number }).port;

      // Moderator can view users, but email & password_hash MUST NOT be returned
      const usersRes = await fetch(`http://127.0.0.1:${port}/api/owner/users`);
      expect(usersRes.status).toBe(200);
      const usersJson = (await usersRes.json()) as { users: Array<Record<string, any>> };
      expect(usersJson.users.length).toBeGreaterThan(0);
      for (const u of usersJson.users) {
        expect(u.email).toBeUndefined();
        expect(u.password_hash).toBeUndefined();
      }

      // Every owner-only route returns HTTP 403 even with spoofed headers
      const spoofHeaders = {
        'Content-Type': 'application/json',
        'x-owner-email': 'flickblaze7@gmail.com',
        'x-user-role': 'owner',
      };
      expect(
        (await fetch(`http://127.0.0.1:${port}/api/owner/economy/coins/grant`, {
          method: 'POST',
          headers: spoofHeaders,
          body: JSON.stringify({ userId: USER_A, amount: 500, idempotencyKey: 'mod_attempt_1234' }),
        })).status
      ).toBe(403);
      expect(
        (await fetch(`http://127.0.0.1:${port}/api/owner/economy/shards/grant`, {
          method: 'POST',
          headers: spoofHeaders,
          body: JSON.stringify({ userId: USER_A, amount: 100, idempotencyKey: 'mod_attempt_5678' }),
        })).status
      ).toBe(403);
      expect((await fetch(`http://127.0.0.1:${port}/api/owner/shard-plans`, { headers: spoofHeaders })).status).toBe(403);
      expect(
        (await fetch(`http://127.0.0.1:${port}/api/owner/shard-plans`, {
          method: 'POST',
          headers: spoofHeaders,
          body: JSON.stringify({ name: 'Sneaky', shards_amount: 100 }),
        })).status
      ).toBe(403);
      expect((await fetch(`http://127.0.0.1:${port}/api/owner/transactions`, { headers: spoofHeaders })).status).toBe(403);

      const accessRes = await fetch(`http://127.0.0.1:${port}/api/owner/access`);
      const accessJson = (await accessRes.json()) as { isOwner: boolean; permittedModules: string[] };
      expect(accessJson.isOwner).toBe(false);
      expect(accessJson.permittedModules).not.toContain('give_coins');
      expect(accessJson.permittedModules).not.toContain('give_shards');
      expect(accessJson.permittedModules).not.toContain('shard_plans');
      expect(accessJson.permittedModules).not.toContain('transactions');
    } finally {
      server.close();
    }
  });

  it('supports owner coin/shard grants to multiple users, duplicate prevention, shard plan CRUD/assign, ID lookup, and filtered transactions', async () => {
    const db = makeInMemorySupabase();
    const app = buildTestServer(db, {
      uid: 'fb-owner',
      email: 'flickblaze7@gmail.com',
      emailVerified: true,
      name: 'Owner',
      picture: null,
    });
    const server = app.listen(0);
    try {
      const port = (server.address() as { port: number }).port;
      const jsonHeaders = { 'Content-Type': 'application/json' };

      // 1. Give coins to multiple users + duplicate idempotency replay protection
      const cA1 = await fetch(`http://127.0.0.1:${port}/api/owner/economy/coins/grant`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({ userId: USER_A, amount: 500, reason: 'Winner bonus', idempotencyKey: 'coin_grant_alpha_01' }),
      });
      expect(cA1.status).toBe(201);
      expect((await cA1.json() as any).transaction.balanceAfter).toBe(600);

      const cADup = await fetch(`http://127.0.0.1:${port}/api/owner/economy/coins/grant`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({ userId: USER_A, amount: 500, reason: 'Winner bonus', idempotencyKey: 'coin_grant_alpha_01' }),
      });
      expect(cADup.status).toBe(200);
      const cADupJson = (await cADup.json()) as any;
      expect(cADupJson.replayed).toBe(true);
      expect(cADupJson.transaction.balanceAfter).toBe(600);

      const cB = await fetch(`http://127.0.0.1:${port}/api/owner/economy/coins/grant`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({ userId: USER_B, amount: 250, reason: 'Compensation', idempotencyKey: 'coin_grant_bravo_01' }),
      });
      expect(cB.status).toBe(201);
      expect((await cB.json() as any).transaction.balanceAfter).toBe(500);

      // Invalid negative amount rejected
      const negCoin = await fetch(`http://127.0.0.1:${port}/api/owner/economy/coins/grant`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({ userId: USER_A, amount: -50, idempotencyKey: 'coin_neg_reject_01' }),
      });
      expect(negCoin.status).toBe(400);

      // 2. Give shards to multiple users
      const sA = await fetch(`http://127.0.0.1:${port}/api/owner/economy/shards/grant`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({ userId: USER_A, amount: 80, reason: 'VIP reward', idempotencyKey: 'shard_grant_alpha_01' }),
      });
      expect(sA.status).toBe(201);
      expect((await sA.json() as any).transaction.balanceAfter).toBe(100);

      const sB = await fetch(`http://127.0.0.1:${port}/api/owner/economy/shards/grant`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({ userId: USER_B, amount: 45, reason: 'Event reward', idempotencyKey: 'shard_grant_bravo_01' }),
      });
      expect(sB.status).toBe(201);
      expect((await sB.json() as any).transaction.balanceAfter).toBe(45);

      // 3. Shard Plan CRUD + manual assign
      const createPlan = await fetch(`http://127.0.0.1:${port}/api/owner/shard-plans`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({
          name: 'Champion Pack',
          description: 'Season reward pack',
          shards_amount: 100,
          bonus_shards: 25,
          display_order: 1,
          is_active: true,
        }),
      });
      expect(createPlan.status).toBe(201);
      const planId = ((await createPlan.json()) as any).plan.id;

      const editPlan = await fetch(`http://127.0.0.1:${port}/api/owner/shard-plans/${planId}`, {
        method: 'PATCH',
        headers: jsonHeaders,
        body: JSON.stringify({ name: 'Champion Pack V2', bonus_shards: 50, is_active: false }),
      });
      expect(editPlan.status).toBe(200);
      expect(((await editPlan.json()) as any).plan.bonus_shards).toBe(50);

      const assignPlan = await fetch(`http://127.0.0.1:${port}/api/owner/shard-plans/${planId}/assign`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({ userId: USER_A, idempotencyKey: 'plan_assign_alpha_01' }),
      });
      expect(assignPlan.status).toBe(201);
      const assignJson = (await assignPlan.json()) as any;
      expect(assignJson.plan.totalShards).toBe(150);
      expect(assignJson.transaction.balanceAfter).toBe(250);

      const delPlan = await fetch(`http://127.0.0.1:${port}/api/owner/shard-plans/${planId}`, { method: 'DELETE' });
      expect(delPlan.status).toBe(200);

      // 4. Search user by exact internal ID & email (owner only)
      const byId = await fetch(`http://127.0.0.1:${port}/api/owner/users?q=${USER_A}`);
      expect(byId.status).toBe(200);
      const byIdJson = (await byId.json()) as any;
      expect(byIdJson.users).toHaveLength(1);
      expect(byIdJson.users[0].id).toBe(USER_A);
      expect(byIdJson.users[0].email).toBe('alpha@example.com');
      expect(byIdJson.users[0].password_hash).toBeUndefined();

      const byStatus = await fetch(`http://127.0.0.1:${port}/api/owner/users?status=suspended`);
      expect(((await byStatus.json()) as any).users.map((u: any) => u.id)).toEqual([USER_B]);

      const detailRes = await fetch(`http://127.0.0.1:${port}/api/owner/users/${USER_A}`);
      const detailJson = (await detailRes.json()) as any;
      expect(detailJson.user.coins).toBe(600);
      expect(detailJson.user.shards).toBe(250);
      expect(detailJson.transactions.length).toBe(3);
      expect(detailJson.activity.messageCount).toBe(2);

      // 5. Filtered transaction history
      const allTx = (await (await fetch(`http://127.0.0.1:${port}/api/owner/transactions`)).json()) as any;
      expect(allTx.total).toBe(5);

      const shardTx = (await (await fetch(`http://127.0.0.1:${port}/api/owner/transactions?type=shards`)).json()) as any;
      expect(shardTx.total).toBe(3);

      const userBTx = (await (await fetch(`http://127.0.0.1:${port}/api/owner/transactions?type=coins&user=${USER_B}`)).json()) as any;
      expect(userBTx.total).toBe(1);
      expect(userBTx.transactions[0].coinAmount).toBe(250);

      // 6. Audit logs captured all adjustments + plan changes
      expect(db.tables.admin_audit_logs.length).toBeGreaterThanOrEqual(7);
    } finally {
      server.close();
    }
  });

  it('executes migration 038 SQL cleanly in real PostgreSQL (PGlite) with atomic idempotent RPCs and negative-balance protection', async () => {
    const pg = new PGlite();
    try {
      await pg.exec(`
        create role anon;
        create role authenticated;
        create role service_role;
        create schema if not exists auth;
        create or replace function auth.uid() returns uuid language sql as $$ select null::uuid; $$;
        create or replace function auth.jwt() returns jsonb language sql as $$ select '{}'::jsonb; $$;

        create table public.profiles (
          id uuid primary key default gen_random_uuid(),
          firebase_uid text unique,
          username text,
          coins integer not null default 0 check (coins >= 0),
          shards integer not null default 0,
          updated_at timestamptz not null default now()
        );

        create table public.coin_transactions (
          id uuid primary key default gen_random_uuid(),
          user_id uuid not null references public.profiles(id) on delete cascade,
          amount integer not null check (amount <> 0),
          balance_before integer not null check (balance_before >= 0),
          balance_after integer not null check (balance_after >= 0),
          tx_type text not null,
          source_type text not null,
          source_id text,
          idempotency_key text not null unique,
          metadata jsonb not null default '{}'::jsonb,
          created_at timestamptz not null default now()
        );

        create table public.admin_audit_logs (
          id uuid primary key default gen_random_uuid(),
          actor_user_id uuid references public.profiles(id) on delete set null,
          actor_uid text not null,
          action text not null,
          target_type text not null,
          target_id text,
          category text not null default 'admin',
          details jsonb not null default '{}'::jsonb,
          request_id text,
          created_at timestamptz not null default now()
        );
      `);

      const sql = fs.readFileSync(
        path.join(process.cwd(), 'supabase/migrations/038_owner_economy_and_shard_plans.sql'),
        'utf8'
      );
      await pg.exec(sql);
      // Re-run to verify idempotency
      await pg.exec(sql);

      await pg.exec(`
        insert into public.profiles (id, firebase_uid, username, coins, shards)
        values ('${USER_A}', 'fb-a', 'alpha', 100, 10),
               ('${OWNER_ID}', 'fb-owner', 'owner', 0, 0);
      `);

      // Coin RPC + duplicate replay
      const r1 = await pg.query<{ res: any }>(`
        select public.owner_adjust_user_coins(
          '${USER_A}'::uuid, 250, 'Prize', '${OWNER_ID}'::uuid, 'fb-owner', 'pg_coin_key_1'
        ) as res;
      `);
      expect(r1.rows[0].res.alreadyProcessed).toBe(false);
      expect(r1.rows[0].res.balanceAfter).toBe(350);

      const rDup = await pg.query<{ res: any }>(`
        select public.owner_adjust_user_coins(
          '${USER_A}'::uuid, 250, 'Prize', '${OWNER_ID}'::uuid, 'fb-owner', 'pg_coin_key_1'
        ) as res;
      `);
      expect(rDup.rows[0].res.alreadyProcessed).toBe(true);
      expect(rDup.rows[0].res.balanceAfter).toBe(350);

      // Negative balance guard
      await expect(
        pg.query(`
          select public.owner_adjust_user_coins(
            '${USER_A}'::uuid, -9999, 'Invalid', '${OWNER_ID}'::uuid, 'fb-owner', 'pg_coin_key_neg'
          );
        `)
      ).rejects.toThrow(/NEGATIVE_BALANCE_NOT_ALLOWED/);

      // Shard plan + Shard RPC
      const planRes = await pg.query<{ id: string }>(`
        insert into public.shard_reward_plans (name, shards_amount, bonus_shards, display_order)
        values ('Founder Pack', 100, 50, 1)
        returning id;
      `);
      const planId = planRes.rows[0].id;

      const s1 = await pg.query<{ res: any }>(`
        select public.owner_adjust_user_shards(
          '${USER_A}'::uuid, 150, 'Assigned Founder Pack', '${OWNER_ID}'::uuid, 'fb-owner', 'pg_shard_key_1', 'plan_reward', '${planId}'::uuid, 'shard_plan'
        ) as res;
      `);
      expect(s1.rows[0].res.balanceBefore).toBe(10);
      expect(s1.rows[0].res.balanceAfter).toBe(160);

      const auditCount = await pg.query<{ c: string }>(`select count(*)::text as c from public.admin_audit_logs;`);
      expect(Number(auditCount.rows[0].c)).toBe(2);
    } finally {
      await pg.close();
    }
  });

  it('renders OwnerEconomySections components cleanly without duplicate key warnings', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const coinsHtml = renderToStaticMarkup(
        <OwnerCurrencyGrantSection
          currency="coins"
          onConfirmDialog={vi.fn()}
          onToast={vi.fn()}
          onMigration038Missing={vi.fn()}
        />
      );
      expect(coinsHtml).toContain('Give Coins');
      expect(coinsHtml).toContain('Idempotency Protection Key');

      const shardsHtml = renderToStaticMarkup(
        <OwnerCurrencyGrantSection
          currency="shards"
          onConfirmDialog={vi.fn()}
          onToast={vi.fn()}
          onMigration038Missing={vi.fn()}
        />
      );
      expect(shardsHtml).toContain('Give Shards');

      const plansHtml = renderToStaticMarkup(
        <OwnerShardPlansSection
          onConfirmDialog={vi.fn()}
          onToast={vi.fn()}
          onMigration038Missing={vi.fn()}
        />
      );
      expect(plansHtml).toContain('Shards Plans');

      const txHtml = renderToStaticMarkup(
        <OwnerTransactionsSection onMigration038Missing={vi.fn()} />
      );
      expect(txHtml).toContain('Transaction History');

      const dupWarnings = errSpy.mock.calls.filter((args) =>
        args.some((a) => String(a).includes('same key'))
      );
      expect(dupWarnings).toHaveLength(0);
    } finally {
      errSpy.mockRestore();
    }
  });
});
