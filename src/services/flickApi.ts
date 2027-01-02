import { FirebaseError } from 'firebase/app';
import { buildCanonicalInviteUrl } from '../lib/inviteLinks';
import {
  createUserWithEmailAndPassword,
  deleteUser,
  fetchSignInMethodsForEmail,
  getAdditionalUserInfo,
  getRedirectResult,
  GoogleAuthProvider,
  linkWithCredential,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updatePassword as firebaseUpdatePassword,
  updateProfile as firebaseUpdateProfile,
  type AuthCredential,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  apiFetchWithRetry,
  formatNetworkFetchError,
  getApiBaseUrl,
  isNativeApp,
} from '../lib/apiConfig';
import {
  isNativeAndroid,
  nativeGoogleSignIn,
  nativeGoogleSignOut,
  openNativeExternalAuthUrl,
} from '../lib/capacitorBridge';
import { dedupeById, dedupeByKey } from '../lib/dedupe';
import { perfDiagnostics } from '../lib/perfDiagnostics';
import { createRequestDeduper, createTtlCache } from '../lib/perfUtils';
import {
  cacheSignedUrl,
  DEFAULT_SIGNED_URL_TTL_SECONDS,
  invalidateCachedSignedUrl,
  lookupStorageRefForUrl,
  parseStorageRef,
  probeVideoFileMetadata,
  resolveStorageRefsBatch,
} from '../lib/videoMediaCache';
import { firebaseAuth, googleAuthProvider } from '../lib/firebase';
import { getActiveFirebaseAuth } from '../lib/multiAccountAuth';
import {
  computeActiveBoostCountByServer,
  computeServerBoostProgress,
} from '../lib/serverBoostConfig';

const workspaceRequestDeduper = createRequestDeduper();
const conversationsTtlCache = createTtlCache<{
  memberConversations: Conversation[];
  discoverPublicGroups: Conversation[];
}>(5_000);
const groupWorkspaceTtlCache = createTtlCache<GroupWorkspacePayload>(15_000);
const serverBoostOverviewTtlCache =
  createTtlCache<import('../types/flick').ServerBoostOverviewPayload>(15_000);
const mediaGifsTtlCache = createTtlCache<{
  trending: GifSearchItem[];
  custom: import('../types/flick').CustomMediaItem[];
  categories?: string[];
  klipyCategories?: KlipyCategoryItem[];
  providerConfigured: boolean;
  providerName: string | null;
  providerError?: string | null;
  customError?: string | null;
  migration023Applied: boolean;
}>(60_000);
const mediaStickersTtlCache = createTtlCache<{
  stickers: import('../types/flick').CustomMediaItem[];
  trending?: import('../types/flick').CustomMediaItem[];
  externalTrending?: GifSearchItem[];
  custom?: import('../types/flick').CustomMediaItem[];
  packs: string[];
  categories?: string[];
  klipyCategories?: KlipyCategoryItem[];
  providerConfigured?: boolean;
  providerName?: string | null;
  providerError?: string | null;
  customError?: string | null;
  migration023Applied: boolean;
}>(60_000);

export function invalidateServerBoostCache(groupId?: string): void {
  if (groupId) {
    serverBoostOverviewTtlCache.invalidate(groupId);
  } else {
    serverBoostOverviewTtlCache.clear();
  }
}

export function invalidateGroupWorkspaceCache(groupId?: string): void {
  if (groupId) {
    groupWorkspaceTtlCache.invalidate(`${groupId}:lite`);
    groupWorkspaceTtlCache.invalidate(`${groupId}:full`);
    serverBoostOverviewTtlCache.invalidate(groupId);
  } else {
    groupWorkspaceTtlCache.clear();
    serverBoostOverviewTtlCache.clear();
  }
}

export function invalidateConversationsCache(userId?: string): void {
  if (userId) {
    conversationsTtlCache.invalidate(userId);
  } else {
    conversationsTtlCache.clear();
  }
}

export function invalidateWorkspaceCaches(): void {
  workspaceRequestDeduper.clear();
  conversationsTtlCache.clear();
  groupWorkspaceTtlCache.clear();
  serverBoostOverviewTtlCache.clear();
}
import {
  clearSupabaseBridgeToken,
  getFreshFirebaseIdToken,
  getGoogleWebClientId,
  getLastSupabaseRequestDiagnostic,
  initializeSupabaseFromRuntime,
  inspectFirebaseIdTokenClaims,
  isConfiguredSupabaseClient,
  isSupabaseConfigured,
  logSafeFirebaseTokenDiagnostics,
  setSupabaseBridgeToken,
  supabase,
  type FirebaseTokenDiagnostics,
  type SupabaseRequestAuthDiagnostic,
} from '../lib/supabase';
import {
  generateCollisionResistantSuffix,
  isSafeMediaUrl,
  isValidEmail,
  resolveSafeImageContentType,
  sanitizeUsernameSearchQuery,
  validateAttachmentFile,
  validateDateOfBirth,
  validatePasswordStrength,
  validateUsername,
  validateUsernameSearchQuery,
} from '../lib/validation';
import type {
  AppNotification,
  AvatarDecoration,
  ChannelDetailsResponse,
  ChannelDetailsTab,
  ChannelNotifyLevel,
  ChannelThreadItem,
  CommunityAnnouncement,
  CommunityBoost,
  CommunityEvent,
  CommunityExpression,
  CommunityTemplateType,
  Conversation,
  ConversationMember,
  DmMessageRequest,
  Friendship,
  GamingEvent,
  GenderOption,
  GroupCategory,
  GroupChannel,
  GroupChannelType,
  GroupInvite,
  GroupPermissions,
  GroupReport,
  GroupRole,
  GroupRoleDef,
  GroupSecurityAlert,
  GroupWorkspacePayload,
  MemberDetailProfileResponse,
  Message,
  MessageReaction,
  PlatformBanNotice,
  PlatformMuteNotice,
  Profile,
  ReportTargetType,
  ReportWorkflowStatus,
  ShopStatePayload,
  TeamRecruitment,
  UserDecoration,
  UserStatus,
  VoiceParticipant,
} from '../types/flick';
import type {
  ChannelPermissionKey,
  ChannelPermissionOverrideRecord,
  ChannelPermissionOverridesMap,
  EvaluatedChannelPermissions,
  PermissionOverrideState,
} from '../lib/channelPermissions';

function assertConfiguredSupabaseClient(
  client: NonNullable<typeof supabase> | null | undefined
): NonNullable<typeof supabase> {
  if (!client) {
    throw new Error(
      'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.'
    );
  }
  if (!isConfiguredSupabaseClient(client)) {
    throw new Error(
      'Wrong Supabase client detected: expected the single configured Firebase Third-Party Auth client (with accessToken callback), not an anon-only or duplicate client.'
    );
  }
  return client;
}

function requireSupabaseClient() {
  return assertConfiguredSupabaseClient(supabase);
}

function requireFirebaseAuth() {
  const active = getActiveFirebaseAuth() ?? firebaseAuth;
  if (!active) {
    throw new Error('Firebase Authentication is not configured.');
  }
  return active;
}

export type AuthConflictKind =
  | 'google_account_exists'
  | 'email_account_exists'
  | 'link_google_to_password'
  | 'account_not_found'
  | 'wrong_password';

export class AuthAccountConflictError extends Error {
  kind: AuthConflictKind;
  email: string;
  existingMethods: string[];
  /** Held strictly in JS memory for immediate secure linking; never persisted to storage. */
  pendingCredential: AuthCredential | null;

  constructor(params: {
    kind: AuthConflictKind;
    email: string;
    message: string;
    existingMethods?: string[];
    pendingCredential?: AuthCredential | null;
  }) {
    super(params.message);
    this.name = 'AuthAccountConflictError';
    this.kind = params.kind;
    this.email = params.email;
    this.existingMethods = params.existingMethods ?? [];
    this.pendingCredential = params.pendingCredential ?? null;
  }
}

export interface SignInMethodsResolution {
  methods: string[];
  authoritative: boolean;
  exists: boolean | null;
}

export async function resolveSignInMethodsDetailed(
  email: string
): Promise<SignInMethodsResolution> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!isValidEmail(normalizedEmail)) {
    return { methods: [], authoritative: false, exists: null };
  }

  if (firebaseAuth) {
    try {
      const methods = await fetchSignInMethodsForEmail(firebaseAuth, normalizedEmail);
      if (Array.isArray(methods) && methods.length > 0) {
        return { methods, authoritative: true, exists: true };
      }
    } catch {
      // Fall through to backend authoritative provider check
    }
  }

  try {
    const res = await apiFetchWithRetry(
      '/api/auth/resolve-providers',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ email: normalizedEmail }),
      },
      { retries: 0, timeoutMs: 5_000, contextLabel: 'FLICK CHAT auth check' }
    );
    if (!res.ok) {
      return { methods: [], authoritative: false, exists: null };
    }
    const body = (await res.json().catch(() => ({}))) as {
      authoritative?: unknown;
      exists?: unknown;
      providers?: unknown;
    };
    if (body.authoritative === true && typeof body.exists === 'boolean' && Array.isArray(body.providers)) {
      const methods = body.providers.filter((p): p is string => typeof p === 'string' && p.length > 0);
      return {
        methods,
        authoritative: true,
        exists: body.exists,
      };
    }
  } catch {
    // Ignore transient lookup failure and fall back safely
  }

  return { methods: [], authoritative: false, exists: null };
}

export async function resolveSignInMethods(email: string): Promise<string[]> {
  const resolved = await resolveSignInMethodsDetailed(email);
  return resolved.methods;
}

function extractConflictEmail(err: unknown, fallbackEmail?: string | null): string {
  if (err && typeof err === 'object' && 'customData' in err) {
    const customData = (err as { customData?: { email?: unknown } }).customData;
    if (typeof customData?.email === 'string' && customData.email.trim()) {
      return customData.email.trim().toLowerCase();
    }
  }
  return (fallbackEmail ?? '').trim().toLowerCase();
}

export function formatFirebaseAuthError(err: unknown): string {
  if (err instanceof AuthAccountConflictError) {
    return err.message;
  }
  if (err instanceof FirebaseError) {
    switch (err.code) {
      case 'auth/wrong-password':
        return 'Incorrect password. Please try again or tap "Forgot password?" to reset it.';
      case 'auth/user-not-found':
        return 'No account was found for this email. Tap "Create Account" to sign up.';
      case 'auth/invalid-credential':
        return 'Incorrect email or password. If this account was created with Google, tap "Continue with Google" instead.';
      case 'auth/account-exists-with-different-credential':
        return 'An account with this email already exists using a different sign-in method. Sign in with your existing password to link Google.';
      case 'auth/credential-already-in-use':
        return 'This Google account is already linked to another FLICK CHAT account.';
      case 'auth/provider-already-linked':
        return 'This Google account is already linked to your profile.';
      case 'auth/user-disabled':
        return 'This account has been disabled. Contact support for help.';
      case 'auth/email-already-in-use':
        return 'An account with this email already exists. Log in, continue with Google, or reset your password.';
      case 'auth/invalid-email':
        return 'Please enter a valid email address.';
      case 'auth/weak-password':
        return 'Password is too weak. Use at least 8 characters with letters and numbers.';
      case 'auth/too-many-requests':
        return 'Too many attempts. Please wait a moment and try again.';
      case 'auth/popup-closed-by-user':
      case 'auth/cancelled-popup-request':
        return 'Google sign-in was cancelled.';
      case 'auth/requires-recent-login':
        return 'For your security, please log out and log back in before performing this action.';
      case 'auth/network-request-failed':
        return 'Network error while contacting Firebase Authentication.';
      case 'auth/unauthorized-domain':
        return 'This app origin is not listed under Firebase Authentication Authorized Domains.';
      case 'auth/operation-not-supported-in-this-environment':
        return 'This sign-in method is not supported in this mobile WebView. Use Email & Password to sign in.';
      case 'auth/operation-not-allowed':
        return 'This sign-in method is not enabled in Firebase Authentication Console yet.';
      case 'auth/internal-error':
        return 'Google sign-in popup could not complete in this browser view (often caused by embedded preview storage/cookie restrictions). Open FLICK CHAT in a new tab, allow popups/third-party cookies, or sign in with Email & Password.';
      default:
        return err.message || 'Authentication error occurred.';
    }
  }
  return err instanceof Error
    ? err.message
    : err &&
        typeof err === 'object' &&
        'message' in err &&
        typeof (err as { message?: unknown }).message === 'string' &&
        (err as { message: string }).message.trim()
      ? (err as { message: string }).message.trim()
      : 'Authentication error occurred.';
}

export interface UploadDiagnostics {
  firebaseUid: string | null;
  resolvedProfileId: string | null;
  bucket: 'avatars' | 'banners' | 'group-assets';
  uploadPath: string;
  httpStatus: number | string | null;
  supabaseCode: string | null;
  supabaseMessage: string;
}

export class StorageUploadError extends Error {
  diagnostics: UploadDiagnostics;

  constructor(message: string, diagnostics: UploadDiagnostics) {
    super(message);
    this.name = 'StorageUploadError';
    this.diagnostics = diagnostics;
  }
}

export function extractApiErrorMessage(err: unknown, fallback = 'Operation failed.'): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  if (err && typeof err === 'object') {
    const obj = err as {
      message?: unknown;
      error?: unknown;
      code?: unknown;
      statusCode?: unknown;
      details?: unknown;
      hint?: unknown;
    };
    const msg =
      typeof obj.message === 'string' && obj.message.trim()
        ? obj.message.trim()
        : typeof obj.error === 'string' && obj.error.trim()
        ? obj.error.trim()
        : '';
    const code =
      typeof obj.code === 'string' && obj.code.trim()
        ? obj.code.trim()
        : typeof obj.statusCode === 'string' || typeof obj.statusCode === 'number'
        ? String(obj.statusCode)
        : '';
    const details = typeof obj.details === 'string' && obj.details.trim() ? obj.details.trim() : '';
    const hint = typeof obj.hint === 'string' && obj.hint.trim() ? obj.hint.trim() : '';
    if (msg) {
      return `${code ? `[${code}] ` : ''}${msg}${details ? ` (${details})` : ''}${hint ? ` — ${hint}` : ''}`;
    }
  }
  return fallback;
}

export interface UsernameCheckResult {
  valid: boolean;
  available: boolean;
  normalized: string;
  reason: string | null;
  suggestions: string[];
}

export async function checkUsernameAvailability(
  username: string,
  signal?: AbortSignal
): Promise<UsernameCheckResult> {
  const localErr = validateUsername(username);
  if (localErr) {
    return {
      valid: false,
      available: false,
      normalized: '',
      reason: localErr,
      suggestions: [],
    };
  }

  try {
    const res = await apiFetchWithRetry(
      `/api/auth/username-check?username=${encodeURIComponent(username)}`,
      { method: 'GET', signal, headers: { Accept: 'application/json' } },
      { retries: 1, timeoutMs: 10_000, contextLabel: 'FLICK CHAT backend' }
    );
    const data = (await res.json().catch(() => ({}))) as Partial<UsernameCheckResult> & {
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error || 'Unable to verify username availability.');
    }
    return {
      valid: Boolean(data.valid),
      available: Boolean(data.available),
      normalized: typeof data.normalized === 'string' ? data.normalized : username,
      reason: typeof data.reason === 'string' ? data.reason : null,
      suggestions: Array.isArray(data.suggestions) ? data.suggestions.slice(0, 5) : [],
    };
  } catch (err) {
    if (signal?.aborted) {
      throw err;
    }
    throw new Error(formatNetworkFetchError(err, 'FLICK CHAT backend'));
  }
}

export function formatWorkspaceAuthError(
  err: unknown,
  priorClaimError?: string | null
): string {
  const reqDiag = getLastSupabaseRequestDiagnostic();
  const baseMsg = extractApiErrorMessage(err, 'Unable to verify session with backend.');
  const errCode =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';

  if (errCode === '42501' || baseMsg.toLowerCase().includes('permission denied')) {
    const tokenDiag = reqDiag?.tokenClaims ?? inspectFirebaseIdTokenClaims(null, 0);
    const diagMsg = buildSupabaseAuthDiagnosticError(err, 'get_my_firebase_uid', {
      configuredClient: isConfiguredSupabaseClient(supabase),
      hasFirebaseUser: Boolean(firebaseAuth?.currentUser),
      tokenDiag,
      requestDiag: reqDiag,
    });
    if (priorClaimError && !diagMsg.includes(priorClaimError)) {
      return `${priorClaimError} (${diagMsg})`;
    }
    return diagMsg;
  }

  return priorClaimError && baseMsg === 'Unable to verify session with backend.'
    ? priorClaimError
    : baseMsg;
}

export const CACHED_PROFILE_KEY = 'flick_cached_profile_v1';

interface CachedProfileEntry {
  firebaseUid: string;
  profile: Profile;
  cachedAt: number;
}

/**
 * Persists a non-secret display profile snapshot keyed strictly by the verified
 * Firebase Auth UID so cold-boot reopen does not flash the login screen while
 * the backend session refreshes.
 */
