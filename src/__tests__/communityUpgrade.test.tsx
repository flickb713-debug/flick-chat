import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  ALL_PERMISSION_KEYS,
  computeBoostLevel,
  computeEffectivePermissions,
  createGroupsRouter,
  DEFAULT_ROLE_PERMISSIONS,
  isMissingMigration027Error,
} from '../../server/groupsRouter';
import { CommunityEventsModal } from '../components/CommunityEventsModal';
import { CommunityOverviewModal } from '../components/CommunityOverviewModal';
import { CreateCommunityWizard } from '../components/CreateCommunityWizard';
import { GroupSettingsModal } from '../components/GroupSettingsModal';
import type { Conversation } from '../types/flick';

const BASE_GROUP: Conversation = {
  id: 'grp-community-1',
  name: 'Alpha Gaming Hub',
  type: 'group',
  dm_pair_key: null,
  description: 'Competitive squad and community hangout',
  icon_url: null,
  banner_url: null,
  invite_code: 'FLK-ALPHA1',
  is_public: true,
  voice_room_enabled: true,
  announcements_only: false,
  created_by: 'owner-1',
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-02T00:00:00.000Z',
  boost_count: 4,
  boost_level: 1,
  member_rules: 'Respect every player and keep channels clean.',
  members: [
    {
      conversation_id: 'grp-community-1',
      user_id: 'owner-1',
      role: 'owner',
      joined_at: '2026-01-01T00:00:00.000Z',
      last_read_at: '2026-01-02T00:00:00.000Z',
      muted: false,
      profile: {
        id: 'owner-1',
        username: 'alphaowner',
        display_name: 'Alpha Owner',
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
      },
    },
    {
      conversation_id: 'grp-community-1',
      user_id: 'member-2',
      role: 'member',
      joined_at: '2026-01-01T00:00:00.000Z',
      last_read_at: '2026-01-02T00:00:00.000Z',
      muted: false,
      profile: {
        id: 'member-2',
        username: 'rookie',
        display_name: 'Rookie Player',
        bio: '',
        avatar_url: null,
        banner_url: null,
        gender: 'prefer_not_to_say',
        status: 'offline',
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
      },
    },
  ],
  channels: [],
};

function createStubSupabase(opts: { role: 'owner' | 'admin' | 'member' }) {
  const userId = opts.role === 'owner' ? 'owner-1' : opts.role === 'admin' ? 'admin-1' : 'member-2';
  const makeQuery = (table: string) => {
    const state: { eqs: Record<string, unknown> } = { eqs: {} };
    const resolveData = () => {
      if (table === 'conversations') {
        return {
          data: {
            id: 'grp-community-1',
            name: 'Alpha Gaming Hub',
            type: 'group',
            is_public: true,
            created_by: 'owner-1',
            invite_code: 'FLK-ALPHA1',
            member_rules: 'Be respectful.',
            boost_count: 4,
            boost_level: 1,
          },
          error: null,
        };
      }
      if (table === 'conversation_members') {
        if (state.eqs.user_id) {
          return {
            data: {
              conversation_id: 'grp-community-1',
              user_id: userId,
              role: opts.role,
              custom_role_id: null,
              is_muted: false,
            },
            error: null,
          };
        }
        return {
          data: [
            { conversation_id: 'grp-community-1', user_id: 'owner-1', role: 'owner' },
            { conversation_id: 'grp-community-1', user_id: userId, role: opts.role },
          ],
          error: null,
        };
      }
      if (table === 'group_bans') {
        return { data: null, error: null };
      }
      return { data: [], error: null };
    };

    const builder: Record<string, unknown> = {
      select: () => builder,
      eq: (col: string, val: unknown) => {
        state.eqs[col] = val;
        return builder;
      },
      is: () => builder,
      or: () => builder,
      order: () => builder,
      limit: () => builder,
      insert: () => builder,
      update: () => builder,
      delete: () => builder,
      single: async () => resolveData(),
      maybeSingle: async () => resolveData(),
      then: (resolve: (value: unknown) => unknown, reject: (err: unknown) => unknown) =>
        Promise.resolve(resolveData()).then(resolve, reject),
    };
    return builder;
  };

  return {
    from: (table: string) => makeQuery(table),
  };
}

