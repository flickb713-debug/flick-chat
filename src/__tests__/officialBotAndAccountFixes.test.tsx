import fs from 'fs';
import path from 'path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ALL_BOT_EVENT_TYPES,
  formatOfficialBotEventMessage,
  OFFICIAL_BOT_AVATAR_URL,
  OFFICIAL_BOT_BADGE,
  OFFICIAL_BOT_NAME,
} from '../lib/officialBot';
import { OfficialBotMessageCard } from '../components/OfficialBotMessageCard';
import {
  emitOfficialBotEvent,
  listBotDeliveryLogs,
  listBotEventLogs,
  retryFailedBotDelivery,
} from '../../server/officialBotService';
import {
  checkAccountShardRestriction,
  issueAccountShardRestriction,
  revokeAccountShardRestriction,
} from '../../server/banLock';
import {
  allocateSecondaryAccountAppName,
  DEFAULT_ACCOUNT_APP_NAME,
  readActiveAccountAppName,
  setActiveAccountAppName,
} from '../lib/multiAccountAuth';
import {
  SwitchAccountModal,
  getSavedAccounts,
  removeAccountFromStorage,
  saveAccountToStorage,
} from '../components/SwitchAccountModal';
import {
  PENDING_INVITE_STORAGE_KEY,
  readPendingInviteToken,
  savePendingInviteToken,
} from '../components/InviteLandingPage';
import { ServerInviteCard } from '../components/ServerInviteCard';
import { OwnerBotActivitySection } from '../components/OwnerPanel/OwnerBotActivitySection';
import { OwnerBansSection } from '../components/OwnerPanel/OwnerModerationSections';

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

function createMockSupabase(
  seed: Record<string, any[]> = {},
  opts?: { failMessageInsertOnce?: boolean }
) {
  const tables = new Map<string, any[]>();
  for (const [k, rows] of Object.entries(seed)) {
    tables.set(k, rows.map((r) => ({ ...r })));
  }
  let failOnce = Boolean(opts?.failMessageInsertOnce);
  let seq = 1;
  const nextId = (prefix: string) => `${prefix}-${seq++}`;

  const getRows = (table: string) => {
    if (!tables.has(table)) tables.set(table, []);
    return tables.get(table)!;
  };

  function makeBuilder(table: string) {
    let op: 'select' | 'insert' | 'update' = 'select';
    let payload: any = null;
    const eqFilters: Array<[string, any]> = [];
    const inFilters: Array<[string, any[]]> = [];

    const matches = (row: any) =>
      eqFilters.every(([k, v]) => row[k] === v) &&
      inFilters.every(([k, vals]) => vals.includes(row[k]));

    const exec = async () => {
      const rows = getRows(table);
      if (op === 'insert') {
        if (table === 'messages' && failOnce) {
          failOnce = false;
          return { data: null, error: { message: 'Temporary DB write failure' } };
        }
        const inserted = { id: payload.id || nextId(table.slice(0, 3)), ...payload };
        rows.push(inserted);
        return { data: inserted, error: null };
      }
      if (op === 'update') {
        const matched = rows.filter(matches);
        for (const r of matched) {
          Object.assign(r, payload);
        }
        return { data: matched, error: null };
      }
      const matched = rows.filter(matches);
      return { data: matched, count: matched.length, error: null };
    };

    const builder: any = {
      select: () => builder,
      insert: (row: any) => {
        op = 'insert';
        payload = row;
        return builder;
      },
      update: (patch: any) => {
        op = 'update';
        payload = patch;
        return builder;
      },
      eq: (k: string, v: any) => {
        eqFilters.push([k, v]);
        return builder;
      },
      in: (k: string, vals: any[]) => {
        inFilters.push([k, vals]);
        return builder;
      },
      order: () => builder,
      range: () => builder,
      limit: () => builder,
      maybeSingle: async () => {
        const res = await exec();
        if (res.error) return res;
        const first = Array.isArray(res.data) ? (res.data[0] ?? null) : res.data;
        return { data: first, error: null };
      },
      single: async () => {
        const res = await exec();
        if (res.error) return res;
        const first = Array.isArray(res.data) ? (res.data[0] ?? null) : res.data;
        return { data: first, error: null };
      },
      then: (resolve: any, reject: any) => exec().then(resolve, reject),
    };
    return builder;
  }

  return {
    from: (table: string) => makeBuilder(table),
    _tables: tables,
  };
}

