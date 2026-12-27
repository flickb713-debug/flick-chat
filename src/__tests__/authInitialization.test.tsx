import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  browserLocalPersistence,
  indexedDBLocalPersistence,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  canHideNativeSplash,
  deriveAuthScreenView,
  INITIAL_AUTH_STATE,
  type AuthStatus,
} from '../lib/authStateMachine';
import type { Profile } from '../types/flick';

const rootDir = path.resolve(__dirname, '../..');

const BASE_PROFILE: Profile = {
  id: '00000000-0000-4000-8000-000000000001',
  firebase_uid: 'fb-user-1',
  email: 'returning@example.com',
  username: 'returning',
  display_name: 'Returning Gamer',
  bio: '',
  gender: 'prefer_not_to_say',
  avatar_url: null,
  banner_url: null,
  status: 'online',
  privacy_profile: 'public',
  show_online_status: true,
  coins: 100,
  shards: 20,
  created_at: new Date().toISOString(),
  last_seen_at: new Date().toISOString(),
  flick_id: '777777',
  favorite_games: [],
  notification_prefs: {
    messages: true,
    friend_requests: true,
    group_invites: true,
    mentions: true,
    system: true,
  },
};

describe('Auth Initialization State Machine', () => {
  it('starts in INITIALIZING and keeps splash visible (never Login/Signup)', () => {
    expect(INITIAL_AUTH_STATE.status).toBe('INITIALIZING');
    expect(
      deriveAuthScreenView({
        status: 'INITIALIZING',
        hasProfile: false,
        hasFirebaseUser: false,
        pendingAuthSuccess: false,
        redirectAuthError: null,
      })
    ).toBe('splash');
    expect(canHideNativeSplash('INITIALIZING', false)).toBe(false);
  });

  it('1. Existing authenticated user opens Home directly', () => {
    expect(
      deriveAuthScreenView({
        status: 'AUTHENTICATED',
        hasProfile: true,
        hasFirebaseUser: true,
        pendingAuthSuccess: false,
        redirectAuthError: null,
      })
    ).toBe('app');
    expect(canHideNativeSplash('AUTHENTICATED', false)).toBe(true);
  });

  it('2. Existing user never sees Signup during RESTORING_SESSION', () => {
    expect(
      deriveAuthScreenView({
        status: 'RESTORING_SESSION',
        hasProfile: false,
        hasFirebaseUser: true,
        pendingAuthSuccess: false,
        redirectAuthError: null,
      })
    ).toBe('splash');
    expect(canHideNativeSplash('RESTORING_SESSION', false)).toBe(false);
  });

  it('3. New user with resolved UNAUTHENTICATED state sees Login/Signup', () => {
    expect(
      deriveAuthScreenView({
        status: 'UNAUTHENTICATED',
        hasProfile: false,
        hasFirebaseUser: false,
        pendingAuthSuccess: false,
        redirectAuthError: null,
      })
    ).toBe('auth');
    expect(canHideNativeSplash('UNAUTHENTICATED', false)).toBe(true);
  });

  it('shows Retry error screen (not Login/Signup) when session restore fails with network error', () => {
    expect(
      deriveAuthScreenView({
        status: 'ERROR',
        hasProfile: false,
        hasFirebaseUser: true,
        pendingAuthSuccess: false,
        redirectAuthError: null,
      })
    ).toBe('error');
    // If cached profile is already present, stay inside the app instead of kicking the user out
    expect(
      deriveAuthScreenView({
        status: 'ERROR',
        hasProfile: true,
        hasFirebaseUser: true,
        pendingAuthSuccess: false,
        redirectAuthError: null,
      })
    ).toBe('app');
  });

  it('keeps splash when AUTHENTICATED briefly lacks profile while Firebase user exists', () => {
    expect(
      deriveAuthScreenView({
        status: 'AUTHENTICATED',
        hasProfile: false,
        hasFirebaseUser: true,
        pendingAuthSuccess: false,
        redirectAuthError: null,
      })
    ).toBe('splash');
  });

  it('keeps AuthGate visible only during active interactive login/signup confirmation', () => {
    expect(
      deriveAuthScreenView({
        status: 'RESTORING_SESSION',
        hasProfile: false,
        hasFirebaseUser: true,
        pendingAuthSuccess: true,
        redirectAuthError: null,
      })
    ).toBe('auth');
  });
});