export function saveCachedProfile(firebaseUid: string, profile: Profile): void {
  if (typeof window === 'undefined' || !firebaseUid || !profile?.id) return;
  if (profile.firebase_uid && profile.firebase_uid !== firebaseUid) return;
  try {
    const entry: CachedProfileEntry = {
      firebaseUid,
      profile: normalizeClientProfile(profile),
      cachedAt: Date.now(),
    };
    window.localStorage.setItem(CACHED_PROFILE_KEY, JSON.stringify(entry));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function readCachedProfile(firebaseUid: string): Profile | null {
  if (typeof window === 'undefined' || !firebaseUid) return null;
  try {
    const raw = window.localStorage.getItem(CACHED_PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedProfileEntry> | null;
    if (
      !parsed ||
      parsed.firebaseUid !== firebaseUid ||
      !parsed.profile ||
      typeof parsed.profile.id !== 'string' ||
      !parsed.profile.id.trim()
    ) {
      return null;
    }
    if (parsed.profile.firebase_uid && parsed.profile.firebase_uid !== firebaseUid) {
      return null;
    }
    return normalizeClientProfile(parsed.profile);
  } catch {
    return null;
  }
}

export function clearCachedProfile(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(CACHED_PROFILE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export class AccountBannedError extends Error {
  public readonly code = 'ACCOUNT_BANNED';
  public readonly ban: PlatformBanNotice;
  constructor(message: string, ban: PlatformBanNotice) {
    super(message);
    this.name = 'AccountBannedError';
    this.ban = ban;
  }
}

type SyncedFirebaseSessionResult = {
  profile: Profile;
  moderation?: { ban: PlatformBanNotice; mute: PlatformMuteNotice };
  linkedExisting: boolean;
  tokenRoleClaim: string | null;
  hasAuthenticatedRoleClaim: boolean;
  claimError: string | null;
};

const inFlightSessionSyncByUid = new Map<string, Promise<SyncedFirebaseSessionResult>>();

function hasExplicitProfileMetadata(
  options?: {
    displayName?: string;
    username?: string;
    gender?: GenderOption;
    dateOfBirth?: string;
    country?: string;
    countryCode?: string;
    avatarUrl?: string;
  }
): boolean {
  if (!options) return false;
  return Boolean(
    options.displayName ||
      options.username ||
      options.gender ||
      options.dateOfBirth ||
      options.country ||
      options.countryCode ||
      options.avatarUrl
  );
}

export async function syncFirebaseSessionWithBackend(
  fbUser: FirebaseUser,
  options?: {
    displayName?: string;
    username?: string;
    gender?: GenderOption;
    dateOfBirth?: string;
    country?: string;
    countryCode?: string;
    avatarUrl?: string;
  }
): Promise<SyncedFirebaseSessionResult> {
  const canDedupe = !hasExplicitProfileMetadata(options);
  if (canDedupe) {
    const existing = inFlightSessionSyncByUid.get(fbUser.uid);
    if (existing) {
      return existing;
    }
  }

  const runSync = async (): Promise<SyncedFirebaseSessionResult> => {
    if (!isSupabaseConfigured) {
      await initializeSupabaseFromRuntime();
    }

    const idToken =
      (await getFreshFirebaseIdToken(false)) ?? (await fbUser.getIdToken(false));
    const initialDiag = inspectFirebaseIdTokenClaims(idToken, 5_000);

    const response = await apiFetchWithRetry(
      '/api/auth/session',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          displayName: options?.displayName,
          username: options?.username,
          gender: options?.gender,
          dateOfBirth: options?.dateOfBirth,
          country: options?.country,
          countryCode: options?.countryCode,
          avatarUrl: options?.avatarUrl,
        }),
      },
      { retries: 1, timeoutMs: 15_000, contextLabel: 'FLICK CHAT backend' }
    );

    const data = (await response.json().catch(() => ({}))) as {
      profile?: Profile;
      moderation?: { ban: PlatformBanNotice; mute: PlatformMuteNotice };
      code?: string;
      ban?: PlatformBanNotice;
      supabaseAccessToken?: string;
      expiresAt?: number;
      linkedExisting?: boolean;
      hasAuthenticatedRoleClaim?: boolean;
      customRoleClaimAssigned?: boolean;
      needsTokenRefresh?: boolean;
      adminCredentialConfigured?: boolean;
      claimError?: string | null;
      error?: string;
    };

    if (response.status === 403 && data.code === 'ACCOUNT_BANNED' && data.ban) {
      clearCachedProfile();
      throw new AccountBannedError(
        data.error || data.ban.reason || 'Your account has been banned or suspended.',
        data.ban
      );
    }

    if (!response.ok || !data.profile || !data.supabaseAccessToken) {
      throw new Error(
        data.error || 'Failed to verify Firebase session with the FLICK CHAT backend.'
      );
    }

    let activeToken: string | null = idToken;
    let finalDiag = initialDiag;

    // Force-refresh Firebase ID token whenever the backend assigned or confirmed role="authenticated"
    // while the cached client token did not yet include it.
    if (
      data.customRoleClaimAssigned ||
      data.needsTokenRefresh ||
      (!initialDiag.hasAuthenticatedRoleClaim && data.hasAuthenticatedRoleClaim)
    ) {
      activeToken = (await getFreshFirebaseIdToken(true)) ?? (await fbUser.getIdToken(true));
      finalDiag = inspectFirebaseIdTokenClaims(activeToken, 5_000);

      // Retry once after brief delay if Firebase STS propagation lagged right after setCustomUserClaims
      if (!finalDiag.hasAuthenticatedRoleClaim && data.hasAuthenticatedRoleClaim) {
        await new Promise((resolve) => setTimeout(resolve, 350));
        activeToken = (await getFreshFirebaseIdToken(true)) ?? (await fbUser.getIdToken(true));
        finalDiag = inspectFirebaseIdTokenClaims(activeToken, 5_000);
      }

      logSafeFirebaseTokenDiagnostics('Post-claim force-refreshed Firebase ID token', finalDiag);
    } else {
      setSupabaseBridgeToken(
        idToken,
        data.expiresAt ?? Date.now() + 50 * 60_000
      );
      logSafeFirebaseTokenDiagnostics('Verified Firebase ID token', finalDiag);
    }

    if (activeToken && finalDiag.hasAuthenticatedRoleClaim) {
      setSupabaseBridgeToken(activeToken, data.expiresAt ?? Date.now() + 50 * 60_000);
    }

    saveCachedProfile(fbUser.uid, data.profile);
    primePublicProfileCache([data.profile]);

    return {
      profile: data.profile,
      moderation: data.moderation,
      linkedExisting: Boolean(data.linkedExisting),
      tokenRoleClaim: finalDiag.roleClaim,
      hasAuthenticatedRoleClaim: finalDiag.hasAuthenticatedRoleClaim,
      claimError: data.claimError ?? null,
    };
  };

  if (!canDedupe) {
    return runSync();
  }

  const promise = runSync().finally(() => {
    inFlightSessionSyncByUid.delete(fbUser.uid);
  });
  inFlightSessionSyncByUid.set(fbUser.uid, promise);
  return promise;
}

export async function signUpWithEmail(params: {
  email: string;
  password: string;
  confirmPassword: string;
  displayName: string;
  username: string;
  dateOfBirth?: string;
  country?: string;
  countryCode?: string;
  avatarFile?: File | null;
  gender?: GenderOption;
}): Promise<{ profile: Profile; firebaseUser: FirebaseUser }> {
  const auth = requireFirebaseAuth();
  const displayName = params.displayName.trim();
  if (displayName.length < 2 || displayName.length > 32) {
    throw new Error('Name must be between 2 and 32 characters.');
  }
  if (params.dateOfBirth !== undefined && params.dateOfBirth.trim() !== '') {
    const dobErr = validateDateOfBirth(params.dateOfBirth);
    if (dobErr) {
      throw new Error(dobErr);
    }
  }
  const usernameErr = validateUsername(params.username);
  if (usernameErr) {
    throw new Error(usernameErr);
  }
  if (!isValidEmail(params.email)) {
    throw new Error('Please enter a valid email address.');
  }
  const pwErr = validatePasswordStrength(params.password);
  if (pwErr) throw new Error(pwErr);
  if (params.password !== params.confirmPassword) {
    throw new Error('Passwords do not match.');
  }
  if (params.avatarFile) {
    const fileCheck = validateAttachmentFile(params.avatarFile, 'avatar');
    if (!fileCheck.ok) {
      throw new Error(fileCheck.error);
    }
  }

  const normalizedEmail = params.email.trim().toLowerCase();

  // Check if an account already exists with this email before creating Firebase user
  const existingMethods = await resolveSignInMethods(normalizedEmail);
  if (existingMethods.length > 0) {
    if (existingMethods.includes('google.com') && !existingMethods.includes('password')) {
      throw new AuthAccountConflictError({
        kind: 'google_account_exists',
        email: normalizedEmail,
        existingMethods,
        message:
          'An account with this email already exists via Google. Tap "Continue with Google" to sign in.',
      });
    }
    throw new AuthAccountConflictError({
      kind: 'email_account_exists',
      email: normalizedEmail,
      existingMethods,
      message:
        'An account with this email already exists. Log in with your password or reset it.',
    });
  }

  // Verify username availability against the actual database before creating Firebase Auth user
  const availability = await checkUsernameAvailability(params.username);
  if (!availability.valid) {
    throw new Error(availability.reason || 'Invalid username.');
  }
  if (!availability.available) {
    throw new Error('This username is already taken. Choose one of the suggestions.');
  }

  try {
    const credential = await createUserWithEmailAndPassword(
      auth,
      normalizedEmail,
      params.password
    );
    let profileCreated = false;
    try {
      await firebaseUpdateProfile(credential.user, { displayName });
      const synced = await syncFirebaseSessionWithBackend(credential.user, {
        displayName,
        username: availability.normalized,
        dateOfBirth: params.dateOfBirth?.trim() || undefined,
        country: params.country?.trim() || undefined,
        countryCode: params.countryCode?.trim().toUpperCase() || undefined,
        gender: params.gender ?? 'prefer_not_to_say',
      });
      profileCreated = true;

      let finalProfile = synced.profile;
      if (params.avatarFile) {
        const avatarUrl = await uploadPublicAsset('avatars', finalProfile.id, params.avatarFile);
        finalProfile = await updateMyProfile(finalProfile.id, { avatar_url: avatarUrl });
        await firebaseUpdateProfile(credential.user, { photoURL: avatarUrl }).catch(() => {});
      }

      return { profile: finalProfile, firebaseUser: credential.user };
    } catch (syncErr) {
      if (profileCreated) {
        const idToken = await credential.user.getIdToken().catch(() => null);
        if (idToken) {
          await apiFetchWithRetry(
            '/api/auth/account',
            {
              method: 'DELETE',
              headers: { Authorization: `Bearer ${idToken}` },
            },
            { retries: 0, timeoutMs: 8_000 }
          ).catch(() => {});
        }
      }
      await deleteUser(credential.user).catch(() => {});
      clearSupabaseBridgeToken();
      throw syncErr;
    }
  } catch (err) {
    if (err instanceof AuthAccountConflictError) throw err;
    if (err instanceof FirebaseError && err.code === 'auth/email-already-in-use') {
      const methods = await resolveSignInMethods(normalizedEmail);
      if (methods.includes('google.com') && !methods.includes('password')) {
        throw new AuthAccountConflictError({
          kind: 'google_account_exists',
          email: normalizedEmail,
          existingMethods: methods,
          message:
            'An account with this email already exists via Google. Tap "Continue with Google" to sign in.',
        });
      }
      throw new AuthAccountConflictError({
        kind: 'email_account_exists',
        email: normalizedEmail,
        existingMethods: methods,
        message:
          'An account with this email already exists. Log in, continue with Google, or reset your password.',
      });
    }
    throw new Error(formatNetworkFetchError(formatFirebaseAuthError(err), 'FLICK CHAT backend'));
  }
}

export async function signInWithEmail(
  email: string,
  password: string
): Promise<{ profile: Profile; firebaseUser: FirebaseUser }> {
  const auth = requireFirebaseAuth();
  if (!isValidEmail(email)) {
    throw new Error('Please enter a valid account email.');
  }
  if (!password) {
    throw new Error('Please enter your account password.');
  }

  const normalizedEmail = email.trim().toLowerCase();
  if (!isSupabaseConfigured) {
    await initializeSupabaseFromRuntime(true);
  }
  try {
    const credential = await signInWithEmailAndPassword(auth, normalizedEmail, password);
    const synced = await syncFirebaseSessionWithBackend(credential.user);
    return { profile: synced.profile, firebaseUser: credential.user };
  } catch (err) {
    if (err instanceof AuthAccountConflictError) throw err;
    if (
      err instanceof FirebaseError &&
      (err.code === 'auth/invalid-credential' ||
        err.code === 'auth/wrong-password' ||
        err.code === 'auth/user-not-found')
    ) {
      const resolved = await resolveSignInMethodsDetailed(normalizedEmail);
      if (resolved.methods.includes('google.com') && !resolved.methods.includes('password')) {
        throw new AuthAccountConflictError({
          kind: 'google_account_exists',
          email: normalizedEmail,
          existingMethods: resolved.methods,
          message:
            'This email is registered with Google. Tap "Continue with Google" to sign in.',
        });
      }
      if (resolved.authoritative && resolved.exists === false) {
        throw new AuthAccountConflictError({
          kind: 'account_not_found',
          email: normalizedEmail,
          existingMethods: [],
          message: 'No account was found for this email. Tap "Create Account" to sign up.',
        });
      }
      if (resolved.authoritative && resolved.exists === true && resolved.methods.includes('password')) {
        throw new AuthAccountConflictError({
          kind: 'wrong_password',
          email: normalizedEmail,
          existingMethods: resolved.methods,
          message: 'Incorrect password. Please try again or tap "Forgot password?" to reset it.',
        });
      }
    }
    throw new Error(formatNetworkFetchError(formatFirebaseAuthError(err), 'FLICK CHAT backend'));
  }
}

export async function linkPendingGoogleCredentialWithPassword(
  email: string,
  password: string,
  pendingCredential: AuthCredential
): Promise<{ profile: Profile; firebaseUser: FirebaseUser }> {
  const auth = requireFirebaseAuth();
  const normalizedEmail = email.trim().toLowerCase();
  if (!isValidEmail(normalizedEmail)) {
    throw new Error('Please enter a valid email address.');
  }
  if (!password) {
    throw new Error('Please enter your existing account password to link Google.');
  }
  if (!pendingCredential) {
    throw new Error('The Google sign-in session expired. Tap "Continue with Google" again.');
  }

  try {
    const emailCred = await signInWithEmailAndPassword(auth, normalizedEmail, password);
    try {
      await linkWithCredential(emailCred.user, pendingCredential);
    } catch (linkErr) {
      if (linkErr instanceof FirebaseError && linkErr.code === 'auth/provider-already-linked') {
        // Already linked to this exact account; continue to sync session normally
      } else {
        throw linkErr;
      }
    }
    const synced = await syncFirebaseSessionWithBackend(emailCred.user);
    return { profile: synced.profile, firebaseUser: emailCred.user };
  } catch (err) {
    throw new Error(formatNetworkFetchError(formatFirebaseAuthError(err), 'FLICK CHAT backend'));
  }
}

export async function sendPasswordReset(email: string): Promise<void> {
  const auth = requireFirebaseAuth();
  if (!isValidEmail(email)) {
    throw new Error('Enter a valid email address to reset your password.');
  }
  try {
    const baseUrl = isNativeApp() ? getApiBaseUrl() : '';
    const resetContinueUrl = baseUrl ? `${baseUrl}/home` : `${window.location.origin}/home`;
    await sendPasswordResetEmail(auth, email.trim().toLowerCase(), {
      url: resetContinueUrl,
    });
  } catch (err) {
    throw new Error(formatFirebaseAuthError(err));
  }
}

export async function signInWithGoogle(): Promise<{
  profile: Profile | null;
  isNewUser: boolean;
  redirecting: boolean;
}> {
  const auth = requireFirebaseAuth();

  if (isNativeAndroid()) {
    let pendingNativeCredential: AuthCredential | null = null;
    let nativeEmail = '';
    try {
      await initializeSupabaseFromRuntime();
      const webClientId =
        getGoogleWebClientId() ||
        ((import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID as string | undefined)?.trim() ?? '') ||
        '41555563991-p3hutmcb9tprs5oeclq20c2nfojr3nu4.apps.googleusercontent.com';

      const nativeCred = await nativeGoogleSignIn(webClientId);
      const idToken = (nativeCred.idToken ?? '').trim();
      if (!idToken) {
        throw new Error('Google Sign-In did not return a valid ID token. Please try again.');
      }
      nativeEmail = (nativeCred.email ?? '').trim().toLowerCase();
      pendingNativeCredential = GoogleAuthProvider.credential(idToken);
      const result = await signInWithCredential(auth, pendingNativeCredential);
      const info = getAdditionalUserInfo(result);
      const synced = await syncFirebaseSessionWithBackend(result.user, {
        displayName: nativeCred.displayName || result.user.displayName || undefined,
        avatarUrl: nativeCred.photoUrl || result.user.photoURL || undefined,
      });
      return {
        profile: synced.profile,
        isNewUser: Boolean(info?.isNewUser),
        redirecting: false,
      };
    } catch (err) {
      if (err instanceof AuthAccountConflictError) throw err;

      if (
        err instanceof FirebaseError &&
        err.code === 'auth/account-exists-with-different-credential'
      ) {
        const conflictEmail = extractConflictEmail(err, nativeEmail);
        const existingMethods = conflictEmail ? await resolveSignInMethods(conflictEmail) : [];
        throw new AuthAccountConflictError({
          kind: 'link_google_to_password',
          email: conflictEmail,
          existingMethods,
          pendingCredential: pendingNativeCredential,
          message: conflictEmail
            ? `An account for ${conflictEmail} already exists with a password. Enter your password to sign in and link Google securely.`
            : 'An account with this email already exists with a password. Enter your password to sign in and link Google securely.',
        });
      }

      const errObj = err as { code?: unknown; message?: unknown };
      const code = typeof errObj?.code === 'string' ? errObj.code : '';
      const msg = err instanceof Error ? err.message : String(errObj?.message ?? '');

      const lowerMsg = msg.toLowerCase();
      const isGenuineCancellation =
        code === 'CANCELLED' &&
        !lowerMsg.includes('developer') &&
        !lowerMsg.includes('config') &&
        !lowerMsg.includes('10:') &&
        !lowerMsg.includes('16:') &&
        !lowerMsg.includes('28444') &&
        !lowerMsg.includes('12500') &&
        !lowerMsg.includes('reauth') &&
        !lowerMsg.includes('blocked') &&
        !lowerMsg.includes('sha') &&
        !lowerMsg.includes('client') &&
        !lowerMsg.includes('failed');

      if (isGenuineCancellation) {
        throw new Error('Google sign-in was cancelled.');
      }

      console.error('[GoogleAuth] Native Android Google Sign-In failure diagnostic:', {
        code,
        message: msg,
        timestamp: new Date().toISOString(),
      });

      throw new Error(formatNetworkFetchError(formatFirebaseAuthError(err), 'Google Sign-In'));
    }
  }

  try {
    const result = await signInWithPopup(auth, googleAuthProvider);
    const info = getAdditionalUserInfo(result);
    const synced = await syncFirebaseSessionWithBackend(result.user);
    return {
      profile: synced.profile,
      isNewUser: Boolean(info?.isNewUser),
      redirecting: false,
    };
  } catch (err) {
    if (err instanceof AuthAccountConflictError) throw err;
    if (err instanceof FirebaseError) {
      const embedded = isEmbeddedInIframe();
      const diag = {
        code: err.code,
        message: err.message,
        origin: typeof window !== 'undefined' ? window.location.origin : 'unknown',
        embedded,
      };

      const isExpectedPopupRestriction =
        err.code === 'auth/popup-blocked' ||
        err.code === 'auth/internal-error' ||
        err.code === 'auth/popup-closed-by-user' ||
        err.code === 'auth/cancelled-popup-request' ||
        err.code === 'auth/operation-not-supported-in-this-environment';

      if (isExpectedPopupRestriction) {
        console.warn('[FLICK GoogleAuth] Web popup sign-in interrupted:', diag);
      } else {
        console.error('[FLICK GoogleAuth] Web popup sign-in error:', diag);
      }

      if (err.code === 'auth/internal-error') {
        const current = auth.currentUser;
        const alreadyGoogle = Boolean(
          current && current.providerData.some((p) => p.providerId === 'google.com')
        );
        if (current && alreadyGoogle) {
          const synced = await syncFirebaseSessionWithBackend(current);
          return {
            profile: synced.profile,
            isNewUser: false,
            redirecting: false,
          };
        }
      }

      if (
        (err.code === 'auth/popup-blocked' || err.code === 'auth/internal-error') &&
        !embedded
      ) {
        try {
          markWebGoogleRedirectPending('redirect');
          await signInWithRedirect(auth, googleAuthProvider);
          return { profile: null, isNewUser: false, redirecting: true };
        } catch (redirectErr) {
          consumeWebGoogleRedirectPending();
          throw new Error(
            formatNetworkFetchError(formatFirebaseAuthError(redirectErr), 'FLICK CHAT backend')
          );
        }
      }

      if (err.code === 'auth/popup-blocked' && embedded) {
        throw new Error(
          'Your browser blocked the Google sign-in popup inside this preview window. Open FLICK CHAT in a new tab or sign in with Email & Password.'
        );
      }

      if (err.code === 'auth/account-exists-with-different-credential') {
        const pendingCredential = GoogleAuthProvider.credentialFromError(err);
        const conflictEmail = extractConflictEmail(err);
        const existingMethods = conflictEmail ? await resolveSignInMethods(conflictEmail) : [];
        throw new AuthAccountConflictError({
          kind: 'link_google_to_password',
          email: conflictEmail,
          existingMethods,
          pendingCredential,
          message: conflictEmail
            ? `An account for ${conflictEmail} already exists with a password. Enter your password to sign in and link Google securely.`
            : 'An account with this email already exists with a password. Enter your password to sign in and link Google securely.',
        });
      }
    }
    throw new Error(formatNetworkFetchError(formatFirebaseAuthError(err), 'FLICK CHAT backend'));
  }
}

function isEmbeddedInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

const WEB_GOOGLE_REDIRECT_PENDING_KEY = 'flick_web_google_redirect_pending';
const WEB_GOOGLE_REDIRECT_TTL_MS = 10 * 60 * 1000;

function markWebGoogleRedirectPending(mode: 'popup' | 'redirect'): void {
  if (typeof window === 'undefined') return;
  const payload = JSON.stringify({ mode, startedAt: Date.now() });
  try {
    window.sessionStorage.setItem(WEB_GOOGLE_REDIRECT_PENDING_KEY, payload);
  } catch {
    // Ignore storage errors
  }
  try {
    window.localStorage.setItem(WEB_GOOGLE_REDIRECT_PENDING_KEY, payload);
  } catch {
    // Ignore storage errors
  }
}

function consumeWebGoogleRedirectPending(): { mode: 'popup' | 'redirect'; startedAt: number } | null {
  if (typeof window === 'undefined') return null;
  let raw: string | null = null;
  try {
    raw = window.sessionStorage.getItem(WEB_GOOGLE_REDIRECT_PENDING_KEY);
    window.sessionStorage.removeItem(WEB_GOOGLE_REDIRECT_PENDING_KEY);
  } catch {
    // Ignore storage errors
  }
  try {
    const localRaw = window.localStorage.getItem(WEB_GOOGLE_REDIRECT_PENDING_KEY);
    window.localStorage.removeItem(WEB_GOOGLE_REDIRECT_PENDING_KEY);
    if (!raw) raw = localRaw;
  } catch {
    // Ignore storage errors
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { mode?: unknown; startedAt?: unknown };
    if (
      (parsed.mode === 'popup' || parsed.mode === 'redirect') &&
      typeof parsed.startedAt === 'number' &&
      Date.now() - parsed.startedAt >= 0 &&
      Date.now() - parsed.startedAt <= WEB_GOOGLE_REDIRECT_TTL_MS
    ) {
      return { mode: parsed.mode, startedAt: parsed.startedAt };
    }
  } catch {
    // Ignore malformed value
  }
  return null;
}

export async function consumeGoogleRedirectResult(): Promise<{
  user: FirebaseUser | null;
  isNewUser: boolean;
  conflict?: AuthAccountConflictError;
  errorMessage?: string;
} | null> {
  if (!firebaseAuth) return null;
  const pendingRedirect = consumeWebGoogleRedirectPending();
  try {
    if (typeof firebaseAuth.authStateReady === 'function') {
      await firebaseAuth.authStateReady().catch(() => {});
    }
    const result = await getRedirectResult(firebaseAuth);
    if (result) {
      console.info('[FLICK GoogleAuth] Web redirect result received:', {
        uid: result.user.uid,
        hadPendingFlag: Boolean(pendingRedirect),
      });
      const info = getAdditionalUserInfo(result);
      return {
        user: result.user,
        isNewUser: Boolean(info?.isNewUser),
      };
    }

    if (pendingRedirect) {
      const current = firebaseAuth.currentUser;
      const isGoogle = Boolean(
        current && current.providerData.some((p) => p.providerId === 'google.com')
      );
      console.warn('[FLICK GoogleAuth] getRedirectResult returned null after redirect attempt:', {
        mode: pendingRedirect.mode,
        hasCurrentUser: Boolean(current),
        isGoogleUser: isGoogle,
        origin: typeof window !== 'undefined' ? window.location.origin : 'unknown',
      });
      if (current && isGoogle) {
        return { user: current, isNewUser: false };
      }
      return {
        user: null,
        isNewUser: false,
        errorMessage:
          'Google sign-in did not return a session after redirecting back. Please allow popups/cookies in this browser and tap "Continue with Google" again.',
      };
    }
    return null;
  } catch (err) {
    console.error('[FLICK GoogleAuth] Web redirect completion error:', {
      code: err instanceof FirebaseError ? err.code : 'unknown',
      message: err instanceof Error ? err.message : String(err),
    });
    if (
      err instanceof FirebaseError &&
      err.code === 'auth/account-exists-with-different-credential'
    ) {
      const pendingCredential = GoogleAuthProvider.credentialFromError(err);
      const conflictEmail = extractConflictEmail(err);
      const existingMethods = conflictEmail ? await resolveSignInMethods(conflictEmail) : [];
      return {
        user: null,
        isNewUser: false,
        conflict: new AuthAccountConflictError({
          kind: 'link_google_to_password',
          email: conflictEmail,
          existingMethods,
          pendingCredential,
          message: conflictEmail
            ? `An account for ${conflictEmail} already exists with a password. Enter your password to sign in and link Google securely.`
            : 'An account with this email already exists with a password. Enter your password to sign in and link Google securely.',
        }),
      };
    }
    return {
      user: null,
      isNewUser: false,
      errorMessage:
        err instanceof FirebaseError
          ? `${formatFirebaseAuthError(err)} (${err.code})`
          : formatFirebaseAuthError(err),
    };
  }
}

const NATIVE_OAUTH_STATE_KEY = 'flick_native_oauth_state';

function generateOAuthStateToken(): string {
  const bytes = new Uint8Array(24);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function startNativeBrowserGoogleAuth(): Promise<void> {
  const state = generateOAuthStateToken();
  try {
    window.localStorage.setItem(NATIVE_OAUTH_STATE_KEY, state);
  } catch {
    throw new Error('Unable to store sign-in session state on device.');
  }
  const baseUrl = getApiBaseUrl() || 'https://flick-chat.ethiodeploy.app';
  const bridgeUrl = `${baseUrl.replace(/\/+$/, '')}/native-google-login?state=${encodeURIComponent(state)}`;
  const openedNative = await openNativeExternalAuthUrl(bridgeUrl);
  if (!openedNative) {
    // Fallback for older installed APKs without openExternalAuthUrl plugin method
    const popup = window.open(bridgeUrl, '_blank', 'noopener,noreferrer');
    if (!popup) {
      window.location.href = bridgeUrl;
    }
  }
}

export async function submitNativeBrowserGoogleHandoff(params: {
  state: string;
  idToken: string | null;
  accessToken: string | null;
  firebaseIdToken: string;
  isNewUser: boolean;
}): Promise<string> {
  const res = await apiFetchWithRetry(
    '/api/auth/native-handoff',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(params),
    },
    { retries: 0, timeoutMs: 10_000, contextLabel: 'FLICK CHAT Google handoff' }
  );
  const body = (await res.json().catch(() => ({}))) as { code?: unknown; error?: unknown };
  if (!res.ok || typeof body.code !== 'string' || !body.code) {
    throw new Error(typeof body.error === 'string' ? body.error : 'Unable to hand off Google sign-in.');
  }
  return body.code;
}

export async function completeNativeBrowserGoogleAuth(
  code: string,
  state: string
): Promise<{ profile: Profile; isNewUser: boolean }> {
  const auth = requireFirebaseAuth();
  let expectedState = '';
  try {
    expectedState = window.localStorage.getItem(NATIVE_OAUTH_STATE_KEY) ?? '';
    window.localStorage.removeItem(NATIVE_OAUTH_STATE_KEY);
  } catch {
    expectedState = '';
  }
  if (!expectedState || expectedState !== state) {
    throw new Error('Google sign-in session expired or did not match. Please try again.');
  }
  await initializeSupabaseFromRuntime(true);
  const res = await apiFetchWithRetry(
    '/api/auth/native-handoff/exchange',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ code, state }),
    },
    { retries: 0, timeoutMs: 10_000, contextLabel: 'FLICK CHAT Google exchange' }
  );
  const body = (await res.json().catch(() => ({}))) as {
    idToken?: unknown;
    accessToken?: unknown;
    customToken?: unknown;
    isNewUser?: unknown;
    error?: unknown;
  };
  if (!res.ok) {
    throw new Error(typeof body.error === 'string' ? body.error : 'Unable to finish Google sign-in.');
  }
  const idToken = typeof body.idToken === 'string' && body.idToken.trim() ? body.idToken.trim() : null;
  const accessToken =
    typeof body.accessToken === 'string' && body.accessToken.trim() ? body.accessToken.trim() : null;
  const customToken =
    typeof body.customToken === 'string' && body.customToken.trim() ? body.customToken.trim() : null;
  if (!idToken && !accessToken && !customToken) {
    throw new Error('Google sign-in returned no credentials. Please try again.');
  }
  const credential =
    idToken || accessToken ? GoogleAuthProvider.credential(idToken, accessToken) : null;
  try {
    const result = customToken
      ? await signInWithCustomToken(auth, customToken)
      : await signInWithCredential(auth, credential!);
    const info = getAdditionalUserInfo(result);
    const synced = await syncFirebaseSessionWithBackend(result.user);
    return {
      profile: synced.profile,
      isNewUser: Boolean(body.isNewUser || info?.isNewUser),
    };
  } catch (err) {
    if (
      err instanceof FirebaseError &&
      err.code === 'auth/account-exists-with-different-credential'
    ) {
      const conflictEmail = extractConflictEmail(err);
      const existingMethods = conflictEmail ? await resolveSignInMethods(conflictEmail) : [];
      throw new AuthAccountConflictError({
        kind: 'link_google_to_password',
        email: conflictEmail,
        existingMethods,
        pendingCredential: credential,
        message: conflictEmail
          ? `An account for ${conflictEmail} already exists with a password. Enter your password to sign in and link Google securely.`
          : 'An account with this email already exists with a password. Enter your password to sign in and link Google securely.',
      });
    }
    throw new Error(formatNetworkFetchError(formatFirebaseAuthError(err), 'Google Sign-In'));
  }
}

export async function signOutAccount(): Promise<void> {
  const auth = requireFirebaseAuth();
  try {
    if (auth.currentUser) {
      const idToken = await auth.currentUser.getIdToken();
      await apiFetchWithRetry(
        '/api/auth/presence',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ status: 'offline' }),
        },
        { retries: 0, timeoutMs: 6_000 }
      ).catch(() => {});
    }
  } finally {
    clearSupabaseBridgeToken();
    clearCachedProfile();
    await nativeGoogleSignOut();
    await signOut(auth);
  }
}

export async function updatePassword(newPassword: string): Promise<void> {
  const auth = requireFirebaseAuth();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('You must be signed in to update your password.');
  }
  const pwErr = validatePasswordStrength(newPassword);
  if (pwErr) throw new Error(pwErr);

  try {
    await firebaseUpdatePassword(user, newPassword);
  } catch (err) {
    throw new Error(formatFirebaseAuthError(err));
  }
}

export async function deleteMyAccount(): Promise<void> {
  const auth = requireFirebaseAuth();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required.');
  }

  const idToken = await user.getIdToken();
  const res = await apiFetchWithRetry(
    '/api/auth/account',
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    },
    { retries: 0, timeoutMs: 12_000 }
  );
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Failed to delete account data.');
  }

  try {
    await deleteUser(user);
  } catch {
    // If Firebase Admin already deleted the user server-side, client deleteUser may fail safely
  }
  clearSupabaseBridgeToken();
  clearCachedProfile();
  await nativeGoogleSignOut();
  await signOut(auth).catch(() => {});
}

function normalizeClientProfile(row: Profile): Profile {
  const prefs = row.notification_prefs as unknown as Record<string, unknown> | undefined;
  const shopPrefs =
    prefs && typeof prefs.shop === 'object' && prefs.shop !== null
      ? (prefs.shop as Record<string, unknown>)
      : undefined;
  const fallbackUsername =
    typeof prefs?.username === 'string' && prefs.username.trim() ? prefs.username.trim() : null;
  const rawCoins =
    typeof row.coins === 'number' && Number.isFinite(row.coins)
      ? row.coins
      : typeof shopPrefs?.coins === 'number' && Number.isFinite(shopPrefs.coins)
      ? shopPrefs.coins
      : 0;
  const rawShards =
    typeof row.shards === 'number' && Number.isFinite(row.shards)
      ? row.shards
      : typeof shopPrefs?.shards === 'number' && Number.isFinite(shopPrefs.shards)
      ? shopPrefs.shards
      : 0;
  const rawEquipped =
    typeof row.equipped_decoration_id === 'string' && row.equipped_decoration_id.trim()
      ? row.equipped_decoration_id.trim()
      : typeof shopPrefs?.equipped_decoration_id === 'string' &&
        shopPrefs.equipped_decoration_id.trim()
      ? shopPrefs.equipped_decoration_id.trim()
      : null;
  const rawProfileEffect =
    typeof row.equipped_profile_effect_id === 'string' && row.equipped_profile_effect_id.trim()
      ? row.equipped_profile_effect_id.trim()
      : typeof shopPrefs?.equipped_profile_effect_id === 'string' &&
        shopPrefs.equipped_profile_effect_id.trim()
      ? shopPrefs.equipped_profile_effect_id.trim()
      : null;
  const rawLastClaim =
    typeof row.last_coin_claim_at === 'string' && row.last_coin_claim_at.trim()
      ? row.last_coin_claim_at.trim()
      : typeof shopPrefs?.last_coin_claim_at === 'string' && shopPrefs.last_coin_claim_at.trim()
      ? shopPrefs.last_coin_claim_at.trim()
      : null;

  return {
    ...row,
    username: row.username?.trim() || fallbackUsername || null,
    coins: Math.max(0, Math.floor(rawCoins)),
    shards: Math.max(0, Math.floor(rawShards)),
    equipped_decoration_id: rawEquipped,
    equipped_profile_effect_id: rawProfileEffect,
    last_coin_claim_at: rawLastClaim,
    display_tag_type: row.display_tag_type ?? 'none',
    display_tag_label: row.display_tag_label ?? null,
    display_tag_bg: row.display_tag_bg ?? null,
    display_tag_color: row.display_tag_color ?? null,
    display_tag_icon: row.display_tag_icon ?? null,
    display_tag_show_icon:
      typeof row.display_tag_show_icon === 'boolean' ? row.display_tag_show_icon : true,
  };
}

