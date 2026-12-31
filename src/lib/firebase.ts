import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAnalytics, isSupported as isAnalyticsSupported } from 'firebase/analytics';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  getAuth,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  type Auth,
} from 'firebase/auth';
import defaultFirebaseConfig from '../../firebase-applet-config.json';

const env = import.meta.env;

export const firebaseConfig = {
  apiKey: (env.VITE_FIREBASE_API_KEY as string | undefined)?.trim() || defaultFirebaseConfig.apiKey,
  authDomain:
    (env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined)?.trim() || defaultFirebaseConfig.authDomain,
  projectId:
    (env.VITE_FIREBASE_PROJECT_ID as string | undefined)?.trim() || defaultFirebaseConfig.projectId,
  storageBucket:
    (env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined)?.trim() ||
    defaultFirebaseConfig.storageBucket,
  messagingSenderId:
    (env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined)?.trim() ||
    defaultFirebaseConfig.messagingSenderId,
  appId: (env.VITE_FIREBASE_APP_ID as string | undefined)?.trim() || defaultFirebaseConfig.appId,
  measurementId:
    (env.VITE_FIREBASE_MEASUREMENT_ID as string | undefined)?.trim() ||
    defaultFirebaseConfig.measurementId,
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId
);

export const firebaseApp: FirebaseApp | null = isFirebaseConfigured
  ? getApps().length > 0
    ? getApp()
    : initializeApp(firebaseConfig)
  : null;

/**
 * Durable-only persistence order for Capacitor Android WebView and desktop/mobile web.
 * Never falls back to session-only or in-memory (NONE) persistence.
 */
export const DURABLE_AUTH_PERSISTENCE = [
  indexedDBLocalPersistence,
  browserLocalPersistence,
];

let cachedFirebaseAuth: Auth | null = null;

function createFirebaseAuth(app: FirebaseApp): Auth {
  if (cachedFirebaseAuth) {
    return cachedFirebaseAuth;
  }
  if (typeof window === 'undefined') {
    cachedFirebaseAuth = getAuth(app);
    return cachedFirebaseAuth;
  }
  try {
    cachedFirebaseAuth = initializeAuth(app, {
      persistence: DURABLE_AUTH_PERSISTENCE,
      popupRedirectResolver: browserPopupRedirectResolver,
    });
    return cachedFirebaseAuth;
  } catch {
    // Already initialized (e.g. HMR or secondary module evaluation)
    cachedFirebaseAuth = getAuth(app);
    return cachedFirebaseAuth;
  }
}

export const firebaseAuth: Auth | null = firebaseApp ? createFirebaseAuth(firebaseApp) : null;

export function hasDurableAuthStorage(): { indexedDB: boolean; localStorage: boolean } {
  if (typeof window === 'undefined') {
    return { indexedDB: false, localStorage: false };
  }
  let indexedDBAvailable = false;
  try {
    indexedDBAvailable = typeof window.indexedDB !== 'undefined' && window.indexedDB !== null;
  } catch {
    indexedDBAvailable = false;
  }
  let localStorageAvailable = false;
  try {
    localStorageAvailable = typeof window.localStorage !== 'undefined' && window.localStorage !== null;
  } catch {
    localStorageAvailable = false;
  }
  return { indexedDB: indexedDBAvailable, localStorage: localStorageAvailable };
}

export async function waitForFirebaseAuthReady(timeoutMs = 4_000): Promise<void> {
  if (!firebaseAuth || typeof firebaseAuth.authStateReady !== 'function') return;
  try {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      firebaseAuth.authStateReady(),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
    if (timer !== undefined) clearTimeout(timer);
  } catch (err) {
    console.warn('[FLICK GoogleAuth] authStateReady warning:', err);
  }
}

if (firebaseApp && typeof window !== 'undefined' && firebaseConfig.measurementId) {
  void isAnalyticsSupported()
    .then((supported) => {
      if (supported && firebaseApp) {
        getAnalytics(firebaseApp);
      }
    })
    .catch(() => {
      // Ignore analytics failures under ad blockers / restricted browsers
    });
}

export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });
