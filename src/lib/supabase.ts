import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  apiFetchWithRetry,
  formatNetworkFetchError,
  getApiBaseUrl,
  isNativeApp,
} from './apiConfig';
import { firebaseAuth, firebaseConfig } from './firebase';

const rawUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const rawAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? '';
const PUBLIC_CONFIG_CACHE_KEY = 'flick_public_supabase_config';

function isValidSupabaseUrl(url: string): boolean {
  if (!url || url.includes('YOUR_PROJECT_REF')) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isValidAnonKey(key: string): boolean {
  return Boolean(key && !key.includes('YOUR_SUPABASE_ANON_KEY') && key.length >= 20);
}

let activeUrl = isValidSupabaseUrl(rawUrl) ? rawUrl : '';
let activeAnonKey = isValidAnonKey(rawAnonKey) ? rawAnonKey : '';
export const PRODUCTION_GOOGLE_WEB_CLIENT_ID =
  '41555563991-p3hutmcb9tprs5oeclq20c2nfojr3nu4.apps.googleusercontent.com';

let activeGoogleWebClientId =
  ((import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID as string | undefined)?.trim() ?? '') ||
  PRODUCTION_GOOGLE_WEB_CLIENT_ID;

export function getGoogleWebClientId(): string {
  return activeGoogleWebClientId || PRODUCTION_GOOGLE_WEB_CLIENT_ID;
}


export function hasValidSupabaseUrl(): boolean {
  return isValidSupabaseUrl(activeUrl);
}

export function hasValidSupabaseAnonKey(): boolean {
  return isValidAnonKey(activeAnonKey);
}

export let isSupabaseConfigured = isValidSupabaseUrl(activeUrl) && isValidAnonKey(activeAnonKey);

let bridgeToken: string | null = null;
let inFlightForceRefresh: { uid: string; promise: Promise<string | null> } | null = null;
let runtimeInitPromise: Promise<boolean> | null = null;
const configuredSupabaseClients = new WeakSet<SupabaseClient>();

interface FirebaseJwtClaims {
  iss?: unknown;
  aud?: unknown;
  sub?: unknown;
  exp?: unknown;
  role?: unknown;
}

export interface FirebaseTokenDiagnostics {
  hasToken: boolean;
  isJwtFormat: boolean;
  issValid: boolean;
  audValid: boolean;
  subValid: boolean;
  expValid: boolean;
  hasAuthenticatedRoleClaim: boolean;
  roleClaim: string | null;
  expiresInSeconds: number | null;
}

export interface SupabaseRequestAuthDiagnostic {
  path: string;
  method: string;
  hasApiKeyHeader: boolean;
  hasAuthorizationHeader: boolean;
  sentBearerJwt: boolean;
  fellBackToAnonKey: boolean;
  tokenClaims: FirebaseTokenDiagnostics;
  httpStatus: number | null;
  timestamp: number;
}

let lastSupabaseRequestDiagnostic: SupabaseRequestAuthDiagnostic | null = null;

function decodeBase64UrlToUtf8(base64Url: string): string {
  const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
  const binary = atob(padded);
  if (typeof TextDecoder !== 'undefined') {
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8').decode(bytes);
  }
  return binary;
}

function decodeFirebaseJwtClaims(token: string): FirebaseJwtClaims | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[1]) return null;
    const json = decodeBase64UrlToUtf8(parts[1]);
    const parsed = JSON.parse(json) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as FirebaseJwtClaims) : null;
  } catch {
    return null;
  }
}

