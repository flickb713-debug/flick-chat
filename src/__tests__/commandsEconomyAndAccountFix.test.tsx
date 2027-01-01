import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ALL_ECONOMY_COMMAND_NAMES,
  ECONOMY_COMMAND_REGISTRY,
  SLASH_COMMAND_NAMES,
  SLASH_COMMAND_REGISTRY,
  filterEconomyCommands,
  filterSlashCommands,
  parsePollSlashSyntax,
} from '../lib/commandRegistry';
import {
  DEFAULT_ACCOUNT_APP_NAME,
  hasSavedAccountForSlot,
  readActiveAccountAppName,
  readActiveAccountUid,
  setActiveAccountAppName,
  setActiveAccountUid,
} from '../lib/multiAccountAuth';
import { CommandAutocompletePopover } from '../components/commands/CommandAutocompletePopover';
import { CommandSettingsPanel } from '../components/groupSettings/CommandSettingsPanel';
import { EconomySettingsPanel } from '../components/groupSettings/EconomySettingsPanel';
import { mountCommandsAndEconomyRoutes } from '../../server/commandsEconomyRouter';

function makeMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (idx: number) => Array.from(store.keys())[idx] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };
}

function createMockSupabase(initial: Record<string, any[]> = {}) {
  const tables = new Map<string, any[]>();
  for (const [k, rows] of Object.entries(initial)) {
    tables.set(k, rows.map((r) => ({ ...r })));
  }
  let seq = 1;
  const getRows = (t: string) => {
    if (!tables.has(t)) tables.set(t, []);
    return tables.get(t)!;
  };

  function builder(table: string) {
    let op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
    let payload: any = null;
    let onConflictCols: string[] = [];
    const filters: Array<(row: any) => boolean> = [];
    let orderSpec: { col: string; asc: boolean } | null = null;
    let limitCount: number | null = null;
    let singleMode: 'none' | 'single' | 'maybeSingle' = 'none';

    const matches = (row: any) => filters.every((fn) => fn(row));

    const run = () => {
      const rows = getRows(table);
      if (op === 'insert') {
        const items = Array.isArray(payload) ? payload : [payload];
        const inserted: any[] = [];
        for (const item of items) {
          if (
            table === 'group_economy_transactions' &&
            item.idempotency_key &&
            rows.some(
              (r) =>
                r.conversation_id === item.conversation_id &&
                r.idempotency_key === item.idempotency_key
            )
          ) {
            return { data: null, error: { code: '23505', message: 'duplicate key value' } };
          }
          const fakeUuid = () =>
            `aaaaaaaa-0000-4000-8000-${String(seq++).padStart(12, '0')}`;
          const rec = {
            id: item.id || fakeUuid(),
            created_at: item.created_at || new Date().toISOString(),
            ...item,
          };
          rows.push(rec);
          inserted.push(rec);
        }
        const data = Array.isArray(payload) ? inserted : inserted[0];
        if (singleMode === 'single' || singleMode === 'maybeSingle') {
          return { data: Array.isArray(payload) ? inserted[0] : data, error: null };
        }
        return { data, error: null };
      }

      if (op === 'upsert') {
        const items = Array.isArray(payload) ? payload : [payload];
        const results: any[] = [];
        for (const item of items) {
          const existing =
            onConflictCols.length > 0
              ? rows.find((r) => onConflictCols.every((c) => r[c] === item[c]))
              : null;
          if (existing) {
            Object.assign(existing, item);
            results.push(existing);
          } else {
            const fakeUuid = () =>
              `bbbbbbbb-0000-4000-8000-${String(seq++).padStart(12, '0')}`;
            const rec = {
              id: item.id || fakeUuid(),
              created_at: item.created_at || new Date().toISOString(),
              ...item,
            };
            rows.push(rec);
            results.push(rec);
          }
        }
        const data = Array.isArray(payload) ? results : results[0];
        return { data, error: null };
      }

      if (op === 'update') {
        const matched = rows.filter(matches);
        for (const r of matched) Object.assign(r, payload);
        if (singleMode === 'single') {
          return matched[0]
            ? { data: matched[0], error: null }
            : { data: null, error: { code: 'PGRST116', message: 'No rows' } };
        }
        if (singleMode === 'maybeSingle') {
          return { data: matched[0] ?? null, error: null };
        }
        return { data: matched, error: null };
      }

      if (op === 'delete') {
        const keep = rows.filter((r) => !matches(r));
        const deleted = rows.filter(matches);
        tables.set(table, keep);
        return { data: deleted, error: null };
      }

      // select
      let matched = rows.filter(matches).map((r) => ({ ...r }));
      if (orderSpec) {
        const { col, asc } = orderSpec;
        matched.sort((a, b) => {
          const av = a[col] ?? 0;
          const bv = b[col] ?? 0;
          if (av < bv) return asc ? -1 : 1;
          if (av > bv) return asc ? 1 : -1;
          return 0;
        });
      }
      if (limitCount !== null) matched = matched.slice(0, limitCount);
      if (singleMode === 'single') {
        return matched[0]
          ? { data: matched[0], error: null }
          : { data: null, error: { code: 'PGRST116', message: 'Row not found' } };
      }
      if (singleMode === 'maybeSingle') {
        return { data: matched[0] ?? null, error: null };
      }
      return { data: matched, count: matched.length, error: null };
    };

    const q: any = {
      select: () => q,
      insert: (row: any) => {
        op = 'insert';
        payload = row;
        return q;
      },
      upsert: (row: any, opts?: { onConflict?: string }) => {
        op = 'upsert';
        payload = row;
        onConflictCols = (opts?.onConflict || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        return q;
      },
      update: (patch: any) => {
        op = 'update';
        payload = patch;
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
      in: (col: string, vals: any[]) => {
        filters.push((r) => vals.includes(r[col]));
        return q;
      },
      gte: (col: string, val: any) => {
        filters.push((r) => r[col] >= val);
        return q;
      },
      gt: (col: string, val: any) => {
        filters.push((r) => r[col] > val);
        return q;
      },
      lte: (col: string, val: any) => {
        filters.push((r) => r[col] <= val);
        return q;
      },
      lt: (col: string, val: any) => {
        filters.push((r) => r[col] < val);
        return q;
      },
      ilike: (col: string, pattern: string) => {
        const needle = pattern.replace(/%/g, '').toLowerCase();
        filters.push((r) => String(r[col] ?? '').toLowerCase().includes(needle));
        return q;
      },
      order: (col: string, opts?: { ascending?: boolean }) => {
        orderSpec = { col, asc: opts?.ascending !== false };
        return q;
      },
      limit: (n: number) => {
        limitCount = n;
        return q;
      },
      single: () => {
        singleMode = 'single';
        return Promise.resolve(run());
      },
      maybeSingle: () => {
        singleMode = 'maybeSingle';
        return Promise.resolve(run());
      },
      then: (resolve: any, reject: any) => Promise.resolve(run()).then(resolve, reject),
    };
    return q;
  }

  return {
    from: (table: string) => builder(table),
    _tables: tables,
  };
}

function createFakeRouter() {
  const routes = new Map<string, Function>();
  const register = (method: string, routePath: string, ...handlers: Function[]) => {
    routes.set(`${method} ${routePath}`, handlers[handlers.length - 1]);
  };
  const router: any = {
    get: (p: string, ...h: Function[]) => register('GET', p, ...h),
    post: (p: string, ...h: Function[]) => register('POST', p, ...h),
    put: (p: string, ...h: Function[]) => register('PUT', p, ...h),
    delete: (p: string, ...h: Function[]) => register('DELETE', p, ...h),
  };
  const invoke = async (
    method: string,
    routePath: string,
    opts: { params?: Record<string, string>; body?: any; query?: any } = {}
  ) => {
    const handler = routes.get(`${method} ${routePath}`);
    if (!handler) throw new Error(`Route not found: ${method} ${routePath}`);
    let statusCode = 200;
    let jsonBody: any = undefined;
    const req: any = {
      params: opts.params ?? {},
      body: opts.body ?? {},
      query: opts.query ?? {},
      headers: {},
    };
    const res: any = {
      status(code: number) {
        statusCode = code;
        return res;
      },
      json(payload: any) {
        jsonBody = payload;
        return res;
      },
    };
    await handler(req, res);
    return { status: statusCode, body: jsonBody };
  };
  return { router, invoke };
}

const GROUP_ID = '11111111-1111-4111-8111-111111111111';
const CHANNEL_ID = '22222222-2222-4222-8222-222222222222';
const ADMIN_ID = '33333333-3333-4333-8333-333333333333';
const MEMBER_ID = '44444444-4444-4444-8444-444444444444';

describe('Command Registry separation (/ vs ?)', () => {
  it('exposes strictly 5 slash commands and 14 separate economy commands', () => {
    expect(SLASH_COMMAND_NAMES).toEqual(['ban', 'kick', 'help', 'announce', 'poll']);
    expect(ALL_ECONOMY_COMMAND_NAMES).toEqual([
      'balance',
      'daily',
      'weekly',
      'work',
      'beg',
      'deposit',
      'withdraw',
      'pay',
      'leaderboard',
      'shop',
      'inventory',
      'crime',
      'rob',
      'gamble',
    ]);
    // No command appears in both registries
    for (const cmd of SLASH_COMMAND_REGISTRY) {
      expect(cmd.command.startsWith('/')).toBe(true);
      expect(cmd.botIdentity).toBe('FLICK CHAT OFFICIAL');
    }
    for (const eco of ECONOMY_COMMAND_REGISTRY) {
      expect(eco.command.startsWith('?')).toBe(true);
      expect(SLASH_COMMAND_NAMES).not.toContain(eco.name);
    }
  });

  it('filters slash and economy suggestions accurately and ignores normal chat text', () => {
    expect(filterSlashCommands('/').map((c) => c.command)).toEqual([
      '/ban',
      '/kick',
      '/help',
      '/announce',
      '/poll',
    ]);
    expect(filterSlashCommands('/ki').map((c) => c.command)).toEqual(['/kick']);
    expect(filterSlashCommands('/ban').map((c) => c.command)).toEqual(['/ban']);
    expect(filterSlashCommands('hello everyone')).toEqual([]);
    expect(filterSlashCommands('?balance')).toEqual([]);

    expect(filterEconomyCommands('?')).toHaveLength(14);
    expect(filterEconomyCommands('?ba').map((c) => c.command)).toEqual(['?balance']);
    expect(filterEconomyCommands('/ban')).toEqual([]);
    expect(filterEconomyCommands('?gam', ['balance', 'daily']).map((c) => c.command)).toEqual([]);
  });

  it('parses /poll Question | Option A | Option B syntax properly', () => {
    expect(parsePollSlashSyntax('/poll Which game should we play? | Minecraft | Roblox')).toEqual({
      question: 'Which game should we play?',
      options: ['Minecraft', 'Roblox'],
    });
    expect(parsePollSlashSyntax('/poll Missing second option | OnlyOne')).toBeNull();
    expect(parsePollSlashSyntax('/poll')).toBeNull();
  });
});

describe('Commands & Economy Backend Router', () => {
  let activeCaller = ADMIN_ID;
  let activeIsAdmin = true;
  let supabase: ReturnType<typeof createMockSupabase>;
  let invoke: ReturnType<typeof createFakeRouter>['invoke'];

  beforeEach(() => {
    activeCaller = ADMIN_ID;
    activeIsAdmin = true;
    supabase = createMockSupabase({
      conversations: [
        {
          id: GROUP_ID,
          name: 'Flick HQ',
          type: 'group',
          owner_id: ADMIN_ID,
          default_channel_id: CHANNEL_ID,
        },
      ],
      group_channels: [{ id: CHANNEL_ID, conversation_id: GROUP_ID, name: 'general', type: 'text' }],
      conversation_members: [
        { conversation_id: GROUP_ID, user_id: ADMIN_ID, role: 'owner' },
        { conversation_id: GROUP_ID, user_id: MEMBER_ID, role: 'member' },
      ],
      profiles: [
        { id: ADMIN_ID, username: 'admin_boss', display_name: 'Admin Boss', avatar_url: null },
        { id: MEMBER_ID, username: 'player_two', display_name: 'Player Two', avatar_url: null },
      ],
      group_economy_settings: [
        {
          conversation_id: GROUP_ID,
          enabled: true,
          currency_name: 'Stars',
          currency_symbol: '✦',
          starting_balance: 100,
          daily_reward: 250,
          weekly_reward: 1000,
          work_reward_min: 50,
          work_reward_max: 50,
          beg_reward_min: 10,
          beg_reward_max: 10,
          crime_reward_min: 100,
          crime_reward_max: 100,
          daily_cooldown_seconds: 86400,
          weekly_cooldown_seconds: 604800,
          work_cooldown_seconds: 3600,
          beg_cooldown_seconds: 60,
          rob_cooldown_seconds: 60,
          crime_cooldown_seconds: 60,
          gamble_cooldown_seconds: 5,
          min_balance: 0,
          max_balance: 1000000,
          transfers_enabled: true,
          transfer_tax_percent: 10,
          max_transfer_amount: 50000,
          shop_enabled: true,
          leaderboard_enabled: true,
          rob_enabled: false,
          crime_enabled: true,
          gamble_enabled: false,
          gamble_max_bet: 5000,
          enabled_commands: [...ALL_ECONOMY_COMMAND_NAMES],
          allowed_role_ids: [],
          admin_role_ids: [],
          restricted_channel_ids: [],
        },
      ],
    });
    const fake = createFakeRouter();
    invoke = fake.invoke;
    mountCommandsAndEconomyRoutes({
      router: fake.router,
      authMiddleware: (_req, _res, next) => next(),
      resolveSupabaseAdmin: () => supabase as any,
      resolveCallerProfile: async () => ({
        id: activeCaller,
        username: activeCaller === ADMIN_ID ? 'admin_boss' : 'player_two',
        display_name: activeCaller === ADMIN_ID ? 'Admin Boss' : 'Player Two',
      }),
      getGroupContext: async () => ({
        group: { id: GROUP_ID, owner_id: ADMIN_ID, name: 'Flick HQ', default_channel_id: CHANNEL_ID },
        member: { conversation_id: GROUP_ID, user_id: activeCaller, role: activeIsAdmin ? 'owner' : 'member' },
        roles: [],
        permissions: (activeIsAdmin
          ? {
              ban_members: true,
              kick_members: true,
              manage_announcements: true,
              manage_group_settings: true,
              manage_messages: true,
              manage_channels: true,
            }
          : {}) as Record<string, boolean>,
        isBanned: false,
      }),
      recordAudit: async () => {},
      fetchProfilesMap: async () =>
        new Map([
          [ADMIN_ID, { id: ADMIN_ID, username: 'admin_boss', display_name: 'Admin Boss' }],
          [MEMBER_ID, { id: MEMBER_ID, username: 'player_two', display_name: 'Player Two' }],
        ]),
    });
  });

  it('rejects obsolete slash commands and serves categorized /help', async () => {
    const obsolete = await invoke('POST', '/:groupId/commands', {
      params: { groupId: GROUP_ID },
      body: { command: '/clear', channelId: CHANNEL_ID },
    });
    expect(obsolete.status).toBe(400);
    expect(String(obsolete.body?.error)).toContain('Unknown command');

    const help = await invoke('POST', '/:groupId/commands', {
      params: { groupId: GROUP_ID },
      body: { command: '/help', channelId: CHANNEL_ID },
    });
    expect(help.status).toBe(200);
    expect(help.body?.categories?.Economy).toHaveLength(14);
    expect(help.body?.categories?.Moderation?.map((c: any) => c.command)).toEqual(['/ban', '/kick']);
  });

  it('supports independent command settings CRUD and enforces them', async () => {
    const putRes = await invoke('PUT', '/:groupId/command-settings/:commandName', {
      params: { groupId: GROUP_ID, commandName: 'poll' },
      body: { enabled: false, required_permission: 'manage_channels' },
    });
    expect(putRes.status).toBe(200);
    expect(putRes.body?.setting?.enabled).toBe(false);

    const blocked = await invoke('POST', '/:groupId/commands', {
      params: { groupId: GROUP_ID },
      body: { command: '/poll Tea or Coffee? | Tea | Coffee', channelId: CHANNEL_ID },
    });
    expect(blocked.status).toBe(403);
  });

  it('prevents duplicate ?daily rewards, negative ?pay, and applies server transfer tax', async () => {
    // Reject slash prefix on economy endpoint
    const wrongPrefix = await invoke('POST', '/:groupId/economy/execute', {
      params: { groupId: GROUP_ID },
      body: { command: '/daily', channelId: CHANNEL_ID },
    });
    expect(wrongPrefix.status).toBe(400);

    // Starting balance = 100
    const bal0 = await invoke('POST', '/:groupId/economy/execute', {
      params: { groupId: GROUP_ID },
      body: { command: '?balance', channelId: CHANNEL_ID },
    });
    expect(bal0.status).toBe(200);
    expect(bal0.body?.wallet).toBe(100);

    // First ?daily grants +250 => 350
    const daily1 = await invoke('POST', '/:groupId/economy/execute', {
      params: { groupId: GROUP_ID },
      body: { command: '?daily', channelId: CHANNEL_ID },
    });
    expect(daily1.status).toBe(200);
    expect(daily1.body?.wallet).toBe(350);

    // Second ?daily immediately blocked by cooldown (no duplicate reward)
    const daily2 = await invoke('POST', '/:groupId/economy/execute', {
      params: { groupId: GROUP_ID },
      body: { command: '?daily', channelId: CHANNEL_ID },
    });
    expect(daily2.status).toBe(429);

    // Deposit 200 to bank => wallet 150, bank 200
    const dep = await invoke('POST', '/:groupId/economy/execute', {
      params: { groupId: GROUP_ID },
      body: { command: '?deposit 200', channelId: CHANNEL_ID },
    });
    expect(dep.status).toBe(200);
    expect(dep.body?.wallet).toBe(150);
    expect(dep.body?.bank).toBe(200);

    // Prevent negative balance when paying more than wallet
    const tooMuch = await invoke('POST', '/:groupId/economy/execute', {
      params: { groupId: GROUP_ID },
      body: { command: '?pay @player_two 500', channelId: CHANNEL_ID },
    });
    expect(tooMuch.status).toBe(400);

    // Valid transfer of 100 with 10% tax => sender wallet 50, receiver gets 90 (+100 starting = 190)
    const payOk = await invoke('POST', '/:groupId/economy/execute', {
      params: { groupId: GROUP_ID },
      body: { command: '?pay @player_two 100', channelId: CHANNEL_ID },
    });
    expect(payOk.status).toBe(200);
    expect(payOk.body?.wallet).toBe(50);

    const lb = await invoke('GET', '/:groupId/economy/leaderboard', {
      params: { groupId: GROUP_ID },
    });
    expect(lb.status).toBe(200);
    expect(lb.body?.leaderboard?.[0]?.user_id).toBe(ADMIN_ID);
    expect(lb.body?.leaderboard?.[0]?.total).toBe(250);
  });

  it('creates, lists, and deletes real shop items', async () => {
    const createRes = await invoke('POST', '/:groupId/economy/shop', {
      params: { groupId: GROUP_ID },
      body: { name: 'VIP Badge', description: 'Shiny badge', price: 150, icon_emoji: '👑' },
    });
    expect(createRes.status).toBe(201);
    const itemId = createRes.body?.item?.id;
    expect(itemId).toBeTruthy();

    const listRes = await invoke('GET', '/:groupId/economy/shop', {
      params: { groupId: GROUP_ID },
    });
    expect(listRes.status).toBe(200);
    expect(listRes.body?.items).toHaveLength(1);

    const delRes = await invoke('DELETE', '/:groupId/economy/shop/:itemId', {
      params: { groupId: GROUP_ID, itemId },
    });
    expect(delRes.status).toBe(200);
  });
});

describe('Account switching slot persistence', () => {
  beforeEach(() => {
    const mem = makeMemoryStorage();
    vi.stubGlobal('localStorage', mem);
  });

  it('preserves secondary account slot and active UID across reads', () => {
    expect(readActiveAccountAppName()).toBe(DEFAULT_ACCOUNT_APP_NAME);
    expect(readActiveAccountUid()).toBeNull();

    setActiveAccountAppName('flick_acct_second123');
    setActiveAccountUid('uid-account-b');
    localStorage.setItem(
      'flick_saved_accounts_v1',
      JSON.stringify([
        { id: 'u-a', appName: DEFAULT_ACCOUNT_APP_NAME, firebaseUid: 'uid-a' },
        { id: 'u-b', appName: 'flick_acct_second123', firebaseUid: 'uid-account-b' },
      ])
    );

    expect(readActiveAccountAppName()).toBe('flick_acct_second123');
    expect(readActiveAccountUid()).toBe('uid-account-b');
    expect(hasSavedAccountForSlot('flick_acct_second123')).toBe(true);
    expect(hasSavedAccountForSlot('flick_acct_missing')).toBe(false);
  });
});

describe('UI SSR render & Migration 059 security checks', () => {
  it('renders slash and economy autocomplete popovers cleanly', () => {
    const slashHtml = renderToStaticMarkup(
      <CommandAutocompletePopover
        mode="slash"
        slashItems={[...SLASH_COMMAND_REGISTRY]}
        economyItems={[]}
        activeIndex={0}
        onHoverIndex={() => {}}
        onSelectSlash={() => {}}
        onSelectEconomy={() => {}}
        onClose={() => {}}
      />
    );
    expect(slashHtml).toContain('/ban');
    expect(slashHtml).toContain('/poll');
    expect(slashHtml).toContain('FLICK CHAT OFFICIAL');

    const ecoHtml = renderToStaticMarkup(
      <CommandAutocompletePopover
        mode="economy"
        slashItems={[]}
        economyItems={[...ECONOMY_COMMAND_REGISTRY]}
        activeIndex={0}
        onHoverIndex={() => {}}
        onSelectSlash={() => {}}
        onSelectEconomy={() => {}}
        onClose={() => {}}
      />
    );
    expect(ecoHtml).toContain('?balance');
    expect(ecoHtml).toContain('?leaderboard');
    expect(ecoHtml).not.toContain('/ban');
  });

  it('renders independent CommandSettingsPanel and EconomySettingsPanel shells without crashing', () => {
    const cmdHtml = renderToStaticMarkup(
      <CommandSettingsPanel groupId={GROUP_ID} roles={[]} channels={[]} />
    );
    expect(cmdHtml).toBeTruthy();

    const ecoHtml = renderToStaticMarkup(
      <EconomySettingsPanel groupId={GROUP_ID} roles={[]} channels={[]} />
    );
    expect(ecoHtml).toBeTruthy();
  });

  it('enforces strict RLS and revokes anon access in migration 059', () => {
    const sqlPath = path.resolve(
      process.cwd(),
      'supabase/migrations/059_commands_and_economy_system.sql'
    );
    const sql = fs.readFileSync(sqlPath, 'utf8');
    expect(sql).toContain('ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('REVOKE ALL ON');
    expect(sql).toContain('FROM anon');
    expect(sql).toContain('group_command_settings');
    expect(sql).toContain('group_economy_settings');
    expect(sql).toContain('group_economy_balances');
    expect(sql).toContain('group_economy_transactions');
    expect(sql).toContain('group_economy_shop_items');
    expect(sql).toContain('group_economy_inventory');
  });
});
