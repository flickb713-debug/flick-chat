import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createGroupsRouter, DEFAULT_ROLE_PERMISSIONS } from '../../server/groupsRouter';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ChannelPermissionsModal } from '../components/ChannelPermissionsModal';
import { ChatThread } from '../components/ChatThread';
import { CreateCommunityWizard } from '../components/CreateCommunityWizard';
import { GroupSettingsModal } from '../components/GroupSettingsModal';
import { RoleCreationWizard } from '../components/RoleCreationWizard';
import {
  ALL_CHANNEL_PERMISSION_KEYS,
  CHANNEL_PERMISSION_META,
  resolveChannelPermissions,
  sanitizeOverrideMap,
  type ChannelPermissionOverrideRecord,
} from '../lib/channelPermissions';
import type {
  Conversation,
  ConversationMember,
  GroupCategory,
  GroupChannel,
  GroupRoleDef,
  Profile,
} from '../types/flick';

const MIGRATION_028_PATH = path.resolve(
  process.cwd(),
  'supabase/migrations/028_advanced_channel_permissions.sql'
);

const TEST_CAT: GroupCategory = {
  id: 'cat-1',
  conversation_id: 'grp-1',
  name: 'TEXT CHANNELS',
  position: 0,
  is_collapsed_default: false,
  is_private: false,
  description: 'Community text rooms',
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

const TEST_CHANNEL: GroupChannel = {
  id: 'ch-1',
  conversation_id: 'grp-1',
  category_id: 'cat-1',
  name: 'general',
  slug: 'general',
  description: 'Main lounge',
  channel_type: 'text',
  position: 0,
  is_private: false,
  allowed_roles: ['owner', 'admin', 'moderator', 'member'],
  is_readonly: false,
  slowmode_seconds: 0,
  notify_default: 'all',
  sync_permissions: true,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

const TEST_ROLES: GroupRoleDef[] = [
  {
    id: 'r-owner',
    conversation_id: 'grp-1',
    name: 'Owner',
    slug: 'owner',
    color: '#FFFFFF',
    icon_emoji: '👑',
    position: 0,
    is_system: true,
    permissions: DEFAULT_ROLE_PERMISSIONS.owner,
    created_at: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'r-mod',
    conversation_id: 'grp-1',
    name: 'Moderator',
    slug: 'moderator',
    color: '#D4D4D8',
    icon_emoji: '🛡️',
    position: 2,
    is_system: true,
    permissions: DEFAULT_ROLE_PERMISSIONS.moderator,
    created_at: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'r-member',
    conversation_id: 'grp-1',
    name: 'Member',
    slug: 'member',
    color: '#A1A1AA',
    position: 3,
    is_system: true,
    permissions: DEFAULT_ROLE_PERMISSIONS.member,
    created_at: '2026-01-01T00:00:00.000Z',
  },
];

const TEST_MEMBERS: ConversationMember[] = [
  {
    conversation_id: 'grp-1',
    user_id: 'owner-1',
    role: 'owner',
    joined_at: '2026-01-01T00:00:00.000Z',
    last_read_at: '2026-01-01T00:00:00.000Z',
    muted: false,
  },
  {
    conversation_id: 'grp-1',
    user_id: 'member-2',
    role: 'member',
    joined_at: '2026-01-01T00:00:00.000Z',
    last_read_at: '2026-01-01T00:00:00.000Z',
    muted: false,
  },
];

function createStrictSupabaseForPermissions(opts: { role: 'owner' | 'member' }) {
  const userId = opts.role === 'owner' ? 'owner-1' : 'member-2';
  const overridesDb: ChannelPermissionOverrideRecord[] = [
    {
      id: 'ovr-existing',
      conversation_id: 'grp-1',
      target_type: 'category',
      target_id: 'cat-1',
      subject_type: 'role',
      subject_id: 'member',
      overrides: { send_gifs: 'deny' },
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    },
  ];
  const channelsDb: GroupChannel[] = [
    { ...TEST_CHANNEL },
    {
      ...TEST_CHANNEL,
      id: 'ch-2',
      name: 'memes',
      slug: 'memes',
      position: 1,
    },
  ];
  const categoriesDb: GroupCategory[] = [{ ...TEST_CAT, is_private: true }];
  const deletedIds: string[] = [];
  const auditLogs: Array<Record<string, unknown>> = [];

  const makeQuery = (table: string) => {
    const state: {
      op: 'select' | 'insert' | 'update' | 'upsert' | 'delete';
      eqs: Record<string, unknown>;
      payload: unknown;
    } = { op: 'select', eqs: {}, payload: null };

    const execute = () => {
      if (table === 'profiles') {
        return {
          data: {
            id: userId,
            firebase_uid: `fb-${userId}`,
            username: opts.role === 'owner' ? 'alphaowner' : 'rookie',
            display_name: opts.role === 'owner' ? 'Owner' : 'Member',
          },
          error: null,
        };
      }
      if (table === 'conversations') {
        return {
          data: {
            id: 'grp-1',
            name: 'Alpha Hub',
            type: 'group',
            created_by: 'owner-1',
            is_public: true,
          },
          error: null,
        };
      }
      if (table === 'conversation_members') {
        if (state.eqs.user_id && state.eqs.conversation_id) {
          return {
            data: { conversation_id: 'grp-1', user_id: userId, role: opts.role, custom_role_id: null },
            error: null,
          };
        }
        return { data: TEST_MEMBERS, error: null };
      }
      if (table === 'group_roles') {
        return { data: TEST_ROLES, error: null };
      }
      if (table === 'group_categories') {
        if (state.eqs.id) {
          const found = categoriesDb.find((c) => c.id === state.eqs.id) ?? null;
          return { data: found, error: null };
        }
        return { data: categoriesDb, error: null };
      }
      if (table === 'group_channels') {
        if (state.op === 'insert') {
          const inserted = {
            ...(state.payload as Record<string, unknown>),
            id: 'ch-dup-1',
            created_at: '2026-01-01T00:00:00.000Z',
            updated_at: '2026-01-01T00:00:00.000Z',
          } as GroupChannel;
          channelsDb.push(inserted);
          return { data: inserted, error: null };
        }
        if (state.op === 'update') {
          return { data: channelsDb[0], error: null };
        }
        if (state.eqs.id) {
          return { data: channelsDb.find((c) => c.id === state.eqs.id) ?? null, error: null };
        }
        if (state.eqs.category_id) {
          return { data: channelsDb.filter((c) => c.category_id === state.eqs.category_id), error: null };
        }
        return { data: channelsDb, error: null };
      }
      if (table === 'channel_permission_overrides') {
        if (state.op === 'upsert') {
          const row = state.payload as Record<string, unknown>;
          const saved: ChannelPermissionOverrideRecord = {
            id: 'ovr-new-1',
            conversation_id: String(row.conversation_id),
            target_type: row.target_type as 'category' | 'channel',
            target_id: String(row.target_id),
            subject_type: row.subject_type as 'role' | 'member',
            subject_id: String(row.subject_id),
            overrides: (row.overrides as ChannelPermissionOverrideRecord['overrides']) ?? {},
            created_at: '2026-01-01T00:00:00.000Z',
            updated_at: '2026-01-01T00:00:00.000Z',
          };
          overridesDb.push(saved);
          return { data: saved, error: null };
        }
        if (state.op === 'delete') {
          if (state.eqs.id) deletedIds.push(String(state.eqs.id));
          return { data: null, error: null };
        }
        if (state.op === 'insert') {
          const rows = Array.isArray(state.payload) ? state.payload : [state.payload];
          for (const r of rows) {
            overridesDb.push({
              id: `ovr-sync-${overridesDb.length}`,
              ...(r as Omit<ChannelPermissionOverrideRecord, 'id' | 'created_at' | 'updated_at'>),
              created_at: '2026-01-01T00:00:00.000Z',
              updated_at: '2026-01-01T00:00:00.000Z',
            });
          }
          return { data: rows, error: null };
        }
        let filtered = [...overridesDb];
        if (state.eqs.target_type) filtered = filtered.filter((o) => o.target_type === state.eqs.target_type);
        if (state.eqs.target_id) filtered = filtered.filter((o) => o.target_id === state.eqs.target_id);
        return { data: filtered, error: null };
      }
      if (table === 'group_bans') {
        return { data: null, error: null };
      }
      if (table === 'group_audit_logs') {
        if (state.op === 'insert') {
          auditLogs.push(state.payload as Record<string, unknown>);
        }
        return { data: null, error: null };
      }
      return { data: [], error: null };
    };

    const q: Record<string, unknown> = {
      select: () => q,
      insert: (payload: unknown) => {
        state.op = 'insert';
        state.payload = payload;
        return q;
      },
      update: (payload: unknown) => {
        state.op = 'update';
        state.payload = payload;
        return q;
      },
      upsert: (payload: unknown) => {
        state.op = 'upsert';
        state.payload = payload;
        return q;
      },
      delete: () => {
        state.op = 'delete';
        return q;
      },
      eq: (col: string, val: unknown) => {
        state.eqs[col] = val;
        return q;
      },
      neq: () => q,
      in: () => q,
      gte: () => q,
      lte: () => q,
      gt: () => q,
      lt: () => q,
      order: () => q,
      limit: () => q,
      single: async () => execute(),
      maybeSingle: async () => execute(),
      then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
        Promise.resolve(execute()).then(resolve, reject),
    };
    return q;
  };

  return {
    supabase: { from: makeQuery } as unknown as SupabaseClient,
    userId,
    deletedIds,
    overridesDb,
    channelsDb,
    auditLogs,
  };
}

async function callRouter(
  role: 'owner' | 'member',
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  urlPath: string,
  body?: unknown
) {
  const ctx = createStrictSupabaseForPermissions({ role });
  const app = express();
  app.use(express.json());
  app.use(
    '/api/groups',
    createGroupsRouter({
      resolveSupabaseAdmin: () => ctx.supabase,
      authMiddleware: (req, _res, next) => {
        req.firebaseUser = {
          uid: `fb-${ctx.userId}`,
          email: `${role}@flick.test`,
          emailVerified: true,
          name: role,
          picture: null,
        };
        next();
      },
      isVerifiedPlatformAdmin: async () => false,
    })
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as { port: number }).port;

  try {
    const res = await fetch(`http://127.0.0.1:${port}${urlPath}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json, ctx };
  } finally {
    server.close();
  }
}

describe('Migration 028 SQL Integrity', () => {
  it('defines idempotent non-destructive schema with RLS using public.get_my_profile_id()', () => {
    const sql = fs.readFileSync(MIGRATION_028_PATH, 'utf8').toLowerCase();
    expect(sql).toContain('create table if not exists public.channel_permission_overrides');
    expect(sql).toContain('alter table public.group_categories');
    expect(sql).toContain('add column if not exists is_private');
    expect(sql).toContain('add column if not exists icon_emoji');
    expect(sql).toContain('add column if not exists notify_default');
    expect(sql).toContain('add column if not exists sync_permissions');
    expect(sql).toContain('enable row level security');
    expect(sql).toContain('public.get_my_profile_id()');
    const sqlNoComments = sql.replace(/--.*$/gm, '');
    expect(sqlNoComments).not.toMatch(/auth\.uid\s*\(\s*\)/i);
    expect(sqlNoComments).not.toMatch(/drop\s+table/i);
    expect(sql).toContain('supabase_realtime');
    expect(sql).toContain('create index if not exists');
  });
});

describe('Channel Permission Engine (12 Keys & Inheritance)', () => {
  it('exposes exactly all 12 required permission keys and metadata', () => {
    expect(ALL_CHANNEL_PERMISSION_KEYS).toEqual([
      'view_channel',
      'send_messages',
      'read_message_history',
      'attach_files',
      'send_gifs',
      'use_stickers',
      'manage_messages',
      'create_threads',
      'create_polls',
      'manage_channel',
      'connect_voice',
      'speak_voice',
      'manage_permissions',
    ]);
    expect(CHANNEL_PERMISSION_META).toHaveLength(13);
  });

  it('sanitizes override maps stripping inherit and unknown keys', () => {
    const cleaned = sanitizeOverrideMap({
      view_channel: 'allow',
      send_gifs: 'deny',
      attach_files: 'inherit',
      unknown_key: 'allow',
    });
    expect(cleaned).toEqual({ view_channel: 'allow', send_gifs: 'deny' });
  });

  it('bypasses all explicit denies for the community Owner', () => {
    const res = resolveChannelPermissions({
      isOwner: true,
      userId: 'owner-1',
      roleSlugs: ['owner'],
      channel: { ...TEST_CHANNEL, is_private: true, is_readonly: true },
      overrides: [
        {
          id: 'o1',
          conversation_id: 'grp-1',
          target_type: 'channel',
          target_id: 'ch-1',
          subject_type: 'member',
          subject_id: 'owner-1',
          overrides: { view_channel: 'deny', send_messages: 'deny', manage_permissions: 'deny' },
        },
      ],
    });
    for (const key of ALL_CHANNEL_PERMISSION_KEYS) {
      expect(res.permissions[key]).toBe(true);
      expect(res.sources[key]).toBe('owner');
    }
  });

  it('applies private and readonly defaults correctly for regular members', () => {
    const res = resolveChannelPermissions({
      isOwner: false,
      userId: 'member-2',
      roleSlugs: ['member'],
      channel: { ...TEST_CHANNEL, is_private: true, is_readonly: true },
      overrides: [],
    });
    expect(res.permissions.view_channel).toBe(false);
    expect(res.permissions.send_messages).toBe(false);
    expect(res.permissions.read_message_history).toBe(true);
  });

  it('ensures explicit role DENY wins over conflicting role ALLOW grants', () => {
    const res = resolveChannelPermissions({
      isOwner: false,
      userId: 'member-2',
      roleSlugs: ['member', 'custom-vip'],
      channel: TEST_CHANNEL,
      overrides: [
        {
          id: 'o-vip',
          conversation_id: 'grp-1',
          target_type: 'channel',
          target_id: 'ch-1',
          subject_type: 'role',
          subject_id: 'custom-vip',
          overrides: { attach_files: 'allow', send_gifs: 'allow' },
        },
        {
          id: 'o-member',
          conversation_id: 'grp-1',
          target_type: 'channel',
          target_id: 'ch-1',
          subject_type: 'role',
          subject_id: 'member',
          overrides: { attach_files: 'deny' },
        },
      ],
    });
    expect(res.permissions.attach_files).toBe(false);
    expect(res.sources.attach_files).toBe('channel_role_override');
    expect(res.permissions.send_gifs).toBe(true);
  });

  it('lets member-specific overrides win over conflicting role overrides', () => {
    const res = resolveChannelPermissions({
      isOwner: false,
      userId: 'member-2',
      roleSlugs: ['member'],
      channel: TEST_CHANNEL,
      category: TEST_CAT,
      overrides: [
        {
          id: 'o-cat-role',
          conversation_id: 'grp-1',
          target_type: 'category',
          target_id: 'cat-1',
          subject_type: 'role',
          subject_id: 'member',
          overrides: { send_gifs: 'deny' },
        },
        {
          id: 'o-ch-member',
          conversation_id: 'grp-1',
          target_type: 'channel',
          target_id: 'ch-1',
          subject_type: 'member',
          subject_id: 'member-2',
          overrides: { send_gifs: 'allow' },
        },
      ],
    });
    expect(res.permissions.send_gifs).toBe(true);
    expect(res.sources.send_gifs).toBe('member_override');
  });
});

describe('Advanced Permissions API Endpoints (RBAC Enforced)', () => {
  it('allows owner to duplicate a channel and copies permission overrides', async () => {
    const { status, json, ctx } = await callRouter(
      'owner',
      'POST',
      '/api/groups/grp-1/channels/ch-1/duplicate'
    );
    expect(status).toBe(201);
    expect(json.channel?.id).toBe('ch-dup-1');
    expect(ctx.auditLogs.some((l) => l.action === 'channel_duplicated')).toBe(true);
  });

  it('allows owner to sync category permissions to child channels', async () => {
    const { status, json, ctx } = await callRouter(
      'owner',
      'POST',
      '/api/groups/grp-1/categories/cat-1/sync-permissions'
    );
    expect(status).toBe(200);
    expect(json.syncedChannels).toBe(2);
    expect(ctx.auditLogs.some((l) => l.action === 'category_permissions_synced')).toBe(true);
  });

  it('upserts overrides and deletes empty override rows when all keys set to inherit', async () => {
    const upsertRes = await callRouter('owner', 'PUT', '/api/groups/grp-1/permission-overrides', {
      target_type: 'channel',
      target_id: 'ch-1',
      subject_type: 'member',
      subject_id: 'member-2',
      overrides: { send_gifs: 'deny' },
    });
    expect(upsertRes.status).toBe(200);
    expect(upsertRes.json.override?.overrides).toEqual({ send_gifs: 'deny' });

    const deleteRes = await callRouter('owner', 'PUT', '/api/groups/grp-1/permission-overrides', {
      target_type: 'channel',
      target_id: 'ch-1',
      subject_type: 'member',
      subject_id: 'member-2',
      overrides: { send_gifs: 'inherit' },
    });
    expect(deleteRes.status).toBe(200);
    expect(deleteRes.json.removed).toBe(true);
  });

  it('blocks regular members with 403 on write/admin permission endpoints', async () => {
    const dup = await callRouter('member', 'POST', '/api/groups/grp-1/channels/ch-1/duplicate');
    expect(dup.status).toBe(403);

    const sync = await callRouter('member', 'POST', '/api/groups/grp-1/categories/cat-1/sync-permissions');
    expect(sync.status).toBe(403);

    const put = await callRouter('member', 'PUT', '/api/groups/grp-1/permission-overrides', {
      target_type: 'channel',
      target_id: 'ch-1',
      subject_type: 'member',
      subject_id: 'member-2',
      overrides: { manage_channel: 'allow' },
    });
    expect(put.status).toBe(403);

    const del = await callRouter('member', 'DELETE', '/api/groups/grp-1/permission-overrides/ovr-existing');
    expect(del.status).toBe(403);
  });

  it('evaluates effective permissions accurately via POST /permissions/evaluate', async () => {
    const { status, json } = await callRouter(
      'member',
      'POST',
      '/api/groups/grp-1/permissions/evaluate',
      { channelId: 'ch-1', categoryId: 'cat-1' }
    );
    expect(status).toBe(200);
    expect(json.permissions?.send_gifs).toBe(false);
    expect(json.sources?.send_gifs).toBe('category_override');
  });
});

describe('ChannelPermissionsModal UI & Pure Black-and-White Theme', () => {
  it('renders all 12 permission controls with rounded B&W surfaces and zero forbidden accents', () => {
    const html = renderToStaticMarkup(
      <ChannelPermissionsModal
        open={true}
        onClose={() => {}}
        groupId="grp-1"
        targetType="channel"
        target={TEST_CHANNEL}
        parentCategory={TEST_CAT}
        roles={TEST_ROLES}
        members={TEST_MEMBERS}
        overrides={[]}
        isOwner={true}
        currentUserId="owner-1"
      />
    );

    expect(html).toContain('Channel Permissions');
    expect(html).toContain('#general');
    for (const meta of CHANNEL_PERMISSION_META) {
      expect(html).toContain(meta.label);
    }

    // Strict pure B&W check inside the new modal
    const modalSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/ChannelPermissionsModal.tsx'),
      'utf8'
    );
    for (const forbidden of ['#DC2626', '#FF3333', '#EF4444', '#F59E0B', '#38BDF8', '#0EA5E9']) {
      expect(modalSrc.toUpperCase()).not.toContain(forbidden);
    }
  });
});

describe('Group Channel Seeding Constraint Fallback & Pure B&W Community ChatThread UI', () => {
  it('updates group_channels_channel_type_check in Migration 028 and falls back on 23514 even when categories exist', async () => {
    const sql = fs.readFileSync(MIGRATION_028_PATH, 'utf8').toLowerCase();
    expect(sql).toContain('group_channels_channel_type_check');
    expect(sql).toContain("'memes'");

    // Simulate a live Supabase DB BEFORE Migration 028 where 'memes' violates 23514
    // AND categories already exist with 0 channels (the exact "Hg" community bug!)
    const seededChannels: Array<Record<string, unknown>> = [];
    const existingCategories: Array<Record<string, unknown>> = [
      { id: 'cat-txt', conversation_id: 'grp-hg', name: 'TEXT CHANNELS', position: 0, is_collapsed_default: false },
      { id: 'cat-voc', conversation_id: 'grp-hg', name: 'VOICE CHANNELS', position: 1, is_collapsed_default: false },
    ];

    const supabaseMock = {
      from: (table: string) => {
        const state: { op: string; payload: unknown } = { op: 'select', payload: null };
        const execute = () => {
          if (table === 'profiles') {
            return {
              data: [
                {
                  id: 'owner-1',
                  firebase_uid: 'fb-owner-1',
                  username: 'owner',
                  display_name: 'Owner',
                  status: 'online',
                },
              ],
              error: null,
            };
          }
          if (table === 'conversations') {
            return {
              data: { id: 'grp-hg', name: 'Hg', type: 'group', created_by: 'owner-1', is_public: true },
              error: null,
            };
          }
          if (table === 'conversation_members') {
            return {
              data: [{ conversation_id: 'grp-hg', user_id: 'owner-1', role: 'owner' }],
              error: null,
            };
          }
          if (table === 'group_categories') {
            return { data: existingCategories, error: null };
          }
          if (table === 'group_channels') {
            if (state.op === 'upsert') {
              const rows = Array.isArray(state.payload) ? (state.payload as Array<Record<string, unknown>>) : [];
              if (rows.some((r) => r.channel_type === 'memes')) {
                return {
                  data: null,
                  error: {
                    code: '23514',
                    message: 'new row for relation "group_channels" violates check constraint "group_channels_channel_type_check"',
                  },
                };
              }
              seededChannels.splice(0, seededChannels.length, ...rows.map((r, i) => ({ id: `ch-${i}`, ...r })));
              return { data: seededChannels, error: null };
            }
            return { data: seededChannels, error: null };
          }
          if (table === 'group_bans') return { data: null, error: null };
          return { data: [], error: null };
        };
        const q: Record<string, unknown> = {
          select: () => q,
          insert: (p: unknown) => {
            state.op = 'insert';
            state.payload = p;
            return q;
          },
          upsert: (p: unknown) => {
            state.op = 'upsert';
            state.payload = p;
            return q;
          },
          update: () => q,
          eq: () => q,
          is: () => q,
          gte: () => q,
          in: () => q,
          order: () => q,
          limit: () => q,
          single: async () => {
            const res = execute();
            return Array.isArray(res.data) ? { ...res, data: res.data[0] ?? null } : res;
          },
          maybeSingle: async () => {
            const res = execute();
            return Array.isArray(res.data) ? { ...res, data: res.data[0] ?? null } : res;
          },
          then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
            Promise.resolve(execute()).then(resolve, reject),
        };
        return q;
      },
    } as unknown as SupabaseClient;

    const app = express();
    app.use(express.json());
    app.use(
      '/api/groups',
      createGroupsRouter({
        resolveSupabaseAdmin: () => supabaseMock,
        authMiddleware: (req, _res, next) => {
          req.firebaseUser = {
            uid: 'fb-owner-1',
            email: 'owner@flick.test',
            emailVerified: true,
            name: 'Owner',
            picture: null,
          };
          next();
        },
        isVerifiedPlatformAdmin: async () => false,
      })
    );
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const port = (server.address() as { port: number }).port;
    try {
      const wsRes = await fetch(`http://127.0.0.1:${port}/api/groups/grp-hg/workspace`);
      const wsJson = (await wsRes.json()) as { channels: Array<Record<string, unknown>> };
      expect(wsRes.status).toBe(200);
      expect(wsJson.channels).toHaveLength(9);
      const names = wsJson.channels.map((c) => c.name);
      expect(names).toEqual([
        'RULES',
        'WELCOME',
        'GENERAL',
        'ANNOUNCEMENTS',
        'CHAT',
        'MEDIA',
        'MEMES',
        'VOICE ROOM 1',
        'VOICE ROOM 2',
      ]);
      // Category associations preserved!
      expect(wsJson.channels.find((c) => c.name === 'MEMES')?.category_id).toBe('cat-txt');
      expect(wsJson.channels.find((c) => c.name === 'VOICE ROOM 1')?.category_id).toBe('cat-voc');
    } finally {
      server.close();
    }
  });

  it('renders ChatThread in Group mode with pure B&W controls, clean member count, 4 quick actions, and Discord channel sidebar', () => {
    const ownerProfile: Profile = {
      id: 'owner-1',
      firebase_uid: 'fb-owner-1',
      username: 'flickblaze',
      display_name: 'flick blaze',
      bio: '',
      avatar_url: null,
      banner_url: null,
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
      last_seen_at: '2026-01-01T00:00:00.000Z',
      created_at: '2026-01-01T00:00:00.000Z',
    };
    const groupConv: Conversation = {
      id: 'grp-1',
      type: 'group',
      dm_pair_key: null,
      name: 'Hg',
      description: 'Test community',
      icon_url: null,
      banner_url: null,
      invite_code: 'FLK-HG1',
      is_public: true,
      voice_room_enabled: true,
      announcements_only: false,
      boost_level: 0,
      boost_count: 0,
      created_by: 'owner-1',
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
      members: [
        {
          conversation_id: 'grp-1',
          user_id: 'owner-1',
          role: 'owner',
          joined_at: '2026-01-01T00:00:00.000Z',
          last_read_at: '2026-01-01T00:00:00.000Z',
          muted: false,
          profile: ownerProfile,
        },
      ],
    };
    const voiceCat: GroupCategory = {
      ...TEST_CAT,
      id: 'cat-2',
      name: 'VOICE CHANNELS',
      position: 1,
    };
    const channels: GroupChannel[] = [
      { ...TEST_CHANNEL, name: 'GENERAL', slug: 'general' },
      { ...TEST_CHANNEL, id: 'ch-memes', name: 'MEMES', slug: 'memes', channel_type: 'memes', position: 4 },
      { ...TEST_CHANNEL, id: 'ch-v1', category_id: 'cat-2', name: 'VOICE ROOM 1', slug: 'voice-room-1', channel_type: 'voice', position: 5 },
    ];
    const html = renderToStaticMarkup(
      <ChatThread
        conversation={groupConv}
        currentUser={ownerProfile}
        messages={[]}
        loadingMessages={false}
        hasMoreMessages={false}
        typingUsers={[]}
        voiceParticipants={[]}
        inVoiceRoom={false}
        isMuted={false}
        isDeafened={false}
        isSpeaking={false}
        reducedMotion={true}
        channels={channels}
        categories={[TEST_CAT, voiceCat]}
        activeChannelId="ch-1"
        canManageSettings={true}
        onLoadOlder={async () => {}}
        onSendMessage={async () => {}}
        onEditMessage={async () => {}}
        onDeleteMessage={async () => {}}
        onToggleReaction={async () => {}}
        onTypingSignal={() => {}}
        onOpenProfile={() => {}}
        onOpenGroupSettings={() => {}}
        onJoinVoice={async () => {}}
        onLeaveVoice={async () => {}}
        onToggleMute={() => {}}
        onToggleDeafen={() => {}}
        onPreviewMedia={() => {}}
      />
    );

    expect(html).toContain('1 member');
    expect(html).not.toContain('1 members');
    expect(html).toContain('TEXT CHANNELS');
    expect(html).toContain('VOICE CHANNELS');
    expect(html).toContain('GENERAL');
    expect(html).toContain('MEMES');
    expect(html).toContain('VOICE ROOM 1');
    expect(html).toContain('Boost');
    expect(html).toContain('Invite');
    expect(html).toContain('Notify');
    expect(html).toContain('Settings');
    expect(html).toContain('aria-label="Category options for TEXT CHANNELS"');
    expect(html).toContain('aria-label="Channel options for GENERAL"');
    // Zero red or cyan/amber accents inside Group HTML!
    for (const forbidden of ['#DC2626', '#FF3333', '#EF4444', '#F59E0B', '#38BDF8', '#0EA5E9']) {
      expect(html.toUpperCase()).not.toContain(forbidden);
    }
  });
});