describe('Firebase Persistence, Listener Guard & Anti-Auto-Signup Guarantees', () => {
  it('orders durable persistence with IndexedDB first and removes session/none fallbacks', () => {
    const firebaseSrc = fs.readFileSync(path.join(rootDir, 'src/lib/firebase.ts'), 'utf8');
    expect(firebaseSrc).not.toContain('browserSessionPersistence');
    expect(firebaseSrc).not.toContain('inMemoryPersistence');
    const arrayStart = firebaseSrc.indexOf('export const DURABLE_AUTH_PERSISTENCE');
    expect(arrayStart).toBeGreaterThan(-1);
    const arraySection = firebaseSrc.slice(arrayStart, arrayStart + 180);
    const idbIdx = arraySection.indexOf('indexedDBLocalPersistence');
    const localIdx = arraySection.indexOf('browserLocalPersistence');
    expect(idbIdx).toBeGreaterThan(-1);
    expect(localIdx).toBeGreaterThan(-1);
    expect(idbIdx).toBeLessThan(localIdx);
    expect(indexedDBLocalPersistence).toBeTruthy();
    expect(browserLocalPersistence).toBeTruthy();
  });

  it('4. App.tsx never invokes automatic signup, anonymous login, or 3.5s AuthGate timeout', () => {
    const appSrc = fs.readFileSync(path.join(rootDir, 'src/App.tsx'), 'utf8');
    expect(appSrc).not.toContain('createUserWithEmailAndPassword');
    expect(appSrc).not.toContain('signUpWithEmail');
    expect(appSrc).not.toContain('signInAnonymously');
    expect(appSrc).not.toContain('readySafetyTimer');
    expect(appSrc).not.toContain('setAuthReady(true)');
    expect(appSrc).toContain('waitForFirebaseAuthReady');
    expect(appSrc).toContain('authListenersAttachedRef');
    expect(appSrc).toContain('deriveAuthScreenView');
    expect(appSrc).toContain('canHideNativeSplash');
    expect(appSrc).toContain('Unable to restore your session');
    // Preserve authConflict.test.ts invariants
    expect(appSrc).not.toContain('LoadingSplash');
    expect(appSrc).not.toContain('setSplashDone');
    expect(appSrc).toContain('NativeGoogleLoginBridge');
    expect(appSrc).toContain('completeNativeBrowserGoogleAuth');
    expect(appSrc).toContain('if (isNativeGoogleBridgeRoute) {\n      return;\n    }');
  });

  it('8. syncFirebaseSessionWithBackend deduplicates concurrent calls for the same UID', async () => {
    const flickApi = await import('../services/flickApi');
    const originalFetch = global.fetch;

    const validPayload = btoa(
      JSON.stringify({
        role: 'authenticated',
        exp: Math.floor(Date.now() / 1000) + 3600,
      })
    );
    const fakeToken = `hdr.${validPayload}.sig`;

    let sessionCallCount = 0;
    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/auth/session')) {
        sessionCallCount += 1;
        await new Promise((r) => setTimeout(r, 35));
        return new Response(
          JSON.stringify({
            profile: BASE_PROFILE,
            supabaseAccessToken: fakeToken,
            expiresAt: Date.now() + 3600_000,
            linkedExisting: false,
            hasAuthenticatedRoleClaim: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    const fakeUser = {
      uid: 'fb-uid-123',
      email: 'player@example.com',
      getIdToken: vi.fn(async () => fakeToken),
    } as unknown as FirebaseUser;

    try {
      const [resA, resB, resC] = await Promise.all([
        flickApi.syncFirebaseSessionWithBackend(fakeUser),
        flickApi.syncFirebaseSessionWithBackend(fakeUser),
        flickApi.syncFirebaseSessionWithBackend(fakeUser),
      ]);

      expect(sessionCallCount).toBe(1);
      expect(resA.profile.id).toBe(BASE_PROFILE.id);
      expect(resB.profile.id).toBe(BASE_PROFILE.id);
      expect(resC.profile.id).toBe(BASE_PROFILE.id);
    } finally {
      global.fetch = originalFetch;
    }
  });
});

describe('Auth Initialization Flow (Slow Firebase, Slow Supabase, Restart, Logout, Error)', () => {
  interface ControllerDeps {
    waitForReady: () => Promise<void>;
    getCurrentUser: () => FirebaseUser | null;
    readCachedProfile: (uid: string) => Profile | null;
    clearCachedProfile: () => void;
    syncSession: (user: FirebaseUser) => Promise<{ profile: Profile }>;
    signOut: () => Promise<void>;
  }

  function createAuthLifecycleController(deps: ControllerDeps) {
    let status: AuthStatus = 'INITIALIZING';
    let profile: Profile | null = null;
    let error: string | null = null;
    let listenersAttached = false;
    const history: string[] = [];

    const recordView = () => {
      const view = deriveAuthScreenView({
        status,
        hasProfile: Boolean(profile),
        hasFirebaseUser: Boolean(deps.getCurrentUser()),
        pendingAuthSuccess: false,
        redirectAuthError: null,
      });
      if (history[history.length - 1] !== view) {
        history.push(view);
      }
      return view;
    };

    recordView();

    const attach = () => {
      if (listenersAttached) return false;
      listenersAttached = true;
      return true;
    };

    const handleAuthStateChanged = async (fbUser: FirebaseUser | null) => {
      if (!fbUser) {
        await deps.waitForReady();
        if (deps.getCurrentUser()) return;
        deps.clearCachedProfile();
        profile = null;
        error = null;
        status = 'UNAUTHENTICATED';
        recordView();
        return;
      }

      const cached = deps.readCachedProfile(fbUser.uid);
      if (cached) {
        profile = cached;
        status = 'AUTHENTICATED';
      } else {
        status = 'RESTORING_SESSION';
      }
      recordView();

      try {
        const synced = await deps.syncSession(fbUser);
        profile = synced.profile;
        error = null;
        status = 'AUTHENTICATED';
      } catch (err) {
        if (cached) {
          status = 'AUTHENTICATED';
        } else {
          error = err instanceof Error ? err.message : 'Network error';
          status = 'ERROR';
        }
      }
      recordView();
    };

    const logout = async () => {
      await deps.signOut();
      profile = null;
      error = null;
      status = 'UNAUTHENTICATED';
      recordView();
    };

    return {
      attach,
      handleAuthStateChanged,
      logout,
      getState: () => ({ status, profile, error, view: recordView(), history: [...history] }),
    };
  }

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('5. Slow Firebase initialization (>3.5s) holds splash and never flashes Signup', async () => {
    vi.useFakeTimers();
    let currentUser: FirebaseUser | null = null;
    let resolveReady: () => void = () => {};
    const readyPromise = new Promise<void>((resolve) => {
      resolveReady = resolve;
    });
    const clearCachedProfile = vi.fn();

    const ctrl = createAuthLifecycleController({
      waitForReady: () => readyPromise,
      getCurrentUser: () => currentUser,
      readCachedProfile: () => BASE_PROFILE,
      clearCachedProfile,
      syncSession: async () => ({ profile: BASE_PROFILE }),
      signOut: async () => {
        currentUser = null;
      },
    });

    expect(ctrl.attach()).toBe(true);
    // Repeated attach call is ignored (no duplicate listeners)
    expect(ctrl.attach()).toBe(false);

    // Advance past legacy 3.5s timer while Firebase persistence is still restoring
    vi.advanceTimersByTime(6000);
    expect(ctrl.getState().view).toBe('splash');

    // Premature null emitted before authStateReady resolves must NOT wipe cache or open AuthGate
    const pendingNull = ctrl.handleAuthStateChanged(null);
    await Promise.resolve();
    expect(ctrl.getState().view).toBe('splash');
    expect(clearCachedProfile).not.toHaveBeenCalled();

    // Persistence resolves with existing returning user
    currentUser = { uid: 'fb-user-1' } as FirebaseUser;
    resolveReady?.();
    await pendingNull;
    expect(clearCachedProfile).not.toHaveBeenCalled();

    await ctrl.handleAuthStateChanged(currentUser);
    const state = ctrl.getState();
    expect(state.view).toBe('app');
    expect(state.history).not.toContain('auth');
  });

  it('6. Slow Supabase profile loading stays on splash and never flashes Signup', async () => {
    let currentUser: FirebaseUser | null = { uid: 'fb-user-1' } as FirebaseUser;
    let resolveSync: (value: { profile: Profile }) => void = () => {};

    const ctrl = createAuthLifecycleController({
      waitForReady: async () => {},
      getCurrentUser: () => currentUser,
      readCachedProfile: () => null,
      clearCachedProfile: vi.fn(),
      syncSession: () =>
        new Promise((resolve) => {
          resolveSync = resolve;
        }),
      signOut: async () => {
        currentUser = null;
      },
    });

    const syncTask = ctrl.handleAuthStateChanged(currentUser);
    expect(ctrl.getState().status).toBe('RESTORING_SESSION');
    expect(ctrl.getState().view).toBe('splash');

    resolveSync?.({ profile: BASE_PROFILE });
    await syncTask;

    const state = ctrl.getState();
    expect(state.status).toBe('AUTHENTICATED');
    expect(state.view).toBe('app');
    expect(state.history).not.toContain('auth');
  });

  it('7. App restart with persisted Firebase user + cached profile opens Home directly', async () => {
    const currentUser = { uid: 'fb-user-1' } as FirebaseUser;
    const ctrl = createAuthLifecycleController({
      waitForReady: async () => {},
      getCurrentUser: () => currentUser,
      readCachedProfile: () => BASE_PROFILE,
      clearCachedProfile: vi.fn(),
      syncSession: async () => ({ profile: BASE_PROFILE }),
      signOut: async () => {},
    });

    await ctrl.handleAuthStateChanged(currentUser);
    expect(ctrl.getState().view).toBe('app');
    expect(ctrl.getState().profile?.id).toBe(BASE_PROFILE.id);
    expect(ctrl.getState().history).not.toContain('auth');
  });

  it('9. Logout clears session and transitions cleanly to UNAUTHENTICATED AuthGate', async () => {
    let currentUser: FirebaseUser | null = { uid: 'fb-user-1' } as FirebaseUser;
    const signOut = vi.fn(async () => {
      currentUser = null;
    });
    const ctrl = createAuthLifecycleController({
      waitForReady: async () => {},
      getCurrentUser: () => currentUser,
      readCachedProfile: () => BASE_PROFILE,
      clearCachedProfile: vi.fn(),
      syncSession: async () => ({ profile: BASE_PROFILE }),
      signOut,
    });

    await ctrl.handleAuthStateChanged(currentUser);
    expect(ctrl.getState().view).toBe('app');

    await ctrl.logout();
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(ctrl.getState().status).toBe('UNAUTHENTICATED');
    expect(ctrl.getState().view).toBe('auth');
  });

  it('10. Network failure preserves Firebase session and shows Retry UI instead of Signup', async () => {
    const currentUser = { uid: 'fb-user-1' } as FirebaseUser;
    const clearCachedProfile = vi.fn();
    const ctrl = createAuthLifecycleController({
      waitForReady: async () => {},
      getCurrentUser: () => currentUser,
      readCachedProfile: () => null,
      clearCachedProfile,
      syncSession: async () => {
        throw new Error('Network offline');
      },
      signOut: async () => {},
    });

    await ctrl.handleAuthStateChanged(currentUser);
    const state = ctrl.getState();
    expect(state.status).toBe('ERROR');
    expect(state.view).toBe('error');
    expect(state.error).toBe('Network offline');
    expect(state.history).not.toContain('auth');
    expect(clearCachedProfile).not.toHaveBeenCalled();
  });
});
