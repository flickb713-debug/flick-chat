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
import { resolveApiUrl } from '../lib/apiConfig';
import {
  getStartupConfigDiagnostics,
  logSafeStartupConfigDiagnostics,
} from '../lib/configDiagnostics';
import { AuthGate } from '../components/AuthGate';
import { BottomNav } from '../components/BottomNav';
import { BrandLogo } from '../components/BrandLogo';
import { ChatThread } from '../components/ChatThread';
import { GroupSettingsModal } from '../components/GroupSettingsModal';
import { HomeWorkspace } from '../components/HomeWorkspace';
import { ForwardMessageModal } from '../components/Modals';
import { ProfileView } from '../components/ProfileView';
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
  isValidEmail,
  isValidFlickId,
  isValidUsername,
  normalizeFlickId,
  resolveSafeImageContentType,
  sanitizeUsernameInput,
  validateAttachmentFile,
  validatePasswordStrength,
  validateUsername,
} from '../lib/validation';
import type { Conversation, Friendship, GroupChannel, Message, Profile } from '../types/flick';

describe('FLICK CHAT validation & security checks', () => {
  it('normalizes and validates FLICK IDs', () => {
    expect(normalizeFlickId('  flick-k9x4  ')).toBe('FLICK-K9X4');
    expect(isValidFlickId('FLICK-K9X4')).toBe(true);
    expect(isValidFlickId('flick-ab1234')).toBe(true);
    expect(isValidFlickId('INVALID-123')).toBe(false);
    expect(isValidFlickId('FLICK-12')).toBe(false);
    expect(isValidFlickId('FLICK-A1<script>')).toBe(false);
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

    const logoIdx = headerHtml.indexOf('FLICK');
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
    expect(navBoxHtml).toContain('Friend Requests');
    expect(navBoxHtml).toContain('Add Friends');
    expect(navBoxHtml).toContain('Find Friends');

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
    expect(takenRes.suggestions).toHaveLength(3);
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
    expect(fallbackRes.suggestions).toHaveLength(3);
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
      expect(takenJson.suggestions).toHaveLength(3);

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
      expect(dupJson.suggestions).toHaveLength(3);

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

  it('orders Create Account fields cleanly and keeps Google Sign-In without FLICK-ID', () => {
    const authGateSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/AuthGate.tsx'), 'utf8');
    const nameIdx = authGateSrc.indexOf('id="signup-name"');
    const usernameIdx = authGateSrc.indexOf('id="signup-username"');
    const emailIdx = authGateSrc.indexOf('id="signup-email"');
    const pwIdx = authGateSrc.indexOf('id="signup-pw"');
    const cpwIdx = authGateSrc.indexOf('id="signup-cpw"');
    const submitIdx = authGateSrc.indexOf('CREATE ACCOUNT');

    expect(nameIdx).toBeGreaterThan(-1);
    expect(usernameIdx).toBeGreaterThan(nameIdx);
    expect(emailIdx).toBeGreaterThan(usernameIdx);
    expect(pwIdx).toBeGreaterThan(emailIdx);
    expect(cpwIdx).toBeGreaterThan(pwIdx);
    expect(submitIdx).toBeGreaterThan(cpwIdx);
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
    expect(renderedLogin).not.toContain('FLICK-ID');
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