export function inspectFirebaseIdTokenClaims(
  token: string | null | undefined,
  minTtlMs = 60_000
): FirebaseTokenDiagnostics {
  if (!token || !token.trim()) {
    return {
      hasToken: false,
      isJwtFormat: false,
      issValid: false,
      audValid: false,
      subValid: false,
      expValid: false,
      hasAuthenticatedRoleClaim: false,
      roleClaim: null,
      expiresInSeconds: null,
    };
  }

  const claims = decodeFirebaseJwtClaims(token.trim());
  if (!claims) {
    return {
      hasToken: true,
      isJwtFormat: false,
      issValid: false,
      audValid: false,
      subValid: false,
      expValid: false,
      hasAuthenticatedRoleClaim: false,
      roleClaim: null,
      expiresInSeconds: null,
    };
  }

  const expectedProjectId = firebaseConfig.projectId || 'flick-chat-ec260';
  const expectedIssuer = `https://securetoken.google.com/${expectedProjectId}`;
  const issValid = claims.iss === expectedIssuer;
  const audValid = claims.aud === expectedProjectId;
  const subValid = typeof claims.sub === 'string' && claims.sub.trim().length > 0;
  const hasNumericExp = typeof claims.exp === 'number' && Number.isFinite(claims.exp);
  const expValid = hasNumericExp && (claims.exp as number) * 1000 > Date.now() + minTtlMs;
  const roleClaim =
    typeof claims.role === 'string' && claims.role.trim() ? claims.role.trim() : null;
  const expiresInSeconds = hasNumericExp
    ? Math.floor((claims.exp as number) - Date.now() / 1000)
    : null;

  return {
    hasToken: true,
    isJwtFormat: true,
    issValid,
    audValid,
    subValid,
    expValid,
    hasAuthenticatedRoleClaim: roleClaim === 'authenticated',
    roleClaim,
    expiresInSeconds,
  };
}

export function isFirebaseIdTokenValid(
  token: string | null | undefined,
  minTtlMs = 60_000
): boolean {
  const diag = inspectFirebaseIdTokenClaims(token, minTtlMs);
  return (
    diag.hasToken &&
    diag.isJwtFormat &&
    diag.issValid &&
    diag.audValid &&
    diag.subValid &&
    diag.expValid
  );
}

export function logSafeFirebaseTokenDiagnostics(
  context: string,
  diag: FirebaseTokenDiagnostics
): void {
  // Strictly logs claim validity flags only — NEVER logs or exposes the raw token string
  console.info(`[FLICK Auth] ${context}`, {
    hasToken: diag.hasToken,
    isJwtFormat: diag.isJwtFormat,
    issValid: diag.issValid,
    audValid: diag.audValid,
    subValid: diag.subValid,
    expValid: diag.expValid,
    hasAuthenticatedRoleClaim: diag.hasAuthenticatedRoleClaim,
    roleClaim: diag.roleClaim,
    expiresInSeconds: diag.expiresInSeconds,
  });
}

let lastRoleRefreshAttemptByUid = new Map<string, number>();

function decodeJwtSubject(token: string | null | undefined): string | null {
  if (!token) return null;
  const claims = decodeFirebaseJwtClaims(token.trim());
  return claims && typeof claims.sub === 'string' && claims.sub.trim() ? claims.sub.trim() : null;
}

export function setSupabaseBridgeToken(token: string | null, _expiresAt = 0): void {
  if (!token) {
    bridgeToken = null;
    if (supabase) {
      void supabase.realtime.setAuth(null);
    }
    return;
  }

  // Never overwrite a valid bridgeToken that already carries role="authenticated"
  // with an older cached token for the same user that lacks role="authenticated".
  if (bridgeToken && bridgeToken !== token) {
    const curDiag = inspectFirebaseIdTokenClaims(bridgeToken, 15_000);
    const nextDiag = inspectFirebaseIdTokenClaims(token, 5_000);
    const curSub = decodeJwtSubject(bridgeToken);
    const nextSub = decodeJwtSubject(token);
    if (
      curSub &&
      nextSub &&
      curSub === nextSub &&
      curDiag.expValid &&
      curDiag.hasAuthenticatedRoleClaim &&
      !nextDiag.hasAuthenticatedRoleClaim
    ) {
      return;
    }
  }

  bridgeToken = token;
  if (supabase) {
    void supabase.realtime.setAuth(token);
  }
}