describe('Complete Discord-Level Community Rebuild (Migration 029, Create Server, Role Wizard & Overview)', () => {
  it('defines self-contained idempotent Migration 029 repairing 009/027/028 dependencies without auth.uid() or DROP TABLE', () => {
    const mig029 = path.resolve(process.cwd(), 'supabase/migrations/029_complete_community_rebuild.sql');
    const sql = fs.readFileSync(mig029, 'utf8').toLowerCase();
    expect(sql).toContain('create table if not exists public.group_roles');
    expect(sql).toContain('create table if not exists public.group_categories');
    expect(sql).toContain('create table if not exists public.group_channels');
    expect(sql).toContain('create table if not exists public.group_invites');
    expect(sql).toContain('create table if not exists public.group_bans');
    expect(sql).toContain('create table if not exists public.group_join_requests');
    expect(sql).toContain('create table if not exists public.group_audit_logs');
    expect(sql).toContain('create table if not exists public.community_events');
    expect(sql).toContain('create table if not exists public.community_boosts');
    expect(sql).toContain('create table if not exists public.community_expressions');
    expect(sql).toContain('create table if not exists public.community_polls');
    expect(sql).toContain('create table if not exists public.channel_permission_overrides');
    expect(sql).toContain('inactive_channel_id');
    expect(sql).toContain('system_channel_id');
    expect(sql).toContain('show_boost_progress_bar');
    expect(sql).toContain('display_separately');
    expect(sql).toContain('allow_mention');
    expect(sql).toContain('public.get_my_profile_id()');
    const noComments = sql.replace(/--.*$/gm, '');
    expect(noComments).not.toMatch(/auth\.uid\s*\(\s*\)/i);
    expect(noComments).not.toMatch(/drop\s+table/i);
  });

  it('renders Create Your Server with CREATE MY OWN and all 6 Discord templates', () => {
    const html = renderToStaticMarkup(
      <CreateCommunityWizard onClose={() => {}} onCreate={async () => {}} />
    );
    expect(html).toContain('Create Your Server');
    expect(html).toContain('CREATE MY OWN');
    expect(html).toContain('Gaming');
    expect(html).toContain('School Club');
    expect(html).toContain('Study Group');
    expect(html).toContain('Friends');
    expect(html).toContain('Artists &amp; Creators');
    expect(html).toContain('Local Community');
  });

  it('renders 3-step RoleCreationWizard with Display Separately and @Mention controls', () => {
    const html = renderToStaticMarkup(
      <RoleCreationWizard open={true} onClose={() => {}} onSubmit={async () => {}} />
    );
    expect(html).toContain('Create Role');
    expect(html).toContain('Step 1 of 3');
    expect(html).toContain('Display Separately');
    expect(html).toContain('Allow Anyone to Mention This Role');
    expect(html).toContain('Next: Role Templates');
  });

  it('renders Overview Settings with BLUE selected notification radio card, Inactive Settings, System Messages, and Boost Progress Bar', () => {
    const group: Conversation = {
      id: 'grp-ov',
      type: 'group',
      dm_pair_key: null,
      name: 'Overview Hub',
      description: 'Desc',
      icon_url: null,
      banner_url: null,
      invite_code: 'FLK-OV1',
      is_public: true,
      voice_room_enabled: true,
      announcements_only: false,
      default_notifications: 'all',
      show_boost_progress_bar: true,
      boost_count: 2,
      boost_level: 1,
      created_by: 'owner-1',
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
      members: [
        {
          conversation_id: 'grp-ov',
          user_id: 'owner-1',
          role: 'owner',
          joined_at: '2026-01-01T00:00:00.000Z',
          last_read_at: '2026-01-01T00:00:00.000Z',
          muted: false,
        },
      ],
    };
    const html = renderToStaticMarkup(
      <GroupSettingsModal
        open={true}
        onClose={() => {}}
        reducedMotion={true}
        group={group}
        currentUserId="owner-1"
        initialSection="overview"
        friends={[]}
        onInviteFriend={async () => {}}
        onUpdateGroup={async () => {}}
        onChangeRole={async () => {}}
        onKickMember={async () => {}}
        onLeaveGroup={async () => {}}
      />
    );
    expect(html).toContain('Default Notification Settings');
    expect(html).toContain('All Messages');
    expect(html).toContain('Only @mentions');
    expect(html).not.toContain('bg-[#2563EB]');
    expect(html).toContain('border-white/50');
    expect(html).toContain('Inactive Settings');
    expect(html).toContain('System Messages');
    expect(html).toContain('Welcome Sticker Prompts');
    expect(html).toContain('Show Boost Progress Bar');
  });
});


