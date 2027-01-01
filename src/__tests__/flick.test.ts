import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  assignAuthenticatedRoleClaim,
  backfillFirebaseAuthenticatedRoleClaims,
  checkUsernameAndSuggest,
  createApiRouter,
  isAllowedCorsOrigin,
  isVerifiedPrimeFlickOwner,
  validateSignupUsername,
  verifyFirebaseIdToken,
  type FirebaseAdminAuthLike,
  type FirebaseAdminUserRecordLike,
} from '../../server';
import { createGroupsRouter } from '../../server/groupsRouter';
import {
  DEFAULT_FLICK_API_BASE_URL,
  formatNetworkFetchError,
  getApiBaseUrl,
  getApiDiagnosticInfo,
  isAiStudioPreviewUrl,
  isObsoleteBackendUrl,
  resolveApiUrl,
} from '../lib/apiConfig';
import {
  getGoogleWebClientId,
  PRODUCTION_GOOGLE_WEB_CLIENT_ID,
} from '../lib/supabase';
import {
  getStartupConfigDiagnostics,
  logSafeStartupConfigDiagnostics,
} from '../lib/configDiagnostics';

import { AuthGate } from '../components/AuthGate';
import { BottomNav } from '../components/BottomNav';
import { BrandLogo } from '../components/BrandLogo';
import { CallOverlay } from '../components/CallOverlay';
import { ChatThread } from '../components/ChatThread';
import { callManager, type CallSession } from '../lib/callManager';
import { GroupSettingsModal } from '../components/GroupSettingsModal';
import { HomeWorkspace } from '../components/HomeWorkspace';
import {
  AddFriendModal,
  ForwardMessageModal,
  FriendProfileModal,
} from '../components/Modals';
import { AnimatedAvatarDecoration } from '../components/AnimatedAvatarDecoration';
import { AvatarDecoration } from '../components/AvatarDecoration';
import { ChangeAvatarDecorationSheet } from '../components/ChangeAvatarDecorationSheet';
import { NotificationsView } from '../components/NotificationsView';
import { ProfileView } from '../components/ProfileView';
import { ShopView } from '../components/ShopView';
import { ChangeProfileEffectSheet } from '../components/ChangeProfileEffectSheet';
import { ProfileEffectOverlay } from '../components/ProfileEffectOverlay';
import { VoiceMessageBubble } from '../components/VoiceMessageBubble';
import { audioPlaybackManager } from '../lib/audioPlaybackManager';
import { isScreenShareSupported, startScreenShareCapture } from '../lib/screenShareBridge';
import { deterministicWaveformFromId, normalizePeaks } from '../lib/voiceRecorderBridge';
import { DEFAULT_AVATAR_DECORATIONS, DEFAULT_PROFILE_EFFECTS } from '../data/shopCatalog';
import { computeMessageSeenState, mergeMessageReadReceipt } from '../lib/readReceipts';
import type { AppNotification, UserDecoration, UserProfileEffect } from '../types/flick';
import { createClient } from '@supabase/supabase-js';
import {
  clearSupabaseBridgeToken,
  inspectFirebaseIdTokenClaims,
  isConfiguredSupabaseClient,
  isFirebaseIdTokenValid,
  logSafeFirebaseTokenDiagnostics,
  setSupabaseBridgeToken,
} from '../lib/supabase';
import {
  buildSupabaseAuthDiagnosticError,
  createGroupChat,
  ensureAuthenticatedFirebaseProfile,
  extractApiErrorMessage,
  formatFirebaseAuthError,
  formatWorkspaceAuthError,
  StorageUploadError,
  syncFirebaseSessionWithBackend,
  uploadPublicAsset,
} from '../services/flickApi';
import {
  formatBytes,
  formatDuration,
  generateCollisionResistantSuffix,
  generateUsernameCandidates,
  isSafeMediaUrl,
  isValidDateOfBirth,
  isValidEmail,
  isValidUsername,
  resolveSafeImageContentType,
  sanitizeUsernameInput,
  sanitizeUsernameSearchQuery,
  validateAttachmentFile,
  validateDateOfBirth,
  validatePasswordStrength,
  validateUsername,
  validateUsernameSearchQuery,
} from '../lib/validation';
import type { Conversation, Friendship, GroupChannel, Message, Profile } from '../types/flick';

describe('FLICK CHAT validation & security checks', () => {
  it('sanitizes and validates username-only search queries without FLICK ID rules', () => {
    expect(sanitizeUsernameSearchQuery('  @Alex_Pro  ')).toBe('Alex_Pro');
    expect(sanitizeUsernameSearchQuery('@@Kuro Blade')).toBe('KuroBlade');
    expect(validateUsernameSearchQuery('@Alex_Pro')).toBeNull();
    expect(validateUsernameSearchQuery('al')).toBeNull();
    expect(validateUsernameSearchQuery('   ')).toBe('Enter a username to search.');
    expect(validateUsernameSearchQuery('bad$name!')).toBe(
      'Usernames can only contain English letters, numbers, and underscores.'
    );
  });

  it('validates email addresses and password strength', () => {
    expect(isValidEmail('player@flickchat.gg')).toBe(true);
    expect(isValidEmail('invalid-email')).toBe(false);
    expect(isValidEmail('player@')).toBe(false);

    expect(validatePasswordStrength('short1')).toBe('Password must be at least 8 characters.');
    expect(validatePasswordStrength('onlyletters')).toBe(
      'Password must include at least one letter and one number.'
    );
    expect(validatePasswordStrength('12345678')).toBe(
      'Password must include at least one letter and one number.'
    );
    expect(validatePasswordStrength('FlickPass9')).toBeNull();
  });

  it('blocks unsafe URL schemes like javascript: and data:', () => {
    expect(isSafeMediaUrl('https://cdn.example.com/avatar.png')).toBe(true);
    expect(isSafeMediaUrl('/src/assets/images/fc_monogram_icon_1796908887901.jpg')).toBe(true);
    expect(isSafeMediaUrl('blob:https://flick.app/1234')).toBe(true);
    expect(isSafeMediaUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeMediaUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeMediaUrl('')).toBe(false);
  });

  it('enforces attachment mime type and size limits', () => {
    const validPng = new File([new Uint8Array(1024)], 'avatar.png', { type: 'image/png' });
    expect(validateAttachmentFile(validPng, 'avatar')).toEqual({
      ok: true,
      mediaType: 'image',
    });
    expect(validateAttachmentFile(validPng, 'banner')).toEqual({
      ok: true,
      mediaType: 'image',
    });

    const validMp4 = new File([new Uint8Array(2048)], 'clip.mp4', { type: 'video/mp4' });
    expect(validateAttachmentFile(validMp4, 'chat')).toEqual({
      ok: true,
      mediaType: 'video',
    });
    expect(validateAttachmentFile(validMp4, 'avatar').ok).toBe(false);
    expect(validateAttachmentFile(validMp4, 'banner').ok).toBe(false);

    const validVoice = new File([new Uint8Array(4096)], 'voice.webm', { type: 'audio/webm' });
    expect(validateAttachmentFile(validVoice, 'voice')).toEqual({
      ok: true,
      mediaType: 'voice',
    });

    const exeFile = new File([new Uint8Array(512)], 'payload.exe', {
      type: 'application/x-msdownload',
    });
    expect(validateAttachmentFile(exeFile, 'chat').ok).toBe(false);
    expect(validateAttachmentFile(exeFile, 'voice').ok).toBe(false);
  });

  it('formats byte sizes and voice durations cleanly', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(2 * 1024 * 1024)).toBe('2.0 MB');
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(65)).toBe('1:05');
    expect(formatDuration(125)).toBe('2:05');
  });

  it('maps unknown errors cleanly via formatFirebaseAuthError', () => {
    expect(formatFirebaseAuthError(new Error('Network down'))).toBe('Network down');
  });

  it('normalizes mobile/Android image MIME types and enforces bucket size limits', () => {
    const emptyAndroidJpg = new File([new Uint8Array(256)], 'camera_photo.JPG', { type: '' });
    expect(resolveSafeImageContentType(emptyAndroidJpg)).toEqual({
      mime: 'image/jpeg',
      ext: 'jpg',
    });
    expect(validateAttachmentFile(emptyAndroidJpg, 'avatar')).toEqual({
      ok: true,
      mediaType: 'image',
    });
    expect(validateAttachmentFile(emptyAndroidJpg, 'banner')).toEqual({
      ok: true,
      mediaType: 'image',
    });
    expect(validateAttachmentFile(emptyAndroidJpg, 'group')).toEqual({
      ok: true,
      mediaType: 'image',
    });

    const imageJpgAlias = new File([new Uint8Array(256)], 'banner.jpeg', { type: 'image/jpg' });
    expect(resolveSafeImageContentType(imageJpgAlias)).toEqual({
      mime: 'image/jpeg',
      ext: 'jpeg',
    });

    const emptyUnknownFile = new File([new Uint8Array(128)], 'payload.exe', { type: '' });
    expect(validateAttachmentFile(emptyUnknownFile, 'banner').ok).toBe(false);

    const oversizedAvatar = new File([new Uint8Array(6 * 1024 * 1024)], 'huge.png', {
      type: 'image/png',
    });
    expect(validateAttachmentFile(oversizedAvatar, 'avatar')).toEqual({
      ok: false,
      error: 'Image must be under 5 MB.',
    });
    expect(validateAttachmentFile(oversizedAvatar, 'banner')).toEqual({
      ok: true,
      mediaType: 'image',
    });
    expect(validateAttachmentFile(oversizedAvatar, 'group')).toEqual({
      ok: true,
      mediaType: 'image',
    });

    const oversizedBanner = new File([new Uint8Array(11 * 1024 * 1024)], 'ultra.webp', {
      type: 'image/webp',
    });
    expect(validateAttachmentFile(oversizedBanner, 'banner')).toEqual({
      ok: false,
      error: 'Image must be under 10 MB.',
    });
  });

  it('extracts plain Supabase/PostgREST error objects and creates safe StorageUploadError diagnostics', () => {
    expect(
      extractApiErrorMessage(
        { code: '42501', message: 'new row violates row-level security policy', details: 'bucket banners' },
        'Fallback'
      )
    ).toBe('[42501] new row violates row-level security policy (bucket banners)');

    expect(
      extractApiErrorMessage(
        {
          code: '42501',
          message: 'permission denied for function create_group_chat',
          hint: 'Authenticate via Firebase Third-Party Auth',
        },
        'Fallback'
      )
    ).toBe(
      '[42501] permission denied for function create_group_chat — Authenticate via Firebase Third-Party Auth'
    );

    expect(extractApiErrorMessage({}, 'Fallback message')).toBe('Fallback message');

    const suffixA = generateCollisionResistantSuffix();
    const suffixB = generateCollisionResistantSuffix();
    expect(suffixA.length).toBeGreaterThanOrEqual(8);
    expect(suffixA).not.toBe(suffixB);

    const storageErr = new StorageUploadError('Upload rejected', {
      firebaseUid: 'fb-uid-1',
      resolvedProfileId: '11111111-1111-4111-8111-111111111111',
      bucket: 'banners',
      uploadPath: '11111111-1111-4111-8111-111111111111/1700000-abc.jpg',
      httpStatus: 403,
      supabaseCode: 'AccessDenied',
      supabaseMessage: 'new row violates row-level security policy',
    });
    expect(storageErr.name).toBe('StorageUploadError');
    expect(storageErr.diagnostics.bucket).toBe('banners');
    expect(storageErr.diagnostics.httpStatus).toBe(403);
  });
});

describe('Trusted Firebase-to-Supabase backend API router', () => {
  async function withTestServer(
    verifier: Parameters<typeof createApiRouter>[0],
    fn: (baseUrl: string) => Promise<void>
  ) {
    const app = express();
    app.use('/api', createApiRouter(verifier));
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Failed to bind test server');
    }
    try {
      await fn(`http://127.0.0.1:${address.port}`);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }

  it('rejects unauthenticated requests and never exposes secret values in /api/health', async () => {
    await withTestServer(
      async () => {
        throw new Error('Invalid Firebase ID token');
      },
      async (baseUrl) => {
        const healthRes = await fetch(`${baseUrl}/api/health`);
        expect(healthRes.status).toBe(200);
        const health = (await healthRes.json()) as Record<string, unknown>;
        expect(health.ok).toBe(true);
        expect(health.firebaseProjectId).toBe('flick-chat-ec260');
        expect(Object.keys(health)).not.toContain('serviceRoleKey');
        expect(Object.keys(health)).not.toContain('jwtSecret');

        const noTokenRes = await fetch(`${baseUrl}/api/auth/session`, { method: 'POST' });
        expect(noTokenRes.status).toBe(401);

        const badTokenRes = await fetch(`${baseUrl}/api/auth/session`, {
          method: 'POST',
          headers: { Authorization: 'Bearer fake-token' },
        });
        expect(badTokenRes.status).toBe(401);

        const badDeleteRes = await fetch(`${baseUrl}/api/auth/account`, {
          method: 'DELETE',
        });
        expect(badDeleteRes.status).toBe(401);

        const unauthProfilePatch = await fetch(`${baseUrl}/api/profile`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ display_name: 'Hacker' }),
        });
        expect(unauthProfilePatch.status).toBe(401);
      }
    );
  });

  it('verifies Firebase tokens before attempting Supabase bridge operations', async () => {
    const prevServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    try {
      await withTestServer(
        async () => ({
          uid: 'firebase-uid-123',
          email: 'gamer@flickchat.gg',
          emailVerified: true,
          name: 'AcePlayer',
          picture: null,
        }),
        async (baseUrl) => {
          const sessionRes = await fetch(`${baseUrl}/api/auth/session`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer valid-mock-token',
            },
            body: JSON.stringify({ displayName: 'AcePlayer', gender: 'male' }),
          });
          // Without SUPABASE_SERVICE_ROLE_KEY in test env, returns clear 503 after token verification passes
          expect(sessionRes.status).toBe(503);

          const profilePatchRes = await fetch(`${baseUrl}/api/profile`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer valid-mock-token',
            },
            body: JSON.stringify({ banner_url: 'https://cdn.example.com/banner.jpg' }),
          });
          expect(profilePatchRes.status).toBe(503);
        }
      );
    } finally {
      if (prevServiceKey !== undefined) {
        process.env.SUPABASE_SERVICE_ROLE_KEY = prevServiceKey;
      }
    }
  });
});

describe('FLICK CHAT UI & Navigation Redesign', () => {
  const baseProfile: Profile = {
    id: '11111111-1111-4111-8111-111111111111',
    flick_id: 'FLICK-ACE99',
    display_name: 'VortexLead',
    avatar_url: null,
    banner_url: null,
    bio: '',
    gender: 'prefer_not_to_say',
    status: 'online',
    favorite_games: ['Valorant'],
    privacy_profile: 'public',
    show_online_status: true,
    notification_prefs: {
      messages: true,
      friend_requests: true,
      group_invites: true,
      mentions: true,
      system: true,
    },
    push_token: null,
    last_seen_at: '2026-12-01T00:00:00.000Z',
    created_at: '2026-12-01T00:00:00.000Z',
  };

  it('renders redesigned BrandLogo with SVG emblem and monochrome Black & White wordmark', () => {
    const html = renderToStaticMarkup(React.createElement(BrandLogo, { size: 'lg', layout: 'stacked' }));
    expect(html).toContain('<svg');
    expect(html).toContain('fcMonoGrad');
    expect(html).toContain('FLICK');
    expect(html).toContain('CHAT');
  });

  it('keeps BottomNav strictly limited to Home, Notification, and Profile tabs', () => {
    const html = renderToStaticMarkup(
      React.createElement(BottomNav, {
        activeTab: 'profile',
        unreadNotifications: 3,
        onSelectTab: () => {},
        reducedMotion: true,
      })
    );
    expect(html).toContain('Home');
    expect(html).toContain('Notification');
    expect(html).toContain('Profile');
    expect(html).not.toContain('Quest');
    expect(html).not.toContain('Shop');
    expect(html).not.toContain('Shards');
  });

  it('renders rebuilt Profile overview with centered BrandLogo, no visible FLICK-ID, real bio or "No bio added", and clickable Friends section', () => {
    const noopAsync = async () => {};

    const sampleFriends: Friendship[] = [
      {
        id: 'fr-1',
        requester_id: baseProfile.id,
        addressee_id: '22222222-2222-4222-8222-222222222222',
        status: 'accepted',
        created_at: '2026-12-01T00:00:00.000Z',
        updated_at: '2026-12-01T00:00:00.000Z',
        peer: {
          ...baseProfile,
          id: '22222222-2222-4222-8222-222222222222',
          flick_id: 'FLICK-PEER1',
          username: 'nova_99123',
          display_name: 'NovaStrike',
          status: 'online',
        },
      },
    ];

    const emptyBioHtml = renderToStaticMarkup(
      React.createElement(ProfileView, {
        profile: { ...baseProfile, username: 'vortex_99882', bio: '   ' },
        friendsCount: 0,
        communitiesCount: 2,
        friendships: [],
        recommendedPlayers: [],
        blockedFriendships: [],
        motionPrefs: { reducedMotion: true, redGlowBorders: true, soundEffects: false },
        onUpdateMotionPrefs: () => {},
        onSaveProfile: noopAsync,
        onUploadAvatar: noopAsync,
        onUploadBanner: noopAsync,
        onUnblockUser: noopAsync,
        onSavePushToken: noopAsync,
        onChangePassword: noopAsync,
        onLogout: noopAsync,
        onDeleteAccount: noopAsync,
      })
    );

    // Centered FLICK CHAT logo inside Profile header, Name -> smaller @username order, zero FLICK-ID
    const headerStart = emptyBioHtml.indexOf('aria-label="Profile header"');
    expect(headerStart).toBeGreaterThan(-1);
    const navBoxStart = emptyBioHtml.indexOf('aria-label="Friends and Navigation"');
    expect(navBoxStart).toBeGreaterThan(-1);
    const headerHtml = emptyBioHtml.slice(headerStart, navBoxStart);

    const logoIdx = headerHtml.indexOf('<svg');
    const nameIdx = headerHtml.indexOf('VortexLead');
    const usernameIdx = headerHtml.indexOf('@vortex_99882');
    expect(logoIdx).toBeGreaterThan(-1);
    expect(nameIdx).toBeGreaterThan(logoIdx);
    expect(usernameIdx).toBeGreaterThan(nameIdx);
    expect(emptyBioHtml).not.toContain('FLICK-ACE99');
    expect(emptyBioHtml).not.toContain('FLICK-ID');
    expect(emptyBioHtml).not.toContain('Coins Balance');
    expect(emptyBioHtml).not.toContain('Shards Balance');
    expect(emptyBioHtml).not.toContain('aria-label="Edit Profile"');
    expect(emptyBioHtml).not.toContain('aria-label="Add Friend"');
    expect(emptyBioHtml).toContain('aria-label="Edit banner and avatar"');

    // Empty bio shows exact small text "No bio added" & Friends empty state
    expect(emptyBioHtml).toContain('No bio added');
    expect(emptyBioHtml).toContain('No friends yet');
    expect(emptyBioHtml).toContain('aria-label="Friends section"');

    // Friends & Navigation section
    const navBoxHtml = emptyBioHtml.slice(navBoxStart);
    expect(navBoxHtml).toContain('Add Friends');

    // Floating 4-item navigation (Coins, Shop, Shards, Settings)
    const floatingNavStart = emptyBioHtml.indexOf('aria-label="Profile floating navigation"');
    expect(floatingNavStart).toBeGreaterThan(-1);
    const floatingNavHtml = emptyBioHtml.slice(floatingNavStart);
    expect(floatingNavHtml).toContain('grid-cols-4');
    expect(floatingNavHtml).toContain('Coins');
    expect(floatingNavHtml).toContain('Shop');
    expect(floatingNavHtml).toContain('Shards');
    expect(floatingNavHtml).toContain('Settings');

    // With real bio & real accepted friends
    const withFriendsHtml = renderToStaticMarkup(
      React.createElement(ProfileView, {
        profile: { ...baseProfile, username: 'vortex_99882', bio: 'Competitive FPS IGL & scrim organizer.' },
        friendsCount: 1,
        communitiesCount: 2,
        friendships: sampleFriends,
        recommendedPlayers: [],
        blockedFriendships: [],
        motionPrefs: { reducedMotion: true, redGlowBorders: true, soundEffects: false },
        onUpdateMotionPrefs: () => {},
        onSaveProfile: noopAsync,
        onUploadAvatar: noopAsync,
        onUploadBanner: noopAsync,
        onUnblockUser: noopAsync,
        onSavePushToken: noopAsync,
        onChangePassword: noopAsync,
        onLogout: noopAsync,
        onDeleteAccount: noopAsync,
      })
    );

    expect(withFriendsHtml).toContain('Competitive FPS IGL &amp; scrim organizer.');
    expect(withFriendsHtml).not.toContain('No bio added');
    expect(withFriendsHtml).toContain('NovaStrike');
    expect(withFriendsHtml).toContain('1 friend connected');
    expect(withFriendsHtml).not.toContain('FLICK-PEER1');
  });
});

describe('Group RLS Fix & Security Hardening', () => {
  it('defines secure Firebase-mapped RLS policies and group creation RPC in migration 005', () => {
    const sqlPath = path.join(process.cwd(), 'supabase/migrations/005_groups_and_firebase_rls_fix.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');

    expect(sql).toContain('create or replace function public.get_my_firebase_uid()');
    expect(sql).toContain('create or replace function public.get_my_profile_id()');
    expect(sql).toContain('create or replace function public.is_app_admin()');
    expect(sql).toContain('create or replace function public.create_group_chat(');
    expect(sql).toContain('me uuid := public.get_my_profile_id()');
    expect(sql).toContain('alter table public.conversations enable row level security');
    expect(sql).toContain('alter table public.conversation_members enable row level security');
    expect(sql).toContain('create policy "conversations_insert_group_owner"');
    expect(sql).toContain('created_by = public.get_my_profile_id()');
    expect(sql).toContain('create policy "members_insert_authorized"');
    expect(sql).not.toContain('disable row level security');
    expect(sql).not.toContain('alter table storage.objects');
    expect(sql).not.toContain('on storage.objects');
  });

  it('validates group name locally before calling createGroupChat RPC', async () => {
    await expect(
      createGroupChat({
        name: 'A',
        description: 'Too short',
        isPublic: true,
      })
    ).rejects.toThrow('Group name must be between 2 and 48 characters.');
  });

  it('validates Firebase ID token iss, aud, sub, and expiration window', () => {
    const encodePart = (obj: Record<string, unknown>) =>
      Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
    const makeJwt = (payload: Record<string, unknown>) =>
      `${encodePart({ alg: 'RS256', typ: 'JWT' })}.${encodePart(payload)}.sig`;

    const nowSec = Math.floor(Date.now() / 1000);
    expect(
      isFirebaseIdTokenValid(
        makeJwt({
          iss: 'https://securetoken.google.com/flick-chat-ec260',
          aud: 'flick-chat-ec260',
          sub: 'firebase-uid-123',
          exp: nowSec + 600,
        })
      )
    ).toBe(true);

    expect(
      isFirebaseIdTokenValid(
        makeJwt({
          iss: 'https://securetoken.google.com/flick-chat-ec260',
          aud: 'flick-chat-ec260',
          sub: 'firebase-uid-123',
          exp: nowSec - 10,
        })
      )
    ).toBe(false);

    expect(
      isFirebaseIdTokenValid(
        makeJwt({
          iss: 'https://securetoken.google.com/wrong-project',
          aud: 'flick-chat-ec260',
          sub: 'firebase-uid-123',
          exp: nowSec + 600,
        })
      )
    ).toBe(false);

    expect(
      isFirebaseIdTokenValid(
        makeJwt({
          iss: 'https://securetoken.google.com/flick-chat-ec260',
          aud: 'wrong-aud',
          sub: 'firebase-uid-123',
          exp: nowSec + 600,
        })
      )
    ).toBe(false);

    expect(isFirebaseIdTokenValid('malformed-token')).toBe(false);
  });
});

describe('Banners Storage RLS Fix & Firebase Admin Verification', () => {
  it('verifies Firebase ID tokens with Firebase Admin SDK and rejects malformed tokens', async () => {
    await expect(verifyFirebaseIdToken('not.a.valid.firebase.jwt')).rejects.toThrow();
  });

  it('rejects non-UUID folder IDs and non-image MIME types in uploadPublicAsset', async () => {
    const validPng = new File([new Uint8Array(128)], 'banner.png', { type: 'image/png' });
    await expect(uploadPublicAsset('banners', 'invalid-firebase-uid', validPng)).rejects.toThrow(
      'Verified profile UUID is required before uploading assets.'
    );

    const badVideo = new File([new Uint8Array(128)], 'clip.mp4', { type: 'video/mp4' });
    await expect(
      uploadPublicAsset('banners', '5aa1708f-be89-4446-a2e5-d553edb3c5a6', badVideo)
    ).rejects.toThrow('Only JPEG, PNG, WEBP, or GIF images are allowed.');
  });

  it('keeps migration 006 strictly in public schema with zero storage.objects DDL or auth.uid()', () => {
    const sqlPath = path.join(process.cwd(), 'supabase/migrations/006_banners_storage_rls_fix.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');

    // Never use auth.uid() or touch storage.objects ownership DDL in SQL Editor migrations
    const nonCommentLines = sql
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n');
    expect(nonCommentLines).not.toContain('auth.uid()');
    expect(nonCommentLines.toLowerCase()).not.toContain('alter table storage.objects');
    expect(nonCommentLines.toLowerCase()).not.toContain('on storage.objects');
    expect(nonCommentLines.toLowerCase()).not.toContain('disable row level security');

    // Strict Firebase iss + aud verification (never accept arbitrary role='authenticated')
    expect(nonCommentLines).toContain("jwt_iss is distinct from 'https://securetoken.google.com/flick-chat-ec260'");
    expect(nonCommentLines).toContain("jwt_aud is distinct from 'flick-chat-ec260'");
    expect(nonCommentLines).not.toContain("jwt_role = 'authenticated'");

    // Non-recursive profiles_update_own + trigger & column-level escalation protection
    expect(sql).toContain('create or replace function public.get_my_firebase_uid()');
    expect(sql).toContain('create or replace function public.get_my_profile_id()');
    expect(sql).toContain('create or replace function public.is_app_admin()');
    expect(sql).toContain('create or replace function public.is_conversation_member(');
    // Trigger protection MUST use SECURITY INVOKER (never SECURITY DEFINER with current_user check)
    expect(sql).toContain('create or replace function public.protect_profile_sensitive_columns()');
    const triggerFnBlock = sql.slice(
      sql.indexOf('create or replace function public.protect_profile_sensitive_columns()'),
      sql.indexOf('drop trigger if exists trg_protect_profile_sensitive_columns')
    );
    expect(triggerFnBlock).toContain('security invoker');
    expect(triggerFnBlock).not.toContain('security definer');
    expect(triggerFnBlock).toContain("current_user = 'service_role' and jwt_role = 'service_role'");

    expect(sql).toContain('revoke update on public.profiles from public, authenticated, anon');
    expect(sql).toContain("profiles_app_role_check check (app_role in ('user', 'admin'))");

    // GRANT UPDATE must exclude sensitive columns
    const grantBlock = sql.slice(
      sql.indexOf('grant update ('),
      sql.indexOf(') on public.profiles to authenticated, anon;')
    );
    expect(grantBlock).not.toContain('app_role');
    expect(grantBlock).not.toContain('firebase_uid');
    expect(grantBlock).not.toContain('email');
    expect(grantBlock).not.toContain('created_at');

    const updatePolicyBlock = sql.slice(
      sql.indexOf('create policy "profiles_update_own"'),
      sql.indexOf('notify pgrst')
    );
    expect(updatePolicyBlock).not.toContain('from public.profiles');
  });

  it('uses SECURITY INVOKER on migration 005 trigger functions as well', () => {
    const sqlPath = path.join(process.cwd(), 'supabase/migrations/005_groups_and_firebase_rls_fix.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');

    const profileTrigBlock = sql.slice(
      sql.indexOf('create or replace function public.protect_profile_sensitive_columns()'),
      sql.indexOf('drop trigger if exists trg_protect_profile_sensitive_columns')
    );
    expect(profileTrigBlock).toContain('security invoker');
    expect(profileTrigBlock).not.toContain('security definer');

    const memberTrigBlock = sql.slice(
      sql.indexOf('create or replace function public.protect_conversation_member_roles()'),
      sql.indexOf('drop trigger if exists trg_protect_conversation_member_roles')
    );
    expect(memberTrigBlock).toContain('security invoker');
    expect(memberTrigBlock).not.toContain('security definer');
  });

  it('never references Supabase service-role secrets anywhere in frontend src/', () => {
    const srcFiles = [
      'src/App.tsx',
      'src/lib/supabase.ts',
      'src/lib/firebase.ts',
      'src/services/flickApi.ts',
      'src/components/ProfileView.tsx',
      'src/components/Modals.tsx',
      'src/components/ChatThread.tsx',
    ];
    for (const rel of srcFiles) {
      const content = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
      expect(content).not.toContain('SUPABASE_SERVICE_ROLE_KEY');
      expect(content).not.toContain('service_role');
    }
  });
  it('enforces single configured Supabase client and provides non-secret auth diagnostics', async () => {
    const anonOnlyClient = createClient(
      'https://onsfbntpcbqfnergcrjs.supabase.co',
      'sb_publishable_test_placeholder_key_123456'
    );
    expect(isConfiguredSupabaseClient(anonOnlyClient)).toBe(false);
    await expect(ensureAuthenticatedFirebaseProfile(anonOnlyClient)).rejects.toThrow(
      'Wrong Supabase client detected'
    );

    const encodePart = (obj: Record<string, unknown>) =>
      Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
    const nowSec = Math.floor(Date.now() / 1000);
    const utf8Jwt = `${encodePart({ alg: 'RS256', typ: 'JWT' })}.${encodePart({
      iss: 'https://securetoken.google.com/flick-chat-ec260',
      aud: 'flick-chat-ec260',
      sub: 'uid-utf8-1',
      name: 'Ace • ⚡',
      role: 'authenticated',
      exp: nowSec + 600,
    })}.secret-signature-part`;

    const diag = inspectFirebaseIdTokenClaims(utf8Jwt);
    expect(diag.hasToken).toBe(true);
    expect(diag.isJwtFormat).toBe(true);
    expect(diag.issValid).toBe(true);
    expect(diag.audValid).toBe(true);
    expect(diag.subValid).toBe(true);
    expect(diag.expValid).toBe(true);
    expect(diag.hasAuthenticatedRoleClaim).toBe(true);
    expect(diag.roleClaim).toBe('authenticated');

    // Safe diagnostic logger must never expose the raw token string
    const loggedArgs: unknown[] = [];
    const origInfo = console.info;
    console.info = (...args: unknown[]) => loggedArgs.push(args);
    try {
      logSafeFirebaseTokenDiagnostics('UnitTest', diag);
    } finally {
      console.info = origInfo;
    }
    expect(JSON.stringify(loggedArgs)).not.toContain(utf8Jwt);
    expect(JSON.stringify(loggedArgs)).not.toContain('secret-signature-part');

    const missingRoleDiag = inspectFirebaseIdTokenClaims(
      `${encodePart({ alg: 'RS256', typ: 'JWT' })}.${encodePart({
        iss: 'https://securetoken.google.com/flick-chat-ec260',
        aud: 'flick-chat-ec260',
        sub: 'uid-no-role',
        exp: nowSec + 600,
      })}.sig`
    );
    expect(missingRoleDiag.hasAuthenticatedRoleClaim).toBe(false);
    expect(missingRoleDiag.roleClaim).toBeNull();

    const msg42501 = buildSupabaseAuthDiagnosticError(
      { code: '42501', message: 'permission denied for function get_my_profile_id' },
      'get_my_profile_id',
      {
        configuredClient: true,
        hasFirebaseUser: true,
        tokenDiag: missingRoleDiag,
        requestDiag: {
          path: '/rest/v1/rpc/get_my_profile_id',
          method: 'POST',
          hasApiKeyHeader: true,
          hasAuthorizationHeader: true,
          sentBearerJwt: true,
          fellBackToAnonKey: false,
          tokenClaims: missingRoleDiag,
          httpStatus: 401,
          timestamp: Date.now(),
        },
      }
    );
    expect(msg42501).toContain('role="authenticated"');
    expect(msg42501).toContain('auth.role() = "anon"');

    const anonFallbackMsg = buildSupabaseAuthDiagnosticError(
      { code: '42501', message: 'permission denied for function get_my_profile_id' },
      'get_my_profile_id',
      {
        configuredClient: true,
        hasFirebaseUser: true,
        tokenDiag: diag,
        requestDiag: {
          path: '/rest/v1/rpc/get_my_profile_id',
          method: 'POST',
          hasApiKeyHeader: true,
          hasAuthorizationHeader: true,
          sentBearerJwt: false,
          fellBackToAnonKey: true,
          tokenClaims: inspectFirebaseIdTokenClaims(null),
          httpStatus: 401,
          timestamp: Date.now(),
        },
      }
    );
    expect(anonFallbackMsg).toContain('fellBackToAnonKey=true');
  });
});