export async function fetchMyProfile(userId: string): Promise<Profile | null> {
  return workspaceRequestDeduper.run(`profile:${userId}`, async () => {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single();
    if (error) {
      if (error.code === 'PGRST116') return null;
      throw error;
    }
    return normalizeClientProfile(data as Profile);
  });
}

export async function saveUserPreferencesFast(
  userId: string,
  patch: {
    status?: UserStatus;
    privacy_profile?: Profile['privacy_profile'];
    show_online_status?: boolean;
    notification_prefs?: Partial<Profile['notification_prefs']>;
  }
): Promise<Profile> {
  const fbUser = firebaseAuth?.currentUser;
  if (fbUser) {
    try {
      const idToken = await getFreshFirebaseIdToken(false) ?? (await fbUser.getIdToken());
      const res = await apiFetchWithRetry(
        '/api/settings/preferences',
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify(patch),
        },
        { retries: 1, timeoutMs: 8_000 }
      );
      const body = (await res.json().catch(() => ({}))) as { profile?: Profile; error?: string };
      if (res.ok && body.profile) {
        const normalized = normalizeClientProfile(body.profile);
        saveCachedProfile(fbUser.uid, normalized);
        primePublicProfileCache([normalized]);
        return normalized;
      }
      if (res.status >= 400 && res.status < 500 && body.error) {
        throw new Error(body.error);
      }
    } catch (err) {
      if (err instanceof Error && !err.message.includes('Network') && !err.message.includes('fetch')) {
        throw err;
      }
    }
  }
  return updateMyProfile(userId, patch as any);
}

export async function updateUserPreferences(
  userId: string,
  prefs: { preferred_language?: string; theme_mode?: 'dark' | 'light' }
): Promise<boolean> {
  if (!userId) return false;
  const patch: Record<string, string> = {};
  if (prefs.preferred_language) patch.preferred_language = prefs.preferred_language;
  if (prefs.theme_mode === 'dark' || prefs.theme_mode === 'light') {
    patch.theme_mode = prefs.theme_mode;
  }
  if (Object.keys(patch).length === 0) return true;
  try {
    const client = requireSupabaseClient();
    const { error } = await client.from('profiles').update(patch).eq('id', userId);
    if (error) {
      // Gracefully no-op if migration 036 hasn't been applied yet
      const code = (error as { code?: string }).code ?? '';
      if (code === '42703' || code === 'PGRST204') return false;
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function fetchUserProfile(userId: string): Promise<Profile | null> {
  if (!userId) return null;
  const client = requireSupabaseClient();
  try {
    const map = await fetchPublicProfilesMap(client, [userId]);
    const found = map.get(userId);
    if (found) return found;
  } catch {
    // Fallback below
  }
  const fbUser = firebaseAuth?.currentUser;
  if (fbUser) {
    try {
      const idToken = await fbUser.getIdToken();
      const res = await apiFetchWithRetry(
        `/api/users/profile/${encodeURIComponent(userId)}`,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${idToken}` },
        },
        { retries: 0, timeoutMs: 8_000 }
      );
      if (res.ok) {
        const body = (await res.json().catch(() => ({}))) as { user?: Profile };
        if (body.user) return normalizeClientProfile(body.user);
      }
    } catch {
      // Ignore fallback error
    }
  }
  return null;
}

export async function updateMyProfile(
  userId: string,
  updates: Partial<
    Pick<
      Profile,
      | 'display_name'
      | 'bio'
      | 'status'
      | 'favorite_games'
      | 'avatar_url'
      | 'banner_url'
      | 'push_token'
      | 'privacy_profile'
      | 'show_online_status'
      | 'notification_prefs'
      | 'gender'
      | 'country'
      | 'country_code'
    >
  >
): Promise<Profile> {
  const client = requireSupabaseClient();
  const payload: Record<string, unknown> = {
    ...updates,
    last_seen_at: new Date().toISOString(),
  };

  if (updates.notification_prefs && typeof updates.notification_prefs === 'object') {
    const { data: currentRow } = await client
      .from('profiles')
      .select('notification_prefs')
      .eq('id', userId)
      .maybeSingle();

    const existingPrefs =
      currentRow?.notification_prefs && typeof currentRow.notification_prefs === 'object'
        ? (currentRow.notification_prefs as Record<string, unknown>)
        : {};

    const mergedPrefs: Record<string, unknown> = {
      ...existingPrefs,
      ...(updates.notification_prefs as unknown as Record<string, unknown>),
    };
    if (typeof existingPrefs.username === 'string' && existingPrefs.username.trim()) {
      mergedPrefs.username = existingPrefs.username.trim();
    }
    if (existingPrefs.shop && typeof existingPrefs.shop === 'object') {
      mergedPrefs.shop = existingPrefs.shop;
    }
    if (typeof existingPrefs.date_of_birth === 'string' && existingPrefs.date_of_birth.trim()) {
      mergedPrefs.date_of_birth = existingPrefs.date_of_birth.trim();
    }
    payload.notification_prefs = mergedPrefs;
  }

  const { data, error } = await client
    .from('profiles')
    .update(payload)
    .eq('id', userId)
    .select('*')
    .single();

  if (!error && data) {
    return normalizeClientProfile(data as Profile);
  }

  // Verified server fallback when PostgREST rejects client-side profile UPDATE/SELECT (e.g. RLS/PGRST116)
  const fbUser = firebaseAuth?.currentUser;
  if (fbUser) {
    const idToken = await fbUser.getIdToken();
    const res = await apiFetchWithRetry(
      '/api/profile',
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(payload),
      },
      { retries: 1, timeoutMs: 12_000 }
    );
    const body = (await res.json().catch(() => ({}))) as { profile?: Profile; error?: string };
    if (res.ok && body.profile) {
      return normalizeClientProfile(body.profile);
    }
    throw new Error(
      body.error || extractApiErrorMessage(error, 'Unable to update your profile.')
    );
  }

  throw new Error(extractApiErrorMessage(error, 'Unable to update your profile.'));
}

export async function updatePresenceStatus(userId: string, status: UserStatus) {
  const client = requireSupabaseClient();
  await client
    .from('profiles')
    .update({ status, last_seen_at: new Date().toISOString() })
    .eq('id', userId);
}

const PUBLIC_PROFILE_COLUMNS_LEGACY =
  'id, display_name, avatar_url, banner_url, bio, gender, status, favorite_games, privacy_profile, show_online_status, last_seen_at, created_at';
const PUBLIC_PROFILE_COLUMNS_PRE_018 =
  'id, username, display_name, avatar_url, banner_url, bio, gender, status, favorite_games, privacy_profile, show_online_status, equipped_decoration_id, last_seen_at, created_at';
const PUBLIC_PROFILE_COLUMNS_PRE_043 =
  'id, username, display_name, avatar_url, banner_url, bio, gender, status, favorite_games, privacy_profile, show_online_status, equipped_decoration_id, equipped_profile_effect_id, last_seen_at, created_at';
const PUBLIC_PROFILE_COLUMNS_PRE_044 =
  'id, username, display_name, avatar_url, banner_url, bio, gender, status, favorite_games, privacy_profile, show_online_status, equipped_decoration_id, equipped_profile_effect_id, is_staff, staff_badge_label, last_seen_at, created_at';
const PUBLIC_PROFILE_COLUMNS =
  'id, username, display_name, avatar_url, banner_url, bio, gender, status, favorite_games, privacy_profile, show_online_status, equipped_decoration_id, equipped_profile_effect_id, is_staff, staff_badge_label, display_tag_type, display_tag_label, display_tag_bg, display_tag_color, display_tag_icon, display_tag_show_icon, last_seen_at, created_at';

const PUBLIC_PROFILE_CACHE_TTL_MS = 60_000;
const publicProfileTtlCache = new Map<string, { profile: Profile; expiresAt: number }>();

export function primePublicProfileCache(profiles: Profile[]): void {
  const now = Date.now();
  if (publicProfileTtlCache.size > 600) {
    for (const [k, v] of publicProfileTtlCache.entries()) {
      if (v.expiresAt <= now) publicProfileTtlCache.delete(k);
    }
  }
  const expiresAt = now + PUBLIC_PROFILE_CACHE_TTL_MS;
  for (const p of profiles) {
    if (p?.id) {
      publicProfileTtlCache.set(p.id, { profile: normalizeClientProfile(p), expiresAt });
    }
  }
}

export function getCachedPublicProfile(userId: string): Profile | null {
  const hit = publicProfileTtlCache.get(userId);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    publicProfileTtlCache.delete(userId);
    return null;
  }
  return hit.profile;
}

export function invalidatePublicProfileCache(userId?: string): void {
  if (userId) {
    publicProfileTtlCache.delete(userId);
  } else {
    publicProfileTtlCache.clear();
  }
}

async function fetchBackendProfilesByIdsFallback(ids: string[]): Promise<Map<string, Profile>> {
  const fbUser = firebaseAuth?.currentUser;
  if (!fbUser || ids.length === 0) return new Map();
  try {
    const idToken = await fbUser.getIdToken();
    const res = await apiFetchWithRetry(
      '/api/users/profiles',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ ids }),
      },
      { retries: 0, timeoutMs: 8_000 }
    );
    if (!res.ok) return new Map();
    const body = (await res.json().catch(() => ({}))) as { profiles?: Profile[] };
    const profiles = Array.isArray(body.profiles) ? body.profiles.map((p) => normalizeClientProfile(p)) : [];
    primePublicProfileCache(profiles);
    return new Map(profiles.map((p) => [p.id, p]));
  } catch {
    return new Map();
  }
}

async function fetchPublicProfilesMap(
  client: NonNullable<typeof supabase>,
  ids: string[],
  options?: { forceRefresh?: boolean }
): Promise<Map<string, Profile>> {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  if (uniqueIds.length === 0) return new Map();

  const map = new Map<string, Profile>();
  const uncachedIds: string[] = [];
  for (const id of uniqueIds) {
    const cached = !options?.forceRefresh ? getCachedPublicProfile(id) : null;
    if (cached) {
      map.set(id, cached);
    } else {
      uncachedIds.push(id);
    }
  }
  if (uncachedIds.length === 0) return map;

  const fetchedProfiles: Profile[] = [];
  try {
    const withStaff = await client
      .from('profiles_public')
      .select(PUBLIC_PROFILE_COLUMNS)
      .in('id', uncachedIds);

    if (!withStaff.error) {
      for (const p of (withStaff.data ?? []) as Profile[]) {
        const norm = normalizeClientProfile(p);
        map.set(norm.id, norm);
        fetchedProfiles.push(norm);
      }
    } else {
      const pre044 = await client
        .from('profiles_public')
        .select(PUBLIC_PROFILE_COLUMNS_PRE_044)
        .in('id', uncachedIds);
      if (!pre044.error) {
        for (const p of (pre044.data ?? []) as Profile[]) {
          const norm = normalizeClientProfile(p);
          map.set(norm.id, norm);
          fetchedProfiles.push(norm);
        }
      } else {
        const pre043 = await client
          .from('profiles_public')
          .select(PUBLIC_PROFILE_COLUMNS_PRE_043)
          .in('id', uncachedIds);
        if (!pre043.error) {
          for (const p of (pre043.data ?? []) as Profile[]) {
            const norm = normalizeClientProfile(p);
            map.set(norm.id, norm);
            fetchedProfiles.push(norm);
          }
        } else {
          const pre018 = await client
            .from('profiles_public')
            .select(PUBLIC_PROFILE_COLUMNS_PRE_018)
            .in('id', uncachedIds);
          if (!pre018.error) {
            for (const p of (pre018.data ?? []) as Profile[]) {
              const norm = normalizeClientProfile(p);
              map.set(norm.id, norm);
              fetchedProfiles.push(norm);
            }
          } else {
            const { data, error } = await client
              .from('profiles_public')
              .select(PUBLIC_PROFILE_COLUMNS_LEGACY)
              .in('id', uncachedIds);
            if (error) throw error;
            for (const p of (data ?? []) as Profile[]) {
              const norm = normalizeClientProfile(p);
              map.set(norm.id, norm);
              fetchedProfiles.push(norm);
            }
          }
        }
      }
    }
    if (fetchedProfiles.length > 0) {
      primePublicProfileCache(fetchedProfiles);
    }
  } catch {
    // Fallback below will populate missing profiles via verified backend endpoint
  }

  const missingIds = uncachedIds.filter((id) => !map.has(id));
  if (missingIds.length > 0 && firebaseAuth?.currentUser) {
    const backendMap = await fetchBackendProfilesByIdsFallback(missingIds);
    for (const [id, profile] of backendMap.entries()) {
      map.set(id, profile);
    }
  }

  return map;
}

function escapePostgrestLikeValue(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

async function fetchBackendUserSearchFallback(cleanedUsername: string): Promise<Profile[] | null> {
  const fbUser = firebaseAuth?.currentUser;
  if (!fbUser) return null;
  try {
    const idToken = await fbUser.getIdToken();
    const res = await apiFetchWithRetry(
      `/api/users/search?q=${encodeURIComponent(cleanedUsername)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
      },
      { retries: 0, timeoutMs: 8_000 }
    );
    if (!res.ok) return null;
    const body = (await res.json().catch(() => ({}))) as { users?: Profile[] };
    return Array.isArray(body.users) ? body.users.map((u) => normalizeClientProfile(u)) : [];
  } catch {
    return null;
  }
}

async function fetchBackendDiscoverFallback(): Promise<Profile[] | null> {
  const fbUser = firebaseAuth?.currentUser;
  if (!fbUser) return null;
  try {
    const idToken = await fbUser.getIdToken();
    const res = await apiFetchWithRetry(
      '/api/users/discover',
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
      },
      { retries: 0, timeoutMs: 8_000 }
    );
    if (!res.ok) return null;
    const body = (await res.json().catch(() => ({}))) as { users?: Profile[] };
    return Array.isArray(body.users) ? body.users.map((u) => normalizeClientProfile(u)) : [];
  } catch {
    return null;
  }
}

export async function searchUsersByUsername(query: string): Promise<Profile[]> {
  const client = requireSupabaseClient();
  const cleaned = sanitizeUsernameSearchQuery(query);
  if (!cleaned) return [];

  const validationError = validateUsernameSearchQuery(cleaned);
  if (validationError) {
    throw new Error(validationError);
  }

  const escaped = escapePostgrestLikeValue(cleaned);
  const [exactRes, partialRes] = await Promise.all([
    client
      .from('profiles_public')
      .select(PUBLIC_PROFILE_COLUMNS)
      .ilike('username', escaped)
      .limit(10),
    client
      .from('profiles_public')
      .select(PUBLIC_PROFILE_COLUMNS)
      .ilike('username', `%${escaped}%`)
      .limit(25),
  ]);

  const byId = new Map<string, Profile>();
  let directQuerySucceeded = !exactRes.error || !partialRes.error;

  for (const row of (exactRes.data ?? []) as Profile[]) {
    const normalized = normalizeClientProfile(row);
    if (normalized.username) byId.set(normalized.id, normalized);
  }
  for (const row of (partialRes.data ?? []) as Profile[]) {
    const normalized = normalizeClientProfile(row);
    if (normalized.username) byId.set(normalized.id, normalized);
  }

  // Fallback to verified backend profile search when profiles_public lacks the username column
  // or when existing users have usernames recorded prior to Migration 008/012.
  if (!directQuerySucceeded || byId.size === 0) {
    const fallbackUsers = await fetchBackendUserSearchFallback(cleaned);
    if (fallbackUsers) {
      for (const user of fallbackUsers) {
        if (user.username) byId.set(user.id, user);
      }
      directQuerySucceeded = true;
    }
  }

  if (!directQuerySucceeded) {
    throw exactRes.error || partialRes.error || new Error('Unable to search usernames.');
  }

  const lowerTerm = cleaned.toLowerCase();
  return Array.from(byId.values())
    .filter((row) => row.username && row.username.toLowerCase().includes(lowerTerm))
    .sort((a, b) => {
      const aUser = (a.username || '').toLowerCase();
      const bUser = (b.username || '').toLowerCase();
      const aExact = aUser === lowerTerm;
      const bExact = bUser === lowerTerm;
      if (aExact !== bExact) return aExact ? -1 : 1;

      const aPrefix = aUser.startsWith(lowerTerm);
      const bPrefix = bUser.startsWith(lowerTerm);
      if (aPrefix !== bPrefix) return aPrefix ? -1 : 1;

      const aOnline = a.status === 'online';
      const bOnline = b.status === 'online';
      if (aOnline !== bOnline) return aOnline ? -1 : 1;

      return aUser.localeCompare(bUser);
    });
}

export async function fetchRecommendedPlayers(currentUserId: string): Promise<Profile[]> {
  return workspaceRequestDeduper.run(`recommended:${currentUserId}`, async () => {
    const client = requireSupabaseClient();
    let rows: Profile[] = [];
    let directSucceeded = false;

  const withUsername = await client
    .from('profiles_public')
    .select(PUBLIC_PROFILE_COLUMNS)
    .neq('id', currentUserId)
    .order('last_seen_at', { ascending: false })
    .limit(24);

  if (!withUsername.error) {
    rows = ((withUsername.data ?? []) as Profile[]).map((r) => normalizeClientProfile(r));
    directSucceeded = true;
  }

  if (!directSucceeded || rows.length === 0) {
    const fallback = await fetchBackendDiscoverFallback();
    if (fallback) {
      rows = fallback.filter((p) => p.id !== currentUserId);
      directSucceeded = true;
    }
  }

  if (!directSucceeded) {
    const { data, error } = await client
      .from('profiles_public')
      .select(PUBLIC_PROFILE_COLUMNS_LEGACY)
      .neq('id', currentUserId)
      .order('last_seen_at', { ascending: false })
      .limit(24);
    if (error) throw error;
    rows = ((data ?? []) as Profile[]).map((r) => normalizeClientProfile(r));
  }

    return rows.sort((a, b) => {
      const aOnline = a.status === 'online';
      const bOnline = b.status === 'online';
      if (aOnline !== bOnline) return aOnline ? -1 : 1;
      return b.last_seen_at.localeCompare(a.last_seen_at);
    });
  });
}

async function fetchBackendFriendshipsFallback(): Promise<Friendship[] | null> {
  const fbUser = firebaseAuth?.currentUser;
  if (!fbUser) return null;
  try {
    const idToken = await fbUser.getIdToken();
    const res = await apiFetchWithRetry(
      '/api/friendships',
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${idToken}` },
      },
      { retries: 0, timeoutMs: 8_000 }
    );
    if (!res.ok) return null;
    const body = (await res.json().catch(() => ({}))) as { friendships?: Friendship[] };
    if (!Array.isArray(body.friendships)) return null;
    return body.friendships.map((f) => ({
      ...f,
      peer: f.peer ? normalizeClientProfile(f.peer) : undefined,
    }));
  } catch {
    return null;
  }
}

export async function fetchFriendships(userId: string): Promise<Friendship[]> {
  const client = requireSupabaseClient();
  let rows: Friendship[] = [];
  let queryFailed = false;

  try {
    const { data, error } = await client
      .from('friendships')
      .select('*')
      .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`)
      .order('updated_at', { ascending: false });
    if (error) throw error;
    rows = (data ?? []) as Friendship[];
  } catch (err) {
    queryFailed = true;
    const backendRows = await fetchBackendFriendshipsFallback();
    if (backendRows) return backendRows;
    throw err;
  }

  const dedupedRows = dedupeById(rows);
  const peerIds = Array.from(
    new Set(dedupedRows.map((r) => (r.requester_id === userId ? r.addressee_id : r.requester_id)))
  );
  if (peerIds.length === 0) return dedupedRows;

  const map = await fetchPublicProfilesMap(client, peerIds);
  const enriched = dedupeById(
    dedupedRows.map((row) => ({
      ...row,
      peer: map.get(row.requester_id === userId ? row.addressee_id : row.requester_id),
    }))
  );

  if (!queryFailed && enriched.some((r) => !r.peer) && firebaseAuth?.currentUser) {
    const backendRows = await fetchBackendFriendshipsFallback();
    if (backendRows && backendRows.length >= enriched.length) {
      return dedupeById(backendRows);
    }
  }

  return enriched;
}

function isRlsPolicyError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code ?? '') : '';
  const msg =
    'message' in err ? String((err as { message?: unknown }).message ?? '').toLowerCase() : '';
  return (
    code === '42501' ||
    msg.includes('row-level security policy') ||
    msg.includes('permission denied')
  );
}

async function callVerifiedFriendshipsApi<T>(
  path: string,
  method: 'POST' | 'PATCH' | 'DELETE',
  body?: Record<string, unknown>
): Promise<T> {
  const fbUser = firebaseAuth?.currentUser;
  if (!fbUser) {
    throw new Error('Authentication required. Please sign in again.');
  }
  const idToken = await fbUser.getIdToken();
  const res = await apiFetchWithRetry(
    path,
    {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    },
    { retries: 1, timeoutMs: 12_000 }
  );
  const parsed = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(parsed.error || 'Friend request operation failed.');
  }
  return parsed;
}

export async function sendFriendRequest(requesterId: string, targetUserId: string) {
  if (!requesterId || !targetUserId) {
    throw new Error('Both user IDs are required to send a friend request.');
  }
  if (requesterId === targetUserId) {
    throw new Error('You cannot send a friend request to yourself.');
  }

  const client = requireSupabaseClient();
  const { data: existing, error: lookupErr } = await client
    .from('friendships')
    .select('*')
    .or(
      `and(requester_id.eq.${requesterId},addressee_id.eq.${targetUserId}),and(requester_id.eq.${targetUserId},addressee_id.eq.${requesterId})`
    )
    .maybeSingle();

  if (lookupErr) {
    if (isRlsPolicyError(lookupErr) && firebaseAuth?.currentUser) {
      const res = await callVerifiedFriendshipsApi<{ friendship: Friendship }>(
        '/api/friendships/request',
        'POST',
        { targetUserId }
      );
      return res.friendship;
    }
    throw lookupErr;
  }

  if (existing) {
    const existingRow = existing as Friendship;
    if (existingRow.status === 'accepted') {
      throw new Error('You are already friends with this player.');
    }
    if (existingRow.status === 'pending') {
      throw new Error(
        existingRow.addressee_id === requesterId
          ? 'This player already sent you a friend request. Check your incoming requests.'
          : 'Friend request already sent.'
      );
    }
    if (existingRow.status === 'blocked') {
      throw new Error('Unable to send a friend request to this user.');
    }
    if (existingRow.status === 'declined') {
      const { error: delErr } = await client
        .from('friendships')
        .delete()
        .eq('id', existingRow.id);
      if (delErr) {
        if (isRlsPolicyError(delErr) && firebaseAuth?.currentUser) {
          const res = await callVerifiedFriendshipsApi<{ friendship: Friendship }>(
            '/api/friendships/request',
            'POST',
            { targetUserId }
          );
          return res.friendship;
        }
        throw delErr;
      }
    }
  }

  const { data, error } = await client
    .from('friendships')
    .insert({ requester_id: requesterId, addressee_id: targetUserId, status: 'pending' })
    .select('*')
    .single();
  if (error) {
    if (isRlsPolicyError(error) && firebaseAuth?.currentUser) {
      const res = await callVerifiedFriendshipsApi<{ friendship: Friendship }>(
        '/api/friendships/request',
        'POST',
        { targetUserId }
      );
      return res.friendship;
    }
    throw error;
  }
  return data as Friendship;
}

export async function blockUser(requesterId: string, targetUserId: string) {
  const client = requireSupabaseClient();
  const { data: existing } = await client
    .from('friendships')
    .select('id')
    .or(
      `and(requester_id.eq.${requesterId},addressee_id.eq.${targetUserId}),and(requester_id.eq.${targetUserId},addressee_id.eq.${requesterId})`
    )
    .maybeSingle();

  if (existing) {
    const { error } = await client
      .from('friendships')
      .update({ requester_id: requesterId, addressee_id: targetUserId, status: 'blocked' })
      .eq('id', existing.id);
    if (error) {
      if (isRlsPolicyError(error) && firebaseAuth?.currentUser) {
        await callVerifiedFriendshipsApi('/api/friendships/block', 'POST', { targetUserId });
        return;
      }
      throw error;
    }
  } else {
    const { error } = await client
      .from('friendships')
      .insert({ requester_id: requesterId, addressee_id: targetUserId, status: 'blocked' });
    if (error) {
      if (isRlsPolicyError(error) && firebaseAuth?.currentUser) {
        await callVerifiedFriendshipsApi('/api/friendships/block', 'POST', { targetUserId });
        return;
      }
      throw error;
    }
  }
}

export async function respondFriendRequest(
  friendshipId: string,
  action: 'accepted' | 'declined' | 'blocked'
) {
  const client = requireSupabaseClient();
  if (action === 'declined') {
    const { error } = await client.from('friendships').delete().eq('id', friendshipId);
    if (error) {
      if (isRlsPolicyError(error) && firebaseAuth?.currentUser) {
        await callVerifiedFriendshipsApi(`/api/friendships/${encodeURIComponent(friendshipId)}`, 'PATCH', {
          action,
        });
        return;
      }
      throw error;
    }
    return;
  }
  const { error } = await client
    .from('friendships')
    .update({ status: action })
    .eq('id', friendshipId);
  if (error) {
    if (isRlsPolicyError(error) && firebaseAuth?.currentUser) {
      await callVerifiedFriendshipsApi(`/api/friendships/${encodeURIComponent(friendshipId)}`, 'PATCH', {
        action,
      });
      return;
    }
    throw error;
  }
}

export async function removeFriendship(friendshipId: string) {
  const client = requireSupabaseClient();
  const { error } = await client.from('friendships').delete().eq('id', friendshipId);
  if (error) {
    if (isRlsPolicyError(error) && firebaseAuth?.currentUser) {
      await callVerifiedFriendshipsApi(`/api/friendships/${encodeURIComponent(friendshipId)}`, 'DELETE');
      return;
    }
    throw error;
  }
}

export async function createOrGetDm(targetUserId: string): Promise<string> {
  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('create_or_get_dm', {
    target_user_id: targetUserId,
  });
  if (error) throw error;
  return data as string;
}