export function clearSupabaseBridgeToken(): void {
  bridgeToken = null;
  inFlightForceRefresh = null;
  lastRoleRefreshAttemptByUid.clear();
  if (supabase) {
    void supabase.realtime.setAuth(null);
  }
}

export async function getFreshFirebaseIdToken(forceRefresh = false): Promise<string | null> {
  let activeAuth = firebaseAuth;
  let activeSlot = '[DEFAULT]';
  let multiMod: typeof import('./multiAccountAuth') | null = null;
  try {
    multiMod = await import('./multiAccountAuth');
    activeSlot = multiMod.readActiveAccountAppName();
    activeAuth = multiMod.getActiveFirebaseAuth() ?? firebaseAuth;
  } catch {
    activeAuth = firebaseAuth;
  }
  if (!activeAuth) {
    return null;
  }

  const waitReady = async (authObj: NonNullable<typeof firebaseAuth>, ms = 5_000) => {
    try {
      let readyTimer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        authObj.authStateReady(),
        new Promise<void>((resolve) => {
          readyTimer = setTimeout(resolve, ms);
        }),
      ]);
      if (readyTimer !== undefined) clearTimeout(readyTimer);
    } catch {
      // Continue and inspect currentUser safely
    }
  };

  await waitReady(activeAuth, 5_000);

  let fbUser = activeAuth.currentUser;
  // ONLY recover to [DEFAULT] when the secondary slot is genuinely orphaned (removed from saved accounts).
  // Never overwrite a valid saved secondary account slot back to [DEFAULT]!
  if (
    !fbUser &&
    firebaseAuth &&
    activeAuth !== firebaseAuth &&
    activeSlot !== '[DEFAULT]' &&
    multiMod &&
    !multiMod.hasSavedAccountForSlot(activeSlot)
  ) {
    await waitReady(firebaseAuth, 3_000);
    if (firebaseAuth.currentUser) {
      fbUser = firebaseAuth.currentUser;
      multiMod.setActiveAccountAppName(multiMod.DEFAULT_ACCOUNT_APP_NAME);
      multiMod.setActiveAccountUid(firebaseAuth.currentUser.uid);
    }
  }

  if (!fbUser) {
    bridgeToken = null;
    inFlightForceRefresh = null;
    return null;
  }

  // Wait for any concurrent forced refresh for this user to avoid stale-token races
  if (!forceRefresh && inFlightForceRefresh && inFlightForceRefresh.uid === fbUser.uid) {
    const shared = await inFlightForceRefresh.promise;
    if (shared) return shared;
  }

  if (!forceRefresh) {
    try {
      const cachedToken = await fbUser.getIdToken(false);
      const cachedDiag = inspectFirebaseIdTokenClaims(cachedToken, 60_000);
      const baseValid =
        cachedDiag.hasToken &&
        cachedDiag.isJwtFormat &&
        cachedDiag.issValid &&
        cachedDiag.audValid &&
        cachedDiag.subValid &&
        cachedDiag.expValid;

      if (baseValid && cachedDiag.hasAuthenticatedRoleClaim) {
        if (bridgeToken !== cachedToken) {
          setSupabaseBridgeToken(cachedToken);
        }
        return cachedToken;
      }

      // If we already hold a fresh bridgeToken for this user WITH role="authenticated", never downgrade
      if (bridgeToken && decodeJwtSubject(bridgeToken) === fbUser.uid) {
        const bridgeDiag = inspectFirebaseIdTokenClaims(bridgeToken, 15_000);
        if (
          bridgeDiag.issValid &&
          bridgeDiag.audValid &&
          bridgeDiag.subValid &&
          bridgeDiag.expValid &&
          bridgeDiag.hasAuthenticatedRoleClaim
        ) {
          return bridgeToken;
        }
      }

      // Cached token lacks role="authenticated": attempt a rate-limited forced refresh once
      if (baseValid && !cachedDiag.hasAuthenticatedRoleClaim) {
        const lastAttempt = lastRoleRefreshAttemptByUid.get(fbUser.uid) ?? 0;
        if (Date.now() - lastAttempt < 15_000) {
          return cachedToken;
        }
      }
    } catch {
      // Fall through to forced refresh below
    }
  }

  if (inFlightForceRefresh && inFlightForceRefresh.uid === fbUser.uid) {
    return inFlightForceRefresh.promise;
  }

  lastRoleRefreshAttemptByUid.set(fbUser.uid, Date.now());
  const refreshPromise = (async (): Promise<string | null> => {
    try {
      const refreshedToken = await fbUser.getIdToken(true);
      if (isFirebaseIdTokenValid(refreshedToken, 5_000)) {
        setSupabaseBridgeToken(refreshedToken);
        return refreshedToken;
      }
    } catch {
      // Token refresh failed; do not return an expired token
    }
    return null;
  })();

  inFlightForceRefresh = { uid: fbUser.uid, promise: refreshPromise };
  try {
    return await refreshPromise;
  } finally {
    if (inFlightForceRefresh?.promise === refreshPromise) {
      inFlightForceRefresh = null;
    }
  }
}

