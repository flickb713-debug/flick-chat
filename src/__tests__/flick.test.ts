import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createApiRouter, verifyFirebaseIdToken } from '../../server';
import { BottomNav } from '../components/BottomNav';
import { BrandLogo } from '../components/BrandLogo';
import { ProfileView } from '../components/ProfileView';
import { createClient } from '@supabase/supabase-js';
import {
  inspectFirebaseIdTokenClaims,
  isConfiguredSupabaseClient,
  isFirebaseIdTokenValid,
  logSafeFirebaseTokenDiagnostics,
} from '../lib/supabase';
import {
  buildSupabaseAuthDiagnosticError,
  createGroupChat,
  ensureAuthenticatedFirebaseProfile,
  extractApiErrorMessage,
  formatFirebaseAuthError,
  StorageUploadError,
  uploadPublicAsset,
} from '../services/flickApi';
import {
  formatBytes,
  formatDuration,
  generateCollisionResistantSuffix,
  isSafeMediaUrl,
  isValidEmail,
  isValidFlickId,
  normalizeFlickId,
  resolveSafeImageContentType,
  validateAttachmentFile,
  validatePasswordStrength,
} from '../lib/validation';
import type { Profile } from '../types/flick';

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

  it('renders clean Profile overview with centered BrandLogo, Friends Navigation Box, and conditional Bio', () => {
    const noopAsync = async () => {};

    const emptyBioHtml = renderToStaticMarkup(
      React.createElement(ProfileView, {
        profile: { ...baseProfile, bio: '   ' },
        friendsCount: 4,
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

    // Centered BrandLogo, Display Name, Username handle, and Edit Profile button
    expect(emptyBioHtml).toContain('fcMonoGrad');
    expect(emptyBioHtml).toContain('VortexLead');
    expect(emptyBioHtml).toContain('@FLICK-ACE99');
    expect(emptyBioHtml).toContain('aria-label="Edit Profile"');

    // Friends Navigation Box with all 4 items in exact order
    const navBoxStart = emptyBioHtml.indexOf('aria-label="Friends Navigation"');
    expect(navBoxStart).toBeGreaterThan(-1);
    const navBoxHtml = emptyBioHtml.slice(navBoxStart);

    const friendsIdx = navBoxHtml.indexOf('>Friends<');
    const requestsIdx = navBoxHtml.indexOf('>Friend Requests<');
    const addFriendsIdx = navBoxHtml.indexOf('>Add Friends<');
    const findFriendsIdx = navBoxHtml.indexOf('>Find Friends<');
    expect(friendsIdx).toBeGreaterThan(-1);
    expect(requestsIdx).toBeGreaterThan(friendsIdx);
    expect(addFriendsIdx).toBeGreaterThan(requestsIdx);
    expect(findFriendsIdx).toBeGreaterThan(addFriendsIdx);

    // Removed legacy sections must NOT appear inside the Friends Navigation Box or Profile Overview
    expect(navBoxHtml).not.toContain('Settings');
    expect(emptyBioHtml).not.toContain('Coins');
    expect(emptyBioHtml).not.toContain('Quest');
    expect(emptyBioHtml).not.toContain('Shop');
    expect(emptyBioHtml).not.toContain('Shards');
    expect(emptyBioHtml).not.toContain('Member Since');
    expect(emptyBioHtml).not.toContain('Connections');
    expect(emptyBioHtml).not.toContain('Account Settings');
    expect(emptyBioHtml).not.toContain('Privacy &amp; Blocked');
    expect(emptyBioHtml).not.toContain('Appearance &amp; Motion');
    expect(emptyBioHtml).not.toContain('Security &amp; Account');
    expect(emptyBioHtml).not.toContain('Log Out');
    expect(emptyBioHtml).not.toContain('No bio set');

    const withBioHtml = renderToStaticMarkup(
      React.createElement(ProfileView, {
        profile: { ...baseProfile, bio: 'Competitive FPS IGL & scrim organizer.' },
        friendsCount: 4,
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

    expect(withBioHtml).toContain('Competitive FPS IGL &amp; scrim organizer.');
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