export function buildSupabaseAuthDiagnosticError(
  err: unknown,
  rpcName: string,
  context: {
    configuredClient: boolean;
    hasFirebaseUser: boolean;
    tokenDiag: FirebaseTokenDiagnostics;
    requestDiag: SupabaseRequestAuthDiagnostic | null;
  }
): string {
  const baseMsg = extractApiErrorMessage(err, `Supabase RPC ${rpcName} failed.`);
  const errCode =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';

  if (!context.configuredClient) {
    return `${baseMsg} — Diagnostic: Wrong Supabase client in use (missing Firebase Third-Party Auth accessToken configuration; fell back to anon-only client).`;
  }
  if (!context.hasFirebaseUser || !context.tokenDiag.hasToken) {
    return `${baseMsg} — Diagnostic: Firebase authentication is missing (no signed-in Firebase user/token), so the request ran as "anon". Please sign in again.`;
  }
  if (!context.tokenDiag.isJwtFormat) {
    return `${baseMsg} — Diagnostic: Firebase ID token is malformed and could not be decoded.`;
  }
  if (!context.tokenDiag.expValid) {
    return `${baseMsg} — Diagnostic: Firebase ID token is expired (exp invalid). Sign out and sign back in to refresh your session.`;
  }
  if (!context.tokenDiag.issValid || !context.tokenDiag.audValid || !context.tokenDiag.subValid) {
    return `${baseMsg} — Diagnostic: Firebase ID token claims are invalid for project flick-chat-ec260 (issValid=${context.tokenDiag.issValid}, audValid=${context.tokenDiag.audValid}, subValid=${context.tokenDiag.subValid}).`;
  }
  if (context.requestDiag && (context.requestDiag.fellBackToAnonKey || !context.requestDiag.sentBearerJwt)) {
    return `${baseMsg} — Diagnostic: Outgoing PostgREST request did not carry the Firebase ID token in Authorization (fellBackToAnonKey=${context.requestDiag.fellBackToAnonKey}, hasAuthorizationHeader=${context.requestDiag.hasAuthorizationHeader}), so Supabase executed as "anon".`;
  }
  if (
    (errCode === '42501' || baseMsg.toLowerCase().includes('permission denied')) &&
    !context.tokenDiag.hasAuthenticatedRoleClaim
  ) {
    return `${baseMsg} — Diagnostic: PostgREST received a valid Firebase ID token (iss/aud/sub/exp valid), but the Firebase token is missing the custom claim role="authenticated" (token role: ${context.tokenDiag.roleClaim ?? 'none'}). Without role="authenticated", Supabase Third-Party Auth executes requests as "anon" (auth.role() = "anon"), which does not have EXECUTE on ${rpcName}.`;
  }
  return baseMsg;
}

function isRetryableAuthError(err: unknown): boolean {
  const errMsg = extractApiErrorMessage(err, '').toLowerCase();
  const errCode =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';
  return (
    errCode === 'PGRST301' ||
    errCode === '42501' ||
    errMsg.includes('jwt') ||
    errMsg.includes('expired') ||
    errMsg.includes('permission denied')
  );
}

export async function ensureAuthenticatedFirebaseProfile(
  client: NonNullable<typeof supabase>
): Promise<string> {
  const configuredClient = assertConfiguredSupabaseClient(client);

  if (!firebaseAuth) {
    throw new Error(
      'Authentication missing: Firebase Authentication is not configured in this app.'
    );
  }

  try {
    await firebaseAuth.authStateReady();
  } catch {
    // Check currentUser safely below
  }

  const fbUser = firebaseAuth.currentUser;
  if (!fbUser) {
    throw new Error(
      'Authentication missing: no signed-in Firebase user session. Please sign in again.'
    );
  }

  let token = await getFreshFirebaseIdToken(false);
  let tokenDiag = inspectFirebaseIdTokenClaims(token, 5_000);
  logSafeFirebaseTokenDiagnostics('Pre-RPC Firebase token status', tokenDiag);

  if (
    !token ||
    !tokenDiag.isJwtFormat ||
    !tokenDiag.issValid ||
    !tokenDiag.audValid ||
    !tokenDiag.subValid ||
    !tokenDiag.expValid
  ) {
    token = await getFreshFirebaseIdToken(true);
    tokenDiag = inspectFirebaseIdTokenClaims(token, 5_000);
    logSafeFirebaseTokenDiagnostics('Forced-refresh Firebase token status', tokenDiag);

    if (!token) {
      throw new Error(
        'Authentication missing or expired: unable to obtain a valid Firebase ID token for Supabase.'
      );
    }
    if (!tokenDiag.expValid) {
      throw new Error(
        'Authentication expired: Firebase ID token "exp" claim is expired even after refresh. Check device clock or sign in again.'
      );
    }
    if (!tokenDiag.issValid || !tokenDiag.audValid || !tokenDiag.subValid) {
      throw new Error(
        `Invalid Firebase ID token claims (issValid=${tokenDiag.issValid}, audValid=${tokenDiag.audValid}, subValid=${tokenDiag.subValid}).`
      );
    }
  }

  if (!tokenDiag.hasAuthenticatedRoleClaim) {
    // Refresh once in case Firebase custom claims (`role: 'authenticated'`) were recently applied
    const refreshed = await getFreshFirebaseIdToken(true);
    if (refreshed) {
      token = refreshed;
      tokenDiag = inspectFirebaseIdTokenClaims(token, 5_000);
      logSafeFirebaseTokenDiagnostics('Role-claim check after refresh', tokenDiag);
    }
  }

  // Safe pre-RPC check for Supabase Postgres role (`authenticated` vs `anon`) and Firebase UID resolution.
  // `public.get_my_firebase_uid()` is granted strictly to `authenticated`, never `anon`.
  let uidRes = await configuredClient.rpc('get_my_firebase_uid');
  let reqDiag = getLastSupabaseRequestDiagnostic();

  if (uidRes.error && isRetryableAuthError(uidRes.error)) {
    const retriedToken = await getFreshFirebaseIdToken(true);
    if (retriedToken) {
      token = retriedToken;
      tokenDiag = inspectFirebaseIdTokenClaims(token, 5_000);
      uidRes = await configuredClient.rpc('get_my_firebase_uid');
      reqDiag = getLastSupabaseRequestDiagnostic();
    }
  }

  console.info('[FLICK Auth] Pre-RPC Supabase auth.role() / UID check', {
    configuredClient: isConfiguredSupabaseClient(configuredClient),
    sentBearerJwt: reqDiag?.sentBearerJwt ?? false,
    fellBackToAnonKey: reqDiag?.fellBackToAnonKey ?? false,
    hasApiKeyHeader: reqDiag?.hasApiKeyHeader ?? false,
    tokenRoleClaim: reqDiag?.tokenClaims.roleClaim ?? tokenDiag.roleClaim,
    httpStatus: reqDiag?.httpStatus ?? null,
    inferredPostgresRole:
      uidRes.error?.code === '42501'
        ? 'anon'
        : !uidRes.error
        ? 'authenticated'
        : 'unconfirmed',
    firebaseUidResolved: typeof uidRes.data === 'string' && uidRes.data.trim().length > 0,
  });

  if (uidRes.error) {
    throw new Error(
      buildSupabaseAuthDiagnosticError(uidRes.error, 'get_my_firebase_uid', {
        configuredClient: isConfiguredSupabaseClient(configuredClient),
        hasFirebaseUser: true,
        tokenDiag,
        requestDiag: reqDiag,
      })
    );
  }

  if (typeof uidRes.data !== 'string' || !uidRes.data.trim()) {
    throw new Error(
      'Supabase received the Firebase token as "authenticated", but public.get_my_firebase_uid() returned null. Verify Firebase JWT iss/aud/sub/exp claims for project flick-chat-ec260.'
    );
  }

  let { data: profileId, error: profileErr } = await configuredClient.rpc('get_my_profile_id');
  reqDiag = getLastSupabaseRequestDiagnostic();

  if (profileErr && isRetryableAuthError(profileErr)) {
    const refreshed = await getFreshFirebaseIdToken(true);
    if (refreshed) {
      token = refreshed;
      tokenDiag = inspectFirebaseIdTokenClaims(token, 5_000);
      const retry = await configuredClient.rpc('get_my_profile_id');
      profileId = retry.data;
      profileErr = retry.error;
      reqDiag = getLastSupabaseRequestDiagnostic();
    }
  }

  if (profileErr) {
    throw new Error(
      buildSupabaseAuthDiagnosticError(profileErr, 'get_my_profile_id', {
        configuredClient: isConfiguredSupabaseClient(configuredClient),
        hasFirebaseUser: true,
        tokenDiag,
        requestDiag: reqDiag,
      })
    );
  }

  if (typeof profileId === 'string' && profileId.trim()) {
    return profileId.trim();
  }

  // Ensure profile row exists and profiles.firebase_uid matches this authenticated Firebase UID
  const synced = await syncFirebaseSessionWithBackend(fbUser);
  const recheck = await configuredClient.rpc('get_my_profile_id');
  reqDiag = getLastSupabaseRequestDiagnostic();

  if (recheck.error) {
    throw new Error(
      buildSupabaseAuthDiagnosticError(recheck.error, 'get_my_profile_id', {
        configuredClient: isConfiguredSupabaseClient(configuredClient),
        hasFirebaseUser: true,
        tokenDiag,
        requestDiag: reqDiag,
      })
    );
  }

  if (typeof recheck.data === 'string' && recheck.data.trim()) {
    return recheck.data.trim();
  }

  if (synced.profile?.id) {
    throw new Error(
      `Profile ${synced.profile.id} could not be resolved by public.get_my_profile_id() for Firebase UID ${fbUser.uid}.`
    );
  }
  throw new Error('No matching profile row found for the authenticated Firebase user.');
}

function isMissingSchemaObjectError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown };
  const code = typeof e.code === 'string' ? e.code : '';
  const msg = typeof e.message === 'string' ? e.message.toLowerCase() : '';
  return (
    code === '42703' ||
    code === '42P01' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

async function fetchGroupApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  const send = async (forceRefresh: boolean) => {
    const token = await getFreshFirebaseIdToken(forceRefresh);
    if (!token) {
      throw new Error('Authentication required. Please sign in again.');
    }
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      ...((init.headers as Record<string, string>) || {}),
    };
    if (init.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    return apiFetchWithRetry(
      `/api/groups${path}`,
      {
        ...init,
        headers,
      },
      { retries: 1, timeoutMs: 15_000 }
    );
  };

  let res = await send(false);
  if (res.status === 401) {
    res = await send(true);
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status}).`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function createGroupChatWithMeta(params: {
  name: string;
  description: string;
  isPublic: boolean;
  iconUrl?: string | null;
  bannerUrl?: string | null;
  iconEmoji?: string | null;
  category?: string;
  communityType?: CommunityTemplateType;
  memberVisibility?: 'all' | 'admins' | 'hidden';
  defaultNotifications?: 'all' | 'mentions' | 'none';
  serverTag?: string | null;
  serverTemplate?: string | null;
  requireApproval?: boolean;
  accentColor?: string;
}): Promise<{ conversationId: string; inviteCode?: string | null; inviteLink?: string | null }> {
  const cleanName = params.name.trim();
  if (cleanName.length < 2 || cleanName.length > 48) {
    throw new Error('Group name must be between 2 and 48 characters.');
  }

  const client = requireSupabaseClient();

  if (firebaseAuth?.currentUser) {
    try {
      const res = await fetchGroupApi<{
        conversationId: string;
        inviteCode?: string | null;
        inviteLink?: string | null;
      }>('/', {
        method: 'POST',
        body: JSON.stringify({
          name: cleanName,
          description: params.description.trim(),
          isPublic: params.isPublic,
          iconUrl: params.iconUrl ?? null,
          bannerUrl: params.bannerUrl ?? null,
          iconEmoji: params.iconEmoji ?? null,
          category: params.category ?? 'Community',
          communityType: params.communityType ?? (params.isPublic ? 'public' : 'private'),
          memberVisibility: params.memberVisibility ?? 'all',
          defaultNotifications: params.defaultNotifications ?? 'all',
          serverTag: params.serverTag ?? null,
          serverTemplate: params.serverTemplate ?? params.communityType ?? 'custom',
          requireApproval: Boolean(params.requireApproval),
          accentColor: params.accentColor ?? '#FFFFFF',
        }),
      });
      if (res.conversationId) {
        return {
          conversationId: res.conversationId,
          inviteCode: res.inviteCode ?? null,
          inviteLink:
            res.inviteLink ??
            (res.inviteCode ? buildCanonicalInviteUrl(res.inviteCode) : null),
        };
      }
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status && status < 500) {
        throw err;
      }
      // Fall back to verified Supabase RPC only if backend API is unavailable (5xx/network)
    }
  }

  await ensureAuthenticatedFirebaseProfile(client);

  const { data, error } = await client.rpc('create_group_chat', {
    group_name: cleanName,
    group_description: params.description.trim(),
    is_public_group: params.isPublic,
    group_icon_url: params.iconUrl ?? null,
    group_banner_url: params.bannerUrl ?? null,
  });

  if (error) {
    const reqDiag = getLastSupabaseRequestDiagnostic();
    const tokenDiag = reqDiag?.tokenClaims ?? inspectFirebaseIdTokenClaims(null, 0);
    throw new Error(
      isRetryableAuthError(error)
        ? buildSupabaseAuthDiagnosticError(error, 'create_group_chat', {
            configuredClient: isConfiguredSupabaseClient(client),
            hasFirebaseUser: Boolean(firebaseAuth?.currentUser),
            tokenDiag,
            requestDiag: reqDiag,
          })
        : extractApiErrorMessage(error, 'Unable to create group.')
    );
  }

  if (!data || typeof data !== 'string') {
    throw new Error('Group creation succeeded without returning a conversation ID.');
  }
  return { conversationId: data, inviteCode: null, inviteLink: null };
}

export async function createGroupChat(params: {
  name: string;
  description: string;
  isPublic: boolean;
  iconUrl?: string | null;
  bannerUrl?: string | null;
  iconEmoji?: string | null;
  category?: string;
  communityType?: CommunityTemplateType;
  memberVisibility?: 'all' | 'admins' | 'hidden';
  defaultNotifications?: 'all' | 'mentions' | 'none';
  serverTag?: string | null;
  serverTemplate?: string | null;
  requireApproval?: boolean;
  accentColor?: string;
}): Promise<string> {
  const res = await createGroupChatWithMeta(params);
  return res.conversationId;
}

export async function joinGroupCommunity(
  codeOrId: string,
  message?: string
): Promise<{
  status: 'joined' | 'pending_approval';
  conversationId: string;
  message?: string;
}> {
  const normalized = code_or_idNormalize(codeOrId);
  if (!normalized) {
    throw new Error('Invite code or group ID is required.');
  }

  if (firebaseAuth?.currentUser) {
    try {
      return await fetchGroupApi<{
        status: 'joined' | 'pending_approval';
        conversationId: string;
        message?: string;
      }>('/join', {
        method: 'POST',
        body: JSON.stringify({ codeOrId: normalized, message }),
      });
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status && status < 500) {
        throw err;
      }
    }
  }

  const client = requireSupabaseClient();
  const { data, error } = await client.rpc('join_group_chat', {
    code_or_id: normalized,
  });
  if (error) throw error;
  return { status: 'joined', conversationId: data as string };
}

export async function joinGroupChat(codeOrId: string): Promise<string> {
  const res = await joinGroupCommunity(codeOrId);
  if (res.status === 'pending_approval') {
    throw new Error(res.message || 'Join request sent! Waiting for moderator approval.');
  }
  return res.conversationId;
}

function code_or_idNormalize(val: string): string {
  return val.trim();
}

export async function inviteFriendToGroup(conversationId: string, targetUserId: string) {
  const client = requireSupabaseClient();
  const { error } = await client.rpc('invite_friend_to_group', {
    conv_id: conversationId,
    target_user_id: targetUserId,
  });
  if (error) throw error;
}

export async function fetchConversations(
  userId: string,
  opts?: { force?: boolean }
): Promise<{
  memberConversations: Conversation[];
  discoverPublicGroups: Conversation[];
}> {
  if (!opts?.force) {
    const cached = conversationsTtlCache.get(userId);
    if (cached) {
      perfDiagnostics.recordCacheHit(`conversations:${userId}`);
      return cached;
    }
  } else {
    conversationsTtlCache.invalidate(userId);
  }

  return workspaceRequestDeduper.run(`conversations:${userId}`, () =>
    perfDiagnostics.measureAsync('fetchConversations', async () => {
      const client = requireSupabaseClient();

      const { data: myMemberships, error: memErr } = await client
        .from('conversation_members')
        .select('conversation_id, last_read_at')
        .eq('user_id', userId);
      if (memErr) throw memErr;

      const myConvIds = Array.from(
        new Set((myMemberships ?? []).map((m) => m.conversation_id as string).filter(Boolean))
      );
      const lastReadByConv = new Map(
        (myMemberships ?? []).map((m) => [m.conversation_id as string, m.last_read_at as string])
      );

      const { data: publicGroups, error: pubErr } = await client
        .from('conversations')
        .select('*')
        .eq('type', 'group')
        .eq('is_public', true)
        .order('updated_at', { ascending: false })
        .limit(36);
      if (pubErr) throw pubErr;

      if (myConvIds.length === 0) {
        const emptyResult = {
          memberConversations: [],
          discoverPublicGroups: (publicGroups ?? []) as Conversation[],
        };
        conversationsTtlCache.set(userId, emptyResult);
        return emptyResult;
      }

  const groupConvIds = myConvIds;
  const [
    { data: convs, error: convErr },
    { data: allMembers, error: allMemErr },
    channelsRes,
    categoriesRes,
    boostsRes,
  ] = await Promise.all([
    client
      .from('conversations')
      .select('*')
      .in('id', myConvIds)
      .order('updated_at', { ascending: false }),
    client.from('conversation_members').select('*').in('conversation_id', myConvIds),
    client
      .from('group_channels')
      .select('*')
      .in('conversation_id', myConvIds)
      .order('position', { ascending: true }),
    client
      .from('group_categories')
      .select('*')
      .in('conversation_id', myConvIds)
      .order('position', { ascending: true }),
    groupConvIds.length > 0
      ? client
          .from('community_boosts')
          .select('id, conversation_id, quantity, status')
          .in('conversation_id', groupConvIds)
          .limit(5000)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (convErr) throw convErr;
  if (allMemErr) throw allMemErr;

  const realBoostCountsByConv =
    boostsRes && !boostsRes.error
      ? computeActiveBoostCountByServer(
          (boostsRes.data ?? []) as Array<{
            id?: unknown;
            conversation_id?: unknown;
            quantity?: unknown;
            status?: unknown;
          }>
        )
      : null;

  const allChannels =
    channelsRes.error && isMissingSchemaObjectError(channelsRes.error)
      ? []
      : ((channelsRes.data ?? []) as GroupChannel[]);
  const allCategories =
    categoriesRes.error && isMissingSchemaObjectError(categoriesRes.error)
      ? []
      : ((categoriesRes.data ?? []) as Array<GroupCategory & { is_collapsed_default?: boolean }>).map(
          (cat) => ({
            ...cat,
            is_collapsed: Boolean(cat.is_collapsed_default ?? cat.is_collapsed),
          })
        );

  const membersList = (allMembers ?? []) as ConversationMember[];
  const userIds = Array.from(new Set(membersList.map((m) => m.user_id)));

  const profileMap = await fetchPublicProfilesMap(client, userIds);

  const { data: recentMsgs } = await client
    .from('messages')
    .select('*')
    .in('conversation_id', myConvIds)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(800);

  const lastMsgMap = new Map<string, Message>();
  const unreadMap = new Map<string, number>();

  for (const m of (recentMsgs ?? []) as Message[]) {
    if (!lastMsgMap.has(m.conversation_id)) {
      lastMsgMap.set(m.conversation_id, m);
    }
    const lastRead = lastReadByConv.get(m.conversation_id);
    if (
      m.sender_id !== userId &&
      (!lastRead || new Date(m.created_at).getTime() > new Date(lastRead).getTime())
    ) {
      unreadMap.set(m.conversation_id, (unreadMap.get(m.conversation_id) ?? 0) + 1);
    }
  }

  const enriched: Conversation[] = dedupeById((convs ?? []) as Conversation[]).map((conv) => {
    const members = dedupeByKey(
      membersList
        .filter((m) => m.conversation_id === conv.id)
        .map((m) => ({ ...m, profile: profileMap.get(m.user_id) })),
      (m) => m.user_id
    );
    const myMem = members.find((m) => m.user_id === userId);
    const myRole = myMem?.role ?? 'member';
    const channels = dedupeById(
      allChannels.filter((ch) => {
        if (ch.conversation_id !== conv.id) return false;
        if (!ch.is_private) return true;
        if (myRole === 'owner' || myRole === 'admin') return true;
        return Array.isArray(ch.allowed_roles) && ch.allowed_roles.includes(myRole);
      })
    );
    const categories = dedupeById(allCategories.filter((cat) => cat.conversation_id === conv.id));
    const peer =
      conv.type === 'dm' ? members.find((m) => m.user_id !== userId)?.profile : undefined;
    const syncedBoostProgress =
      conv.type === 'group'
        ? computeServerBoostProgress(
            realBoostCountsByConv
              ? (realBoostCountsByConv.get(conv.id) ?? 0)
              : Math.max(0, Number(conv.boost_count ?? 0)),
            conv.activated_boost_level
          )
        : null;
    return {
      ...conv,
      ...(syncedBoostProgress
        ? {
            boost_count: syncedBoostProgress.activeBoosts,
            boost_level: syncedBoostProgress.eligibleLevel,
            activated_boost_level: syncedBoostProgress.activatedLevel,
          }
        : {}),
      members,
      categories,
      channels,
      peer,
      last_message: lastMsgMap.get(conv.id) ?? null,
      unread_count: unreadMap.get(conv.id) ?? 0,
    };
  });

  const mySet = new Set(myConvIds);
  const result = {
    memberConversations: enriched,
    discoverPublicGroups: dedupeById(
      ((publicGroups ?? []) as Conversation[]).filter((g) => !mySet.has(g.id))
    ),
  };
  conversationsTtlCache.set(userId, result);
  return result;
    })
  );
}

export async function fetchMessages(
  conversationId: string,
  limit = 40,
  beforeIso?: string,
  channelId?: string | null
): Promise<Message[]> {
  const dedupeKey = `messages:${conversationId}:${channelId ?? 'all'}:${limit}:${beforeIso ?? 'latest'}`;
  return workspaceRequestDeduper.run(dedupeKey, () =>
    perfDiagnostics.measureAsync('fetchMessages', async () => {
      const client = requireSupabaseClient();
      const buildQuery = (withChannel: boolean) => {
        let q = client
          .from('messages')
          .select('*')
          .eq('conversation_id', conversationId)
          .order('created_at', { ascending: false })
          .limit(limit);
        if (withChannel && channelId) {
          q = q.eq('channel_id', channelId);
        }
        if (beforeIso) q = q.lt('created_at', beforeIso);
        return q;
      };

  let { data: msgs, error } = await buildQuery(Boolean(channelId));
  if (error && channelId && isMissingSchemaObjectError(error)) {
    const fallback = await buildQuery(false);
    msgs = fallback.data;
    error = fallback.error;
  }
  if (error) throw error;

  const list = dedupeById(((msgs ?? []) as Message[]).reverse());
  if (list.length === 0) return [];

  const msgIds = list.map((m) => m.id);
  const senderIds = Array.from(new Set(list.map((m) => m.sender_id)));

  const [senderMap, reactionsRes, readsRes] = await Promise.all([
    fetchPublicProfilesMap(client, senderIds),
    client.from('message_reactions').select('id, message_id, user_id, emoji, created_at').in('message_id', msgIds),
    client.from('message_reads').select('message_id, user_id, read_at').in('message_id', msgIds),
  ]);

  let reactionsList = (reactionsRes.data ?? []) as MessageReaction[];
  let readsList = (readsRes.data ?? []) as { message_id: string; user_id: string; read_at: string }[];

  const shouldFetchMetaFallback =
    Boolean(reactionsRes.error) ||
    Boolean(readsRes.error) ||
    (!beforeIso && readsList.length === 0 && new Set(list.map((m) => m.sender_id)).size > 1);

  if (shouldFetchMetaFallback) {
    try {
      const meta = await fetchGroupApi<{
        reactions: MessageReaction[];
        reads: { message_id: string; user_id: string; read_at: string }[];
      }>(
        `/conversations/${encodeURIComponent(conversationId)}/message-meta?ids=${encodeURIComponent(
          msgIds.join(',')
        )}`
      );
      if (reactionsRes.error) reactionsList = meta.reactions ?? [];
      if (readsRes.error || readsList.length === 0) readsList = meta.reads ?? readsList;
    } catch (metaErr) {
      if (import.meta.env.DEV) {
        console.warn('[flickApi] Failed to fetch message-meta fallback:', metaErr);
      }
    }
  }

  const msgById = new Map(list.map((m) => [m.id, m]));
  const rawStorageRefs = list
    .map((m) => m.attachment_url)
    .filter((u): u is string => Boolean(u && parseStorageRef(u)));
  const resolvedSignedMap =
    rawStorageRefs.length > 0
      ? await resolveStorageRefsBatch(client, rawStorageRefs, {
          ttlSeconds: DEFAULT_SIGNED_URL_TTL_SECONDS,
        })
      : new Map<string, string>();

  return list.map((m) => {
    const rawAttachment = m.attachment_url;
    const parsedRef = parseStorageRef(rawAttachment);
    const attachmentUrl = parsedRef
      ? resolvedSignedMap.get(parsedRef.rawRef) ?? rawAttachment
      : rawAttachment;

    return {
      ...m,
      attachment_url: attachmentUrl,
      attachment_storage_ref: parsedRef ? parsedRef.rawRef : m.attachment_storage_ref ?? null,
      clientNonce: m.client_nonce ?? m.clientNonce ?? null,
      deliveryStatus: (readsList.some((rd) => rd.message_id === m.id && rd.user_id !== m.sender_id)
        ? 'read'
        : 'delivered') as Message['deliveryStatus'],
      sender: senderMap.get(m.sender_id),
      reply_to: m.reply_to_id ? msgById.get(m.reply_to_id) ?? null : null,
      reactions: reactionsList.filter((r) => r.message_id === m.id),
      reads: readsList.filter((rd) => rd.message_id === m.id),
    };
  });
    })
  );
}

/**
 * Hydrates a single Realtime `payload.new` message using cached sender profiles & signed URL batching
 * so incoming messages appear immediately without refetching all 40 messages.
 */
export async function hydrateRealtimeMessage(rawRow: Record<string, any>): Promise<Message> {
  const client = requireSupabaseClient();
  const base = { ...(rawRow as Message) };
  base.clientNonce = base.client_nonce ?? base.clientNonce ?? null;
  base.deliveryStatus = 'delivered';

  const senderId = typeof base.sender_id === 'string' ? base.sender_id : '';
  const cachedSender = senderId ? getCachedPublicProfile(senderId) : null;
  const senderPromise = cachedSender
    ? Promise.resolve(cachedSender)
    : senderId
    ? fetchPublicProfilesMap(client, [senderId]).then((m) => m.get(senderId) ?? undefined).catch(() => undefined)
    : Promise.resolve(undefined);

  const parsedRef = parseStorageRef(base.attachment_url);
  const urlPromise = parsedRef
    ? resolveStorageRefsBatch(client, [parsedRef.rawRef], { ttlSeconds: DEFAULT_SIGNED_URL_TTL_SECONDS })
        .then((res) => res.get(parsedRef.rawRef) ?? base.attachment_url)
        .catch(() => base.attachment_url)
    : Promise.resolve(base.attachment_url);

  const [sender, resolvedUrl] = await Promise.all([senderPromise, urlPromise]);
  if (sender) base.sender = sender;
  if (parsedRef) {
    base.attachment_storage_ref = parsedRef.rawRef;
    base.attachment_url = resolvedUrl ?? base.attachment_url;
  }
  return base;
}

/**
 * Fetches only messages created strictly after `sinceIso` for fast reconnect gap recovery.
 */
export async function fetchMessagesSince(
  conversationId: string,
  sinceIso: string,
  channelId?: string | null
): Promise<Message[]> {
  const client = requireSupabaseClient();
  let query = client
    .from('messages')
    .select('*')
    .eq('conversation_id', conversationId)
    .gt('created_at', sinceIso)
    .order('created_at', { ascending: true })
    .limit(60);
  if (channelId) {
    query = query.eq('channel_id', channelId);
  }
  const { data, error } = await query;
  if (error || !data || data.length === 0) return [];

  const list = data as Message[];
  const senderIds = Array.from(new Set(list.map((m) => m.sender_id)));
  const rawStorageRefs = list
    .map((m) => m.attachment_url)
    .filter((u): u is string => Boolean(u && parseStorageRef(u)));

  const [senderMap, signedMap] = await Promise.all([
    fetchPublicProfilesMap(client, senderIds),
    rawStorageRefs.length > 0
      ? resolveStorageRefsBatch(client, rawStorageRefs, { ttlSeconds: DEFAULT_SIGNED_URL_TTL_SECONDS })
      : Promise.resolve(new Map<string, string>()),
  ]);

  return list.map((m) => {
    const parsedRef = parseStorageRef(m.attachment_url);
    return {
      ...m,
      attachment_url: parsedRef ? signedMap.get(parsedRef.rawRef) ?? m.attachment_url : m.attachment_url,
      attachment_storage_ref: parsedRef ? parsedRef.rawRef : m.attachment_storage_ref ?? null,
      clientNonce: m.client_nonce ?? m.clientNonce ?? null,
      deliveryStatus: 'delivered' as const,
      sender: senderMap.get(m.sender_id),
      reactions: [],
      reads: [],
    };
  });
}

/**
 * Refreshes an expired or broken Supabase signed media URL using its canonical
 * `storage://` reference (or reverse-lookup cache) without busting valid URLs.
 */