async function runExpressRequest(
  app: express.Express,
  method: string,
  urlPath: string,
  body?: unknown,
  token = 'tok-member'
): Promise<{ status: number; json: Record<string, unknown> }> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    const res = await fetch(`http://127.0.0.1:${port}${urlPath}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: res.status, json };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('Community & Group System Upgrade', () => {
  it('defines all RBAC permission keys including extended canonical permissions and computes boost levels accurately', () => {
    expect(ALL_PERMISSION_KEYS).toHaveLength(44);
    expect(ALL_PERMISSION_KEYS).toContain('create_polls');
    expect(ALL_PERMISSION_KEYS).toContain('manage_polls');
    expect(ALL_PERMISSION_KEYS).toContain('manage_categories');
    expect(ALL_PERMISSION_KEYS).toContain('create_channels');
    expect(ALL_PERMISSION_KEYS).toContain('delete_channels');
    expect(ALL_PERMISSION_KEYS).toContain('manage_community');
    expect(ALL_PERMISSION_KEYS).toContain('manage_banner');
    expect(ALL_PERMISSION_KEYS).toContain('manage_logo');
    expect(ALL_PERMISSION_KEYS).toContain('manage_invites');
    expect(ALL_PERMISSION_KEYS).toContain('manage_events');
    expect(ALL_PERMISSION_KEYS).toContain('manage_voice_rooms');
    expect(ALL_PERMISSION_KEYS).toContain('manage_automod');
    expect(ALL_PERMISSION_KEYS).toContain('manage_security');

    expect(computeBoostLevel(0)).toBe(0);
    expect(computeBoostLevel(1)).toBe(0);
    expect(computeBoostLevel(2)).toBe(1);
    expect(computeBoostLevel(4)).toBe(1);
    expect(computeBoostLevel(5)).toBe(2);
    expect(computeBoostLevel(6)).toBe(2);
    expect(computeBoostLevel(7)).toBe(3);
    expect(computeBoostLevel(30)).toBe(3);

    expect(
      isMissingMigration027Error({ message: 'relation "public.group_categories" does not exist' })
    ).toBe(true);
    expect(isMissingMigration027Error({ message: 'random failure' })).toBe(false);
  });

  it('grants owners all 25 permissions and restricts members while supporting legacy umbrellas', () => {
    const ownerPerms = computeEffectivePermissions({
      role: 'owner',
    });
    for (const key of ALL_PERMISSION_KEYS) {
      expect(ownerPerms[key]).toBe(true);
    }

    const memberPerms = computeEffectivePermissions({
      role: 'member',
    });
    expect(memberPerms.manage_security).toBe(false);
    expect(memberPerms.manage_automod).toBe(false);
    expect(memberPerms.manage_categories).toBe(false);
    expect(memberPerms.delete_channels).toBe(false);

    const legacyUmbrellaPerms = computeEffectivePermissions({
      role: 'member',
      customRoleRow: { permissions: { manage_channels: true } },
    });
    expect(legacyUmbrellaPerms.create_channels).toBe(true);
    expect(legacyUmbrellaPerms.delete_channels).toBe(true);
    expect(legacyUmbrellaPerms.manage_categories).toBe(true);
  });

  it('renders CreateCommunityWizard with heading and all 6 template cards', () => {
    const html = renderToStaticMarkup(
      React.createElement(CreateCommunityWizard, {
        onClose: () => {},
        onCreate: async () => {},
      })
    );
    expect(html).toContain('What would you like to create?');
    expect(html).toContain('TikTok-style Community');
    expect(html).toContain('Friends Group Chat');
    expect(html).toContain('Gaming Community');
    expect(html).toContain('Private Group');
    expect(html).toContain('Public Community');
    expect(html).toContain('Custom Community');
    expect(html).toContain('Continue');
  });

  it('hides Server ID when developerMode is false and shows it when developerMode is true', () => {
    const baseProps = {
      group: BASE_GROUP,
      myPermissions: DEFAULT_ROLE_PERMISSIONS.owner,
      isOwner: true,
      onlineCount: 1,
      totalMembers: 2,
      hideMutedChannels: false,
      onClose: () => {},
      onBoost: () => {},
      onInvite: () => {},
      onNotifications: () => {},
      onOpenSettings: () => {},
      onMarkAsRead: () => {},
      onCreateChannel: () => {},
      onCreateCategory: () => {},
      onCreateEvent: () => {},
      onEditProfile: () => {},
      onToggleHideMuted: () => {},
      onUpdatePrivacyToggle: () => {},
      onReportCommunity: () => {},
      onOpenSecurity: () => {},
    };

    const hiddenHtml = renderToStaticMarkup(
      React.createElement(CommunityOverviewModal, { ...baseProps, developerMode: false })
    );
    expect(hiddenHtml).not.toContain('Copy Server ID');
    expect(hiddenHtml).toContain('Alpha Gaming Hub');
    expect(hiddenHtml).toContain('Boost');
    expect(hiddenHtml).toContain('Invite');
    expect(hiddenHtml).toContain('Notifications');
    expect(hiddenHtml).toContain('Settings');
    expect(hiddenHtml).toContain('1 Online');
    expect(hiddenHtml).toContain('2 Members');

    const visibleHtml = renderToStaticMarkup(
      React.createElement(CommunityOverviewModal, { ...baseProps, developerMode: true })
    );
    expect(visibleHtml).toContain('Copy Server ID');
    expect(visibleHtml).toContain('grp-community-1');
  });

  it('renders CommunityEventsModal respecting canManageEvents', () => {
    const memberHtml = renderToStaticMarkup(
      React.createElement(CommunityEventsModal, {
        groupId: 'grp-community-1',
        groupName: 'Alpha Gaming Hub',
        canManageEvents: false,
        onClose: () => {},
      })
    );
    expect(memberHtml).toContain('Community Events');
    expect(memberHtml).toContain('Alpha Gaming Hub');
    expect(memberHtml).not.toContain('Create Event');

    const managerHtml = renderToStaticMarkup(
      React.createElement(CommunityEventsModal, {
        groupId: 'grp-community-1',
        groupName: 'Alpha Gaming Hub',
        canManageEvents: true,
        onClose: () => {},
      })
    );
    expect(managerHtml).toContain('Create Event');
  });

  it('preserves GroupSettingsModal sections and enforces read-only view for regular members', () => {
    const commonProps = {
      open: true,
      onClose: () => {},
      reducedMotion: true,
      group: BASE_GROUP,
      friends: [],
      onInviteFriend: async () => {},
      onUpdateGroup: async () => {},
      onChangeRole: async () => {},
      onKickMember: async () => {},
      onLeaveGroup: async () => {},
    };

    const ownerHtml = renderToStaticMarkup(
      React.createElement(GroupSettingsModal, {
        ...commonProps,
        currentUserId: 'owner-1',
        developerMode: true,
      })
    );
    expect(ownerHtml).toContain('Overview');
    expect(ownerHtml).toContain('Personalization');
    expect(ownerHtml).toContain('Server Template');
    expect(ownerHtml).toContain('Emoji');
    expect(ownerHtml).toContain('Stickers');
    expect(ownerHtml).toContain('Roles');
    expect(ownerHtml).toContain('Channels');
    expect(ownerHtml).toContain('Moderation');
    expect(ownerHtml).toContain('AutoMod');
    expect(ownerHtml).toContain('Bans');
    expect(ownerHtml).toContain('Security');
    expect(ownerHtml).toContain('Enable Community');
    expect(ownerHtml).toContain('Audit Log');
    expect(ownerHtml).toContain('Danger Zone');
    expect(ownerHtml).toContain('Save Group Settings');
    expect(ownerHtml).not.toContain('Read-only view');

    const memberHtml = renderToStaticMarkup(
      React.createElement(GroupSettingsModal, {
        ...commonProps,
        currentUserId: 'member-2',
        developerMode: false,
      })
    );
    expect(memberHtml).toContain('Read-only view');
  });

  it('enforces server-side RBAC on /commands endpoints', async () => {
    const app = express();
    app.use(express.json());
    const memberStub = createStubSupabase({ role: 'member' });
    app.use(
      '/api/groups',
      createGroupsRouter({
        resolveSupabaseAdmin: () => memberStub as never,
        authMiddleware: (req, _res, next) => {
          req.firebaseUser = {
            uid: 'fb-member-2',
            email: 'member@example.com',
            name: 'Rookie',
            picture: null,
            emailVerified: true,
          };
          next();
        },
        isVerifiedPlatformAdmin: async () => false,
      })
    );

    const helpRes = await runExpressRequest(app, 'POST', '/api/groups/grp-community-1/commands', {
      command: '/help',
    });
    expect(helpRes.status).toBe(200);
    expect(String(helpRes.json.message || '')).toContain('/help');
    expect(String(helpRes.json.message || '')).toContain('/ban');
    expect(String(helpRes.json.message || '')).toContain('/poll');

    const announceRes = await runExpressRequest(app, 'POST', '/api/groups/grp-community-1/commands', {
      command: '/announce Hello',
    });
    expect(announceRes.status).toBe(403);

    const clearRes = await runExpressRequest(app, 'POST', '/api/groups/grp-community-1/commands', {
      command: '/clear 5',
    });
    expect([400, 403]).toContain(clearRes.status);

    const slowRes = await runExpressRequest(app, 'POST', '/api/groups/grp-community-1/commands', {
      command: '/slowmode 10',
    });
    expect([400, 403]).toContain(slowRes.status);
  });

  it('keeps Migration 027 strictly non-destructive and idempotent', () => {
    const migrationPath = path.resolve('supabase/migrations/027_community_system_upgrade.sql');
    const sql = fs.readFileSync(migrationPath, 'utf8');
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.group_categories/i);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.community_events/i);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.community_event_rsvps/i);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.community_boosts/i);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.community_expressions/i);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.community_polls/i);
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS/i);
    expect(sql).not.toMatch(/DROP TABLE/i);
    expect(sql).not.toMatch(/TRUNCATE/i);
  });

  it('keeps pure black-and-white theme with zero crimson/red/sky hexes in community UI files', () => {
    const files = [
      'src/components/CreateCommunityWizard.tsx',
      'src/components/CommunityOverviewModal.tsx',
      'src/components/CommunityEventsModal.tsx',
      'src/components/GroupSettingsModal.tsx',
    ];
    for (const rel of files) {
      const content = fs.readFileSync(path.resolve(rel), 'utf8');
      expect(content, `${rel} should not contain crimson/red/amber/sky hex accents`).not.toMatch(
        /#(DC2626|FF3333|EF4444|F59E0B|38BDF8|0EA5E9)\b/i
      );
    }
  });

  it('renders CommunityOverviewModal as a draggable bottom sheet and hides owner/Settings controls from regular members', () => {
    const commonProps = {
      group: BASE_GROUP,
      onlineCount: 1,
      totalMembers: 2,
      developerMode: false,
      hideMutedChannels: false,
      events: [],
      onClose: () => {},
      onBoost: () => {},
      onInvite: () => {},
      onNotifications: () => {},
      onOpenSettings: () => {},
      onOpenEvents: () => {},
      onMarkAsRead: () => {},
      onCreateChannel: () => {},
      onCreateCategory: () => {},
      onCreateEvent: () => {},
      onEditProfile: () => {},
      onToggleHideMuted: () => {},
      onUpdatePrivacyToggle: () => {},
      onReportCommunity: () => {},
      onOpenSecurity: () => {},
    };

    const ownerHtml = renderToStaticMarkup(
      React.createElement(CommunityOverviewModal, {
        ...commonProps,
        myPermissions: DEFAULT_ROLE_PERMISSIONS.owner,
        isOwner: true,
      })
    );
    expect(ownerHtml).toContain('rounded-t-[30px]');
    expect(ownerHtml).toContain('Boost');
    expect(ownerHtml).toContain('Invite');
    expect(ownerHtml).toContain('Notifications');
    expect(ownerHtml).toContain('Settings');
    expect(ownerHtml).toContain('Mark As Read');
    expect(ownerHtml).toContain('Create Channel');
    expect(ownerHtml).toContain('Create Category');
    expect(ownerHtml).toContain('Create Event');
    expect(ownerHtml).toContain('Edit Per-server Profile');
    expect(ownerHtml).toContain('Hide Muted Channels');
    expect(ownerHtml).toContain('Allow Direct Messages');
    expect(ownerHtml).toContain('Allow Message Requests');
    expect(ownerHtml).toContain('Report Raid');
    expect(ownerHtml).toContain('Security Actions');
    expect(ownerHtml).not.toContain('Developer Mode');

    const devOwnerHtml = renderToStaticMarkup(
      React.createElement(CommunityOverviewModal, {
        ...commonProps,
        developerMode: true,
        myPermissions: DEFAULT_ROLE_PERMISSIONS.owner,
        isOwner: true,
      })
    );
    expect(devOwnerHtml).toContain('Developer Mode');
    expect(devOwnerHtml).toContain('Copy Server ID');

    const memberHtml = renderToStaticMarkup(
      React.createElement(CommunityOverviewModal, {
        ...commonProps,
        myPermissions: DEFAULT_ROLE_PERMISSIONS.member,
        isOwner: false,
      })
    );
    expect(memberHtml).toContain('rounded-t-[30px]');
    expect(memberHtml).toContain('Mark As Read');
    expect(memberHtml).toContain('Report Raid');
    expect(memberHtml).not.toContain('Create Channel');
    expect(memberHtml).not.toContain('Create Category');
    expect(memberHtml).not.toContain('Create Event');
    expect(memberHtml).not.toContain('Edit Per-server Profile');
    expect(memberHtml).not.toContain('Security Actions');
    expect(memberHtml).not.toContain('>Settings<');
  });

  it('renders Server Settings full-screen menu with all 5 grouped rounded card sections and all 19 rows for owner', () => {
    const html = renderToStaticMarkup(
      React.createElement(GroupSettingsModal, {
        open: true,
        onClose: () => {},
        reducedMotion: true,
        group: BASE_GROUP,
        currentUserId: 'owner-1',
        initialSection: 'menu',
        friends: [],
        onInviteFriend: async () => {},
        onUpdateGroup: async () => {},
        onChangeRole: async () => {},
        onKickMember: async () => {},
        onLeaveGroup: async () => {},
      })
    );
    expect(html).toContain('Server Settings');
    expect(html).toContain('rounded-[20px]');
    for (const heading of ['SETTINGS', 'EXPRESSION', 'PEOPLE', 'MODERATION', 'COMMUNITY']) {
      expect(html).toContain(heading);
    }
    for (const row of [
      'Overview',
      'Channels',
      'Integrations',
      'Server Tag',
      'Server Template',
      'Emoji',
      'Stickers',
      'Members',
      'Roles',
      'Invites',
      'Moderation',
      'AutoMod',
      'Audit Log',
      'Bans',
      'Security',
      'Enable Community',
      'Community Rules',
      'Welcome Screen',
      'Discovery',
    ]) {
      expect(html).toContain(row);
    }

    const memberMenuHtml = renderToStaticMarkup(
      React.createElement(GroupSettingsModal, {
        open: true,
        onClose: () => {},
        reducedMotion: true,
        group: BASE_GROUP,
        currentUserId: 'member-2',
        initialSection: 'menu',
        friends: [],
        onInviteFriend: async () => {},
        onUpdateGroup: async () => {},
        onChangeRole: async () => {},
        onKickMember: async () => {},
        onLeaveGroup: async () => {},
      })
    );
    expect(memberMenuHtml).toContain('Overview');
    expect(memberMenuHtml).toContain('Members');
    expect(memberMenuHtml).not.toContain('AutoMod');
    expect(memberMenuHtml).not.toContain('Server Tag');
    expect(memberMenuHtml).not.toContain('Audit Log');
  });

  it('creates default categories & all 7 channels using is_collapsed_default, enforces RBAC, supports move/rename/auto-heal, and persists across re-fetch', async () => {
    const db: Record<string, Array<Record<string, unknown>>> = {
      profiles: [{ id: 'owner-1', firebase_uid: 'fb-owner-1', display_name: 'Alpha Owner', username: 'alphaowner', status: 'online' }],
      conversations: [],
      conversation_members: [],
      group_roles: [],
      group_categories: [],
      group_channels: [],
      group_invites: [],
      group_bans: [],
      group_join_requests: [],
      group_reports: [],
      group_audit_logs: [],
      community_events: [],
      community_boosts: [],
      community_expressions: [],
      community_polls: [],
    };
    let seq = 1;
    let activeUid = 'owner-1';

    const createStrictSupabase = () => {
      const from = (table: string) => {
        const filters: Array<(row: Record<string, unknown>) => boolean> = [];
        let mode: 'select' | 'insert' | 'update' | 'delete' = 'select';
        let payload: unknown = null;
        let singleMode = false;
        let maybeSingleMode = false;
        let orderCol: string | null = null;
        let orderAsc = true;
        let limitNum: number | null = null;

        const exec = (): { data: unknown; error: { message: string } | null } => {
          const rows = db[table] ?? [];
          if (mode === 'insert') {
            const list = (Array.isArray(payload) ? payload : [payload]) as Array<Record<string, unknown>>;
            // Strictly enforce Migration 027 column name: reject `is_collapsed`!
            if (table === 'group_categories') {
              for (const item of list) {
                if ('is_collapsed' in item) {
                  return { data: null, error: { message: 'column "is_collapsed" of relation "group_categories" does not exist' } };
                }
              }
            }
            const inserted = list.map((item) => {
              const row = {
                id: (item.id as string) || `${table}-${seq++}`,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
                ...item,
              };
              rows.push(row);
              return row;
            });
            db[table] = rows;
            if (singleMode || maybeSingleMode) return { data: inserted[0] ?? null, error: null };
            return { data: inserted, error: null };
          }

          if (mode === 'update') {
            const patch = payload as Record<string, unknown>;
            if (table === 'group_categories' && 'is_collapsed' in patch) {
              return { data: null, error: { message: 'column "is_collapsed" of relation "group_categories" does not exist' } };
            }
            const matched = rows.filter((r) => filters.every((fn) => fn(r)));
            for (const r of matched) Object.assign(r, patch, { updated_at: new Date().toISOString() });
            if (singleMode || maybeSingleMode) return { data: matched[0] ?? null, error: null };
            return { data: matched, error: null };
          }

          if (mode === 'delete') {
            const kept = rows.filter((r) => !filters.every((fn) => fn(r)));
            db[table] = kept;
            return { data: [], error: null };
          }

          let out = rows.filter((r) => filters.every((fn) => fn(r)));
          if (orderCol) {
            const col = orderCol;
            out = [...out].sort((a, b) => {
              const av = Number(a[col] ?? 0);
              const bv = Number(b[col] ?? 0);
              return orderAsc ? av - bv : bv - av;
            });
          }
          if (limitNum !== null) out = out.slice(0, limitNum);
          if (singleMode) {
            if (!out[0]) return { data: null, error: { message: 'not found' } };
            return { data: out[0], error: null };
          }
          if (maybeSingleMode) return { data: out[0] ?? null, error: null };
          return { data: out, error: null };
        };

        const b: Record<string, unknown> = {
          select: () => b,
          insert: (v: unknown) => {
            mode = 'insert';
            payload = v;
            return b;
          },
          upsert: (v: unknown) => {
            mode = 'insert';
            payload = v;
            return b;
          },
          update: (v: unknown) => {
            mode = 'update';
            payload = v;
            return b;
          },
          delete: () => {
            mode = 'delete';
            return b;
          },
          eq: (col: string, val: unknown) => {
            filters.push((r) => r[col] === val);
            return b;
          },
          neq: (col: string, val: unknown) => {
            filters.push((r) => r[col] !== val);
            return b;
          },
          gte: (col: string, val: unknown) => {
            filters.push((r) => String(r[col] ?? '') >= String(val ?? ''));
            return b;
          },
          gt: (col: string, val: unknown) => {
            filters.push((r) => String(r[col] ?? '') > String(val ?? ''));
            return b;
          },
          lte: (col: string, val: unknown) => {
            filters.push((r) => String(r[col] ?? '') <= String(val ?? ''));
            return b;
          },
          lt: (col: string, val: unknown) => {
            filters.push((r) => String(r[col] ?? '') < String(val ?? ''));
            return b;
          },
          in: (col: string, vals: unknown[]) => {
            filters.push((r) => vals.includes(r[col]));
            return b;
          },
          is: (col: string, val: unknown) => {
            filters.push((r) => (r[col] ?? null) === val);
            return b;
          },
          or: () => b,
          order: (col: string, opts?: { ascending?: boolean }) => {
            orderCol = col;
            orderAsc = opts?.ascending !== false;
            return b;
          },
          limit: (n: number) => {
            limitNum = n;
            return b;
          },
          single: async () => {
            singleMode = true;
            return exec();
          },
          maybeSingle: async () => {
            maybeSingleMode = true;
            return exec();
          },
          then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
            Promise.resolve(exec()).then(resolve, reject),
        };
        return b;
      };
      return { from };
    };

    const app = express();
    app.use(express.json());
    app.use(
      '/api/groups',
      createGroupsRouter({
        resolveSupabaseAdmin: () => createStrictSupabase() as never,
        authMiddleware: (req, _res, next) => {
          req.firebaseUser = {
            uid: activeUid === 'owner-1' ? 'fb-owner-1' : 'fb-member-2',
            email: activeUid === 'owner-1' ? 'owner@example.com' : 'member@example.com',
            name: activeUid === 'owner-1' ? 'Owner' : 'Member',
            picture: null,
            emailVerified: true,
          };
          next();
        },
        isVerifiedPlatformAdmin: async () => false,
      })
    );

    // 1. Create a new community as owner
    const createRes = await runExpressRequest(app, 'POST', '/api/groups', {
      name: 'FLICK Squad',
      description: 'New community',
      isPublic: true,
    });
    expect(createRes.status).toBe(201);
    const convId = String(createRes.json.conversationId);
    expect(convId).toBeTruthy();

    // 2. Confirm default categories & all 7 default channels were created
    const catNames = db.group_categories.map((c) => String(c.name).toUpperCase());
    expect(catNames).toContain('TEXT CHANNELS');
    expect(catNames).toContain('VOICE CHANNELS');
    const chNames = db.group_channels.map((c) => String(c.name).toUpperCase());
    expect(chNames).toEqual(
      expect.arrayContaining([
        'GENERAL',
        'ANNOUNCEMENTS',
        'CHAT',
        'MEDIA',
        'MEMES',
        'VOICE ROOM 1',
        'VOICE ROOM 2',
      ])
    );

    // 4. Create a new category & channel as owner
    const newCatRes = await runExpressRequest(app, 'POST', `/api/groups/${convId}/categories`, {
      name: 'EVENTS ZONE',
    });
    expect(newCatRes.status).toBe(201);
    const newCatId = String((newCatRes.json.category as Record<string, unknown>).id);

    const newChRes = await runExpressRequest(app, 'POST', `/api/groups/${convId}/channels`, {
      name: 'tournaments',
      description: 'Tournament brackets',
      channel_type: 'text',
      category_id: newCatId,
      is_private: true,
      allowed_role_ids: ['role-1'],
    });
    expect(newChRes.status).toBe(201);
    const newChId = String((newChRes.json.channel as Record<string, unknown>).id);

    // 5. Move channel to another category & update channel_type
    const textCatId = String(
      db.group_categories.find((c) => String(c.name).toUpperCase() === 'TEXT CHANNELS')?.id
    );
    const moveRes = await runExpressRequest(
      app,
      'PATCH',
      `/api/groups/${convId}/channels/${newChId}`,
      {
        category_id: textCatId,
        channel_type: 'announcement',
      }
    );
    expect(moveRes.status).toBe(200);
    expect((moveRes.json.channel as Record<string, unknown>).category_id).toBe(textCatId);
    expect((moveRes.json.channel as Record<string, unknown>).channel_type).toBe('announcement');

    // Toggle collapse using is_collapsed_default
    const collapseRes = await runExpressRequest(
      app,
      'PATCH',
      `/api/groups/${convId}/categories/${newCatId}`,
      { is_collapsed_default: true }
    );
    expect(collapseRes.status).toBe(200);
    expect((collapseRes.json.category as Record<string, unknown>).is_collapsed_default).toBe(true);

    // 6. Simulate restart: re-fetch workspace and confirm persistence
    const wsRes = await runExpressRequest(app, 'GET', `/api/groups/${convId}/workspace`);
    expect(wsRes.status).toBe(200);
    const wsCats = wsRes.json.categories as Array<Record<string, unknown>>;
    const wsChs = wsRes.json.channels as Array<Record<string, unknown>>;
    expect(wsCats.some((c) => c.name === 'EVENTS ZONE' && c.is_collapsed_default === true)).toBe(true);
    expect(wsChs.some((c) => c.id === newChId && c.category_id === textCatId)).toBe(true);

    // Auto-heal check: if categories are cleared, GET /workspace restores defaults for owner
    db.group_categories = [];
    db.group_channels = [];
    const healRes = await runExpressRequest(app, 'GET', `/api/groups/${convId}/workspace`);
    expect(healRes.status).toBe(200);
    expect((healRes.json.categories as Array<Record<string, unknown>>).length).toBeGreaterThanOrEqual(2);
    expect((healRes.json.channels as Array<Record<string, unknown>>).length).toBeGreaterThanOrEqual(7);

    // 7. Confirm regular member cannot create categories or move channels
    db.profiles.push({
      id: 'member-2',
      firebase_uid: 'fb-member-2',
      display_name: 'Rookie',
      username: 'rookie',
      status: 'online',
    });
    db.conversation_members.push({
      conversation_id: convId,
      user_id: 'member-2',
      role: 'member',
      custom_role_id: null,
      is_muted: false,
    });
    activeUid = 'member-2';

    const memCatRes = await runExpressRequest(app, 'POST', `/api/groups/${convId}/categories`, {
      name: 'HACKED',
    });
    expect(memCatRes.status).toBe(403);

    const firstChId = String(db.group_channels[0].id);
    const memMoveRes = await runExpressRequest(
      app,
      'PATCH',
      `/api/groups/${convId}/channels/${firstChId}`,
      { name: 'hijacked' }
    );
    expect(memMoveRes.status).toBe(403);
  });
});

