import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FirebaseError } from 'firebase/app';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fetchSignInMethodsForEmail: vi.fn(),
  signInWithEmailAndPassword: vi.fn(),
  createUserWithEmailAndPassword: vi.fn(),
  signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn(),
  signInWithCredential: vi.fn(),
  linkWithCredential: vi.fn(),
  getRedirectResult: vi.fn(),
  getAdditionalUserInfo: vi.fn(),
  credential: vi.fn((token: string) => ({ providerId: 'google.com', idToken: token })),
  credentialFromError: vi.fn(),
  updateProfile: vi.fn(),
  deleteUser: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
  signOut: vi.fn(),
  isNativeAndroid: vi.fn(() => false),
  nativeGoogleSignIn: vi.fn(),
  nativeGoogleSignOut: vi.fn(),
  apiFetchWithRetry: vi.fn(),
  initializeSupabaseFromRuntime: vi.fn(async () => true),
}));

vi.mock('firebase/auth', () => {
  class MockGoogleAuthProvider {
    static credential = mocks.credential;
    static credentialFromError = mocks.credentialFromError;
    setCustomParameters() {}
  }
  return {
    getAuth: vi.fn(() => ({ currentUser: null })),
    setPersistence: vi.fn(async () => {}),
    browserLocalPersistence: {},
    GoogleAuthProvider: MockGoogleAuthProvider,
    fetchSignInMethodsForEmail: mocks.fetchSignInMethodsForEmail,
    signInWithEmailAndPassword: mocks.signInWithEmailAndPassword,
    createUserWithEmailAndPassword: mocks.createUserWithEmailAndPassword,
    signInWithPopup: mocks.signInWithPopup,
    signInWithRedirect: mocks.signInWithRedirect,
    signInWithCredential: mocks.signInWithCredential,
    linkWithCredential: mocks.linkWithCredential,
    getRedirectResult: mocks.getRedirectResult,
    getAdditionalUserInfo: mocks.getAdditionalUserInfo,
    updateProfile: mocks.updateProfile,
    updatePassword: vi.fn(),
    deleteUser: mocks.deleteUser,
    sendPasswordResetEmail: mocks.sendPasswordResetEmail,
    signOut: mocks.signOut,
  };
});

vi.mock('../lib/firebase', () => ({
  firebaseAuth: { currentUser: null },
  googleAuthProvider: { providerId: 'google.com' },
  isFirebaseConfigured: true,
  firebaseConfig: {
    apiKey: 'mock-api-key',
    authDomain: 'flick-chat-ec260.firebaseapp.com',
    projectId: 'flick-chat-ec260',
    storageBucket: 'flick-chat-ec260.firebasestorage.app',
    messagingSenderId: '000000000000',
    appId: '1:000000000000:web:mock',
  },
}));

vi.mock('../lib/capacitorBridge', async () => {
  const actual = await vi.importActual<typeof import('../lib/capacitorBridge')>(
    '../lib/capacitorBridge'
  );
  return {
    ...actual,
    isNativeAndroid: mocks.isNativeAndroid,
    nativeGoogleSignIn: mocks.nativeGoogleSignIn,
    nativeGoogleSignOut: mocks.nativeGoogleSignOut,
  };
});

vi.mock('../lib/apiConfig', async () => {
  const actual = await vi.importActual<typeof import('../lib/apiConfig')>('../lib/apiConfig');
  return {
    ...actual,
    apiFetchWithRetry: mocks.apiFetchWithRetry,
  };
});

vi.mock('../lib/supabase', async () => {
  const actual = await vi.importActual<typeof import('../lib/supabase')>('../lib/supabase');
  return {
    ...actual,
    isSupabaseConfigured: true,
    initializeSupabaseFromRuntime: mocks.initializeSupabaseFromRuntime,
    getFreshFirebaseIdToken: vi.fn(async () => 'mock-firebase-id-token'),
    setSupabaseBridgeToken: vi.fn(),
    clearSupabaseBridgeToken: vi.fn(),
    getGoogleWebClientId: vi.fn(() => '41555563991-test.apps.googleusercontent.com'),
  };
});

import {
  AuthAccountConflictError,
  consumeGoogleRedirectResult,
  formatFirebaseAuthError,
  linkPendingGoogleCredentialWithPassword,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
} from '../services/flickApi';
import { AuthGate } from '../components/AuthGate';
import type { Profile } from '../types/flick';