export async function refreshSignedMediaUrl(
  storageRefOrUrl: string,
  options?: { forceRefresh?: boolean }
): Promise<string | null> {
  const rawRef = lookupStorageRefForUrl(storageRefOrUrl);
  if (!rawRef) return null;
  if (options?.forceRefresh) {
    invalidateCachedSignedUrl(rawRef);
  }
  const client = requireSupabaseClient();
  const resolved = await resolveStorageRefsBatch(client, [rawRef], {
    ttlSeconds: DEFAULT_SIGNED_URL_TTL_SECONDS,
    forceRefresh: Boolean(options?.forceRefresh),
  });
  return resolved.get(rawRef) ?? null;
}

/**
 * Builds an authenticated HTTP Range streaming URL (`/api/media/stream`) for
 * private storage objects (used for CORS-safe saving or explicit Range streaming).
 */
export function buildAuthenticatedMediaStreamUrl(
  storageRef: string,
  options?: { download?: boolean; fileName?: string }
): string | null {
  const parsed = parseStorageRef(storageRef);
  if (!parsed) return null;
  const params = new URLSearchParams({ ref: parsed.rawRef });
  if (options?.download) {
    params.set('download', '1');
    if (options.fileName) params.set('name', options.fileName);
  }
  return `${getApiBaseUrl()}/api/media/stream?${params.toString()}`;
}

export async function sendMessage(params: {
  conversationId: string;
  channelId?: string | null;
  senderId: string;
  content: string;
  messageType?: 'text' | 'announcement' | 'gif' | 'sticker';
  mediaUrl?: string | null;
  mediaTitle?: string | null;
  replyToId?: string | null;
  attachmentFile?: File | null;
  maxUploadBytes?: number;
  uploadTierLabel?: string;
  onUploadProgress?: (percent: number) => void;
  voiceBlob?: { file: File; durationSeconds: number; waveformPeaks?: number[] } | null;
  clientNonce?: string | null;
}): Promise<Message> {
  const client = requireSupabaseClient();
  let messageType: Message['message_type'] = params.messageType ?? 'text';
  let attachmentUrl: string | null = params.mediaUrl ?? null;
  let attachmentName: string | null = params.mediaTitle ?? null;
  let attachmentMime: string | null =
    params.messageType === 'gif'
      ? 'image/gif'
      : params.messageType === 'sticker'
      ? 'image/webp'
      : null;
  let attachmentSize: number | null = null;
  let durationSeconds: number | null = null;
  let waveformPeaks: number[] | null = null;
  let uploadedVoicePath: string | null = null;

  if (params.voiceBlob) {
    const check = validateAttachmentFile(params.voiceBlob.file, 'voice');
    if (!check.ok) throw new Error(check.error);

    const ext = params.voiceBlob.file.name.split('.').pop() || 'webm';
    const path = `${params.conversationId}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
    const cleanMime = (params.voiceBlob.file.type || 'audio/webm').split(';')[0]?.trim() || 'audio/webm';
    const { error: uploadErr } = await client.storage
      .from('voice-messages')
      .upload(path, params.voiceBlob.file, {
        cacheControl: '3600',
        upsert: false,
        contentType: cleanMime,
      });
    if (uploadErr) throw uploadErr;

    uploadedVoicePath = path;
    messageType = 'voice';
    attachmentUrl = `storage://voice-messages/${path}`;
    attachmentName = params.voiceBlob.file.name;
    attachmentMime = cleanMime;
    attachmentSize = params.voiceBlob.file.size;
    durationSeconds = Math.max(1, Math.round(params.voiceBlob.durationSeconds));
    if (Array.isArray(params.voiceBlob.waveformPeaks) && params.voiceBlob.waveformPeaks.length > 0) {
      waveformPeaks = params.voiceBlob.waveformPeaks
        .slice(0, 64)
        .map((n) => Math.max(0.08, Math.min(1, Number(Number(n).toFixed(3)) || 0.15)));
    }
  } else if (params.attachmentFile) {
    const check = validateAttachmentFile(params.attachmentFile, 'chat', {
      maxBytes: params.maxUploadBytes,
      tierLabel: params.uploadTierLabel,
    });
    if (!check.ok) throw new Error(check.error);

    params.onUploadProgress?.(10);

    // Run authoritative upload validation and video metadata probe in parallel for faster uploads
    const [serverCheck, videoMeta] = await Promise.all([
      firebaseAuth?.currentUser
        ? validateMediaUpload({
            fileName: params.attachmentFile.name,
            mimeType: params.attachmentFile.type || 'application/octet-stream',
            fileSize: params.attachmentFile.size,
            conversationId: params.conversationId,
          })
        : Promise.resolve({ allowed: true as const, error: undefined }),
      check.mediaType === 'video'
        ? probeVideoFileMetadata(params.attachmentFile)
        : Promise.resolve(null),
    ]);

    if (!serverCheck.allowed) {
      throw new Error(serverCheck.error || 'File exceeds your plan upload limit.');
    }
    if (videoMeta?.durationSeconds && videoMeta.durationSeconds > 0) {
      durationSeconds = videoMeta.durationSeconds;
    }

    params.onUploadProgress?.(28);
    const ext = params.attachmentFile.name.split('.').pop() || 'bin';
    const path = `${params.conversationId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const cacheControl = check.mediaType === 'video' ? '86400' : '3600';
    const contentType = params.attachmentFile.type || undefined;

    let uploadErr: unknown = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await client.storage
        .from('chat-media')
        .upload(path, params.attachmentFile, {
          cacheControl,
          upsert: false,
          contentType,
        });
      uploadErr = result.error;
      if (!uploadErr) break;
      const errMsg = String((uploadErr as { message?: unknown })?.message ?? uploadErr ?? '');
      if (/already exists|duplicate|unauthorized|forbidden|too large|payload/i.test(errMsg)) {
        break;
      }
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    }
    if (uploadErr) throw uploadErr;
    params.onUploadProgress?.(82);

    messageType = check.mediaType;
    attachmentUrl = `storage://chat-media/${path}`;
    attachmentName = params.attachmentFile.name;
    attachmentMime = params.attachmentFile.type || 'application/octet-stream';
    attachmentSize = params.attachmentFile.size;
    params.onUploadProgress?.(94);
  }

  if (params.messageType === 'gif' || params.messageType === 'sticker') {
    if (!attachmentUrl?.trim()) {
      throw new Error('Selected GIF or sticker URL is missing. Please try another item.');
    }
    if (!isSafeMediaUrl(attachmentUrl)) {
      throw new Error('Selected GIF or sticker URL is invalid or unsafe.');
    }
  }

  const insertPayload: Record<string, unknown> = {
    conversation_id: params.conversationId,
    sender_id: params.senderId,
    content: params.content.trim(),
    message_type: messageType,
    attachment_url: attachmentUrl,
    attachment_name: attachmentName,
    attachment_mime: attachmentMime,
    attachment_size: attachmentSize,
    duration_seconds: durationSeconds,
    reply_to_id: params.replyToId ?? null,
    ...(waveformPeaks ? { waveform_peaks: waveformPeaks } : {}),
    ...(params.channelId ? { channel_id: params.channelId } : {}),
    ...(params.clientNonce ? { client_nonce: params.clientNonce } : {}),
  };

  // Server-authoritative authorization for group channels (never bypasses 403/401/400)
  let data: Record<string, any> | null = null;
  let error: any = null;

  if (params.channelId && firebaseAuth?.currentUser) {
    try {
      const apiRes = await fetchGroupApi<{ message: Message }>(
        `/${encodeURIComponent(params.conversationId)}/channels/${encodeURIComponent(params.channelId)}/messages`,
        {
          method: 'POST',
          body: JSON.stringify(insertPayload),
        }
      );
      data = apiRes.message as unknown as Record<string, any>;
    } catch (apiErr) {
      const msg = extractApiErrorMessage(apiErr);
      if (uploadedVoicePath) {
        await client.storage.from('voice-messages').remove([uploadedVoicePath]).catch(() => {});
      }
      throw new Error(msg);
    }
  } else {
    const primary = await client
      .from('messages')
      .insert(insertPayload)
      .select('*')
      .single();
    data = primary.data as Record<string, any> | null;
    error = primary.error;
    if (error && isMissingSchemaObjectError(error)) {
      if (params.channelId) delete insertPayload.channel_id;
      if (waveformPeaks) delete insertPayload.waveform_peaks;
      if (params.clientNonce) delete insertPayload.client_nonce;
      const retry = await client.from('messages').insert(insertPayload).select('*').single();
      data = retry.data as Record<string, any> | null;
      error = retry.error;
    }
  }
  // Backwards-compatibility fallback when Migration 026 has not yet added 'gif'/'sticker'
  // to public.messages.messages_message_type_check (Postgres error 23514).
  if (
    error &&
    (messageType === 'gif' || messageType === 'sticker') &&
    (error.code === '23514' ||
      String(error.message || '').toLowerCase().includes('message_type'))
  ) {
    const fallbackPayload: Record<string, unknown> = {
      ...insertPayload,
      message_type: 'image',
      attachment_mime: attachmentMime || (messageType === 'gif' ? 'image/gif' : 'image/webp'),
    };
    const retry = await client.from('messages').insert(fallbackPayload).select('*').single();
    data = retry.data;
    error = retry.error;
  }
  if (error) {
    if (uploadedVoicePath) {
      await client.storage.from('voice-messages').remove([uploadedVoicePath]).catch(() => {});
    }
    if (error instanceof Error) throw error;
    const msg =
      typeof (error as { message?: unknown }).message === 'string' &&
      (error as { message: string }).message.trim()
        ? (error as { message: string }).message.trim()
        : 'Unable to send message.';
    throw new Error(msg);
  }

  const created = data as Message;
  if (waveformPeaks && !created.waveform_peaks) {
    created.waveform_peaks = waveformPeaks;
  }
  if (!params.channelId && created?.id && firebaseAuth?.currentUser) {
    void dispatchDmPushNotification(params.conversationId, created.id).catch(() => {});
  }
  const parsedCreatedRef = parseStorageRef(created.attachment_url);
  if (parsedCreatedRef) {
    created.attachment_storage_ref = parsedCreatedRef.rawRef;
    const { data: signed } = await client.storage
      .from(parsedCreatedRef.bucket)
      .createSignedUrl(parsedCreatedRef.objectPath, DEFAULT_SIGNED_URL_TTL_SECONDS);
    if (signed?.signedUrl) {
      cacheSignedUrl(parsedCreatedRef.rawRef, signed.signedUrl, DEFAULT_SIGNED_URL_TTL_SECONDS);
      created.attachment_url = signed.signedUrl;
    }
  }

  created.clientNonce = created.client_nonce ?? params.clientNonce ?? null;
  created.deliveryStatus = 'sent';
  return created;
}

export async function editMessage(messageId: string, newContent: string) {
  const client = requireSupabaseClient();
  const trimmed = newContent.trim();
  if (!trimmed) throw new Error('Message content cannot be empty.');
  const { error } = await client
    .from('messages')
    .update({ content: trimmed, edited_at: new Date().toISOString() })
    .eq('id', messageId);
  if (error) throw error;
}

export async function deleteMessage(messageId: string) {
  const client = requireSupabaseClient();
  const { error } = await client
    .from('messages')
    .update({
      content: '',
      attachment_url: null,
      deleted_at: new Date().toISOString(),
    })
    .eq('id', messageId);
  if (error) throw error;
}

function isRlsOrPermissionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; status?: unknown; message?: unknown };
  const code = typeof e.code === 'string' ? e.code : '';
  const status = typeof e.status === 'number' ? e.status : 0;
  const msg = typeof e.message === 'string' ? e.message.toLowerCase() : '';
  return (
    code === '42501' ||
    code === 'PGRST301' ||
    status === 401 ||
    status === 403 ||
    msg.includes('row-level security') ||
    msg.includes('permission denied') ||
    msg.includes('jwt')
  );
}

export async function toggleReaction(
  messageId: string,
  userId: string,
  emoji: string
): Promise<{ action: 'added' | 'removed'; reactions?: MessageReaction[] }> {
  const cleanEmoji = emoji.trim();
  if (!cleanEmoji) throw new Error('Emoji is required.');

  const client = requireSupabaseClient();
  try {
    const { data: existing, error: selErr } = await client
      .from('message_reactions')
      .select('id')
      .eq('message_id', messageId)
      .eq('user_id', userId)
      .eq('emoji', cleanEmoji)
      .maybeSingle();
    if (selErr) throw selErr;

    let action: 'added' | 'removed' = 'added';
    if (existing) {
      const { error: delErr } = await client
        .from('message_reactions')
        .delete()
        .eq('message_id', messageId)
        .eq('user_id', userId)
        .eq('emoji', cleanEmoji);
      if (delErr) throw delErr;
      action = 'removed';
    } else {
      const { error: insErr } = await client
        .from('message_reactions')
        .insert({ message_id: messageId, user_id: userId, emoji: cleanEmoji });
      if (insErr && insErr.code !== '23505') throw insErr;
      action = 'added';
    }

    const { data: updatedRows } = await client
      .from('message_reactions')
      .select('id, message_id, user_id, emoji, created_at')
      .eq('message_id', messageId)
      .order('created_at', { ascending: true });

    return {
      action,
      reactions: (updatedRows ?? undefined) as MessageReaction[] | undefined,
    };
  } catch (err) {
    if (isRlsOrPermissionError(err)) {
      const res = await fetchGroupApi<{
        action: 'added' | 'removed';
        reactions: MessageReaction[];
      }>(`/messages/${encodeURIComponent(messageId)}/reactions`, {
        method: 'POST',
        body: JSON.stringify({ emoji: cleanEmoji }),
      });
      return { action: res.action, reactions: res.reactions };
    }
    throw err;
  }
}

export async function markMessagesRead(
  conversationId: string,
  messageIds: string[],
  userId: string
): Promise<{ markedIds: string[]; readAt: string }> {
  const client = requireSupabaseClient();
  const readAt = new Date().toISOString();
  const uniqueIds = Array.from(new Set(messageIds.map((id) => id.trim()).filter(Boolean)));

  if (uniqueIds.length === 0) {
    await client
      .from('conversation_members')
      .update({ last_read_at: readAt })
      .eq('conversation_id', conversationId)
      .eq('user_id', userId);
    return { markedIds: [], readAt };
  }

  try {
    const { error: memberError } = await client
      .from('conversation_members')
      .update({ last_read_at: readAt })
      .eq('conversation_id', conversationId)
      .eq('user_id', userId);
    if (memberError && import.meta.env.DEV) {
      console.warn('[flickApi] Failed to update conversation_members.last_read_at:', memberError.message);
    }

    const rows = uniqueIds.map((id) => ({ message_id: id, user_id: userId, read_at: readAt }));
    const { error: readsError } = await client
      .from('message_reads')
      .upsert(rows, { onConflict: 'message_id,user_id', ignoreDuplicates: true });
    if (readsError) throw readsError;
    if (memberError) {
      // Ensure last_read_at is persisted server-side too when direct update was blocked
      void fetchGroupApi<{ markedIds: string[]; readAt: string }>(
        `/conversations/${encodeURIComponent(conversationId)}/reads`,
        {
          method: 'POST',
          body: JSON.stringify({ messageIds: uniqueIds }),
        }
      ).catch(() => {});
    }

    return { markedIds: uniqueIds, readAt };
  } catch (err) {
    try {
      return await fetchGroupApi<{ markedIds: string[]; readAt: string }>(
        `/conversations/${encodeURIComponent(conversationId)}/reads`,
        {
          method: 'POST',
          body: JSON.stringify({ messageIds: uniqueIds }),
        }
      );
    } catch (fallbackErr) {
      if (isRlsOrPermissionError(err)) throw fallbackErr;
      throw err;
    }
  }
}

export async function uploadPublicAsset(
  bucket: 'avatars' | 'banners' | 'group-assets',
  userId: string,
  file: File
): Promise<string> {
  const cleanUserId = userId.trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanUserId)) {
    throw new Error('Verified profile UUID is required before uploading assets.');
  }

  const check = validateAttachmentFile(
    file,
    bucket === 'avatars' ? 'avatar' : bucket === 'banners' ? 'banner' : 'group'
  );
  if (!check.ok) throw new Error(check.error);

  const client = requireSupabaseClient();

  const resolvedImage = resolveSafeImageContentType(file);
  const uploadPath = `${cleanUserId}/${Date.now()}-${generateCollisionResistantSuffix()}.${resolvedImage.ext}`;

  const fbUser = firebaseAuth?.currentUser ?? null;
  const firebaseUid = fbUser?.uid ?? null;
  if (firebaseAuth && !fbUser) {
    throw new StorageUploadError(
      'Your Firebase session has expired. Please sign in again before uploading.',
      {
        firebaseUid: null,
        resolvedProfileId: null,
        bucket,
        uploadPath,
        httpStatus: 401,
        supabaseCode: 'AUTH_REQUIRED',
        supabaseMessage: 'No active Firebase user session.',
      }
    );
  }

  // Safely check resolved Supabase profile UUID (non-blocking if RPC is unavailable)
  let resolvedProfileId: string | null = null;
  try {
    const rpcRes = await client.rpc('get_my_profile_id');
    if (typeof rpcRes.data === 'string' && rpcRes.data.trim()) {
      resolvedProfileId = rpcRes.data.trim();
    }
  } catch {
    resolvedProfileId = null;
  }

  const effectiveFolderId = resolvedProfileId || cleanUserId;
  const finalUploadPath = `${effectiveFolderId}/${Date.now()}-${generateCollisionResistantSuffix()}.${resolvedImage.ext}`;

  const { error } = await client.storage.from(bucket).upload(finalUploadPath, file, {
    cacheControl: '3600',
    upsert: false,
    contentType: resolvedImage.mime || file.type || undefined,
  });

  if (error) {
    const errObj = error as {
      message?: string;
      statusCode?: string | number;
      status?: number;
      error?: string;
      code?: string;
    };
    const msg = errObj.message || 'Unknown upload error.';
    const httpStatus = errObj.statusCode ?? errObj.status ?? null;
    const supabaseCode = errObj.code ?? errObj.error ?? null;
    const diagnostics: UploadDiagnostics = {
      firebaseUid,
      resolvedProfileId,
      bucket,
      uploadPath: finalUploadPath,
      httpStatus,
      supabaseCode,
      supabaseMessage: msg,
    };

    // Safe diagnostic log (never logs Firebase ID tokens, credentials, or admin keys)
    console.error('[FLICK Storage Upload Failure]', diagnostics);

    if (msg.includes('Bucket not found')) {
      throw new StorageUploadError(
        `Storage bucket '${bucket}' not found (HTTP ${httpStatus ?? '404'}). Ensure all 5 buckets exist in Supabase Storage.`,
        diagnostics
      );
    }
    if (
      msg.toLowerCase().includes('row-level security') ||
      msg.toLowerCase().includes('accessdenied') ||
      msg.toLowerCase().includes('signature verification') ||
      String(httpStatus) === '403'
    ) {
      throw new StorageUploadError(
        `Storage upload to '${bucket}' was rejected by RLS policy (HTTP ${httpStatus ?? '403'}, code: ${supabaseCode ?? 'AccessDenied'}, path: ${finalUploadPath}). ${msg}`,
        diagnostics
      );
    }
    throw new StorageUploadError(
      `Upload to '${bucket}' failed${httpStatus ? ` (HTTP ${httpStatus})` : ''}: ${msg}`,
      diagnostics
    );
  }

  const { data } = client.storage.from(bucket).getPublicUrl(finalUploadPath);
  if (!data?.publicUrl || !isSafeMediaUrl(data.publicUrl)) {
    throw new Error(`Upload completed to '${bucket}', but returned an invalid public URL.`);
  }
  return data.publicUrl;
}

export async function updateGroupSettings(
  conversationId: string,
  updates: Partial<
    Pick<
      Conversation,
      | 'name'
      | 'description'
      | 'is_public'
      | 'icon_url'
      | 'banner_url'
      | 'voice_room_enabled'
      | 'announcements_only'
      | 'discoverable'
      | 'require_approval'
      | 'privacy_level'
      | 'default_notifications'
      | 'slowmode_seconds'
    >
  >
) {
  const res = await fetchGroupApi<{ group: Conversation }>(`/${encodeURIComponent(conversationId)}/settings`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
  return res.group;
}

export async function updateMemberRole(
  conversationId: string,
  targetUserId: string,
  role: GroupRole
) {
  if (firebaseAuth?.currentUser) {
    try {
      await patchGroupMember(conversationId, targetUserId, { role });
      return;
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status && status < 500) {
        throw err;
      }
    }
  }
  const client = requireSupabaseClient();
  const { error } = await client
    .from('conversation_members')
    .update({ role })
    .eq('conversation_id', conversationId)
    .eq('user_id', targetUserId);
  if (error) throw error;
}

export async function removeGroupMember(conversationId: string, targetUserId: string) {
  if (firebaseAuth?.currentUser) {
    try {
      await kickGroupMember(conversationId, targetUserId);
      return;
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status && status < 500) {
        throw err;
      }
    }
  }
  const client = requireSupabaseClient();
  const { error } = await client
    .from('conversation_members')
    .delete()
    .eq('conversation_id', conversationId)
    .eq('user_id', targetUserId);
  if (error) throw error;
}

export async function fetchNotifications(userId: string): Promise<AppNotification[]> {
  return workspaceRequestDeduper.run(`notifications:${userId}`, () =>
    perfDiagnostics.measureAsync('fetchNotifications', async () => {
      const client = requireSupabaseClient();
      const { data, error } = await client
        .from('notifications')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(60);
      if (error) {
        if (isRlsPolicyError(error)) {
          const res = await fetchAuthedJsonApi<{ notifications?: AppNotification[] }>(
            '/api',
            '/notifications'
          );
          return Array.isArray(res.notifications) ? res.notifications : [];
        }
        throw error;
      }

      const rows = (data ?? []) as AppNotification[];
      const actorIds = Array.from(new Set(rows.map((r) => r.actor_id).filter(Boolean))) as string[];
      if (actorIds.length === 0) return rows;

      const map = await fetchPublicProfilesMap(client, actorIds).catch(() => new Map<string, Profile>());
      return rows.map((r) => ({ ...r, actor: r.actor_id ? map.get(r.actor_id) : undefined }));
    })
  );
}

export async function markNotificationRead(notificationId: string) {
  const client = requireSupabaseClient();
  const { error } = await client.from('notifications').update({ is_read: true }).eq('id', notificationId);
  if (error && isRlsPolicyError(error)) {
    await fetchAuthedJsonApi('/api', `/notifications/${encodeURIComponent(notificationId)}/read`, {
      method: 'PATCH',
    });
  }
}

export async function markAllNotificationsRead(userId: string) {
  const client = requireSupabaseClient();
  const { error } = await client.from('notifications').update({ is_read: true }).eq('user_id', userId);
  if (error && isRlsPolicyError(error)) {
    await fetchAuthedJsonApi('/api', '/notifications/read-all', { method: 'POST' });
  }
}

export async function clearAllNotifications(userId: string) {
  const client = requireSupabaseClient();
  const { error } = await client.from('notifications').delete().eq('user_id', userId);
  if (error && isRlsPolicyError(error)) {
    await fetchAuthedJsonApi('/api', '/notifications', { method: 'DELETE' });
  }
}

