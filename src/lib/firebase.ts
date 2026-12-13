import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAnalytics, isSupported as isAnalyticsSupported } from 'firebase/analytics';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  setPersistence,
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

export const firebaseAuth: Auth | null = firebaseApp ? getAuth(firebaseApp) : null;

if (firebaseAuth && typeof window !== 'undefined') {
  void setPersistence(firebaseAuth, browserLocalPersistence).catch(() => {
    // Fallback to default persistence in restricted WebViews
  });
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