function resolveRequestPath(input: RequestInfo | URL): string {
  try {
    const raw =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return new URL(raw, 'https://localhost').pathname;
  } catch {
    return 'unknown';
  }
}

const supabaseFetchWithDiagnostics: typeof fetch = async (input, init) => {
  const headers = new Headers(
    init?.headers ?? (input instanceof Request ? input.headers : undefined)
  );
  const authHeader = headers.get('Authorization') ?? '';
  const bearerValue = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  const fellBackToAnonKey = Boolean(bearerValue && activeAnonKey && bearerValue === activeAnonKey);
  const tokenClaims =
    bearerValue && !fellBackToAnonKey
      ? inspectFirebaseIdTokenClaims(bearerValue, 0)
      : inspectFirebaseIdTokenClaims(null, 0);
  const sentBearerJwt = Boolean(
    bearerValue && !fellBackToAnonKey && tokenClaims.hasToken && tokenClaims.isJwtFormat
  );

  const diagnostic: SupabaseRequestAuthDiagnostic = {
    path: resolveRequestPath(input),
    method: (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase(),
    hasApiKeyHeader: headers.has('apikey'),
    hasAuthorizationHeader: Boolean(authHeader),
    sentBearerJwt,
    fellBackToAnonKey,
    tokenClaims,
    httpStatus: null,
    timestamp: Date.now(),
  };

  lastSupabaseRequestDiagnostic = diagnostic;

  const controller = new AbortController();
  const externalSignal = init?.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal?.aborted) {
    controller.abort();
  } else if (externalSignal) {
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer =
    typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), 15_000)
      : setTimeout(() => controller.abort(), 15_000);

  try {
    const response = await fetch(input, {
      ...init,
      signal: controller.signal,
    });
    diagnostic.httpStatus = response.status;
    lastSupabaseRequestDiagnostic = diagnostic;
    return response;
  } catch (err) {
    diagnostic.httpStatus = 0;
    lastSupabaseRequestDiagnostic = diagnostic;
    throw new Error(formatNetworkFetchError(err, 'Supabase'));
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
};

function createConfiguredSupabaseClient(url: string, anonKey: string): SupabaseClient {
  const client = createClient(url, anonKey, {
    accessToken: () => getFreshFirebaseIdToken(false),
    global: {
      fetch: supabaseFetchWithDiagnostics,
    },
    realtime: {
      params: {
        eventsPerSecond: 10,
      },
    },
  });
  configuredSupabaseClients.add(client);
  if (bridgeToken) {
    void client.realtime.setAuth(bridgeToken);
  }
  return client;
}