export async function fetchVoiceParticipants(conversationId: string): Promise<VoiceParticipant[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('voice_room_participants')
    .select('*')
    .eq('conversation_id', conversationId);
  if (error) throw error;

  const list = dedupeByKey((data ?? []) as VoiceParticipant[], (v) => v.user_id);
  if (list.length === 0) return [];
  const ids = list.map((v) => v.user_id);
  const map = await fetchPublicProfilesMap(client, ids).catch(() => new Map<string, Profile>());
  return list.map((item) => ({ ...item, profile: map.get(item.user_id) }));
}

export async function fetchDiscoverFeed(currentUserId: string): Promise<{
  recommendedPlayers: Profile[];
  events: GamingEvent[];
  recruitments: TeamRecruitment[];
  announcements: CommunityAnnouncement[];
}> {
  return workspaceRequestDeduper.run(`discover:${currentUserId}`, async () => {
    const client = requireSupabaseClient();
    const [recommendedPlayers, eventsRes, recRes, annRes] = await Promise.all([
      fetchRecommendedPlayers(currentUserId),
      client.from('gaming_events').select('*').order('starts_at', { ascending: true }).limit(12),
      client.from('team_recruitments').select('*').order('created_at', { ascending: false }).limit(12),
      client.from('community_announcements').select('*').order('created_at', { ascending: false }).limit(10),
    ]);

    return {
      recommendedPlayers,
      events: (eventsRes.data ?? []) as GamingEvent[],
      recruitments: (recRes.data ?? []) as TeamRecruitment[],
      announcements: (annRes.data ?? []) as CommunityAnnouncement[],
    };
  });
}

export async function createGamingEvent(params: {
  organizerId: string;
  title: string;
  gameTitle: string;
  description: string;
  startsAt: string;
}) {
  const client = requireSupabaseClient();
  const { error } = await client.from('gaming_events').insert({
    organizer_id: params.organizerId,
    title: params.title.trim(),
    game_title: params.gameTitle.trim(),
    description: params.description.trim(),
    starts_at: params.startsAt,
  });
  if (error) throw error;
}

export async function createTeamRecruitment(params: {
  authorId: string;
  title: string;
  gameTitle: string;
  rolesNeeded: string;
  rankRequirement: string;
  region: string;
}) {
  const client = requireSupabaseClient();
  const { error } = await client.from('team_recruitments').insert({
    author_id: params.authorId,
    title: params.title.trim(),
    game_title: params.gameTitle.trim(),
    roles_needed: params.rolesNeeded.trim(),
    rank_requirement: params.rankRequirement.trim() || 'Any Rank',
    region: params.region.trim() || 'Global',
  });
  if (error) throw error;
}

export async function createCommunityAnnouncement(params: {
  authorId: string;
  title: string;
  body: string;
}) {
  const client = requireSupabaseClient();
  const { error } = await client.from('community_announcements').insert({
    author_id: params.authorId,
    title: params.title.trim(),
    body: params.body.trim(),
  });
  if (error) throw error;
}

export async function submitReport(params: {
  reporterId: string;
  conversationId?: string | null;
  targetUserId?: string;
  targetMessageId?: string;
  reason: string;
}) {
  const client = requireSupabaseClient();
  const payload: Record<string, unknown> = {
    reporter_id: params.reporterId,
    target_user_id: params.targetUserId ?? null,
    target_message_id: params.targetMessageId ?? null,
    reason: params.reason.trim(),
    ...(params.conversationId ? { conversation_id: params.conversationId } : {}),
  };
  let { error } = await client.from('reports').insert(payload);
  if (error && params.conversationId && isMissingSchemaObjectError(error)) {
    delete payload.conversation_id;
    const retry = await client.from('reports').insert(payload);
    error = retry.error;
  }
  if (error) throw error;
}

export async function markChannelRead(channelId: string, userId: string): Promise<void> {
  const client = requireSupabaseClient();
  const { error } = await client
    .from('channel_reads')
    .upsert(
      { channel_id: channelId, user_id: userId, last_read_at: new Date().toISOString() },
      { onConflict: 'channel_id,user_id' }
    );
  if (error && !isMissingSchemaObjectError(error)) {
    throw error;
  }
}

export async function fetchGroupSchemaStatus(): Promise<{
  migration009Applied: boolean;
  missingTables: string[];
}> {
  return fetchGroupApi<{ migration009Applied: boolean; missingTables: string[] }>(
    '/schema-status'
  );
}

export async function fetchDiscoverCommunities(params?: {
  q?: string;
  category?: string;
  featured?: boolean;
}): Promise<
  Array<
    Conversation & {
      is_member?: boolean;
      has_pending_request?: boolean;
    }
  >
> {
  const qs = new URLSearchParams();
  if (params?.q) qs.set('q', params.q);
  if (params?.category && params.category !== 'All') qs.set('category', params.category);
  if (params?.featured) qs.set('featured', 'true');
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await fetchGroupApi<{
    groups: Array<Conversation & { is_member?: boolean; has_pending_request?: boolean }>;
  }>(`/discover${suffix}`);
  return res.groups ?? [];
}

export async function fetchGroupWorkspace(
  groupId: string,
  opts?: { lite?: boolean; force?: boolean }
): Promise<GroupWorkspacePayload> {
  const mode = opts?.lite ? 'lite' : 'full';
  const cacheKey = `${groupId}:${mode}`;
  if (!opts?.force) {
    const cachedFull = groupWorkspaceTtlCache.get(`${groupId}:full`);
    if (cachedFull) {
      perfDiagnostics.recordCacheHit(`workspace:${groupId}:full`);
      return cachedFull;
    }
    if (opts?.lite) {
      const cachedLite = groupWorkspaceTtlCache.get(cacheKey);
      if (cachedLite) {
        perfDiagnostics.recordCacheHit(`workspace:${cacheKey}`);
        return cachedLite;
      }
    }
  } else {
    invalidateGroupWorkspaceCache(groupId);
  }

  return workspaceRequestDeduper.run(`workspace:${cacheKey}`, () =>
    perfDiagnostics.measureAsync(`fetchGroupWorkspace:${mode}`, async () => {
      const suffix = opts?.lite ? '?lite=1' : '';
      const payload = await fetchGroupApi<GroupWorkspacePayload>(
        `/${encodeURIComponent(groupId)}/workspace${suffix}`
      );
      groupWorkspaceTtlCache.set(cacheKey, payload);
      return payload;
    })
  );
}

export async function patchGroupSettings(
  groupId: string,
  updates: Partial<
    Pick<
      Conversation,
      | 'name'
      | 'description'
      | 'icon_url'
      | 'banner_url'
      | 'accent_color'
      | 'icon_emoji'
      | 'category'
      | 'is_public'
      | 'discoverable'
      | 'require_approval'
      | 'voice_room_enabled'
      | 'announcements_only'
      | 'privacy_level'
      | 'default_notifications'
      | 'slowmode_seconds'
      | 'is_verified'
      | 'is_featured'
      | 'community_type'
      | 'server_tag'
      | 'server_tag_icon_key'
      | 'server_tag_icon_url'
      | 'server_tag_bg_color'
      | 'server_tag_text_color'
      | 'server_tag_size_config'
      | 'member_visibility'
      | 'server_template'
      | 'theme_preset'
      | 'welcome_message'
      | 'member_rules'
      | 'allow_direct_messages'
      | 'allow_message_requests'
      | 'filter_unknown_members'
      | 'hide_muted_channels'
      | 'automod_enabled'
      | 'automod_blocked_words'
      | 'automod_anti_spam'
      | 'security_verification_level'
      | 'security_join_protection'
      | 'security_suspicious_alerts'
      | 'community_enabled'
      | 'inactive_channel_id'
      | 'inactive_timeout_seconds'
      | 'system_channel_id'
      | 'system_welcome_messages'
      | 'system_welcome_stickers'
      | 'system_boost_messages'
      | 'system_setup_tips'
      | 'show_boost_progress_bar'
      | 'welcome_templates'
      | 'welcome_random_enabled'
      | 'inactive_warning_seconds'
      | 'inactive_auto_archive'
      | 'automod_config'
      | 'speech_alerts_config'
      | 'custom_invite_slug'
      | 'invite_banner_url'
      | 'voice_bitrate_kbps'
      | 'hd_streaming_enabled'
      | 'server_tag_badge_pack'
      | 'message_settings'
    >
  >
): Promise<Conversation> {
  const res = await fetchGroupApi<{ group: Conversation }>(
    `/${encodeURIComponent(groupId)}/settings`,
    {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }
  );
  invalidateWorkspaceCaches();
  return res.group;
}

export async function transferGroupOwnership(groupId: string, newOwnerId: string): Promise<void> {
  await fetchGroupApi(`/${encodeURIComponent(groupId)}/transfer-ownership`, {
    method: 'POST',
    body: JSON.stringify({ newOwnerId }),
  });
}

export async function deleteGroupCommunity(groupId: string, confirmName: string): Promise<void> {
  await fetchGroupApi(`/${encodeURIComponent(groupId)}`, {
    method: 'DELETE',
    body: JSON.stringify({ confirmName }),
  });
}

export async function leaveGroupCommunity(groupId: string): Promise<void> {
  await fetchGroupApi(`/${encodeURIComponent(groupId)}/leave`, {
    method: 'POST',
  });
}