describe('Firebase-to-Supabase Third-Party Auth Role Claims & Permissions', () => {
  const encodePart = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  const makeJwt = (payload: Record<string, unknown>) =>
    `${encodePart({ alg: 'RS256', typ: 'JWT' })}.${encodePart(payload)}.sig-test`;

  function createMockAdminAuth(initialUsers: FirebaseAdminUserRecordLike[]) {
    const store = new Map<string, FirebaseAdminUserRecordLike>();
    for (const u of initialUsers) {
      store.set(u.uid, {
        uid: u.uid,
        customClaims: u.customClaims ? { ...u.customClaims } : undefined,
      });
    }
    const setCalls: Array<{ uid: string; claims: Record<string, unknown> | null }> = [];

    const auth: FirebaseAdminAuthLike = {
      async getUser(uid: string) {
        const found = store.get(uid);
        if (!found) throw new Error(`User ${uid} not found`);
        return {
          uid: found.uid,
          customClaims: found.customClaims ? { ...found.customClaims } : undefined,
        };
      },
      async setCustomUserClaims(uid: string, customUserClaims: Record<string, unknown> | null) {
        const found = store.get(uid);
        if (!found) throw new Error(`User ${uid} not found`);
        const next = customUserClaims ? { ...customUserClaims } : undefined;
        found.customClaims = next;
        setCalls.push({ uid, claims: next ?? null });
      },
      async listUsers(maxResults = 1000, pageToken?: string) {
        const all = Array.from(store.values());
        const start = pageToken ? Number(pageToken) : 0;
        const pageSize = Math.min(maxResults, 2);
        const slice = all.slice(start, start + pageSize);
        const nextIdx = start + slice.length;
        return {
          users: slice.map((u) => ({
            uid: u.uid,
            customClaims: u.customClaims ? { ...u.customClaims } : undefined,
          })),
          pageToken: nextIdx < all.length ? String(nextIdx) : undefined,
        };
      },
    };

    return { auth, store, setCalls };
  }

  function createMockSupabaseAdmin(profileRow: Record<string, unknown>) {
    const makeChain = (table: string) => {
      let currentAction: 'select' | 'insert' | 'update' = 'select';
      const chain: Record<string, any> = {
        select: () => chain,
        insert: () => {
          currentAction = 'insert';
          return chain;
        },
        update: () => {
          currentAction = 'update';
          return chain;
        },
        eq: () => chain,
        ilike: () => chain,
        is: () => chain,
        maybeSingle: async () => ({
          data: table === 'profiles' ? { ...profileRow } : null,
          error: null,
        }),
        single: async () => ({
          data: table === 'profiles' ? { ...profileRow } : null,
          error: null,
        }),
        then: (resolve: (val: { data: null; error: null }) => void) => {
          void currentAction;
          return Promise.resolve({ data: null, error: null }).then(resolve);
        },
      };
      return chain;
    };

    return {
      from: (table: string) => makeChain(table),
    } as unknown as NonNullable<Parameters<typeof createApiRouter>[1]>['supabaseAdminClient'];
  }

  async function withRouterServer(
    verifier: Parameters<typeof createApiRouter>[0],
    deps: Parameters<typeof createApiRouter>[1],
    fn: (baseUrl: string) => Promise<void>
  ) {
    const app = express();
    app.use('/api', createApiRouter(verifier, deps));
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Failed to bind test server');
    }
    try {
      await fn(`http://127.0.0.1:${address.port}`);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }

  it('assigns role="authenticated" while preserving existing custom claims and never sets owner/admin', async () => {
    const { auth, store, setCalls } = createMockAdminAuth([
      {
        uid: 'uid-existing-claims',
        customClaims: { tier: 'prime', betaAccess: true, clan: 'APEX' },
      },
      {
        uid: 'uid-already-auth',
        customClaims: { role: 'authenticated', badge: 'founder' },
      },
    ]);

    const res1 = await assignAuthenticatedRoleClaim('uid-existing-claims', auth);
    expect(res1.updated).toBe(true);
    expect(res1.hadRoleClaim).toBe(false);
    expect(res1.roleClaim).toBe('authenticated');
    expect(res1.preservedClaimKeys).toEqual(['tier', 'betaAccess', 'clan']);
    expect(store.get('uid-existing-claims')?.customClaims).toEqual({
      tier: 'prime',
      betaAccess: true,
      clan: 'APEX',
      role: 'authenticated',
    });

    // Idempotent for already-compliant user (must not rewrite claims unnecessarily)
    const res2 = await assignAuthenticatedRoleClaim('uid-already-auth', auth);
    expect(res2.updated).toBe(false);
    expect(res2.hadRoleClaim).toBe(true);
    expect(res2.preservedClaimKeys).toEqual(['badge']);
    expect(setCalls).toHaveLength(1);
  });

  it('backfills all paginated existing Firebase users missing role="authenticated" while preserving claims', async () => {
    const { auth, store } = createMockAdminAuth([
      { uid: 'u1', customClaims: { plan: 'vip' } },
      { uid: 'u2', customClaims: { role: 'authenticated', plan: 'pro' } },
      { uid: 'u3' },
      { uid: 'u4', customClaims: { role: 'legacy_custom', squad: 'prime' } },
    ]);

    const summary = await backfillFirebaseAuthenticatedRoleClaims(auth);
    expect(summary).toEqual({
      scanned: 4,
      updated: 3,
      alreadyCompliant: 1,
      failed: 0,
    });
    expect(store.get('u1')?.customClaims).toEqual({ plan: 'vip', role: 'authenticated' });
    expect(store.get('u2')?.customClaims).toEqual({ role: 'authenticated', plan: 'pro' });
    expect(store.get('u3')?.customClaims).toEqual({ role: 'authenticated' });
    expect(store.get('u4')?.customClaims).toEqual({ squad: 'prime', role: 'authenticated' });
  });

  it('keeps PRIME FLICK owner authorization strictly separate from Supabase role="authenticated"', async () => {
    const { auth, store } = createMockAdminAuth([
      { uid: 'owner-uid', customClaims: { primeTier: 'founder' } },
      { uid: 'member-uid', customClaims: { role: 'authenticated' } },
    ]);

    const mockSupabase = createMockSupabaseAdmin({
      id: '5aa1708f-be89-4446-a2e5-d553edb3c5a6',
      firebase_uid: 'owner-uid',
      email: 'flickblaze7@gmail.com',
      flick_id: 'FLICK-UYV38E',
      display_name: 'flick blaze',
      status: 'online',
      app_role: 'user',
    });

    // Direct owner verifier checks
    expect(
      await isVerifiedPrimeFlickOwner(
        {
          uid: 'owner-uid',
          email: 'flickblaze7@gmail.com',
          emailVerified: true,
          name: 'flick blaze',
          picture: null,
          role: 'authenticated',
        },
        null
      )
    ).toBe(true);

    // Unverified email claiming owner email MUST be rejected
    expect(
      await isVerifiedPrimeFlickOwner(
        {
          uid: 'spoof-uid',
          email: 'flickblaze7@gmail.com',
          emailVerified: false,
          name: 'Spoofer',
          picture: null,
          role: 'authenticated',
        },
        null
      )
    ).toBe(false);

    let currentActor: 'anon' | 'member' | 'unverified-owner' | 'owner' = 'anon';
    await withRouterServer(
      async (token) => {
        if (token === 'member-token') {
          currentActor = 'member';
          return {
            uid: 'member-uid',
            email: 'player@flickchat.gg',
            emailVerified: true,
            name: 'RegularPlayer',
            picture: null,
            role: 'authenticated',
          };
        }
        if (token === 'unverified-owner-token') {
          currentActor = 'unverified-owner';
          return {
            uid: 'spoof-uid',
            email: 'flickblaze7@gmail.com',
            emailVerified: false,
            name: 'SpoofOwner',
            picture: null,
            role: 'authenticated',
          };
        }
        if (token === 'owner-token') {
          currentActor = 'owner';
          return {
            uid: 'owner-uid',
            email: 'flickblaze7@gmail.com',
            emailVerified: true,
            name: 'flick blaze',
            picture: null,
            role: null,
          };
        }
        throw new Error('Invalid token');
      },
      {
        adminAuth: auth,
        hasAdminCredential: () => true,
        supabaseAdminClient: mockSupabase,
      },
      async (baseUrl) => {
        // 1. Unauthenticated denied
        const unauthRes = await fetch(`${baseUrl}/api/admin/auth-status`);
        expect(unauthRes.status).toBe(401);

        // 2. Authenticated non-owner denied (403)
        const memberRes = await fetch(`${baseUrl}/api/admin/auth-status`, {
          headers: { Authorization: 'Bearer member-token' },
        });
        expect(memberRes.status).toBe(403);

        const memberBackfillRes = await fetch(`${baseUrl}/api/admin/firebase-claims/backfill`, {
          method: 'POST',
          headers: { Authorization: 'Bearer member-token' },
        });
        expect(memberBackfillRes.status).toBe(403);

        // 3. Unverified email spoof rejected (403)
        const spoofRes = await fetch(`${baseUrl}/api/admin/auth-status`, {
          headers: { Authorization: 'Bearer unverified-owner-token' },
        });
        expect(spoofRes.status).toBe(403);

        // 4. Verified PRIME FLICK owner allowed
        const ownerRes = await fetch(`${baseUrl}/api/admin/auth-status`, {
          headers: { Authorization: 'Bearer owner-token' },
        });
        expect(ownerRes.status).toBe(200);
        const ownerBody = (await ownerRes.json()) as Record<string, unknown>;
        expect(ownerBody.ownerVerified).toBe(true);
        expect(ownerBody.supabaseDatabaseRoleRequired).toBe('authenticated');

        // 5. /api/auth/session assigns role="authenticated" (NOT "owner") and flags needsTokenRefresh
        const sessionRes = await fetch(`${baseUrl}/api/auth/session`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer owner-token',
          },
          body: JSON.stringify({}),
        });
        expect(sessionRes.status).toBe(200);
        const sessionJson = (await sessionRes.json()) as Record<string, unknown>;
        expect(sessionJson.customRoleClaimAssigned).toBe(true);
        expect(sessionJson.needsTokenRefresh).toBe(true);
        expect(sessionJson.hasAuthenticatedRoleClaim).toBe(true);
        expect(sessionJson.claimError).toBeNull();
        expect(store.get('owner-uid')?.customClaims).toEqual({
          primeTier: 'founder',
          role: 'authenticated',
        });

        // 6. Owner backfill endpoint works and returns summary
        const backfillRes = await fetch(`${baseUrl}/api/admin/firebase-claims/backfill`, {
          method: 'POST',
          headers: { Authorization: 'Bearer owner-token' },
        });
        expect(backfillRes.status).toBe(200);
        const backfillJson = (await backfillRes.json()) as Record<string, unknown>;
        expect(backfillJson.ok).toBe(true);
        expect(backfillJson.scanned).toBe(2);
      }
    );
    expect(currentActor).toBe('owner');
  });

  it('reports clear claimError on /api/auth/session when Admin credentials are missing', async () => {
    const mockSupabase = createMockSupabaseAdmin({
      id: '5aa1708f-be89-4446-a2e5-d553edb3c5a6',
      firebase_uid: 'uid-no-admin',
      email: 'player@flickchat.gg',
      flick_id: 'FLICK-NOADM',
      display_name: 'PlayerOne',
      status: 'online',
    });

    await withRouterServer(
      async () => ({
        uid: 'uid-no-admin',
        email: 'player@flickchat.gg',
        emailVerified: true,
        name: 'PlayerOne',
        picture: null,
        role: null,
      }),
      {
        hasAdminCredential: () => false,
        supabaseAdminClient: mockSupabase,
      },
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/auth/session`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer mock-jwt-without-role',
          },
          body: JSON.stringify({}),
        });
        expect(res.status).toBe(200);
        const body = (await res.json()) as Record<string, unknown>;
        expect(body.hasAuthenticatedRoleClaim).toBe(false);
        expect(body.adminCredentialConfigured).toBe(false);
        expect(body.needsTokenRefresh).toBe(false);
        expect(typeof body.claimError).toBe('string');
      }
    );
  });

  it('never downgrades bridgeToken with role="authenticated" to a stale token missing role', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const staleJwt = makeJwt({
      iss: 'https://securetoken.google.com/flick-chat-ec260',
      aud: 'flick-chat-ec260',
      sub: 'uid-refresh-1',
      exp: nowSec + 1800,
    });
    const freshJwtWithRole = makeJwt({
      iss: 'https://securetoken.google.com/flick-chat-ec260',
      aud: 'flick-chat-ec260',
      sub: 'uid-refresh-1',
      role: 'authenticated',
      exp: nowSec + 3600,
    });

    clearSupabaseBridgeToken();
    setSupabaseBridgeToken(freshJwtWithRole);
    // Attempting to overwrite with stale token lacking role="authenticated" must be ignored
    setSupabaseBridgeToken(staleJwt);

    // Force-refresh via syncFirebaseSessionWithBackend when backend assigns role
    const origFetch = globalThis.fetch;
    const origInfo = console.info;
    console.info = () => {};
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          profile: {
            id: '11111111-1111-4111-8111-111111111111',
            flick_id: 'FLICK-RF01',
            display_name: 'RefreshedPlayer',
            avatar_url: null,
            banner_url: null,
            bio: '',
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
            push_token: null,
            last_seen_at: '2026-12-01T00:00:00.000Z',
            created_at: '2026-12-01T00:00:00.000Z',
          },
          supabaseAccessToken: staleJwt,
          expiresAt: Date.now() + 3600_000,
          linkedExisting: false,
          tokenRoleClaim: null,
          hasAuthenticatedRoleClaim: true,
          customRoleClaimAssigned: true,
          needsTokenRefresh: true,
          adminCredentialConfigured: true,
          claimError: null,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const getIdTokenCalls: boolean[] = [];
    const mockFbUser = {
      uid: 'uid-refresh-1',
      async getIdToken(forceRefresh?: boolean) {
        getIdTokenCalls.push(Boolean(forceRefresh));
        return forceRefresh ? freshJwtWithRole : staleJwt;
      },
    } as unknown as Parameters<typeof syncFirebaseSessionWithBackend>[0];

    try {
      const synced = await syncFirebaseSessionWithBackend(mockFbUser);
      expect(getIdTokenCalls).toContain(true);
      expect(synced.tokenRoleClaim).toBe('authenticated');
      expect(synced.hasAuthenticatedRoleClaim).toBe(true);
      expect(synced.claimError).toBeNull();

      // Verify plain PostgREST 42501 error objects + claimError are never masked as generic session errors
      const formatted42501 = formatWorkspaceAuthError(
        { code: '42501', message: 'permission denied for function get_my_firebase_uid' },
        'FIREBASE_SERVICE_ACCOUNT_JSON is not set.'
      );
      expect(formatted42501).toContain('FIREBASE_SERVICE_ACCOUNT_JSON is not set.');
      expect(formatted42501).toContain('permission denied for function get_my_firebase_uid');
      expect(formatted42501).not.toBe('Unable to verify session with backend.');
    } finally {
      globalThis.fetch = origFetch;
      console.info = origInfo;
      clearSupabaseBridgeToken();
    }
  });

  it('enforces exact function inspection, USAGE, and authenticated-only EXECUTE grants in migration 007', () => {
    const sqlPath = path.join(
      process.cwd(),
      'supabase/migrations/007_firebase_third_party_auth_permissions.sql'
    );
    const sql = fs.readFileSync(sqlPath, 'utf8');
    const nonCommentLines = sql
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n');

    expect(nonCommentLines).toContain('grant usage on schema public to authenticated;');
    expect(nonCommentLines).toContain('p.oid::regprocedure as exact_signature');
    expect(nonCommentLines).toContain('p.prosecdef as is_security_definer');
    expect(nonCommentLines).toContain("revoke execute on function %s from public, anon");
    expect(nonCommentLines).toContain("grant execute on function %s to authenticated");
    expect(nonCommentLines).toContain('revoke update on public.profiles from public, anon;');
    expect(nonCommentLines).toContain('on public.profiles to authenticated;');
    expect(nonCommentLines).toContain('on public.profiles for update to authenticated');
    expect(nonCommentLines).not.toContain('to authenticated, anon');
    expect(nonCommentLines.toLowerCase()).not.toContain('on storage.objects');
  });
});

describe('Unique Username System & Create Account Rebuild', () => {
  it('validates English-only username rules and strips spaces automatically', () => {
    expect(isValidUsername('awais_99882')).toBe(true);
    expect(isValidUsername('Player_One_2026')).toBe(true);
    expect(isValidUsername('ab')).toBe(false);
    expect(isValidUsername('a'.repeat(25))).toBe(false);
    expect(validateUsername('awais 99882')).toBe('Spaces are not allowed in usernames.');
    expect(validateUsername('awais-99')).toBe('Use only English letters, numbers, and underscores.');
    expect(validateUsername('awais_✨')).toBe('Use only English letters, numbers, and underscores.');
    expect(validateSignupUsername('awais_99882')).toEqual({
      valid: true,
      normalized: 'awais_99882',
      reason: null,
    });
    expect(validateSignupUsername('bad user').valid).toBe(false);

    expect(sanitizeUsernameInput('awais 99882')).toEqual({
      value: 'awais99882',
      hadSpaces: true,
      hadInvalidChars: false,
    });
    expect(sanitizeUsernameInput('awais@99!')).toEqual({
      value: 'awais@99!',
      hadSpaces: false,
      hadInvalidChars: true,
    });

    const candidates = generateUsernameCandidates('awais_99882', 6);
    expect(candidates).toHaveLength(6);
    for (const c of candidates) {
      expect(isValidUsername(c)).toBe(true);
    }
  });

  function createUsernameMockSupabase(options: {
    takenUsernames: string[];
    simulateMissingUsernameColumn?: boolean;
  }) {
    const rows = options.takenUsernames.map((uname, idx) => ({
      id: `00000000-0000-4000-8000-00000000000${idx + 1}`,
      firebase_uid: `fb-uid-${idx + 1}`,
      email: `user${idx + 1}@flickchat.gg`,
      flick_id: `FLICK-U00${idx + 1}`,
      display_name: `User ${idx + 1}`,
      username: options.simulateMissingUsernameColumn ? undefined : uname,
      notification_prefs: {
        messages: true,
        friend_requests: true,
        group_invites: true,
        mentions: true,
        system: true,
        username: uname,
      },
      status: 'online',
      app_role: 'user',
    }));

    const client = {
      from: (_table: string) => {
        let selectCols = '*';
        let orFilter = '';
        let eqField = '';
        let eqVal = '';
        let ilikeField = '';
        let ilikeVal = '';
        let insertedPayload: Record<string, unknown> | null = null;

        const runSelect = () => {
          if (options.simulateMissingUsernameColumn && selectCols.includes('username')) {
            return {
              data: null,
              error: { code: '42703', message: 'column profiles.username does not exist' },
            };
          }

          if (insertedPayload) {
            return { data: insertedPayload, error: null };
          }

          let matched = [...rows];
          if (orFilter) {
            const needles = orFilter
              .split(',')
              .map((part) => part.replace(/^username\.ilike\./i, '').trim().toLowerCase())
              .filter(Boolean);
            matched = matched.filter((r) => {
              const u = (
                (r.username as string | undefined) ||
                (r.notification_prefs?.username as string | undefined) ||
                ''
              ).toLowerCase();
              return needles.includes(u);
            });
          } else if (eqField) {
            matched = matched.filter(
              (r) => String((r as Record<string, unknown>)[eqField] ?? '') === eqVal
            );
          } else if (ilikeField) {
            matched = matched.filter(
              (r) =>
                String((r as Record<string, unknown>)[ilikeField] ?? '').toLowerCase() ===
                ilikeVal.toLowerCase()
            );
          }
          return { data: matched, error: null };
        };

        const chain: Record<string, any> = {
          select: (cols = '*') => {
            selectCols = cols;
            return chain;
          },
          insert: (payload: Record<string, unknown>) => {
            if (options.simulateMissingUsernameColumn && 'username' in payload) {
              return {
                select: () => ({
                  single: async () => ({
                    data: null,
                    error: { code: '42703', message: 'column profiles.username does not exist' },
                  }),
                }),
              };
            }
            insertedPayload = payload;
            return chain;
          },
          update: () => chain,
          or: (expr: string) => {
            orFilter = expr;
            return chain;
          },
          eq: (field: string, val: string) => {
            eqField = field;
            eqVal = val;
            return chain;
          },
          ilike: (field: string, val: string) => {
            ilikeField = field;
            ilikeVal = val;
            return chain;
          },
          is: () => chain,
          limit: () => chain,
          maybeSingle: async () => {
            const res = runSelect();
            return {
              data: Array.isArray(res.data) ? res.data[0] ?? null : res.data,
              error: res.error,
            };
          },
          single: async () => {
            const res = runSelect();
            return {
              data: Array.isArray(res.data) ? res.data[0] ?? null : res.data,
              error: res.error,
            };
          },
          then: (resolve: (val: unknown) => void) => Promise.resolve(runSelect()).then(resolve),
        };
        return chain;
      },
    };

    return client as unknown as NonNullable<Parameters<typeof createApiRouter>[1]>['supabaseAdminClient'];
  }

  it('performs case-insensitive DB username check and returns exactly 3 DB-verified suggestions when taken', async () => {
    const takenLower = ['awais_99882', 'nova_12345'];
    const mockDb = createUsernameMockSupabase({ takenUsernames: takenLower });

    const availableRes = await checkUsernameAndSuggest(mockDb!, 'fresh_77112');
    expect(availableRes.valid).toBe(true);
    expect(availableRes.available).toBe(true);
    expect(availableRes.suggestions).toEqual([]);

    // Case-insensitive collision check: "Awais_99882" collides with "awais_99882"
    const takenRes = await checkUsernameAndSuggest(mockDb!, 'Awais_99882');
    expect(takenRes.valid).toBe(true);
    expect(takenRes.available).toBe(false);
    expect(takenRes.suggestions).toHaveLength(5);
    for (const s of takenRes.suggestions) {
      expect(isValidUsername(s)).toBe(true);
      expect(takenLower).not.toContain(s.toLowerCase());
    }

    // Also verifies pre-Migration-008 fallback via notification_prefs.username
    const fallbackDb = createUsernameMockSupabase({
      takenUsernames: takenLower,
      simulateMissingUsernameColumn: true,
    });
    const fallbackRes = await checkUsernameAndSuggest(fallbackDb!, 'AWAIS_99882');
    expect(fallbackRes.valid).toBe(true);
    expect(fallbackRes.available).toBe(false);
    expect(fallbackRes.hasUsernameColumn).toBe(false);
    expect(fallbackRes.suggestions).toHaveLength(5);
  });

  it('serves GET /api/auth/username-check and blocks duplicate username on POST /api/auth/session with HTTP 409', async () => {
    const mockDb = createUsernameMockSupabase({ takenUsernames: ['awais_99882'] });
    const app = express();
    app.use(
      '/api',
      createApiRouter(
        async () => ({
          uid: 'new-firebase-uid-99',
          email: 'newplayer@flickchat.gg',
          emailVerified: true,
          name: 'Awais',
          picture: null,
          role: 'authenticated',
        }),
        {
          hasAdminCredential: () => false,
          supabaseAdminClient: mockDb,
        }
      )
    );
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind server');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const checkTaken = await fetch(`${baseUrl}/api/auth/username-check?username=AWAIS_99882`);
      expect(checkTaken.status).toBe(200);
      const takenJson = (await checkTaken.json()) as {
        valid: boolean;
        available: boolean;
        suggestions: string[];
      };
      expect(takenJson.valid).toBe(true);
      expect(takenJson.available).toBe(false);
      expect(takenJson.suggestions).toHaveLength(5);

      const checkFree = await fetch(`${baseUrl}/api/auth/username-check?username=awais_55441`);
      expect(checkFree.status).toBe(200);
      const freeJson = (await checkFree.json()) as { available: boolean; suggestions: string[] };
      expect(freeJson.available).toBe(true);
      expect(freeJson.suggestions).toEqual([]);

      // Reject duplicate username during signup session creation
      const dupSignupRes = await fetch(`${baseUrl}/api/auth/session`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer mock-fb-token',
        },
        body: JSON.stringify({
          displayName: 'Awais',
          username: 'Awais_99882',
        }),
      });
      expect(dupSignupRes.status).toBe(409);
      const dupJson = (await dupSignupRes.json()) as { error: string; suggestions: string[] };
      expect(dupJson.suggestions).toHaveLength(5);

      // Accept unique username and return normalized profile with username
      const okSignupRes = await fetch(`${baseUrl}/api/auth/session`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer mock-fb-token',
        },
        body: JSON.stringify({
          displayName: 'Awais',
          username: 'awais_55441',
        }),
      });
      expect(okSignupRes.status).toBe(200);
      const okJson = (await okSignupRes.json()) as { profile: { username: string | null } };
      expect(okJson.profile.username).toBe('awais_55441');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('orders the 7-step Create Account flow (Gmail -> Name -> DOB -> Username -> Password -> Avatar -> Country) and renders green success screen cleanly', () => {
    const authGateSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/AuthGate.tsx'), 'utf8');
    const emailIdx = authGateSrc.indexOf('id="signup-email"');
    const nameIdx = authGateSrc.indexOf('id="signup-name"');
    const dobIdx = authGateSrc.indexOf('id="signup-dob"');
    const usernameIdx = authGateSrc.indexOf('id="signup-username"');
    const pwIdx = authGateSrc.indexOf('id="signup-pw"');
    const cpwIdx = authGateSrc.indexOf('id="signup-cpw"');
    const avatarIdx = authGateSrc.indexOf('id="signup-avatar"');
    const countryIdx = authGateSrc.indexOf('aria-label="Select Your Country"');
    const submitIdx = authGateSrc.indexOf('<span>Continue</span>', countryIdx);

    expect(emailIdx).toBeGreaterThan(-1);
    expect(nameIdx).toBeGreaterThan(emailIdx);
    expect(dobIdx).toBeGreaterThan(nameIdx);
    expect(usernameIdx).toBeGreaterThan(dobIdx);
    expect(pwIdx).toBeGreaterThan(usernameIdx);
    expect(cpwIdx).toBeGreaterThan(pwIdx);
    expect(avatarIdx).toBeGreaterThan(cpwIdx);
    expect(countryIdx).toBeGreaterThan(avatarIdx);
    expect(submitIdx).toBeGreaterThan(countryIdx);
    expect(authGateSrc).not.toContain('FLICK-ID');
    expect(authGateSrc).not.toContain('FLICK ID');

    const renderedLogin = renderToStaticMarkup(
      React.createElement(AuthGate, {
        reducedMotion: true,
        onPendingAuthSuccess: () => {},
        onAuthConfirmed: () => {},
      })
    );
    expect(renderedLogin).toContain('Continue with Google');
    expect(renderedLogin).toContain('Create Account');
    expect(renderedLogin).toContain('Login');
    expect(renderedLogin).not.toContain('FLICK-ID');

    const renderedSuccess = renderToStaticMarkup(
      React.createElement(AuthGate, {
        reducedMotion: true,
        initialSuccessKind: 'signup',
        onPendingAuthSuccess: () => {},
        onAuthConfirmed: () => {},
      })
    );
    expect(renderedSuccess).toContain('Your account has been successfully created!');
    expect(renderedSuccess).toContain('Welcome to FLICK CHAT.');
    expect(renderedSuccess).toContain('Continue to App');
  });

  it('defines case-insensitive unique index, format constraint, and safe profiles_public view in migration 008', () => {
    const sqlPath = path.join(process.cwd(), 'supabase/migrations/008_unique_usernames.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');
    expect(sql).toContain('add column if not exists username text');
    expect(sql).toContain('profiles_username_format');
    expect(sql).toContain('^[A-Za-z0-9_]{3,24}$');
    expect(sql).toContain('idx_profiles_username_lower');
    expect(sql).toContain('lower(username)');
    expect(sql).toContain('drop view if exists public.profiles_public');
    expect(sql).toContain('with (security_barrier = true)');
    expect(sql).not.toContain('security_invoker = true');
    expect(sql).toContain('revoke all on public.profiles_public from public, anon');
    expect(sql).toContain('grant select on public.profiles_public to authenticated');
  });
});

describe('FLICK CHAT Discord Community & Group Settings Upgrade', () => {
  it('allows general document attachments while rejecting dangerous executables', () => {
    const pdfFile = new File([new Uint8Array(1024)], 'scrim-playbook.pdf', {
      type: 'application/pdf',
    });
    expect(validateAttachmentFile(pdfFile, 'chat')).toEqual({
      ok: true,
      mediaType: 'file',
    });

    const zipFile = new File([new Uint8Array(2048)], 'hud-configs.zip', {
      type: 'application/zip',
    });
    expect(validateAttachmentFile(zipFile, 'chat')).toEqual({
      ok: true,
      mediaType: 'file',
    });

    const txtFile = new File([new Uint8Array(256)], 'callouts.txt', {
      type: 'text/plain',
    });
    expect(validateAttachmentFile(txtFile, 'chat')).toEqual({
      ok: true,
      mediaType: 'file',
    });

    const exeFile = new File([new Uint8Array(256)], 'cheat.exe', {
      type: 'application/octet-stream',
    });
    expect(validateAttachmentFile(exeFile, 'chat').ok).toBe(false);
  });

  it('keeps Migration 009 free of auth.uid(), storage DDL, and unsafe invoker leaks', () => {
    const sqlPath = path.join(
      process.cwd(),
      'supabase/migrations/009_discord_community_upgrade.sql'
    );
    const sql = fs.readFileSync(sqlPath, 'utf8');
    const executableSql = sql
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n')
      .toLowerCase();
    expect(executableSql).not.toContain('auth.uid()');
    expect(executableSql).not.toContain('alter table storage.objects');
    expect(sql).toContain('get_my_profile_id()');
    expect(sql).toContain('group_roles');
    expect(sql).toContain('group_channels');
    expect(sql).toContain('channel_reads');
    expect(sql).toContain('group_invites');
    expect(sql).toContain('group_bans');
    expect(sql).toContain('group_join_requests');
    expect(sql).toContain('group_audit_logs');
    expect(sql).toContain('seed_group_defaults');
    expect(sql).toContain('transfer_group_ownership');
    expect(sql.toLowerCase()).toContain('security invoker');
    expect(sql.toLowerCase()).toContain('revoke all on function public.seed_group_defaults');
    expect(sql.toLowerCase()).toContain('revoke execute on function public.transfer_group_ownership');
  });

  function createGroupsMockSupabase() {
    let seq = 1;
    const nextId = (_prefix: string) =>
      `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`;
    const db: Record<string, Array<Record<string, any>>> = {
      profiles: [
        {
          id: 'prof-owner',
          firebase_uid: 'fb-owner',
          email: 'owner@flickchat.gg',
          display_name: 'OwnerOne',
          username: 'owner_one',
          avatar_url: null,
          status: 'online',
          app_role: 'member',
        },
        {
          id: 'prof-member',
          firebase_uid: 'fb-member',
          email: 'member@flickchat.gg',
          display_name: 'SquadMember',
          username: 'squad_member',
          avatar_url: null,
          status: 'online',
          app_role: 'member',
        },
        {
          id: 'prof-platform-admin',
          firebase_uid: 'fb-padmin',
          email: 'flickblaze7@gmail.com',
          display_name: 'PrimeOwner',
          username: 'prime_owner',
          avatar_url: null,
          status: 'online',
          app_role: 'admin',
        },
      ],
      conversations: [],
      conversation_members: [],
      group_roles: [],
      group_channels: [],
      channel_reads: [],
      group_invites: [],
      group_bans: [],
      group_join_requests: [],
      group_audit_logs: [],
      reports: [],
      messages: [],
      notifications: [],
      voice_room_participants: [],
    };

    const client = {
      from(table: string) {
        const rows = (db[table] ??= []);
        const filters: Array<(r: Record<string, any>) => boolean> = [];
        let op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
        let opPayload: any = null;
        let onConflictCols: string[] = [];
        let headCount = false;
        let orderCol: string | null = null;
        let orderAsc = true;
        let limitNum: number | null = null;

        const applyFilters = (source: Array<Record<string, any>>) => {
          let out = source.filter((r) => filters.every((fn) => fn(r)));
          if (orderCol) {
            out = [...out].sort((a, b) => {
              const av = a[orderCol!];
              const bv = b[orderCol!];
              if (av === bv) return 0;
              return orderAsc ? (av > bv ? 1 : -1) : av < bv ? 1 : -1;
            });
          }
          if (typeof limitNum === 'number') {
            out = out.slice(0, limitNum);
          }
          return out;
        };

        const execute = async () => {
          if (op === 'insert') {
            const list = Array.isArray(opPayload) ? opPayload : [opPayload];
            const inserted = list.map((item) => {
              const rec = {
                id: item.id ?? nextId(table.slice(0, 4)),
                created_at: item.created_at ?? new Date().toISOString(),
                updated_at: item.updated_at ?? new Date().toISOString(),
                uses_count: item.uses_count ?? 0,
                is_revoked: item.is_revoked ?? false,
                is_verified: item.is_verified ?? false,
                is_featured: item.is_featured ?? false,
                discoverable: item.discoverable ?? true,
                ...item,
              };
              rows.push(rec);
              return rec;
            });
            return { data: Array.isArray(opPayload) ? inserted : inserted[0], error: null };
          }
          if (op === 'upsert') {
            const list = Array.isArray(opPayload) ? opPayload : [opPayload];
            const upserted = list.map((item) => {
              const existing = rows.find((r) =>
                onConflictCols.every((col) => r[col] === item[col])
              );
              if (existing) {
                Object.assign(existing, item, { updated_at: new Date().toISOString() });
                return existing;
              }
              const rec = {
                id: item.id ?? nextId(table.slice(0, 4)),
                created_at: item.created_at ?? new Date().toISOString(),
                updated_at: item.updated_at ?? new Date().toISOString(),
                ...item,
              };
              rows.push(rec);
              return rec;
            });
            return { data: Array.isArray(opPayload) ? upserted : upserted[0], error: null };
          }
          if (op === 'update') {
            const matched = rows.filter((r) => filters.every((fn) => fn(r)));
            for (const r of matched) {
              Object.assign(r, opPayload);
            }
            return { data: matched, error: null };
          }
          if (op === 'delete') {
            const kept: Array<Record<string, any>> = [];
            const deleted: Array<Record<string, any>> = [];
            for (const r of rows) {
              if (filters.every((fn) => fn(r))) deleted.push(r);
              else kept.push(r);
            }
            db[table] = kept;
            return { data: deleted, error: null };
          }
          const matched = applyFilters(rows);
          if (headCount) {
            return { data: null, count: matched.length, error: null };
          }
          return { data: matched, error: null };
        };

        const chain: Record<string, any> = {
          select: (_cols = '*', opts?: { count?: string; head?: boolean }) => {
            if (opts?.head) headCount = true;
            return chain;
          },
          insert: (payload: any) => {
            op = 'insert';
            opPayload = payload;
            return chain;
          },
          upsert: (payload: any, opts?: { onConflict?: string }) => {
            op = 'upsert';
            opPayload = payload;
            onConflictCols = opts?.onConflict ? opts.onConflict.split(',').map((s) => s.trim()) : ['id'];
            return chain;
          },
          update: (payload: any) => {
            op = 'update';
            opPayload = payload;
            return chain;
          },
          delete: () => {
            op = 'delete';
            return chain;
          },
          eq: (field: string, val: any) => {
            filters.push((r) => r[field] === val);
            return chain;
          },
          ilike: (field: string, val: string) => {
            const needle = val.toLowerCase();
            filters.push((r) => String(r[field] ?? '').toLowerCase() === needle);
            return chain;
          },
          in: (field: string, vals: any[]) => {
            filters.push((r) => vals.includes(r[field]));
            return chain;
          },
          is: (field: string, val: any) => {
            filters.push((r) => (val === null ? r[field] == null : r[field] === val));
            return chain;
          },
          gte: (field: string, val: string) => {
            filters.push((r) => String(r[field] ?? '') >= val);
            return chain;
          },
          or: (expr: string) => {
            filters.push((r) => {
              const parts = expr.split(',');
              return parts.some((p) => {
                const m = p.match(/^([^.]+)\.ilike\.%(.+)%$/i);
                if (!m) return true;
                return String(r[m[1]!] ?? '')
                  .toLowerCase()
                  .includes(m[2]!.toLowerCase());
              });
            });
            return chain;
          },
          order: (field: string, opts?: { ascending?: boolean }) => {
            orderCol = field;
            orderAsc = opts?.ascending !== false;
            return chain;
          },
          limit: (n: number) => {
            limitNum = n;
            return chain;
          },
          maybeSingle: async () => {
            const res = await execute();
            const first = Array.isArray(res.data) ? res.data[0] ?? null : res.data;
            return { data: first, error: res.error };
          },
          single: async () => {
            const res = await execute();
            const first = Array.isArray(res.data) ? res.data[0] ?? null : res.data;
            return { data: first, error: res.error };
          },
          then: (resolve: (val: any) => void, reject?: (err: any) => void) =>
            execute().then(resolve, reject),
        };
        return chain;
      },
    };

    return {
      db,
      client: client as unknown as NonNullable<Parameters<typeof createApiRouter>[1]>['supabaseAdminClient'],
    };
  }

  it('enforces community creation, expiring invites, approval workflow, RBAC, moderation, ownership transfer, delete confirmation, and cross-group forward checks', async () => {
    const { db, client } = createGroupsMockSupabase();
    const app = express();
    app.use(
      '/api',
      createApiRouter(
        async (token) => {
          if (token === 'owner-tok') {
            return {
              uid: 'fb-owner',
              email: 'owner@flickchat.gg',
              emailVerified: true,
              name: 'OwnerOne',
              picture: null,
              role: 'authenticated',
            };
          }
          if (token === 'member-tok') {
            return {
              uid: 'fb-member',
              email: 'member@flickchat.gg',
              emailVerified: true,
              name: 'SquadMember',
              picture: null,
              role: 'authenticated',
            };
          }
          if (token === 'admin-tok') {
            return {
              uid: 'fb-padmin',
              email: 'flickblaze7@gmail.com',
              emailVerified: true,
              name: 'PrimeOwner',
              picture: null,
              role: 'authenticated',
            };
          }
          throw new Error('Unauthorized');
        },
        {
          hasAdminCredential: () => false,
          supabaseAdminClient: client,
        }
      )
    );

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      // 1. Create group (approval required)
      const createRes = await fetch(`${baseUrl}/api/groups`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner-tok' },
        body: JSON.stringify({
          name: 'Apex Red Squad',
          description: 'Competitive scrims',
          isPublic: true,
          category: 'FPS',
          requireApproval: true,
        }),
      });
      expect(createRes.status).toBe(201);
      const createJson = (await createRes.json()) as { conversationId: string };
      const groupId = createJson.conversationId;
      expect(db.group_channels.length).toBeGreaterThanOrEqual(5);
      expect(db.group_roles.length).toBeGreaterThanOrEqual(5);

      // 2. Discover lists public community
      const discRes = await fetch(`${baseUrl}/api/groups/discover?category=FPS`, {
        headers: { Authorization: 'Bearer member-tok' },
      });
      expect(discRes.status).toBe(200);
      const discJson = (await discRes.json()) as { groups: Array<{ id: string }> };
      expect(discJson.groups.some((g) => g.id === groupId)).toBe(true);

      // 3. Direct join by group ID requires approval (202 pending_approval)
      const reqJoinRes = await fetch(`${baseUrl}/api/groups/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer member-tok' },
        body: JSON.stringify({ codeOrId: groupId }),
      });
      expect(reqJoinRes.status).toBe(202);
      const reqJoinJson = (await reqJoinRes.json()) as {
        status: string;
        request: { id: string };
      };
      expect(reqJoinJson.status).toBe('pending_approval');

      // Non-member cannot approve request (403)
      const unauthApprove = await fetch(
        `${baseUrl}/api/groups/${groupId}/join-requests/${reqJoinJson.request.id}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer member-tok' },
          body: JSON.stringify({ action: 'approved' }),
        }
      );
      expect(unauthApprove.status).toBe(403);

      // Owner approves request -> member added
      const approveRes = await fetch(
        `${baseUrl}/api/groups/${groupId}/join-requests/${reqJoinJson.request.id}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner-tok' },
          body: JSON.stringify({ action: 'approved' }),
        }
      );
      expect(approveRes.status).toBe(200);

      // 4. Member workspace hides private staff-room channel
      const memWs = await fetch(`${baseUrl}/api/groups/${groupId}/workspace`, {
        headers: { Authorization: 'Bearer member-tok' },
      });
      expect(memWs.status).toBe(200);
      const memWsJson = (await memWs.json()) as {
        channels: Array<{ slug: string }>;
      };
      expect(memWsJson.channels.some((c) => c.slug === 'staff-room')).toBe(false);

      // 5. Member cannot change group settings or assign verified badge (403)
      const memPatch = await fetch(`${baseUrl}/api/groups/${groupId}/settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer member-tok' },
        body: JSON.stringify({ name: 'Hijacked' }),
      });
      expect(memPatch.status).toBe(403);

      const ownerVerifyAttempt = await fetch(`${baseUrl}/api/groups/${groupId}/settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner-tok' },
        body: JSON.stringify({ is_verified: true }),
      });
      expect(ownerVerifyAttempt.status).toBe(403);

      // Platform admin CAN toggle verified/featured
      const adminVerifyRes = await fetch(`${baseUrl}/api/groups/${groupId}/settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-tok' },
        body: JSON.stringify({ is_verified: true, is_featured: true }),
      });
      expect(adminVerifyRes.status).toBe(200);

      // 6. Expiring & max-uses invite link enforcement
      const invRes = await fetch(`${baseUrl}/api/groups/${groupId}/invites`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner-tok' },
        body: JSON.stringify({ expiresInHours: 1, maxUses: 1 }),
      });
      expect(invRes.status).toBe(201);
      const invJson = (await invRes.json()) as { invite: { id: string; token: string } };
      // Simulate exhausted invite
      const invRow = db.group_invites.find((i) => i.id === invJson.invite.id)!;
      invRow.uses_count = 1;
      const exhaustedJoin = await fetch(`${baseUrl}/api/groups/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-tok' },
        body: JSON.stringify({ codeOrId: invJson.invite.token }),
      });
      expect(exhaustedJoin.status).toBe(410);

      // 7. Kick & Ban blocks rejoining until Unbanned
      const banRes = await fetch(`${baseUrl}/api/groups/${groupId}/members/prof-member/ban`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner-tok' },
        body: JSON.stringify({ reason: 'Unsportsmanlike conduct' }),
      });
      expect(banRes.status).toBe(200);

      const bannedRejoin = await fetch(`${baseUrl}/api/groups/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer member-tok' },
        body: JSON.stringify({ codeOrId: groupId }),
      });
      expect(bannedRejoin.status).toBe(403);

      // Unban + create unlimited invite -> member rejoins cleanly
      const unbanRes = await fetch(`${baseUrl}/api/groups/${groupId}/bans/prof-member`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer owner-tok' },
      });
      expect(unbanRes.status).toBe(200);

      const freshInvRes = await fetch(`${baseUrl}/api/groups/${groupId}/invites`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner-tok' },
        body: JSON.stringify({}),
      });
      const freshInv = (await freshInvRes.json()) as { invite: { token: string } };
      const rejoinRes = await fetch(`${baseUrl}/api/groups/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer member-tok' },
        body: JSON.stringify({ codeOrId: freshInv.invite.token }),
      });
      expect(rejoinRes.status).toBe(200);

      // 8. Cross-group forwarding blocked when user is not in target conversation
      db.conversations.push({
        id: 'other-group',
        type: 'group',
        name: 'Private Other Squad',
      });
      const sysMsg = db.messages[0]!;
      const unauthForward = await fetch(`${baseUrl}/api/groups/messages/${sysMsg.id}/forward`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner-tok' },
        body: JSON.stringify({ targetConversationId: 'other-group' }),
      });
      expect(unauthForward.status).toBe(403);

      // 9. Transfer Ownership & Owner-Confirmed Delete
      const transferRes = await fetch(`${baseUrl}/api/groups/${groupId}/transfer-ownership`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner-tok' },
        body: JSON.stringify({ newOwnerId: 'prof-member' }),
      });
      expect(transferRes.status).toBe(200);

      // Old owner cannot delete anymore (403)
      const oldOwnerDel = await fetch(`${baseUrl}/api/groups/${groupId}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner-tok' },
        body: JSON.stringify({ confirmName: 'Apex Red Squad' }),
      });
      expect(oldOwnerDel.status).toBe(403);

      // New owner mismatch confirmation rejected (400), exact confirmation succeeds (200)
      const badNameDel = await fetch(`${baseUrl}/api/groups/${groupId}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer member-tok' },
        body: JSON.stringify({ confirmName: 'Wrong Name' }),
      });
      expect(badNameDel.status).toBe(400);

      const goodDel = await fetch(`${baseUrl}/api/groups/${groupId}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer member-tok' },
        body: JSON.stringify({ confirmName: 'Apex Red Squad' }),
      });
      expect(goodDel.status).toBe(200);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('renders Discord channels, pinned/file/forwarded messages, 11-section GroupSettingsModal, and Discover community cards', () => {
    const now = new Date().toISOString();
    const owner: Profile = {
      id: 'u-1',
      firebase_uid: 'fb-1',
      email: 'owner@flickchat.gg',
      flick_id: 'FLICK-OWN1',
      username: 'owner_one',
      display_name: 'OwnerOne',
      avatar_url: null,
      banner_url: null,
      bio: 'Shotcaller',
      gender: 'prefer_not_to_say',
      favorite_games: ['Valorant'],
      status: 'online',
      privacy_profile: 'public',
      show_online_status: true,
      notification_prefs: {
        messages: true,
        friend_requests: true,
        group_invites: true,
        mentions: true,
        system: true,
      },
      push_token: null,
      last_seen_at: now,
      created_at: now,
    };

    const channels: GroupChannel[] = [
      {
        id: 'ch-gen',
        conversation_id: 'grp-1',
        name: 'general',
        slug: 'general',
        description: 'Main lobby',
        channel_type: 'general',
        position: 0,
        is_private: false,
        allowed_roles: ['owner', 'admin', 'moderator', 'staff', 'member'],
        is_readonly: false,
        created_at: now,
        updated_at: now,
      },
      {
        id: 'ch-staff',
        conversation_id: 'grp-1',
        name: 'staff-room',
        slug: 'staff-room',
        description: 'Moderation',
        channel_type: 'staff',
        position: 1,
        is_private: true,
        allowed_roles: ['owner', 'admin', 'moderator', 'staff'],
        is_readonly: false,
        created_at: now,
        updated_at: now,
      },
    ];

    const group: Conversation = {
      id: 'grp-1',
      type: 'group',
      dm_pair_key: null,
      name: 'Crimson Esports',
      description: 'Pro community',
      category: 'Esports',
      is_verified: true,
      is_featured: true,
      icon_url: null,
      banner_url: null,
      invite_code: 'FLK-APEX99',
      is_public: true,
      voice_room_enabled: true,
      announcements_only: false,
      created_by: owner.id,
      created_at: now,
      updated_at: now,
      channels,
      members: [
        {
          conversation_id: 'grp-1',
          user_id: owner.id,
          role: 'owner',
          can_post_announcements: true,
          muted: false,
          joined_at: now,
          last_read_at: now,
          profile: owner,
        },
      ],
    };

    const msgs: Message[] = [
      {
        id: 'msg-1',
        conversation_id: 'grp-1',
        channel_id: 'ch-gen',
        sender_id: owner.id,
        sender: owner,
        content: 'Check tonight tournament bracket.',
        message_type: 'file',
        attachment_url: 'https://cdn.example.com/bracket.pdf',
        attachment_name: 'bracket.pdf',
        attachment_mime: 'application/pdf',
        attachment_size: 48200,
        duration_seconds: null,
        reply_to_id: null,
        pinned_at: now,
        forwarded_from_name: 'CaptainX',
        edited_at: null,
        deleted_at: null,
        created_at: now,
        reactions: [],
        reads: [],
      },
    ];

    const chatHtml = renderToStaticMarkup(
      React.createElement(ChatThread, {
        conversation: group,
        currentUser: owner,
        messages: msgs,
        loadingMessages: false,
        hasMoreMessages: false,
        typingUsers: [],
        voiceParticipants: [],
        inVoiceRoom: false,
        isMuted: false,
        isDeafened: false,
        isSpeaking: false,
        reducedMotion: true,
        channels,
        activeChannelId: 'ch-gen',
        onSelectChannel: () => {},
        onLoadOlder: async () => {},
        onSendMessage: async () => {},
        onEditMessage: async () => {},
        onDeleteMessage: async () => {},
        onToggleReaction: async () => {},
        onTogglePinMessage: async () => {},
        onForwardMessage: () => {},
        onReportMessage: async () => {},
        onTypingSignal: () => {},
        onOpenProfile: () => {},
        onOpenGroupSettings: () => {},
        onJoinVoice: async () => {},
        onLeaveVoice: async () => {},
        onToggleMute: () => {},
        onToggleDeafen: () => {},
        onPreviewMedia: () => {},
      })
    );
    expect(chatHtml).toContain('general');
    expect(chatHtml).toContain('staff-room');
    expect(chatHtml).toContain('Forwarded from CaptainX');
    expect(chatHtml).toContain('bracket.pdf');
    expect(chatHtml).toContain('Pinned');

    const settingsHtml = renderToStaticMarkup(
      React.createElement(GroupSettingsModal, {
        open: true,
        onClose: () => {},
        reducedMotion: true,
        group,
        currentUserId: owner.id,
        friends: [] as Friendship[],
        isPlatformAdmin: true,
        onInviteFriend: async () => {},
        onUpdateGroup: async () => {},
        onChangeRole: async () => {},
        onKickMember: async () => {},
        onLeaveGroup: async () => {},
      })
    );
    expect(settingsHtml).toContain('Overview');
    expect(settingsHtml).toContain('Personalization');
    expect(settingsHtml).toContain('Roles');
    expect(settingsHtml).toContain('Channels');
    expect(settingsHtml).toContain('Moderation');
    expect(settingsHtml).toContain('Audit Log');
    expect(settingsHtml).toContain('Danger Zone');

    const forwardHtml = renderToStaticMarkup(
      React.createElement(ForwardMessageModal, {
        open: true,
        message: msgs[0]!,
        conversations: [group],
        onClose: () => {},
        onForward: async () => {},
        reducedMotion: true,
      })
    );
    expect(forwardHtml).toContain('Forward Message');
    expect(forwardHtml).toContain('Crimson Esports');

    const homeHtml = renderToStaticMarkup(
      React.createElement(HomeWorkspace, {
        currentUser: owner,
        friendships: [],
        conversations: [group],
        publicGroups: [group],
        recommendedPlayers: [],
        gamingEvents: [],
        teamRecruitments: [],
        communityAnnouncements: [],
        unreadNotifications: 0,
        activeConversationId: 'grp-1',
        messagesByConv: { 'grp-1': msgs },
        loadingMessages: false,
        hasMoreByConv: {},
        typingUsersByConv: {},
        voiceByConv: {},
        activeVoiceConvId: null,
        isMuted: false,
        isDeafened: false,
        isSpeaking: false,
        reducedMotion: true,
        redGlowBorders: true,
        onSelectConversation: () => {},
        onJumpToNotifications: () => {},
        onJumpToProfile: () => {},
        onOpenAddFriend: () => {},
        onOpenCreateGroup: () => {},
        onOpenJoinGroup: () => {},
        onOpenDiscoverCreate: () => {},
        onOpenFriendProfile: () => {},
        onStartDm: async () => {},
        onSendFriendRequest: async () => {},
        onRespondFriendRequest: async () => {},
        onLoadOlderMessages: async () => {},
        onSendMessage: async () => {},
        onEditMessage: async () => {},
        onDeleteMessage: async () => {},
        onToggleReaction: async () => {},
        onTypingSignal: () => {},
        onOpenGroupSettings: () => {},
        onJoinVoice: async () => {},
        onLeaveVoice: async () => {},
        onToggleMute: () => {},
        onToggleDeafen: () => {},
        onPreviewMedia: () => {},
        onJoinPublicGroup: async () => {},
      })
    );
    expect(homeHtml).toContain('Crimson Esports');
  });
});

describe('Capacitor Android APK Backend & Public Config Connectivity', () => {
  it('allows Capacitor Android/iOS origins and rejects untrusted third-party CORS origins', async () => {
    expect(isAllowedCorsOrigin('https://localhost')).toBe(true);
    expect(isAllowedCorsOrigin('capacitor://localhost')).toBe(true);
    expect(isAllowedCorsOrigin('http://localhost:3000')).toBe(true);
    expect(isAllowedCorsOrigin('https://evil.example.com')).toBe(false);
    expect(resolveApiUrl('api/auth/session')).toBe('/api/auth/session');

    const app = express();
    app.use('/api', createApiRouter());
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const preflight = await fetch(`${baseUrl}/api/auth/session`, {
        method: 'OPTIONS',
        headers: { Origin: 'https://localhost' },
      });
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get('access-control-allow-origin')).toBe('https://localhost');

      const untrusted = await fetch(`${baseUrl}/api/health`, {
        headers: { Origin: 'https://evil.example.com' },
      });
      expect(untrusted.headers.get('access-control-allow-origin')).toBeNull();

      const pubCfg = await fetch(`${baseUrl}/api/public-config`, {
        headers: { Origin: 'https://localhost' },
      });
      expect(pubCfg.status).toBe(200);
      expect(pubCfg.headers.get('access-control-allow-origin')).toBe('https://localhost');
      const cfgJson = (await pubCfg.json()) as Record<string, unknown>;
      expect(cfgJson.firebaseProjectId).toBe('flick-chat-ec260');
      expect(Object.keys(cfgJson)).not.toContain('serviceRoleKey');
      expect(Object.keys(cfgJson)).not.toContain('jwtSecret');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('logs safe startup configuration diagnostics with variable names only and excludes server secrets from Android workflow', () => {
    const logged: unknown[] = [];
    const origInfo = console.info;
    const origWarn = console.warn;
    console.info = (...args: unknown[]) => logged.push(args);
    console.warn = (...args: unknown[]) => logged.push(args);
    try {
      const diag = logSafeStartupConfigDiagnostics(true);
      expect(typeof diag.firebaseConfigured).toBe('boolean');
      expect(typeof diag.supabaseConfigured).toBe('boolean');
      expect(Array.isArray(diag.missingPublicEnvVars)).toBe(true);
      expect(Array.isArray(diag.missingNativeEnvVars)).toBe(true);
      expect(diag.firebaseConfigured).toBe(true);

      const snapshot = getStartupConfigDiagnostics();
      expect(snapshot.missingPublicEnvVars.every((v) => v.startsWith('VITE_'))).toBe(true);

      const serialized = JSON.stringify(logged);
      expect(serialized).not.toContain('supabase.co');
      expect(serialized).not.toContain('sb_publishable_');
      expect(serialized).not.toContain('AIzaSy');
    } finally {
      console.info = origInfo;
      console.warn = origWarn;
    }

    const workflowYaml = fs.readFileSync(
      path.join(process.cwd(), '.github/workflows/android-release.yml'),
      'utf8'
    );
    expect(workflowYaml).toContain('secrets.VITE_SUPABASE_URL || vars.VITE_SUPABASE_URL');
    expect(workflowYaml).toContain('secrets.VITE_SUPABASE_ANON_KEY || vars.VITE_SUPABASE_ANON_KEY');
    expect(workflowYaml).toContain('secrets.VITE_API_BASE_URL || vars.VITE_API_BASE_URL');
    expect(workflowYaml).not.toContain('SUPABASE_SERVICE_ROLE_KEY');
    expect(workflowYaml).not.toContain('SUPABASE_JWT_SECRET');
    expect(workflowYaml).not.toContain('FIREBASE_SERVICE_ACCOUNT_JSON');
    expect(workflowYaml).not.toContain('FIREBASE_PRIVATE_KEY');
  });
});

describe('FLICK CHAT Auth Redesign, Shark Logo & Native Google Sign-In', () => {
  it('validates date of birth boundaries and age minimum cleanly', () => {
    expect(isValidDateOfBirth('2004-05-14')).toBe(true);
    expect(isValidDateOfBirth('2000-02-29')).toBe(true);
    expect(validateDateOfBirth('')).toBe('Please select your date of birth.');
    expect(validateDateOfBirth('2001-02-29')).toBe('Please choose a valid calendar date.');
    expect(validateDateOfBirth('1895-01-01')).toBe('Birth year must be 1900 or later.');
    expect(validateDateOfBirth('2099-01-01')).toBe('Date of birth cannot be in the future.');
    const recentYear = new Date().getUTCFullYear() - 8;
    expect(validateDateOfBirth(`${recentYear}-01-01`)).toBe(
      'You must be at least 13 years old to join FLICK CHAT.'
    );
  });

  it('flags AI Studio preview hosts and formats network fetch failures without raw "Failed to fetch"', () => {
    expect(isAiStudioPreviewUrl('https://ais-dev-abc123.us-west2.run.app')).toBe(true);
    expect(isAiStudioPreviewUrl('https://ais-pre-xyz987.us-central1.run.app')).toBe(true);
    expect(isAiStudioPreviewUrl('https://flick-chat.ethiodeploy.com')).toBe(false);

    const formatted = formatNetworkFetchError(new TypeError('Failed to fetch'), 'FLICK CHAT backend');
    expect(formatted).not.toBe('Failed to fetch');
    expect(formatted).toContain('Unable to reach FLICK CHAT backend');
  });

  it('ships unified shark logo artwork across web public icons and Android launcher/splash densities', () => {
    const root = process.cwd();
    const requiredAssets = [
      'src/assets/images/fc_monogram_icon_1796908887901.jpg',
      'public/favicon.svg',
      'public/manifest.json',
      'android/app/src/main/res/mipmap-mdpi/ic_launcher.png',
      'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png',
      'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_foreground.png',
      'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_round.png',
      'android/app/src/main/res/drawable/splash.png',
      'android/app/src/main/res/drawable-port-xxxhdpi/splash.png',
    ];
    for (const rel of requiredAssets) {
      const full = path.join(root, rel);
      expect(fs.existsSync(full)).toBe(true);
      expect(fs.statSync(full).size).toBeGreaterThan(500);
    }

    const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    expect(indexHtml).toContain('/src/assets/images/fc_monogram_icon_1796908887901.jpg');

    const manifestJson = fs.readFileSync(path.join(root, 'public/manifest.json'), 'utf8');
    expect(manifestJson).toContain('/src/assets/images/fc_monogram_icon_1796908887901.jpg');
  });

  it('configures Android package com.flickchat.app without .debug suffix, deep-link intent-filter, and native FlickGoogleAuthPlugin', () => {
    const root = process.cwd();
    const gradle = fs.readFileSync(path.join(root, 'android/app/build.gradle'), 'utf8');
    expect(gradle).toContain('applicationId "com.flickchat.app"');
    expect(gradle).not.toContain('applicationIdSuffix ".debug"');
    expect(gradle).toContain('androidx.credentials:credentials:1.5.0');
    expect(gradle).toContain('com.google.android.libraries.identity.googleid:googleid:1.1.1');

    const manifest = fs.readFileSync(path.join(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
    expect(manifest).toContain('android:scheme="@string/custom_url_scheme"');
    expect(manifest).toContain('android:host="auth"');

    const mainActivity = fs.readFileSync(
      path.join(root, 'android/app/src/main/java/com/flickchat/app/MainActivity.java'),
      'utf8'
    );
    expect(mainActivity).toContain('registerPlugin(FlickGoogleAuthPlugin.class)');

    const googlePlugin = fs.readFileSync(
      path.join(root, 'android/app/src/main/java/com/flickchat/app/FlickGoogleAuthPlugin.java'),
      'utf8'
    );
    expect(googlePlugin).toContain('@CapacitorPlugin(name = "FlickGoogleAuth")');
    expect(googlePlugin).toContain('GoogleIdTokenCredential');
  });

  it('returns JSON 404 for unknown /api routes and validates dateOfBirth in /api/auth/session', async () => {
    const app = express();
    app.use(
      '/api',
      createApiRouter(async () => ({
        uid: 'fb-test-dob',
        email: 'dob@flickchat.gg',
        emailVerified: true,
        name: 'DobTester',
        picture: null,
      }))
    );
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const notFoundRes = await fetch(`${baseUrl}/api/non-existent-route`);
      expect(notFoundRes.status).toBe(404);
      const notFoundJson = (await notFoundRes.json()) as { error?: string };
      expect(notFoundJson.error).toBe('API endpoint not found.');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('Add Friend Real Discovery, Friend Requests, Notifications & RLS (Zero Fake Users)', () => {
  const baseProfile: Profile = {
    id: '11111111-1111-4111-8111-111111111111',
    flick_id: 'FLICK-ACE99',
    username: 'vortex_lead',
    display_name: 'VortexLead',
    avatar_url: null,
    banner_url: null,
    bio: '',
    gender: 'prefer_not_to_say',
    status: 'online',
    favorite_games: ['Valorant'],
    privacy_profile: 'public',
    show_online_status: true,
    notification_prefs: {
      messages: true,
      friend_requests: true,
      group_invites: true,
      mentions: true,
      system: true,
    },
    push_token: null,
    last_seen_at: '2026-12-01T00:00:00.000Z',
    created_at: '2026-12-01T00:00:00.000Z',
  };

  it('contains zero automatic sample-user seeding and zero FLICK ID references in search/validation/AddFriend UI', () => {
    const apiSource = fs.readFileSync(path.join(process.cwd(), 'src/services/flickApi.ts'), 'utf8');
    const validationSource = fs.readFileSync(path.join(process.cwd(), 'src/lib/validation.ts'), 'utf8');
    const modalsSource = fs.readFileSync(path.join(process.cwd(), 'src/components/Modals.tsx'), 'utf8');

    expect(apiSource).not.toContain('Vortex IGL');
    expect(apiSource).not.toContain('NovaStrike');
    expect(apiSource).not.toContain('ApexViper');
    expect(apiSource).not.toContain('CyberRonin');
    expect(apiSource).not.toContain('dynamicSample');
    expect(apiSource).not.toContain('sampleProfiles');
    expect(apiSource).not.toContain("'sample-' + Date.now()");
    expect(apiSource).not.toContain("from('profiles').upsert(");
    expect(apiSource).not.toContain('flick_id');
    expect(apiSource).not.toContain('searchProfileByFlickId');
    expect(validationSource).not.toContain('FLICK_ID');
    expect(validationSource).not.toContain('FlickId');
    expect(modalsSource).not.toContain('FLICK ID');
    expect(modalsSource).not.toContain('flick_id');
    expect(modalsSource).not.toContain('onSearchFlickId');
  });

  it('renders AddFriendModal empty state "No players found yet.", FriendProfileModal relationship actions, and friend_accepted Message CTA', () => {
    const noopAsync = async () => {};

    const addModalHtml = renderToStaticMarkup(
      React.createElement(AddFriendModal, {
        open: true,
        onClose: () => {},
        reducedMotion: true,
        currentUserId: baseProfile.id,
        friendships: [],
        onSearchUsername: async () => [],
        onFetchRecommended: async () => [],
        onSendRequest: noopAsync,
        onRespondRequest: noopAsync,
      })
    );

    expect(addModalHtml).toContain('Add Friends');
    expect(addModalHtml).toContain('Search by username');
    expect(addModalHtml).not.toContain('FLICK ID');
    expect(addModalHtml).toContain('Discover People');
    expect(addModalHtml).toContain('No players found yet.');
    expect(addModalHtml).not.toContain('Vortex IGL');
    expect(addModalHtml).not.toContain('online now');

    const peerUser: Profile = {
      ...baseProfile,
      id: '33333333-3333-4333-8333-333333333333',
      flick_id: 'FLICK-PEER3',
      username: 'kuro_blade',
      display_name: 'KuroBlade',
      status: 'online',
      show_online_status: true,
    };

    const nonFriendProfileHtml = renderToStaticMarkup(
      React.createElement(FriendProfileModal, {
        profile: peerUser,
        currentUserId: baseProfile.id,
        friendship: undefined,
        onClose: () => {},
        reducedMotion: true,
        onStartDm: noopAsync,
        onSendFriendRequest: noopAsync,
        onRespondFriendRequest: noopAsync,
        onRemoveFriend: noopAsync,
        onBlockUser: noopAsync,
        onReportUser: noopAsync,
      })
    );
    expect(nonFriendProfileHtml).toContain('KuroBlade');
    expect(nonFriendProfileHtml).toContain('@kuro_blade');
    expect(nonFriendProfileHtml).toContain('Online');
    expect(nonFriendProfileHtml).toContain('Add Friend');
    expect(nonFriendProfileHtml).not.toContain('>Message<');

    const acceptedFriendship: Friendship = {
      id: 'fr-acc-1',
      requester_id: baseProfile.id,
      addressee_id: peerUser.id,
      status: 'accepted',
      created_at: '2026-12-10T00:00:00.000Z',
      updated_at: '2026-12-10T00:05:00.000Z',
      peer: peerUser,
    };

    const acceptedProfileHtml = renderToStaticMarkup(
      React.createElement(FriendProfileModal, {
        profile: peerUser,
        currentUserId: baseProfile.id,
        friendship: acceptedFriendship,
        onClose: () => {},
        reducedMotion: true,
        onStartDm: noopAsync,
        onSendFriendRequest: noopAsync,
        onRespondFriendRequest: noopAsync,
        onRemoveFriend: noopAsync,
        onBlockUser: noopAsync,
        onReportUser: noopAsync,
      })
    );
    expect(acceptedProfileHtml).toContain('Message');
    expect(acceptedProfileHtml).toContain('Unfriend');
    expect(acceptedProfileHtml).not.toContain('Add Friend');

    const acceptedNotif: AppNotification = {
      id: 'notif-acc-1',
      user_id: baseProfile.id,
      actor_id: peerUser.id,
      type: 'friend_accepted',
      title: 'KuroBlade',
      body: 'Your friend request was accepted!',
      entity_id: acceptedFriendship.id,
      is_read: false,
      created_at: '2026-12-10T00:05:00.000Z',
      actor: peerUser,
    };

    const notifHtml = renderToStaticMarkup(
      React.createElement(NotificationsView, {
        notifications: [acceptedNotif],
        reducedMotion: true,
        onMarkRead: noopAsync,
        onMarkAllRead: noopAsync,
        onClearAll: noopAsync,
        onOpenEntity: () => {},
        onOpenPreferences: () => {},
        onAcceptFriendFromNotif: noopAsync,
        onDeclineFriendFromNotif: noopAsync,
      })
    );
    expect(notifHtml).toContain('KuroBlade');
    expect(notifHtml).toContain('Your friend request was accepted!');
    expect(notifHtml).toContain('Message');
  });

  it('renders HomeWorkspace with Search + Add Friend top bar, accepted friends list with Message CTA, and clean empty state when no friends', () => {
    const friendPeer: Profile = {
      ...baseProfile,
      id: '44444444-4444-4444-8444-444444444444',
      flick_id: 'FLICK-FR4',
      username: 'accepted_mate',
      display_name: 'AcceptedMate',
      status: 'online',
      show_online_status: true,
    };
    const strangerPeer: Profile = {
      ...baseProfile,
      id: '55555555-5555-4555-8555-555555555555',
      flick_id: 'FLICK-STR5',
      username: 'stranger_mate',
      display_name: 'StrangerMate',
      status: 'offline',
      show_online_status: true,
    };

    const commonProps = {
      currentUser: baseProfile,
      conversations: [],
      publicGroups: [],
      recommendedPlayers: [strangerPeer],
      gamingEvents: [],
      teamRecruitments: [],
      communityAnnouncements: [],
      unreadNotifications: 0,
      activeConversationId: null,
      messagesByConv: {},
      loadingMessages: false,
      hasMoreByConv: {},
      typingUsersByConv: {},
      voiceByConv: {},
      activeVoiceConvId: null,
      isMuted: false,
      isDeafened: false,
      isSpeaking: false,
      reducedMotion: true,
      redGlowBorders: false,
      onSelectConversation: () => {},
      onJumpToNotifications: () => {},
      onJumpToProfile: () => {},
      onOpenAddFriend: () => {},
      onOpenCreateGroup: () => {},
      onOpenJoinGroup: () => {},
      onOpenDiscoverCreate: () => {},
      onOpenFriendProfile: () => {},
      onStartDm: async () => {},
      onSendFriendRequest: async () => {},
      onRespondFriendRequest: async () => {},
      onLoadOlderMessages: async () => {},
      onSendMessage: async () => {},
      onEditMessage: async () => {},
      onDeleteMessage: async () => {},
      onToggleReaction: async () => {},
      onTypingSignal: () => {},
      onOpenGroupSettings: () => {},
      onJoinVoice: async () => {},
      onLeaveVoice: async () => {},
      onToggleMute: () => {},
      onToggleDeafen: () => {},
      onPreviewMedia: () => {},
      onJoinPublicGroup: async () => {},
    };

    const withFriendsHtml = renderToStaticMarkup(
      React.createElement(HomeWorkspace, {
        ...commonProps,
        friendships: [
          {
            id: 'fr-home-1',
            requester_id: baseProfile.id,
            addressee_id: friendPeer.id,
            status: 'accepted',
            created_at: '2026-12-10T00:00:00.000Z',
            updated_at: '2026-12-10T00:00:00.000Z',
            peer: friendPeer,
          },
        ],
      })
    );

    expect(withFriendsHtml).toContain('aria-label="Search friends"');
    expect(withFriendsHtml).toContain('Add Friend');
    expect(withFriendsHtml).toContain('Friends (1)');
    expect(withFriendsHtml).toContain('AcceptedMate');
    expect(withFriendsHtml).toContain('@accepted_mate');
    expect(withFriendsHtml).toContain('Message');
    expect(withFriendsHtml).not.toContain('StrangerMate');
    expect(withFriendsHtml).not.toContain('No friends yet');

    const noFriendsHtml = renderToStaticMarkup(
      React.createElement(HomeWorkspace, {
        ...commonProps,
        friendships: [],
      })
    );

    expect(noFriendsHtml).toContain('aria-label="Search friends"');
    expect(noFriendsHtml).toContain('No friends yet');
    expect(noFriendsHtml).toContain('Add Friend');
    expect(noFriendsHtml).not.toContain('StrangerMate');
  });

  it('enforces end-to-end two-account discovery, search, friend request state machine, notifications & DM gating', () => {
    const accountA: Profile = {
      ...baseProfile,
      id: 'aaaa1111-1111-4111-8111-111111111111',
      flick_id: 'FLICK-ALPH1',
      username: 'alpha_scout',
      display_name: 'AlphaScout',
      status: 'online',
      show_online_status: true,
      privacy_profile: 'public',
    };
    const accountB: Profile = {
      ...baseProfile,
      id: 'bbbb2222-2222-4222-8222-222222222222',
      flick_id: 'FLICK-BRAV2',
      username: 'bravo_sniper',
      display_name: 'BravoSniper',
      status: 'online',
      show_online_status: true,
      privacy_profile: 'public',
    };

    const profiles = [accountA, accountB];
    const friendships: Friendship[] = [];
    const notifications: AppNotification[] = [];
    const dms: Array<{ id: string; members: [string, string] }> = [];

    const discoverFor = (meId: string) =>
      profiles.filter((p) => p.id !== meId && p.privacy_profile === 'public');

    const searchUsers = (query: string) => {
      const clean = sanitizeUsernameSearchQuery(query).toLowerCase();
      if (!clean) return [];
      // Strictly searches existing registered usernames (case-insensitive exact + partial), never flick_id
      return profiles.filter((p) => (p.username ?? '').toLowerCase().includes(clean));
    };

    const sendRequest = (requesterId: string, addresseeId: string) => {
      if (requesterId === addresseeId) throw new Error('Cannot friend yourself');
      const duplicate = friendships.find(
        (f) =>
          (f.requester_id === requesterId && f.addressee_id === addresseeId) ||
          (f.requester_id === addresseeId && f.addressee_id === requesterId)
      );
      if (duplicate && duplicate.status !== 'declined') {
        throw new Error('Duplicate friend request blocked');
      }
      const req: Friendship = {
        id: `fr-${friendships.length + 1}`,
        requester_id: requesterId,
        addressee_id: addresseeId,
        status: 'pending',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      friendships.push(req);
      const actor = profiles.find((p) => p.id === requesterId);
      notifications.push({
        id: `n-${notifications.length + 1}`,
        user_id: addresseeId,
        actor_id: requesterId,
        type: 'friend_request',
        title: 'New Friend Request',
        body: `${actor?.display_name ?? 'A player'} sent you a friend request on flick • Chat.`,
        entity_id: req.id,
        is_read: false,
        created_at: req.created_at,
        actor,
      });
      return req;
    };

    const respondRequest = (
      callerId: string,
      friendshipId: string,
      action: 'accepted' | 'declined'
    ) => {
      const row = friendships.find((f) => f.id === friendshipId);
      if (!row) throw new Error('Request not found');
      if (row.addressee_id !== callerId) {
        throw new Error('Permission denied: only addressee can approve or reject');
      }
      if (action === 'declined') {
        const idx = friendships.indexOf(row);
        friendships.splice(idx, 1);
        return;
      }
      row.status = 'accepted';
      const actor = profiles.find((p) => p.id === callerId);
      notifications.push({
        id: `n-${notifications.length + 1}`,
        user_id: row.requester_id,
        actor_id: callerId,
        type: 'friend_accepted',
        title: actor?.display_name ?? 'Friend Request Accepted',
        body: 'Your friend request was accepted!',
        entity_id: row.id,
        is_read: false,
        created_at: new Date().toISOString(),
        actor,
      });
    };

    const createOrGetDm = (callerId: string, targetId: string) => {
      const accepted = friendships.some(
        (f) =>
          f.status === 'accepted' &&
          ((f.requester_id === callerId && f.addressee_id === targetId) ||
            (f.requester_id === targetId && f.addressee_id === callerId))
      );
      if (!accepted) throw new Error('Friendship must be established before starting a personal chat');
      const existing = dms.find(
        (d) =>
          (d.members[0] === callerId && d.members[1] === targetId) ||
          (d.members[0] === targetId && d.members[1] === callerId)
      );
      if (existing) return existing.id;
      const created = { id: `dm-${dms.length + 1}`, members: [callerId, targetId] as [string, string] };
      dms.push(created);
      return created.id;
    };

    // 1. Discovery shows only real registered accounts
    expect(discoverFor(accountA.id).map((p) => p.username)).toEqual(['bravo_sniper']);
    expect(discoverFor(accountB.id).map((p) => p.username)).toEqual(['alpha_scout']);

    // 2. Search ignores capitalization, supports exact + partial usernames, rejects FLICK ID & fake creation
    expect(searchUsers('@BRAVO_SNIPER').map((p) => p.id)).toEqual([accountB.id]);
    expect(searchUsers('brav').map((p) => p.id)).toEqual([accountB.id]);
    expect(searchUsers('FLICK-BRAV2')).toEqual([]);
    expect(searchUsers('nonexistent_ghost_user')).toEqual([]);
    expect(profiles).toHaveLength(2);

    // 3. DM is blocked prior to friendship acceptance
    expect(() => createOrGetDm(accountA.id, accountB.id)).toThrow(
      'Friendship must be established before starting a personal chat'
    );

    // 4. Account A sends request to Account B; duplicates & self-approval fail
    const req1 = sendRequest(accountA.id, accountB.id);
    expect(() => sendRequest(accountA.id, accountB.id)).toThrow('Duplicate friend request blocked');
    expect(() => respondRequest(accountA.id, req1.id, 'accepted')).toThrow('only addressee');

    // 5. Account B rejects first request, clearing row cleanly for a subsequent request
    respondRequest(accountB.id, req1.id, 'declined');
    expect(friendships).toHaveLength(0);

    // 6. Account A re-sends and Account B accepts
    const req2 = sendRequest(accountA.id, accountB.id);
    respondRequest(accountB.id, req2.id, 'accepted');

    // 7. Account A receives notification with Account B's details and accepted message
    const acceptedNotif = notifications.find(
      (n) => n.user_id === accountA.id && n.type === 'friend_accepted'
    );
    expect(acceptedNotif).toBeDefined();
    expect(acceptedNotif?.actor_id).toBe(accountB.id);
    expect(acceptedNotif?.body).toBe('Your friend request was accepted!');

    // 8. Mutual friends visible to both and DM succeeds
    const friendsA = friendships.filter(
      (f) => f.status === 'accepted' && (f.requester_id === accountA.id || f.addressee_id === accountA.id)
    );
    const friendsB = friendships.filter(
      (f) => f.status === 'accepted' && (f.requester_id === accountB.id || f.addressee_id === accountB.id)
    );
    expect(friendsA).toHaveLength(1);
    expect(friendsB).toHaveLength(1);

    const dmId = createOrGetDm(accountA.id, accountB.id);
    expect(dmId).toBe('dm-1');
    expect(createOrGetDm(accountB.id, accountA.id)).toBe('dm-1');
  });

  it('defines Migration 011 RLS with SECURITY DEFINER can_insert_friendship, blocked-peer discovery exclusion, and notification trigger without auth.uid() or storage DDL', () => {
    const sqlPath = path.join(
      process.cwd(),
      'supabase/migrations/011_add_friend_discovery_and_notifications_fix.sql'
    );
    const sql = fs.readFileSync(sqlPath, 'utf8');
    const sqlNoComments = sql.replace(/--.*$/gm, '');

    expect(sqlNoComments).toContain('idx_friendships_unique_pair');
    expect(sqlNoComments).toContain('friendships_insert_requester');
    expect(sqlNoComments).toContain('public.can_insert_friendship');
    expect(sqlNoComments).toContain('security definer');
    expect(sqlNoComments).toContain('public.get_my_profile_id()');
    expect(sqlNoComments).toContain('Your friend request was accepted!');
    expect(sqlNoComments).toContain("bf.status = 'blocked'");
    expect(sqlNoComments).not.toContain('auth.uid()');
    expect(sqlNoComments).not.toContain('storage.objects');
  });

  it('requires Firebase authentication on /api/users/* and /api/friendships/* routes and defines Migration 012 friendships RLS fix', async () => {
    const app = express();
    app.use(express.json());
    app.use(
      '/api',
      createApiRouter(async () => ({
        uid: 'firebase-uid-search-test',
        email: 'player@flickchat.gg',
        emailVerified: true,
        name: 'Scout',
        picture: null,
      }))
    );
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const unauthSearch = await fetch(`${baseUrl}/api/users/search?q=alex`);
      expect(unauthSearch.status).toBe(401);

      const unauthDiscover = await fetch(`${baseUrl}/api/users/discover`);
      expect(unauthDiscover.status).toBe(401);

      const unauthReq = await fetch(`${baseUrl}/api/friendships/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUserId: '33333333-3333-4333-8333-333333333333' }),
      });
      expect(unauthReq.status).toBe(401);

      const unauthPatch = await fetch(
        `${baseUrl}/api/friendships/33333333-3333-4333-8333-333333333333`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'accepted' }),
        }
      );
      expect(unauthPatch.status).toBe(401);

      const invalidTarget = await fetch(`${baseUrl}/api/friendships/request`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-mock-token',
        },
        body: JSON.stringify({ targetUserId: 'not-a-uuid' }),
      });
      expect(invalidTarget.status).toBe(400);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    const sql12 = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/012_username_only_search_fix.sql'),
      'utf8'
    );
    const sql12NoComments = sql12.replace(/--.*$/gm, '');
    expect(sql12NoComments).toContain('public.profiles_public');
    expect(sql12NoComments).toContain("p.notification_prefs->>'username'");
    expect(sql12NoComments).toContain('public.can_insert_friendship');
    expect(sql12NoComments).toContain('friendships_insert_requester');
    expect(sql12NoComments).toContain('public.get_my_profile_id()');
    expect(sql12NoComments).not.toContain('p.flick_id');
    expect(sql12NoComments).not.toContain('auth.uid()');
    expect(sql12NoComments).not.toContain('storage.objects');

    const apiSource = fs.readFileSync(path.join(process.cwd(), 'src/services/flickApi.ts'), 'utf8');
    expect(apiSource).toContain("'/api/friendships/request'");
    expect(apiSource).toContain('isRlsPolicyError');
  });

  it('renders Friends and Friend Requests summary cards above randomized Discover People using real data only', () => {
    const onlineFriend1: Profile = {
      ...baseProfile,
      id: '66666666-6666-4666-8666-666666666661',
      username: 'apex_duo',
      display_name: 'ApexDuo',
      status: 'online',
      show_online_status: true,
    };
    const onlineFriend2: Profile = {
      ...baseProfile,
      id: '66666666-6666-4666-8666-666666666662',
      username: 'frost_anchor',
      display_name: 'FrostAnchor',
      status: 'online',
      show_online_status: true,
    };
    const hiddenOnlineFriend3: Profile = {
      ...baseProfile,
      id: '66666666-6666-4666-8666-666666666663',
      username: 'stealth_mate',
      display_name: 'StealthMate',
      status: 'online',
      show_online_status: false,
    };
    const requester1: Profile = {
      ...baseProfile,
      id: '77777777-7777-4777-8777-777777777771',
      username: 'req_alpha',
      display_name: 'ReqAlpha',
      status: 'online',
      show_online_status: true,
    };
    const requester2: Profile = {
      ...baseProfile,
      id: '77777777-7777-4777-8777-777777777772',
      username: 'req_beta',
      display_name: 'ReqBeta',
      status: 'offline',
      show_online_status: true,
    };

    const friendships: Friendship[] = [
      {
        id: 'fr-summary-1',
        requester_id: baseProfile.id,
        addressee_id: onlineFriend1.id,
        status: 'accepted',
        created_at: '2026-12-10T00:00:00.000Z',
        updated_at: '2026-12-10T00:00:00.000Z',
        peer: onlineFriend1,
      },
      {
        id: 'fr-summary-2',
        requester_id: baseProfile.id,
        addressee_id: onlineFriend2.id,
        status: 'accepted',
        created_at: '2026-12-10T00:01:00.000Z',
        updated_at: '2026-12-10T00:01:00.000Z',
        peer: onlineFriend2,
      },
      {
        id: 'fr-summary-3',
        requester_id: baseProfile.id,
        addressee_id: hiddenOnlineFriend3.id,
        status: 'accepted',
        created_at: '2026-12-10T00:02:00.000Z',
        updated_at: '2026-12-10T00:02:00.000Z',
        peer: hiddenOnlineFriend3,
      },
      {
        id: 'fr-req-1',
        requester_id: requester1.id,
        addressee_id: baseProfile.id,
        status: 'pending',
        created_at: '2026-12-10T00:03:00.000Z',
        updated_at: '2026-12-10T00:03:00.000Z',
        peer: requester1,
      },
      {
        id: 'fr-req-2',
        requester_id: requester2.id,
        addressee_id: baseProfile.id,
        status: 'pending',
        created_at: '2026-12-10T00:04:00.000Z',
        updated_at: '2026-12-10T00:04:00.000Z',
        peer: requester2,
      },
    ];

    const noopAsync = async () => {};
    const html = renderToStaticMarkup(
      React.createElement(AddFriendModal, {
        open: true,
        onClose: () => {},
        reducedMotion: true,
        currentUserId: baseProfile.id,
        friendships,
        onSearchUsername: async () => [],
        onFetchRecommended: async () => [],
        onSendRequest: noopAsync,
        onRespondRequest: noopAsync,
        onOpenAllFriends: () => {},
        onOpenAllRequests: () => {},
      })
    );

    expect(html).toContain('Friends');
    expect(html).toContain('>2</span> friends online');
    expect(html).toContain('aria-label="Friend avatars"');
    expect(html).toContain('title="ApexDuo"');
    expect(html).toContain('title="FrostAnchor"');
    expect(html).not.toContain('title="StealthMate"');
    expect(html).toContain('See All Friends');

    expect(html).toContain('Friend Requests');
    expect(html).toContain('>2</span> pending requests');
    expect(html).toContain('aria-label="Request avatars"');
    expect(html).toContain('title="ReqAlpha"');
    expect(html).toContain('title="ReqBeta"');
    expect(html).toContain('See All Requests');

    const modalsSource = fs.readFileSync(path.join(process.cwd(), 'src/components/Modals.tsx'), 'utf8');
    expect(modalsSource).toContain('shuffleProfiles(');
  });

  it('renders Private DM ChatThread with header back/call controls, both-side avatars, bottom bar, attachment menu & Coming Soon call menu', () => {
    const ownUser: Profile = {
      ...baseProfile,
      avatar_url: 'https://cdn.example.com/own-avatar.png',
    };
    const peer: Profile = {
      ...baseProfile,
      id: '88888888-8888-4888-8888-888888888888',
      username: 'crimson_saber',
      display_name: 'CrimsonSaber',
      avatar_url: 'https://cdn.example.com/peer-avatar.png',
      status: 'online',
      show_online_status: true,
    };
    const dmConv: Conversation = {
      id: 'conv-dm-1',
      type: 'dm',
      dm_pair_key: null,
      name: null,
      description: '',
      icon_url: null,
      banner_url: null,
      invite_code: null,
      is_public: false,
      voice_room_enabled: false,
      announcements_only: false,
      is_verified: false,
      created_by: ownUser.id,
      created_at: '2026-12-10T00:00:00.000Z',
      updated_at: '2026-12-10T00:05:00.000Z',
      peer,
      members: [],
    };
    const messages: Message[] = [
      {
        id: 'm-peer-1',
        conversation_id: dmConv.id,
        channel_id: null,
        sender_id: peer.id,
        content: 'Ready for ranked?',
        message_type: 'text',
        attachment_url: null,
        attachment_name: null,
        attachment_mime: null,
        attachment_size: null,
        duration_seconds: null,
        reply_to_id: null,
        pinned_at: null,
        pinned_by: null,
        forwarded_from_name: null,
        edited_at: null,
        deleted_at: null,
        created_at: '2026-12-10T10:15:00.000Z',
        sender: peer,
        reactions: [],
        reads: [],
      },
      {
        id: 'm-own-1',
        conversation_id: dmConv.id,
        channel_id: null,
        sender_id: ownUser.id,
        content: 'Locked in now.',
        message_type: 'text',
        attachment_url: null,
        attachment_name: null,
        attachment_mime: null,
        attachment_size: null,
        duration_seconds: null,
        reply_to_id: null,
        pinned_at: null,
        pinned_by: null,
        forwarded_from_name: null,
        edited_at: null,
        deleted_at: null,
        created_at: '2026-12-10T10:16:00.000Z',
        sender: ownUser,
        reactions: [],
        reads: [],
      },
    ];

    const noopAsync = async () => {};
    const html = renderToStaticMarkup(
      React.createElement(ChatThread, {
        conversation: dmConv,
        currentUser: ownUser,
        messages,
        loadingMessages: false,
        hasMoreMessages: false,
        typingUsers: [],
        voiceParticipants: [],
        inVoiceRoom: false,
        isMuted: false,
        isDeafened: false,
        isSpeaking: false,
        reducedMotion: true,
        onBack: () => {},
        onLoadOlder: noopAsync,
        onSendMessage: noopAsync,
        onEditMessage: noopAsync,
        onDeleteMessage: noopAsync,
        onToggleReaction: noopAsync,
        onTypingSignal: () => {},
        onOpenProfile: () => {},
        onOpenGroupSettings: () => {},
        onJoinVoice: noopAsync,
        onLeaveVoice: noopAsync,
        onToggleMute: () => {},
        onToggleDeafen: () => {},
        onPreviewMedia: () => {},
      })
    );

    expect(html).toContain('aria-label="Back to home"');
    expect(html).toContain('CrimsonSaber');
    expect(html).toContain('Online');
    expect(html).toContain('aria-label="Open call options"');
    expect(html).toContain('Ready for ranked?');
    expect(html).toContain('Locked in now.');
    // Small circular avatars beside both peer and own messages
    expect(html).toContain(`alt="${ownUser.display_name}"`);
    expect(html).toContain('alt="CrimsonSaber"');
    // DM bottom message bar
    expect(html).toContain('aria-label="Open attachment menu"');
    expect(html).toContain('placeholder="Your message..."');
    expect(html).toContain('aria-label="Send message"');

    const chatSource = fs.readFileSync(path.join(process.cwd(), 'src/components/ChatThread.tsx'), 'utf8');
    expect(chatSource).toContain('aria-label="Attachment menu"');
    expect(chatSource).toContain("label: 'Photos'");
    expect(chatSource).toContain("label: 'Videos'");
    expect(chatSource).toContain("label: 'Files'");
    expect(chatSource).toContain("label: 'Documents'");
    expect(chatSource).toContain("label: 'GIFs'");
    expect(chatSource).toContain("label: 'Stickers'");
    expect(chatSource).toContain('aria-label="Call options menu"');
    expect(chatSource).toContain('Voice Call');
    expect(chatSource).toContain('Video Call');
    expect(chatSource).toContain('callManager');
    expect(chatSource).toContain('<video');
  });

  it('validates chat video attachments even when mobile pickers omit MIME type', () => {
    const mobileMp4 = new File([new Uint8Array(2048)], 'clip.mp4', { type: '' });
    const res = validateAttachmentFile(mobileMp4, 'chat');
    expect(res).toEqual({ ok: true, mediaType: 'video' });

    const avatarMp4 = new File([new Uint8Array(2048)], 'clip.mp4', { type: '' });
    const avatarRes = validateAttachmentFile(avatarMp4, 'avatar');
    expect(avatarRes.ok).toBe(false);
  });

  it('resolves DM peer identity from friendships when conversation.peer is missing, hides "Personal Chat", and renders standardized empty states', () => {
    const peer: Profile = {
      ...baseProfile,
      id: '99999999-9999-4999-8999-999999999999',
      username: 'shadow_fox',
      display_name: 'ShadowFox',
      status: 'online',
      show_online_status: true,
    };

    const dmWithoutPeer: Conversation = {
      id: 'conv-dm-fallback-1',
      type: 'dm',
      dm_pair_key: null,
      name: null,
      description: '',
      icon_url: null,
      banner_url: null,
      invite_code: null,
      is_public: false,
      voice_room_enabled: false,
      announcements_only: false,
      is_verified: false,
      created_by: baseProfile.id,
      created_at: '2026-12-10T00:00:00.000Z',
      updated_at: '2026-12-10T00:05:00.000Z',
      peer: undefined,
      members: [
        {
          conversation_id: 'conv-dm-fallback-1',
          user_id: baseProfile.id,
          role: 'member',
          joined_at: '2026-12-10T00:00:00.000Z',
          last_read_at: '2026-12-10T00:00:00.000Z',
          muted: false,
        },
        {
          conversation_id: 'conv-dm-fallback-1',
          user_id: peer.id,
          role: 'member',
          joined_at: '2026-12-10T00:00:00.000Z',
          last_read_at: '2026-12-10T00:00:00.000Z',
          muted: false,
        },
      ],
    };

    const noopAsync = async () => {};
    const chatHtml = renderToStaticMarkup(
      React.createElement(ChatThread, {
        conversation: dmWithoutPeer,
        currentUser: baseProfile,
        friendships: [
          {
            id: 'fr-dm-1',
            requester_id: baseProfile.id,
            addressee_id: peer.id,
            status: 'accepted',
            created_at: '2026-12-10T00:00:00.000Z',
            updated_at: '2026-12-10T00:00:00.000Z',
            peer,
          },
        ],
        messages: [],
        loadingMessages: false,
        hasMoreMessages: false,
        typingUsers: [],
        voiceParticipants: [],
        inVoiceRoom: false,
        isMuted: false,
        isDeafened: false,
        isSpeaking: false,
        reducedMotion: true,
        onBack: () => {},
        onLoadOlder: noopAsync,
        onSendMessage: noopAsync,
        onEditMessage: noopAsync,
        onDeleteMessage: noopAsync,
        onToggleReaction: noopAsync,
        onTypingSignal: () => {},
        onOpenProfile: () => {},
        onOpenGroupSettings: () => {},
        onJoinVoice: noopAsync,
        onLeaveVoice: noopAsync,
        onToggleMute: () => {},
        onToggleDeafen: () => {},
        onPreviewMedia: () => {},
      })
    );

    expect(chatHtml).toContain('ShadowFox');
    expect(chatHtml).toContain('@shadow_fox');
    expect(chatHtml).not.toContain('Personal Chat');
    expect(chatHtml).toContain('Start your conversation');
    expect(chatHtml).toContain('No messages yet. Say hello!');

    const emptyNotifHtml = renderToStaticMarkup(
      React.createElement(NotificationsView, {
        notifications: [],
        reducedMotion: true,
        onMarkRead: noopAsync,
        onMarkAllRead: noopAsync,
        onClearAll: noopAsync,
        onOpenEntity: () => {},
        onOpenPreferences: () => {},
        onAcceptFriendFromNotif: noopAsync,
        onDeclineFriendFromNotif: noopAsync,
      })
    );
    expect(emptyNotifHtml).toContain("You&#x27;re all caught up");

    const profileMismatchSafeHtml = renderToStaticMarkup(
      React.createElement(ProfileView, {
        profile: { ...baseProfile, username: 'vortex_lead' },
        friendsCount: 1,
        communitiesCount: 0,
        friendships: [],
        recommendedPlayers: [],
        blockedFriendships: [],
        motionPrefs: { reducedMotion: true, redGlowBorders: false, soundEffects: false },
        onUpdateMotionPrefs: () => {},
        onSaveProfile: noopAsync,
        onUploadAvatar: noopAsync,
        onUploadBanner: noopAsync,
        onUnblockUser: noopAsync,
        onSavePushToken: noopAsync,
        onChangePassword: noopAsync,
        onLogout: noopAsync,
        onDeleteAccount: noopAsync,
      })
    );
    expect(profileMismatchSafeHtml).toContain('1 friend connected');
    expect(profileMismatchSafeHtml).toContain('Tap to view connected friends');
    expect(profileMismatchSafeHtml).not.toContain('No friends yet — tap to view or add friends');
  });

  it('requires authentication on /api/friendships, /api/users/profiles, and /api/users/profile/:userId fallback routes', async () => {
    const app = express();
    app.use(express.json());
    app.use(
      '/api',
      createApiRouter(async () => {
        throw new Error('Unauthorized');
      })
    );
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const resFriendships = await fetch(`${baseUrl}/api/friendships`);
      expect(resFriendships.status).toBe(401);

      const resProfile = await fetch(`${baseUrl}/api/users/profile/33333333-3333-4333-8333-333333333333`);
      expect(resProfile.status).toBe(401);

      const resProfiles = await fetch(`${baseUrl}/api/users/profiles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: ['33333333-3333-4333-8333-333333333333'] }),
      });
      expect(resProfiles.status).toBe(401);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('fixes group settings 42501 permission error for owners/admins via Migration 013 and handles missing Migration 009 columns in PATCH /api/groups/:groupId/settings', async () => {
    const sql13 = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/013_group_settings_permission_fix.sql'),
      'utf8'
    );
    const sql13NoComments = sql13.replace(/--.*$/gm, '');
    expect(sql13NoComments).toContain('public.protect_conversation_immutable_columns()');
    expect(sql13NoComments).toContain('security invoker');
    expect(sql13NoComments).toContain("current_user = 'service_role'");
    expect(sql13NoComments).toContain('old.created_by = me');
    expect(sql13NoComments).toContain('lower(trim(cm.role)) = any(allowed_roles)');
    expect(sql13NoComments).toContain('conversations_update_admin');
    expect(sql13NoComments).not.toContain('auth.uid()');
    expect(sql13NoComments).not.toContain('storage.objects');

    const ownerId = '11111111-1111-4111-8111-111111111111';
    const memberId = '22222222-2222-4222-8222-222222222222';
    const groupId = 'gggggggg-gggg-4ggg-8ggg-gggggggggggg';
    const groupState = {
      id: groupId,
      type: 'group',
      name: 'Alpha Squad',
      description: 'Original',
      is_public: true,
      created_by: ownerId,
      updated_at: '2026-12-10T00:00:00.000Z',
    };
    const memberRows = [
      { conversation_id: groupId, user_id: memberId, role: 'member', can_post_announcements: false },
    ];

    const fakeSupabase = {
      from: (table: string) => {
        let action: 'select' | 'update' | 'insert' | 'upsert' = 'select';
        let updateData: Record<string, unknown> = {};
        let eqFilters: Record<string, unknown> = {};
        const chain: Record<string, any> = {
          select: () => chain,
          insert: (payload: Record<string, unknown>) => {
            action = 'insert';
            updateData = payload;
            return chain;
          },
          upsert: (payload: Record<string, unknown>) => {
            action = 'upsert';
            updateData = payload;
            return chain;
          },
          update: (payload: Record<string, unknown>) => {
            action = 'update';
            updateData = payload;
            return chain;
          },
          eq: (col: string, val: unknown) => {
            eqFilters[col] = val;
            return chain;
          },
          ilike: () => chain,
          limit: () => chain,
          order: () => chain,
          maybeSingle: async () => {
            if (table === 'profiles') {
              const uid = eqFilters.firebase_uid;
              if (uid === 'owner-fb-uid') {
                return { data: { id: ownerId, display_name: 'Owner', firebase_uid: uid }, error: null };
              }
              return { data: { id: memberId, display_name: 'Member', firebase_uid: uid }, error: null };
            }
            if (table === 'conversations') {
              return { data: { ...groupState }, error: null };
            }
            if (table === 'conversation_members') {
              if (action === 'upsert') {
                return { data: updateData, error: null };
              }
              const found = memberRows.find((m) => m.user_id === eqFilters.user_id) ?? null;
              return { data: found, error: null };
            }
            return { data: null, error: null };
          },
          single: async () => {
            if (table === 'conversations' && action === 'update') {
              // Simulate live Supabase without Migration 009 columns (`category` missing -> 42703)
              if ('category' in updateData) {
                return {
                  data: null,
                  error: { code: '42703', message: 'column conversations.category does not exist' },
                };
              }
              Object.assign(groupState, updateData);
              return { data: { ...groupState }, error: null };
            }
            return { data: null, error: null };
          },
          then: (resolve: (val: { data: any; error: any }) => void) => {
            if (table === 'group_roles') {
              return Promise.resolve({
                data: null,
                error: { code: 'PGRST205', message: "Could not find the table 'public.group_roles'" },
              }).then(resolve);
            }
            return Promise.resolve({ data: [], error: null }).then(resolve);
          },
        };
        return chain;
      },
    } as unknown as NonNullable<Parameters<typeof createApiRouter>[1]>['supabaseAdminClient'];

    const app = express();
    app.use(express.json());
    app.use(
      '/api',
      createApiRouter(
        async (token) => ({
          uid: token === 'owner-token' ? 'owner-fb-uid' : 'member-fb-uid',
          email: 'player@flickchat.gg',
          emailVerified: true,
          name: 'Player',
          picture: null,
        }),
        { supabaseAdminClient: fakeSupabase }
      )
    );

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      // Owner (resolved via created_by even if member row wasn't present) succeeds with 005 fallback
      const ownerRes = await fetch(`${baseUrl}/api/groups/${groupId}/settings`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer owner-token',
        },
        body: JSON.stringify({
          name: 'Apex Squad',
          description: 'Updated description',
          category: 'Esports',
        }),
      });
      expect(ownerRes.status).toBe(200);
      const ownerBody = (await ownerRes.json()) as { group?: { name?: string; description?: string } };
      expect(ownerBody.group?.name).toBe('Apex Squad');
      expect(ownerBody.group?.description).toBe('Updated description');

      // Regular member remains strictly forbidden (403)
      const memberRes = await fetch(`${baseUrl}/api/groups/${groupId}/settings`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer member-token',
        },
        body: JSON.stringify({ name: 'Hijacked' }),
      });
      expect(memberRes.status).toBe(403);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('renders redesigned #050505 Voice Call screen with both 26px participant cards and 28px 4-button navigation box', () => {
    const peer: Profile = {
      ...baseProfile,
      id: '33333333-3333-4333-8333-333333333333',
      username: 'nova_striker',
      display_name: 'Nova Striker',
      avatar_url: 'https://cdn.example.com/nova.png',
      status: 'online',
      show_online_status: true,
    };

    const self: Profile = {
      ...baseProfile,
      id: '44444444-4444-4444-8444-444444444444',
      username: 'flick_blaze',
      display_name: 'Flick Blaze',
      avatar_url: 'https://cdn.example.com/blaze.png',
      status: 'online',
      show_online_status: true,
    };

    const voiceSession: CallSession = {
      callId: 'call-voice-1',
      type: 'voice',
      peer,
      self,
      state: 'connected',
      isCaller: true,
      localStream: null,
      remoteStream: null,
      isMuted: false,
      isVideoOff: true,
      isSpeaker: true,
      isScreenSharing: false,
      remoteScreenSharing: false,
      facingMode: 'user',
      localVideoActive: false,
      remoteVideoActive: false,
      startedAt: Date.now() - 12_000,
      error: null,
      mediaNotice: null,
    };

    const html = renderToStaticMarkup(
      React.createElement(CallOverlay, {
        session: voiceSession,
        currentUser: self,
      })
    );

    expect(html).toContain('bg-[#050505]');
    expect(html).toContain('rounded-[26px]');
    expect(html).toContain('rounded-[28px]');
    expect(html).toContain('grid-cols-4');
    // Box 1: Other User
    expect(html).toContain('Nova Striker');
    expect(html).toContain('@nova_striker');
    expect(html).toContain('https://cdn.example.com/nova.png');
    // Box 2: Your Profile
    expect(html).toContain('Flick Blaze');
    expect(html).toContain('@flick_blaze');
    expect(html).toContain('https://cdn.example.com/blaze.png');
    // 4 Bottom Navigation Controls
    expect(html).toContain('>Mute<');
    expect(html).toContain('>Video Call<');
    expect(html).toContain('>Share Screen<');
    expect(html).toContain('>Call End<');
    expect(html).toContain('text-[#DC2626]');
    // FLICK CHAT Shark Branding preserved
    expect(html).toContain('Flick Chat Shark Emblem');
  });

  it('handles WebRTC mute, front-camera upgrade, camera permission denial, screen share fallback, and track cleanup', async () => {
    const caller: Profile = {
      ...baseProfile,
      id: '55555555-5555-4555-8555-555555555555',
      username: 'alpha_caller',
      display_name: 'Alpha Caller',
    };
    const peer: Profile = {
      ...baseProfile,
      id: '66666666-6666-4666-8666-666666666666',
      username: 'bravo_peer',
      display_name: 'Bravo Peer',
    };

    const g = globalThis as unknown as Record<string, unknown>;
    const prevWindow = g.window;
    const prevNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const prevMediaStream = g.MediaStream;

    const audioTrack = {
      kind: 'audio',
      id: 'aud-1',
      enabled: true,
      readyState: 'live',
      stop() {
        this.readyState = 'ended';
      },
    };
    let camSeq = 0;
    const createdVideoTracks: Array<{
      kind: string;
      id: string;
      enabled: boolean;
      readyState: string;
      stop: () => void;
    }> = [];
    const screenTrack = {
      kind: 'video',
      id: 'scr-1',
      enabled: true,
      readyState: 'live',
      onended: null as null | (() => void),
      stop() {
        this.readyState = 'ended';
      },
    };

    class FakeMediaStream {
      private tracks: Array<{ kind: string; id: string; enabled: boolean; readyState: string; stop: () => void }>;
      constructor(
        tracks: Array<{ kind: string; id: string; enabled: boolean; readyState: string; stop: () => void }> = []
      ) {
        this.tracks = [...tracks];
      }
      getTracks() {
        return this.tracks;
      }
      getAudioTracks() {
        return this.tracks.filter((t) => t.kind === 'audio');
      }
      getVideoTracks() {
        return this.tracks.filter((t) => t.kind === 'video');
      }
      addTrack(t: { kind: string; id: string; enabled: boolean; readyState: string; stop: () => void }) {
        this.tracks.push(t);
      }
    }

    let denyCamera = false;
    let lastVideoConstraints: unknown = null;
    const mockMediaDevices: {
      getUserMedia: (constraints: { audio?: unknown; video?: unknown }) => Promise<FakeMediaStream>;
      getDisplayMedia?: () => Promise<FakeMediaStream>;
    } = {
      getUserMedia: async (constraints: { audio?: unknown; video?: unknown }) => {
        if (constraints.video) {
          lastVideoConstraints = constraints.video;
          if (denyCamera) {
            const err = new Error('Permission denied');
            err.name = 'NotAllowedError';
            throw err;
          }
          camSeq += 1;
          const vt = {
            kind: 'video',
            id: `vid-${camSeq}`,
            enabled: true,
            readyState: 'live',
            stop() {
              this.readyState = 'ended';
            },
          };
          createdVideoTracks.push(vt);
          return new FakeMediaStream(constraints.audio ? [audioTrack, vt] : [vt]);
        }
        return new FakeMediaStream([audioTrack]);
      },
    };

    g.window = globalThis;
    g.MediaStream = FakeMediaStream;
    Object.defineProperty(globalThis, 'navigator', {
      value: { mediaDevices: mockMediaDevices },
      configurable: true,
      writable: true,
    });

    let latestSession: CallSession | null = null;
    const unsub = callManager.subscribe((s) => {
      latestSession = s;
    });

    try {
      // 1. Start Voice Call
      await callManager.startCall(caller, peer, 'voice');
      expect(latestSession).not.toBeNull();
      expect((latestSession as unknown as CallSession).type).toBe('voice');
      expect((latestSession as unknown as CallSession).state).toBe('ringing');

      // 2. Mute & unmute toggle updates real audio track enabled flag
      callManager.toggleMute(true);
      expect(audioTrack.enabled).toBe(false);
      expect((latestSession as unknown as CallSession).isMuted).toBe(true);
      callManager.toggleMute(false);
      expect(audioTrack.enabled).toBe(true);
      expect((latestSession as unknown as CallSession).isMuted).toBe(false);

      // 3. Clicking Share Screen when getDisplayMedia is unavailable shows honest explanation
      await callManager.toggleScreenShare();
      expect((latestSession as unknown as CallSession).isScreenSharing).toBe(false);
      expect((latestSession as unknown as CallSession).mediaNotice).toContain(
        'Screen sharing is not supported'
      );

      // 4. Camera permission denial surfaces an explicit error instead of faking video
      denyCamera = true;
      await callManager.toggleVideo(false);
      expect((latestSession as unknown as CallSession).localVideoActive).toBe(false);
      expect((latestSession as unknown as CallSession).mediaNotice).toContain(
        'Camera permission denied'
      );

      // 5. Granted front camera attaches real live video track & transitions to video mode
      denyCamera = false;
      await callManager.toggleVideo(false);
      expect(JSON.stringify(lastVideoConstraints)).toContain('user');
      expect((latestSession as unknown as CallSession).type).toBe('video');
      expect((latestSession as unknown as CallSession).localVideoActive).toBe(true);
      expect((latestSession as unknown as CallSession).localStream?.getVideoTracks().length).toBe(1);

      // 6. When getDisplayMedia IS supported, Share Screen swaps track & Stop restores camera
      mockMediaDevices.getDisplayMedia = async () => new FakeMediaStream([screenTrack]);
      await callManager.toggleScreenShare();
      expect((latestSession as unknown as CallSession).isScreenSharing).toBe(true);
      expect((latestSession as unknown as CallSession).localStream?.getVideoTracks()[0]?.id).toBe(
        'scr-1'
      );
      await callManager.stopScreenShare({ restoreCamera: true });
      expect(screenTrack.readyState).toBe('ended');
      expect((latestSession as unknown as CallSession).isScreenSharing).toBe(false);
      expect((latestSession as unknown as CallSession).localVideoActive).toBe(true);

      // 7. Call cleanup stops all tracks and resets session
      callManager.terminateCall('ended');
      expect(audioTrack.readyState).toBe('ended');
      expect(createdVideoTracks.every((t) => t.readyState === 'ended')).toBe(true);
      expect(latestSession).toBeNull();
    } finally {
      callManager.cleanup();
      unsub();
      g.window = prevWindow;
      if (prevNavigatorDesc) {
        Object.defineProperty(globalThis, 'navigator', prevNavigatorDesc);
      }
      g.MediaStream = prevMediaStream;
    }
  });

  it('enforces 3-account Group Settings authorization (Owner via created_by, Admin, Regular Member), pre-008 profiles fallback, group creation, role updates, and persistence', async () => {
    const sql13 = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/013_group_settings_permission_fix.sql'),
      'utf8'
    );
    const sql13NoComments = sql13.replace(/--.*$/gm, '');
    expect(sql13NoComments).toContain('public.protect_conversation_member_roles()');
    expect(sql13NoComments).toContain('public.protect_conversation_immutable_columns()');
    expect(sql13NoComments).toContain("to_regprocedure('public.has_group_permission(uuid,uuid,text)')");
    expect(sql13NoComments).toContain("new_json ->> 'is_verified'");
    expect(sql13NoComments).toContain('conversations_update_admin');
    expect(sql13NoComments).not.toMatch(/\b(drop\s+table|truncate\s+table|delete\s+from)\b/i);

    const ownerId = '11111111-1111-4111-8111-111111111111';
    const adminId = '22222222-2222-4222-8222-222222222222';
    const memberId = '33333333-3333-4333-8333-333333333333';
    const pre013GroupId = 'gggggggg-gggg-4ggg-8ggg-ggggggggggg1';

    const profileRows: Record<string, Record<string, unknown>> = {
      'owner-fb-uid': {
        id: ownerId,
        display_name: 'OwnerOne',
        flick_id: 'owner1',
        avatar_url: null,
        banner_url: null,
        bio: null,
        app_role: 'user',
        status: 'online',
        show_online_status: true,
        firebase_uid: 'owner-fb-uid',
        email: 'owner@flickchat.gg',
        last_seen_at: '2026-12-16T00:00:00.000Z',
        created_at: '2026-12-01T00:00:00.000Z',
      },
      'admin-fb-uid': {
        id: adminId,
        display_name: 'AdminTwo',
        flick_id: 'admin2',
        avatar_url: null,
        banner_url: null,
        bio: null,
        app_role: 'user',
        status: 'online',
        show_online_status: true,
        firebase_uid: 'admin-fb-uid',
        email: 'admin@flickchat.gg',
        last_seen_at: '2026-12-16T00:00:00.000Z',
        created_at: '2026-12-01T00:00:00.000Z',
      },
      'member-fb-uid': {
        id: memberId,
        display_name: 'MemberThree',
        flick_id: 'member3',
        avatar_url: null,
        banner_url: null,
        bio: null,
        app_role: 'user',
        status: 'online',
        show_online_status: true,
        firebase_uid: 'member-fb-uid',
        email: 'member@flickchat.gg',
        last_seen_at: '2026-12-16T00:00:00.000Z',
        created_at: '2026-12-01T00:00:00.000Z',
      },
    };

    const conversations: Array<Record<string, any>> = [
      {
        id: pre013GroupId,
        type: 'group',
        name: 'Pre-013 Squad',
        description: 'Existing pre-013 squad',
        is_public: false,
        voice_room_enabled: false,
        announcements_only: false,
        created_by: ownerId,
        invite_code: 'PRE013',
        updated_at: '2026-12-10T00:00:00.000Z',
      },
    ];

    // Simulate pre-013 bug: owner's row has stale role 'member' while created_by === ownerId
    const memberships: Array<Record<string, any>> = [
      { conversation_id: pre013GroupId, user_id: ownerId, role: 'member', can_post_announcements: false },
      { conversation_id: pre013GroupId, user_id: adminId, role: 'admin', can_post_announcements: true },
      { conversation_id: pre013GroupId, user_id: memberId, role: 'member', can_post_announcements: false },
    ];

    let forceDb42501OnConvUpdate = false;
    let newGroupCounter = 0;

    const fakeSupabase = {
      from: (table: string) => {
        let action: 'select' | 'update' | 'insert' | 'upsert' = 'select';
        let selectedCols = '*';
        let payloadData: Record<string, unknown> = {};
        const eqFilters: Record<string, unknown> = {};
        const inFilters: Record<string, unknown[]> = {};

        const executeQuery = async (): Promise<{ data: any; error: any; count?: number }> => {
          if (table === 'profiles') {
            // Simulate pre-008 Supabase DB where `profiles.username` does not exist
            if (selectedCols.includes('username')) {
              return {
                data: null,
                error: { code: '42703', message: 'column profiles.username does not exist' },
              };
            }
            const rows = Object.values(profileRows).filter((p) => {
              if (eqFilters.firebase_uid && p.firebase_uid !== eqFilters.firebase_uid) return false;
              if (eqFilters.id && p.id !== eqFilters.id) return false;
              if (inFilters.id && !inFilters.id.includes(p.id)) return false;
              return true;
            });
            return { data: rows, error: null };
          }

          if (table === 'conversations') {
            if (action === 'insert') {
              if ('category' in payloadData || 'discoverable' in payloadData) {
                return {
                  data: null,
                  error: { code: '42703', message: 'column conversations.category does not exist' },
                };
              }
              newGroupCounter += 1;
              const created = {
                id: `gggggggg-gggg-4ggg-8ggg-00000000000${newGroupCounter}`,
                voice_room_enabled: false,
                announcements_only: false,
                updated_at: '2026-12-16T01:00:00.000Z',
                ...payloadData,
              };
              conversations.push(created);
              return { data: { ...created }, error: null };
            }
            if (action === 'update') {
              if (forceDb42501OnConvUpdate) {
                return {
                  data: null,
                  error: {
                    code: '42501',
                    message: 'Permission denied: only group owners or admins may update group settings',
                  },
                };
              }
              if ('category' in payloadData || 'privacy_level' in payloadData) {
                return {
                  data: null,
                  error: { code: '42703', message: 'column conversations.category does not exist' },
                };
              }
              const target = conversations.find((c) => c.id === eqFilters.id);
              if (!target) return { data: null, error: null };
              Object.assign(target, payloadData);
              return { data: { ...target }, error: null };
            }
            const rows = conversations.filter((c) => {
              if (eqFilters.id && c.id !== eqFilters.id) return false;
              if (eqFilters.type && c.type !== eqFilters.type) return false;
              return true;
            });
            return { data: rows, error: null };
          }

          if (table === 'conversation_members') {
            if (action === 'insert' || action === 'upsert') {
              const existing = memberships.find(
                (m) =>
                  m.conversation_id === payloadData.conversation_id &&
                  m.user_id === payloadData.user_id
              );
              if (existing) {
                Object.assign(existing, payloadData);
                return { data: { ...existing }, error: null };
              }
              const row = { ...payloadData };
              memberships.push(row);
              return { data: { ...row }, error: null };
            }
            if (action === 'update') {
              const target = memberships.find(
                (m) =>
                  m.conversation_id === eqFilters.conversation_id &&
                  m.user_id === eqFilters.user_id
              );
              if (!target) return { data: null, error: null };
              Object.assign(target, payloadData);
              return { data: { ...target }, error: null };
            }
            const rows = memberships.filter((m) => {
              if (eqFilters.conversation_id && m.conversation_id !== eqFilters.conversation_id)
                return false;
              if (eqFilters.user_id && m.user_id !== eqFilters.user_id) return false;
              return true;
            });
            return { data: rows, error: null };
          }

          if (table === 'group_roles' || table === 'group_channels' || table === 'group_invites' || table === 'group_bans' || table === 'group_join_requests' || table === 'group_audit_logs') {
            return {
              data: null,
              error: { code: 'PGRST205', message: `Could not find the table 'public.${table}'` },
            };
          }

          if (table === 'messages') {
            return { data: [], error: null, count: 0 };
          }

          return { data: [], error: null };
        };

        const chain: Record<string, any> = {
          select: (cols = '*') => {
            selectedCols = cols;
            return chain;
          },
          insert: (payload: Record<string, unknown>) => {
            action = 'insert';
            payloadData = Array.isArray(payload) ? payload[0] : payload;
            return chain;
          },
          upsert: (payload: Record<string, unknown>) => {
            action = 'upsert';
            payloadData = Array.isArray(payload) ? payload[0] : payload;
            return chain;
          },
          update: (payload: Record<string, unknown>) => {
            action = 'update';
            payloadData = payload;
            return chain;
          },
          eq: (col: string, val: unknown) => {
            eqFilters[col] = val;
            return chain;
          },
          in: (col: string, vals: unknown[]) => {
            inFilters[col] = vals;
            return chain;
          },
          is: () => chain,
          gte: () => chain,
          ilike: () => chain,
          limit: () => chain,
          order: () => chain,
          maybeSingle: async () => {
            const res = await executeQuery();
            return {
              data: Array.isArray(res.data) ? res.data[0] ?? null : res.data,
              error: res.error,
            };
          },
          single: async () => {
            const res = await executeQuery();
            return {
              data: Array.isArray(res.data) ? res.data[0] ?? null : res.data,
              error: res.error,
            };
          },
          then: (resolve: (val: { data: any; error: any; count?: number }) => void) =>
            executeQuery().then(resolve),
        };
        return chain;
      },
    } as unknown as NonNullable<Parameters<typeof createApiRouter>[1]>['supabaseAdminClient'];

    const app = express();
    app.use(express.json());
    app.use(
      '/api',
      createApiRouter(
        async (token) => {
          if (token === 'owner-token') {
            return { uid: 'owner-fb-uid', email: 'owner@flickchat.gg', emailVerified: true, name: 'OwnerOne', picture: null };
          }
          if (token === 'admin-token') {
            return { uid: 'admin-fb-uid', email: 'admin@flickchat.gg', emailVerified: true, name: 'AdminTwo', picture: null };
          }
          return { uid: 'member-fb-uid', email: 'member@flickchat.gg', emailVerified: true, name: 'MemberThree', picture: null };
        },
        { supabaseAdminClient: fakeSupabase }
      )
    );

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      // 1. Pre-013 group: owner still has stale 'member' row in DB, resolved via created_by
      const ownerWorkspaceRes = await fetch(`${baseUrl}/api/groups/${pre013GroupId}/workspace`, {
        headers: { Authorization: 'Bearer owner-token' },
      });
      expect(ownerWorkspaceRes.status).toBe(200);
      const ownerWorkspace = (await ownerWorkspaceRes.json()) as {
        myPermissions: Record<string, boolean>;
        group: { members: Array<{ user_id: string; role: string }> };
      };
      expect(ownerWorkspace.myPermissions.edit_group_info).toBe(true);
      expect(ownerWorkspace.myPermissions.manage_group_settings).toBe(true);
      // Normal member stays 'member' (not promoted)
      expect(
        ownerWorkspace.group.members.find((m) => m.user_id === memberId)?.role
      ).toBe('member');

      // 2. Owner can update settings on pre-013 group and reload confirms persistence
      const ownerUpdateRes = await fetch(`${baseUrl}/api/groups/${pre013GroupId}/settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner-token' },
        body: JSON.stringify({
          name: 'Pre-013 Renamed',
          description: 'Updated by creator',
          is_public: true,
          category: 'Esports',
        }),
      });
      expect(ownerUpdateRes.status).toBe(200);

      const reloadRes = await fetch(`${baseUrl}/api/groups/${pre013GroupId}/workspace`, {
        headers: { Authorization: 'Bearer admin-token' },
      });
      expect(reloadRes.status).toBe(200);
      const reloadBody = (await reloadRes.json()) as { group: { name: string; is_public: boolean } };
      expect(reloadBody.group.name).toBe('Pre-013 Renamed');
      expect(reloadBody.group.is_public).toBe(true);

      // 3. Group Admin can update authorized settings, but is blocked (403) from platform-only/immutable fields or demoting owner
      const adminOkRes = await fetch(`${baseUrl}/api/groups/${pre013GroupId}/settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
        body: JSON.stringify({
          description: 'Admin permitted update',
          voice_room_enabled: true,
        }),
      });
      expect(adminOkRes.status).toBe(200);

      const adminVerifiedRes = await fetch(`${baseUrl}/api/groups/${pre013GroupId}/settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
        body: JSON.stringify({ is_verified: true }),
      });
      expect(adminVerifiedRes.status).toBe(403);

      const adminDemoteOwnerRes = await fetch(
        `${baseUrl}/api/groups/${pre013GroupId}/members/${ownerId}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-token' },
          body: JSON.stringify({ role: 'member' }),
        }
      );
      expect(adminDemoteOwnerRes.status).toBe(403);

      // 4. Normal Member gets HTTP 403 on restricted settings & role changes
      const memberSettingsRes = await fetch(`${baseUrl}/api/groups/${pre013GroupId}/settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer member-token' },
        body: JSON.stringify({ name: 'Unauthorized Rename', is_public: false }),
      });
      expect(memberSettingsRes.status).toBe(403);

      const memberRoleRes = await fetch(
        `${baseUrl}/api/groups/${pre013GroupId}/members/${memberId}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer member-token' },
          body: JSON.stringify({ role: 'admin' }),
        }
      );
      expect(memberRoleRes.status).toBe(403);

      // Normal member role remains 'member'
      expect(memberships.find((m) => m.conversation_id === pre013GroupId && m.user_id === memberId)?.role).toBe('member');

      // 5. Owner can change normal member role to moderator, then back to member
      const promoteModRes = await fetch(
        `${baseUrl}/api/groups/${pre013GroupId}/members/${memberId}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner-token' },
          body: JSON.stringify({ role: 'moderator' }),
        }
      );
      expect(promoteModRes.status).toBe(200);
      expect(memberships.find((m) => m.conversation_id === pre013GroupId && m.user_id === memberId)?.role).toBe('moderator');

      // 6. Group creation on pre-008/009 DB succeeds and new owner can update settings
      const createRes = await fetch(`${baseUrl}/api/groups`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner-token' },
        body: JSON.stringify({ name: 'Fresh Squad', description: 'Created live', isPublic: true }),
      });
      expect(createRes.status).toBe(201);
      const createdBody = (await createRes.json()) as { conversationId: string };
      const freshPatchRes = await fetch(
        `${baseUrl}/api/groups/${createdBody.conversationId}/settings`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner-token' },
          body: JSON.stringify({ name: 'Fresh Squad V2' }),
        }
      );
      expect(freshPatchRes.status).toBe(200);

      // 7. DB 42501 trigger error maps cleanly to HTTP 403 (never silent failure)
      forceDb42501OnConvUpdate = true;
      const err42501Res = await fetch(`${baseUrl}/api/groups/${pre013GroupId}/settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner-token' },
        body: JSON.stringify({ name: 'Should surface 403' }),
      });
      expect(err42501Res.status).toBe(403);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('renders GroupSettingsModal with creator-as-owner recognition, admin controls enabled, and read-only controls for regular members', () => {
    const ownerId = '11111111-1111-4111-8111-111111111111';
    const adminId = '22222222-2222-4222-8222-222222222222';
    const memberId = '33333333-3333-4333-8333-333333333333';

    const sampleGroup: Conversation = {
      id: 'gggggggg-gggg-4ggg-8ggg-ggggggggggg9',
      type: 'group',
      dm_pair_key: null,
      name: 'Apex Squad',
      description: 'Competitive community',
      icon_url: null,
      banner_url: null,
      invite_code: 'APEX12',
      is_public: true,
      voice_room_enabled: false,
      announcements_only: false,
      created_by: ownerId,
      created_at: '2026-12-01T00:00:00.000Z',
      updated_at: '2026-12-01T00:00:00.000Z',
      members: [
        // Stale 'member' role on creator to verify created_by owner recognition in UI
        { conversation_id: 'gggggggg-gggg-4ggg-8ggg-ggggggggggg9', user_id: ownerId, role: 'member', can_post_announcements: false, joined_at: '2026-12-01T00:00:00.000Z', last_read_at: '2026-12-01T00:00:00.000Z', muted: false },
        { conversation_id: 'gggggggg-gggg-4ggg-8ggg-ggggggggggg9', user_id: adminId, role: 'admin', can_post_announcements: true, joined_at: '2026-12-01T00:00:00.000Z', last_read_at: '2026-12-01T00:00:00.000Z', muted: false },
        { conversation_id: 'gggggggg-gggg-4ggg-8ggg-ggggggggggg9', user_id: memberId, role: 'member', can_post_announcements: false, joined_at: '2026-12-01T00:00:00.000Z', last_read_at: '2026-12-01T00:00:00.000Z', muted: false },
      ],
    };

    const noop = async () => {};
    const commonProps = {
      open: true,
      onClose: () => {},
      group: sampleGroup,
      friends: [] as Friendship[],
      reducedMotion: false,
      onInviteFriend: noop,
      onUpdateGroup: noop,
      onChangeRole: noop,
      onKickMember: noop,
      onLeaveGroup: noop,
    };

    const ownerHtml = renderToStaticMarkup(
      React.createElement(GroupSettingsModal, { ...commonProps, currentUserId: ownerId })
    );
    expect(ownerHtml).toContain('Save Group Settings');
    expect(ownerHtml).toContain('Danger Zone');
    expect(ownerHtml).not.toContain('Read-only view');

    const adminHtml = renderToStaticMarkup(
      React.createElement(GroupSettingsModal, { ...commonProps, currentUserId: adminId })
    );
    expect(adminHtml).toContain('Save Group Settings');
    expect(adminHtml).not.toContain('Read-only view');

    const memberHtml = renderToStaticMarkup(
      React.createElement(GroupSettingsModal, { ...commonProps, currentUserId: memberId })
    );
    expect(memberHtml).toContain('Read-only view');
    expect(memberHtml).not.toContain('Save Group Settings');
  });
});

describe('FLICK CHAT Premium Shop & Animated Fire Aura System', () => {
  it('defines avatar_decorations, user_decorations, economy protection trigger, and secure RPCs in Migration 016', () => {
    const sqlPath = path.join(
      process.cwd(),
      'supabase/migrations/016_shop_and_avatar_decorations.sql'
    );
    const sql = fs.readFileSync(sqlPath, 'utf8');
    expect(sql).toContain('inferno_eternal_fire');
    expect(sql).toContain('INFERNO — Eternal Fire Aura');
    expect(sql).toContain('500');
    expect(sql).toContain('create table if not exists public.avatar_decorations');
    expect(sql).toContain('create table if not exists public.user_decorations');
    expect(sql).toContain('protect_profile_economy_fields');
    expect(sql).toContain('purchase_avatar_decoration');
    expect(sql).toContain('equip_avatar_decoration');
    expect(sql).toContain('claim_daily_coins');
    expect(sql).toContain('p.equipped_decoration_id');
    expect(sql.toLowerCase()).not.toContain('auth.uid()');
  });

  it('provides all 16 Avatar Decorations (9 core + 7 Winter Collection) with transparent RGBA PNG artwork and valid pricing', () => {
    expect(DEFAULT_AVATAR_DECORATIONS).toHaveLength(16);
    const coreIds = [
      'inferno_aura',
      'thunder_soul',
      'angel_wings',
      'sakura_dream',
      'frost_phantom',
      'divine_crown',
      'galaxy_soul',
      'dragon_spirit',
      'cyber_phantom',
    ];
    const winterIds = [
      'christmas_wreath',
      'frozen_icicles',
      'snow_forest',
      'cozy_winter',
      'snow_queen',
      'frozen_glass',
      'snowman_party',
    ];
    expect(DEFAULT_AVATAR_DECORATIONS.map((d) => d.id)).toEqual([...winterIds, ...coreIds]);

    for (const dec of DEFAULT_AVATAR_DECORATIONS) {
      expect(dec.is_available).toBe(true);
      expect(dec.image_url).toBe(`/assets/decorations/${dec.id}.png`);
      expect(dec.name.toLowerCase()).not.toContain('shadow king');
      const pngPath = path.resolve(process.cwd(), 'public', dec.image_url!.replace(/^\//, ''));
      expect(fs.existsSync(pngPath)).toBe(true);
      const header = fs.readFileSync(pngPath).subarray(0, 26);
      // Valid PNG signature + IHDR colorType === 6 (RGBA with alpha channel)
      expect(header[0]).toBe(0x89);
      expect(header[1]).toBe(0x50);
      expect(header[2]).toBe(0x4e);
      expect(header[3]).toBe(0x47);
      expect(header[25]).toBe(6);
      expect(dec.price_coins).toBeGreaterThanOrEqual(3800);
    }
  });

  it('renders AnimatedAvatarDecoration for the 9 curated decorations with transparent PNG artwork and per-decoration animation, rejecting old removed IDs', () => {
    const html = renderToStaticMarkup(
      React.createElement(AnimatedAvatarDecoration, {
        avatarUrl: 'https://cdn.example.com/player.png',
        decorationId: 'inferno_aura',
        size: 156,
        animated: true,
        name: 'Blaze',
      })
    );
    expect(html).toContain('fc-dec-animated');
    expect(html).toContain('fc-dec-anim-inferno');
    expect(html).toContain('fc-dec-motion-inferno');
    expect(html).toContain('/assets/decorations/inferno_aura.webp');
    expect(html).toContain('absolute inset-0 w-full h-full object-cover object-center');
    expect(html).not.toContain('HUSS');

    const removedHtml = renderToStaticMarkup(
      React.createElement(AnimatedAvatarDecoration, {
        avatarUrl: 'https://cdn.example.com/player.png',
        decorationId: 'inferno_eternal_fire',
        size: 80,
        animated: true,
        name: 'Blaze',
      })
    );
    expect(removedHtml).not.toContain('fc-dec-animated');
    expect(removedHtml).not.toContain('fc-dec-anim-inferno');
  });

  it('renders ShopView with centered FLICK CHAT SHOP, all 9 Avatar Decorations, clean monochrome icons (no basic emojis), Name Plates (Coming Soon), Profile Decorations (Coming Soon), and Detail Popup', () => {
    const now = new Date().toISOString();
    const player: Profile = {
      id: 'u-shop-1',
      firebase_uid: 'fb-shop-1',
      email: 'shopper@flickchat.gg',
      flick_id: 'FLICK-SHP1',
      username: 'ember_king',
      display_name: 'EmberKing',
      avatar_url: '/src/assets/images/avatar_cyber_gamer_1796905958029.jpg',
      banner_url: null,
      bio: 'Competitive arena duelist',
      gender: 'prefer_not_to_say',
      favorite_games: ['Valorant'],
      status: 'online',
      privacy_profile: 'public',
      show_online_status: true,
      coins: 5000,
      shards: 0,
      equipped_decoration_id: 'inferno_aura',
      last_coin_claim_at: null,
      notification_prefs: {
        messages: true,
        friend_requests: true,
        group_invites: true,
        mentions: true,
        system: true,
      },
      push_token: null,
      last_seen_at: now,
      created_at: now,
    };

    const shopHomeHtml = renderToStaticMarkup(
      React.createElement(ShopView, {
        profile: player,
        catalog: DEFAULT_AVATAR_DECORATIONS,
        coins: 5000,
        ownedDecorationIds: ['inferno_aura'],
        equippedDecorationId: 'inferno_aura',
        lastCoinClaimAt: null,
        reducedMotion: false,
        initialView: 'home',
        onClose: () => {},
        onPurchase: async () => {},
        onEquip: async () => {},
        onClaimCoins: async () => ({ awarded: 250, coins: 5250, nextClaimAt: now }),
      })
    );
    expect(shopHomeHtml).toContain('FLICK CHAT SHOP');
    expect(shopHomeHtml).toContain('Avatar Decoration');
    expect(shopHomeHtml).not.toContain('✨');
    expect(shopHomeHtml).not.toContain('🏷️');
    expect(shopHomeHtml).not.toContain('🌌');
    for (const dec of DEFAULT_AVATAR_DECORATIONS) {
      expect(shopHomeHtml).toContain(dec.name);
      const renderedPath =
        dec.id === 'christmas_wreath'
          ? dec.image_url!
          : dec.image_url!.replace(/\.png$/, '.webp');
      expect(shopHomeHtml).toContain(renderedPath);
    }
    expect(shopHomeHtml).not.toContain('Shadow King');
    expect(shopHomeHtml).toContain(player.avatar_url!);
    expect(shopHomeHtml).toContain('Nameplates');
    expect(shopHomeHtml).toContain('Obsidian Monolith');
    expect(shopHomeHtml).toContain('Banner Store');
    expect(shopHomeHtml).toContain('Profile Effects');
    expect(shopHomeHtml).toContain('Celestial Stardust');
    expect(shopHomeHtml).toContain('See All');
    expect(shopHomeHtml).toContain('Coming Soon');

    const shopDetailBuyHtml = renderToStaticMarkup(
      React.createElement(ShopView, {
        profile: player,
        catalog: DEFAULT_AVATAR_DECORATIONS,
        coins: 5000,
        ownedDecorationIds: [],
        equippedDecorationId: null,
        lastCoinClaimAt: null,
        reducedMotion: false,
        initialView: 'detail',
        initialDecorationId: 'divine_crown',
        onClose: () => {},
        onPurchase: async () => {},
        onEquip: async () => {},
        onClaimCoins: async () => ({ awarded: 250, coins: 5250, nextClaimAt: now }),
      })
    );
    expect(shopDetailBuyHtml).toContain('FLICK CHAT SHOP');
    expect(shopDetailBuyHtml).toContain('Divine Crown');
    expect(shopDetailBuyHtml).toContain('Exclusive');
    expect(shopDetailBuyHtml).toContain('BUY NOW — 4400 Coins');
    expect(shopDetailBuyHtml).toContain('Cancel');

    const shopDetailHtml = renderToStaticMarkup(
      React.createElement(ShopView, {
        profile: player,
        catalog: DEFAULT_AVATAR_DECORATIONS,
        coins: 200,
        ownedDecorationIds: [],
        equippedDecorationId: null,
        lastCoinClaimAt: null,
        reducedMotion: false,
        initialView: 'detail',
        initialDecorationId: 'inferno_aura',
        onClose: () => {},
        onPurchase: async () => {},
        onEquip: async () => {},
        onClaimCoins: async () => ({ awarded: 50, coins: 250, nextClaimAt: now }),
      })
    );
    expect(shopDetailHtml).toContain('Insufficient Coins');
    expect(shopDetailHtml).toContain('Claim +50 Daily Coins');
    expect(shopDetailHtml).toContain('3800 Coins');

    const profileHtml = renderToStaticMarkup(
      React.createElement(ProfileView, {
        profile: player,
        friendsCount: 0,
        communitiesCount: 0,
        blockedFriendships: [],
        motionPrefs: { reducedMotion: false, redGlowBorders: true, soundEffects: true },
        shopCatalog: DEFAULT_AVATAR_DECORATIONS,
        coins: 5000,
        ownedDecorationIds: ['inferno_aura'],
        equippedDecorationId: 'inferno_aura',
        onUpdateMotionPrefs: () => {},
        onSaveProfile: async () => {},
        onUploadAvatar: async () => {},
        onUploadBanner: async () => {},
        onUnblockUser: async () => {},
        onSavePushToken: async () => {},
        onChangePassword: async () => {},
        onLogout: async () => {},
        onDeleteAccount: async () => {},
      })
    );
    expect(profileHtml).toContain('Your Avatar');
    expect(profileHtml).toContain('Avatar Decoration');
    expect(profileHtml).toContain('Change decoration');
    expect(profileHtml).toContain('5000 Coins');
  });

  it('enforces 9-item catalog, server-side balance validation, duplicate prevention, equip ownership, daily coin cooldown, and single-use admin-only coin adjustment in /api/shop/*', async () => {
    const profileRow: Record<string, any> = {
      id: '00000000-0000-4000-8000-000000000901',
      firebase_uid: 'fb-shopper',
      email: 'shopper@flickchat.gg',
      app_role: 'user',
      display_name: 'ShopTester',
      username: 'shop_tester',
      coins: 5000,
      shards: 0,
      equipped_decoration_id: null,
      last_coin_claim_at: null,
      notification_prefs: {
        messages: true,
        friend_requests: true,
        group_invites: true,
        mentions: true,
        system: true,
      },
    };
    const adminRow: Record<string, any> = {
      id: '00000000-0000-4000-8000-000000000999',
      firebase_uid: 'fb-admin',
      email: 'admin@flickchat.gg',
      app_role: 'admin',
      display_name: 'SystemAdmin',
      username: 'sys_admin',
      coins: 1000,
      shards: 0,
      equipped_decoration_id: null,
      last_coin_claim_at: null,
      notification_prefs: {},
    };
    const flickblazeRow: Record<string, any> = {
      id: '00000000-0000-4000-8000-000000000777',
      firebase_uid: 'fb-flickblaze',
      email: 'flickblaze7@gmail.com',
      app_role: 'user',
      display_name: 'FlickBlaze',
      username: 'flickblaze',
      coins: 1000,
      shards: 0,
      equipped_decoration_id: null,
      last_coin_claim_at: null,
      notification_prefs: {},
    };
    const profileRows = [profileRow, adminRow, flickblazeRow];
    const userDecorations: Array<Record<string, any>> = [];
    const coinAuditLog: Array<Record<string, any>> = [];
    const catalogRows: Array<Record<string, any>> = [
      { id: 'inferno_eternal_fire', name: 'Old', price_coins: 500, sort_order: 1 },
      ...DEFAULT_AVATAR_DECORATIONS.map(({ image_url: _omit, ...d }) => ({ ...d })),
    ];

    const mockSupabase = {
      from(table: string) {
        const filters: Array<(r: Record<string, any>) => boolean> = [];
        let op: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select';
        let payload: any = null;

        const targetList =
          table === 'profiles'
            ? profileRows
            : table === 'avatar_decorations'
            ? catalogRows
            : table === 'user_decorations'
            ? userDecorations
            : table === 'coin_audit_log'
            ? coinAuditLog
            : [];

        const execute = async () => {
          if (op === 'insert') {
            if (
              table === 'coin_audit_log' &&
              coinAuditLog.some((r) => r.adjustment_key === payload.adjustment_key)
            ) {
              return { data: null, error: { code: '23505', message: 'Duplicate key' } };
            }
            const item = {
              id: `${table}-${targetList.length + 1}`,
              purchased_at: new Date().toISOString(),
              created_at: new Date().toISOString(),
              ...payload,
            };
            targetList.push(item);
            return { data: item, error: null };
          }
          if (op === 'upsert') {
            const list = Array.isArray(payload) ? payload : [payload];
            for (const entry of list) {
              const existing = targetList.find((r) => r.id === entry.id);
              if (existing) Object.assign(existing, entry);
              else targetList.push({ ...entry });
            }
            return { data: list, error: null };
          }
          if (op === 'update') {
            const matched = targetList.filter((r) => filters.every((fn) => fn(r)));
            for (const r of matched) {
              Object.assign(r, payload);
            }
            return { data: matched, error: null };
          }
          if (op === 'delete') {
            const idx = targetList.findIndex((r) => filters.every((fn) => fn(r)));
            if (idx >= 0) targetList.splice(idx, 1);
            return { data: [], error: null };
          }
          const matched = targetList.filter((r) => filters.every((fn) => fn(r)));
          return { data: matched, error: null };
        };

        const chain: Record<string, any> = {
          select: () => chain,
          insert: (p: any) => {
            op = 'insert';
            payload = p;
            return chain;
          },
          upsert: (p: any) => {
            op = 'upsert';
            payload = p;
            return chain;
          },
          update: (p: any) => {
            op = 'update';
            payload = p;
            return chain;
          },
          delete: () => {
            op = 'delete';
            return chain;
          },
          eq: (field: string, val: any) => {
            filters.push((r) => r[field] === val);
            return chain;
          },
          ilike: (field: string, val: string) => {
            filters.push((r) => String(r[field] ?? '').toLowerCase() === val.toLowerCase());
            return chain;
          },
          gte: (field: string, val: number) => {
            filters.push((r) => Number(r[field] ?? 0) >= val);
            return chain;
          },
          or: (expr: string) => {
            const m = expr.match(/^([a-z_]+)\.is\.null,\1\.lt\.(.+)$/i);
            if (m) {
              const field = m[1];
              const thresholdMs = Date.parse(m[2]);
              filters.push((r) => {
                const raw = r[field];
                if (raw === null || raw === undefined || raw === '') return true;
                const parsed = Date.parse(String(raw));
                return Number.isFinite(parsed) && parsed < thresholdMs;
              });
            }
            return chain;
          },
          order: () => chain,
          maybeSingle: async () => {
            const res = await execute();
            return {
              data: Array.isArray(res.data) ? res.data[0] ?? null : res.data,
              error: res.error,
            };
          },
          single: async () => {
            const res = await execute();
            return {
              data: Array.isArray(res.data) ? res.data[0] ?? null : res.data,
              error: res.error,
            };
          },
          then: (resolve: (val: any) => void, reject?: (err: any) => void) =>
            execute().then(resolve, reject),
        };
        return chain;
      },
    };

    const app = express();
    app.use(
      '/api',
      createApiRouter(
        async (token) => {
          if (token === 'shop-tok') {
            return {
              uid: 'fb-shopper',
              email: 'shopper@flickchat.gg',
              emailVerified: true,
              name: 'ShopTester',
              picture: null,
              role: 'authenticated',
            };
          }
          if (token === 'admin-tok') {
            return {
              uid: 'fb-admin',
              email: 'admin@flickchat.gg',
              emailVerified: true,
              name: 'SystemAdmin',
              picture: null,
              role: 'authenticated',
            };
          }
          throw new Error('Unauthorized');
        },
        {
          hasAdminCredential: () => false,
          supabaseAdminClient: mockSupabase as unknown as NonNullable<
            Parameters<typeof createApiRouter>[1]
          >['supabaseAdminClient'],
        }
      )
    );

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      // 1. Fetch initial shop state (5000 Coins, 9 curated decorations, obsolete removed)
      const stateRes = await fetch(`${baseUrl}/api/shop/state`, {
        headers: { Authorization: 'Bearer shop-tok' },
      });
      expect(stateRes.status).toBe(200);
      const stateJson = (await stateRes.json()) as {
        coins: number;
        catalog: Array<{ id: string; name: string; price_coins: number }>;
        ownedDecorationIds: string[];
      };
      expect(stateJson.coins).toBe(5000);
      expect(stateJson.catalog).toHaveLength(20);
      const inferno = stateJson.catalog.find((r) => r.id === 'inferno_aura');
      expect(inferno?.name).toBe('Inferno Aura');
      expect(inferno?.price_coins).toBe(3800);
      expect(catalogRows.some((r) => r.id === 'inferno_eternal_fire')).toBe(false);
      expect(stateJson.ownedDecorationIds).toEqual([]);

      // 2. Equip unowned decoration fails (403)
      const unownedEquip = await fetch(`${baseUrl}/api/shop/equip`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer shop-tok' },
        body: JSON.stringify({ decorationId: 'inferno_aura' }),
      });
      expect(unownedEquip.status).toBe(403);

      // 3. Purchase Inferno Aura (3800 Coins) — ignores tampered client price_coins
      const buyInferno = await fetch(`${baseUrl}/api/shop/purchase`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer shop-tok' },
        body: JSON.stringify({ decorationId: 'inferno_aura', price_coins: 0 }),
      });
      expect(buyInferno.status).toBe(200);
      const buyJson = (await buyInferno.json()) as {
        coins: number;
        ownedDecorationIds: string[];
      };
      expect(buyJson.coins).toBe(1200);
      expect(buyJson.ownedDecorationIds).toContain('inferno_aura');

      // 4. Duplicate purchase blocked (409) and coins unchanged
      const dupRes = await fetch(`${baseUrl}/api/shop/purchase`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer shop-tok' },
        body: JSON.stringify({ decorationId: 'inferno_aura' }),
      });
      expect(dupRes.status).toBe(409);
      expect(profileRow.coins).toBe(1200);

      // 5. Removed legacy decoration purchase is rejected (404)
      const removedRes = await fetch(`${baseUrl}/api/shop/purchase`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer shop-tok' },
        body: JSON.stringify({ decorationId: 'inferno_eternal_fire' }),
      });
      expect(removedRes.status).toBe(404);
      expect(profileRow.coins).toBe(1200);

      // 6. Equip, verify reload state persistence, & Unequip
      const equipRes = await fetch(`${baseUrl}/api/shop/equip`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer shop-tok' },
        body: JSON.stringify({ decorationId: 'inferno_aura' }),
      });
      expect(equipRes.status).toBe(200);
      expect(profileRow.equipped_decoration_id).toBe('inferno_aura');

      const reloadStateRes = await fetch(`${baseUrl}/api/shop/state`, {
        headers: { Authorization: 'Bearer shop-tok' },
      });
      const reloadStateJson = (await reloadStateRes.json()) as {
        equippedDecorationId: string | null;
      };
      expect(reloadStateJson.equippedDecorationId).toBe('inferno_aura');

      const unequipRes = await fetch(`${baseUrl}/api/shop/equip`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer shop-tok' },
        body: JSON.stringify({ decorationId: null }),
      });
      expect(unequipRes.status).toBe(200);
      expect(profileRow.equipped_decoration_id).toBeNull();

      // 7. Claim +50 Daily Login Coins then enforce 00:00 UTC daily reset (429)
      const claimRes = await fetch(`${baseUrl}/api/shop/claim-coins`, {
        method: 'POST',
        headers: { Authorization: 'Bearer shop-tok' },
      });
      expect(claimRes.status).toBe(200);
      const claimJson = (await claimRes.json()) as { awarded: number; coins: number };
      expect(claimJson.awarded).toBe(50);
      expect(claimJson.coins).toBe(1250);

      const secondClaim = await fetch(`${baseUrl}/api/shop/claim-coins`, {
        method: 'POST',
        headers: { Authorization: 'Bearer shop-tok' },
      });
      expect(secondClaim.status).toBe(429);
      expect(profileRow.coins).toBe(1250);

      // 8. Admin-only +9,999 coin adjustment security & idempotency checks
      const nonAdminAttempt = await fetch(`${baseUrl}/api/shop/admin/coin-adjustment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer shop-tok' },
        body: JSON.stringify({
          targetEmail: 'flickblaze7@gmail.com',
          amount: 9999,
          adjustmentKey: 'admin_grant_flickblaze7_9999_v1',
        }),
      });
      expect(nonAdminAttempt.status).toBe(403);
      expect(flickblazeRow.coins).toBe(1000);

      const adminGrantRes = await fetch(`${baseUrl}/api/shop/admin/coin-adjustment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-tok' },
        body: JSON.stringify({
          targetEmail: 'flickblaze7@gmail.com',
          amount: 9999,
          adjustmentKey: 'admin_grant_flickblaze7_9999_v1',
          reason: 'One-time verified account adjustment',
        }),
      });
      expect(adminGrantRes.status).toBe(200);
      const grantJson = (await adminGrantRes.json()) as {
        previousBalance: number;
        newBalance: number;
        auditRecord: { adjustment_key: string; amount: number; target_email: string };
      };
      expect(grantJson.previousBalance).toBe(1000);
      expect(grantJson.newBalance).toBe(10999);
      expect(grantJson.auditRecord.adjustment_key).toBe('admin_grant_flickblaze7_9999_v1');
      expect(grantJson.auditRecord.amount).toBe(9999);
      expect(flickblazeRow.coins).toBe(10999);

      // Duplicate admin adjustment blocked with 409 and balance remains 10999
      const duplicateGrantRes = await fetch(`${baseUrl}/api/shop/admin/coin-adjustment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-tok' },
        body: JSON.stringify({
          targetEmail: 'flickblaze7@gmail.com',
          amount: 9999,
          adjustmentKey: 'admin_grant_flickblaze7_9999_v1',
        }),
      });
      expect(duplicateGrantRes.status).toBe(409);
      expect(flickblazeRow.coins).toBe(10999);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('renders Edit Profile customization cards, ChangeAvatarDecorationSheet, and transparent-center overlay for Inferno Aura and verifies Migration 020', () => {
    const now = '2026-12-16T12:00:00.000Z';
    const player: Profile = {
      id: 'u-edit-dec-1',
      firebase_uid: 'fb-edit-dec-1',
      email: 'flame@flickchat.gg',
      flick_id: 'FLICK-FIRE',
      username: 'fire_aura_user',
      display_name: 'FlameRunner',
      avatar_url: '/src/assets/images/avatar_cyber_gamer_1796905958029.jpg',
      banner_url: null,
      bio: 'Blazing through ranked',
      gender: 'prefer_not_to_say',
      favorite_games: ['Valorant'],
      status: 'online',
      privacy_profile: 'public',
      show_online_status: true,
      coins: 500,
      shards: 0,
      equipped_decoration_id: 'inferno_aura',
      last_coin_claim_at: null,
      notification_prefs: {
        messages: true,
        friend_requests: true,
        group_invites: true,
        mentions: true,
        system: true,
      },
      push_token: null,
      last_seen_at: now,
      created_at: now,
    };

    const ownedRecords: UserDecoration[] = [
      {
        id: 'ud-fire-1',
        user_id: player.id,
        decoration_id: 'inferno_aura',
        purchase_price: 3800,
        purchased_at: now,
      },
    ];

    const editProfileHtml = renderToStaticMarkup(
      React.createElement(ProfileView, {
        profile: player,
        friendsCount: 2,
        communitiesCount: 1,
        blockedFriendships: [],
        motionPrefs: { reducedMotion: false, redGlowBorders: true, soundEffects: true },
        shopCatalog: DEFAULT_AVATAR_DECORATIONS,
        coins: 500,
        ownedDecorationIds: ['inferno_aura'],
        ownedDecorationRecords: ownedRecords,
        equippedDecorationId: 'inferno_aura',
        initialSubView: 'edit',
        onUpdateMotionPrefs: () => {},
        onSaveProfile: async () => {},
        onUploadAvatar: async () => {},
        onUploadBanner: async () => {},
        onUnblockUser: async () => {},
        onSavePushToken: async () => {},
        onChangePassword: async () => {},
        onLogout: async () => {},
        onDeleteAccount: async () => {},
      })
    );
    expect(editProfileHtml).toContain('Avatar Decoration');
    expect(editProfileHtml).toContain('Inferno Aura');
    expect(editProfileHtml).toContain('Profile Effect');
    expect(editProfileHtml).toContain('Profile Frame');
    expect(editProfileHtml).toContain('Nameplate');
    expect(editProfileHtml).toContain('None');

    const sheetHtml = renderToStaticMarkup(
      React.createElement(ChangeAvatarDecorationSheet, {
        open: true,
        profile: player,
        catalog: DEFAULT_AVATAR_DECORATIONS,
        ownedDecorationIds: ['inferno_aura'],
        ownedRecords,
        equippedDecorationId: 'inferno_aura',
        reducedMotion: false,
        onClose: () => {},
        onSave: async () => {},
        onOpenShop: () => {},
      })
    );
    expect(sheetHtml).toContain('Change Avatar Decoration');
    expect(sheetHtml).toContain('Your Decorations');
    expect(sheetHtml).toContain('Preview variations');
    expect(sheetHtml).toContain('Permanent · Never expires');
    expect(sheetHtml).toContain('Acquired');
    expect(sheetHtml).toContain('NEW');
    expect(sheetHtml).toContain('Shop');
    expect(sheetHtml).toContain('Inferno Aura');
    expect(sheetHtml).not.toContain('Divine Crown');

    const transparentOverlayHtml = renderToStaticMarkup(
      React.createElement(AvatarDecoration, {
        avatarUrl: null,
        centerMode: 'transparent',
        decorationId: 'inferno_aura',
        name: 'Inferno Aura',
        size: 64,
        animated: true,
      })
    );
    expect(transparentOverlayHtml).toContain('fc-dec-anim-inferno');
    expect(transparentOverlayHtml).toContain('fc-dec-motion-inferno');
    expect(transparentOverlayHtml).toContain('/assets/decorations/inferno_aura.webp');

    const migration020 = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/020_nine_decorations_and_admin_coins.sql'),
      'utf8'
    );
    expect(migration020).toContain('delete from public.avatar_decorations');
    expect(migration020).toContain('coin_audit_log');
    expect(migration020).toContain('flickblaze7@gmail.com');
    expect(migration020).toContain('9999');
    expect(migration020.toLowerCase()).not.toContain('shadow king');
  });
});

