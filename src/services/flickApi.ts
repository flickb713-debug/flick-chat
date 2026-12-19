import { FirebaseError } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  deleteUser,
  getAdditionalUserInfo,
  getRedirectResult,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updatePassword as firebaseUpdatePassword,
  updateProfile as firebaseUpdateProfile,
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
} from '../lib/capacitorBridge';
import { firebaseAuth, googleAuthProvider } from '../lib/firebase';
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
  CommunityAnnouncement,
  Conversation,
  ConversationMember,
  Friendship,
  GamingEvent,
  GenderOption,
  GroupChannel,
  GroupChannelType,
  GroupInvite,
  GroupPermissions,
  GroupReport,
  GroupRole,
  GroupRoleDef,
  GroupWorkspacePayload,
  Message,
  MessageReaction,
  Profile,
  ShopStatePayload,
  TeamRecruitment,
  UserDecoration,
  UserStatus,
  VoiceParticipant,
} from '../types/flick';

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
  if (!firebaseAuth) {
    throw new Error('Firebase Authentication is not configured.');
  }
  return firebaseAuth;
}

export function formatFirebaseAuthError(err: unknown): string {
  if (err instanceof FirebaseError) {
    switch (err.code) {
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
        return 'Invalid email or password. If this account was created with Google, tap "Continue with Google" instead.';
      case 'auth/user-disabled':
        return 'This account has been disabled. Contact support for help.';
      case 'auth/email-already-in-use':
        return 'An account with this email already exists.';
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
      default:
        return err.message || 'Authentication error occurred.';
    }
  }
  return err instanceof Error ? err.message : 'Authentication error occurred.';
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

export async function syncFirebaseSessionWithBackend(
  fbUser: FirebaseUser,
  options?: {
    displayName?: string;
    username?: string;
    gender?: GenderOption;
    dateOfBirth?: string;
    avatarUrl?: string;
  }
): Promise<{
  profile: Profile;
  linkedExisting: boolean;
  tokenRoleClaim: string | null;
  hasAuthenticatedRoleClaim: boolean;
  claimError: string | null;
}> {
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
        avatarUrl: options?.avatarUrl,
      }),
    },
    { retries: 1, timeoutMs: 15_000, contextLabel: 'FLICK CHAT backend' }
  );

  const data = (await response.json().catch(() => ({}))) as {
    profile?: Profile;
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

  return {
    profile: data.profile,
    linkedExisting: Boolean(data.linkedExisting),
    tokenRoleClaim: finalDiag.roleClaim,
    hasAuthenticatedRoleClaim: finalDiag.hasAuthenticatedRoleClaim,
    claimError: data.claimError ?? null,
  };
}