export async function createCustomGroupRole(
  groupId: string,
  payload: {
    name: string;
    description?: string | null;
    color: string;
    icon_emoji?: string | null;
    icon_url?: string | null;
    display_separately?: boolean;
    allow_mention?: boolean;
    position?: number;
    permissions: Partial<GroupPermissions>;
  }
): Promise<GroupRoleDef> {
  const res = await fetchGroupApi<{ role: GroupRoleDef }>(
    `/${encodeURIComponent(groupId)}/roles`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  invalidateWorkspaceCaches();
  invalidateChannelDetailsCache(groupId);
  return res.role;
}

export async function updateGroupRoleDef(
  groupId: string,
  roleId: string,
  payload: {
    name?: string;
    description?: string | null;
    color?: string;
    icon_emoji?: string | null;
    icon_url?: string | null;
    display_separately?: boolean;
    allow_mention?: boolean;
    position?: number;
    permissions?: Partial<GroupPermissions>;
  }
): Promise<GroupRoleDef> {
  const res = await fetchGroupApi<{ role: GroupRoleDef }>(
    `/${encodeURIComponent(groupId)}/roles/${encodeURIComponent(roleId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
  invalidateWorkspaceCaches();
  invalidateChannelDetailsCache(groupId);
  return res.role;
}

export async function uploadBoosterRoleIcon(
  groupId: string,
  payload: { dataUrl: string }
): Promise<{ iconUrl: string }> {
  return fetchGroupApi<{ iconUrl: string }>(
    `/${encodeURIComponent(groupId)}/booster-role/icon`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export async function createCustomBoosterRole(
  groupId: string,
  payload: {
    name: string;
    color: string;
    icon_emoji?: string | null;
    icon_url?: string | null;
    display_separately?: boolean;
    allow_mention?: boolean;
    permissions?: Partial<GroupPermissions>;
  }
): Promise<GroupRoleDef> {
  const res = await fetchGroupApi<{ role: GroupRoleDef }>(
    `/${encodeURIComponent(groupId)}/booster-role`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  invalidateWorkspaceCaches();
  invalidateChannelDetailsCache(groupId);
  return res.role;
}

export async function updateCustomBoosterRole(
  groupId: string,
  roleId: string,
  payload: {
    name?: string;
    color?: string;
    icon_emoji?: string | null;
    icon_url?: string | null;
    display_separately?: boolean;
    allow_mention?: boolean;
    permissions?: Partial<GroupPermissions>;
  }
): Promise<GroupRoleDef> {
  const res = await fetchGroupApi<{ role: GroupRoleDef }>(
    `/${encodeURIComponent(groupId)}/booster-role/${encodeURIComponent(roleId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
  invalidateWorkspaceCaches();
  invalidateChannelDetailsCache(groupId);
  return res.role;
}

export async function assignRoleMembers(
  groupId: string,
  roleId: string,
  userIds: string[]
): Promise<{ assignedCount: number; roleId: string }> {
  const res = await fetchGroupApi<{ assignedCount: number; roleId: string }>(
    `/${encodeURIComponent(groupId)}/roles/${encodeURIComponent(roleId)}/members`,
    {
      method: 'POST',
      body: JSON.stringify({ userIds }),
    }
  );
  invalidateWorkspaceCaches();
  invalidateChannelDetailsCache(groupId);
  return res;
}

export async function removeRoleMember(
  groupId: string,
  roleId: string,
  userId: string
): Promise<void> {
  await fetchGroupApi(
    `/${encodeURIComponent(groupId)}/roles/${encodeURIComponent(roleId)}/members/${encodeURIComponent(userId)}`,
    { method: 'DELETE' }
  );
  invalidateWorkspaceCaches();
  invalidateChannelDetailsCache(groupId);
}

export async function deleteGroupRoleDef(groupId: string, roleId: string): Promise<void> {
  await fetchGroupApi(`/${encodeURIComponent(groupId)}/roles/${encodeURIComponent(roleId)}`, {
    method: 'DELETE',
  });
  invalidateWorkspaceCaches();
  invalidateChannelDetailsCache(groupId);
}

export async function reorderGroupRoles(
  groupId: string,
  roleIds: string[]
): Promise<GroupRoleDef[]> {
  const res = await fetchGroupApi<{ roles: GroupRoleDef[] }>(
    `/${encodeURIComponent(groupId)}/roles/reorder`,
    {
      method: 'POST',
      body: JSON.stringify({ roleIds }),
    }
  );
  invalidateWorkspaceCaches();
  return res.roles;
}

export async function patchGroupMember(
  groupId: string,
  userId: string,
  payload: {
    role?: GroupRole;
    custom_role_id?: string | null;
    additional_role_ids?: string[];
    nickname?: string | null;
    is_verified?: boolean;
    is_restricted?: boolean;
    notify_level?: 'all' | 'mentions' | 'nothing' | 'mute';
    action?: 'unmute';
    hide_muted_channels?: boolean;
    speech_alerts_enabled?: boolean;
  }
): Promise<ConversationMember> {
  const res = await fetchGroupApi<{ member: ConversationMember }>(
    `/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
  invalidateWorkspaceCaches();
  invalidateChannelDetailsCache(groupId);
  return res.member;
}

export async function updateGroupNotifications(
  groupId: string,
  payload: {
    notify_level?: 'all' | 'mentions' | 'nothing' | 'mute';
    action?: 'unmute';
    hide_muted_channels?: boolean;
    speech_alerts_enabled?: boolean;
  }
): Promise<ConversationMember> {
  const res = await fetchGroupApi<{ member: ConversationMember }>(
    `/${encodeURIComponent(groupId)}/notifications`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    }
  );
  invalidateWorkspaceCaches();
  return res.member;
}

export async function muteGroupMember(
  groupId: string,
  userId: string,
  minutes: number,
  reason?: string
): Promise<void> {
  await fetchGroupApi(
    `/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}/mute`,
    {
      method: 'POST',
      body: JSON.stringify({ minutes, reason }),
    }
  );
}

export async function kickGroupMember(groupId: string, userId: string): Promise<void> {
  await fetchGroupApi(
    `/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}/kick`,
    {
      method: 'POST',
    }
  );
}

export async function banGroupMember(
  groupId: string,
  userId: string,
  reason?: string
): Promise<void> {
  await fetchGroupApi(
    `/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}/ban`,
    {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }
  );
}

export async function unbanGroupMember(groupId: string, userId: string): Promise<void> {
  await fetchGroupApi(`/${encodeURIComponent(groupId)}/bans/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
}

export async function reviewGroupJoinRequest(
  groupId: string,
  requestId: string,
  action: 'approved' | 'rejected'
): Promise<void> {
  await fetchGroupApi(
    `/${encodeURIComponent(groupId)}/join-requests/${encodeURIComponent(requestId)}`,
    {
      method: 'POST',
      body: JSON.stringify({ action }),
    }
  );
}

export async function fetchGroupInvitesList(groupId: string): Promise<{
  invites: GroupInvite[];
  fallbackInviteCode: string | null;
}> {
  return fetchGroupApi<{ invites: GroupInvite[]; fallbackInviteCode: string | null }>(
    `/${encodeURIComponent(groupId)}/invites`,
    { method: 'GET' }
  );
}

export async function createGroupInvite(
  groupId: string,
  payload: { expiresInHours?: number | null; maxUses?: number | null }
): Promise<GroupInvite> {
  const res = await fetchGroupApi<{ invite: GroupInvite }>(
    `/${encodeURIComponent(groupId)}/invites`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  return res.invite;
}

export async function revokeGroupInvite(groupId: string, inviteId: string): Promise<void> {
  await fetchGroupApi(
    `/${encodeURIComponent(groupId)}/invites/${encodeURIComponent(inviteId)}`,
    {
      method: 'DELETE',
    }
  );
}

export async function fetchInvitePreview(
  token: string
): Promise<import('../types/flick').InvitePreviewPayload> {
  const clean = token.trim();
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (firebaseAuth?.currentUser) {
    try {
      const idToken = await firebaseAuth.currentUser.getIdToken();
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
    } catch {
      // Unauthenticated preview is allowed
    }
  }
  const resp = await fetch(`/api/groups/invites/${encodeURIComponent(clean)}/preview`, {
    method: 'GET',
    headers,
  });
  const payload = (await resp.json().catch(() => ({}))) as import('../types/flick').InvitePreviewPayload;
  if (!payload || typeof payload !== 'object') {
    return { valid: false, status: 'error', error: 'Unable to load invite preview.' };
  }
  return payload;
}

export async function sendGroupFriendInvite(
  groupId: string,
  friendUserId: string,
  inviteToken?: string
): Promise<{
  sent: boolean;
  inviteToken: string;
  inviteUrl?: string;
  dmConversationId?: string;
  message?: Message;
  notification?: AppNotification;
}> {
  return fetchGroupApi<{
    sent: boolean;
    inviteToken: string;
    inviteUrl?: string;
    dmConversationId?: string;
    message?: Message;
    notification?: AppNotification;
  }>(
    `/${encodeURIComponent(groupId)}/invites/send-friend`,
    {
      method: 'POST',
      body: JSON.stringify({ friendUserId, inviteToken }),
    }
  );
}

export async function acceptGroupInvite(
  token: string,
  notificationId?: string | null
): Promise<{ status: 'joined' | 'already_member'; conversationId: string }> {
  return fetchGroupApi<{ status: 'joined' | 'already_member'; conversationId: string }>(
    `/invites/${encodeURIComponent(token.trim())}/accept`,
    {
      method: 'POST',
      body: JSON.stringify({ notificationId: notificationId ?? null }),
    }
  );
}

export async function declineGroupInvite(
  token: string,
  options?: { notificationId?: string | null; groupId?: string | null }
): Promise<{ declined: boolean }> {
  return fetchGroupApi<{ declined: boolean }>(
    `/invites/${encodeURIComponent(token.trim() || 'invite')}/decline`,
    {
      method: 'POST',
      body: JSON.stringify({
        notificationId: options?.notificationId ?? null,
        groupId: options?.groupId ?? null,
      }),
    }
  );
}

export async function createGroupChannel(
  groupId: string,
  payload: {
    name: string;
    description?: string;
    channel_type: GroupChannelType;
    category_id?: string | null;
    is_private?: boolean;
    is_readonly?: boolean;
    allowed_roles?: string[];
    slowmode_seconds?: number;
  }
): Promise<GroupChannel> {
  const res = await fetchGroupApi<{ channel: GroupChannel }>(
    `/${encodeURIComponent(groupId)}/channels`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  return res.channel;
}

export async function updateGroupChannel(
  groupId: string,
  channelId: string,
  payload: Partial<
    Pick<
      GroupChannel,
      | 'name'
      | 'description'
      | 'channel_type'
      | 'category_id'
      | 'position'
      | 'is_private'
      | 'is_readonly'
      | 'allowed_roles'
      | 'slowmode_seconds'
      | 'permissions'
      | 'notify_default'
      | 'sync_permissions'
    >
  >
): Promise<GroupChannel> {
  const res = await fetchGroupApi<{ channel: GroupChannel }>(
    `/${encodeURIComponent(groupId)}/channels/${encodeURIComponent(channelId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
  return res.channel;
}

export async function duplicateGroupChannel(
  groupId: string,
  channelId: string
): Promise<GroupChannel> {
  const res = await fetchGroupApi<{ channel: GroupChannel }>(
    `/${encodeURIComponent(groupId)}/channels/${encodeURIComponent(channelId)}/duplicate`,
    {
      method: 'POST',
    }
  );
  return res.channel;
}

export async function archiveGroupChannel(
  groupId: string,
  channelId: string,
  isArchived = true
): Promise<GroupChannel> {
  const res = await fetchGroupApi<{ channel: GroupChannel }>(
    `/${encodeURIComponent(groupId)}/channels/${encodeURIComponent(channelId)}/archive`,
    {
      method: 'POST',
      body: JSON.stringify({ is_archived: isArchived }),
    }
  );
  invalidateWorkspaceCaches();
  return res.channel;
}

export async function deleteGroupChannel(groupId: string, channelId: string): Promise<void> {
  await fetchGroupApi(
    `/${encodeURIComponent(groupId)}/channels/${encodeURIComponent(channelId)}`,
    {
      method: 'DELETE',
    }
  );
  invalidateWorkspaceCaches();
}

export async function reorderGroupChannels(groupId: string, channelIds: string[]): Promise<void> {
  await fetchGroupApi(`/${encodeURIComponent(groupId)}/channels/reorder`, {
    method: 'POST',
    body: JSON.stringify({ channelIds }),
  });
  invalidateWorkspaceCaches();
}

export async function fetchGroupReports(groupId: string): Promise<GroupReport[]> {
  const res = await fetchGroupApi<{ reports: GroupReport[] }>(
    `/${encodeURIComponent(groupId)}/reports`,
    { method: 'GET' }
  );
  return res.reports ?? [];
}

export async function submitGroupReport(
  groupId: string,
  payload: {
    target_type: ReportTargetType;
    target_user_id?: string | null;
    target_message_id?: string | null;
    target_channel_id?: string | null;
    reason: string;
    description?: string;
    evidence_url?: string | null;
  }
): Promise<GroupReport> {
  const res = await fetchGroupApi<{ report: GroupReport }>(
    `/${encodeURIComponent(groupId)}/reports`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  invalidateWorkspaceCaches();
  return res.report;
}

export async function resolveGroupReport(
  groupId: string,
  reportId: string,
  status: ReportWorkflowStatus | 'reviewed',
  note?: string
): Promise<GroupReport> {
  const res = await fetchGroupApi<{ report: GroupReport }>(
    `/${encodeURIComponent(groupId)}/reports/${encodeURIComponent(reportId)}/resolve`,
    {
      method: 'POST',
      body: JSON.stringify({ status, note }),
    }
  );
  invalidateWorkspaceCaches();
  return res.report;
}

export async function togglePinMessage(groupId: string, messageId: string): Promise<Message> {
  const res = await fetchGroupApi<{ message: Message }>(
    `/${encodeURIComponent(groupId)}/messages/${encodeURIComponent(messageId)}/pin`,
    {
      method: 'POST',
    }
  );
  return res.message;
}

export async function forwardMessageToTarget(
  messageId: string,
  targetConversationId: string,
  targetChannelId?: string | null
): Promise<Message> {
  const res = await fetchGroupApi<{ message: Message }>(
    `/messages/${encodeURIComponent(messageId)}/forward`,
    {
      method: 'POST',
      body: JSON.stringify({
        targetConversationId,
        targetChannelId: targetChannelId ?? null,
      }),
    }
  );
  return res.message;
}

// ── Community Categories ─────────────────────────────────────────
export async function createGroupCategory(
  groupId: string,
  name: string,
  options?: {
    is_private?: boolean;
    description?: string;
    permissions?: ChannelPermissionOverridesMap;
  }
): Promise<GroupCategory> {
  const res = await fetchGroupApi<{ category: GroupCategory }>(
    `/${encodeURIComponent(groupId)}/categories`,
    {
      method: 'POST',
      body: JSON.stringify({ name, ...(options ?? {}) }),
    }
  );
  return res.category;
}

export async function updateGroupCategory(
  groupId: string,
  categoryId: string,
  payload: Partial<
    Pick<
      GroupCategory,
      | 'name'
      | 'position'
      | 'is_collapsed'
      | 'is_collapsed_default'
      | 'is_private'
      | 'description'
      | 'permissions'
    >
  >
): Promise<GroupCategory> {
  const res = await fetchGroupApi<{ category: GroupCategory }>(
    `/${encodeURIComponent(groupId)}/categories/${encodeURIComponent(categoryId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
  return res.category;
}

export async function syncCategoryPermissions(
  groupId: string,
  categoryId: string
): Promise<{ ok: boolean; syncedChannels: number }> {
  return fetchGroupApi<{ ok: boolean; syncedChannels: number }>(
    `/${encodeURIComponent(groupId)}/categories/${encodeURIComponent(categoryId)}/sync-permissions`,
    { method: 'POST' }
  );
}

export async function deleteGroupCategory(groupId: string, categoryId: string): Promise<void> {
  await fetchGroupApi(
    `/${encodeURIComponent(groupId)}/categories/${encodeURIComponent(categoryId)}`,
    { method: 'DELETE' }
  );
}

export async function reorderGroupCategories(groupId: string, categoryIds: string[]): Promise<void> {
  await fetchGroupApi(`/${encodeURIComponent(groupId)}/categories/reorder`, {
    method: 'POST',
    body: JSON.stringify({ categoryIds }),
  });
}

// ── Advanced Channel & Category Permission Overrides (Migration 028) ──
export async function fetchPermissionOverrides(
  groupId: string,
  filter?: { targetType?: 'category' | 'channel'; targetId?: string }
): Promise<{ overrides: ChannelPermissionOverrideRecord[]; migration028Applied: boolean }> {
  const qs = new URLSearchParams();
  if (filter?.targetType) qs.set('targetType', filter.targetType);
  if (filter?.targetId) qs.set('targetId', filter.targetId);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return fetchGroupApi<{ overrides: ChannelPermissionOverrideRecord[]; migration028Applied: boolean }>(
    `/${encodeURIComponent(groupId)}/permission-overrides${suffix}`
  );
}

export async function upsertPermissionOverride(
  groupId: string,
  payload: {
    target_type: 'category' | 'channel';
    target_id: string;
    subject_type: 'role' | 'member';
    subject_id: string;
    overrides: Partial<Record<ChannelPermissionKey, PermissionOverrideState>>;
  }
): Promise<{ override: ChannelPermissionOverrideRecord | null; removed?: boolean }> {
  return fetchGroupApi<{ override: ChannelPermissionOverrideRecord | null; removed?: boolean }>(
    `/${encodeURIComponent(groupId)}/permission-overrides`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    }
  );
}

export async function deletePermissionOverride(
  groupId: string,
  overrideId: string
): Promise<void> {
  await fetchGroupApi(
    `/${encodeURIComponent(groupId)}/permission-overrides/${encodeURIComponent(overrideId)}`,
    { method: 'DELETE' }
  );
}

export async function evaluateChannelPermissions(
  groupId: string,
  payload: {
    channelId?: string | null;
    categoryId?: string | null;
    userId?: string;
  }
): Promise<EvaluatedChannelPermissions> {
  return fetchGroupApi<EvaluatedChannelPermissions>(
    `/${encodeURIComponent(groupId)}/permissions/evaluate`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

// ── Community Events & RSVP ──────────────────────────────────────
export async function fetchCommunityEvents(
  groupId: string
): Promise<{ events: CommunityEvent[]; migration027Applied: boolean }> {
  return fetchGroupApi<{ events: CommunityEvent[]; migration027Applied: boolean }>(
    `/${encodeURIComponent(groupId)}/events`
  );
}

export async function createCommunityEvent(
  groupId: string,
  payload: {
    title: string;
    description?: string;
    location?: string | null;
    starts_at: string;
    ends_at?: string | null;
    cover_url?: string | null;
  }
): Promise<CommunityEvent> {
  const res = await fetchGroupApi<{ event: CommunityEvent }>(
    `/${encodeURIComponent(groupId)}/events`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  return res.event;
}

export async function updateCommunityEvent(
  groupId: string,
  eventId: string,
  payload: Partial<Pick<CommunityEvent, 'title' | 'description' | 'location' | 'starts_at' | 'status'>>
): Promise<CommunityEvent> {
  const res = await fetchGroupApi<{ event: CommunityEvent }>(
    `/${encodeURIComponent(groupId)}/events/${encodeURIComponent(eventId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
  return res.event;
}

export async function deleteCommunityEvent(groupId: string, eventId: string): Promise<void> {
  await fetchGroupApi(
    `/${encodeURIComponent(groupId)}/events/${encodeURIComponent(eventId)}`,
    { method: 'DELETE' }
  );
}

export async function rsvpCommunityEvent(
  groupId: string,
  eventId: string,
  action: 'join' | 'leave'
): Promise<{ attending: boolean; attendees_count: number }> {
  return fetchGroupApi<{ attending: boolean; attendees_count: number }>(
    `/${encodeURIComponent(groupId)}/events/${encodeURIComponent(eventId)}/rsvp`,
    {
      method: 'POST',
      body: JSON.stringify({ action }),
    }
  );
}

// ── Community Server Boost ───────────────────────────────────────
export async function boostCommunity(
  groupId: string,
  tier = 1
): Promise<{ boost: CommunityBoost; boost_count: number; boost_level: number }> {
  return fetchGroupApi<{ boost: CommunityBoost; boost_count: number; boost_level: number }>(
    `/${encodeURIComponent(groupId)}/boost`,
    {
      method: 'POST',
      body: JSON.stringify({ tier }),
    }
  );
}

export async function fetchBoostWallet(): Promise<{
  stats: import('../types/flick').UserBoostStats;
  allocations: import('../types/flick').BoostAllocationSummary[];
  transactions: import('../types/flick').BoostTransactionRecord[];
}> {
  return fetchGroupApi('/boosts/wallet', { method: 'GET' });
}

export async function acquireBoostsWithCoins(
  quantity: number,
  idempotencyKey?: string
): Promise<{
  stats: import('../types/flick').UserBoostStats;
  coinsRemaining: number;
  alreadyProcessed: boolean;
}> {
  const res = await fetchGroupApi<{
    stats: import('../types/flick').UserBoostStats;
    coinsRemaining: number;
    alreadyProcessed: boolean;
  }>('/boosts/acquire', {
    method: 'POST',
    body: JSON.stringify({
      quantity,
      idempotencyKey:
        idempotencyKey || `boost_acq_${Date.now()}_${generateCollisionResistantSuffix()}`,
    }),
  });
  invalidateServerBoostCache();
  return res;
}

export async function fetchServerBoostOverview(
  groupId: string,
  opts?: { force?: boolean }
): Promise<import('../types/flick').ServerBoostOverviewPayload> {
  if (!opts?.force) {
    const cached = serverBoostOverviewTtlCache.get(groupId);
    if (cached) {
      perfDiagnostics.recordCacheHit(`boosts:${groupId}`);
      return cached;
    }
  } else {
    serverBoostOverviewTtlCache.invalidate(groupId);
  }

  return workspaceRequestDeduper.run(`boosts:${groupId}`, () =>
    perfDiagnostics.measureAsync('fetchServerBoostOverview', async () => {
      const payload = await fetchGroupApi<import('../types/flick').ServerBoostOverviewPayload>(
        `/${encodeURIComponent(groupId)}/boosts`,
        { method: 'GET' }
      );
      serverBoostOverviewTtlCache.set(groupId, payload);
      return payload;
    })
  );
}

export async function allocateServerBoosts(
  groupId: string,
  quantity: number,
  idempotencyKey?: string
): Promise<import('../types/flick').ServerBoostOverviewPayload & { alreadyProcessed?: boolean }> {
  const res = await fetchGroupApi<
    import('../types/flick').ServerBoostOverviewPayload & { alreadyProcessed?: boolean }
  >(`/${encodeURIComponent(groupId)}/boosts/allocate`, {
    method: 'POST',
    body: JSON.stringify({
      quantity,
      idempotencyKey:
        idempotencyKey || `boost_alloc_${Date.now()}_${generateCollisionResistantSuffix()}`,
    }),
  });
  invalidateWorkspaceCaches();
  return res;
}

export async function removeServerBoosts(
  groupId: string,
  quantity: number,
  idempotencyKey?: string
): Promise<import('../types/flick').ServerBoostOverviewPayload & { alreadyProcessed?: boolean }> {
  const res = await fetchGroupApi<
    import('../types/flick').ServerBoostOverviewPayload & { alreadyProcessed?: boolean }
  >(`/${encodeURIComponent(groupId)}/boosts/remove`, {
    method: 'POST',
    body: JSON.stringify({
      quantity,
      idempotencyKey:
        idempotencyKey || `boost_rm_${Date.now()}_${generateCollisionResistantSuffix()}`,
    }),
  });
  invalidateWorkspaceCaches();
  return res;
}

export async function reallocateServerBoosts(
  targetGroupId: string,
  sourceGroupId: string,
  quantity: number
): Promise<import('../types/flick').ServerBoostOverviewPayload> {
  const res = await fetchGroupApi<import('../types/flick').ServerBoostOverviewPayload>(
    `/${encodeURIComponent(targetGroupId)}/boosts/reallocate`,
    {
      method: 'POST',
      body: JSON.stringify({
        sourceGroupId,
        quantity,
        idempotencyKey: `boost_move_${Date.now()}_${generateCollisionResistantSuffix()}`,
      }),
    }
  );
  invalidateWorkspaceCaches();
  return res;
}

export async function activateServerBoostLevel(
  groupId: string,
  level: 1 | 2 | 3
): Promise<
  import('../types/flick').ServerBoostOverviewPayload & {
    justActivatedLevel?: number;
    alreadyActivated?: boolean;
  }
> {
  const res = await fetchGroupApi<
    import('../types/flick').ServerBoostOverviewPayload & {
      justActivatedLevel?: number;
      alreadyActivated?: boolean;
    }
  >(`/${encodeURIComponent(groupId)}/boosts/activate`, {
    method: 'POST',
    body: JSON.stringify({
      level,
      idempotencyKey: `boost_lvl_${level}_${Date.now()}_${generateCollisionResistantSuffix()}`,
    }),
  });
  invalidateWorkspaceCaches();
  return res;
}

export async function uploadServerBoostBanner(
  groupId: string,
  payload: { kind: 'banner' | 'invite_banner'; dataUrl: string }
): Promise<{ bannerUrl: string; isAnimated: boolean }> {
  const res = await fetchGroupApi<{ bannerUrl: string; isAnimated: boolean }>(
    `/${encodeURIComponent(groupId)}/boosts/upload-banner`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  invalidateWorkspaceCaches();
  return res;
}

export async function updateCustomInviteSlug(
  groupId: string,
  slug: string | null
): Promise<{ customInviteSlug: string | null }> {
  const res = await fetchGroupApi<{ customInviteSlug: string | null }>(
    `/${encodeURIComponent(groupId)}/invites/custom-slug`,
    {
      method: 'PUT',
      body: JSON.stringify({ slug }),
    }
  );
  invalidateWorkspaceCaches();
  return res;
}

// ── Community Soundboard ─────────────────────────────────────────
export async function fetchCommunitySoundboard(groupId: string): Promise<{
  sounds: import('../types/flick').CommunitySoundboardItem[];
  maxSlots: number;
  activatedLevel: number;
}> {
  return fetchGroupApi(`/${encodeURIComponent(groupId)}/soundboard`, { method: 'GET' });
}

export async function createCommunitySoundboardClip(
  groupId: string,
  payload: {
    name: string;
    emoji?: string;
    audioDataUrl?: string;
    audioUrl?: string;
    mimeType?: string;
    durationSeconds?: number;
    volume?: number;
  }
): Promise<import('../types/flick').CommunitySoundboardItem> {
  const res = await fetchGroupApi<{ sound: import('../types/flick').CommunitySoundboardItem }>(
    `/${encodeURIComponent(groupId)}/soundboard`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  return res.sound;
}

export async function deleteCommunitySoundboardClip(groupId: string, soundId: string): Promise<void> {
  await fetchGroupApi(
    `/${encodeURIComponent(groupId)}/soundboard/${encodeURIComponent(soundId)}`,
    { method: 'DELETE' }
  );
}

// ── Community Expressions (Emoji / Stickers / Icons) ─────────────
export async function fetchGroupExpressions(groupId: string): Promise<CommunityExpression[]> {
  const res = await fetchGroupApi<{ expressions?: CommunityExpression[] }>(
    `/${encodeURIComponent(groupId)}/expressions`,
    { method: 'GET' }
  );
  return Array.isArray(res.expressions) ? res.expressions : [];
}

export async function createCommunityExpression(
  groupId: string,
  payload: { kind: 'emoji' | 'sticker' | 'icon'; name: string; media_url: string }
): Promise<CommunityExpression> {
  const res = await fetchGroupApi<{ expression: CommunityExpression }>(
    `/${encodeURIComponent(groupId)}/expressions`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  invalidateWorkspaceCaches();
  return res.expression;
}

export async function uploadCommunityExpressionFile(
  groupId: string,
  payload: {
    kind: 'emoji' | 'sticker' | 'icon';
    name: string;
    dataUrl: string;
    originalDataUrl?: string;
    thumbnailDataUrl?: string;
  }
): Promise<CommunityExpression> {
  const res = await fetchGroupApi<{ expression: CommunityExpression }>(
    `/${encodeURIComponent(groupId)}/expressions/upload`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  invalidateWorkspaceCaches();
  return res.expression;
}

export async function uploadServerTagIcon(
  groupId: string,
  payload: { dataUrl: string; originalDataUrl?: string }
): Promise<{ iconUrl: string; originalUrl?: string | null }> {
  const res = await fetchGroupApi<{ iconUrl: string; originalUrl?: string | null }>(
    `/${encodeURIComponent(groupId)}/server-tag/icon`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  invalidateWorkspaceCaches();
  return res;
}

export async function renameCommunityExpression(
  groupId: string,
  exprId: string,
  name: string
): Promise<CommunityExpression> {
  const res = await fetchGroupApi<{ expression: CommunityExpression }>(
    `/${encodeURIComponent(groupId)}/expressions/${encodeURIComponent(exprId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    }
  );
  invalidateWorkspaceCaches();
  return res.expression;
}

export async function deleteCommunityExpression(groupId: string, exprId: string): Promise<void> {
  await fetchGroupApi(
    `/${encodeURIComponent(groupId)}/expressions/${encodeURIComponent(exprId)}`,
    { method: 'DELETE' }
  );
  invalidateWorkspaceCaches();
}

export async function fetchGroupSecurityAlerts(groupId: string): Promise<GroupSecurityAlert[]> {
  const res = await fetchGroupApi<{ alerts: GroupSecurityAlert[] }>(
    `/${encodeURIComponent(groupId)}/security-alerts`,
    { method: 'GET' }
  );
  return res.alerts ?? [];
}

export async function updateGroupSecurityAlert(
  groupId: string,
  alertId: string,
  status: 'open' | 'acknowledged' | 'resolved'
): Promise<GroupSecurityAlert> {
  const res = await fetchGroupApi<{ alert: GroupSecurityAlert }>(
    `/${encodeURIComponent(groupId)}/security-alerts/${encodeURIComponent(alertId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }
  );
  invalidateWorkspaceCaches();
  return res.alert;
}

// ── Community Slash Commands ─────────────────────────────────────
export async function executeCommunityCommand(
  groupId: string,
  command: string,
  channelId?: string | null
): Promise<{
  command: string;
  ephemeral?: boolean;
  message: string;
  postedMessage?: Message;
  clearedIds?: string[];
  clearedCount?: number;
  slowmodeSeconds?: number;
  inviteCode?: string;
}> {
  return fetchGroupApi(`/${encodeURIComponent(groupId)}/commands`, {
    method: 'POST',
    body: JSON.stringify({ command, channelId: channelId ?? null }),
  });
}

async function fetchShopApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  const send = async (forceRefresh: boolean) => {
    const token = await getFreshFirebaseIdToken(forceRefresh);
    if (!token) {
      throw new Error('Authentication required. Please sign in again.');
    }
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      ...((init.headers as Record<string, string>) || {}),
    };
    if (init.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    return apiFetchWithRetry(
      `/api/shop${path}`,
      {
        ...init,
        headers,
      },
      { retries: 1, timeoutMs: 15_000 }
    );
  };

  let res = await send(false);
  if (res.status === 401) {
    res = await send(true);
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; code?: string };
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status}).`) as Error & {
      status?: number;
      code?: string;
    };
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}

export async function fetchShopState(): Promise<ShopStatePayload> {
  return fetchShopApi<ShopStatePayload>('/state');
}

export async function purchaseDecoration(decorationId: string): Promise<{
  coins: number;
  ownedDecorationIds: string[];
  equippedDecorationId: string | null;
  inventory: UserDecoration[];
  decoration: AvatarDecoration;
}> {
  return fetchShopApi('/purchase', {
    method: 'POST',
    body: JSON.stringify({ decorationId }),
  });
}

export async function equipDecoration(decorationId: string | null): Promise<{
  equippedDecorationId: string | null;
}> {
  return fetchShopApi('/equip', {
    method: 'POST',
    body: JSON.stringify({ decorationId }),
  });
}

export async function claimDailyCoins(): Promise<{
  coins: number;
  awarded: number;
  transactionId?: string | null;
  lastCoinClaimAt: string;
  nextClaimAt: string;
  utcDate?: string;
}> {
  return fetchShopApi('/claim-coins', {
    method: 'POST',
  });
}

export async function purchaseProfileEffect(effectId: string): Promise<{
  coins: number;
  ownedProfileEffectIds: string[];
  equippedProfileEffectId: string | null;
  inventory: import('../types/flick').UserProfileEffect[];
  effect: import('../types/flick').ProfileEffect;
}> {
  return fetchShopApi('/effects/purchase', {
    method: 'POST',
    body: JSON.stringify({ effectId }),
  });
}

export async function equipProfileEffect(effectId: string | null): Promise<{
  equippedProfileEffectId: string | null;
}> {
  return fetchShopApi('/effects/equip', {
    method: 'POST',
    body: JSON.stringify({ effectId }),
  });
}

export type GiftRecipientRow = Pick<
  Profile,
  'id' | 'display_name' | 'username' | 'avatar_url' | 'status' | 'equipped_decoration_id'
>;

export async function fetchGiftRecipientsPage(params?: {
  query?: string;
  limit?: number;
  offset?: number;
}): Promise<{
  recipients: GiftRecipientRow[];
  total: number;
  hasMore: boolean;
}> {
  const qs = new URLSearchParams();
  if (params?.query?.trim()) qs.set('q', params.query.trim());
  if (typeof params?.limit === 'number') qs.set('limit', String(params.limit));
  if (typeof params?.offset === 'number') qs.set('offset', String(params.offset));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await fetchShopApi<{
    recipients?: GiftRecipientRow[];
    total?: number;
    hasMore?: boolean;
  }>(`/recipients${suffix}`);
  const list = Array.isArray(res.recipients) ? res.recipients : [];
  return {
    recipients: list,
    total: typeof res.total === 'number' ? res.total : list.length,
    hasMore: Boolean(res.hasMore),
  };
}

export async function fetchGiftRecipients(query = ''): Promise<GiftRecipientRow[]> {
  const page = await fetchGiftRecipientsPage({ query, limit: 30, offset: 0 });
  return page.recipients;
}

export async function giftShopItem(params: {
  itemType: 'decoration' | 'profile_effect';
  itemId: string;
  recipientUserId?: string;
  recipientUsername?: string;
  message?: string;
  idempotencyKey?: string;
}): Promise<{
  ok: boolean;
  coins: number;
  gift: import('../types/flick').ShopGiftRecord;
}> {
  return fetchShopApi('/gift', {
    method: 'POST',
    body: JSON.stringify({
      ...params,
      idempotencyKey:
        params.idempotencyKey ||
        `gift_${Date.now()}_${generateCollisionResistantSuffix()}`,
    }),
  });
}

export async function fetchShopGiftsHistory(): Promise<import('../types/flick').ShopGiftsPayload> {
  const res = await fetchShopApi<Partial<import('../types/flick').ShopGiftsPayload>>('/gifts');
  const gifts = Array.isArray(res.gifts) ? res.gifts : [];
  return {
    gifts,
    pendingReceived: Array.isArray(res.pendingReceived) ? res.pendingReceived : [],
    sentGifts: Array.isArray(res.sentGifts) ? res.sentGifts : [],
    receivedGifts: Array.isArray(res.receivedGifts) ? res.receivedGifts : [],
  };
}

export async function fetchShopGifts(): Promise<import('../types/flick').ShopGiftRecord[]> {
  const res = await fetchShopGiftsHistory();
  return res.gifts;
}

export async function receiveShopGift(giftId: string): Promise<{
  ok: boolean;
  gift: import('../types/flick').ShopGiftRecord;
  itemType: 'decoration' | 'profile_effect';
  itemId: string;
  itemName: string;
  ownedDecorationIds: string[];
  ownedRecords: import('../types/flick').UserDecoration[];
  ownedProfileEffectIds: string[];
  ownedProfileEffectRecords: import('../types/flick').UserProfileEffect[];
}> {
  return fetchShopApi(`/gifts/${encodeURIComponent(giftId)}/receive`, {
    method: 'POST',
  });
}

export async function fetchAuthedJsonApi<T>(
  basePath: '/api' | '/api/calls' | '/api/shards' | '/api/media' | '/api/settings' | '/api/coins' | '/api/groups' | '/api/festival',
  path: string,
  init: RequestInit = {},
  requireAuth = true
): Promise<T> {
  const send = async (forceRefresh: boolean) => {
    const token = requireAuth ? await getFreshFirebaseIdToken(forceRefresh) : null;
    if (requireAuth && !token) {
      throw new Error('Authentication required. Please sign in again.');
    }
    const headers: Record<string, string> = {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...((init.headers as Record<string, string>) || {}),
    };
    if (init.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    return apiFetchWithRetry(
      `${basePath}${path}`,
      { ...init, headers },
      { retries: 1, timeoutMs: 15_000 }
    );
  };

  let res = await send(false);
  if (requireAuth && res.status === 401) {
    res = await send(true);
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; code?: string };
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status}).`) as Error & {
      status?: number;
      code?: string;
    };
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}

export async function fetchShardsConfig(
  country?: string
): Promise<import('../types/flick').ShardsConfigPayload> {
  const qs = country ? `?country=${encodeURIComponent(country)}` : '';
  return fetchAuthedJsonApi('/api/shards', `/config${qs}`, {}, false);
}

export async function fetchShardsState(): Promise<import('../types/flick').ShardsStatePayload> {
  return fetchAuthedJsonApi('/api/shards', '/me');
}

export async function startShardsCheckout(params: {
  planId: string;
  countryCode?: string | null;
  recipientUserId?: string | null;
  giftMessage?: string;
  idempotencyKey?: string;
}): Promise<{ checkoutUrl?: string; message?: string }> {
  return fetchAuthedJsonApi('/api/shards', '/checkout', {
    method: 'POST',
    body: JSON.stringify({
      ...params,
      idempotencyKey:
        params.idempotencyKey ||
        `sub_gift_${Date.now()}_${generateCollisionResistantSuffix()}`,
    }),
  });
}

export async function restoreShardsPurchase(): Promise<{
  restored: boolean;
  effectiveTier: import('../types/flick').ShardsTier;
  uploadLimitBytes: number;
  uploadLimitLabel: string;
  message: string;
}> {
  return fetchAuthedJsonApi('/api/shards', '/restore', {
    method: 'POST',
  });
}

export async function validateMediaUpload(params: {
  fileName: string;
  mimeType: string;
  fileSize: number;
  conversationId?: string | null;
}): Promise<{
  allowed: boolean;
  tier?: import('../types/flick').ShardsTier;
  limitBytes?: number;
  limitLabel?: string;
  error?: string;
}> {
  try {
    return await fetchAuthedJsonApi('/api/media', '/validate-upload', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  } catch (err) {
    const status = (err as { status?: number })?.status;
    if (status === 413 || status === 415) {
      return {
        allowed: false,
        error: err instanceof Error ? err.message : 'Upload rejected by server policy.',
      };
    }
    throw err;
  }
}

export interface GifSearchItem {
  id: string;
  slug?: string;
  title: string;
  url: string;
  previewUrl: string;
  category: string;
  source: 'klipy' | 'custom';
}

export interface KlipyCategoryItem {
  category: string;
  query: string;
  previewUrl: string | null;
}

export async function fetchGifs(params?: {
  q?: string;
  category?: string;
  page?: number;
  perPage?: number;
  locale?: string;
}): Promise<{
  trending: GifSearchItem[];
  custom: import('../types/flick').CustomMediaItem[];
  categories?: string[];
  klipyCategories?: KlipyCategoryItem[];
  providerConfigured: boolean;
  providerName: string | null;
  providerError?: string | null;
  customError?: string | null;
  migration023Applied: boolean;
}> {
  const qs = new URLSearchParams();
  if (params?.q?.trim()) qs.set('q', params.q.trim());
  if (params?.category?.trim()) qs.set('category', params.category.trim());
  if (params?.page) qs.set('page', String(params.page));
  if (params?.perPage) qs.set('per_page', String(params.perPage));
  if (params?.locale?.trim()) qs.set('locale', params.locale.trim());
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const cacheKey = `gifs:${suffix}`;
  const cached = mediaGifsTtlCache.get(cacheKey);
  if (cached) {
    perfDiagnostics.recordCacheHit(cacheKey);
    return cached;
  }
  return workspaceRequestDeduper.run(cacheKey, () =>
    perfDiagnostics.measureAsync('fetchGifs', async () => {
      const data = await fetchAuthedJsonApi<{
        trending: GifSearchItem[];
        custom: import('../types/flick').CustomMediaItem[];
        categories?: string[];
        klipyCategories?: KlipyCategoryItem[];
        providerConfigured: boolean;
        providerName: string | null;
        providerError?: string | null;
        customError?: string | null;
        migration023Applied: boolean;
      }>('/api/media', `/gifs${suffix}`);
      mediaGifsTtlCache.set(cacheKey, data);
      return data;
    })
  );
}

export async function fetchStickers(params?: {
  q?: string;
  category?: string;
  pack?: string;
  page?: number;
  perPage?: number;
  locale?: string;
}): Promise<{
  stickers: import('../types/flick').CustomMediaItem[];
  trending?: import('../types/flick').CustomMediaItem[];
  externalTrending?: GifSearchItem[];
  custom?: import('../types/flick').CustomMediaItem[];
  packs: string[];
  categories?: string[];
  klipyCategories?: KlipyCategoryItem[];
  providerConfigured?: boolean;
  providerName?: string | null;
  providerError?: string | null;
  customError?: string | null;
  migration023Applied: boolean;
}> {
  const qs = new URLSearchParams();
  if (params?.q?.trim()) qs.set('q', params.q.trim());
  if (params?.category?.trim()) qs.set('category', params.category.trim());
  if (params?.pack?.trim()) qs.set('pack', params.pack.trim());
  if (params?.page) qs.set('page', String(params.page));
  if (params?.perPage) qs.set('per_page', String(params.perPage));
  if (params?.locale?.trim()) qs.set('locale', params.locale.trim());
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const cacheKey = `stickers:${suffix}`;
  const cached = mediaStickersTtlCache.get(cacheKey);
  if (cached) {
    perfDiagnostics.recordCacheHit(cacheKey);
    return cached;
  }
  return workspaceRequestDeduper.run(cacheKey, () =>
    perfDiagnostics.measureAsync('fetchStickers', async () => {
      const data = await fetchAuthedJsonApi<{
        stickers: import('../types/flick').CustomMediaItem[];
        trending?: import('../types/flick').CustomMediaItem[];
        externalTrending?: GifSearchItem[];
        custom?: import('../types/flick').CustomMediaItem[];
        packs: string[];
        categories?: string[];
        klipyCategories?: KlipyCategoryItem[];
        providerConfigured?: boolean;
        providerName?: string | null;
        providerError?: string | null;
        customError?: string | null;
        migration023Applied: boolean;
      }>('/api/media', `/stickers${suffix}`);
      mediaStickersTtlCache.set(cacheKey, data);
      return data;
    })
  );
}

export async function uploadCustomChatMedia(params: {
  userId: string;
  kind: 'gif' | 'sticker';
  title: string;
  category?: string;
  packName?: string;
  file: File;
  isPublic?: boolean;
}): Promise<import('../types/flick').CustomMediaItem> {
  const contentType =
    params.file.type || (params.kind === 'gif' ? 'image/gif' : 'image/webp');

  const sendUpload = async (forceRefresh: boolean) => {
    const token = await getFreshFirebaseIdToken(forceRefresh);
    if (!token) {
      throw new Error('Authentication required. Please sign in again.');
    }
    return apiFetchWithRetry(
      '/api/media/upload-file',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': contentType,
          'X-Media-Kind': params.kind,
          'X-Media-Title': encodeURIComponent(params.title),
          'X-Media-Category': encodeURIComponent(params.category || 'Custom'),
          'X-Media-Pack': encodeURIComponent(
            params.packName || (params.kind === 'sticker' ? 'My Stickers' : 'Custom GIFs')
          ),
          'X-Media-File-Name': encodeURIComponent(params.file.name || `${params.kind}.gif`),
          'X-Media-Public': params.isPublic ? 'true' : 'false',
        },
        body: params.file,
      },
      { retries: 0, timeoutMs: 30_000 }
    );
  };

  let res = await sendUpload(false);
  if (res.status === 401) {
    res = await sendUpload(true);
  }
  const data = (await res.json().catch(() => ({}))) as {
    item?: import('../types/flick').CustomMediaItem;
    error?: string;
    code?: string;
  };
  if (!res.ok || !data.item) {
    const err = new Error(data.error || `Upload failed (${res.status}).`) as Error & {
      status?: number;
      code?: string;
    };
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data.item;
}

export async function deleteCustomChatMedia(id: string): Promise<void> {
  await fetchAuthedJsonApi('/api/media', `/custom/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

// ----------------------------------------------------------------------------
// SETTINGS SYSTEM API (/api/settings)
// ----------------------------------------------------------------------------
export interface AccountInfoPayload {
  profile: Profile;
  firebase: {
    uid: string;
    email: string | null;
    emailVerified: boolean;
    phoneNumber: string | null;
    creationTime: string | null;
    lastSignInTime: string | null;
    tokensValidAfterTime: string | null;
    providers: string[];
  };
}

export async function fetchAccountInfo(): Promise<AccountInfoPayload> {
  return fetchAuthedJsonApi<AccountInfoPayload>('/api/settings', '/account-info', {
    method: 'GET',
  });
}

export async function updateAccountUsername(username: string): Promise<{ profile: Profile; username: string }> {
  const res = await fetchAuthedJsonApi<{ profile: Record<string, any>; username: string }>(
    '/api/settings',
    '/username',
    {
      method: 'PATCH',
      body: JSON.stringify({ username }),
    }
  );
  return { profile: normalizeClientProfile(res.profile as unknown as Profile), username: res.username };
}

export async function updateAccountDisplayName(displayName: string): Promise<Profile> {
  const res = await fetchAuthedJsonApi<{ profile: Record<string, any> }>(
    '/api/settings',
    '/display-name',
    {
      method: 'PATCH',
      body: JSON.stringify({ display_name: displayName }),
    }
  );
  return normalizeClientProfile(res.profile as unknown as Profile);
}

export async function syncVerifiedPhoneNumber(): Promise<{
  profile: Profile;
  phoneNumber: string;
  migrationPending?: boolean;
}> {
  const res = await fetchAuthedJsonApi<{
    profile: Record<string, any>;
    phoneNumber: string;
    migrationPending?: boolean;
  }>('/api/settings', '/phone', { method: 'PATCH' });
  return {
    profile: normalizeClientProfile(res.profile as unknown as Profile),
    phoneNumber: res.phoneNumber,
    migrationPending: res.migrationPending,
  };
}

export async function fetchCallHistoryPage(
  limit = 20,
  offset = 0
): Promise<{
  calls: import('../lib/appPreferences').CallHistoryEntry[];
  total: number;
  hasMore: boolean;
  migration031Pending?: boolean;
}> {
  return fetchAuthedJsonApi(
    '/api/settings',
    `/call-history?limit=${encodeURIComponent(String(limit))}&offset=${encodeURIComponent(String(offset))}`,
    { method: 'GET' }
  );
}

export async function recordCallHistoryEntry(entry: {
  peer_id?: string | null;
  peer_name: string;
  peer_avatar_url?: string | null;
  call_type: 'voice' | 'video';
  direction: 'incoming' | 'outgoing';
  status: 'completed' | 'missed' | 'declined' | 'cancelled';
  duration_seconds: number;
  started_at: string;
  ended_at?: string | null;
}): Promise<{ call: import('../lib/appPreferences').CallHistoryEntry | null; migration031Pending?: boolean }> {
  return fetchAuthedJsonApi('/api/settings', '/call-history', {
    method: 'POST',
    body: JSON.stringify(entry),
  });
}

export async function clearCallHistoryRemote(): Promise<void> {
  await fetchAuthedJsonApi('/api/settings', '/call-history', { method: 'DELETE' });
}

export async function submitSupportRequest(payload: {
  category: 'account' | 'privacy' | 'friends' | 'calls' | 'groups' | 'payments' | 'bug' | 'other';
  subject: string;
  message: string;
}): Promise<{ ticket: Record<string, unknown> }> {
  return fetchAuthedJsonApi('/api/settings', '/support', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchActiveSessionsInfo(): Promise<{
  uid: string;
  email: string | null;
  userAgent: string | null;
  lastSignInTime: string | null;
  tokensValidAfterTime: string | null;
  providers: string[];
  canRevokeSessions: boolean;
}> {
  return fetchAuthedJsonApi('/api/settings', '/sessions', { method: 'GET' });
}

export async function revokeAllOtherSessions(): Promise<{ revoked: boolean; revokedAt: string }> {
  return fetchAuthedJsonApi('/api/settings', '/revoke-sessions', { method: 'POST' });
}

export async function fetchFastCoinBalance(): Promise<{
  balance: number;
  shards: number;
  updatedAt: string;
}> {
  return fetchAuthedJsonApi('/api/coins', '/balance', { method: 'GET' });
}

export async function fetchMyCoinTransactions(params?: {
  limit?: number;
  txType?: string;
}): Promise<{
  balance: number;
  transactions: import('../types/flick').CoinTransactionRecord[];
}> {
  const qs = new URLSearchParams();
  if (params?.limit) qs.set('limit', String(params.limit));
  if (params?.txType && params.txType !== 'all') qs.set('txType', params.txType);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return fetchAuthedJsonApi('/api/coins', `/transactions${suffix}`, { method: 'GET' });
}

export async function fetchCoinCenterState(): Promise<import('../types/flick').CoinCenterStatePayload> {
  return fetchAuthedJsonApi('/api/coins', '/center', { method: 'GET' });
}

export async function fetchCoinLeaderboard(
  limit = 50
): Promise<import('../types/flick').CoinLeaderboardPayload> {
  return fetchAuthedJsonApi(
    '/api/coins',
    `/leaderboard?limit=${encodeURIComponent(String(limit))}`,
    { method: 'GET' }
  );
}

export async function startRewardedAdSession(params: {
  taskId: string;
  platform: 'android' | 'web';
}): Promise<{
  sessionId: string;
  taskId: string;
  provider: string;
  gameId: string;
  placementId: string;
  testMode: boolean;
  liveMonetizationEnabled: boolean;
  supportsPause: boolean;
  expiresAt: string;
  sessionToken: string;
}> {
  return fetchAuthedJsonApi('/api/coins', '/ads/session', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function completeRewardedAdSession(params: {
  sessionId: string;
  sessionToken: string;
  completionState: string;
  placementId?: string;
  errorMessage?: string;
}): Promise<{
  ok: boolean;
  rewardEligible: boolean;
  awaitingS2SVerification?: boolean;
  alreadyCreditedByS2S?: boolean;
  coins?: number;
  status: string;
  completionState: string;
  sessionId?: string;
  task?: import('../types/flick').DailyTaskRecord | null;
  rewardCoins?: number;
  message?: string;
}> {
  return fetchAuthedJsonApi(
    '/api/coins',
    `/ads/session/${encodeURIComponent(params.sessionId)}/complete`,
    {
      method: 'POST',
      body: JSON.stringify({
        sessionToken: params.sessionToken,
        completionState: params.completionState,
        placementId: params.placementId,
        errorMessage: params.errorMessage,
      }),
    }
  );
}

export async function claimDailyTaskReward(params: {
  taskId: string;
  sessionId: string;
  idempotencyKey: string;
}): Promise<{
  ok: boolean;
  alreadyClaimed: boolean;
  coins: number;
  awarded: number;
  transactionId: string;
  claimedAt: string;
}> {
  return fetchAuthedJsonApi(
    '/api/coins',
    `/tasks/${encodeURIComponent(params.taskId)}/claim`,
    {
      method: 'POST',
      body: JSON.stringify({
        sessionId: params.sessionId,
        idempotencyKey: params.idempotencyKey,
      }),
    }
  );
}

export async function fetchChatStreak(
  conversationId: string
): Promise<import('../types/flick').ChatStreakState> {
  return fetchAuthedJsonApi(
    '/api/coins',
    `/streaks/${encodeURIComponent(conversationId)}`,
    { method: 'GET' }
  );
}

export async function fetchAllChatStreaks(): Promise<{
  streaks: Array<Omit<import('../types/flick').ChatStreakState, 'iSentToday' | 'peerSentToday' | 'qualifiedToday' | 'historyDays'>>;
}> {
  return fetchAuthedJsonApi('/api/coins', '/streaks', { method: 'GET' });
}

export async function dispatchDmPushNotification(
  conversationId: string,
  messageId: string
): Promise<{ ok?: boolean }> {
  return fetchAuthedJsonApi('/api', '/notifications/dm', {
    method: 'POST',
    body: JSON.stringify({ conversationId, messageId }),
  });
}

export async function createCallSession(payload: {
  callId?: string;
  calleeId: string;
  conversationId?: string | null;
  callType: 'voice' | 'video';
}): Promise<{ call: import('../types/flick').CallSessionRecord; persistenceAvailable?: boolean }> {
  return fetchAuthedJsonApi('/api/calls', '/create', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchPendingCallSessions(): Promise<{
  calls: import('../types/flick').CallSessionRecord[];
  persistenceAvailable?: boolean;
}> {
  return fetchAuthedJsonApi('/api/calls', '/pending', { method: 'GET' });
}

export async function acceptCallSession(
  callId: string
): Promise<{ accepted: boolean; call?: import('../types/flick').CallSessionRecord }> {
  return fetchAuthedJsonApi('/api/calls', `/${encodeURIComponent(callId)}/accept`, {
    method: 'POST',
  });
}

export async function declineCallSession(callId: string): Promise<{ declined: boolean }> {
  return fetchAuthedJsonApi('/api/calls', `/${encodeURIComponent(callId)}/decline`, {
    method: 'POST',
  });
}

export async function cancelCallSession(
  callId: string,
  reason: 'cancelled' | 'missed' = 'cancelled'
): Promise<{ cancelled: boolean }> {
  return fetchAuthedJsonApi('/api/calls', `/${encodeURIComponent(callId)}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export async function endCallSession(callId: string): Promise<{ ended: boolean }> {
  return fetchAuthedJsonApi('/api/calls', `/${encodeURIComponent(callId)}/end`, {
    method: 'POST',
  });
}

// ----------------------------------------------------------------------------
// Channel Details, Threads, Notification Prefs & Member Profile Panel
// ----------------------------------------------------------------------------

const channelDetailsDeduper = createRequestDeduper();
const channelDetailsCache = new Map<string, { ts: number; data: ChannelDetailsResponse }>();
const CHANNEL_DETAILS_TTL_MS = 20_000;

export function invalidateChannelDetailsCache(groupId?: string, channelId?: string): void {
  if (!groupId) {
    channelDetailsCache.clear();
    channelDetailsDeduper.clear();
    return;
  }
  const prefix = channelId ? `${groupId}:${channelId}:` : `${groupId}:`;
  for (const key of Array.from(channelDetailsCache.keys())) {
    if (key.startsWith(prefix)) channelDetailsCache.delete(key);
  }
}

export async function fetchChannelDetails(
  groupId: string,
  channelId: string,
  params: {
    tab: ChannelDetailsTab | 'overview';
    q?: string;
    limit?: number;
    offset?: number;
    force?: boolean;
  }
): Promise<ChannelDetailsResponse> {
  const q = (params.q ?? '').trim();
  const limit = params.limit ?? 30;
  const offset = params.offset ?? 0;
  const cacheKey = `${groupId}:${channelId}:${params.tab}:${q}:${limit}:${offset}`;

  if (!params.force && offset === 0) {
    const cached = channelDetailsCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < CHANNEL_DETAILS_TTL_MS) {
      return cached.data;
    }
  }

  const search = new URLSearchParams({
    tab: params.tab,
    limit: String(limit),
    offset: String(offset),
  });
  if (q) search.set('q', q);

  const run = async () => {
    const data = await fetchGroupApi<ChannelDetailsResponse>(
      `/${encodeURIComponent(groupId)}/channels/${encodeURIComponent(channelId)}/details?${search.toString()}`,
      { method: 'GET' }
    );
    if (offset === 0) {
      channelDetailsCache.set(cacheKey, { ts: Date.now(), data });
    }
    return data;
  };

  return channelDetailsDeduper.run(cacheKey, run);
}

export async function putChannelNotificationPref(
  groupId: string,
  channelId: string,
  notifyLevelOrAction: ChannelNotifyLevel | { action: 'unmute' }
): Promise<{ notify_level: ChannelNotifyLevel; scope: string }> {
  const body =
    typeof notifyLevelOrAction === 'string'
      ? { notify_level: notifyLevelOrAction }
      : { action: notifyLevelOrAction.action };
  const res = await fetchGroupApi<{ notify_level: ChannelNotifyLevel; scope: string }>(
    `/${encodeURIComponent(groupId)}/channels/${encodeURIComponent(channelId)}/notifications`,
    {
      method: 'PUT',
      body: JSON.stringify(body),
    }
  );
  invalidateChannelDetailsCache(groupId, channelId);
  invalidateWorkspaceCaches();
  return res;
}

export async function createChannelThread(
  groupId: string,
  channelId: string,
  payload: { title: string; starterMessageId?: string | null }
): Promise<ChannelThreadItem> {
  const res = await fetchGroupApi<{ thread: ChannelThreadItem }>(
    `/${encodeURIComponent(groupId)}/channels/${encodeURIComponent(channelId)}/threads`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  invalidateChannelDetailsCache(groupId, channelId);
  return res.thread;
}

export async function fetchGroupMemberProfile(
  groupId: string,
  userId: string
): Promise<MemberDetailProfileResponse> {
  return channelDetailsDeduper.run(
    `member:${groupId}:${userId}`,
    () =>
      fetchGroupApi<MemberDetailProfileResponse>(
        `/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}/profile`,
        { method: 'GET' }
      )
  );
}

export async function startDirectMessageWithPrivacy(params: {
  targetUserId: string;
  groupId?: string | null;
  initialMessage?: string;
}): Promise<{
  status: 'opened' | 'request_sent';
  conversationId?: string;
  request?: DmMessageRequest;
}> {
  return fetchAuthedJsonApi('/api', '/dm/start', {
    method: 'POST',
    body: JSON.stringify({
      targetUserId: params.targetUserId,
      groupId: params.groupId ?? null,
      initialMessage: params.initialMessage ?? '',
    }),
  });
}

export async function fetchDmMessageRequests(): Promise<{
  incoming: DmMessageRequest[];
  outgoing: DmMessageRequest[];
}> {
  return fetchAuthedJsonApi('/api', '/dm/requests', { method: 'GET' });
}

export async function respondDmMessageRequest(
  requestId: string,
  action: 'accept' | 'decline' | 'block'
): Promise<{ status: string; request: DmMessageRequest; conversationId: string | null }> {
  return fetchAuthedJsonApi('/api', `/dm/requests/${encodeURIComponent(requestId)}/respond`, {
    method: 'POST',
    body: JSON.stringify({ action }),
  });
}

export async function fetchActiveAnnouncements(): Promise<import('../lib/announcementUrl').AnnouncementRecord[]> {
  try {
    const res = await apiFetchWithRetry('/api/announcements/active', { method: 'GET' }, { retries: 1, timeoutMs: 8_000 });
    if (!res.ok) return [];
    const data = (await res.json().catch(() => ({}))) as {
      announcements?: import('../lib/announcementUrl').AnnouncementRecord[];
    };
    return Array.isArray(data.announcements) ? data.announcements : [];
  } catch {
    return [];
  }
}

export async function fetchPublishedAnnouncementById(
  id: string
): Promise<import('../lib/announcementUrl').AnnouncementRecord | null> {
  try {
    const res = await apiFetchWithRetry(`/api/announcements/${encodeURIComponent(id)}`, { method: 'GET' }, { retries: 1, timeoutMs: 8_000 });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => ({}))) as {
      announcement?: import('../lib/announcementUrl').AnnouncementRecord;
    };
    return data.announcement ?? null;
  } catch {
    return null;
  }
}

export async function registerFcmToken(
  token: string,
  platform: 'android' | 'web' | 'ios' = 'android'
): Promise<void> {
  await fetchAuthedJsonApi('/api', '/notifications/tokens', {
    method: 'POST',
    body: JSON.stringify({ token, platform }),
  }).catch(() => undefined);
}

export async function unregisterFcmToken(token: string): Promise<void> {
  await fetchAuthedJsonApi('/api', '/notifications/tokens', {
    method: 'DELETE',
    body: JSON.stringify({ token }),
  }).catch(() => undefined);
}

export async function notifyFriendRequestEvent(
  recipientId: string,
  event: 'sent' | 'accepted' | 'rejected' | 'cancelled'
): Promise<void> {
  await fetchAuthedJsonApi('/api', '/notifications/friend-request', {
    method: 'POST',
    body: JSON.stringify({ recipientId, event }),
  }).catch(() => undefined);
}

// ── Complete Poll System API Helpers ────────────────────────────
export interface CreatePollOptionInput {
  label: string;
  iconEmoji?: string | null;
  iconUrl?: string | null;
  iconKind?: import('../types/flick').PollIconKind | null;
  iconServerId?: string | null;
}

export interface CreatePollPayload {
  conversationId?: string | null;
  channelId?: string | null;
  title: string;
  description?: string;
  iconEmoji?: string;
  iconUrl?: string | null;
  iconKind?: import('../types/flick').PollIconKind;
  iconServerId?: string | null;
  options: Array<string | CreatePollOptionInput>;
  allowMultipleChoice?: boolean;
  isAnonymous?: boolean;
  expiresInMinutes?: number | null;
  scope?: 'global' | 'server' | 'dm';
}

export async function uploadPollIcon(
  dataUrl: string
): Promise<{ iconUrl: string; mimeType: string }> {
  return fetchAuthedJsonApi<{ iconUrl: string; mimeType: string }>('/api', '/polls/icon-upload', {
    method: 'POST',
    body: JSON.stringify({ dataUrl }),
  });
}

export async function fetchBoostEligibleServers(): Promise<
  Array<{
    id: string;
    name: string;
    icon_url: string | null;
    icon_emoji: string | null;
    boost_count: number;
    boost_level: number;
    activated_boost_level: number;
    my_active_boosts: number;
  }>
> {
  const res = await fetchGroupApi<{
    servers?: Array<{
      id: string;
      name: string;
      icon_url: string | null;
      icon_emoji: string | null;
      boost_count: number;
      boost_level: number;
      activated_boost_level: number;
      my_active_boosts: number;
    }>;
  }>('/boosts/eligible-servers', { method: 'GET' });
  return Array.isArray(res.servers) ? res.servers : [];
}

export async function quickBoostServer(
  groupId: string,
  payload: {
    quantity?: number;
    paymentSource: 'credit' | 'coins';
    idempotencyKey?: string;
  }
): Promise<import('../types/flick').ServerBoostOverviewPayload & { alreadyProcessed?: boolean; paymentSource?: string; coinsCharged?: number }> {
  const res = await fetchGroupApi<
    import('../types/flick').ServerBoostOverviewPayload & { alreadyProcessed?: boolean; paymentSource?: string; coinsCharged?: number }
  >(`/${encodeURIComponent(groupId)}/boosts/quick`, {
    method: 'POST',
    body: JSON.stringify({
      quantity: payload.quantity ?? 1,
      paymentSource: payload.paymentSource,
      idempotencyKey:
        payload.idempotencyKey || `boost_qk_${Date.now()}_${generateCollisionResistantSuffix()}`,
    }),
  });
  invalidateWorkspaceCaches();
  return res;
}

export async function fetchActivePolls(): Promise<import('../types/flick').PollRecord[]> {
  const res = await fetchAuthedJsonApi<{ polls?: import('../types/flick').PollRecord[] }>(
    '/api',
    '/polls/feed',
    { method: 'GET' }
  );
  return Array.isArray(res.polls) ? res.polls : [];
}

export async function fetchOwnerPolls(): Promise<import('../types/flick').PollRecord[]> {
  const res = await fetchAuthedJsonApi<{ polls?: import('../types/flick').PollRecord[] }>(
    '/api',
    '/polls/owner',
    { method: 'GET' }
  );
  return Array.isArray(res.polls) ? res.polls : [];
}

export async function fetchPollById(pollId: string): Promise<import('../types/flick').PollRecord> {
  const res = await fetchAuthedJsonApi<{ poll: import('../types/flick').PollRecord }>(
    '/api',
    `/polls/${encodeURIComponent(pollId)}`,
    { method: 'GET' }
  );
  return res.poll;
}

export async function createPoll(
  payload: CreatePollPayload
): Promise<{
  poll: import('../types/flick').PollRecord;
  message?: Message | null;
  pushSent: number;
  pushSkipped: number;
  recipientCount: number;
}> {
  const res = await fetchAuthedJsonApi<{
    poll: import('../types/flick').PollRecord;
    message?: Message | null;
    pushSent?: number;
    pushSkipped?: number;
    recipientCount?: number;
  }>('/api', '/polls', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  invalidateWorkspaceCaches();
  return {
    poll: res.poll,
    message: res.message ?? null,
    pushSent: res.pushSent ?? 0,
    pushSkipped: res.pushSkipped ?? 0,
    recipientCount: res.recipientCount ?? 0,
  };
}

export async function createOwnerPoll(
  payload: CreatePollPayload & { scope: 'global' | 'server' }
): Promise<{
  poll: import('../types/flick').PollRecord;
  notificationsCreated: number;
  pushSent: number;
  pushSkipped: number;
  recipientCount: number;
}> {
  const res = await fetchAuthedJsonApi<{
    poll: import('../types/flick').PollRecord;
    notificationsCreated?: number;
    pushSent?: number;
    pushSkipped?: number;
    recipientCount?: number;
  }>('/api', '/polls/owner', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  invalidateWorkspaceCaches();
  return {
    poll: res.poll,
    notificationsCreated: res.notificationsCreated ?? 0,
    pushSent: res.pushSent ?? 0,
    pushSkipped: res.pushSkipped ?? 0,
    recipientCount: res.recipientCount ?? 0,
  };
}

export async function submitPollVote(
  pollId: string,
  optionIds: string[]
): Promise<{ poll: import('../types/flick').PollRecord; alreadyVoted: boolean }> {
  const res = await fetchAuthedJsonApi<{
    poll: import('../types/flick').PollRecord;
    alreadyVoted?: boolean;
  }>('/api', `/polls/${encodeURIComponent(pollId)}/vote`, {
    method: 'POST',
    body: JSON.stringify({ optionIds }),
  });
  return {
    poll: res.poll,
    alreadyVoted: Boolean(res.alreadyVoted),
  };
}

export async function closePoll(pollId: string): Promise<import('../types/flick').PollRecord> {
  const res = await fetchAuthedJsonApi<{ poll: import('../types/flick').PollRecord }>(
    '/api',
    `/polls/${encodeURIComponent(pollId)}/close`,
    { method: 'PATCH' }
  );
  return res.poll;
}

export async function deletePoll(pollId: string): Promise<void> {
  await fetchAuthedJsonApi('/api', `/polls/${encodeURIComponent(pollId)}`, {
    method: 'DELETE',
  });
}

export async function registerDevicePushToken(
  token: string,
  platform: 'android' | 'web' = 'android'
): Promise<void> {
  await fetchAuthedJsonApi('/api', '/polls/device-token', {
    method: 'POST',
    body: JSON.stringify({ token, platform }),
  }).catch(() => undefined);
}

// ── New Year 2027 Festival Client APIs ────────────────────────────────────────

export async function fetchFestivalState(): Promise<import('../types/flick').NewYearFestivalState> {
  return fetchAuthedJsonApi('/api/festival', '/state');
}

export async function dismissNewYearPopup(): Promise<{ ok: boolean; popupDismissedAt: string }> {
  return fetchAuthedJsonApi('/api/festival', '/popup/dismiss', { method: 'POST' });
}

export async function startFestivalMission(day: 1 | 2 | 3): Promise<{
  ok: boolean;
  state: import('../types/flick').NewYearFestivalState;
}> {
  return fetchAuthedJsonApi('/api/festival', `/missions/${day}/start`, { method: 'POST' });
}

export async function completeFestivalMission(day: 1 | 2 | 3): Promise<{
  ok: boolean;
  state: import('../types/flick').NewYearFestivalState;
}> {
  return fetchAuthedJsonApi('/api/festival', `/missions/${day}/complete`, { method: 'POST' });
}

export async function claimFestivalMission(day: 1 | 2 | 3): Promise<{
  ok: boolean;
  rewardCoins: number;
  unlockedItemId: string;
  unlockedItemName: string;
  state: import('../types/flick').NewYearFestivalState;
}> {
  return fetchAuthedJsonApi('/api/festival', `/missions/${day}/claim`, { method: 'POST' });
}

export async function startFestivalMissionAdSession(day: 1 | 2 | 3): Promise<{
  sessionId: string;
  taskId: string;
  provider: 'unity_ads';
  gameId: string;
  placementId: string;
  testMode: boolean;
  liveMonetizationEnabled: boolean;
  expiresAt: string;
  sessionToken: string;
}> {
  return fetchAuthedJsonApi('/api/festival', `/missions/${day}/ad-session`, {
    method: 'POST',
    body: JSON.stringify({ platform: 'android' }),
  });
}

export async function completeFestivalMissionAdSession(
  day: 1 | 2 | 3,
  payload: {
    sessionId: string;
    sessionToken: string;
    completionState: string;
    placementId?: string;
    errorMessage?: string;
  }
): Promise<{
  ok: boolean;
  rewardEligible: boolean;
  message?: string;
  state?: import('../types/flick').NewYearFestivalState;
}> {
  return fetchAuthedJsonApi('/api/festival', `/missions/${day}/ad-complete`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function claimFestivalDailyBonus(): Promise<{
  ok: boolean;
  bonusCoins: number;
  state: import('../types/flick').NewYearFestivalState;
}> {
  return fetchAuthedJsonApi('/api/festival', '/daily-bonus/claim', { method: 'POST' });
}

