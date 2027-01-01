import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserPopupRedirectResolver,
  getAuth,
  initializeAuth,
  signOut,
  type Auth,
} from 'firebase/auth';
import {
  DURABLE_AUTH_PERSISTENCE,
  firebaseAuth,
  firebaseConfig,
  isFirebaseConfigured,
} from './firebase';

export const DEFAULT_ACCOUNT_APP_NAME = '[DEFAULT]';
const ACTIVE_SLOT_STORAGE_KEY = 'flick_active_account_slot_v1';
const ACTIVE_UID_STORAGE_KEY = 'flick_active_account_uid_v1';
const SAVED_ACCOUNTS_STORAGE_KEY = 'flick_saved_accounts_v1';

const secondaryAuthCache = new Map<string, Auth>();

function sanitizeSlotName(raw?: string | null): string {
  if (!raw || raw === DEFAULT_ACCOUNT_APP_NAME) return DEFAULT_ACCOUNT_APP_NAME;
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
  return cleaned || DEFAULT_ACCOUNT_APP_NAME;
}

export function readActiveAccountAppName(): string {
  try {
    const val = localStorage.getItem(ACTIVE_SLOT_STORAGE_KEY);
    return sanitizeSlotName(val);
  } catch {
    return DEFAULT_ACCOUNT_APP_NAME;
  }
}

export function setActiveAccountAppName(appName: string): string {
  const safe = sanitizeSlotName(appName);
  try {
    if (safe === DEFAULT_ACCOUNT_APP_NAME) {
      localStorage.removeItem(ACTIVE_SLOT_STORAGE_KEY);
    } else {
      localStorage.setItem(ACTIVE_SLOT_STORAGE_KEY, safe);
    }
  } catch {
    // Ignore storage unavailability
  }
  return safe;
}

export function readActiveAccountUid(): string | null {
  try {
    const val = localStorage.getItem(ACTIVE_UID_STORAGE_KEY)?.trim() ?? '';
    return val || null;
  } catch {
    return null;
  }
}

export function setActiveAccountUid(uid: string | null): void {
  try {
    if (!uid || !uid.trim()) {
      localStorage.removeItem(ACTIVE_UID_STORAGE_KEY);
    } else {
      localStorage.setItem(ACTIVE_UID_STORAGE_KEY, uid.trim());
    }
  } catch {
    // Ignore storage unavailability
  }
}

/**
 * Returns true if the given named FirebaseApp slot belongs to a currently saved account.
 * Used to prevent transient hydration nulls from ever overwriting a valid secondary account back to [DEFAULT].
 */
export function hasSavedAccountForSlot(appName?: string | null): boolean {
  const safe = sanitizeSlotName(appName);
  if (safe === DEFAULT_ACCOUNT_APP_NAME) return true;
  try {
    const raw = localStorage.getItem(SAVED_ACCOUNTS_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return false;
    return parsed.some(
      (entry) =>
        entry &&
        typeof entry === 'object' &&
        sanitizeSlotName(typeof entry.appName === 'string' ? entry.appName : null) === safe
    );
  } catch {
    return false;
  }
}

export function allocateSecondaryAccountAppName(): string {
  const suffix =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return sanitizeSlotName(`flick_acct_${suffix}`);
}

/**
 * Returns the isolated Firebase Auth instance for the specified named FirebaseApp slot.
 * Each named app keeps its own independent IndexedDB auth session so switching accounts
 * NEVER signs out other added accounts and NEVER stores raw passwords or tokens in localStorage.
 */
export function getAuthForAccountSlot(appName?: string | null): Auth | null {
  if (!isFirebaseConfigured) return null;
  const safeName = sanitizeSlotName(appName);
  if (safeName === DEFAULT_ACCOUNT_APP_NAME) {
    return firebaseAuth;
  }

  const cached = secondaryAuthCache.get(safeName);
  if (cached) return cached;

  try {
    const existing = getApps().find((a) => a.name === safeName);
    const app: FirebaseApp = existing ?? initializeApp(firebaseConfig, safeName);
    let auth: Auth;
    if (typeof window === 'undefined') {
      auth = getAuth(app);
    } else {
      try {
        auth = initializeAuth(app, {
          persistence: DURABLE_AUTH_PERSISTENCE,
          popupRedirectResolver: browserPopupRedirectResolver,
        });
      } catch {
        auth = getAuth(app);
      }
    }
    secondaryAuthCache.set(safeName, auth);
    return auth;
  } catch {
    try {
      const app = getApp(safeName);
      const auth = getAuth(app);
      secondaryAuthCache.set(safeName, auth);
      return auth;
    } catch {
      return firebaseAuth;
    }
  }
}

export function getActiveFirebaseAuth(): Auth | null {
  return getAuthForAccountSlot(readActiveAccountAppName()) ?? firebaseAuth;
}

export async function waitForAccountAuthReady(
  appName?: string | null,
  timeoutMs = 4_000
): Promise<Auth | null> {
  const auth = getAuthForAccountSlot(appName);
  if (!auth) return null;
  if (typeof auth.authStateReady === 'function') {
    try {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        auth.authStateReady(),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, timeoutMs);
        }),
      ]);
      if (timer !== undefined) clearTimeout(timer);
    } catch {
      // Ignore transient authStateReady warnings
    }
  }
  return auth;
}

/**
 * Checks whether a saved account slot currently holds an active authenticated Firebase session
 * without exposing any ID tokens, refresh tokens, or credentials.
 */
export async function checkAccountSlotSessionReady(appName?: string | null): Promise<boolean> {
  const auth = await waitForAccountAuthReady(appName, 2_500);
  return Boolean(auth?.currentUser);
}

/**
 * Signs out ONLY the specified account slot, keeping all other added accounts signed in.
 */
export async function signOutAccountSlot(appName?: string | null): Promise<void> {
  const safeName = sanitizeSlotName(appName);
  const auth = getAuthForAccountSlot(safeName);
  if (!auth) return;
  try {
    await signOut(auth);
  } catch {
    // Non-fatal
  }
}
