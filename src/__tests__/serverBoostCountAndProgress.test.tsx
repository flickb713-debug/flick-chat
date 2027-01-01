import http from 'node:http';
import express from 'express';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { createGroupsRouter } from '../../server/groupsRouter';
import {
  ANNUAL_MONTHLY_BOOST_CREDITS,
  BOOST_ACQUIRE_COIN_COST,
  SHARDS_BONUS_BOOSTS,
  computeActiveBoostCountByServer,
  computeActiveBoostCountFromRows,
  computeServerBoostProgress,
  getBillingMonthKey,
  getNextBoostLevelInfo,
} from '../lib/serverBoostConfig';
import { ServerBoostsScreen } from '../components/ServerBoostsScreen';
import type { Conversation } from '../types/flick';

const USER_ID = '00000000-0000-4000-8000-000000000001';
const SERVER_A = '11111111-1111-4111-8111-111111111111';
const SERVER_B = '22222222-2222-4222-8222-222222222222';

interface TestServer {
  baseUrl: string;
  close: () => Promise<void>;
}

const activeServers: TestServer[] = [];

afterEach(async () => {
  while (activeServers.length > 0) {
    const s = activeServers.pop()!;
    await s.close();
  }
});

async function startRouter(router: express.Router): Promise<TestServer> {
  const app = express();
  app.use(express.json());
  app.use('/api/groups', router);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const handle: TestServer = {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
  activeServers.push(handle);
  return handle;
}

function createInMemorySupabase(seed: {
  profiles: Array<Record<string, any>>;
  conversations: Array<Record<string, any>>;
  conversation_members: Array<Record<string, any>>;
  community_boosts: Array<Record<string, any>>;
  user_boost_balances: Array<Record<string, any>>;
  user_subscriptions?: Array<Record<string, any>>;
  boost_transactions?: Array<Record<string, any>>;
  boost_credit_grants?: Array<Record<string, any>>;
  boost_level_activations?: Array<Record<string, any>>;
}) {
  const tables: Record<string, Array<Record<string, any>>> = {
    profiles: seed.profiles.map((r) => ({ ...r })),
    conversations: seed.conversations.map((r) => ({ ...r })),
    conversation_members: seed.conversation_members.map((r) => ({ ...r })),
    community_boosts: seed.community_boosts.map((r) => ({ ...r })),
    user_boost_balances: seed.user_boost_balances.map((r) => ({ ...r })),
    user_subscriptions: (seed.user_subscriptions ?? []).map((r) => ({ ...r })),
    boost_transactions: (seed.boost_transactions ?? []).map((r) => ({ ...r })),
    boost_credit_grants: (seed.boost_credit_grants ?? []).map((r) => ({ ...r })),
    boost_level_activations: (seed.boost_level_activations ?? []).map((r) => ({ ...r })),
    group_roles: [],
    group_bans: [],
    group_channels: [],
    group_categories: [],
    community_events: [],
    community_expressions: [],
    community_soundboard: [],
    group_invites: [],
    group_join_requests: [],
    reports: [],
    group_audit_logs: [],
    channel_permission_overrides: [],
    group_security_alerts: [],
    messages: [],
  };

  let idSeq = 100;
  const nextId = (prefix: string) =>
    `${prefix}-${String(++idSeq).padStart(12, '0')}`;

  function buildQuery(table: string) {
    let op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
    let payload: any = null;
    const filters: Array<(row: Record<string, any>) => boolean> = [];
    let orderKey: string | null = null;
    let orderAsc = true;
    let limitCount: number | null = null;
    let wantSingle = false;
    let wantMaybeSingle = false;
    let isHead = false;
    let onConflict: string | null = null;

    const run = async (): Promise<{ data: any; error: any; count?: number }> => {
      const rows = tables[table] ?? (tables[table] = []);

      if (op === 'insert') {
        const items = Array.isArray(payload) ? payload : [payload];
        const inserted: Array<Record<string, any>> = [];
        for (const item of items) {
          const rec = {
            id: item.id ?? nextId(table.slice(0, 8)),
            created_at: item.created_at ?? new Date().toISOString(),
            updated_at: item.updated_at ?? new Date().toISOString(),
            ...item,
          };
          if (table === 'boost_transactions' && rec.idempotency_key) {
            if (rows.some((r) => r.idempotency_key === rec.idempotency_key)) {
              return { data: null, error: { code: '23505', message: 'duplicate key value' } };
            }
          }
          if (table === 'boost_credit_grants' && rec.source_ref) {
            if (
              rows.some(
                (r) => r.user_id === rec.user_id && r.source_ref === rec.source_ref
              )
            ) {
              return { data: null, error: { code: '23505', message: 'duplicate key value' } };
            }
          }
          rows.push(rec);
          inserted.push({ ...rec });
        }
        const out = wantSingle || wantMaybeSingle ? inserted[0] ?? null : inserted;
        return { data: out, error: null };
      }

      if (op === 'upsert') {
        const items = Array.isArray(payload) ? payload : [payload];
        const keys = onConflict ? onConflict.split(',').map((k) => k.trim()) : ['id'];
        const outRows: Array<Record<string, any>> = [];
        for (const item of items) {
          const idx = rows.findIndex((r) => keys.every((k) => r[k] === item[k]));
          if (idx >= 0) {
            rows[idx] = { ...rows[idx], ...item };
            outRows.push({ ...rows[idx] });
          } else {
            const rec = {
              id: item.id ?? nextId(table.slice(0, 8)),
              created_at: item.created_at ?? new Date().toISOString(),
              updated_at: item.updated_at ?? new Date().toISOString(),
              ...item,
            };
            rows.push(rec);
            outRows.push({ ...rec });
          }
        }
        return {
          data: wantSingle || wantMaybeSingle ? outRows[0] ?? null : outRows,
          error: null,
        };
      }

      let matched = rows.filter((r) => filters.every((fn) => fn(r)));

      if (op === 'update') {
        const updated: Array<Record<string, any>> = [];
        for (const row of matched) {
          Object.assign(row, payload);
          updated.push({ ...row });
        }
        return {
          data: wantSingle || wantMaybeSingle ? updated[0] ?? null : updated,
          error: null,
        };
      }

      if (op === 'delete') {
        tables[table] = rows.filter((r) => !filters.every((fn) => fn(r)));
        return { data: matched, error: null };
      }

      if (orderKey) {
        const k = orderKey;
        matched = [...matched].sort((a, b) => {
          const av = a[k] ?? '';
          const bv = b[k] ?? '';
          if (av === bv) return 0;
          return (av > bv ? 1 : -1) * (orderAsc ? 1 : -1);
        });
      }
      if (isHead) {
        return { data: null, error: null, count: matched.length };
      }
      if (limitCount !== null) {
        matched = matched.slice(0, limitCount);
      }
      const cloned = matched.map((r) => ({ ...r }));
      if (wantSingle || wantMaybeSingle) {
        return { data: cloned[0] ?? null, error: null };
      }
      return { data: cloned, error: null, count: cloned.length };
    };

    const q: any = {
      select: (_cols?: string, opts?: { head?: boolean }) => {
        if (opts?.head) isHead = true;
        return q;
      },
      insert: (data: any) => {
        op = 'insert';
        payload = data;
        return q;
      },
      update: (data: any) => {
        op = 'update';
        payload = data;
        return q;
      },
      upsert: (data: any, opts?: { onConflict?: string }) => {
        op = 'upsert';
        payload = data;
        onConflict = opts?.onConflict ?? null;
        return q;
      },
      delete: () => {
        op = 'delete';
        return q;
      },
      eq: (col: string, val: any) => {
        filters.push((r) => r[col] === val);
        return q;
      },
      neq: (col: string, val: any) => {
        filters.push((r) => r[col] !== val);
        return q;
      },
      gt: (col: string, val: any) => {
        filters.push((r) => Number(r[col] ?? 0) > Number(val));
        return q;
      },
      gte: (col: string, val: any) => {
        filters.push((r) => String(r[col] ?? '') >= String(val));
        return q;
      },
      is: (col: string, val: any) => {
        filters.push((r) => (val === null ? r[col] == null : r[col] === val));
        return q;
      },
      in: (col: string, vals: any[]) => {
        const set = new Set(vals);
        filters.push((r) => set.has(r[col]));
        return q;
      },
      or: (expr: string) => {
        const parts = expr.split(',').map((p) => p.trim());
        filters.push((r) =>
          parts.some((p) => {
            const [col, cmp, val] = p.split('.');
            if (cmp === 'eq') return String(r[col] ?? '') === val;
            return false;
          })
        );
        return q;
      },
      order: (col: string, opts?: { ascending?: boolean }) => {
        orderKey = col;
        orderAsc = opts?.ascending !== false;
        return q;
      },
      limit: (n: number) => {
        limitCount = n;
        return q;
      },
      single: () => {
        wantSingle = true;
        return q;
      },
      maybeSingle: () => {
        wantMaybeSingle = true;
        return q;
      },
      then: (onFulfilled: any, onRejected: any) => run().then(onFulfilled, onRejected),
    };
    return q;
  }

  return {
    tables,
    from: (table: string) => buildQuery(table),
    // Simulate RPC missing so router executes real JS transactional fallback against tables
    rpc: async () => ({
      data: null,
      error: { message: 'function boost_allocate_to_server does not exist' },
    }),
  };
}

describe('Canonical Server Boost Count & Progress Calculation', () => {
  it('accurately computes active boost count, deduplicates duplicate IDs, ignores removed/expired/revoked, and never inflates 0', () => {
    const rows = [
      { id: 'b1', conversation_id: SERVER_A, status: 'active', quantity: 2 },
      { id: 'b1', conversation_id: SERVER_A, status: 'active', quantity: 2 }, // duplicate row ID
      { id: 'b2', conversation_id: SERVER_A, status: 'active', quantity: 1 },
      { id: 'b3', conversation_id: SERVER_A, status: 'removed', quantity: 5 },
      { id: 'b4', conversation_id: SERVER_A, status: 'expired', quantity: 3 },
      { id: 'b5', conversation_id: SERVER_A, status: 'revoked', quantity: 4 },
      { id: 'b6', conversation_id: SERVER_A, status: 'active', quantity: 0 }, // must NOT become 1
      { id: 'b7', conversation_id: SERVER_B, status: 'active', quantity: 1 },
      { id: 'b8', conversation_id: SERVER_B, status: null, quantity: null }, // legacy active row defaults to 1
    ];

    const serverARows = rows.filter((r) => r.conversation_id === SERVER_A);
    expect(computeActiveBoostCountFromRows(serverARows)).toBe(3);

    const byServer = computeActiveBoostCountByServer(rows);
    expect(byServer.get(SERVER_A)).toBe(3);
    expect(byServer.get(SERVER_B)).toBe(2);
  });

  it('computes exact progress percentages and remaining boosts for configured 2 / 5 / 7 thresholds', () => {
    expect(computeServerBoostProgress(0, 0)).toMatchObject({
      activeBoosts: 0,
      eligibleLevel: 0,
      activatedLevel: 0,
      nextLevel: 1,
      requiredForNext: 2,
      boostsNeeded: 2,
      progressPercent: 0,
    });

    expect(computeServerBoostProgress(1, 0)).toMatchObject({
      activeBoosts: 1,
      eligibleLevel: 0,
      nextLevel: 1,
      requiredForNext: 2,
      boostsNeeded: 1,
      progressPercent: 50,
    });

    // Exact prompt example: 3 active boosts, Level 2 requires 5 => 60%, remaining 2
    expect(computeServerBoostProgress(3, 1)).toMatchObject({
      activeBoosts: 3,
      eligibleLevel: 1,
      activatedLevel: 1,
      currentLevel: 1,
      nextLevel: 2,
      requiredForNext: 5,
      boostsNeeded: 2,
      progressPercent: 60,
      isMaxLevel: false,
    });

    // Cannot claim activated level higher than eligible level
    expect(computeServerBoostProgress(3, 3).activatedLevel).toBe(1);
    expect(computeServerBoostProgress(3, null).activatedLevel).toBe(0);

    expect(computeServerBoostProgress(5, 2)).toMatchObject({
      activeBoosts: 5,
      eligibleLevel: 2,
      nextLevel: 3,
      requiredForNext: 7,
      boostsNeeded: 2,
      progressPercent: 71,
      isMaxLevel: false,
    });

    expect(computeServerBoostProgress(7, 3)).toMatchObject({
      activeBoosts: 7,
      eligibleLevel: 3,
      activatedLevel: 3,
      nextLevel: null,
      requiredForNext: 7,
      boostsNeeded: 0,
      progressPercent: 100,
      isMaxLevel: true,
    });

    expect(getNextBoostLevelInfo(3).progressPercent).toBe(60);
    expect(BOOST_ACQUIRE_COIN_COST).toBe(10000);
    expect(SHARDS_BONUS_BOOSTS.shards).toBe(2);
    expect(ANNUAL_MONTHLY_BOOST_CREDITS).toBe(2);
  });
});

describe('Server Boost Backend Routes & State Synchronization', () => {
  it('supports plural /boosts/* routes, isolates multiple servers, heals stale counts on refresh, handles free & annual boosts, and clamps level on removal', async () => {
    const db = createInMemorySupabase({
      profiles: [
        {
          id: USER_ID,
          firebase_uid: 'fb-owner-1',
          username: 'booster',
          display_name: 'Booster User',
          coins: 25000,
          shards_tier: 'shards',
          shards_status: 'active',
        },
      ],
      conversations: [
        {
          id: SERVER_A,
          type: 'group',
          name: 'Alpha Server',
          created_by: USER_ID,
          // Deliberately stale values to verify backend self-healing from community_boosts
          boost_count: 99,
          boost_level: 3,
          activated_boost_level: 3,
        },
        {
          id: SERVER_B,
          type: 'group',
          name: 'Beta Server',
          created_by: USER_ID,
          // Deliberately stale + null activated_boost_level
          boost_count: 42,
          boost_level: 3,
          activated_boost_level: null,
        },
      ],
      conversation_members: [
        { conversation_id: SERVER_A, user_id: USER_ID, role: 'owner' },
        { conversation_id: SERVER_B, user_id: USER_ID, role: 'owner' },
      ],
      community_boosts: [
        {
          id: 'cb-old-removed',
          conversation_id: SERVER_A,
          user_id: USER_ID,
          quantity: 4,
          status: 'removed',
        },
      ],
      user_boost_balances: [
        {
          user_id: USER_ID,
          total_boosts: 6,
          spent_boosts: 0,
          lifetime_acquired: 6,
          shards_synced_tier: 'shards',
        },
      ],
      user_subscriptions: [
        {
          id: 'sub-annual-1',
          user_id: USER_ID,
          tier: 'shards',
          billing_cycle: 'yearly',
          status: 'active',
          started_at: new Date(Date.now() - 10 * 86_400_000).toISOString(),
          expires_at: new Date(Date.now() + 180 * 86_400_000).toISOString(),
        },
      ],
    });

    const router = createGroupsRouter({
      authMiddleware: (req, _res, next) => {
        req.firebaseUser = {
          uid: 'fb-owner-1',
          email: 'booster@flick.test',
          emailVerified: true,
          name: 'Booster User',
          picture: null,
        };
        next();
      },
      resolveSupabaseAdmin: () => db as any,
      isVerifiedPlatformAdmin: async () => false,
    });
    const srv = await startRouter(router);

    // 1. Refresh overview for Server A: must ignore stale 99 and removed row => 0 active boosts
    //    AND must NOT grant 24 upfront for annual subscription (grants only 2 monthly credits for current month!)
    const initialARes = await fetch(`${srv.baseUrl}/api/groups/${SERVER_A}/boosts`);
    expect(initialARes.status).toBe(200);
    const initialA = (await initialARes.json()) as any;
    expect(initialA.boostCount).toBe(0);
    expect(initialA.activatedLevel).toBe(0);
    expect(initialA.progress).toMatchObject({
      activeBoosts: 0,
      eligibleLevel: 0,
      activatedLevel: 0,
      nextLevel: 1,
      requiredForNext: 2,
      boostsNeeded: 2,
      progressPercent: 0,
    });
    expect(initialA.stats.annualSubscriptionActive).toBe(true);
    expect(initialA.stats.annualMonthlyBoosts).toBe(2);
    expect(initialA.stats.currentBillingMonth).toBe(getBillingMonthKey());

    // Self-healed conversations row on Server A
    const healedA = db.tables.conversations.find((c) => c.id === SERVER_A)!;
    expect(healedA.boost_count).toBe(0);
    expect(healedA.boost_level).toBe(0);
    expect(healedA.activated_boost_level).toBe(0);

    // 2. Allocate 3 boosts to Server A using plural route /boosts/allocate (matches flickApi.ts)
    const allocARes = await fetch(`${srv.baseUrl}/api/groups/${SERVER_A}/boosts/allocate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ quantity: 3, idempotencyKey: 'test-alloc-a-3' }),
    });
    expect(allocARes.status).toBe(201);
    const allocA = (await allocARes.json()) as any;
    expect(allocA.boostCount).toBe(3);
    expect(allocA.eligibleLevel).toBe(1);
    expect(allocA.progress).toMatchObject({
      activeBoosts: 3,
      nextLevel: 2,
      requiredForNext: 5,
      boostsNeeded: 2,
      progressPercent: 60,
    });

    // 3. Allocate 1 boost to Server B — verify servers are completely independent
    const allocBRes = await fetch(`${srv.baseUrl}/api/groups/${SERVER_B}/boosts/allocate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ quantity: 1, idempotencyKey: 'test-alloc-b-1' }),
    });
    expect(allocBRes.status).toBe(201);
    const allocB = (await allocBRes.json()) as any;
    expect(allocB.boostCount).toBe(1);
    expect(allocB.progress).toMatchObject({
      activeBoosts: 1,
      nextLevel: 1,
      requiredForNext: 2,
      boostsNeeded: 1,
      progressPercent: 50,
    });

    // 4. Eligible servers endpoint returns real independent counts (not stale 99 / 42)
    const eligRes = await fetch(`${srv.baseUrl}/api/groups/boosts/eligible-servers`);
    expect(eligRes.status).toBe(200);
    const elig = (await eligRes.json()) as any;
    const srvAElig = elig.servers.find((s: any) => s.id === SERVER_A);
    const srvBElig = elig.servers.find((s: any) => s.id === SERVER_B);
    expect(srvAElig.boost_count).toBe(3);
    expect(srvAElig.progress.progressPercent).toBe(60);
    expect(srvBElig.boost_count).toBe(1);
    expect(srvBElig.progress.progressPercent).toBe(50);

    // 5. Activate Level 1 on Server A via plural route /boosts/activate
    const actRes = await fetch(`${srv.baseUrl}/api/groups/${SERVER_A}/boosts/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ level: 1, idempotencyKey: 'test-act-a-1' }),
    });
    expect(actRes.status).toBe(200);
    const actData = (await actRes.json()) as any;
    expect(actData.activatedLevel).toBe(1);
    expect(actData.progress.progressPercent).toBe(60);

    // 6. Reallocate 1 boost from Server A -> Server B via plural route /boosts/reallocate
    const moveRes = await fetch(`${srv.baseUrl}/api/groups/${SERVER_B}/boosts/reallocate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceGroupId: SERVER_A, quantity: 1, idempotencyKey: 'test-move-1' }),
    });
    expect(moveRes.status).toBe(200);
    const moveData = (await moveRes.json()) as any;
    expect(moveData.boostCount).toBe(2); // Server B now 2 / 5 = 40%
    expect(moveData.progress.progressPercent).toBe(40);
    expect(moveData.sourceUpdate.serverBoostCount).toBe(2); // Server A now 2 / 5 = 40%

    // 7. Remove 1 boost from Server A via plural route /boosts/remove => drops to 1, clamps Level 1 -> 0!
    const rmRes = await fetch(`${srv.baseUrl}/api/groups/${SERVER_A}/boosts/remove`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ quantity: 1, idempotencyKey: 'test-rm-a-1' }),
    });
    expect(rmRes.status).toBe(200);
    const rmData = (await rmRes.json()) as any;
    expect(rmData.boostCount).toBe(1);
    expect(rmData.eligibleLevel).toBe(0);
    expect(rmData.activatedLevel).toBe(0);
    expect(rmData.progress).toMatchObject({
      activeBoosts: 1,
      nextLevel: 1,
      requiredForNext: 2,
      boostsNeeded: 1,
      progressPercent: 50,
    });

    // 8. Refresh workspace for Server B (which has null activated_boost_level) => stays 0, NOT eligible level 1!
    const wsBRes = await fetch(`${srv.baseUrl}/api/groups/${SERVER_B}/workspace`);
    const wsB = (await wsBRes.json()) as any;
    expect(wsBRes.status, JSON.stringify(wsB)).toBe(200);
    expect(wsB.group.boost_count).toBe(2);
    expect(wsB.group.boost_level).toBe(1);
    expect(wsB.group.activated_boost_level).toBe(0);
    expect(wsB.boostProgress.progressPercent).toBe(40);
  });
});

describe('ServerBoostsScreen Synchronized Rendering', () => {
  it('renders synchronized active boost count, exact percentage, remaining count, and total/available stats', () => {
    const group: Conversation = {
      id: SERVER_A,
      type: 'group',
      dm_pair_key: null,
      name: 'Alpha Server',
      description: 'Test community server',
      icon_url: null,
      banner_url: null,
      is_public: true,
      created_by: USER_ID,
      last_message: null,
      invite_code: null,
      require_approval: false,
      voice_room_enabled: false,
      announcements_only: false,
      boost_count: 3,
      boost_level: 1,
      activated_boost_level: 1,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const html = renderToStaticMarkup(
      <ServerBoostsScreen group={group} onBack={() => undefined} onClose={() => undefined} />
    );
    expect(html).toContain('3 / 5 Boosts (60%)');
    expect(html).toContain('Remaining: 2 Boosts for Level 2');
    expect(html).toContain('aria-valuenow="60"');
    expect(html).toContain('Active Boosts');
    expect(html).toContain('Total Boosts');
    expect(html).toContain('Available');
    expect(html).toContain('10,000 Coins');
    expect(html).toContain('2 Free Boosts');
    expect(html).toContain('2 / Month');
  });
});
