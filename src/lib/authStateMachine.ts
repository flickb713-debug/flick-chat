export type AuthStatus =
  | 'INITIALIZING'
  | 'RESTORING_SESSION'
  | 'AUTHENTICATED'
  | 'UNAUTHENTICATED'
  | 'ERROR';

export type AuthScreenView = 'splash' | 'app' | 'auth' | 'error';

export interface AuthStateSnapshot {
  status: AuthStatus;
  firebaseUid: string | null;
  error: string | null;
  retryable: boolean;
}

export const INITIAL_AUTH_STATE: AuthStateSnapshot = {
  status: 'INITIALIZING',
  firebaseUid: null,
  error: null,
  retryable: false,
};

/**
 * Resolves the top-level screen that App should render from the authoritative
 * authentication state machine. Never renders the Login/Signup screen while
 * auth is initializing, restoring a session, or in a recoverable error state.
 */
export function deriveAuthScreenView(params: {
  status: AuthStatus;
  hasProfile: boolean;
  hasFirebaseUser: boolean;
  pendingAuthSuccess: boolean;
  redirectAuthError: string | null;
}): AuthScreenView {
  const { status, hasProfile, hasFirebaseUser, pendingAuthSuccess, redirectAuthError } = params;

  // Interactive login/signup flow owns the screen until its confirmation animation completes.
  if (pendingAuthSuccess) {
    return 'auth';
  }

  // Never show Login/Signup while Firebase Auth or session restoration is still running.
  if (status === 'INITIALIZING' || status === 'RESTORING_SESSION') {
    return 'splash';
  }

  // Authenticated state requires a loaded profile to enter Home; if profile is still missing
  // while Firebase reports an active user, keep splash (or retry error) rather than flashing AuthGate.
  if (status === 'AUTHENTICATED') {
    if (hasProfile) {
      return 'app';
    }
    return hasFirebaseUser ? 'splash' : 'auth';
  }

  // Recoverable network/backend error for an authenticated or initializing session must show
  // a dedicated retry screen — never the Signup/Login screen.
  if (status === 'ERROR') {
    return hasProfile ? 'app' : 'error';
  }

  // Explicit unauthenticated state (or interactive redirect error when no session exists).
  if (hasProfile && !redirectAuthError) {
    return 'app';
  }
  return 'auth';
}

/**
 * Returns true when it is safe to hide the native Capacitor splash screen.
 * Keeps the native splash screen visible during INITIALIZING and RESTORING_SESSION.
 */
export function canHideNativeSplash(status: AuthStatus, isNativeGoogleBridgeRoute: boolean): boolean {
  if (isNativeGoogleBridgeRoute) return true;
  return status !== 'INITIALIZING' && status !== 'RESTORING_SESSION';
}