const sampleProfile: Profile = {
  id: '00000000-0000-4000-8000-000000000111',
  firebase_uid: 'fb-uid-existing',
  email: 'player@gmail.com',
  flick_id: 'FLICK-1001',
  username: 'player_one',
  display_name: 'Player One',
  avatar_url: null,
  banner_url: null,
  bio: '',
  gender: 'prefer_not_to_say',
  favorite_games: [],
  status: 'online',
  privacy_profile: 'public',
  show_online_status: true,
  coins: 1000,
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
  last_seen_at: '2026-12-19T12:00:00.000Z',
  created_at: '2026-12-19T12:00:00.000Z',
};

function makeFirebaseUser(uid: string, email: string) {
  return {
    uid,
    email,
    displayName: 'Player One',
    photoURL: null,
    getIdToken: vi.fn(async () => 'mock-firebase-id-token'),
  };
}

function mockSessionOk(profile: Profile = sampleProfile) {
  mocks.apiFetchWithRetry.mockImplementation(async (url: string) => {
    if (String(url).startsWith('/api/auth/username-check')) {
      return new Response(
        JSON.stringify({ valid: true, available: true, normalized: 'new_player', reason: null, suggestions: [] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(
      JSON.stringify({
        profile,
        supabaseAccessToken: 'mock-supabase-jwt',
        expiresAt: Date.now() + 3600_000,
        linkedExisting: true,
        hasAuthenticatedRoleClaim: true,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  });
}

describe('Firebase Auth Account Conflict & Secure Linking', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isNativeAndroid.mockReturnValue(false);
    mockSessionOk();
  });

  it('signs into an existing Google account via native Android Credential Manager using GoogleAuthProvider.credential and signInWithCredential', async () => {
    mocks.isNativeAndroid.mockReturnValue(true);
    mocks.nativeGoogleSignIn.mockResolvedValueOnce({
      idToken: 'android-google-id-token',
      email: 'player@gmail.com',
      displayName: 'Player One',
    });
    const fbUser = makeFirebaseUser('fb-uid-existing', 'player@gmail.com');
    mocks.signInWithCredential.mockResolvedValueOnce({ user: fbUser });
    mocks.getAdditionalUserInfo.mockReturnValueOnce({ isNewUser: false });

    const res = await signInWithGoogle();

    expect(mocks.credential).toHaveBeenCalledWith('android-google-id-token');
    expect(mocks.signInWithCredential).toHaveBeenCalledTimes(1);
    expect(res.isNewUser).toBe(false);
    expect(res.profile?.id).toBe(sampleProfile.id);
    expect(mocks.apiFetchWithRetry).toHaveBeenCalledWith(
      '/api/auth/session',
      expect.anything(),
      expect.anything()
    );
  });

  it('registers a brand-new Google account cleanly with isNewUser=true', async () => {
    const newFbUser = makeFirebaseUser('fb-uid-new-google', 'newgoogle@gmail.com');
    mocks.signInWithPopup.mockResolvedValueOnce({ user: newFbUser });
    mocks.getAdditionalUserInfo.mockReturnValueOnce({ isNewUser: true });
    mockSessionOk({ ...sampleProfile, id: 'u-new-google', firebase_uid: 'fb-uid-new-google', email: 'newgoogle@gmail.com' });

    const res = await signInWithGoogle();

    expect(res.isNewUser).toBe(true);
    expect(res.profile?.firebase_uid).toBe('fb-uid-new-google');
  });

  it('logs into an existing email/password account with normalized email and correct password', async () => {
    const fbUser = makeFirebaseUser('fb-uid-existing', 'player@gmail.com');
    mocks.signInWithEmailAndPassword.mockResolvedValueOnce({ user: fbUser });

    const res = await signInWithEmail('  Player@Gmail.com  ', 'Secret123');

    expect(mocks.signInWithEmailAndPassword).toHaveBeenCalledWith(
      expect.anything(),
      'player@gmail.com',
      'Secret123'
    );
    expect(res.profile.id).toBe(sampleProfile.id);
  });

  it('detects Google-only email during password login instead of showing misleading invalid password error', async () => {
    mocks.signInWithEmailAndPassword.mockRejectedValueOnce(
      new FirebaseError('auth/invalid-credential', 'Invalid credential')
    );
    mocks.fetchSignInMethodsForEmail.mockResolvedValueOnce(['google.com']);

    await expect(signInWithEmail('player@gmail.com', 'WrongPass1')).rejects.toMatchObject({
      name: 'AuthAccountConflictError',
      kind: 'google_account_exists',
      email: 'player@gmail.com',
    });
  });

  it('preserves pending Google credential on auth/account-exists-with-different-credential and links it securely after password sign-in', async () => {
    const pendingCred = { providerId: 'google.com', idToken: 'link-token-123' } as any;
    const conflictErr = Object.assign(
      new FirebaseError('auth/account-exists-with-different-credential', 'Account exists'),
      { customData: { email: 'Player@Gmail.com' } }
    );
    mocks.signInWithPopup.mockRejectedValueOnce(conflictErr);
    mocks.credentialFromError.mockReturnValueOnce(pendingCred);
    mocks.fetchSignInMethodsForEmail.mockResolvedValueOnce(['password']);

    let caughtConflict: AuthAccountConflictError | null = null;
    try {
      await signInWithGoogle();
    } catch (err) {
      caughtConflict = err as AuthAccountConflictError;
    }

    expect(caughtConflict).toBeInstanceOf(AuthAccountConflictError);
    expect(caughtConflict?.kind).toBe('link_google_to_password');
    expect(caughtConflict?.email).toBe('player@gmail.com');
    expect(caughtConflict?.pendingCredential).toBe(pendingCred);

    const existingUser = makeFirebaseUser('fb-uid-existing', 'player@gmail.com');
    mocks.signInWithEmailAndPassword.mockResolvedValueOnce({ user: existingUser });
    mocks.linkWithCredential.mockResolvedValueOnce({ user: existingUser });

    const linked = await linkPendingGoogleCredentialWithPassword(
      caughtConflict!.email,
      'MyExistingPass1',
      caughtConflict!.pendingCredential!
    );

    expect(mocks.linkWithCredential).toHaveBeenCalledWith(existingUser, pendingCred);
    expect(linked.firebaseUser.uid).toBe('fb-uid-existing');
    expect(linked.profile.id).toBe(sampleProfile.id);
  });

  it('preserves pending Google credential on native Android auth/account-exists-with-different-credential', async () => {
    mocks.isNativeAndroid.mockReturnValue(true);
    mocks.nativeGoogleSignIn.mockResolvedValueOnce({
      idToken: 'android-link-token',
      email: 'Player@Gmail.com',
    });
    const conflictErr = Object.assign(
      new FirebaseError('auth/account-exists-with-different-credential', 'Account exists'),
      { customData: { email: 'Player@Gmail.com' } }
    );
    mocks.signInWithCredential.mockRejectedValueOnce(conflictErr);
    mocks.fetchSignInMethodsForEmail.mockResolvedValueOnce(['password']);

    await expect(signInWithGoogle()).rejects.toMatchObject({
      name: 'AuthAccountConflictError',
      kind: 'link_google_to_password',
      email: 'player@gmail.com',
      pendingCredential: { providerId: 'google.com', idToken: 'android-link-token' },
    });
  });

  it('blocks duplicate email registration cleanly both via provider pre-check and auth/email-already-in-use fallback', async () => {
    mocks.fetchSignInMethodsForEmail.mockResolvedValueOnce(['password']);
    await expect(
      signUpWithEmail({
        email: 'player@gmail.com',
        password: 'Password123',
        confirmPassword: 'Password123',
        displayName: 'Player One',
        username: 'new_player',
      })
    ).rejects.toMatchObject({
      name: 'AuthAccountConflictError',
      kind: 'email_account_exists',
    });
    expect(mocks.createUserWithEmailAndPassword).not.toHaveBeenCalled();

    // Enumeration-protected fallback (fetchSignInMethodsForEmail returns [])
    mocks.fetchSignInMethodsForEmail.mockResolvedValueOnce([]);
    mocks.createUserWithEmailAndPassword.mockRejectedValueOnce(
      new FirebaseError('auth/email-already-in-use', 'Email in use')
    );
    mocks.fetchSignInMethodsForEmail.mockResolvedValueOnce([]);

    await expect(
      signUpWithEmail({
        email: 'player@gmail.com',
        password: 'Password123',
        confirmPassword: 'Password123',
        displayName: 'Player One',
        username: 'new_player',
      })
    ).rejects.toMatchObject({
      name: 'AuthAccountConflictError',
      kind: 'email_account_exists',
    });
  });

  it('returns conflict instead of swallowing errors in consumeGoogleRedirectResult', async () => {
    const pendingCred = { providerId: 'google.com', idToken: 'redir-token' } as any;
    const conflictErr = Object.assign(
      new FirebaseError('auth/account-exists-with-different-credential', 'Account exists'),
      { customData: { email: 'player@gmail.com' } }
    );
    mocks.getRedirectResult.mockRejectedValueOnce(conflictErr);
    mocks.credentialFromError.mockReturnValueOnce(pendingCred);
    mocks.fetchSignInMethodsForEmail.mockResolvedValueOnce(['password']);

    const res = await consumeGoogleRedirectResult();

    expect(res?.user).toBeNull();
    expect(res?.conflict).toBeInstanceOf(AuthAccountConflictError);
    expect(res?.conflict?.pendingCredential).toBe(pendingCred);
  });

  it('renders accurate distinct messages for Firebase Auth error codes and inline linking UI in AuthGate', () => {
    expect(formatFirebaseAuthError(new FirebaseError('auth/wrong-password', 'x'))).toContain(
      'Incorrect password'
    );
    expect(formatFirebaseAuthError(new FirebaseError('auth/user-not-found', 'x'))).toContain(
      'No account was found'
    );
    expect(
      formatFirebaseAuthError(new FirebaseError('auth/account-exists-with-different-credential', 'x'))
    ).toContain('different sign-in method');
    expect(
      formatFirebaseAuthError(
        new FirebaseError('auth/internal-error', 'Firebase: Error (auth/internal-error).')
      )
    ).toContain('new tab');

    const conflict = new AuthAccountConflictError({
      kind: 'link_google_to_password',
      email: 'player@gmail.com',
      message: 'Enter your password to link Google securely.',
      pendingCredential: { providerId: 'google.com' } as any,
    });
    const html = renderToStaticMarkup(
      React.createElement(AuthGate, {
        reducedMotion: true,
        initialPendingLink: conflict,
        initialAuthError: conflict.message,
        onPendingAuthSuccess: () => {},
        onAuthConfirmed: () => {},
      })
    );
    expect(html).toContain('SIGN IN &amp; LINK GOOGLE');
    expect(html).toContain('Cancel Linking');
    expect(html).toContain('player@gmail.com');
  });

  it('keeps Credential Manager config error checks consistent and falls back cleanly on non-user cancellation', () => {
    const pluginPath = path.resolve(
      process.cwd(),
      'android/app/src/main/java/com/flickchat/app/FlickGoogleAuthPlugin.java'
    );
    const source = fs.readFileSync(pluginPath, 'utf8');
    const matches = source.match(/boolean isConfigError =/g) ?? [];
    expect(matches.length).toBe(2);
    expect(source).toContain('GoogleIdTokenCredential.createFrom');
    expect(source).toContain('ret.put("idToken", idToken);');
    expect(source).toContain('isUserDismissedCancellation');
    expect(source).toContain('tryFallbackGoogleIdFlow(call, activity, context, credentialManager, executor, clientId, rawMsg)');
  });

  it('does not swallow Play Services reauth/16 errors as user cancellation on native Android Google Sign-In', async () => {
    mocks.isNativeAndroid.mockReturnValue(true);
    mocks.nativeGoogleSignIn.mockRejectedValueOnce({
      code: 'CANCELLED',
      message: '16: Account reauth failed',
    });

    await expect(signInWithGoogle()).rejects.toThrow('16: Account reauth failed');
  });

  it('uses backend /api/auth/resolve-providers fallback to distinguish missing, Google-only, and wrong-password accounts when Firebase Enumeration Protection returns []', async () => {
    mocks.signInWithEmailAndPassword.mockRejectedValue(
      new FirebaseError('auth/invalid-credential', 'Invalid credential')
    );
    mocks.fetchSignInMethodsForEmail.mockResolvedValue([]);

    mocks.apiFetchWithRetry.mockResolvedValueOnce(
      new Response(JSON.stringify({ authoritative: true, exists: true, providers: ['google.com'] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    await expect(signInWithEmail('guser@gmail.com', 'AnyPass1')).rejects.toMatchObject({
      kind: 'google_account_exists',
    });

    mocks.apiFetchWithRetry.mockResolvedValueOnce(
      new Response(JSON.stringify({ authoritative: true, exists: false, providers: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    await expect(signInWithEmail('missing@gmail.com', 'AnyPass1')).rejects.toMatchObject({
      kind: 'account_not_found',
    });

    mocks.apiFetchWithRetry.mockResolvedValueOnce(
      new Response(JSON.stringify({ authoritative: true, exists: true, providers: ['password'] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    await expect(signInWithEmail('pwuser@gmail.com', 'WrongPass1')).rejects.toMatchObject({
      kind: 'wrong_password',
    });
  });

  it('exposes /api/auth/resolve-providers returning only provider IDs without PII', async () => {
    const express = (await import('express')).default;
    const http = await import('node:http');
    const { createApiRouter } = await import('../../server');

    const app = express();
    app.use(
      '/api',
      createApiRouter(async () => ({
        uid: 'u-1',
        email: 'x@gmail.com',
        emailVerified: true,
        name: 'X',
        picture: null,
      }), {
        hasAdminCredential: () => true,
        adminAuth: {
          getUser: vi.fn(),
          setCustomUserClaims: vi.fn(),
          listUsers: vi.fn(),
          getUserByEmail: vi.fn(async (email: string) => {
            if (email === 'none@gmail.com') {
              const err = new Error('Not found') as Error & { code?: string };
              err.code = 'auth/user-not-found';
              throw err;
            }
            return { providerData: [{ providerId: 'google.com' }] };
          }),
        } as any,
      })
    );

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const badRes = await fetch(`${baseUrl}/api/auth/resolve-providers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'bad' }),
      });
      expect(badRes.status).toBe(400);

      const googleRes = await fetch(`${baseUrl}/api/auth/resolve-providers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'Test@Gmail.com' }),
      });
      expect(googleRes.status).toBe(200);
      expect(await googleRes.json()).toEqual({
        authoritative: true,
        exists: true,
        providers: ['google.com'],
      });

      const noneRes = await fetch(`${baseUrl}/api/auth/resolve-providers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'none@gmail.com' }),
      });
      expect(noneRes.status).toBe(200);
      expect(await noneRes.json()).toEqual({
        authoritative: true,
        exists: false,
        providers: [],
      });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('removes the redundant 2nd React LoadingSplash screen and exposes secure Android browser Google handoff', async () => {
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    expect(appSrc).not.toContain('LoadingSplash');
    expect(appSrc).not.toContain('setSplashDone');
    expect(appSrc).toContain('NativeGoogleLoginBridge');
    expect(appSrc).toContain('completeNativeBrowserGoogleAuth');
    expect(appSrc).toContain('if (isNativeGoogleBridgeRoute) {\n      return;\n    }');

    const pluginSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'android/app/src/main/java/com/flickchat/app/FlickGoogleAuthPlugin.java'
      ),
      'utf8'
    );
    expect(pluginSrc).toContain('public void openExternalAuthUrl');
    expect(pluginSrc).toContain('flick-chat.ethiodeploy.app');

    const express = (await import('express')).default;
    const http = await import('node:http');
    const { createApiRouter } = await import('../../server');
    const app = express();
    app.use(
      '/api',
      createApiRouter(async (token) => {
        if (token !== 'valid-fb-token') throw new Error('Invalid token');
        return {
          uid: 'u-google-1',
          email: 'g@gmail.com',
          emailVerified: true,
          name: 'Google User',
          picture: null,
        };
      }, {
        hasAdminCredential: () => true,
        adminAuth: {
          getUser: vi.fn(),
          setCustomUserClaims: vi.fn(),
          listUsers: vi.fn(),
          createCustomToken: vi.fn(async (uid: string) => `custom-token-for-${uid}`),
        } as any,
      })
    );
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind');
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    const validState = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6';
    const wrongState = 'f6e5d4c3b2a1f6e5d4c3b2a1f6e5d4c3b2a1f6e5d4c3b2a1';

    try {
      const unauth = await fetch(`${baseUrl}/api/auth/native-handoff`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          state: validState,
          idToken: 'fake-google-jwt',
          firebaseIdToken: 'bad-token',
          isNewUser: true,
        }),
      });
      expect(unauth.status).toBe(401);

      const create = await fetch(`${baseUrl}/api/auth/native-handoff`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          state: validState,
          idToken: 'valid-google-id-token',
          accessToken: 'valid-google-access-token',
          firebaseIdToken: 'valid-fb-token',
          isNewUser: true,
        }),
      });
      expect(create.status).toBe(200);
      const { code } = (await create.json()) as { code: string };
      expect(typeof code).toBe('string');

      const mismatch = await fetch(`${baseUrl}/api/auth/native-handoff/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, state: wrongState }),
      });
      expect(mismatch.status).toBe(403);

      // Entry is deleted after first exchange attempt (anti-replay)
      const replay = await fetch(`${baseUrl}/api/auth/native-handoff/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, state: validState }),
      });
      expect(replay.status).toBe(404);

      // Fresh valid exchange succeeds once
      const create2 = await fetch(`${baseUrl}/api/auth/native-handoff`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          state: validState,
          idToken: 'valid-google-id-token-2',
          accessToken: null,
          firebaseIdToken: 'valid-fb-token',
          isNewUser: false,
        }),
      });
      const { code: code2 } = (await create2.json()) as { code: string };
      const ok = await fetch(`${baseUrl}/api/auth/native-handoff/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: code2, state: validState }),
      });
      expect(ok.status).toBe(200);
      expect(await ok.json()).toEqual({
        idToken: 'valid-google-id-token-2',
        accessToken: null,
        customToken: null,
        isNewUser: false,
      });

      const replay2 = await fetch(`${baseUrl}/api/auth/native-handoff/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: code2, state: validState }),
      });
      expect(replay2.status).toBe(404);

      // Restored-user redirect fallback mints customToken when OAuth tokens are absent
      const create3 = await fetch(`${baseUrl}/api/auth/native-handoff`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          state: validState,
          idToken: null,
          accessToken: null,
          firebaseIdToken: 'valid-fb-token',
          isNewUser: false,
        }),
      });
      expect(create3.status).toBe(200);
      const { code: code3 } = (await create3.json()) as { code: string };
      const ok3 = await fetch(`${baseUrl}/api/auth/native-handoff/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: code3, state: validState }),
      });
      expect(ok3.status).toBe(200);
      expect(await ok3.json()).toEqual({
        idToken: null,
        accessToken: null,
        customToken: 'custom-token-for-u-google-1',
        isNewUser: false,
      });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('falls back to redirect on auth/internal-error when top-level and warns with actionable message when embedded', async () => {
    mocks.isNativeAndroid.mockReturnValue(false);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const origWindow = (globalThis as { window?: unknown }).window;
    try {
      // Top-level window: falls back to signInWithRedirect
      const topWindow = {
        location: { origin: 'https://ais-dev-example.run.app' },
        sessionStorage: { setItem: vi.fn(), getItem: vi.fn(), removeItem: vi.fn() },
        localStorage: { setItem: vi.fn(), getItem: vi.fn(), removeItem: vi.fn() },
      } as Record<string, unknown>;
      topWindow.self = topWindow;
      topWindow.top = topWindow;
      (globalThis as { window?: unknown }).window = topWindow;

      mocks.signInWithPopup.mockRejectedValueOnce(
        new FirebaseError('auth/internal-error', 'Firebase: Error (auth/internal-error).')
      );
      mocks.signInWithRedirect.mockResolvedValueOnce(undefined);

      const topRes = await signInWithGoogle();
      expect(topRes).toEqual({ profile: null, isNewUser: false, redirecting: true });
      expect(mocks.signInWithRedirect).toHaveBeenCalledTimes(1);
      expect(errorSpy).not.toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalledTimes(1);

      // Embedded iframe: does NOT redirect (Google blocks framing); throws clear guidance
      mocks.signInWithRedirect.mockClear();
      warnSpy.mockClear();
      const iframeWindow = {
        location: { origin: 'https://ais-dev-example.run.app' },
        self: {},
        top: {},
      };
      (globalThis as { window?: unknown }).window = iframeWindow;

      mocks.signInWithPopup.mockRejectedValueOnce(
        new FirebaseError('auth/internal-error', 'Firebase: Error (auth/internal-error).')
      );

      await expect(signInWithGoogle()).rejects.toThrow('new tab');
      expect(mocks.signInWithRedirect).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalledTimes(1);
    } finally {
      (globalThis as { window?: unknown }).window = origWindow;
      errorSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });
});
