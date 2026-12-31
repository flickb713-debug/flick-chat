import { apiFetchWithRetry } from './apiConfig';
import { firebaseAuth } from './firebase';
import { getNativeAppInfo } from './appBuildInfo';

/**
 * Authenticated fetch wrapper for FLICK CHAT backend endpoints.
 * Attaches Firebase ID token (when signed in) and native APK integrity headers
 * on Android builds without leaking secrets.
 */
export async function authApiFetch(
  path: string,
  init: RequestInit = {},
  options?: {
    retries?: number;
    retryDelayMs?: number;
    timeoutMs?: number;
    contextLabel?: string;
    requireAuth?: boolean;
  }
): Promise<Response> {
  const headers = new Headers(init.headers ?? {});
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }

  try {
    const user = firebaseAuth?.currentUser;
    if (user) {
      const token = await user.getIdToken(false);
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
    } else if (options?.requireAuth) {
      throw new Error('Authentication required. Please sign in again.');
    }
  } catch (err) {
    if (options?.requireAuth) {
      throw err instanceof Error ? err : new Error('Authentication required.');
    }
  }

  try {
    const native = await getNativeAppInfo();
    if (native?.packageName) {
      headers.set('X-Flick-Package', native.packageName);
      if (native.versionName) headers.set('X-Flick-Version', native.versionName);
      if (typeof native.versionCode === 'number') {
        headers.set('X-Flick-Version-Code', String(native.versionCode));
      }
      if (native.signingCertSha256) {
        headers.set('X-Flick-Cert-Sha256', native.signingCertSha256);
      }
    }
  } catch {
    // Non-fatal on web or older APK
  }

  return apiFetchWithRetry(
    path,
    {
      ...init,
      headers,
    },
    options
  );
}