describe('Official FLICK CHAT Bot, Join Now, Multi-Account & Shard Ban Fixes', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', makeMemoryStorage());
    vi.stubGlobal('sessionStorage', makeMemoryStorage());
  });

  it('ships standalone shark logo SVG and renders FLICK CHAT OFFICIAL identity without personal sender names', () => {
    expect(OFFICIAL_BOT_NAME).toBe('FLICK CHAT OFFICIAL');
    expect(OFFICIAL_BOT_BADGE).toBe('OFFICIAL BOT');
    expect(OFFICIAL_BOT_AVATAR_URL).toBe('/assets/flick-official-bot-shark.svg');
    expect(ALL_BOT_EVENT_TYPES).toHaveLength(8);

    const svgPath = path.resolve(process.cwd(), 'public/assets/flick-official-bot-shark.svg');
    expect(fs.existsSync(svgPath)).toBe(true);
    const svgContent = fs.readFileSync(svgPath, 'utf8');
    expect(svgContent).toContain('<svg');
    expect(svgContent).toContain('#EF4444');

    for (const ev of ALL_BOT_EVENT_TYPES) {
      const msg = formatOfficialBotEventMessage(ev, {
        targetName: 'Alice',
        actorName: 'OwnerBob',
        serverName: 'Apex Clan',
        reason: 'Spam',
        boostCount: 4,
        boostLevel: 1,
        quantity: 2,
        planName: 'Shards Pro',
        shardsQuantity: 500,
      });
      expect(msg.length).toBeGreaterThan(10);
    }

    const html = renderToStaticMarkup(
      React.createElement(OfficialBotMessageCard, {
        messageId: 'm-1',
        content: 'Alice joined Apex Clan.',
        eventType: 'member_joined',
        createdAt: '2026-12-31T10:00:00.000Z',
      })
    );
    expect(html).toContain('FLICK CHAT OFFICIAL');
    expect(html).toContain('OFFICIAL BOT');
    expect(html).toContain('/assets/flick-official-bot-shark.svg');
    expect(html).toContain('Alice joined Apex Clan.');
    expect(html).not.toContain('OwnerBob');
  });

  it('logs events/deliveries, captures failure reasons, filters, and retries failed deliveries safely', async () => {
    const supabase = createMockSupabase({}, { failMessageInsertOnce: true });

    const failed = await emitOfficialBotEvent(supabase as any, {
      eventType: 'member_joined',
      conversationId: 'conv-1',
      channelId: 'ch-1',
      targetUserId: 'user-a',
      targetDisplayName: 'Alice',
      serverName: 'Apex Clan',
      fallbackSenderId: 'user-a',
    });

    expect(failed.status).toBe('failed');
    expect(failed.errorReason).toBe('Temporary DB write failure');
    expect(failed.eventLogId).toBeTruthy();
    expect(failed.deliveryLogId).toBeTruthy();

    const evLogs = await listBotEventLogs(supabase as any, {
      eventType: 'member_joined',
      groupId: 'conv-1',
    });
    expect(evLogs.total).toBe(1);

    const delLogs = await listBotDeliveryLogs(supabase as any, { status: 'failed' });
    expect(delLogs.total).toBe(1);

    const retried = await retryFailedBotDelivery(supabase as any, failed.deliveryLogId!, 'user-a');
    expect(retried.ok).toBe(true);
    expect(retried.delivery.status).toBe('sent');
    expect(retried.delivery.attempt_count).toBe(2);

    const doubleRetry = await retryFailedBotDelivery(supabase as any, failed.deliveryLogId!, 'user-a');
    expect(doubleRetry.ok).toBe(false);
    expect(doubleRetry.statusCode).toBe(409);
  });

  it('renders Owner Bot Activity Logs section and Account-Scoped Shard Bans separately from Global Bans', () => {
    const botHtml = renderToStaticMarkup(
      React.createElement(OwnerBotActivitySection, {
        groups: [{ id: 'g-1', name: 'Apex Clan' }],
        onToast: vi.fn(),
        onError: vi.fn(),
      })
    );
    expect(botHtml).toContain('Official Bot Activity');
    expect(botHtml).toContain('Event Logs');
    expect(botHtml).toContain('Message Delivery Logs');

    const bansHtml = renderToStaticMarkup(
      React.createElement(OwnerBansSection, {
        bans: [
          {
            id: 'ban-1',
            user_id: 'u-global',
            ban_type: 'permanent',
            reason: 'Platform abuse',
            is_active: true,
            created_at: '2026-12-31T10:00:00.000Z',
            target: { display_name: 'BadActor', username: 'badactor' },
          },
        ],
        shardRestrictions: [
          {
            id: 'sr-1',
            user_id: 'u-shard-only',
            scope: 'account',
            reason: 'Chargeback review',
            is_active: true,
            created_at: '2026-12-31T10:00:00.000Z',
            target: { display_name: 'Alice', username: 'alice' },
          },
        ],
        activeOnly: true,
        onToggleActiveOnly: vi.fn(),
        onUnban: vi.fn(async () => {}),
        onShardUnban: vi.fn(async () => {}),
      })
    );
    expect(bansHtml).toContain('Global Platform Bans');
    expect(bansHtml).toContain('Account-Scoped Shard Bans');
    expect(bansHtml).toContain('ACCOUNT ONLY');
    expect(bansHtml).toContain('Revoke Shard Ban');
  });

  it('renders ServerInviteCard cleanly and preserves pending invite tokens across auth', () => {
    const inviteHtml = renderToStaticMarkup(
      React.createElement(ServerInviteCard, {
        token: 'JOIN123',
        isAuthenticated: true,
        initialPreview: {
          valid: true,
          status: 'valid',
          group: {
            id: 'srv-99',
            name: 'Flick Champions',
            description: 'Main server',
            icon_url: null,
            banner_url: null,
            member_count: 12,
          },
        },
        onJoinedServer: vi.fn(),
      })
    );
    expect(inviteHtml).toContain('Flick Champions');
    expect(inviteHtml).toContain('Join Now');

    savePendingInviteToken('AUTH456');
    expect(sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY)).toBe('AUTH456');
    expect(readPendingInviteToken()).toBe('AUTH456');

    const appSource = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    // Confirm InviteLandingPage loads workspace and selects the server BEFORE closing invite overlay
    const joinHandlerIdx = appSource.indexOf('onJoinedServer={async (conversationId) => {');
    expect(joinHandlerIdx).toBeGreaterThan(-1);
    const joinBlock = appSource.slice(joinHandlerIdx, joinHandlerIdx + 280);
    expect(joinBlock.indexOf('await loadWorkspaceData(profile.id)')).toBeLessThan(
      joinBlock.indexOf('closeInviteLanding()')
    );
    expect(joinBlock.indexOf('await handleSelectConversation(conversationId')).toBeLessThan(
      joinBlock.indexOf('closeInviteLanding()')
    );
  });

  it('isolates multi-account slots without storing passwords or tokens', () => {
    expect(readActiveAccountAppName()).toBe(DEFAULT_ACCOUNT_APP_NAME);
    const slotB = allocateSecondaryAccountAppName();
    expect(slotB.startsWith('flick_acct_')).toBe(true);
    setActiveAccountAppName(slotB);
    expect(readActiveAccountAppName()).toBe(slotB);

    saveAccountToStorage({
      id: 'acc-a',
      email: 'a@flick.test',
      displayName: 'Account A',
      username: 'account_a',
      firebaseUid: 'fb-a',
      appName: DEFAULT_ACCOUNT_APP_NAME,
    });
    saveAccountToStorage({
      id: 'acc-b',
      email: 'b@flick.test',
      displayName: 'Account B',
      username: 'account_b',
      firebaseUid: 'fb-b',
      appName: slotB,
    });

    const raw = localStorage.getItem('flick_saved_accounts_v1') || '';
    expect(raw.toLowerCase()).not.toContain('password');
    expect(raw.toLowerCase()).not.toContain('refreshtoken');
    expect(raw.toLowerCase()).not.toContain('idtoken');

    const saved = getSavedAccounts();
    expect(saved).toHaveLength(2);

    const modalHtml = renderToStaticMarkup(
      React.createElement(SwitchAccountModal, {
        open: true,
        currentUserId: 'acc-a',
        onClose: vi.fn(),
        onSwitchAccount: vi.fn(),
        onAddAccount: vi.fn(),
      })
    );
    expect(modalHtml).toContain('Account A');
    expect(modalHtml).toContain('Account B');
    expect(modalHtml).toContain('no passwords stored');

    removeAccountFromStorage('acc-b');
    expect(getSavedAccounts().map((a) => a.id)).toEqual(['acc-a']);
  });

  it('scopes Account-Only Shard Bans strictly to exact user_id without affecting other accounts', async () => {
    const supabase = createMockSupabase({
      profiles: [
        { id: 'owner-1', username: 'owner', display_name: 'Owner' },
        { id: 'user-a', username: 'alice', display_name: 'Alice' },
        { id: 'user-b', username: 'alice_alt', display_name: 'Alice Alt' },
      ],
      account_shard_restrictions: [],
    });

    const selfBan = await issueAccountShardRestriction(supabase as any, {
      targetUserId: 'owner-1',
      actorUserId: 'owner-1',
      reason: 'Self test',
    });
    expect(selfBan.ok).toBe(false);

    const issued = await issueAccountShardRestriction(supabase as any, {
      targetUserId: 'user-a',
      actorUserId: 'owner-1',
      reason: 'Chargeback review',
    });
    expect(issued.ok).toBe(true);
    expect(issued.restriction.scope).toBe('account');

    const stateA = await checkAccountShardRestriction(supabase as any, 'user-a');
    const stateB = await checkAccountShardRestriction(supabase as any, 'user-b');
    expect(stateA.isRestricted).toBe(true);
    expect(stateA.reason).toBe('Chargeback review');
    expect(stateB.isRestricted).toBe(false);

    const revoked = await revokeAccountShardRestriction(supabase as any, {
      targetUserId: 'user-a',
      actorUserId: 'owner-1',
      reason: 'Resolved',
    });
    expect(revoked.ok).toBe(true);
    expect(revoked.revokedCount).toBe(1);

    const stateAAfter = await checkAccountShardRestriction(supabase as any, 'user-a');
    expect(stateAAfter.isRestricted).toBe(false);
  });
});