function readCachedPublicSupabaseConfig(): { url: string; anonKey: string } | null {
  if (typeof window === 'undefined') return null;
  try {
    const cached = window.localStorage.getItem(PUBLIC_CONFIG_CACHE_KEY);
    if (!cached) return null;
    const parsed = JSON.parse(cached) as { url?: unknown; anonKey?: unknown };
    const url = typeof parsed.url === 'string' ? parsed.url.trim() : '';
    const anonKey = typeof parsed.anonKey === 'string' ? parsed.anonKey.trim() : '';
    if (isValidSupabaseUrl(url) && isValidAnonKey(anonKey)) {
      return { url, anonKey };
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function applyPublicSupabaseConfig(url: string, anonKey: string): boolean {
  if (!isValidSupabaseUrl(url) || !isValidAnonKey(anonKey)) {
    return false;
  }
  activeUrl = url;
  activeAnonKey = anonKey;
  supabase = createConfiguredSupabaseClient(url, anonKey);
  isSupabaseConfigured = true;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PUBLIC_CONFIG_CACHE_KEY, JSON.stringify({ url, anonKey }));
    } catch {
      // Ignore storage write errors
    }
  }
  return true;
}

const initialConfig = isSupabaseConfigured
  ? { url: activeUrl, anonKey: activeAnonKey }
  : readCachedPublicSupabaseConfig();

if (initialConfig && !isSupabaseConfigured) {
  activeUrl = initialConfig.url;
  activeAnonKey = initialConfig.anonKey;
  isSupabaseConfigured = true;
}

export let supabase: SupabaseClient | null =
  initialConfig && isValidSupabaseUrl(initialConfig.url) && isValidAnonKey(initialConfig.anonKey)
    ? createConfiguredSupabaseClient(initialConfig.url, initialConfig.anonKey)
    : null;

export async function initializeSupabaseFromRuntime(forceRetry = false): Promise<boolean> {
  if (isSupabaseConfigured && supabase && (!isNativeApp() || activeGoogleWebClientId)) {
    return true;
  }
  if (isNativeApp() && !getApiBaseUrl()) {
    return isSupabaseConfigured && Boolean(supabase);
  }
  if (runtimeInitPromise && !forceRetry) {
    return runtimeInitPromise;
  }

  runtimeInitPromise = (async () => {
    try {
      const res = await apiFetchWithRetry(
        '/api/public-config',
        {
          method: 'GET',
          headers: { Accept: 'application/json' },
        },
        { retries: 1, timeoutMs: 8_000, contextLabel: 'FLICK CHAT backend' }
      );
      if (!res.ok) return isSupabaseConfigured && Boolean(supabase);
      const body = (await res.json().catch(() => ({}))) as {
        supabaseUrl?: unknown;
        supabaseAnonKey?: unknown;
        googleWebClientId?: unknown;
      };
      if (typeof body.googleWebClientId === 'string' && body.googleWebClientId.trim()) {
        activeGoogleWebClientId = body.googleWebClientId.trim();
      }
      if (isSupabaseConfigured && supabase) {
        return true;
      }
      const url = typeof body.supabaseUrl === 'string' ? body.supabaseUrl.trim() : '';
      const anonKey = typeof body.supabaseAnonKey === 'string' ? body.supabaseAnonKey.trim() : '';
      return applyPublicSupabaseConfig(url, anonKey);
    } catch {
      return isSupabaseConfigured && Boolean(supabase);
    } finally {
      runtimeInitPromise = null;
    }
  })();

  return runtimeInitPromise;
}

export function isConfiguredSupabaseClient(
  client: SupabaseClient | null | undefined
): client is SupabaseClient {
  return Boolean(client && supabase && client === supabase && configuredSupabaseClients.has(client));
}

export function getLastSupabaseRequestDiagnostic(): SupabaseRequestAuthDiagnostic | null {
  return lastSupabaseRequestDiagnostic;
}