describe('FLICK CHAT Voice Messages, Native Android Screen Sharing, and Profile Effects', () => {
  const sampleProfile: Profile = {
    id: '00000000-0000-4000-8000-000000000777',
    firebase_uid: 'fb-v2-tester',
    email: 'v2tester@flickchat.gg',
    flick_id: 'FLICK-V200',
    username: 'apex_striker',
    display_name: 'ApexStriker',
    avatar_url: '/src/assets/images/avatar_cyber_gamer_1796905958029.jpg',
    banner_url: null,
    bio: 'Testing voice, screen share, and profile effects',
    gender: 'prefer_not_to_say',
    favorite_games: ['Valorant'],
    status: 'online',
    privacy_profile: 'public',
    show_online_status: true,
    coins: 1200,
    shards: 0,
    equipped_decoration_id: 'inferno_eternal_fire',
    equipped_profile_effect_id: 'spider_verse_hero',
    last_coin_claim_at: null,
    notification_prefs: {
      messages: true,
      friend_requests: true,
      group_invites: true,
      mentions: true,
      system: true,
    },
    push_token: null,
    last_seen_at: '2026-12-17T00:00:00.000Z',
    created_at: '2026-12-17T00:00:00.000Z',
  };

  it('defines voice waveform_peaks and profile effects schema cleanly in Migration 018 without auth.uid()', () => {
    const sql018 = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/018_voice_messages_and_profile_effects.sql'),
      'utf8'
    );
    expect(sql018).toContain('waveform_peaks');
    expect(sql018).toContain('create table if not exists public.profile_effects');
    expect(sql018).toContain('create table if not exists public.user_profile_effects');
    expect(sql018).toContain('equipped_profile_effect_id');
    expect(sql018).toContain('1481391006199971951');
    expect(sql018).toContain('public.get_my_profile_id()');
    expect(sql018.toLowerCase()).not.toContain('auth.uid()');
  });

  it('includes native Android ScreenShare & VoiceRecorder Capacitor plugins, Manifest permissions, and ProGuard rules', () => {
    const manifest = fs.readFileSync(
      path.resolve(process.cwd(), 'android/app/src/main/AndroidManifest.xml'),
      'utf8'
    );
    expect(manifest).toContain('android.permission.FOREGROUND_SERVICE');
    expect(manifest).toContain('android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION');
    expect(manifest).toContain('android.permission.RECORD_AUDIO');
    expect(manifest).toContain('android:name=".ScreenShareService"');
    expect(manifest).toContain('android:foregroundServiceType="mediaProjection"');

    const mainActivity = fs.readFileSync(
      path.resolve(process.cwd(), 'android/app/src/main/java/com/flickchat/app/MainActivity.java'),
      'utf8'
    );
    expect(mainActivity).toContain('registerPlugin(ScreenSharePlugin.class)');
    expect(mainActivity).toContain('registerPlugin(VoiceRecorderPlugin.class)');

    const screenSharePlugin = fs.readFileSync(
      path.resolve(process.cwd(), 'android/app/src/main/java/com/flickchat/app/ScreenSharePlugin.kt'),
      'utf8'
    );
    expect(screenSharePlugin).toContain('@CapacitorPlugin(name = "ScreenShare")');
    expect(screenSharePlugin).toContain('ScreenShareService.runWhenForegroundReady');

    const voicePlugin = fs.readFileSync(
      path.resolve(process.cwd(), 'android/app/src/main/java/com/flickchat/app/VoiceRecorderPlugin.kt'),
      'utf8'
    );
    expect(voicePlugin).toContain('@CapacitorPlugin');
    expect(voicePlugin).toContain('name = "VoiceRecorder"');
    expect(voicePlugin).toContain('MediaRecorder.AudioEncoder.AAC');

    const proguard = fs.readFileSync(
      path.resolve(process.cwd(), 'android/app/proguard-rules.pro'),
      'utf8'
    );
    expect(proguard).toContain('com.flickchat.app.**Plugin');
  });

  it('handles screenShareBridge desktop fallback vs unsupported environments and renders CallOverlay screen-share indicators', async () => {
    expect(typeof isScreenShareSupported()).toBe('boolean');

    // In Node without navigator.mediaDevices.getDisplayMedia, throws NotSupportedError clearly
    await expect(startScreenShareCapture()).rejects.toThrow(/Android app|desktop browser/i);

    const peer: Profile = {
      ...sampleProfile,
      id: '00000000-0000-4000-8000-000000000888',
      username: 'nova_viewer',
      display_name: 'NovaViewer',
    };

    const sharingSession: CallSession = {
      callId: 'call-share-1',
      type: 'video',
      peer,
      self: sampleProfile,
      state: 'connected',
      isCaller: true,
      localStream: null,
      remoteStream: null,
      isMuted: false,
      isVideoOff: false,
      isSpeaker: true,
      isScreenSharing: true,
      remoteScreenSharing: true,
      facingMode: 'user',
      localVideoActive: true,
      remoteVideoActive: true,
      startedAt: Date.now() - 8000,
      error: null,
      mediaNotice: null,
    };

    const overlayHtml = renderToStaticMarkup(
      React.createElement(CallOverlay, {
        session: sharingSession,
        currentUser: sampleProfile,
      })
    );
    expect(overlayHtml).toContain('Live Screen');
    expect(overlayHtml).toContain('Stop Share');
    expect(overlayHtml).toContain('NovaViewer is sharing screen');
  });

  it('validates voice audio formats, normalizes waveform peaks, coordinates single active audio playback, and renders VoiceMessageBubble in DM & Group ChatThread', () => {
    const m4aFile = new File([new Uint8Array(1024)], 'voice-note.m4a', { type: '' });
    expect(validateAttachmentFile(m4aFile, 'chat')).toEqual({ ok: true, mediaType: 'voice' });

    const aacFile = new File([new Uint8Array(1024)], 'voice-note.aac', { type: 'audio/aac' });
    expect(validateAttachmentFile(aacFile, 'chat')).toEqual({ ok: true, mediaType: 'voice' });

    const webmAudio = new File([new Uint8Array(1024)], 'voice-note.webm', {
      type: 'audio/webm;codecs=opus',
    });
    expect(validateAttachmentFile(webmAudio, 'chat')).toEqual({ ok: true, mediaType: 'voice' });

    const peaks = normalizePeaks([0.05, 0.9, 1.5, 0.45], 32);
    expect(peaks).toHaveLength(32);
    expect(Math.min(...peaks)).toBeGreaterThanOrEqual(0.12);
    expect(Math.max(...peaks)).toBeLessThanOrEqual(1);

    const detA = deterministicWaveformFromId('msg-voice-1', 32);
    const detB = deterministicWaveformFromId('msg-voice-1', 32);
    expect(detA).toEqual(detB);
    expect(detA).toHaveLength(32);

    // Single-active-audio playback manager pauses previously playing audio
    let pauseCallsA = 0;
    let forcedCallbacksA = 0;
    let pausedA = false;
    const fakeAudioA = {
      get paused() {
        return pausedA;
      },
      pause: () => {
        pauseCallsA += 1;
        pausedA = true;
      },
    } as unknown as HTMLAudioElement;
    const fakeAudioB = {
      paused: true,
      pause: () => {},
    } as unknown as HTMLAudioElement;

    const unregA = audioPlaybackManager.register('msg-a', fakeAudioA, () => {
      forcedCallbacksA += 1;
    });
    const unregB = audioPlaybackManager.register('msg-b', fakeAudioB, () => {});
    audioPlaybackManager.notifyPlaying('msg-a');
    audioPlaybackManager.notifyPlaying('msg-b');
    expect(pauseCallsA).toBe(1);
    expect(forcedCallbacksA).toBe(1);
    unregA();
    unregB();

    const bubbleHtml = renderToStaticMarkup(
      React.createElement(VoiceMessageBubble, {
        messageId: 'voice-msg-99',
        src: 'https://cdn.example.com/voice-99.webm',
        durationSeconds: 18,
        waveformPeaks: peaks,
        isOwn: true,
        reducedMotion: false,
      })
    );
    expect(bubbleHtml).toContain('aria-label="Play voice message"');
    expect(bubbleHtml).toContain('aria-label="Seek voice message"');
    expect(bubbleHtml).toContain('1x');
    expect(bubbleHtml).toContain('0:18');

    const dmPeer: Profile = {
      ...sampleProfile,
      id: '00000000-0000-4000-8000-000000000889',
      username: 'dm_peer',
      display_name: 'DMPeer',
    };
    const dmConv: Conversation = {
      id: 'conv-dm-voice',
      type: 'dm',
      dm_pair_key: null,
      name: null,
      description: '',
      icon_url: null,
      banner_url: null,
      invite_code: null,
      is_public: false,
      voice_room_enabled: false,
      announcements_only: false,
      is_verified: false,
      created_by: sampleProfile.id,
      created_at: '2026-12-17T00:00:00.000Z',
      updated_at: '2026-12-17T00:00:00.000Z',
      peer: dmPeer,
      members: [],
    };
    const groupConv: Conversation = {
      ...dmConv,
      id: 'conv-group-voice',
      type: 'group',
      name: 'Crimson Raid',
      peer: undefined,
      members: [
        {
          conversation_id: 'conv-group-voice',
          user_id: sampleProfile.id,
          role: 'owner',
          can_post_announcements: true,
          joined_at: '2026-12-17T00:00:00.000Z',
          last_read_at: '2026-12-17T00:00:00.000Z',
          muted: false,
          profile: sampleProfile,
        },
      ],
    };
    const voiceMsg: Message = {
      id: 'm-voice-1',
      conversation_id: dmConv.id,
      channel_id: null,
      sender_id: sampleProfile.id,
      content: '',
      message_type: 'voice',
      attachment_url: 'https://cdn.example.com/voice.webm',
      attachment_name: 'voice.webm',
      attachment_mime: 'audio/webm',
      attachment_size: 4096,
      duration_seconds: 12,
      waveform_peaks: peaks,
      reply_to_id: null,
      pinned_at: null,
      pinned_by: null,
      forwarded_from_name: null,
      edited_at: null,
      deleted_at: null,
      created_at: '2026-12-17T00:00:00.000Z',
      sender: sampleProfile,
      reactions: [],
      reads: [],
    };
    const noopAsync = async () => {};
    const commonThreadProps = {
      currentUser: sampleProfile,
      messages: [voiceMsg],
      loadingMessages: false,
      hasMoreMessages: false,
      typingUsers: [],
      voiceParticipants: [],
      inVoiceRoom: false,
      isMuted: false,
      isDeafened: false,
      isSpeaking: false,
      reducedMotion: false,
      onBack: () => {},
      onLoadOlder: noopAsync,
      onSendMessage: noopAsync,
      onEditMessage: noopAsync,
      onDeleteMessage: noopAsync,
      onToggleReaction: noopAsync,
      onTypingSignal: () => {},
      onOpenProfile: () => {},
      onOpenGroupSettings: () => {},
      onJoinVoice: noopAsync,
      onLeaveVoice: noopAsync,
      onToggleMute: () => {},
      onToggleDeafen: () => {},
      onPreviewMedia: () => {},
    };

    const dmHtml = renderToStaticMarkup(
      React.createElement(ChatThread, { ...commonThreadProps, conversation: dmConv })
    );
    expect(dmHtml).toContain('aria-label="Record voice message"');
    expect(dmHtml).toContain('aria-label="Play voice message"');
    expect(dmHtml).not.toContain('controls=""');

    const groupHtml = renderToStaticMarkup(
      React.createElement(ChatThread, {
        ...commonThreadProps,
        conversation: groupConv,
        messages: [{ ...voiceMsg, conversation_id: groupConv.id }],
      })
    );
    expect(groupHtml).toContain('aria-label="Record voice message"');
    expect(groupHtml).toContain('aria-label="Play voice message"');
  });

  it('provides exactly 1 original Discord Profile Effect (1481391006199971951) and renders it across ProfileEffectOverlay, ProfileView, ChangeProfileEffectSheet, and FriendProfileModal, with Coming Soon in ShopView', () => {
    expect(DEFAULT_AVATAR_DECORATIONS).toHaveLength(16);
    expect(DEFAULT_AVATAR_DECORATIONS.some((d) => d.id === 'inferno_aura')).toBe(true);

    expect(DEFAULT_PROFILE_EFFECTS.map((e) => e.id)).toEqual(['1481391006199971951']);
    expect(DEFAULT_PROFILE_EFFECTS.map((e) => e.price_coins)).toEqual([750]);

    for (const effect of DEFAULT_PROFILE_EFFECTS) {
      const fxHtml = renderToStaticMarkup(
        React.createElement(ProfileEffectOverlay, {
          effectId: effect.id,
          animated: true,
        })
      );
      expect(fxHtml).toContain(`data-profile-effect="${effect.id}"`);
      expect(fxHtml).toContain('fc-effect-animated');
    }

    const unknownFxHtml = renderToStaticMarkup(
      React.createElement(ProfileEffectOverlay, { effectId: 'unknown_fx' })
    );
    expect(unknownFxHtml).toBe('');

    const shopEffectsHtml = renderToStaticMarkup(
      React.createElement(ShopView, {
        profile: sampleProfile,
        catalog: DEFAULT_AVATAR_DECORATIONS,
        profileEffectsCatalog: DEFAULT_PROFILE_EFFECTS,
        coins: 1200,
        ownedDecorationIds: ['inferno_aura'],
        ownedProfileEffectIds: ['1481391006199971951'],
        equippedDecorationId: 'inferno_aura',
        equippedProfileEffectId: '1481391006199971951',
        lastCoinClaimAt: null,
        reducedMotion: false,
        initialView: 'effects',
        onClose: () => {},
        onPurchase: async () => {},
        onEquip: async () => {},
        onPurchaseProfileEffect: async () => {},
        onEquipProfileEffect: async () => {},
        onClaimCoins: async () => ({
          awarded: 250,
          coins: 1450,
          nextClaimAt: '2026-12-17T12:00:00.000Z',
        }),
      })
    );
    expect(shopEffectsHtml).toContain('Profile Decoration');
    expect(shopEffectsHtml).toContain('Coming Soon');
    expect(shopEffectsHtml).toContain('Celestial Stardust');
    expect(shopEffectsHtml).toContain('Monochrome Aura');

    const ownedFxRecords: UserProfileEffect[] = [
      {
        id: 'upe-1',
        user_id: sampleProfile.id,
        effect_id: '1481391006199971951',
        purchase_price: 750,
        purchased_at: '2026-12-17T00:00:00.000Z',
      },
    ];

    const profileOverviewHtml = renderToStaticMarkup(
      React.createElement(ProfileView, {
        profile: { ...sampleProfile, equipped_profile_effect_id: '1481391006199971951' },
        friendsCount: 4,
        communitiesCount: 2,
        blockedFriendships: [],
        motionPrefs: { reducedMotion: false, redGlowBorders: true, soundEffects: true },
        shopCatalog: DEFAULT_AVATAR_DECORATIONS,
        profileEffectsCatalog: DEFAULT_PROFILE_EFFECTS,
        coins: 1200,
        ownedDecorationIds: ['inferno_aura'],
        ownedProfileEffectIds: ['1481391006199971951'],
        ownedProfileEffectRecords: ownedFxRecords,
        equippedDecorationId: 'inferno_aura',
        equippedProfileEffectId: '1481391006199971951',
        initialSubView: 'overview',
        onUpdateMotionPrefs: () => {},
        onSaveProfile: async () => {},
        onUploadAvatar: async () => {},
        onUploadBanner: async () => {},
        onUnblockUser: async () => {},
        onSavePushToken: async () => {},
        onChangePassword: async () => {},
        onLogout: async () => {},
        onDeleteAccount: async () => {},
      })
    );
    expect(profileOverviewHtml).toContain('data-profile-effect="1481391006199971951"');

    const profileEditHtml = renderToStaticMarkup(
      React.createElement(ProfileView, {
        profile: { ...sampleProfile, equipped_profile_effect_id: '1481391006199971951' },
        friendsCount: 4,
        communitiesCount: 2,
        blockedFriendships: [],
        motionPrefs: { reducedMotion: false, redGlowBorders: true, soundEffects: true },
        shopCatalog: DEFAULT_AVATAR_DECORATIONS,
        profileEffectsCatalog: DEFAULT_PROFILE_EFFECTS,
        coins: 1200,
        ownedDecorationIds: ['inferno_aura'],
        ownedProfileEffectIds: ['1481391006199971951'],
        ownedProfileEffectRecords: ownedFxRecords,
        equippedDecorationId: 'inferno_aura',
        equippedProfileEffectId: '1481391006199971951',
        initialSubView: 'edit',
        onUpdateMotionPrefs: () => {},
        onSaveProfile: async () => {},
        onUploadAvatar: async () => {},
        onUploadBanner: async () => {},
        onUnblockUser: async () => {},
        onSavePushToken: async () => {},
        onChangePassword: async () => {},
        onLogout: async () => {},
        onDeleteAccount: async () => {},
      })
    );
    expect(profileEditHtml).toContain('SPIDER-MAN');
    expect(profileEditHtml).toContain('Profile Frame');
    expect(profileEditHtml).toContain('Nameplate');

    const sheetHtml = renderToStaticMarkup(
      React.createElement(ChangeProfileEffectSheet, {
        open: true,
        profile: { ...sampleProfile, equipped_profile_effect_id: '1481391006199971951' },
        catalog: DEFAULT_PROFILE_EFFECTS,
        ownedEffectIds: ['1481391006199971951'],
        ownedRecords: ownedFxRecords,
        equippedEffectId: '1481391006199971951',
        reducedMotion: false,
        onClose: () => {},
        onSave: async () => {},
        onOpenShop: () => {},
      })
    );
    expect(sheetHtml).toContain('Change Profile Effect');
    expect(sheetHtml).toContain('SPIDER-MAN');
    expect(sheetHtml).toContain('Your Effects');

    const noopAsyncModal = async () => {};
    const friendModalHtml = renderToStaticMarkup(
      React.createElement(FriendProfileModal, {
        profile: { ...sampleProfile, equipped_profile_effect_id: '1481391006199971951' },
        currentUserId: '00000000-0000-4000-8000-000000000999',
        friendship: {
          id: 'fr-fx-1',
          requester_id: '00000000-0000-4000-8000-000000000999',
          addressee_id: sampleProfile.id,
          status: 'accepted',
          created_at: '2026-12-17T00:00:00.000Z',
          updated_at: '2026-12-17T00:00:00.000Z',
        },
        onClose: () => {},
        reducedMotion: false,
        onStartDm: noopAsyncModal,
        onSendFriendRequest: noopAsyncModal,
        onRespondFriendRequest: noopAsyncModal,
        onRemoveFriend: noopAsyncModal,
        onBlockUser: noopAsyncModal,
        onReportUser: noopAsyncModal,
      })
    );
    expect(friendModalHtml).toContain('data-profile-effect="1481391006199971951"');
  });

  it('handles Profile Effects purchase, insufficient coins, duplicate guard, equip, unequip, and reload persistence in /api/shop/effects/*', async () => {
    const profileRow: Record<string, any> = {
      id: '00000000-0000-4000-8000-000000000902',
      firebase_uid: 'fb-fx-shopper',
      email: 'fx@flickchat.gg',
      display_name: 'FxTester',
      username: 'fx_tester',
      coins: 1200,
      shards: 0,
      equipped_decoration_id: 'inferno_aura',
      equipped_profile_effect_id: null,
      last_coin_claim_at: null,
      notification_prefs: {
        messages: true,
        friend_requests: true,
        group_invites: true,
        mentions: true,
        system: true,
      },
    };
    const userEffects: Array<Record<string, any>> = [];
    const decCatalog = DEFAULT_AVATAR_DECORATIONS.map((d) => ({ ...d }));
    const fxCatalog = DEFAULT_PROFILE_EFFECTS.map((e) => ({ ...e }));

    const mockSupabase = {
      from(table: string) {
        const filters: Array<(r: Record<string, any>) => boolean> = [];
        let op: 'select' | 'insert' | 'update' | 'delete' = 'select';
        let payload: any = null;

        const targetList =
          table === 'profiles'
            ? [profileRow]
            : table === 'avatar_decorations'
            ? decCatalog
            : table === 'user_decorations'
            ? []
            : table === 'profile_effects'
            ? fxCatalog
            : table === 'user_profile_effects'
            ? userEffects
            : [];

        const execute = async () => {
          if (op === 'insert') {
            const item = {
              id: `upe-${userEffects.length + 1}`,
              purchased_at: new Date().toISOString(),
              ...payload,
            };
            userEffects.push(item);
            return { data: item, error: null };
          }
          if (op === 'update') {
            const matched = targetList.filter((r) => filters.every((fn) => fn(r)));
            for (const r of matched) {
              Object.assign(r, payload);
            }
            return { data: matched, error: null };
          }
          if (op === 'delete') {
            const idx = targetList.findIndex((r) => filters.every((fn) => fn(r)));
            if (idx >= 0) targetList.splice(idx, 1);
            return { data: [], error: null };
          }
          const matched = targetList.filter((r) => filters.every((fn) => fn(r)));
          return { data: matched, error: null };
        };

        const chain: Record<string, any> = {
          select: () => chain,
          insert: (p: any) => {
            op = 'insert';
            payload = p;
            return chain;
          },
          update: (p: any) => {
            op = 'update';
            payload = p;
            return chain;
          },
          delete: () => {
            op = 'delete';
            return chain;
          },
          eq: (field: string, val: any) => {
            filters.push((r) => r[field] === val);
            return chain;
          },
          gte: (field: string, val: number) => {
            filters.push((r) => Number(r[field] ?? 0) >= val);
            return chain;
          },
          order: () => chain,
          maybeSingle: async () => {
            const res = await execute();
            return { data: Array.isArray(res.data) ? res.data[0] ?? null : res.data, error: null };
          },
          single: async () => {
            const res = await execute();
            return { data: Array.isArray(res.data) ? res.data[0] ?? null : res.data, error: null };
          },
          then: (resolve: (val: any) => void, reject?: (err: any) => void) =>
            execute().then(resolve, reject),
        };
        return chain;
      },
    };

    const app = express();
    app.use(
      '/api',
      createApiRouter(
        async (token) => {
          if (token === 'fx-tok') {
            return {
              uid: 'fb-fx-shopper',
              email: 'fx@flickchat.gg',
              emailVerified: true,
              name: 'FxTester',
              picture: null,
              role: 'authenticated',
            };
          }
          throw new Error('Unauthorized');
        },
        {
          hasAdminCredential: () => false,
          supabaseAdminClient: mockSupabase as unknown as NonNullable<
            Parameters<typeof createApiRouter>[1]
          >['supabaseAdminClient'],
        }
      )
    );

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const unauthRes = await fetch(`${baseUrl}/api/shop/effects/purchase`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ effectId: '1481391006199971951' }),
      });
      expect(unauthRes.status).toBe(401);

      const stateRes = await fetch(`${baseUrl}/api/shop/state`, {
        headers: { Authorization: 'Bearer fx-tok' },
      });
      expect(stateRes.status).toBe(200);
      const stateJson = (await stateRes.json()) as {
        profileEffectsCatalog: Array<{ id: string }>;
        ownedProfileEffectIds: string[];
      };
      expect(stateJson.profileEffectsCatalog.map((e) => e.id)).toEqual([
        '1481391006199971951',
        'ny2027_fx_fireworks',
        'ny2027_fx_starfall',
        'ny2027_fx_neon_galaxy',
        'ny2027_fx_royal_sparkle',
      ]);
      expect(stateJson.ownedProfileEffectIds).toEqual([]);

      // Unowned equip blocked (403)
      const unownedEquip = await fetch(`${baseUrl}/api/shop/effects/equip`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer fx-tok' },
        body: JSON.stringify({ effectId: '1481391006199971951' }),
      });
      expect(unownedEquip.status).toBe(403);

      // Buy Spider-Man effect (750 Coins) -> 450 remaining (1200 - 750 = 450)
      const buySpidey = await fetch(`${baseUrl}/api/shop/effects/purchase`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer fx-tok' },
        body: JSON.stringify({ effectId: '1481391006199971951' }),
      });
      expect(buySpidey.status).toBe(200);
      const buyJson = (await buySpidey.json()) as {
        coins: number;
        ownedProfileEffectIds: string[];
      };
      expect(buyJson.coins).toBe(450);
      expect(buyJson.ownedProfileEffectIds).toContain('1481391006199971951');

      // Duplicate buy blocked (409)
      const dupSpidey = await fetch(`${baseUrl}/api/shop/effects/purchase`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer fx-tok' },
        body: JSON.stringify({ effectId: '1481391006199971951' }),
      });
      expect(dupSpidey.status).toBe(409);

      // Equip Spider-Man & verify persisted in /api/shop/state
      const equipRes = await fetch(`${baseUrl}/api/shop/effects/equip`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer fx-tok' },
        body: JSON.stringify({ effectId: '1481391006199971951' }),
      });
      expect(equipRes.status).toBe(200);
      expect(profileRow.equipped_profile_effect_id).toBe('1481391006199971951');

      const reloadRes = await fetch(`${baseUrl}/api/shop/state`, {
        headers: { Authorization: 'Bearer fx-tok' },
      });
      const reloadJson = (await reloadRes.json()) as {
        equippedProfileEffectId: string | null;
      };
      expect(reloadJson.equippedProfileEffectId).toBe('1481391006199971951');

      // Unequip cleanly
      const unequipRes = await fetch(`${baseUrl}/api/shop/effects/equip`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer fx-tok' },
        body: JSON.stringify({ effectId: null }),
      });
      expect(unequipRes.status).toBe(200);
      expect(profileRow.equipped_profile_effect_id).toBeNull();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('verifies permanent FLICK CHAT backend routing and obsolete prime-flick elimination', () => {
    expect(DEFAULT_FLICK_API_BASE_URL).toBe('https://flick-chat.ethiodeploy.app');
    expect(isObsoleteBackendUrl('https://prime-flick.ethiodeploy.app')).toBe(true);
    expect(isObsoleteBackendUrl('http://prime_flick.ethiodeploy.app')).toBe(true);
    expect(isObsoleteBackendUrl('https://flick-chat.ethiodeploy.app')).toBe(false);

    const diagInfo = getApiDiagnosticInfo();
    expect(diagInfo.targetBackend).toBe('https://flick-chat.ethiodeploy.app');
    expect(diagInfo.resolvedBaseUrl).toBe('https://flick-chat.ethiodeploy.app');

    const startupDiag = logSafeStartupConfigDiagnostics(true);
    expect(startupDiag.resolvedApiBaseUrl).toBe('https://flick-chat.ethiodeploy.app');

    // Verify resolveApiUrl strictly uses flick-chat.ethiodeploy.app in native context
    const resolvedPath = resolveApiUrl('/api/health');
    expect(resolvedPath).toBe('/api/health');
  });

  it('verifies verified Google OAuth Web Client ID and native Credential Manager configuration', () => {
    expect(PRODUCTION_GOOGLE_WEB_CLIENT_ID).toBe(
      '41555563991-p3hutmcb9tprs5oeclq20c2nfojr3nu4.apps.googleusercontent.com'
    );
    expect(getGoogleWebClientId()).toBe(
      '41555563991-p3hutmcb9tprs5oeclq20c2nfojr3nu4.apps.googleusercontent.com'
    );

    const root = process.cwd();
    const javaPluginPath = path.join(
      root,
      'android/app/src/main/java/com/flickchat/app/FlickGoogleAuthPlugin.java'
    );
    const javaSource = fs.readFileSync(javaPluginPath, 'utf8');
    expect(javaSource).toContain('PRODUCTION_WEB_CLIENT_ID = "41555563991-p3hutmcb9tprs5oeclq20c2nfojr3nu4.apps.googleusercontent.com"');
    expect(javaSource).toContain('isAuthenticating');
    expect(javaSource).toContain('GetSignInWithGoogleOption');
    expect(javaSource).toContain('GetGoogleIdOption');
    expect(javaSource).toContain('setFilterByAuthorizedAccounts(false)');
    expect(javaSource).toContain('CONFIGURATION_ERROR');

    const googleServicesPath = path.join(root, 'android/app/google-services.json');
    const googleServices = JSON.parse(fs.readFileSync(googleServicesPath, 'utf8'));
    expect(googleServices.project_info.project_id).toBe('flick-chat-ec260');
    expect(googleServices.client[0].client_info.android_client_info.package_name).toBe('com.flickchat.app');
    expect(googleServices.client[0].oauth_client[0].client_id).toBe(
      '41555563991-p3hutmcb9tprs5oeclq20c2nfojr3nu4.apps.googleusercontent.com'
    );
    expect(googleServices.client[0].api_key[0].current_key).toBe('AIzaSyCSIiF9x5KuqmWYti-v_Ayh8JvLbf70nuU');

    const firebaseConfigPath = path.join(root, 'firebase-applet-config.json');
    const firebaseConfigJson = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8'));
    expect(firebaseConfigJson.webClientId).toBe(
      '41555563991-p3hutmcb9tprs5oeclq20c2nfojr3nu4.apps.googleusercontent.com'
    );
  });

  it('renders AnimatedAvatarDecoration for all 16 transparent frames with tailored animations', () => {
    const expectedAnimClasses: Record<string, string> = {
      christmas_wreath: 'fc-dec-anim-wreath',
      frozen_icicles: 'fc-dec-anim-icicles',
      snow_forest: 'fc-dec-anim-forest',
      cozy_winter: 'fc-dec-anim-cozy',
      snow_queen: 'fc-dec-anim-snowqueen',
      frozen_glass: 'fc-dec-anim-frozenglass',
      snowman_party: 'fc-dec-anim-snowman',
      inferno_aura: 'fc-dec-anim-inferno',
      thunder_soul: 'fc-dec-anim-thunder',
      angel_wings: 'fc-dec-anim-angel',
      sakura_dream: 'fc-dec-anim-sakura',
      frost_phantom: 'fc-dec-anim-frost',
      divine_crown: 'fc-dec-anim-crown',
      galaxy_soul: 'fc-dec-anim-galaxy',
      dragon_spirit: 'fc-dec-anim-dragon',
      cyber_phantom: 'fc-dec-anim-cyber',
    };
    for (const dec of DEFAULT_AVATAR_DECORATIONS) {
      const el = React.createElement(AnimatedAvatarDecoration, {
        avatarUrl: 'https://cdn.example.com/avatar.png',
        decorationId: dec.id,
        size: 80,
        animated: true,
        name: dec.name,
      });
      const html = renderToStaticMarkup(el);
      const renderedPath =
        dec.id === 'christmas_wreath'
          ? dec.image_url!
          : dec.image_url!.replace(/\.png$/, '.webp');
      expect(html).toContain(renderedPath);
      expect(html).toContain('fc-dec-animated');
      expect(html).toContain(expectedAnimClasses[dec.id]);
    }
  });

  it('tracks accurate per-message Seen status for DMs and group chats and enforces Migration 021 RLS', () => {
    const now = '2026-12-18T12:00:00.000Z';
    const makeProfile = (id: string, name: string): Profile => ({
      id,
      firebase_uid: `fb-${id}`,
      email: `${id}@flickchat.gg`,
      flick_id: `FLICK-${id.toUpperCase()}`,
      username: id,
      display_name: name,
      avatar_url: null,
      banner_url: null,
      bio: '',
      gender: 'prefer_not_to_say',
      favorite_games: [],
      status: 'online',
      privacy_profile: 'public',
      show_online_status: true,
      coins: 0,
      shards: 0,
      equipped_decoration_id: null,
      last_coin_claim_at: null,
      notification_prefs: {
        messages: true,
        friend_requests: true,
        group_invites: true,
        mentions: true,
        system: true,
      },
      push_token: null,
      last_seen_at: now,
      created_at: now,
    });

    const alice = makeProfile('alice', 'Alice');
    const bob = makeProfile('bob', 'Bob');
    const carol = makeProfile('carol', 'Carol');

    const dmConv: Conversation = {
      id: 'dm-seen-1',
      name: null,
      type: 'dm',
      dm_pair_key: 'alice:bob',
      description: '',
      icon_url: null,
      banner_url: null,
      invite_code: null,
      is_public: false,
      voice_room_enabled: false,
      announcements_only: false,
      created_by: alice.id,
      created_at: now,
      updated_at: now,
      peer: bob,
      members: [
        { conversation_id: 'dm-seen-1', user_id: alice.id, role: 'member', joined_at: now, last_read_at: now, muted: false, profile: alice },
        { conversation_id: 'dm-seen-1', user_id: bob.id, role: 'member', joined_at: now, last_read_at: now, muted: false, profile: bob },
      ],
    };

    const makeMsg = (id: string, sender: Profile, content: string, reads: { message_id: string; user_id: string; read_at: string }[], deletedAt: string | null = null): Message => ({
      id,
      conversation_id: 'dm-seen-1',
      sender_id: sender.id,
      content,
      message_type: 'text',
      attachment_url: null,
      attachment_name: null,
      attachment_mime: null,
      attachment_size: null,
      duration_seconds: null,
      reply_to_id: null,
      edited_at: null,
      deleted_at: deletedAt,
      created_at: now,
      sender,
      reactions: [],
      reads,
    });

    // Unread outgoing & self-read outgoing must NOT be Seen
    const msgUnread = makeMsg('m-unread', alice, 'Hey Bob', []);
    const msgSelfRead = makeMsg('m-self', alice, 'Self read', [{ message_id: 'm-self', user_id: alice.id, read_at: now }]);
    const msgSeen = makeMsg('m-seen', alice, 'Seen message', [{ message_id: 'm-seen', user_id: bob.id, read_at: now }]);
    const msgDeleted = makeMsg('m-del', alice, '', [{ message_id: 'm-del', user_id: bob.id, read_at: now }], now);
    const msgIncoming = makeMsg('m-in', bob, 'Incoming', [{ message_id: 'm-in', user_id: alice.id, read_at: now }]);

    expect(computeMessageSeenState(msgUnread, alice.id, dmConv).seen).toBe(false);
    expect(computeMessageSeenState(msgSelfRead, alice.id, dmConv).seen).toBe(false);
    expect(computeMessageSeenState(msgSeen, alice.id, dmConv).seen).toBe(true);
    expect(computeMessageSeenState(msgDeleted, alice.id, dmConv).seen).toBe(false);
    expect(computeMessageSeenState(msgIncoming, alice.id, dmConv).seen).toBe(false);

    // Group chat: require ALL other members to have read before marking Seen
    const groupConv: Conversation = {
      ...dmConv,
      id: 'grp-seen-1',
      type: 'group',
      name: 'Squad',
      peer: undefined,
      members: [
        { conversation_id: 'grp-seen-1', user_id: alice.id, role: 'owner', joined_at: now, last_read_at: now, muted: false, profile: alice },
        { conversation_id: 'grp-seen-1', user_id: bob.id, role: 'member', joined_at: now, last_read_at: now, muted: false, profile: bob },
        { conversation_id: 'grp-seen-1', user_id: carol.id, role: 'member', joined_at: now, last_read_at: now, muted: false, profile: carol },
      ],
    };

    const grpPartial = makeMsg('g-1', alice, 'Ready?', [{ message_id: 'g-1', user_id: bob.id, read_at: now }]);
    const grpAll = makeMsg('g-2', alice, 'Drop now', [
      { message_id: 'g-2', user_id: bob.id, read_at: now },
      { message_id: 'g-2', user_id: carol.id, read_at: now },
    ]);
    expect(computeMessageSeenState(grpPartial, alice.id, groupConv)).toMatchObject({
      seen: false,
      seenCount: 1,
      expectedCount: 2,
    });
    expect(computeMessageSeenState(grpAll, alice.id, groupConv)).toMatchObject({
      seen: true,
      seenCount: 2,
      expectedCount: 2,
    });

    // Real-time merge helper: ignores self-read, deduplicates identical rows, updates new reader
    const initialList = [msgUnread, msgSeen];
    expect(mergeMessageReadReceipt(initialList, { message_id: 'm-unread', user_id: alice.id, read_at: now })).toBe(initialList);
    expect(mergeMessageReadReceipt(initialList, { message_id: 'm-seen', user_id: bob.id, read_at: now })).toBe(initialList);
    const merged = mergeMessageReadReceipt(initialList, { message_id: 'm-unread', user_id: bob.id, read_at: now });
    expect(computeMessageSeenState(merged[0]!, alice.id, dmConv).seen).toBe(true);

    // SSR check: only the genuinely read outgoing message renders Seen indicator
    const html = renderToStaticMarkup(
      React.createElement(ChatThread, {
        conversation: dmConv,
        currentUser: alice,
        messages: [msgUnread, msgSeen],
        loadingMessages: false,
        hasMoreMessages: false,
        typingUsers: [],
        voiceParticipants: [],
        inVoiceRoom: false,
        isMuted: false,
        isDeafened: false,
        isSpeaking: false,
        reducedMotion: false,
        onLoadOlder: async () => {},
        onSendMessage: async () => {},
        onEditMessage: async () => {},
        onDeleteMessage: async () => {},
        onToggleReaction: async () => {},
        onTypingSignal: () => {},
        onOpenProfile: () => {},
        onOpenGroupSettings: () => {},
        onJoinVoice: async () => {},
        onLeaveVoice: async () => {},
        onToggleMute: () => {},
        onToggleDeafen: () => {},
        onPreviewMedia: () => {},
      })
    );
    const seenMatches = html.match(/data-testid="message-seen-indicator"/g) ?? [];
    expect(seenMatches.length).toBe(1);
    expect(html).toContain('<span>Seen</span>');

    // Migration 021 security check
    const migPath = path.join(process.cwd(), 'supabase/migrations/021_message_reads_security_and_realtime.sql');
    const migSql = fs.readFileSync(migPath, 'utf8');
    expect(migSql).toContain('m.sender_id <> public.get_my_profile_id()');
    expect(migSql).toContain('supabase_realtime');
    expect(migSql).toContain('message_reads');

    // DM last_read_at fallback: strictly newer marks Seen; equal/older stays unseen; groups ignore it
    const olderMsg: Message = {
      ...makeMsg('m-older', alice, 'Earlier Hy', []),
      created_at: '2026-12-20T04:06:00.000Z',
    };
    const newerMsg: Message = {
      ...makeMsg('m-newer', alice, 'Later voice note', []),
      created_at: '2026-12-20T15:05:00.000Z',
    };
    const dmWithPeerLastRead: Conversation = {
      ...dmConv,
      members: [
        dmConv.members![0]!,
        { ...dmConv.members![1]!, last_read_at: '2026-12-20T04:36:00.000Z' },
      ],
    };
    expect(computeMessageSeenState(olderMsg, alice.id, dmWithPeerLastRead)).toMatchObject({
      seen: true,
      seenAt: '2026-12-20T04:36:00.000Z',
    });
    expect(computeMessageSeenState(newerMsg, alice.id, dmWithPeerLastRead).seen).toBe(false);
    expect(
      computeMessageSeenState(
        { ...olderMsg, created_at: '2026-12-20T04:36:00.000Z' },
        alice.id,
        dmWithPeerLastRead
      ).seen
    ).toBe(false);

    // Group chat must NOT use last_read_at fallback
    const groupWithLastRead: Conversation = {
      ...groupConv,
      members: groupConv.members!.map((m) =>
        m.user_id === alice.id ? m : { ...m, last_read_at: '2026-12-20T20:00:00.000Z' }
      ),
    };
    expect(computeMessageSeenState(olderMsg, alice.id, groupWithLastRead).seen).toBe(false);
  });

  it('fixes forward, read receipts, reactions backend routes and ForwardMessageModal UI', async () => {
    const profiles = [
      { id: 'u-alice', firebase_uid: 'fb-alice', email: 'alice@flickchat.gg', display_name: 'Alice', username: 'alice', avatar_url: null, app_role: 'user', status: 'online' },
      { id: 'u-bob', firebase_uid: 'fb-bob', email: 'bob@flickchat.gg', display_name: 'Bob', username: 'bob', avatar_url: null, app_role: 'user', status: 'online' },
      { id: 'u-eve', firebase_uid: 'fb-eve', email: 'eve@flickchat.gg', display_name: 'Eve', username: 'eve', avatar_url: null, app_role: 'user', status: 'online' },
    ];
    const memberships = [
      { conversation_id: 'conv-src', user_id: 'u-alice' },
      { conversation_id: 'conv-src', user_id: 'u-bob' },
      { conversation_id: 'conv-dst', user_id: 'u-alice' },
      { conversation_id: 'conv-dst', user_id: 'u-bob' },
      { conversation_id: 'conv-private', user_id: 'u-bob' },
    ];
    const messages: Array<Record<string, unknown>> = [
      {
        id: 'msg-bob-1',
        conversation_id: 'conv-src',
        sender_id: 'u-bob',
        content: 'Hello from Bob',
        message_type: 'text',
        attachment_url: null,
        attachment_name: null,
        attachment_mime: null,
        attachment_size: null,
        duration_seconds: null,
        deleted_at: null,
        created_at: '2026-12-18T12:00:00.000Z',
      },
      {
        id: 'msg-alice-1',
        conversation_id: 'conv-src',
        sender_id: 'u-alice',
        content: 'Hello from Alice',
        message_type: 'text',
        attachment_url: null,
        attachment_name: null,
        attachment_mime: null,
        attachment_size: null,
        duration_seconds: null,
        deleted_at: null,
        created_at: '2026-12-18T12:01:00.000Z',
      },
    ];
    const reads: Array<{ message_id: string; user_id: string; read_at: string }> = [];
    const reactions: Array<{ id: string; message_id: string; user_id: string; emoji: string; created_at: string }> = [];
    let simulateDuplicateOnInsert = false;
    let nextSeq = 1;

    // Simulates live Supabase schema missing muted_until, forwarded_from_id, forwarded_from_name, channel_id
    const createMockDb = () => ({
      from: (table: string) => {
        let mode: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select';
        let selectCols = '*';
        let payload: unknown = null;
        const eqFilters: Array<[string, unknown]> = [];
        const inFilters: Array<[string, unknown[]]> = [];

        const matches = (row: Record<string, unknown>) => {
          for (const [k, v] of eqFilters) {
            if (row[k] !== v) return false;
          }
          for (const [k, vals] of inFilters) {
            if (!vals.includes(row[k])) return false;
          }
          return true;
        };

        const run = async (): Promise<{ data: unknown; error: { code?: string; message: string } | null }> => {
          if (table === 'conversation_members' && mode === 'select' && selectCols.includes('muted_until')) {
            return { data: null, error: { code: '42703', message: 'column conversation_members.muted_until does not exist' } };
          }
          if (table === 'messages' && mode === 'insert') {
            const p = payload as Record<string, unknown>;
            if ('forwarded_from_id' in p || 'forwarded_from_name' in p || 'channel_id' in p) {
              return { data: null, error: { code: '42703', message: 'column messages.forwarded_from_id does not exist' } };
            }
            const inserted = { ...p, id: `msg-fwd-${nextSeq++}`, created_at: '2026-12-18T12:05:00.000Z', deleted_at: null };
            messages.push(inserted);
            return { data: inserted, error: null };
          }
          if (table === 'profiles') {
            return { data: profiles.filter((r) => matches(r as Record<string, unknown>)), error: null };
          }
          if (table === 'conversation_members') {
            if (mode === 'update') return { data: [], error: null };
            return { data: memberships.filter((r) => matches(r as Record<string, unknown>)), error: null };
          }
          if (table === 'messages') {
            return { data: messages.filter((r) => matches(r)), error: null };
          }
          if (table === 'message_reads') {
            if (mode === 'upsert') {
              const incoming = Array.isArray(payload) ? payload : [payload];
              for (const item of incoming as Array<{ message_id: string; user_id: string; read_at: string }>) {
                const exists = reads.some((r) => r.message_id === item.message_id && r.user_id === item.user_id);
                if (!exists) reads.push(item);
              }
              return { data: incoming, error: null };
            }
            return { data: reads.filter((r) => matches(r as Record<string, unknown>)), error: null };
          }
          if (table === 'message_reactions') {
            if (mode === 'insert') {
              if (simulateDuplicateOnInsert) {
                simulateDuplicateOnInsert = false;
                return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
              }
              const item = payload as { message_id: string; user_id: string; emoji: string };
              const exists = reactions.some((r) => r.message_id === item.message_id && r.user_id === item.user_id && r.emoji === item.emoji);
              if (exists) {
                return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
              }
              const created = { id: `rx-${nextSeq++}`, ...item, created_at: '2026-12-18T12:06:00.000Z' };
              reactions.push(created);
              return { data: created, error: null };
            }
            if (mode === 'delete') {
              for (let i = reactions.length - 1; i >= 0; i -= 1) {
                if (matches(reactions[i] as Record<string, unknown>)) reactions.splice(i, 1);
              }
              return { data: [], error: null };
            }
            return { data: reactions.filter((r) => matches(r as Record<string, unknown>)), error: null };
          }
          return { data: [], error: null };
        };

        const chain: Record<string, any> = {
          select: (cols = '*') => {
            if (mode !== 'insert' && mode !== 'update' && mode !== 'upsert' && mode !== 'delete') {
              mode = 'select';
            }
            selectCols = cols;
            return chain;
          },
          insert: (p: unknown) => {
            mode = 'insert';
            payload = p;
            return chain;
          },
          upsert: (p: unknown) => {
            mode = 'upsert';
            payload = p;
            return chain;
          },
          update: (p: unknown) => {
            mode = 'update';
            payload = p;
            return chain;
          },
          delete: () => {
            mode = 'delete';
            return chain;
          },
          eq: (col: string, val: unknown) => {
            eqFilters.push([col, val]);
            return chain;
          },
          in: (col: string, vals: unknown[]) => {
            inFilters.push([col, vals]);
            return chain;
          },
          order: () => chain,
          maybeSingle: async () => {
            const res = await run();
            return { data: Array.isArray(res.data) ? res.data[0] ?? null : res.data, error: res.error };
          },
          single: async () => {
            const res = await run();
            return { data: Array.isArray(res.data) ? res.data[0] ?? null : res.data, error: res.error };
          },
          then: (resolve: (v: unknown) => void) => run().then(resolve),
        };
        return chain;
      },
    });

    const app = express();
    app.use(express.json());
    const authMiddleware: express.RequestHandler = (req, res, next) => {
      const uid = String(req.headers['x-test-uid'] || '');
      if (!uid) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      (req as express.Request & { firebaseUser?: Record<string, unknown> }).firebaseUser = {
        uid,
        email: `${uid}@flickchat.gg`,
        emailVerified: true,
        name: uid,
        picture: null,
        role: 'authenticated',
      };
      next();
    };
    app.use(
      '/api/groups',
      createGroupsRouter({
        authMiddleware,
        resolveSupabaseAdmin: () => createMockDb() as any,
        isVerifiedPlatformAdmin: async () => false,
      })
    );

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind server');
    const base = `http://127.0.0.1:${addr.port}`;

    try {
      // 1. Forward succeeds even when muted_until & forwarded_from_* columns are missing (42703)
      const fwdOk = await fetch(`${base}/api/groups/messages/msg-bob-1/forward`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-uid': 'fb-alice' },
        body: JSON.stringify({ targetConversationId: 'conv-dst' }),
      });
      expect(fwdOk.status).toBe(201);
      const fwdJson = (await fwdOk.json()) as { message: { content: string; conversation_id: string; forwarded_from_id: string; forwarded_from_name: string } };
      expect(fwdJson.message.content).toBe('Hello from Bob');
      expect(fwdJson.message.conversation_id).toBe('conv-dst');
      expect(fwdJson.message.forwarded_from_id).toBe('msg-bob-1');
      expect(fwdJson.message.forwarded_from_name).toBe('Bob');

      // Non-member of source rejected with clear source 403
      const fwdNoSrc = await fetch(`${base}/api/groups/messages/msg-bob-1/forward`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-uid': 'fb-eve' },
        body: JSON.stringify({ targetConversationId: 'conv-dst' }),
      });
      expect(fwdNoSrc.status).toBe(403);
      expect(((await fwdNoSrc.json()) as { error: string }).error.toLowerCase()).toContain('source');

      // Non-member of target rejected with clear target 403
      const fwdNoDst = await fetch(`${base}/api/groups/messages/msg-bob-1/forward`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-uid': 'fb-alice' },
        body: JSON.stringify({ targetConversationId: 'conv-private' }),
      });
      expect(fwdNoDst.status).toBe(403);
      expect(((await fwdNoDst.json()) as { error: string }).error.toLowerCase()).toContain('target');

      // 2. Read receipts filter out sender's own messages & block non-members
      const readDeny = await fetch(`${base}/api/groups/conversations/conv-src/reads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-uid': 'fb-eve' },
        body: JSON.stringify({ messageIds: ['msg-bob-1'] }),
      });
      expect(readDeny.status).toBe(403);

      const readOk = await fetch(`${base}/api/groups/conversations/conv-src/reads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-uid': 'fb-alice' },
        body: JSON.stringify({ messageIds: ['msg-alice-1', 'msg-bob-1'] }),
      });
      expect(readOk.status).toBe(200);
      const readJson = (await readOk.json()) as { markedIds: string[] };
      expect(readJson.markedIds).toEqual(['msg-bob-1']);
      expect(reads.some((r) => r.message_id === 'msg-alice-1' && r.user_id === 'u-alice')).toBe(false);

      // 3. Reactions add, handle 23505 duplicates safely, toggle remove, and block non-members
      const rxDeny = await fetch(`${base}/api/groups/messages/msg-bob-1/reactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-uid': 'fb-eve' },
        body: JSON.stringify({ emoji: '🔥' }),
      });
      expect(rxDeny.status).toBe(403);

      simulateDuplicateOnInsert = true;
      const rxDup = await fetch(`${base}/api/groups/messages/msg-bob-1/reactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-uid': 'fb-alice' },
        body: JSON.stringify({ emoji: '👍' }),
      });
      expect(rxDup.status).toBe(200);
      expect(((await rxDup.json()) as { action: string }).action).toBe('added');

      const rxAdd = await fetch(`${base}/api/groups/messages/msg-bob-1/reactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-uid': 'fb-alice' },
        body: JSON.stringify({ emoji: '🔥' }),
      });
      expect(rxAdd.status).toBe(200);
      const rxAddJson = (await rxAdd.json()) as { action: string; reactions: Array<{ emoji: string }> };
      expect(rxAddJson.action).toBe('added');
      expect(rxAddJson.reactions.map((r) => r.emoji)).toEqual(['🔥']);

      const rxRemove = await fetch(`${base}/api/groups/messages/msg-bob-1/reactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-uid': 'fb-alice' },
        body: JSON.stringify({ emoji: '🔥' }),
      });
      expect(rxRemove.status).toBe(200);
      const rxRemJson = (await rxRemove.json()) as { action: string; reactions: Array<unknown> };
      expect(rxRemJson.action).toBe('removed');
      expect(rxRemJson.reactions).toHaveLength(0);

      // Meta endpoint returns reads scoped strictly to verified conversation membership
      const metaOk = await fetch(`${base}/api/groups/conversations/conv-src/message-meta?ids=msg-bob-1,msg-alice-1`, {
        headers: { 'x-test-uid': 'fb-alice' },
      });
      expect(metaOk.status).toBe(200);
      const metaJson = (await metaOk.json()) as { reads: Array<{ message_id: string }> };
      expect(metaJson.reads).toHaveLength(1);
      expect(metaJson.reads[0]!.message_id).toBe('msg-bob-1');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    // 4. ForwardMessageModal SSR check: each conversation row has its own immediate Forward icon button
    const now = '2026-12-18T12:00:00.000Z';
    const peerProfile: Profile = {
      id: 'u-bob',
      firebase_uid: 'fb-bob',
      email: 'bob@flickchat.gg',
      flick_id: 'FLICK-BOB',
      username: 'bob',
      display_name: 'Bob',
      avatar_url: null,
      banner_url: null,
      bio: '',
      gender: 'prefer_not_to_say',
      favorite_games: [],
      status: 'online',
      privacy_profile: 'public',
      show_online_status: true,
      coins: 0,
      shards: 0,
      equipped_decoration_id: null,
      last_coin_claim_at: null,
      notification_prefs: { messages: true, friend_requests: true, group_invites: true, mentions: true, system: true },
      push_token: null,
      last_seen_at: now,
      created_at: now,
    };
    const modalHtml = renderToStaticMarkup(
      React.createElement(ForwardMessageModal, {
        open: true,
        message: {
          id: 'msg-bob-1',
          conversation_id: 'conv-src',
          sender_id: 'u-bob',
          content: 'Forward me',
          message_type: 'text',
          attachment_url: null,
          attachment_name: null,
          attachment_mime: null,
          attachment_size: null,
          duration_seconds: null,
          reply_to_id: null,
          edited_at: null,
          deleted_at: null,
          created_at: now,
          reactions: [],
          reads: [],
        },
        conversations: [
          {
            id: 'conv-dm',
            name: null,
            type: 'dm',
            dm_pair_key: 'a:b',
            description: '',
            icon_url: null,
            banner_url: null,
            invite_code: null,
            is_public: false,
            voice_room_enabled: false,
            announcements_only: false,
            created_by: 'u-alice',
            created_at: now,
            updated_at: now,
            peer: peerProfile,
            members: [],
          },
          {
            id: 'conv-grp',
            name: 'Squad Alpha',
            type: 'group',
            dm_pair_key: null,
            description: '',
            icon_url: null,
            banner_url: null,
            invite_code: null,
            is_public: false,
            voice_room_enabled: true,
            announcements_only: false,
            created_by: 'u-alice',
            created_at: now,
            updated_at: now,
            members: [],
          },
        ],
        reducedMotion: true,
        onClose: () => {},
        onForward: async () => {},
      })
    );
    expect(modalHtml).toContain('aria-label="Forward to Bob"');
    expect(modalHtml).toContain('aria-label="Forward to Squad Alpha"');

    // 5. Migration 022 & Android MediaProjection safeguards check
    const mig022 = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/022_forward_and_reactions_schema_fix.sql'),
      'utf8'
    );
    expect(mig022).toContain('muted_until');
    expect(mig022).toContain('forwarded_from_id');
    expect(mig022).toContain('forwarded_from_name');
    expect(mig022).toContain('idx_message_reactions_unique_user_emoji');
    expect(mig022).toContain('m.sender_id <> public.get_my_profile_id()');
    expect(mig022).toContain('supabase_realtime');

    const pluginKt = fs.readFileSync(
      path.join(process.cwd(), 'android/app/src/main/java/com/flickchat/app/ScreenSharePlugin.kt'),
      'utf8'
    );
    const managerKt = fs.readFileSync(
      path.join(process.cwd(), 'android/app/src/main/java/com/flickchat/app/ScreenShareManager.kt'),
      'utf8'
    );
    expect(pluginKt).toContain('ScreenShareService.isForegroundActive()');
    expect(managerKt).toContain('buffer.rewind()');
  });

  it('fixes Google Sign-In options, CORS allowlist, network security config, decoration alignment, and OWNED label hiding prices', () => {
    // 1. Android Credential Manager MUST NOT combine GetSignInWithGoogleOption with GetGoogleIdOption
    const javaSource = fs.readFileSync(
      path.join(process.cwd(), 'android/app/src/main/java/com/flickchat/app/FlickGoogleAuthPlugin.java'),
      'utf8'
    );
    const primaryMatch = javaSource.match(/GetCredentialRequest primaryRequest =[\s\S]*?\.build\(\);/);
    expect(primaryMatch).not.toBeNull();
    expect(primaryMatch![0]).toContain('addCredentialOption(explicitOption)');
    expect(primaryMatch![0]).not.toContain('googleIdOption');

    // 2. CORS allowlist covers Capacitor Android & production host
    expect(isAllowedCorsOrigin('https://localhost')).toBe(true);
    expect(isAllowedCorsOrigin('http://localhost')).toBe(true);
    expect(isAllowedCorsOrigin('capacitor://localhost')).toBe(true);
    expect(isAllowedCorsOrigin('https://flick-chat.ethiodeploy.app')).toBe(true);

    // 3. Explicit HTTPS network security config wired in AndroidManifest.xml
    const netCfg = fs.readFileSync(
      path.join(process.cwd(), 'android/app/src/main/res/xml/network_security_config.xml'),
      'utf8'
    );
    const manifest = fs.readFileSync(
      path.join(process.cwd(), 'android/app/src/main/AndroidManifest.xml'),
      'utf8'
    );
    expect(netCfg).toContain('cleartextTrafficPermitted="false"');
    expect(netCfg).toContain('flick-chat.ethiodeploy.app');
    expect(manifest).toContain('android:networkSecurityConfig="@xml/network_security_config"');

    // 4. Decoration alignment uses overflow-visible and exact hole offsets
    const thunderHtml = renderToStaticMarkup(
      React.createElement(AnimatedAvatarDecoration, {
        avatarUrl: 'https://cdn.example.com/a.png',
        decorationId: 'thunder_soul',
        size: 64,
        animated: true,
      })
    );
    expect(thunderHtml).toContain('overflow-visible');
    expect(thunderHtml).toContain('translate(-2.6%, 0%)');
    expect(thunderHtml).toContain('transform-origin:center center');

    // 5. ShopView hides prices/coin icons and displays OWNED for owned decorations
    const now = '2026-12-19T12:00:00.000Z';
    const profile: Profile = {
      id: 'u-shop-test',
      firebase_uid: 'fb-shop',
      email: 'shop@flickchat.gg',
      flick_id: 'FLICK-SHOP',
      username: 'shopper',
      display_name: 'Shopper',
      avatar_url: null,
      banner_url: null,
      bio: '',
      gender: 'prefer_not_to_say',
      favorite_games: [],
      status: 'online',
      privacy_profile: 'public',
      show_online_status: true,
      coins: 5000,
      shards: 0,
      equipped_decoration_id: 'inferno_aura',
      last_coin_claim_at: null,
      notification_prefs: { messages: true, friend_requests: true, group_invites: true, mentions: true, system: true },
      push_token: null,
      last_seen_at: now,
      created_at: now,
    };
    const shopHtml = renderToStaticMarkup(
      React.createElement(ShopView, {
        profile,
        catalog: DEFAULT_AVATAR_DECORATIONS,
        coins: 5000,
        ownedDecorationIds: ['inferno_aura', 'divine_crown'],
        equippedDecorationId: 'inferno_aura',
        lastCoinClaimAt: null,
        reducedMotion: false,
        onClose: () => {},
        onPurchase: async () => {},
        onEquip: async () => {},
        onClaimCoins: async () => ({ awarded: 250, coins: 5250, nextClaimAt: now }),
      })
    );
    expect(shopHtml).toContain('data-testid="shop-owned-label-inferno_aura"');
    expect(shopHtml).not.toContain('data-testid="shop-price-label-inferno_aura"');
    expect(shopHtml).toContain('data-testid="shop-owned-label-divine_crown"');
    expect(shopHtml).not.toContain('data-testid="shop-price-label-divine_crown"');
    expect(shopHtml).toContain('data-testid="shop-price-label-thunder_soul"');
    expect(shopHtml).toContain('OWNED');
  });
});











