import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  normalizeNotificationPayload,
  resolveNotificationTarget,
  capturePendingNotification,
  consumePendingNotification,
  resetNotificationDeepLinkForTests,
} from '../lib/notificationDeepLink';
import {
  isPushNotificationPrefEnabled,
  formatPushNotificationBody,
} from '../../server/pushService';
import {
  normalizePollOptionsInput,
  computeExpiresAt,
} from '../../server/pollsRouter';
import { resolveChannelPermissions } from '../lib/channelPermissions';
import { NotificationsView } from '../components/NotificationsView';
import type { AppNotification } from '../types/flick';

const ROOT = process.cwd();

describe('Poll & Global Notification System', () => {
  beforeEach(() => {
    resetNotificationDeepLinkForTests();
  });

  describe('Android & Deep-Link Notification Routing', () => {
    it('normalizes and resolves poll notification payloads including pollId and channelId', () => {
      const payload = normalizeNotificationPayload({
        type: 'poll',
        pollId: '11111111-1111-4111-8111-111111111111',
        conversationId: '22222222-2222-4222-8222-222222222222',
        channelId: '33333333-3333-4333-8333-333333333333',
      });
      expect(payload).not.toBeNull();
      expect(payload?.pollId).toBe('11111111-1111-4111-8111-111111111111');
      expect(payload?.channelId).toBe('33333333-3333-4333-8333-333333333333');

      const target = resolveNotificationTarget(payload);
      expect(target).toEqual({
        kind: 'poll',
        pollId: '11111111-1111-4111-8111-111111111111',
        conversationId: '22222222-2222-4222-8222-222222222222',
        channelId: '33333333-3333-4333-8333-333333333333',
      });
    });

    it('resolves official owner poll announcements from snake_case Android extras', () => {
      const captured = capturePendingNotification({
        type: 'poll_announcement',
        poll_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        idempotencyKey: 'poll:aaaaaaaa:user1',
      });
      expect(captured).not.toBeNull();
      const consumed = consumePendingNotification();
      expect(consumed?.pollId).toBe('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
      expect(resolveNotificationTarget(consumed)).toEqual({
        kind: 'poll',
        pollId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        conversationId: null,
        channelId: null,
      });
      expect(
        capturePendingNotification({
          type: 'poll_announcement',
          poll_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          idempotencyKey: 'poll:aaaaaaaa:user1',
        })
      ).toBeNull();
    });

    it('registers flick_polls high-importance channel and forwards pollId/channelId in MainActivity.java', () => {
      const java = fs.readFileSync(
        path.join(ROOT, 'android/app/src/main/java/com/flickchat/app/MainActivity.java'),
        'utf8'
      );
      expect(java).toContain('"flick_polls"');
      expect(java).toContain('extras.getString("pollId"');
      expect(java).toContain('extras.getString("channelId"');
      expect(java).toContain('json.put("pollId", pollId)');
      expect(java).toContain('json.put("channelId", channelId)');
    });
  });

  describe('Push Service Preferences & Privacy', () => {
    it('respects user poll and system notification preferences', () => {
      expect(isPushNotificationPrefEnabled({}, 'poll')).toBe(true);
      expect(isPushNotificationPrefEnabled({ polls: true, system: true }, 'poll')).toBe(true);
      expect(isPushNotificationPrefEnabled({ polls: false, system: true }, 'poll')).toBe(false);
      expect(isPushNotificationPrefEnabled({ polls: true, system: false }, 'poll')).toBe(false);
    });

    it('masks poll push body when hide_preview is enabled', () => {
      expect(formatPushNotificationBody('Secret poll topic', { hide_preview: true }, 'poll')).toBe(
        'New poll available — tap to vote'
      );
      expect(formatPushNotificationBody('Favorite map?', { hide_preview: false }, 'poll')).toBe(
        'Favorite map?'
      );
    });
  });

  describe('Poll Input Validation & Server Permissions', () => {
    it('validates and deduplicates poll options', () => {
      expect(normalizePollOptionsInput(['Yes']).error).toBeTruthy();
      expect(normalizePollOptionsInput(['Alpha', 'alpha']).error).toBeTruthy();
      expect(
        normalizePollOptionsInput(['  Option A  ', 'Option B', 'option b', ''])
      ).toMatchObject({ options: ['Option A', 'Option B'] });
      const eleven = Array.from({ length: 11 }, (_, i) => `Opt ${i + 1}`);
      expect(normalizePollOptionsInput(eleven).error).toBeTruthy();
    });

    it('computes safe expiration timestamps', () => {
      expect(computeExpiresAt(0, null)).toBeNull();
      const exp = computeExpiresAt(60, null);
      expect(exp).not.toBeNull();
      expect(new Date(exp!).getTime()).toBeGreaterThan(Date.now() + 55 * 60_000);
    });

    it('enforces role and channel-level create_polls overrides', () => {
      const base = resolveChannelPermissions({
        isOwner: false,
        userId: 'u1',
        roleSlugs: ['member'],
        rolePermissions: { create_polls: true, send_messages: true },
        channel: { id: 'c1', is_readonly: false },
        overrides: [],
      });
      expect(base.permissions.create_polls).toBe(true);

      const readonlyCh = resolveChannelPermissions({
        isOwner: false,
        userId: 'u1',
        roleSlugs: ['member'],
        rolePermissions: { create_polls: true, send_messages: true },
        channel: { id: 'c1', is_readonly: true },
        overrides: [],
      });
      expect(readonlyCh.permissions.create_polls).toBe(false);

      const roleDenied = resolveChannelPermissions({
        isOwner: false,
        userId: 'u1',
        roleSlugs: ['member', 'vip'],
        rolePermissions: { create_polls: true, send_messages: true },
        channel: { id: 'c1', is_readonly: false },
        overrides: [
          {
            id: 'ov1',
            conversation_id: 'g1',
            target_type: 'channel',
            target_id: 'c1',
            subject_type: 'role',
            subject_id: 'member',
            overrides: { create_polls: 'deny' },
          },
          {
            id: 'ov2',
            conversation_id: 'g1',
            target_type: 'channel',
            target_id: 'c1',
            subject_type: 'role',
            subject_id: 'vip',
            overrides: { create_polls: 'allow' },
          },
        ],
      });
      expect(roleDenied.permissions.create_polls).toBe(false);

      const ownerBypass = resolveChannelPermissions({
        isOwner: true,
        userId: 'owner1',
        roleSlugs: ['owner'],
        rolePermissions: {},
        channel: { id: 'c1', is_readonly: true },
        overrides: [],
      });
      expect(ownerBypass.permissions.create_polls).toBe(true);
    });
  });

  describe('Database Migration 055 Security & Schema', () => {
    it('defines normalized poll tables, atomic cast_poll_vote RPC, RLS, dedupe index, and realtime', () => {
      const sql = fs.readFileSync(
        path.join(ROOT, 'supabase/migrations/055_polls_and_global_notifications.sql'),
        'utf8'
      );
      expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.polls');
      expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.poll_options');
      expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.poll_votes');
      expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.poll_recipients');
      expect(sql).toContain('UNIQUE (poll_id, user_id, option_id)');
      expect(sql).toContain('uq_notifications_poll_dedupe');
      expect(sql).toContain('cast_poll_vote');
      expect(sql).toContain('ENABLE ROW LEVEL SECURITY');
      expect(sql).toContain("'poll_announcement'");
      expect(sql).toContain('ALTER PUBLICATION supabase_realtime ADD TABLE');
    });
  });

  describe('NotificationsView Poll Cards', () => {
    it('renders active poll notification card with Total Votes & VOTE NOW and hides completed poll notifications', () => {
      const notifs: AppNotification[] = [
        {
          id: 'n-active',
          user_id: 'u1',
          actor_id: 'owner1',
          type: 'poll_announcement',
          title: 'Official Feature Vote',
          body: 'Pick the next feature!',
          entity_id: 'poll-1',
          is_read: false,
          created_at: new Date().toISOString(),
          metadata: {
            poll_id: 'poll-1',
            poll_title: 'Official Feature Vote',
            poll_description: 'Pick the next feature!',
            poll_icon: '🚀',
            poll_total_votes: 42,
            poll_completed: false,
          },
        },
        {
          id: 'n-completed',
          user_id: 'u1',
          actor_id: 'owner1',
          type: 'poll',
          title: 'Already Voted Poll',
          body: 'Hidden after vote',
          entity_id: 'poll-2',
          is_read: true,
          created_at: new Date().toISOString(),
          metadata: {
            poll_id: 'poll-2',
            poll_title: 'Already Voted Poll',
            poll_description: 'Hidden after vote',
            poll_icon: '📊',
            poll_total_votes: 10,
            poll_completed: true,
          },
        },
      ];

      const html = renderToStaticMarkup(
        <NotificationsView
          notifications={notifs}
          reducedMotion
          onMarkRead={vi.fn().mockResolvedValue(undefined)}
          onMarkAllRead={vi.fn().mockResolvedValue(undefined)}
          onClearAll={vi.fn().mockResolvedValue(undefined)}
          onOpenEntity={vi.fn()}
          onOpenPreferences={vi.fn()}
          onAcceptFriendFromNotif={vi.fn().mockResolvedValue(undefined)}
          onDeclineFriendFromNotif={vi.fn().mockResolvedValue(undefined)}
        />
      );

      expect(html).toContain('Official Feature Vote');
      expect(html).toContain('Pick the next feature!');
      expect(html).toContain('Total Votes: 42');
      expect(html).toContain('VOTE NOW');
      expect(html).not.toContain('Already Voted Poll');
    });
  });

  describe('Wiring Checks', () => {
    it('wires OwnerPollsSection in OwnerPanelDashboard, Create Poll in ChatThread, and PollVoteModal in App', () => {
      const ownerPanel = fs.readFileSync(
        path.join(ROOT, 'src/components/OwnerPanel/OwnerPanelDashboard.tsx'),
        'utf8'
      );
      expect(ownerPanel).toContain('OwnerPollsSection');
      expect(ownerPanel).toContain("id: 'polls'");

      const chatThread = fs.readFileSync(
        path.join(ROOT, 'src/components/ChatThread.tsx'),
        'utf8'
      );
      expect(chatThread).toContain("label: 'Create Poll'");
      expect(chatThread).toContain("msg.message_type === 'poll'");
      expect(chatThread).toContain('CreatePollModal');

      const appTsx = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
      expect(appTsx).toContain('PollVoteModal');
      expect(appTsx).toContain("target.kind === 'poll'");
      expect(appTsx).toContain('registerDevicePushToken');
    });
  });
});
