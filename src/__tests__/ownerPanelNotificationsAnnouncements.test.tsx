import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { AnnouncementDisplayBox } from '../components/AnnouncementDisplayBox';
import {
  OwnerAssignRoleModal,
  OwnerAssignTagModal,
} from '../components/OwnerPanel/OwnerUserActionModals';
import {
  OwnerAnnouncementsSection,
} from '../components/OwnerPanel/OwnerAnnouncementsSection';
import { preloadDecorationAssets } from '../components/AnimatedAvatarDecoration';
import {
  isValidAnnouncementDownloadUrl,
  normalizeAnnouncementText,
} from '../lib/announcementUrl';
import {
  dedupeCoinBalanceRefresh,
  readCachedCoinSnapshot,
  recordConfirmedCoinBalance,
  resetCoinCacheForTests,
} from '../lib/coinCache';
import {
  capturePendingNotification,
  consumePendingNotification,
  resetNotificationDeepLinkForTests,
  resolveNotificationTarget,
} from '../lib/notificationDeepLink';
import {
  formatMessagePushPreview,
  formatPushNotificationBody,
  isPushNotificationPrefEnabled,
} from '../../server/pushService';

describe('Phases 1–12: Owner Panel, Push Notifications, Coin Accuracy & Announcements', () => {
  beforeEach(() => {
    resetCoinCacheForTests();
    resetNotificationDeepLinkForTests();
  });

  it('prevents stale fetches from overwriting a newer confirmed coin balance and deduplicates refreshes', async () => {
    recordConfirmedCoinBalance('user-1', 1250, {
      shards: 40,
      source: 'transaction',
      updatedAt: '2026-12-28T12:00:00.000Z',
    });

    // Older background response must NOT revert the newer confirmed transaction
    const afterStale = recordConfirmedCoinBalance('user-1', 500, {
      source: 'fast_balance',
      updatedAt: '2026-12-28T11:55:00.000Z',
    });
    expect(afterStale.balance).toBe(1250);
    expect(afterStale.confirmed).toBe(true);

    // Concurrent balance refreshes share one in-flight request
    let callCount = 0;
    const fetcher = async () => {
      callCount += 1;
      await new Promise((r) => setTimeout(r, 15));
      return { balance: 1300, shards: 45, updatedAt: '2026-12-28T12:05:00.000Z' };
    };
    const [r1, r2] = await Promise.all([
      dedupeCoinBalanceRefresh('user-1', fetcher),
      dedupeCoinBalanceRefresh('user-1', fetcher),
    ]);
    expect(callCount).toBe(1);
    expect(r1.balance).toBe(1300);
    expect(r2.balance).toBe(1300);
    expect(readCachedCoinSnapshot('user-1')?.confirmed).toBe(true);
  });

  it('exposes safe idempotent preloadDecorationAssets helper', () => {
    expect(typeof preloadDecorationAssets).toBe('function');
    expect(() => preloadDecorationAssets(['frozen_icicles', 'snow_forest', 'unknown_id'])).not.toThrow();
  });

  it('renders OwnerAssignRoleModal with owner protection and separate permission preview', () => {
    const html = renderToStaticMarkup(
      <OwnerAssignRoleModal
        user={{
          id: 'u-owner',
          username: 'flickowner',
          display_name: 'Owner',
          is_protected_owner: true,
          assigned_roles: [{ id: 'r-1', name: 'Moderator' }],
        }}
        availableRoles={[
          {
            id: 'r-1',
            name: 'Moderator',
            description: 'Chat moderation',
            permissions: { 'messages.delete': true, 'users.mute': true },
          },
          {
            id: 'r-2',
            name: 'Admin',
            description: 'Full admin',
            is_staff_role: true,
            permissions: { 'users.ban': true },
          },
        ]}
        isOwnerViewer
        onClose={() => {}}
        onSaved={() => {}}
      />
    );
    expect(html).toContain('Assign Roles');
    expect(html).toContain('Protected Owner Account');
    expect(html).toContain('Permission Preview');
    expect(html).toContain('Authorization permissions are kept separate from decorative display tags');
    expect(html).toContain('Confirm');
    expect(html).toContain('Cancel');
  });

  it('renders OwnerAssignTagModal with custom tag editor, text color control, and live preview', () => {
    const html = renderToStaticMarkup(
      <OwnerAssignTagModal
        user={{
          id: 'u-2',
          username: 'nova',
          display_name: 'Nova',
          display_tag_type: 'custom',
          display_tag_label: 'Creator',
          display_tag_bg: '#2563EB',
          display_tag_icon: 'star',
          display_tag_show_icon: true,
        }}
        savedPresets={[]}
        onClose={() => {}}
        onSaved={() => {}}
      />
    );
    expect(html).toContain('Custom Tag &amp; Badge');
    expect(html).toContain('Dark Preview');
    expect(html).toContain('Light Preview');
    expect(html).toContain('Background Color');
    expect(html).toContain('Text Color');
    expect(html).toContain('Save Tag');
    expect(html).toContain('Remove Tag');
  });

  it('strictly validates announcement download URLs and blocks dangerous schemes', () => {
    expect(isValidAnnouncementDownloadUrl('https://github.com/flickb713-debug/flick-chat/releases')).toBe(true);
    expect(isValidAnnouncementDownloadUrl('http://example.com/app.apk')).toBe(true);
    expect(isValidAnnouncementDownloadUrl('javascript:alert(1)')).toBe(false);
    expect(isValidAnnouncementDownloadUrl('data:text/html,<h1>hi</h1>')).toBe(false);
    expect(isValidAnnouncementDownloadUrl('file:///etc/passwd')).toBe(false);
    expect(isValidAnnouncementDownloadUrl('')).toBe(false);
    expect(isValidAnnouncementDownloadUrl('not-a-url')).toBe(false);

    const normalized = normalizeAnnouncementText({
      id: 'a-1',
      title: '  New Build  ',
      body: 'Bug fixes',
      version: '2.5.0',
      download_url: 'https://flick-chat.ethiodeploy.app/download',
    });
    expect(normalized.title).toBe('New Build');
    expect(normalized.description).toBe('Bug fixes');
    expect(normalized.version).toBe('2.5.0');
  });

  it('renders AnnouncementDisplayBox with required heading, version, and DOWNLOAD NOW button', () => {
    const html = renderToStaticMarkup(
      <AnnouncementDisplayBox
        announcement={{
          id: 'ann-1',
          title: 'Major Performance Update',
          description: 'Faster coin loading and reliable push notifications.',
          version: '2.5.0',
          download_url: 'https://github.com/flickb713-debug/flick-chat/releases/latest',
          status: 'published',
        }}
        mode="inline"
        reducedMotion
      />
    );
    expect(html).toContain('FLICK CHAT – NEW UPDATES ANNOUNCEMENT');
    expect(html).toContain('Major Performance Update');
    expect(html).toContain('Version: 2.5.0');
    expect(html).toContain('DOWNLOAD NOW');
  });

  it('renders OwnerAnnouncementsSection with Draft save, Announcement Start, and Resend controls', () => {
    const html = renderToStaticMarkup(
      <OwnerAnnouncementsSection
        announcements={[
          {
            id: 'd-1',
            title: 'Draft Update',
            description: 'Work in progress',
            version: '2.6.0',
            download_url: 'https://example.com/v26.apk',
            status: 'draft',
          },
          {
            id: 'p-1',
            title: 'Published Update',
            description: 'Already live',
            version: '2.5.0',
            download_url: 'https://example.com/v25.apk',
            status: 'published',
            notification_sent_count: 14,
          },
        ]}
        onRefresh={async () => {}}
        onToast={() => {}}
        onError={() => {}}
        onConfirmDialog={() => {}}
      />
    );
    expect(html).toContain('Save Draft');
    expect(html).toContain('Announcement Start');
    expect(html).toContain('Resend');
    expect(html).toContain('Draft Announcements (1)');
    expect(html).toContain('Published Announcements (1)');
  });

  it('captures, deduplicates, and safely resolves cold-start notification tap payloads', () => {
    const first = capturePendingNotification({
      type: 'announcement',
      announcementId: 'ann-42',
      idempotencyKey: 'ann-key-42',
    });
    expect(first).not.toBeNull();
    const consumed = consumePendingNotification();
    expect(consumed?.announcementId).toBe('ann-42');
    expect(resolveNotificationTarget(consumed)).toEqual({
      kind: 'announcement',
      announcementId: 'ann-42',
    });

    // Duplicate delivery with same idempotencyKey must be ignored
    const duplicate = capturePendingNotification({
      type: 'announcement',
      announcementId: 'ann-42',
      idempotencyKey: 'ann-key-42',
    });
    expect(duplicate).toBeNull();

    // Friend request routing
    const fr = capturePendingNotification({
      type: 'friend_request_accepted',
      idempotencyKey: 'fr-acc-1',
    });
    expect(resolveNotificationTarget(consumePendingNotification())).toEqual({
      kind: 'friend_requests',
    });
    expect(fr?.type).toBe('friend_request_accepted');

    // Invalid/malformed target falls back safely to home
    expect(resolveNotificationTarget(null)).toEqual({ kind: 'home' });
  });

  it('respects notification preferences, privacy preview hiding, and media labels in pushService', () => {
    expect(isPushNotificationPrefEnabled({ announcements: false }, 'announcement')).toBe(false);
    expect(isPushNotificationPrefEnabled({ messages: false }, 'group_message')).toBe(false);
    expect(isPushNotificationPrefEnabled({ calls: true }, 'missed_call')).toBe(true);
    expect(
      formatPushNotificationBody('Secret chat text', { hide_preview: true }, 'dm_message')
    ).toBe('New message');
    expect(
      formatPushNotificationBody('Update v2.5 out', { privacy_hide_content: true }, 'announcement')
    ).toBe('New update available');
    expect(formatMessagePushPreview({ messageType: 'image', content: '' })).toBe('Sent a photo');
    expect(formatMessagePushPreview({ messageType: 'video', content: '' })).toBe('Sent a video');
    expect(formatMessagePushPreview({ messageType: 'voice', content: '' })).toBe('Sent a voice message');
    expect(formatMessagePushPreview({ messageType: 'document', content: '' })).toBe('Sent a file');
  });
});