export async function signUpWithEmail(params: {
  email: string;
  password: string;
  confirmPassword: string;
  displayName: string;
  username: string;
  dateOfBirth?: string;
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
      params.email.trim(),
      params.password
    );
    let profileCreated = false;
    try {
      await firebaseUpdateProfile(credential.user, { displayName });
      const synced = await syncFirebaseSessionWithBackend(credential.user, {
        displayName,
        username: availability.normalized,
        dateOfBirth: params.dateOfBirth?.trim() || undefined,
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

  try {
    const normalizedEmail = email.trim().toLowerCase();
    const credential = await signInWithEmailAndPassword(auth, normalizedEmail, password);
    const synced = await syncFirebaseSessionWithBackend(credential.user);
    return { profile: synced.profile, firebaseUser: credential.user };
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
    await sendPasswordResetEmail(auth, email.trim(), {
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
    try {
      await initializeSupabaseFromRuntime();
      const webClientId =
        getGoogleWebClientId() ||
        ((import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID as string | undefined)?.trim() ?? '') ||
        '41555563991-p3hutmcb9tprs5oeclq20c2nfojr3nu4.apps.googleusercontent.com';

      const nativeCred = await nativeGoogleSignIn(webClientId);
      const credential = GoogleAuthProvider.credential(nativeCred.idToken);
      const result = await signInWithCredential(auth, credential);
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
      const errObj = err as { code?: unknown; message?: unknown };
      const code = typeof errObj?.code === 'string' ? errObj.code : '';
      const msg = err instanceof Error ? err.message : String(errObj?.message ?? '');

      const isGenuineCancellation =
        code === 'CANCELLED' &&
        !msg.toLowerCase().includes('developer') &&
        !msg.toLowerCase().includes('config') &&
        !msg.toLowerCase().includes('10:') &&
        !msg.toLowerCase().includes('sha') &&
        !msg.toLowerCase().includes('client');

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
    if (err instanceof FirebaseError) {
      if (err.code === 'auth/popup-blocked') {
        await signInWithRedirect(auth, googleAuthProvider);
        return { profile: null, isNewUser: false, redirecting: true };
      }
    }
    throw new Error(formatNetworkFetchError(formatFirebaseAuthError(err), 'FLICK CHAT backend'));
  }
}

export async function consumeGoogleRedirectResult(): Promise<{
  user: FirebaseUser;
  isNewUser: boolean;
} | null> {
  if (!firebaseAuth) return null;
  try {
    const result = await getRedirectResult(firebaseAuth);
    if (!result) return null;
    const info = getAdditionalUserInfo(result);
    return {
      user: result.user,
      isNewUser: Boolean(info?.isNewUser),
    };
  } catch {
    return null;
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
      : 1000;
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
  };
}

export async function fetchMyProfile(userId: string): Promise<Profile | null> {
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
const PUBLIC_PROFILE_COLUMNS =
  'id, username, display_name, avatar_url, banner_url, bio, gender, status, favorite_games, privacy_profile, show_online_status, equipped_decoration_id, equipped_profile_effect_id, last_seen_at, created_at';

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
    const profiles = Array.isArray(body.profiles) ? body.profiles : [];
    return new Map(profiles.map((p) => [p.id, normalizeClientProfile(p)]));
  } catch {
    return new Map();
  }
}

async function fetchPublicProfilesMap(
  client: NonNullable<typeof supabase>,
  ids: string[]
): Promise<Map<string, Profile>> {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  if (uniqueIds.length === 0) return new Map();

  const map = new Map<string, Profile>();
  try {
    const withEffects = await client
      .from('profiles_public')
      .select(PUBLIC_PROFILE_COLUMNS)
      .in('id', uniqueIds);

    if (!withEffects.error) {
      for (const p of (withEffects.data ?? []) as Profile[]) {
        map.set(p.id, normalizeClientProfile(p));
      }
    } else {
      const pre018 = await client
        .from('profiles_public')
        .select(PUBLIC_PROFILE_COLUMNS_PRE_018)
        .in('id', uniqueIds);
      if (!pre018.error) {
        for (const p of (pre018.data ?? []) as Profile[]) {
          map.set(p.id, normalizeClientProfile(p));
        }
      } else {
        const { data, error } = await client
          .from('profiles_public')
          .select(PUBLIC_PROFILE_COLUMNS_LEGACY)
          .in('id', uniqueIds);
        if (error) throw error;
        for (const p of (data ?? []) as Profile[]) {
          map.set(p.id, normalizeClientProfile(p));
        }
      }
    }
  } catch {
    // Fallback below will populate missing profiles via verified backend endpoint
  }

  const missingIds = uniqueIds.filter((id) => !map.has(id));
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

  const peerIds = Array.from(
    new Set(rows.map((r) => (r.requester_id === userId ? r.addressee_id : r.requester_id)))
  );
  if (peerIds.length === 0) return rows;

  const map = await fetchPublicProfilesMap(client, peerIds);
  const enriched = rows.map((row) => ({
    ...row,
    peer: map.get(row.requester_id === userId ? row.addressee_id : row.requester_id),
  }));

  if (!queryFailed && enriched.some((r) => !r.peer) && firebaseAuth?.currentUser) {
    const backendRows = await fetchBackendFriendshipsFallback();
    if (backendRows && backendRows.length >= enriched.length) {
      return backendRows;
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

export async function createGroupChat(params: {
  name: string;
  description: string;
  isPublic: boolean;
  iconUrl?: string | null;
  bannerUrl?: string | null;
  category?: string;
  requireApproval?: boolean;
  accentColor?: string;
}): Promise<string> {
  const cleanName = params.name.trim();
  if (cleanName.length < 2 || cleanName.length > 48) {
    throw new Error('Group name must be between 2 and 48 characters.');
  }

  const client = requireSupabaseClient();

  if (firebaseAuth?.currentUser) {
    try {
      const res = await fetchGroupApi<{ conversationId: string }>('/', {
        method: 'POST',
        body: JSON.stringify({
          name: cleanName,
          description: params.description.trim(),
          isPublic: params.isPublic,
          iconUrl: params.iconUrl ?? null,
          bannerUrl: params.bannerUrl ?? null,
          category: params.category ?? 'Gaming',
          requireApproval: Boolean(params.requireApproval),
          accentColor: params.accentColor ?? '#DC2626',
        }),
      });
      if (res.conversationId) return res.conversationId;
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
  return data;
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

export async function fetchConversations(userId: string): Promise<{
  memberConversations: Conversation[];
  discoverPublicGroups: Conversation[];
}> {
  const client = requireSupabaseClient();

  const { data: myMemberships, error: memErr } = await client
    .from('conversation_members')
    .select('conversation_id, last_read_at')
    .eq('user_id', userId);
  if (memErr) throw memErr;

  const myConvIds = (myMemberships ?? []).map((m) => m.conversation_id as string);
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
    return {
      memberConversations: [],
      discoverPublicGroups: (publicGroups ?? []) as Conversation[],
    };
  }

  const [
    { data: convs, error: convErr },
    { data: allMembers, error: allMemErr },
    channelsRes,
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
  ]);

  if (convErr) throw convErr;
  if (allMemErr) throw allMemErr;

  const allChannels =
    channelsRes.error && isMissingSchemaObjectError(channelsRes.error)
      ? []
      : ((channelsRes.data ?? []) as GroupChannel[]);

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

  const enriched: Conversation[] = ((convs ?? []) as Conversation[]).map((conv) => {
    const members = membersList
      .filter((m) => m.conversation_id === conv.id)
      .map((m) => ({ ...m, profile: profileMap.get(m.user_id) }));
    const myMem = members.find((m) => m.user_id === userId);
    const myRole = myMem?.role ?? 'member';
    const channels = allChannels.filter((ch) => {
      if (ch.conversation_id !== conv.id) return false;
      if (!ch.is_private) return true;
      if (myRole === 'owner' || myRole === 'admin') return true;
      return Array.isArray(ch.allowed_roles) && ch.allowed_roles.includes(myRole);
    });
    const peer =
      conv.type === 'dm' ? members.find((m) => m.user_id !== userId)?.profile : undefined;
    return {
      ...conv,
      members,
      channels,
      peer,
      last_message: lastMsgMap.get(conv.id) ?? null,
      unread_count: unreadMap.get(conv.id) ?? 0,
    };
  });

  const mySet = new Set(myConvIds);
  return {
    memberConversations: enriched,
    discoverPublicGroups: ((publicGroups ?? []) as Conversation[]).filter((g) => !mySet.has(g.id)),
  };
}

export async function fetchMessages(
  conversationId: string,
  limit = 40,
  beforeIso?: string,
  channelId?: string | null
): Promise<Message[]> {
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

  const list = ((msgs ?? []) as Message[]).reverse();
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

  if (reactionsRes.error || readsRes.error) {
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
      if (readsRes.error) readsList = meta.reads ?? [];
    } catch (metaErr) {
      if (import.meta.env.DEV) {
        console.warn('[flickApi] Failed to fetch message-meta fallback:', metaErr);
      }
    }
  }

  const msgById = new Map(list.map((m) => [m.id, m]));

  return Promise.all(
    list.map(async (m) => {
      let attachmentUrl = m.attachment_url;
      if (attachmentUrl?.startsWith('storage://chat-media/')) {
        const objectPath = attachmentUrl.replace('storage://chat-media/', '');
        const { data: signed } = await client.storage
          .from('chat-media')
          .createSignedUrl(objectPath, 3600);
        if (signed?.signedUrl) attachmentUrl = signed.signedUrl;
      } else if (attachmentUrl?.startsWith('storage://voice-messages/')) {
        const objectPath = attachmentUrl.replace('storage://voice-messages/', '');
        const { data: signed } = await client.storage
          .from('voice-messages')
          .createSignedUrl(objectPath, 3600);
        if (signed?.signedUrl) attachmentUrl = signed.signedUrl;
      }

      return {
        ...m,
        attachment_url: attachmentUrl,
        sender: senderMap.get(m.sender_id),
        reply_to: m.reply_to_id ? msgById.get(m.reply_to_id) ?? null : null,
        reactions: reactionsList.filter((r) => r.message_id === m.id),
        reads: readsList.filter((rd) => rd.message_id === m.id),
      };
    })
  );
}

export async function sendMessage(params: {
  conversationId: string;
  channelId?: string | null;
  senderId: string;
  content: string;
  messageType?: 'text' | 'announcement';
  replyToId?: string | null;
  attachmentFile?: File | null;
  voiceBlob?: { file: File; durationSeconds: number; waveformPeaks?: number[] } | null;
}): Promise<Message> {
  const client = requireSupabaseClient();
  let messageType: Message['message_type'] = params.messageType ?? 'text';
  let attachmentUrl: string | null = null;
  let attachmentName: string | null = null;
  let attachmentMime: string | null = null;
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
    const check = validateAttachmentFile(params.attachmentFile, 'chat');
    if (!check.ok) throw new Error(check.error);

    const ext = params.attachmentFile.name.split('.').pop() || 'bin';
    const path = `${params.conversationId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const { error: uploadErr } = await client.storage
      .from('chat-media')
      .upload(path, params.attachmentFile, {
        cacheControl: '3600',
        upsert: false,
        contentType: params.attachmentFile.type || undefined,
      });
    if (uploadErr) throw uploadErr;

    messageType = check.mediaType;
    attachmentUrl = `storage://chat-media/${path}`;
    attachmentName = params.attachmentFile.name;
    attachmentMime = params.attachmentFile.type || 'application/octet-stream';
    attachmentSize = params.attachmentFile.size;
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
  };

  let { data, error } = await client
    .from('messages')
    .insert(insertPayload)
    .select('*')
    .single();
  if (error && isMissingSchemaObjectError(error)) {
    if (params.channelId) delete insertPayload.channel_id;
    if (waveformPeaks) delete insertPayload.waveform_peaks;
    const retry = await client.from('messages').insert(insertPayload).select('*').single();
    data = retry.data;
    error = retry.error;
  }
  if (error) {
    if (uploadedVoicePath) {
      await client.storage.from('voice-messages').remove([uploadedVoicePath]).catch(() => {});
    }
    throw error;
  }

  const created = data as Message;
  if (waveformPeaks && !created.waveform_peaks) {
    created.waveform_peaks = waveformPeaks;
  }
  if (created.attachment_url?.startsWith('storage://chat-media/')) {
    const objectPath = created.attachment_url.replace('storage://chat-media/', '');
    const { data: signed } = await client.storage.from('chat-media').createSignedUrl(objectPath, 3600);
    if (signed?.signedUrl) created.attachment_url = signed.signedUrl;
  } else if (created.attachment_url?.startsWith('storage://voice-messages/')) {
    const objectPath = created.attachment_url.replace('storage://voice-messages/', '');
    const { data: signed } = await client.storage
      .from('voice-messages')
      .createSignedUrl(objectPath, 3600);
    if (signed?.signedUrl) created.attachment_url = signed.signedUrl;
  }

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

    return { markedIds: uniqueIds, readAt };
  } catch (err) {
    if (isRlsOrPermissionError(err)) {
      return fetchGroupApi<{ markedIds: string[]; readAt: string }>(
        `/conversations/${encodeURIComponent(conversationId)}/reads`,
        {
          method: 'POST',
          body: JSON.stringify({ messageIds: uniqueIds }),
        }
      );
    }
    throw err;
  }
}

export async function uploadPublicAsset(
  bucket: 'avatars' | 'banners' | 'group-assets',
  userId: string,
  file: File
): Promise<string> {
  const client = requireSupabaseClient();
  const cleanUserId = userId.trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanUserId)) {
    throw new Error('Verified profile UUID is required before uploading assets.');
  }

  const check = validateAttachmentFile(
    file,
    bucket === 'avatars' ? 'avatar' : bucket === 'banners' ? 'banner' : 'group'
  );
  if (!check.ok) throw new Error(check.error);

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
  const client = requireSupabaseClient();
  const { error } = await client
    .from('conversation_members')
    .delete()
    .eq('conversation_id', conversationId)
    .eq('user_id', targetUserId);
  if (error) throw error;
}

export async function fetchNotifications(userId: string): Promise<AppNotification[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('notifications')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(60);
  if (error) throw error;

  const rows = (data ?? []) as AppNotification[];
  const actorIds = Array.from(new Set(rows.map((r) => r.actor_id).filter(Boolean))) as string[];
  if (actorIds.length === 0) return rows;

  const map = await fetchPublicProfilesMap(client, actorIds).catch(() => new Map<string, Profile>());
  return rows.map((r) => ({ ...r, actor: r.actor_id ? map.get(r.actor_id) : undefined }));
}

export async function markNotificationRead(notificationId: string) {
  const client = requireSupabaseClient();
  await client.from('notifications').update({ is_read: true }).eq('id', notificationId);
}

export async function markAllNotificationsRead(userId: string) {
  const client = requireSupabaseClient();
  await client.from('notifications').update({ is_read: true }).eq('user_id', userId);
}

export async function clearAllNotifications(userId: string) {
  const client = requireSupabaseClient();
  await client.from('notifications').delete().eq('user_id', userId);
}

export async function fetchVoiceParticipants(conversationId: string): Promise<VoiceParticipant[]> {
  const client = requireSupabaseClient();
  const { data, error } = await client
    .from('voice_room_participants')
    .select('*')
    .eq('conversation_id', conversationId);
  if (error) throw error;

  const list = (data ?? []) as VoiceParticipant[];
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

export async function fetchGroupWorkspace(groupId: string): Promise<GroupWorkspacePayload> {
  return fetchGroupApi<GroupWorkspacePayload>(`/${encodeURIComponent(groupId)}/workspace`);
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
  payload: { name: string; color: string; permissions: Partial<GroupPermissions> }
): Promise<GroupRoleDef> {
  const res = await fetchGroupApi<{ role: GroupRoleDef }>(
    `/${encodeURIComponent(groupId)}/roles`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  return res.role;
}

export async function updateGroupRoleDef(
  groupId: string,
  roleId: string,
  payload: { name?: string; color?: string; permissions?: Partial<GroupPermissions> }
): Promise<GroupRoleDef> {
  const res = await fetchGroupApi<{ role: GroupRoleDef }>(
    `/${encodeURIComponent(groupId)}/roles/${encodeURIComponent(roleId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
  return res.role;
}

export async function deleteGroupRoleDef(groupId: string, roleId: string): Promise<void> {
  await fetchGroupApi(`/${encodeURIComponent(groupId)}/roles/${encodeURIComponent(roleId)}`, {
    method: 'DELETE',
  });
}

export async function patchGroupMember(
  groupId: string,
  userId: string,
  payload: {
    role?: GroupRole;
    custom_role_id?: string | null;
    notify_level?: 'all' | 'mentions' | 'mute';
  }
): Promise<ConversationMember> {
  const res = await fetchGroupApi<{ member: ConversationMember }>(
    `/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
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

export async function createGroupChannel(
  groupId: string,
  payload: {
    name: string;
    description?: string;
    channel_type: GroupChannelType;
    is_private?: boolean;
    is_readonly?: boolean;
    allowed_roles?: string[];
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
    Pick<GroupChannel, 'name' | 'description' | 'is_private' | 'is_readonly' | 'allowed_roles'>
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

export async function deleteGroupChannel(groupId: string, channelId: string): Promise<void> {
  await fetchGroupApi(
    `/${encodeURIComponent(groupId)}/channels/${encodeURIComponent(channelId)}`,
    {
      method: 'DELETE',
    }
  );
}

export async function reorderGroupChannels(groupId: string, channelIds: string[]): Promise<void> {
  await fetchGroupApi(`/${encodeURIComponent(groupId)}/channels/reorder`, {
    method: 'POST',
    body: JSON.stringify({ channelIds }),
  });
}

export async function resolveGroupReport(
  groupId: string,
  reportId: string,
  status: 'reviewed' | 'resolved',
  note?: string
): Promise<GroupReport> {
  const res = await fetchGroupApi<{ report: GroupReport }>(
    `/${encodeURIComponent(groupId)}/reports/${encodeURIComponent(reportId)}/resolve`,
    {
      method: 'POST',
      body: JSON.stringify({ status, note }),
    }
  );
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
  lastCoinClaimAt: string;
  nextClaimAt: string;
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

