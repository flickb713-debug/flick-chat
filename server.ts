import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { cert, getApps as getAdminApps, initializeApp as initializeAdminApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { SignJWT } from 'jose';
import { createCallsRouter } from './server/callsRouter.ts';
import { createCoinsRouter } from './server/coinsRouter.ts';
import { createGroupsRouter } from './server/groupsRouter.ts';
import { createMediaRouter } from './server/mediaRouter.ts';
import { createOwnerRouter } from './server/ownerRouter.ts';
import {
  formatMessagePushPreview,
  isBlockedPair,
  sendPushToUser,
} from './server/pushService.ts';
import { createSettingsRouter } from './server/settingsRouter.ts';
import { createShardsRouter } from './server/shardsRouter.ts';
import { createShopRouter } from './server/shopRouter.ts';
import { findCountryByCode } from './src/data/countries.ts';
import { resolveAndEnforceUserModerationState } from './server/banLock.ts';
import { loadPlatformOwnerSettings } from './server/ownerExtensionRouter.ts';
import { recordApiRequestMetric } from './server/runtimeMetrics.ts';
import { createAppInfoRouter, createContentAndBadgesRouter } from './server/contentRouter.ts';
import { apkIntegrityMiddleware } from './server/integrityMiddleware.ts';
import { createGeminiRouter } from './server/geminiRouter.ts';
import { createPollsRouter } from './server/pollsRouter.ts';
import { createFestivalRouter } from './server/festivalRouter.ts';
import { createOfficialBoardPublicRouter } from './server/officialBoardRouter.ts';

export interface VerifiedFirebaseUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
  role?: string | null;
}

interface AuthenticatedRequest extends Request {
  firebaseUser?: VerifiedFirebaseUser;
}

const ROOT_DIR = process.cwd();

function loadDefaultFirebaseProjectId(): string {
  try {
    const raw = fs.readFileSync(path.join(ROOT_DIR, 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    if (parsed.projectId) return parsed.projectId;
  } catch {
    // Ignore if file missing
  }
  return 'flick-chat-ec260';
}

const FIREBASE_PROJECT_ID =
  process.env.FIREBASE_PROJECT_ID?.trim() ||
  process.env.VITE_FIREBASE_PROJECT_ID?.trim() ||
  loadDefaultFirebaseProjectId();

const DEFAULT_PRIME_FLICK_OWNER_EMAIL = 'flickblaze7@gmail.com';

export interface FirebaseAdminUserRecordLike {
  uid: string;
  customClaims?: Record<string, unknown>;
}

export interface FirebaseAdminAuthLike {
  getUser(uid: string): Promise<FirebaseAdminUserRecordLike>;
  setCustomUserClaims(uid: string, customUserClaims: Record<string, unknown> | null): Promise<void>;
  listUsers(
    maxResults?: number,
    pageToken?: string
  ): Promise<{ users: FirebaseAdminUserRecordLike[]; pageToken?: string }>;
}

export interface ClaimAssignmentResult {
  uid: string;
  hadRoleClaim: boolean;
  updated: boolean;
  preservedClaimKeys: string[];
  roleClaim: 'authenticated';
}

export interface ClaimBackfillSummary {
  scanned: number;
  updated: number;
  alreadyCompliant: number;
  failed: number;
}

export interface LiveAuthVerificationStatus {
  ranAt: string;
  backfill: ClaimBackfillSummary | null;
  backfillError: string | null;
  existingUserPreservedCustomClaims: boolean | null;
  refreshedTokenHasRoleAuthenticated: boolean | null;
  supabaseAuthenticatedUidSucceeded: boolean | null;
  supabaseAuthRoleAuthenticated: boolean | null;
  anonGetMyFirebaseUidBlocked42501: boolean | null;
  primeOwnerIsolationVerified: boolean;
  error: string | null;
}

let adminCredentialLoaded = false;
let adminCredentialLoadError: string | null = null;
let liveAuthVerification: LiveAuthVerificationStatus | null = null;

function parseServiceAccountFromEnv(): Record<string, string> | null {
  let rawServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawServiceAccount) {
    if (
      (rawServiceAccount.startsWith("'") && rawServiceAccount.endsWith("'")) ||
      (rawServiceAccount.startsWith('"') && rawServiceAccount.endsWith('"'))
    ) {
      rawServiceAccount = rawServiceAccount.slice(1, -1).trim();
    }
    const candidates = [rawServiceAccount];
    if (!rawServiceAccount.startsWith('{')) {
      try {
        candidates.push(Buffer.from(rawServiceAccount, 'base64').toString('utf8').trim());
      } catch {
        // Ignore base64 decode failure
      }
    }
    for (const candidate of candidates) {
      if (!candidate.startsWith('{')) continue;
      try {
        const parsed = JSON.parse(candidate) as Record<string, unknown>;
        const clientEmail =
          typeof parsed.client_email === 'string' ? parsed.client_email.trim() : '';
        const rawPrivateKey =
          typeof parsed.private_key === 'string' ? parsed.private_key : '';
        if (clientEmail && rawPrivateKey) {
          return {
            ...(parsed as Record<string, string>),
            client_email: clientEmail,
            private_key: rawPrivateKey.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r\n/g, '\n').trim(),
          };
        }
        adminCredentialLoadError =
          'FIREBASE_SERVICE_ACCOUNT_JSON is missing client_email or private_key.';
      } catch {
        adminCredentialLoadError =
          'FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON (or base64-encoded JSON).';
      }
    }
  }

  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const rawPrivateKey = process.env.FIREBASE_PRIVATE_KEY?.trim();
  if (clientEmail && rawPrivateKey) {
    return {
      project_id: FIREBASE_PROJECT_ID,
      client_email: clientEmail,
      private_key: rawPrivateKey
        .replace(/^["']|["']$/g, '')
        .replace(/\\r\\n/g, '\n')
        .replace(/\\n/g, '\n')
        .replace(/\r\n/g, '\n')
        .trim(),
    };
  }

  return null;
}

export function ensureFirebaseAdmin(): {
  ready: boolean;
  hasCredential: boolean;
  error: string | null;
} {
  if (getAdminApps().length > 0 && adminCredentialLoaded) {
    return {
      ready: true,
      hasCredential: true,
      error: null,
    };
  }

  if (getAdminApps().length > 0) {
    return {
      ready: true,
      hasCredential: adminCredentialLoaded,
      error: adminCredentialLoadError,
    };
  }

  adminCredentialLoadError = null;
  const parsedAccount = parseServiceAccountFromEnv();
  if (parsedAccount) {
    const resolvedProjectId = parsedAccount.project_id?.trim() || FIREBASE_PROJECT_ID;
    try {
      initializeAdminApp({
        credential: cert(parsedAccount),
        projectId: resolvedProjectId,
      });
      adminCredentialLoaded = true;
      return { ready: true, hasCredential: true, error: null };
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code ?? '')
          : '';
      if (code === 'app/duplicate-app') {
        adminCredentialLoaded = true;
        return { ready: true, hasCredential: true, error: null };
      }
      adminCredentialLoadError =
        err instanceof Error
          ? `Failed to initialize Firebase Admin credential: ${err.message}`
          : 'Failed to initialize Firebase Admin credential.';
    }
  } else if (!adminCredentialLoadError) {
    adminCredentialLoadError =
      'FIREBASE_SERVICE_ACCOUNT_JSON (or FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY) is not set.';
  }

  try {
    initializeAdminApp({
      projectId: FIREBASE_PROJECT_ID,
    });
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code ?? '')
        : '';
    if (code !== 'app/duplicate-app') {
      throw err;
    }
  }
  adminCredentialLoaded = false;
  return { ready: true, hasCredential: false, error: adminCredentialLoadError };
}

export async function assignAuthenticatedRoleClaim(
  uid: string,
  authClient?: FirebaseAdminAuthLike
): Promise<ClaimAssignmentResult> {
  const client = authClient ?? (getAdminAuth() as unknown as FirebaseAdminAuthLike);
  const userRecord = await client.getUser(uid);
  const existingClaims =
    userRecord.customClaims && typeof userRecord.customClaims === 'object'
      ? { ...userRecord.customClaims }
      : {};

  const preservedClaimKeys = Object.keys(existingClaims).filter((k) => k !== 'role');
  const hadRoleClaim = existingClaims.role === 'authenticated';

  if (hadRoleClaim) {
    return {
      uid,
      hadRoleClaim: true,
      updated: false,
      preservedClaimKeys,
      roleClaim: 'authenticated',
    };
  }

  // Strictly enforce role="authenticated" for Supabase Third-Party Auth while preserving all other claims.
  // Never assign role="owner" or role="admin".
  await client.setCustomUserClaims(uid, {
    ...existingClaims,
    role: 'authenticated',
  });

  return {
    uid,
    hadRoleClaim: false,
    updated: true,
    preservedClaimKeys,
    roleClaim: 'authenticated',
  };
}

export async function backfillFirebaseAuthenticatedRoleClaims(
  authClient?: FirebaseAdminAuthLike
): Promise<ClaimBackfillSummary> {
  const client = authClient ?? (getAdminAuth() as unknown as FirebaseAdminAuthLike);
  const summary: ClaimBackfillSummary = {
    scanned: 0,
    updated: 0,
    alreadyCompliant: 0,
    failed: 0,
  };

  let pageToken: string | undefined = undefined;
  do {
    const page = await client.listUsers(1000, pageToken);
    for (const user of page.users) {
      summary.scanned += 1;
      try {
        const existingClaims =
          user.customClaims && typeof user.customClaims === 'object'
            ? { ...user.customClaims }
            : {};
        if (existingClaims.role === 'authenticated') {
          summary.alreadyCompliant += 1;
          continue;
        }
        await client.setCustomUserClaims(user.uid, {
          ...existingClaims,
          role: 'authenticated',
        });
        summary.updated += 1;
      } catch {
        summary.failed += 1;
      }
    }
    pageToken = page.pageToken;
  } while (pageToken);

  return summary;
}

const REVOCATION_CHECK_INFRA_ERROR_CODES = new Set([
  'auth/insufficient-permission',
  'auth/internal-error',
  'auth/network-request-failed',
  'auth/invalid-credential',
  'app/invalid-credential',
]);

export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseUser> {
  const cleanToken = typeof idToken === 'string' ? idToken.trim() : '';
  if (!cleanToken || cleanToken.length > 8192) {
    throw new Error('Missing or malformed Firebase ID token.');
  }

  const parts = cleanToken.split('.');
  if (parts.length !== 3 || parts.some((segment) => segment.length === 0)) {
    throw new Error('Malformed Firebase ID token.');
  }

  const { hasCredential } = ensureFirebaseAdmin();
  const adminAuth = getAdminAuth();
  let decoded: Awaited<ReturnType<typeof adminAuth.verifyIdToken>>;
  try {
    decoded = await adminAuth.verifyIdToken(cleanToken, hasCredential);
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code ?? '')
        : '';
    const message = err instanceof Error ? err.message : '';

    // Never bypass real token rejection (revoked, expired, disabled, wrong signature/aud/iss)
    const isRevocationInfraFailure =
      hasCredential &&
      (REVOCATION_CHECK_INFRA_ERROR_CODES.has(code) ||
        /insufficient permission|unable to detect a project id|failed to determine project id|error fetching access token|service account|iam/i.test(
          message
        ));

    if (!isRevocationInfraFailure) {
      if (code === 'auth/id-token-expired') {
        throw new Error('Firebase ID token has expired. Please refresh your session.');
      }
      if (code === 'auth/id-token-revoked') {
        throw new Error('Firebase ID token has been revoked. Please sign in again.');
      }
      if (code === 'auth/user-disabled') {
        throw new Error('This Firebase account has been disabled.');
      }
      throw err;
    }

    console.warn(
      `[FLICK Auth] Revocation lookup unavailable (${code || 'infra_error'}); falling back to strict cryptographic JWT verification.`
    );
    // Still strictly verifies RS256 signature against Google public keys, aud, iss, sub, iat, and exp.
    decoded = await adminAuth.verifyIdToken(cleanToken, false);
  }

  const uid = typeof decoded.uid === 'string' ? decoded.uid.trim() : '';
  if (!uid || uid.length > 128) {
    throw new Error('Firebase token subject (uid) is invalid.');
  }

  return {
    uid,
    email: typeof decoded.email === 'string' ? decoded.email.toLowerCase() : null,
    emailVerified: Boolean(decoded.email_verified),
    name: typeof decoded.name === 'string' ? decoded.name : null,
    picture: typeof decoded.picture === 'string' ? decoded.picture : null,
    role: typeof decoded.role === 'string' ? decoded.role : null,
  };
}

export async function isVerifiedPrimeFlickOwner(
  fbUser: VerifiedFirebaseUser,
  supabaseAdmin: SupabaseClient | null
): Promise<boolean> {
  const configuredOwnerUid = (
    process.env.FLICK_CHAT_OWNER_UID ||
    process.env.PRIME_FLICK_OWNER_UID ||
    ''
  ).trim();
  if (configuredOwnerUid && fbUser.uid === configuredOwnerUid) {
    return true;
  }

  const configuredOwnerEmail = (
    process.env.FLICK_CHAT_OWNER_EMAIL?.trim() ||
    process.env.PRIME_FLICK_OWNER_EMAIL?.trim() ||
    DEFAULT_PRIME_FLICK_OWNER_EMAIL
  ).toLowerCase();
  if (
    fbUser.emailVerified &&
    fbUser.email &&
    configuredOwnerEmail &&
    fbUser.email.toLowerCase() === configuredOwnerEmail
  ) {
    return true;
  }

  if (supabaseAdmin) {
    const { data } = await supabaseAdmin
      .from('profiles')
      .select('app_role')
      .eq('firebase_uid', fbUser.uid)
      .maybeSingle();
    if (data && data.app_role === 'admin') {
      return true;
    }
  }

  return false;
}

function getSupabaseAdminClient(): SupabaseClient | null {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !serviceRoleKey || url.includes('YOUR_PROJECT_REF')) {
    return null;
  }
  return createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

const SAFE_PRESET_ASSET_RE = /^\/src\/assets\/images\/[A-Za-z0-9._-]+\.(?:jpg|jpeg|png|webp)$/;

function isSafeHttpsUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  if (SAFE_PRESET_ASSET_RE.test(value)) {
    return value;
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return value;
    }
    return null;
  } catch {
    return null;
  }
}

function sanitizeDisplayName(raw: unknown, fallbackEmail: string | null): string {
  const candidate = typeof raw === 'string' ? raw.trim() : '';
  if (candidate.length >= 2) {
    return candidate.slice(0, 32);
  }
  if (fallbackEmail) {
    const prefix = fallbackEmail.split('@')[0]?.trim() || 'Player';
    return prefix.length >= 2 ? prefix.slice(0, 32) : `${prefix}01`;
  }
  return 'FlickPlayer';
}

function sanitizeGender(raw: unknown): 'male' | 'female' | 'prefer_not_to_say' {
  if (raw === 'male' || raw === 'female' || raw === 'prefer_not_to_say') {
    return raw;
  }
  return 'prefer_not_to_say';
}

function sanitizeDateOfBirth(raw: unknown): {
  provided: boolean;
  valid: boolean;
  value: string | null;
  reason: string | null;
} {
  if (raw === undefined || raw === null || raw === '') {
    return { provided: false, valid: true, value: null, reason: null };
  }
  if (typeof raw !== 'string') {
    return { provided: true, valid: false, value: null, reason: 'Invalid date of birth format.' };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { provided: false, valid: true, value: null, reason: null };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return { provided: true, valid: false, value: null, reason: 'Enter date of birth as YYYY-MM-DD.' };
  }
  const [yStr, mStr, dStr] = trimmed.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return { provided: true, valid: false, value: null, reason: 'Invalid calendar date of birth.' };
  }
  const now = new Date();
  const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (year < 1900 || parsed > todayUtc) {
    return { provided: true, valid: false, value: null, reason: 'Date of birth out of valid range.' };
  }
  let age = now.getUTCFullYear() - year;
  const monthDiff = now.getUTCMonth() + 1 - month;
  if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < day)) {
    age -= 1;
  }
  if (age < 13) {
    return {
      provided: true,
      valid: false,
      value: null,
      reason: 'You must be at least 13 years old to join FLICK CHAT.',
    };
  }
  return { provided: true, valid: true, value: trimmed, reason: null };
}

async function generateUniqueFlickId(supabaseAdmin: SupabaseClient): Promise<string> {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 15; attempt++) {
    let suffix = '';
    for (let i = 0; i < 6; i++) {
      suffix += chars[crypto.randomInt(0, chars.length)];
    }
    const candidate = `FLICK-${suffix}`;
    const { data } = await supabaseAdmin
      .from('profiles')
      .select('id')
      .ilike('flick_id', candidate)
      .maybeSingle();
    if (!data) return candidate;
  }
  return `FLICK-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

const USERNAME_REGEX = /^[A-Za-z0-9_]{3,24}$/;

export function validateSignupUsername(raw: unknown): {
  valid: boolean;
  normalized: string;
  reason: string | null;
} {
  if (typeof raw !== 'string') {
    return { valid: false, normalized: '', reason: 'Enter a username (3-24 characters).' };
  }
  const trimmed = raw;
  if (!trimmed) {
    return { valid: false, normalized: '', reason: 'Enter a username (3-24 characters).' };
  }
  if (/\s/.test(trimmed)) {
    return { valid: false, normalized: '', reason: 'Spaces are not allowed in usernames.' };
  }
  if (!/^[A-Za-z0-9_]+$/.test(trimmed)) {
    return {
      valid: false,
      normalized: '',
      reason: 'Use only English letters, numbers, and underscores.',
    };
  }
  if (trimmed.length < 3 || trimmed.length > 24) {
    return {
      valid: false,
      normalized: '',
      reason: 'Username must be between 3 and 24 characters.',
    };
  }
  return { valid: true, normalized: trimmed, reason: null };
}

function buildUsernameCandidates(baseUsername: string, count = 12): string[] {
  const cleaned = baseUsername.replace(/[^A-Za-z0-9_]/g, '');
  const stripped = cleaned.replace(/_?\d+$/, '');
  const stemSource = stripped.length >= 2 ? stripped : cleaned || 'player';
  const stem = stemSource.slice(0, 17).replace(/_+$/, '') || 'player';

  const seen = new Set<string>([cleaned.toLowerCase()]);
  const out: string[] = [];
  let attempts = 0;

  while (out.length < count && attempts < count * 10) {
    attempts += 1;
    const suffix = crypto.randomInt(10000, 99999);
    const candidate = `${stem}_${suffix}`.slice(0, 24);
    const lower = candidate.toLowerCase();
    if (!seen.has(lower) && USERNAME_REGEX.test(candidate)) {
      seen.add(lower);
      out.push(candidate);
    }
  }
  return out;
}

function isMissingUsernameColumnError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as { code?: unknown; message?: unknown };
  const code = typeof obj.code === 'string' ? obj.code : '';
  const msg = typeof obj.message === 'string' ? obj.message.toLowerCase() : '';
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    ((msg.includes('username') ||
      msg.includes('equipped_decoration_id') ||
      msg.includes('equipped_profile_effect_id')) &&
      (msg.includes('column') || msg.includes('schema cache')))
  );
}

function isMissingDobColumnError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as { code?: unknown; message?: unknown };
  const code = typeof obj.code === 'string' ? obj.code : '';
  const msg = typeof obj.message === 'string' ? obj.message.toLowerCase() : '';
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    (msg.includes('date_of_birth') && (msg.includes('column') || msg.includes('schema cache')))
  );
}

function isMissingCountryColumnError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as { code?: unknown; message?: unknown };
  const code = typeof obj.code === 'string' ? obj.code : '';
  const msg = typeof obj.message === 'string' ? obj.message.toLowerCase() : '';
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    ((msg.includes('country_code') || msg.includes('country')) &&
      (msg.includes('column') || msg.includes('schema cache')))
  );
}

function sanitizeCountrySelection(
  rawCode: unknown,
  rawName?: unknown
): { provided: boolean; valid: boolean; code: string | null; name: string | null; reason: string | null } {
  const hasCode = rawCode !== undefined && rawCode !== null && String(rawCode).trim() !== '';
  const hasName = rawName !== undefined && rawName !== null && String(rawName).trim() !== '';
  if (!hasCode && !hasName) {
    return { provided: false, valid: true, code: null, name: null, reason: null };
  }
  const codeStr = typeof rawCode === 'string' ? rawCode.trim().toUpperCase() : '';
  const match = findCountryByCode(codeStr);
  if (!match) {
    return {
      provided: true,
      valid: false,
      code: null,
      name: null,
      reason: 'Please select a valid country from the list.',
    };
  }
  return { provided: true, valid: true, code: match.code, name: match.name, reason: null };
}

export async function findTakenUsernamesCaseInsensitive(
  supabaseAdmin: SupabaseClient,
  candidates: string[]
): Promise<{ taken: Set<string>; hasUsernameColumn: boolean }> {
  const safeCandidates = candidates.filter((c) => USERNAME_REGEX.test(c));
  if (safeCandidates.length === 0) {
    return { taken: new Set(), hasUsernameColumn: true };
  }

  const orExpr = safeCandidates.map((c) => `username.ilike.${c}`).join(',');
  const colQuery = await supabaseAdmin.from('profiles').select('username').or(orExpr);

  if (!colQuery.error) {
    const taken = new Set<string>();
    for (const row of (colQuery.data ?? []) as Array<{ username?: unknown }>) {
      if (typeof row.username === 'string' && row.username.trim()) {
        taken.add(row.username.trim().toLowerCase());
      }
    }
    return { taken, hasUsernameColumn: true };
  }

  if (!isMissingUsernameColumnError(colQuery.error)) {
    throw colQuery.error;
  }

  // Fallback when Migration 008 has not been applied yet: inspect notification_prefs->>'username'
  const fallbackQuery = await supabaseAdmin
    .from('profiles')
    .select('id, notification_prefs')
    .limit(5000);

  if (fallbackQuery.error) {
    throw fallbackQuery.error;
  }

  const wantedLower = new Set(safeCandidates.map((c) => c.toLowerCase()));
  const taken = new Set<string>();
  for (const row of (fallbackQuery.data ?? []) as Array<{ notification_prefs?: unknown }>) {
    const prefs =
      row.notification_prefs && typeof row.notification_prefs === 'object'
        ? (row.notification_prefs as Record<string, unknown>)
        : null;
    const stored = typeof prefs?.username === 'string' ? prefs.username.trim().toLowerCase() : '';
    if (stored && wantedLower.has(stored)) {
      taken.add(stored);
    }
  }
  return { taken, hasUsernameColumn: false };
}

export async function checkUsernameAndSuggest(
  supabaseAdmin: SupabaseClient,
  rawUsername: string,
  suggestionCount = 5
): Promise<{
  valid: boolean;
  available: boolean;
  normalized: string;
  reason: string | null;
  suggestions: string[];
  hasUsernameColumn: boolean;
}> {
  const validation = validateSignupUsername(rawUsername);
  if (!validation.valid) {
    return {
      valid: false,
      available: false,
      normalized: '',
      reason: validation.reason,
      suggestions: [],
      hasUsernameColumn: true,
    };
  }

  const target = validation.normalized;
  const { taken, hasUsernameColumn } = await findTakenUsernamesCaseInsensitive(supabaseAdmin, [
    target,
  ]);
  if (!taken.has(target.toLowerCase())) {
    return {
      valid: true,
      available: true,
      normalized: target,
      reason: null,
      suggestions: [],
      hasUsernameColumn,
    };
  }

  const wantedCount = Math.max(3, Math.min(suggestionCount, 6));
  // Generate candidate variations and verify ALL suggestions against the actual database
  const verifiedSuggestions: string[] = [];
  const triedLower = new Set<string>([target.toLowerCase()]);

  for (let round = 0; round < 3 && verifiedSuggestions.length < wantedCount; round++) {
    const batch = buildUsernameCandidates(target, 16).filter(
      (c) => !triedLower.has(c.toLowerCase())
    );
    batch.forEach((c) => triedLower.add(c.toLowerCase()));
    if (batch.length === 0) continue;

    const batchRes = await findTakenUsernamesCaseInsensitive(supabaseAdmin, batch);
    for (const candidate of batch) {
      if (!batchRes.taken.has(candidate.toLowerCase())) {
        verifiedSuggestions.push(candidate);
        if (verifiedSuggestions.length >= wantedCount) break;
      }
    }
  }

  return {
    valid: true,
    available: false,
    normalized: target,
    reason: 'This username is already taken.',
    suggestions: verifiedSuggestions.slice(0, wantedCount),
    hasUsernameColumn,
  };
}

function normalizeProfileRow<T extends Record<string, unknown>>(row: T): T {
  const existingUsername = typeof row.username === 'string' ? row.username.trim() : '';
  const prefs =
    row.notification_prefs && typeof row.notification_prefs === 'object'
      ? (row.notification_prefs as Record<string, unknown>)
      : null;
  const prefsUsername = typeof prefs?.username === 'string' ? prefs.username.trim() : '';
  const existingDob = typeof row.date_of_birth === 'string' ? row.date_of_birth.trim() : '';
  const prefsDob = typeof prefs?.date_of_birth === 'string' ? prefs.date_of_birth.trim() : '';
  const prefsShop =
    prefs?.shop && typeof prefs.shop === 'object' ? (prefs.shop as Record<string, unknown>) : null;
  const existingDecoration =
    typeof row.equipped_decoration_id === 'string' ? row.equipped_decoration_id.trim() : '';
  const prefsDecoration =
    typeof prefsShop?.equipped_decoration_id === 'string'
      ? prefsShop.equipped_decoration_id.trim()
      : '';
  const existingProfileEffect =
    typeof row.equipped_profile_effect_id === 'string'
      ? row.equipped_profile_effect_id.trim()
      : '';
  const prefsProfileEffect =
    typeof prefsShop?.equipped_profile_effect_id === 'string'
      ? prefsShop.equipped_profile_effect_id.trim()
      : '';
  const coins =
    typeof row.coins === 'number' && Number.isFinite(row.coins)
      ? row.coins
      : typeof prefsShop?.coins === 'number' && Number.isFinite(prefsShop.coins)
      ? prefsShop.coins
      : 1000;
  const shards =
    typeof row.shards === 'number' && Number.isFinite(row.shards)
      ? row.shards
      : typeof prefsShop?.shards === 'number' && Number.isFinite(prefsShop.shards)
      ? prefsShop.shards
      : 0;
  const existingCountryCode =
    typeof row.country_code === 'string' ? row.country_code.trim().toUpperCase() : '';
  const prefsCountryCode =
    typeof prefs?.country_code === 'string' ? prefs.country_code.trim().toUpperCase() : '';
  const existingCountry = typeof row.country === 'string' ? row.country.trim() : '';
  const prefsCountry = typeof prefs?.country === 'string' ? prefs.country.trim() : '';
  const resolvedCountryCode = existingCountryCode || prefsCountryCode || null;
  const resolvedCountryInfo = findCountryByCode(resolvedCountryCode);

  return {
    ...row,
    username: existingUsername || prefsUsername || null,
    date_of_birth: existingDob || prefsDob || null,
    country_code: resolvedCountryInfo?.code ?? resolvedCountryCode,
    country: existingCountry || prefsCountry || resolvedCountryInfo?.name || null,
    equipped_decoration_id: existingDecoration || prefsDecoration || null,
    equipped_profile_effect_id: existingProfileEffect || prefsProfileEffect || null,
    coins,
    shards,
  };
}

function toSafePublicUser(row: Record<string, unknown>, isAcceptedFriend: boolean) {
  const normalized = normalizeProfileRow(row);
  const showOnline = normalized.show_online_status !== false;
  const privacy =
    normalized.privacy_profile === 'friends' || normalized.privacy_profile === 'private'
      ? normalized.privacy_profile
      : 'public';
  const hideDetails = privacy === 'friends' && !isAcceptedFriend;

  return {
    id: normalized.id,
    username: normalized.username ?? null,
    display_name: normalized.display_name,
    avatar_url: normalized.avatar_url ?? null,
    banner_url: hideDetails ? null : (normalized.banner_url ?? null),
    bio: hideDetails ? '' : (normalized.bio ?? ''),
    gender: normalized.gender ?? 'prefer_not_to_say',
    status: showOnline ? normalized.status ?? 'offline' : 'offline',
    favorite_games: hideDetails
      ? []
      : Array.isArray(normalized.favorite_games)
      ? normalized.favorite_games
      : [],
    privacy_profile: privacy,
    show_online_status: showOnline,
    equipped_decoration_id: normalized.equipped_decoration_id ?? null,
    equipped_profile_effect_id: normalized.equipped_profile_effect_id ?? null,
    is_staff: Boolean(normalized.is_staff),
    staff_badge_label: normalized.is_staff
      ? (typeof normalized.staff_badge_label === 'string' && normalized.staff_badge_label.trim()
          ? normalized.staff_badge_label.trim()
          : 'STAFF TEAM')
      : null,
    last_seen_at: showOnline ? normalized.last_seen_at : normalized.created_at,
    created_at: normalized.created_at,
  };
}

async function mintSupabaseJwt(
  profile: { id: string; email?: string | null },
  firebaseUid: string,
  rawIdToken?: string
) {
  // Prefer the Firebase RS256 ID token directly so Supabase Firebase Third-Party Auth
  // verifies signature via Firebase JWKS without HS256 signature mismatch.
  if (rawIdToken) {
    return { token: rawIdToken, expiresAt: Date.now() + 55 * 60_000 };
  }

  const jwtSecret = (process.env.SUPABASE_JWT_SECRET || '').trim();
  if (!jwtSecret) {
    return null;
  }
  const secretKey = new TextEncoder().encode(jwtSecret);
  const expiresInSeconds = 55 * 60;
  const expiresAt = Date.now() + expiresInSeconds * 1000;

  const token = await new SignJWT({
    sub: profile.id,
    aud: 'authenticated',
    role: 'authenticated',
    email: profile.email ?? undefined,
    firebase_uid: firebaseUid,
    iss: 'supabase',
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuedAt()
    .setExpirationTime(`${expiresInSeconds}s`)
    .sign(secretKey);

  return { token, expiresAt };
}

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Bearer Firebase ID token.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  try {
    req.firebaseUser = await verifyFirebaseIdToken(token);
    next();
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'Invalid or expired Firebase ID token.',
    });
  }
}

export interface ApiRouterDeps {
  adminAuth?: FirebaseAdminAuthLike;
  hasAdminCredential?: () => boolean;
  supabaseAdminClient?: SupabaseClient | null;
}

export function isAllowedCorsOrigin(origin: string | undefined): boolean {
  if (!origin) return false;
  const trimmed = origin.trim();
  if (!trimmed) return false;

  const staticAllowed = new Set<string>([
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
    'ionic://localhost',
    'https://flick-chat.ethiodeploy.app',
    'https://ais-pre-to4rkbhprtekdgk4ou2wmv-402179108700.asia-northeast1.run.app',
    'https://ais-dev-to4rkbhprtekdgk4ou2wmv-402179108700.asia-northeast1.run.app',
  ]);

  const appUrl = process.env.APP_URL?.trim();
  if (appUrl) {
    try {
      staticAllowed.add(new URL(appUrl).origin);
    } catch {
      // Ignore invalid APP_URL
    }
  }

  const extraOrigins = process.env.CORS_ALLOWED_ORIGINS?.split(',') ?? [];
  for (const item of extraOrigins) {
    const clean = item.trim();
    if (clean) staticAllowed.add(clean);
  }

  if (staticAllowed.has(trimmed)) {
    return true;
  }

  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
  } catch {
    return false;
  }

  return false;
}

export function createApiRouter(
  verifier: (token: string) => Promise<VerifiedFirebaseUser> = verifyFirebaseIdToken,
  deps: ApiRouterDeps = {}
) {
  const router = express.Router();

  router.use(apkIntegrityMiddleware);
  router.use((req, res, next) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    const reqHost = typeof req.headers.host === 'string' ? req.headers.host.trim() : '';
    let sameHostOrigin = false;
    if (origin && reqHost) {
      try {
        sameHostOrigin = new URL(origin).host === reqHost;
      } catch {
        sameHostOrigin = false;
      }
    }
    if (origin && (sameHostOrigin || isAllowedCorsOrigin(origin))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, Accept, X-Requested-With, X-Media-Kind, X-Media-Title, X-Media-Category, X-Media-Pack, X-Media-File-Name, X-Media-Public'
      );
      res.setHeader('Access-Control-Max-Age', '86400');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  router.use((req, res, next) => {
    const startMs = Date.now();
    res.on('finish', () => {
      recordApiRequestMetric(req.path || '/', res.statusCode, Date.now() - startMs);
    });
    next();
  });

  // Allow base64 image payloads (up to 4 MB sticker / 2 MB emoji or icon binary)
  // and soundboard audio clips on group upload endpoints without widening limits globally.
  router.post('/groups/:groupId/expressions/upload', express.json({ limit: '8mb' }));
  router.post('/groups/:groupId/soundboard/upload', express.json({ limit: '8mb' }));

  router.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    })
  );

  const resolveSupabaseAdmin = (): SupabaseClient | null =>
    deps.supabaseAdminClient !== undefined ? deps.supabaseAdminClient : getSupabaseAdminClient();

  const resolveAdminCredentialState = (): {
    hasCredential: boolean;
    error: string | null;
  } => {
    if (deps.hasAdminCredential) {
      const ok = deps.hasAdminCredential();
      return {
        hasCredential: ok,
        error: ok ? null : 'Firebase Admin SDK credentials are not configured.',
      };
    }
    const status = ensureFirebaseAdmin();
    return { hasCredential: status.hasCredential, error: status.error };
  };

  const authMiddleware = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing Bearer Firebase ID token.' });
      return;
    }
    try {
      req.firebaseUser = await verifier(authHeader.slice(7).trim());
      next();
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Invalid or expired Firebase ID token.',
      });
    }
  };

  const requirePrimeFlickOwner = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    const fbUser = req.firebaseUser;
    if (!fbUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const allowed = await isVerifiedPrimeFlickOwner(fbUser, resolveSupabaseAdmin());
    if (!allowed) {
      res.status(403).json({
        error: 'Forbidden: PRIME FLICK owner authorization required.',
      });
      return;
    }
    next();
  };

  // Safe browser/APK public client config (strictly non-secret public values only)
  router.get('/public-config', (_req, res) => {
    const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim();
    const supabaseAnonKey = (
      process.env.VITE_SUPABASE_ANON_KEY ||
      process.env.SUPABASE_PUBLISHABLE_KEY ||
      ''
    ).trim();
    const validUrl =
      supabaseUrl && !supabaseUrl.includes('YOUR_PROJECT_REF') ? supabaseUrl : '';
    const validKey =
      supabaseAnonKey && !supabaseAnonKey.includes('YOUR_SUPABASE_ANON_KEY')
        ? supabaseAnonKey
        : '';

    const googleWebClientId = (
      process.env.VITE_GOOGLE_WEB_CLIENT_ID ||
      process.env.GOOGLE_WEB_CLIENT_ID ||
      '41555563991-p3hutmcb9tprs5oeclq20c2nfojr3nu4.apps.googleusercontent.com'
    ).trim();


    res.json({
      supabaseUrl: validUrl,
      supabaseAnonKey: validKey,
      firebaseProjectId: FIREBASE_PROJECT_ID,
      googleWebClientId,
    });
  });

  router.get('/health', (_req, res) => {
    const hasServiceRole = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
    const hasJwtSecret = Boolean(process.env.SUPABASE_JWT_SECRET?.trim());
    const hasSupabaseUrl = Boolean(
      (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim()
    );
    const adminState = resolveAdminCredentialState();
    res.json({
      ok: true,
      firebaseProjectId: FIREBASE_PROJECT_ID,
      supabaseBridgeReady: hasSupabaseUrl && hasServiceRole,
      hasSupabaseUrl,
      hasServiceRole,
      hasJwtSecret,
      firebaseAdminSdkReady: true,
      hasFirebaseAdmin: adminState.hasCredential,
      firebaseAdminCredentialError: adminState.hasCredential ? null : adminState.error,
      liveAuthVerification,
    });
  });

  // Real-time username availability & DB-verified 3 suggestions check for Create Account
  router.get('/auth/username-check', async (req, res) => {
    const rawUsername = typeof req.query.username === 'string' ? req.query.username : '';
    const validation = validateSignupUsername(rawUsername);
    if (!validation.valid) {
      res.json({
        valid: false,
        available: false,
        normalized: '',
        reason: validation.reason,
        suggestions: [],
      });
      return;
    }

    const supabaseAdmin = resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({
        error: 'Database service unavailable for username verification.',
      });
      return;
    }

    try {
      const result = await checkUsernameAndSuggest(supabaseAdmin, validation.normalized);
      res.json({
        valid: result.valid,
        available: result.available,
        normalized: result.normalized,
        reason: result.reason,
        suggestions: result.suggestions,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to check username availability.',
      });
    }
  });

  // Rate-limited provider lookup (returns only provider IDs, zero PII) so login & signup handle
  // Firebase Email Enumeration Protection cleanly without misleading password/Google errors.
  const providerLookupRateMap = new Map<string, { count: number; resetAt: number }>();
  router.post('/auth/resolve-providers', async (req, res) => {
    const clientIp = (req.ip || 'unknown').slice(0, 64);
    const now = Date.now();
    const bucket = providerLookupRateMap.get(clientIp);
    if (bucket && now < bucket.resetAt) {
      if (bucket.count >= 25) {
        res.status(429).json({
          authoritative: false,
          exists: null,
          providers: [],
          error: 'Too many checks. Please wait a moment.',
        });
        return;
      }
      bucket.count += 1;
    } else {
      providerLookupRateMap.set(clientIp, { count: 1, resetAt: now + 60_000 });
      if (providerLookupRateMap.size > 2000) {
        for (const [k, v] of providerLookupRateMap) {
          if (now >= v.resetAt) providerLookupRateMap.delete(k);
        }
      }
    }

    const rawEmail =
      typeof (req.body as { email?: unknown })?.email === 'string'
        ? (req.body as { email: string }).email.trim().toLowerCase()
        : '';
    if (!rawEmail || rawEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      res.status(400).json({
        authoritative: false,
        exists: null,
        providers: [],
        error: 'Valid email address is required.',
      });
      return;
    }

    const adminState = resolveAdminCredentialState();
    if (!adminState.hasCredential) {
      res.json({ authoritative: false, exists: null, providers: [] });
      return;
    }

    try {
      const adminClient = (deps.adminAuth ?? getAdminAuth()) as unknown as {
        getUserByEmail?: (email: string) => Promise<{
          providerData?: Array<{ providerId?: string }>;
        }>;
      };
      if (typeof adminClient.getUserByEmail !== 'function') {
        res.json({ authoritative: false, exists: null, providers: [] });
        return;
      }
      const userRecord = await adminClient.getUserByEmail(rawEmail);
      const providers = Array.from(
        new Set(
          (userRecord.providerData ?? [])
            .map((p) => (typeof p?.providerId === 'string' ? p.providerId : ''))
            .filter(Boolean)
        )
      );
      res.json({
        authoritative: true,
        exists: true,
        providers,
      });
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code ?? '')
          : '';
      if (code === 'auth/user-not-found') {
        res.json({ authoritative: true, exists: false, providers: [] });
        return;
      }
      res.json({ authoritative: false, exists: null, providers: [] });
    }
  });

  // Short-lived, single-use, CSRF-protected handoff for Android APK browser-based Google Sign-In/Up.
  // Eliminates WebView disallowed_useragent errors and works even when a debug APK SHA-1 isn't registered in Firebase.
  interface NativeOAuthHandoffEntry {
    stateHash: string;
    idToken: string | null;
    accessToken: string | null;
    customToken: string | null;
    isNewUser: boolean;
    expiresAt: number;
  }
  const nativeOAuthHandoffMap = new Map<string, NativeOAuthHandoffEntry>();
  const nativeHandoffRateMap = new Map<string, { count: number; resetAt: number }>();

  const checkNativeHandoffRate = (ip: string): boolean => {
    const key = ip.slice(0, 64);
    const now = Date.now();
    const bucket = nativeHandoffRateMap.get(key);
    if (bucket && now < bucket.resetAt) {
      if (bucket.count >= 20) return false;
      bucket.count += 1;
      return true;
    }
    nativeHandoffRateMap.set(key, { count: 1, resetAt: now + 60_000 });
    if (nativeHandoffRateMap.size > 2000) {
      for (const [k, v] of nativeHandoffRateMap) {
        if (now >= v.resetAt) nativeHandoffRateMap.delete(k);
      }
    }
    return true;
  };

  router.post('/auth/native-handoff', async (req, res) => {
    if (!checkNativeHandoffRate(req.ip || 'unknown')) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
      return;
    }
    const body = (req.body ?? {}) as {
      state?: unknown;
      idToken?: unknown;
      accessToken?: unknown;
      firebaseIdToken?: unknown;
      isNewUser?: unknown;
    };
    const state = typeof body.state === 'string' ? body.state.trim() : '';
    const firebaseIdToken = typeof body.firebaseIdToken === 'string' ? body.firebaseIdToken.trim() : '';
    const idToken = typeof body.idToken === 'string' && body.idToken.trim() ? body.idToken.trim() : null;
    const accessToken =
      typeof body.accessToken === 'string' && body.accessToken.trim() ? body.accessToken.trim() : null;
    const isNewUser = Boolean(body.isNewUser);

    if (!/^[A-Za-z0-9_-]{32,128}$/.test(state)) {
      res.status(400).json({ error: 'Invalid sign-in state token.' });
      return;
    }
    if (!firebaseIdToken) {
      res.status(400).json({ error: 'Missing Google sign-in session token.' });
      return;
    }
    if ((idToken && idToken.length > 8192) || (accessToken && accessToken.length > 4096)) {
      res.status(400).json({ error: 'Invalid credential payload.' });
      return;
    }

    let verifiedUser: VerifiedFirebaseUser;
    try {
      verifiedUser = await verifier(firebaseIdToken);
    } catch (err) {
      console.warn(
        '[FLICK Auth] native-handoff token verification failed:',
        err instanceof Error ? err.message : 'unknown'
      );
      res.status(401).json({ error: 'Unable to verify Google sign-in session.' });
      return;
    }

    let customToken: string | null = null;
    if (!idToken && !accessToken) {
      const adminState = resolveAdminCredentialState();
      if (!adminState.hasCredential) {
        console.warn('[FLICK Auth] native-handoff missing OAuth token and Admin SDK credential.');
        res.status(400).json({
          error: 'Google OAuth token was missing after redirect. Please retry using popup sign-in.',
        });
        return;
      }
      try {
        const adminClient = (deps.adminAuth ?? getAdminAuth()) as unknown as {
          createCustomToken?: (uid: string) => Promise<string>;
        };
        if (typeof adminClient.createCustomToken !== 'function') {
          res.status(503).json({ error: 'Sign-in handoff service unavailable.' });
          return;
        }
        customToken = await adminClient.createCustomToken(verifiedUser.uid);
      } catch (err) {
        console.warn(
          '[FLICK Auth] native-handoff createCustomToken failed:',
          err instanceof Error ? err.message : 'unknown'
        );
        res.status(500).json({ error: 'Unable to mint sign-in handoff token.' });
        return;
      }
    }

    const now = Date.now();
    for (const [k, v] of nativeOAuthHandoffMap) {
      if (now >= v.expiresAt) nativeOAuthHandoffMap.delete(k);
    }
    if (nativeOAuthHandoffMap.size >= 500) {
      res.status(503).json({ error: 'Sign-in service is busy. Please try again.' });
      return;
    }

    const code = crypto.randomBytes(24).toString('base64url');
    const stateHash = crypto.createHash('sha256').update(state).digest('hex');
    nativeOAuthHandoffMap.set(code, {
      stateHash,
      idToken,
      accessToken,
      customToken,
      isNewUser,
      expiresAt: now + 120_000,
    });
    res.json({ code });
  });

  router.post('/auth/native-handoff/exchange', async (req, res) => {
    if (!checkNativeHandoffRate(req.ip || 'unknown')) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
      return;
    }
    const body = (req.body ?? {}) as { code?: unknown; state?: unknown };
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    const state = typeof body.state === 'string' ? body.state.trim() : '';
    if (!code || !/^[A-Za-z0-9_-]{32,128}$/.test(state)) {
      res.status(400).json({ error: 'Invalid sign-in exchange request.' });
      return;
    }

    const entry = nativeOAuthHandoffMap.get(code);
    nativeOAuthHandoffMap.delete(code);
    if (!entry || Date.now() >= entry.expiresAt) {
      res.status(404).json({ error: 'Sign-in link expired. Please try again.' });
      return;
    }

    const expectedBuf = Buffer.from(entry.stateHash, 'hex');
    const actualBuf = Buffer.from(crypto.createHash('sha256').update(state).digest('hex'), 'hex');
    if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
      res.status(403).json({ error: 'Sign-in state mismatch. Please try again.' });
      return;
    }

    res.json({
      idToken: entry.idToken,
      accessToken: entry.accessToken,
      customToken: entry.customToken,
      isNewUser: entry.isNewUser,
    });
  });

  // Verified PRIME FLICK Owner Diagnostics (never trusts frontend role claims)
  router.get(
    '/admin/auth-status',
    authMiddleware,
    requirePrimeFlickOwner,
    (req: AuthenticatedRequest, res) => {
      const fbUser = req.firebaseUser!;
      const adminState = resolveAdminCredentialState();
      res.json({
        ok: true,
        ownerVerified: true,
        supabaseDatabaseRoleRequired: 'authenticated',
        tokenRoleClaim: fbUser.role ?? null,
        hasAuthenticatedRoleClaim: fbUser.role === 'authenticated',
        firebaseAdminConfigured: adminState.hasCredential,
        firebaseAdminError: adminState.hasCredential ? null : adminState.error,
      });
    }
  );

  // Verified PRIME FLICK Owner Action: inspect all existing Firebase users and assign missing role="authenticated"
  router.post(
    '/admin/firebase-claims/backfill',
    authMiddleware,
    requirePrimeFlickOwner,
    async (_req, res) => {
      const adminState = resolveAdminCredentialState();
      if (!adminState.hasCredential) {
        res.status(503).json({
          error:
            adminState.error ||
            'FIREBASE_SERVICE_ACCOUNT_JSON is not configured on the backend server.',
        });
        return;
      }

      try {
        const summary = await backfillFirebaseAuthenticatedRoleClaims(deps.adminAuth);
        res.json({ ok: true, ...summary });
      } catch (err) {
        res.status(500).json({
          error:
            err instanceof Error
              ? err.message
              : 'Failed to backfill Firebase authenticated custom claims.',
        });
      }
    }
  );

  // Exchange a verified Firebase ID token for the user's synced Supabase profile & RLS JWT
  router.post('/auth/session', authMiddleware, async (req: AuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({
        error:
          'Backend database bridge is not configured. Set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and SUPABASE_JWT_SECRET on the server.',
      });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      displayName?: unknown;
      username?: unknown;
      gender?: unknown;
      dateOfBirth?: unknown;
      country?: unknown;
      countryCode?: unknown;
      avatarUrl?: unknown;
    };

    try {
      const dobCheck = sanitizeDateOfBirth(body.dateOfBirth);
      if (!dobCheck.valid) {
        res.status(400).json({ error: dobCheck.reason || 'Invalid date of birth.' });
        return;
      }
      const countryCheck = sanitizeCountrySelection(body.countryCode, body.country);
      if (!countryCheck.valid) {
        res.status(400).json({ error: countryCheck.reason || 'Invalid country selection.' });
        return;
      }

      // 1. Lookup existing profile linked to this Firebase UID
      const { data: existingByUid, error: uidErr } = await supabaseAdmin
        .from('profiles')
        .select('*')
        .eq('firebase_uid', fbUser.uid)
        .maybeSingle();

      if (uidErr) throw uidErr;

      let profile = existingByUid;
      let linkedExisting = false;

      // 2. Non-destructive migration link: if an existing pre-migration profile shares a verified email, bind firebase_uid without altering id/chats/friends
      if (!profile && fbUser.email && fbUser.emailVerified) {
        const escapedEmail = fbUser.email.trim().toLowerCase().replace(/[\\%_]/g, (ch) => `\\${ch}`);
        const { data: existingByEmail, error: emailErr } = await supabaseAdmin
          .from('profiles')
          .select('*')
          .ilike('email', escapedEmail)
          .is('firebase_uid', null)
          .maybeSingle();

        if (emailErr) throw emailErr;

        if (existingByEmail) {
          const { data: updated, error: linkErr } = await supabaseAdmin
            .from('profiles')
            .update({
              firebase_uid: fbUser.uid,
              email: fbUser.email,
              avatar_url: existingByEmail.avatar_url || isSafeHttpsUrl(fbUser.picture),
              last_seen_at: new Date().toISOString(),
            })
            .eq('id', existingByEmail.id)
            .select('*')
            .single();

          if (linkErr) throw linkErr;
          profile = updated;
          linkedExisting = true;
        }
      }

      // 3. Create new profile row for brand-new Firebase user
      if (!profile) {
        let requestedUsername: string | null = null;
        let hasUsernameColumn = true;

        if (typeof body.username === 'string' && body.username.trim().length > 0) {
          const check = await checkUsernameAndSuggest(supabaseAdmin, body.username);
          if (!check.valid) {
            res.status(400).json({ error: check.reason || 'Invalid username format.' });
            return;
          }
          if (!check.available) {
            res.status(409).json({
              error: 'This username is already taken.',
              suggestions: check.suggestions,
            });
            return;
          }
          requestedUsername = check.normalized;
          hasUsernameColumn = check.hasUsernameColumn;
        }

        const flickId = await generateUniqueFlickId(supabaseAdmin);
        const displayName = sanitizeDisplayName(body.displayName ?? fbUser.name, fbUser.email);
        const gender = sanitizeGender(body.gender);
        const requestedAvatar =
          typeof body.avatarUrl === 'string' ? isSafeHttpsUrl(body.avatarUrl.trim()) : null;
        const avatarUrl = requestedAvatar || isSafeHttpsUrl(fbUser.picture);

        const defaultNotifPrefs: Record<string, unknown> = {
          messages: true,
          friend_requests: true,
          group_invites: true,
          mentions: true,
          system: true,
          ...(requestedUsername ? { username: requestedUsername } : {}),
          ...(dobCheck.value ? { date_of_birth: dobCheck.value } : {}),
          ...(countryCheck.code && countryCheck.name
            ? { country_code: countryCheck.code, country: countryCheck.name }
            : {}),
        };

        const insertPayload: Record<string, unknown> = {
          id: crypto.randomUUID(),
          firebase_uid: fbUser.uid,
          email: fbUser.email,
          flick_id: flickId,
          display_name: displayName,
          avatar_url: avatarUrl,
          gender,
          coins: 0,
          status: 'online',
          privacy_profile: 'public',
          show_online_status: true,
          last_seen_at: new Date().toISOString(),
          notification_prefs: defaultNotifPrefs,
          ...(requestedUsername && hasUsernameColumn ? { username: requestedUsername } : {}),
          ...(dobCheck.value ? { date_of_birth: dobCheck.value } : {}),
          ...(countryCheck.code && countryCheck.name
            ? { country_code: countryCheck.code, country: countryCheck.name }
            : {}),
        };

        let insertRes = await supabaseAdmin
          .from('profiles')
          .insert(insertPayload)
          .select('*')
          .single();

        for (let retry = 0; retry < 3 && insertRes.error; retry++) {
          let adjusted = false;
          if (isMissingUsernameColumnError(insertRes.error) && 'username' in insertPayload) {
            delete insertPayload.username;
            adjusted = true;
          }
          if (isMissingDobColumnError(insertRes.error) && 'date_of_birth' in insertPayload) {
            delete insertPayload.date_of_birth;
            adjusted = true;
          }
          if (
            isMissingCountryColumnError(insertRes.error) &&
            ('country' in insertPayload || 'country_code' in insertPayload)
          ) {
            delete insertPayload.country;
            delete insertPayload.country_code;
            adjusted = true;
          }
          if (!adjusted) break;
          insertRes = await supabaseAdmin
            .from('profiles')
            .insert(insertPayload)
            .select('*')
            .single();
        }

        if (insertRes.error) {
          // Concurrent OAuth callback race: if another request just created the profile for this firebase_uid, return it instead of failing or duplicating
          if (insertRes.error.code === '23505') {
            const { data: racedProfile } = await supabaseAdmin
              .from('profiles')
              .select('*')
              .eq('firebase_uid', fbUser.uid)
              .maybeSingle();
            if (racedProfile) {
              profile = racedProfile;
            } else if (requestedUsername) {
              const retryCheck = await checkUsernameAndSuggest(supabaseAdmin, requestedUsername);
              res.status(409).json({
                error: 'This username is already taken.',
                suggestions: retryCheck.suggestions,
              });
              return;
            } else {
              throw insertRes.error;
            }
          } else {
            throw insertRes.error;
          }
        } else {
          profile = insertRes.data;

          await supabaseAdmin.from('notifications').insert({
            user_id: profile.id,
            type: 'system',
            title: 'Welcome to FLICK CHAT',
            body: requestedUsername
              ? `Welcome @${requestedUsername}! Your account is active and ready.`
              : 'Your account is active and ready.',
          });
        }
      } else {
        // Sync last_seen_at and bring offline users online on session start
        const nextStatus = profile.status === 'offline' ? 'online' : profile.status;
        const { data: touched } = await supabaseAdmin
          .from('profiles')
          .update({
            status: nextStatus,
            email: profile.email || fbUser.email,
            last_seen_at: new Date().toISOString(),
          })
          .eq('id', profile.id)
          .select('*')
          .single();
        if (touched) profile = touched;
      }

      let customRoleClaimAssigned = false;
      let hasClaimInRecord = fbUser.role === 'authenticated';
      let claimError: string | null = null;
      const tokenHasAuthenticatedRoleClaim = fbUser.role === 'authenticated';
      const adminState = resolveAdminCredentialState();

      if (!tokenHasAuthenticatedRoleClaim) {
        if (adminState.hasCredential) {
          try {
            const claimResult = await assignAuthenticatedRoleClaim(fbUser.uid, deps.adminAuth);
            customRoleClaimAssigned = claimResult.updated;
            hasClaimInRecord = true;
          } catch (claimErr) {
            claimError =
              claimErr instanceof Error
                ? claimErr.message
                : 'Unable to assign Firebase authenticated custom claim.';
            console.warn('[AuthSession] Unable to assign Firebase authenticated custom claim:', claimError);
          }
        } else {
          claimError =
            adminState.error ||
            'Firebase Admin SDK service-account credentials are required on the server to assign role="authenticated".';
          console.warn('[AuthSession]', claimError);
        }
      }

      // Check global ban lock & mute expiry before issuing Supabase session credentials
      const moderationState = await resolveAndEnforceUserModerationState(
        supabaseAdmin,
        profile as Record<string, unknown>
      );
      if (moderationState.ban.isBanned) {
        res.status(403).json({
          error:
            moderationState.ban.reason ||
            'Your account has been suspended or banned from FLICK CHAT.',
          code: 'ACCOUNT_BANNED',
          ban: moderationState.ban,
        });
        return;
      }

      const needsTokenRefresh = !tokenHasAuthenticatedRoleClaim && hasClaimInRecord;
      const rawIdToken = req.headers.authorization!.slice(7).trim();
      const minted = await mintSupabaseJwt(profile, fbUser.uid, rawIdToken);
      if (!minted) {
        console.error('[AuthSession] 503: SUPABASE_JWT_SECRET not configured and raw ID token unavailable.');
        res.status(503).json({
          error: 'Supabase JWT configuration required on backend. Please set SUPABASE_JWT_SECRET in .env or enable Third-Party Auth.',
        });
        return;
      }

      res.json({
        profile: normalizeProfileRow(profile as Record<string, unknown>),
        moderation: moderationState,
        supabaseAccessToken: minted.token,
        expiresAt: minted.expiresAt,
        linkedExisting,
        tokenRoleClaim: fbUser.role ?? null,
        hasAuthenticatedRoleClaim: tokenHasAuthenticatedRoleClaim || hasClaimInRecord,
        customRoleClaimAssigned,
        needsTokenRefresh,
        adminCredentialConfigured: adminState.hasCredential,
        claimError,
      });
    } catch (err: any) {
      const code = err?.code || 'P0001';
      const message = err?.message || (err instanceof Error ? err.message : 'Unknown database synchronization error');
      const details = err?.details || null;
      const hint = err?.hint || null;

      console.error('[AuthSession DB Error]', {
        code,
        message,
        details,
        hint,
      });

      if (code === 'PGRST205' || message.includes('public.profiles') || message.includes('schema cache')) {
        res.status(503).json({
          error: 'Database table public.profiles not found (PGRST205). Please execute Migration 003 (/supabase/migrations/003_profiles_schema_fix.sql) in your Supabase SQL Editor.',
        });
        return;
      }

      res.status(500).json({
        error: `Database error [${code}]: ${message}${details ? ` — Details: ${details}` : ''}${hint ? ` (Hint: ${hint})` : ''}`,
      });
    }
  });

  // Verified online presence update (never trusts client-provided UID)
  router.post('/auth/presence', authMiddleware, async (req: AuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = getSupabaseAdminClient();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Supabase admin client not configured.' });
      return;
    }
    const status = (req.body as { status?: string })?.status;
    if (status !== 'online' && status !== 'away' && status !== 'dnd' && status !== 'offline') {
      res.status(400).json({ error: 'Invalid status value.' });
      return;
    }

    const { error } = await supabaseAdmin
      .from('profiles')
      .update({ status, last_seen_at: new Date().toISOString() })
      .eq('firebase_uid', fbUser.uid);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    res.json({ ok: true });
  });

  // Verified profile self-update scoped strictly to the Firebase-authenticated user's profile
  router.patch('/profile', authMiddleware, async (req: AuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Supabase admin client not configured.' });
      return;
    }

    const raw = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const updatePayload: Record<string, unknown> = {
      last_seen_at: new Date().toISOString(),
    };

    if (typeof raw.display_name === 'string') {
      const cleanName = raw.display_name.trim();
      if (cleanName.length < 2 || cleanName.length > 32) {
        res.status(400).json({ error: 'Display name must be between 2 and 32 characters.' });
        return;
      }
      updatePayload.display_name = cleanName;
    }

    if (typeof raw.bio === 'string') {
      updatePayload.bio = raw.bio.trim().slice(0, 240);
    }

    if (raw.gender === 'male' || raw.gender === 'female' || raw.gender === 'prefer_not_to_say') {
      updatePayload.gender = raw.gender;
    }

    if (
      raw.status === 'online' ||
      raw.status === 'away' ||
      raw.status === 'dnd' ||
      raw.status === 'offline'
    ) {
      updatePayload.status = raw.status;
    }

    if (
      raw.privacy_profile === 'public' ||
      raw.privacy_profile === 'friends' ||
      raw.privacy_profile === 'private'
    ) {
      updatePayload.privacy_profile = raw.privacy_profile;
    }

    if (typeof raw.show_online_status === 'boolean') {
      updatePayload.show_online_status = raw.show_online_status;
    }

    if (Array.isArray(raw.favorite_games)) {
      updatePayload.favorite_games = raw.favorite_games
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter(Boolean)
        .slice(0, 12);
    }

    if (raw.notification_prefs && typeof raw.notification_prefs === 'object') {
      const np = raw.notification_prefs as Record<string, unknown>;
      updatePayload.notification_prefs = {
        messages: typeof np.messages === 'boolean' ? np.messages : true,
        friend_requests: typeof np.friend_requests === 'boolean' ? np.friend_requests : true,
        group_invites: typeof np.group_invites === 'boolean' ? np.group_invites : true,
        mentions: typeof np.mentions === 'boolean' ? np.mentions : true,
        system: typeof np.system === 'boolean' ? np.system : true,
      };
    }

    if ('avatar_url' in raw) {
      if (raw.avatar_url === null) {
        updatePayload.avatar_url = null;
      } else if (typeof raw.avatar_url === 'string') {
        const safeAvatar = isSafeHttpsUrl(raw.avatar_url.trim());
        if (!safeAvatar) {
          res.status(400).json({ error: 'Invalid avatar URL.' });
          return;
        }
        updatePayload.avatar_url = safeAvatar;
      }
    }

    if ('banner_url' in raw) {
      if (raw.banner_url === null) {
        updatePayload.banner_url = null;
      } else if (typeof raw.banner_url === 'string') {
        const safeBanner = isSafeHttpsUrl(raw.banner_url.trim());
        if (!safeBanner) {
          res.status(400).json({ error: 'Invalid banner URL.' });
          return;
        }
        updatePayload.banner_url = safeBanner;
      }
    }

    if ('push_token' in raw) {
      updatePayload.push_token =
        typeof raw.push_token === 'string' ? raw.push_token.trim().slice(0, 512) : null;
    }

    let parsedDob: string | null | undefined;
    if ('date_of_birth' in raw) {
      const dobCheck = sanitizeDateOfBirth(raw.date_of_birth);
      if (!dobCheck.valid) {
        res.status(400).json({ error: dobCheck.reason || 'Invalid date of birth.' });
        return;
      }
      parsedDob = dobCheck.value;
      updatePayload.date_of_birth = dobCheck.value;
    }

    let parsedCountry: { code: string | null; name: string | null } | undefined;
    if ('country_code' in raw || 'countryCode' in raw || 'country' in raw) {
      const countryCheck = sanitizeCountrySelection(
        raw.country_code ?? raw.countryCode,
        raw.country
      );
      if (!countryCheck.valid) {
        res.status(400).json({ error: countryCheck.reason || 'Invalid country selection.' });
        return;
      }
      if (countryCheck.provided) {
        parsedCountry = { code: countryCheck.code, name: countryCheck.name };
        updatePayload.country_code = countryCheck.code;
        updatePayload.country = countryCheck.name;
      }
    }

    try {
      if (
        (raw.notification_prefs && typeof raw.notification_prefs === 'object') ||
        parsedDob !== undefined ||
        parsedCountry !== undefined
      ) {
        const { data: currentRow } = await supabaseAdmin
          .from('profiles')
          .select('notification_prefs')
          .eq('firebase_uid', fbUser.uid)
          .maybeSingle();
        const existingPrefs =
          currentRow?.notification_prefs && typeof currentRow.notification_prefs === 'object'
            ? (currentRow.notification_prefs as Record<string, unknown>)
            : {};
        const mergedPrefs: Record<string, unknown> = {
          ...existingPrefs,
          ...((updatePayload.notification_prefs as Record<string, unknown> | undefined) ?? {}),
        };
        if (typeof existingPrefs.username === 'string' && existingPrefs.username.trim()) {
          mergedPrefs.username = existingPrefs.username.trim();
        }
        if (existingPrefs.shop && typeof existingPrefs.shop === 'object') {
          mergedPrefs.shop = existingPrefs.shop;
        }
        if (parsedDob !== undefined) {
          if (parsedDob) {
            mergedPrefs.date_of_birth = parsedDob;
          } else {
            delete mergedPrefs.date_of_birth;
          }
        }
        if (parsedCountry !== undefined) {
          if (parsedCountry.code && parsedCountry.name) {
            mergedPrefs.country_code = parsedCountry.code;
            mergedPrefs.country = parsedCountry.name;
          } else {
            delete mergedPrefs.country_code;
            delete mergedPrefs.country;
          }
        }
        updatePayload.notification_prefs = mergedPrefs;
      }

      let updateRes = await supabaseAdmin
        .from('profiles')
        .update(updatePayload)
        .eq('firebase_uid', fbUser.uid)
        .select('*')
        .single();

      for (let retry = 0; retry < 2 && updateRes.error; retry++) {
        let adjusted = false;
        if (isMissingDobColumnError(updateRes.error) && 'date_of_birth' in updatePayload) {
          delete updatePayload.date_of_birth;
          adjusted = true;
        }
        if (
          isMissingCountryColumnError(updateRes.error) &&
          ('country' in updatePayload || 'country_code' in updatePayload)
        ) {
          delete updatePayload.country;
          delete updatePayload.country_code;
          adjusted = true;
        }
        if (!adjusted) break;
        updateRes = await supabaseAdmin
          .from('profiles')
          .update(updatePayload)
          .eq('firebase_uid', fbUser.uid)
          .select('*')
          .single();
      }

      if (updateRes.error || !updateRes.data) {
        res.status(404).json({
          error: updateRes.error?.message || 'Profile for authenticated Firebase user was not found.',
        });
        return;
      }

      res.json({ profile: normalizeProfileRow(updateRes.data as Record<string, unknown>) });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to save profile update.',
      });
    }
  });

  // Verified account deletion: removes Supabase profile (cascading user data) and Firebase Auth record
  router.delete('/auth/account', authMiddleware, async (req: AuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = getSupabaseAdminClient();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Supabase admin client not configured.' });
      return;
    }

    try {
      const { data: profile } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .eq('firebase_uid', fbUser.uid)
        .maybeSingle();

      if (profile) {
        const { error: delErr } = await supabaseAdmin
          .from('profiles')
          .delete()
          .eq('id', profile.id);
        if (delErr) throw delErr;
      }

      const { hasCredential } = ensureFirebaseAdmin();
      if (hasCredential) {
        await getAdminAuth().deleteUser(fbUser.uid).catch(() => {});
      }

      res.json({ deleted: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to delete account.',
      });
    }
  });

  // Verified username-only search against existing Supabase profiles (never creates profiles)
  router.get('/users/search', authMiddleware, async (req: AuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Supabase admin client not configured.' });
      return;
    }

    const rawQ = typeof req.query.q === 'string' ? req.query.q : '';
    const cleaned = rawQ.trim().replace(/^@+/, '').replace(/\s+/g, '').slice(0, 24);
    if (!cleaned) {
      res.json({ users: [] });
      return;
    }
    if (!/^[A-Za-z0-9_]{1,24}$/.test(cleaned)) {
      res.status(400).json({ error: 'Usernames can only contain English letters, numbers, and underscores.' });
      return;
    }

    try {
      const { data: meRow } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .eq('firebase_uid', fbUser.uid)
        .maybeSingle();

      const myId = typeof meRow?.id === 'string' ? meRow.id : null;
      const blockedIds = new Set<string>();
      const acceptedFriendIds = new Set<string>();

      if (myId) {
        const { data: relRows } = await supabaseAdmin
          .from('friendships')
          .select('requester_id, addressee_id, status')
          .or(`requester_id.eq.${myId},addressee_id.eq.${myId}`);

        for (const rel of (relRows ?? []) as Array<{
          requester_id: string;
          addressee_id: string;
          status: string;
        }>) {
          const peerId = rel.requester_id === myId ? rel.addressee_id : rel.requester_id;
          if (rel.status === 'blocked') blockedIds.add(peerId);
          if (rel.status === 'accepted') acceptedFriendIds.add(peerId);
        }
      }

      const escaped = cleaned.replace(/[\\%_]/g, (ch) => `\\${ch}`);
      const selectCols =
        'id, username, display_name, avatar_url, banner_url, bio, gender, status, favorite_games, privacy_profile, show_online_status, notification_prefs, equipped_decoration_id, equipped_profile_effect_id, last_seen_at, created_at';

      const [exactRes, partialRes] = await Promise.all([
        supabaseAdmin
          .from('profiles')
          .select(selectCols)
          .ilike('username', escaped)
          .limit(10),
        supabaseAdmin
          .from('profiles')
          .select(selectCols)
          .ilike('username', `%${escaped}%`)
          .limit(25),
      ]);

      const merged = new Map<string, Record<string, unknown>>();
      const hasUsernameCol = !exactRes.error && !partialRes.error;

      if (hasUsernameCol) {
        for (const row of (exactRes.data ?? []) as Array<Record<string, unknown>>) {
          if (typeof row.id === 'string') merged.set(row.id, row);
        }
        for (const row of (partialRes.data ?? []) as Array<Record<string, unknown>>) {
          if (typeof row.id === 'string') merged.set(row.id, row);
        }
      }

      // Also support legacy profiles where username was stored in notification_prefs.username
      if (!hasUsernameCol || merged.size === 0) {
        const legacyCols =
          'id, display_name, avatar_url, banner_url, bio, gender, status, favorite_games, privacy_profile, show_online_status, notification_prefs, last_seen_at, created_at';
        const fallbackCols: string = hasUsernameCol ? selectCols : legacyCols;
        const { data: legacyRows, error: legacyErr } = await supabaseAdmin
          .from('profiles')
          .select(fallbackCols)
          .limit(500);
        if (legacyErr) throw legacyErr;
        const lower = cleaned.toLowerCase();
        for (const row of (legacyRows ?? []) as unknown as Array<Record<string, unknown>>) {
          const norm = normalizeProfileRow(row);
          const uname = typeof norm.username === 'string' ? norm.username.toLowerCase() : '';
          if (uname && uname.includes(lower) && typeof row.id === 'string') {
            merged.set(row.id, row);
          }
        }
      }

      const lowerTerm = cleaned.toLowerCase();
      const users = Array.from(merged.values())
        .filter((row) => {
          const id = typeof row.id === 'string' ? row.id : '';
          if (!id || id === myId || blockedIds.has(id)) return false;
          if (row.privacy_profile === 'private') return false;
          const norm = normalizeProfileRow(row);
          const uname = typeof norm.username === 'string' ? norm.username.toLowerCase() : '';
          return Boolean(uname && uname.includes(lowerTerm));
        })
        .map((row) => {
          const id = String(row.id);
          return toSafePublicUser(row, acceptedFriendIds.has(id));
        })
        .sort((a, b) => {
          const aUser = String(a.username || '').toLowerCase();
          const bUser = String(b.username || '').toLowerCase();
          const aExact = aUser === lowerTerm;
          const bExact = bUser === lowerTerm;
          if (aExact !== bExact) return aExact ? -1 : 1;
          const aPrefix = aUser.startsWith(lowerTerm);
          const bPrefix = bUser.startsWith(lowerTerm);
          if (aPrefix !== bPrefix) return aPrefix ? -1 : 1;
          return aUser.localeCompare(bUser);
        });

      res.json({ users });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to search users.',
      });
    }
  });

  // Verified real-user discovery fallback (returns only existing Supabase profiles, never sample users)
  router.get('/users/discover', authMiddleware, async (req: AuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Supabase admin client not configured.' });
      return;
    }

    try {
      const { data: meRow } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .eq('firebase_uid', fbUser.uid)
        .maybeSingle();

      const myId = typeof meRow?.id === 'string' ? meRow.id : null;
      const blockedIds = new Set<string>();
      const acceptedFriendIds = new Set<string>();

      if (myId) {
        const { data: relRows } = await supabaseAdmin
          .from('friendships')
          .select('requester_id, addressee_id, status')
          .or(`requester_id.eq.${myId},addressee_id.eq.${myId}`);

        for (const rel of (relRows ?? []) as Array<{
          requester_id: string;
          addressee_id: string;
          status: string;
        }>) {
          const peerId = rel.requester_id === myId ? rel.addressee_id : rel.requester_id;
          if (rel.status === 'blocked') blockedIds.add(peerId);
          if (rel.status === 'accepted') acceptedFriendIds.add(peerId);
        }
      }

      const selectCols =
        'id, username, display_name, avatar_url, banner_url, bio, gender, status, favorite_games, privacy_profile, show_online_status, notification_prefs, equipped_decoration_id, equipped_profile_effect_id, last_seen_at, created_at';
      const legacyCols =
        'id, display_name, avatar_url, banner_url, bio, gender, status, favorite_games, privacy_profile, show_online_status, notification_prefs, last_seen_at, created_at';

      let rows: Array<Record<string, unknown>> = [];
      const primary = await supabaseAdmin
        .from('profiles')
        .select(selectCols)
        .eq('privacy_profile', 'public')
        .order('last_seen_at', { ascending: false })
        .limit(30);

      if (!primary.error) {
        rows = (primary.data ?? []) as Array<Record<string, unknown>>;
      } else if (isMissingUsernameColumnError(primary.error)) {
        const fallback = await supabaseAdmin
          .from('profiles')
          .select(legacyCols)
          .eq('privacy_profile', 'public')
          .order('last_seen_at', { ascending: false })
          .limit(30);
        if (fallback.error) throw fallback.error;
        rows = (fallback.data ?? []) as unknown as Array<Record<string, unknown>>;
      } else {
        throw primary.error;
      }

      const users = rows
        .filter((row) => {
          const id = typeof row.id === 'string' ? row.id : '';
          return Boolean(id && id !== myId && !blockedIds.has(id));
        })
        .map((row) => toSafePublicUser(row, acceptedFriendIds.has(String(row.id))));

      res.json({ users });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to discover players.',
      });
    }
  });

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  const PUBLIC_USER_SELECT_COLS =
    'id, username, display_name, avatar_url, banner_url, bio, gender, status, favorite_games, privacy_profile, show_online_status, notification_prefs, equipped_decoration_id, equipped_profile_effect_id, last_seen_at, created_at';
  const PUBLIC_USER_LEGACY_COLS =
    'id, display_name, avatar_url, banner_url, bio, gender, status, favorite_games, privacy_profile, show_online_status, notification_prefs, last_seen_at, created_at';

  async function loadSafeProfilesByIds(
    supabaseAdmin: SupabaseClient,
    ids: string[]
  ): Promise<Array<Record<string, unknown>>> {
    if (ids.length === 0) return [];
    const primary = await supabaseAdmin
      .from('profiles')
      .select(PUBLIC_USER_SELECT_COLS)
      .in('id', ids);
    if (!primary.error) {
      return (primary.data ?? []) as Array<Record<string, unknown>>;
    }
    if (isMissingUsernameColumnError(primary.error)) {
      const fallback = await supabaseAdmin
        .from('profiles')
        .select(PUBLIC_USER_LEGACY_COLS)
        .in('id', ids);
      if (fallback.error) throw fallback.error;
      return (fallback.data ?? []) as unknown as Array<Record<string, unknown>>;
    }
    throw primary.error;
  }

  // Verified friendships list with guaranteed peer profile resolution
  router.get('/friendships', authMiddleware, async (req: AuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Supabase admin client not configured.' });
      return;
    }

    try {
      const { data: meRow, error: meErr } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .eq('firebase_uid', fbUser.uid)
        .maybeSingle();
      if (meErr) throw meErr;
      if (!meRow?.id) {
        res.json({ friendships: [] });
        return;
      }

      const myId = String(meRow.id);
      const { data: rows, error: rowsErr } = await supabaseAdmin
        .from('friendships')
        .select('*')
        .or(`requester_id.eq.${myId},addressee_id.eq.${myId}`)
        .order('updated_at', { ascending: false });
      if (rowsErr) throw rowsErr;

      const list = (rows ?? []) as Array<{
        id: string;
        requester_id: string;
        addressee_id: string;
        status: string;
        created_at: string;
        updated_at: string;
      }>;

      const peerIds = Array.from(
        new Set(list.map((r) => (r.requester_id === myId ? r.addressee_id : r.requester_id)))
      );

      const profileRows = await loadSafeProfilesByIds(supabaseAdmin, peerIds);
      const rawMap = new Map<string, Record<string, unknown>>();
      for (const p of profileRows) {
        if (typeof p.id === 'string') rawMap.set(p.id, p);
      }

      const enriched = list.map((row) => {
        const peerId = row.requester_id === myId ? row.addressee_id : row.requester_id;
        const rawPeer = rawMap.get(peerId);
        return {
          ...row,
          peer: rawPeer ? toSafePublicUser(rawPeer, row.status === 'accepted') : undefined,
        };
      });

      res.json({ friendships: enriched });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load friendships.',
      });
    }
  });

  // Verified peer profile lookup for chat headers and DM participants
  router.get('/users/profile/:userId', authMiddleware, async (req: AuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Supabase admin client not configured.' });
      return;
    }

    const targetId = typeof req.params.userId === 'string' ? req.params.userId.trim() : '';
    if (!UUID_RE.test(targetId)) {
      res.status(400).json({ error: 'Valid user ID is required.' });
      return;
    }

    try {
      const { data: meRow } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .eq('firebase_uid', fbUser.uid)
        .maybeSingle();
      const myId = typeof meRow?.id === 'string' ? meRow.id : null;

      let isAcceptedFriend = false;
      let isBlocked = false;
      if (myId && myId !== targetId) {
        const { data: rel } = await supabaseAdmin
          .from('friendships')
          .select('status')
          .or(
            `and(requester_id.eq.${myId},addressee_id.eq.${targetId}),and(requester_id.eq.${targetId},addressee_id.eq.${myId})`
          )
          .maybeSingle();
        if (rel?.status === 'accepted') isAcceptedFriend = true;
        if (rel?.status === 'blocked') isBlocked = true;
      }

      if (isBlocked) {
        res.status(404).json({ error: 'User profile unavailable.' });
        return;
      }

      const rows = await loadSafeProfilesByIds(supabaseAdmin, [targetId]);
      if (rows.length === 0) {
        res.status(404).json({ error: 'User profile not found.' });
        return;
      }

      res.json({ user: toSafePublicUser(rows[0], isAcceptedFriend || myId === targetId) });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load profile.',
      });
    }
  });

  // Batch safe profile lookup for DM peers & conversation members
  router.post('/users/profiles', authMiddleware, async (req: AuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Supabase admin client not configured.' });
      return;
    }

    const rawIds = (req.body as { ids?: unknown })?.ids;
    const ids = Array.isArray(rawIds)
      ? Array.from(
          new Set(
            rawIds
              .filter((v): v is string => typeof v === 'string')
              .map((v) => v.trim())
              .filter((v) => UUID_RE.test(v))
          )
        ).slice(0, 100)
      : [];

    if (ids.length === 0) {
      res.json({ profiles: [] });
      return;
    }

    try {
      const { data: meRow } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .eq('firebase_uid', fbUser.uid)
        .maybeSingle();
      const myId = typeof meRow?.id === 'string' ? meRow.id : null;

      const blockedIds = new Set<string>();
      const acceptedFriendIds = new Set<string>();
      if (myId) {
        const { data: relRows } = await supabaseAdmin
          .from('friendships')
          .select('requester_id, addressee_id, status')
          .or(`requester_id.eq.${myId},addressee_id.eq.${myId}`);
        for (const rel of (relRows ?? []) as Array<{
          requester_id: string;
          addressee_id: string;
          status: string;
        }>) {
          const peerId = rel.requester_id === myId ? rel.addressee_id : rel.requester_id;
          if (rel.status === 'blocked') blockedIds.add(peerId);
          if (rel.status === 'accepted') acceptedFriendIds.add(peerId);
        }
      }

      const rawRows = await loadSafeProfilesByIds(supabaseAdmin, ids);
      const profiles = rawRows
        .filter((row) => typeof row.id === 'string' && !blockedIds.has(row.id))
        .map((row) =>
          toSafePublicUser(
            row,
            acceptedFriendIds.has(String(row.id)) || row.id === myId
          )
        );

      res.json({ profiles });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to resolve profiles.',
      });
    }
  });

  // Verified friend request creation (derives requester strictly from Firebase UID)
  router.post('/friendships/request', authMiddleware, async (req: AuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const targetUserId =
      typeof (req.body as { targetUserId?: unknown })?.targetUserId === 'string'
        ? (req.body as { targetUserId: string }).targetUserId.trim()
        : '';

    if (!UUID_RE.test(targetUserId)) {
      res.status(400).json({ error: 'Valid target user ID is required.' });
      return;
    }

    const supabaseAdmin = resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Supabase admin client not configured.' });
      return;
    }

    try {
      const { data: meRow, error: meErr } = await supabaseAdmin
        .from('profiles')
        .select('id, display_name')
        .eq('firebase_uid', fbUser.uid)
        .maybeSingle();
      if (meErr) throw meErr;
      if (!meRow?.id) {
        res.status(404).json({ error: 'Your player profile was not found.' });
        return;
      }
      if (meRow.id === targetUserId) {
        res.status(400).json({ error: 'You cannot send a friend request to yourself.' });
        return;
      }

      const { data: targetRow, error: targetErr } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .eq('id', targetUserId)
        .maybeSingle();
      if (targetErr) throw targetErr;
      if (!targetRow?.id) {
        res.status(404).json({ error: 'Target player account was not found.' });
        return;
      }

      const { data: existing, error: lookupErr } = await supabaseAdmin
        .from('friendships')
        .select('*')
        .or(
          `and(requester_id.eq.${meRow.id},addressee_id.eq.${targetUserId}),and(requester_id.eq.${targetUserId},addressee_id.eq.${meRow.id})`
        )
        .maybeSingle();
      if (lookupErr) throw lookupErr;

      if (existing) {
        const row = existing as { id: string; requester_id: string; addressee_id: string; status: string };
        if (row.status === 'accepted') {
          res.status(409).json({ error: 'You are already friends with this player.' });
          return;
        }
        if (row.status === 'pending') {
          res.status(409).json({
            error:
              row.addressee_id === meRow.id
                ? 'This player already sent you a friend request. Check your incoming requests.'
                : 'Friend request already sent.',
          });
          return;
        }
        if (row.status === 'blocked') {
          res.status(403).json({ error: 'Unable to send a friend request to this user.' });
          return;
        }
        if (row.status === 'declined') {
          const { error: delErr } = await supabaseAdmin
            .from('friendships')
            .delete()
            .eq('id', row.id);
          if (delErr) throw delErr;
        }
      }

      const { data: inserted, error: insertErr } = await supabaseAdmin
        .from('friendships')
        .insert({
          requester_id: meRow.id,
          addressee_id: targetUserId,
          status: 'pending',
        })
        .select('*')
        .single();
      if (insertErr) throw insertErr;

      // Ensure friend_request notification exists if DB trigger was not yet applied
      const { data: existingNotif } = await supabaseAdmin
        .from('notifications')
        .select('id')
        .eq('user_id', targetUserId)
        .eq('type', 'friend_request')
        .eq('entity_id', inserted.id)
        .maybeSingle();

      if (!existingNotif) {
        await supabaseAdmin.from('notifications').insert({
          user_id: targetUserId,
          actor_id: meRow.id,
          type: 'friend_request',
          title: 'New Friend Request',
          body: `${meRow.display_name || 'A player'} sent you a friend request on flick • Chat.`,
          entity_id: inserted.id,
        });
      }

      res.json({ friendship: inserted });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to send friend request.',
      });
    }
  });

  // Verified user block route
  router.post('/friendships/block', authMiddleware, async (req: AuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Supabase admin client not configured.' });
      return;
    }

    const targetUserId =
      typeof (req.body as { targetUserId?: unknown })?.targetUserId === 'string'
        ? (req.body as { targetUserId: string }).targetUserId.trim()
        : '';

    if (!UUID_RE.test(targetUserId)) {
      res.status(400).json({ error: 'Valid target user ID is required.' });
      return;
    }

    try {
      const { data: meRow } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .eq('firebase_uid', fbUser.uid)
        .maybeSingle();
      if (!meRow?.id) {
        res.status(404).json({ error: 'Your player profile was not found.' });
        return;
      }
      if (meRow.id === targetUserId) {
        res.status(400).json({ error: 'You cannot block yourself.' });
        return;
      }

      const { data: existing } = await supabaseAdmin
        .from('friendships')
        .select('id, requester_id, status')
        .or(
          `and(requester_id.eq.${meRow.id},addressee_id.eq.${targetUserId}),and(requester_id.eq.${targetUserId},addressee_id.eq.${meRow.id})`
        )
        .maybeSingle();

      if (existing) {
        if (existing.status === 'blocked') {
          if (existing.requester_id !== meRow.id) {
            res.status(403).json({ error: 'Blocked relationship cannot be modified.' });
            return;
          }
          res.json({ ok: true });
          return;
        }
        const { error: updErr } = await supabaseAdmin
          .from('friendships')
          .update({ requester_id: meRow.id, addressee_id: targetUserId, status: 'blocked' })
          .eq('id', existing.id);
        if (updErr) throw updErr;
      } else {
        const { error: insErr } = await supabaseAdmin
          .from('friendships')
          .insert({ requester_id: meRow.id, addressee_id: targetUserId, status: 'blocked' });
        if (insErr) throw insErr;
      }

      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to block user.',
      });
    }
  });

  // Verified friend request response (enforces addressee-only accept/decline)
  router.patch('/friendships/:friendshipId', authMiddleware, async (req: AuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Supabase admin client not configured.' });
      return;
    }

    const friendshipId = typeof req.params.friendshipId === 'string' ? req.params.friendshipId.trim() : '';
    const action = (req.body as { action?: unknown })?.action;
    if (!UUID_RE.test(friendshipId)) {
      res.status(400).json({ error: 'Valid friendship ID is required.' });
      return;
    }
    if (action !== 'accepted' && action !== 'declined' && action !== 'blocked') {
      res.status(400).json({ error: 'Invalid friendship action.' });
      return;
    }

    try {
      const { data: meRow } = await supabaseAdmin
        .from('profiles')
        .select('id, display_name')
        .eq('firebase_uid', fbUser.uid)
        .maybeSingle();
      if (!meRow?.id) {
        res.status(404).json({ error: 'Your player profile was not found.' });
        return;
      }

      const { data: existing, error: fetchErr } = await supabaseAdmin
        .from('friendships')
        .select('*')
        .eq('id', friendshipId)
        .maybeSingle();
      if (fetchErr) throw fetchErr;
      if (!existing) {
        res.status(404).json({ error: 'Friend request not found.' });
        return;
      }

      const row = existing as { id: string; requester_id: string; addressee_id: string; status: string };
      if (row.requester_id !== meRow.id && row.addressee_id !== meRow.id) {
        res.status(403).json({ error: 'You are not part of this friendship.' });
        return;
      }

      if (action === 'blocked') {
        if (row.status === 'blocked') {
          res.status(403).json({ error: 'Blocked relationship cannot be modified.' });
          return;
        }
        const otherParty = row.requester_id === meRow.id ? row.addressee_id : row.requester_id;
        const { error: blockErr } = await supabaseAdmin
          .from('friendships')
          .update({ requester_id: meRow.id, addressee_id: otherParty, status: 'blocked' })
          .eq('id', friendshipId);
        if (blockErr) throw blockErr;
        res.json({ ok: true });
        return;
      }

      if (row.status !== 'pending' || row.addressee_id !== meRow.id) {
        res.status(403).json({
          error: 'Only the recipient of a pending friend request can accept or decline it.',
        });
        return;
      }

      if (action === 'declined') {
        const { error: delErr } = await supabaseAdmin
          .from('friendships')
          .delete()
          .eq('id', friendshipId);
        if (delErr) throw delErr;
        res.json({ deleted: true });
        return;
      }

      const { data: updated, error: updErr } = await supabaseAdmin
        .from('friendships')
        .update({ status: 'accepted' })
        .eq('id', friendshipId)
        .select('*')
        .single();
      if (updErr) throw updErr;

      const { data: existingNotif } = await supabaseAdmin
        .from('notifications')
        .select('id')
        .eq('user_id', row.requester_id)
        .eq('type', 'friend_accepted')
        .eq('entity_id', friendshipId)
        .maybeSingle();

      if (!existingNotif) {
        await supabaseAdmin.from('notifications').insert({
          user_id: row.requester_id,
          actor_id: meRow.id,
          type: 'friend_accepted',
          title: meRow.display_name || 'Friend Request Accepted',
          body: 'Your friend request was accepted!',
          entity_id: friendshipId,
        });
      }

      res.json({ friendship: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to update friend request.',
      });
    }
  });

  // Verified friendship removal / unblock route
  router.delete('/friendships/:friendshipId', authMiddleware, async (req: AuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Supabase admin client not configured.' });
      return;
    }

    const friendshipId = typeof req.params.friendshipId === 'string' ? req.params.friendshipId.trim() : '';
    if (!UUID_RE.test(friendshipId)) {
      res.status(400).json({ error: 'Valid friendship ID is required.' });
      return;
    }

    try {
      const { data: meRow } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .eq('firebase_uid', fbUser.uid)
        .maybeSingle();
      if (!meRow?.id) {
        res.status(404).json({ error: 'Your player profile was not found.' });
        return;
      }

      const { data: existing, error: fetchErr } = await supabaseAdmin
        .from('friendships')
        .select('id, requester_id, addressee_id, status')
        .eq('id', friendshipId)
        .maybeSingle();
      if (fetchErr) throw fetchErr;
      if (!existing) {
        res.status(404).json({ error: 'Friendship record not found.' });
        return;
      }

      const isInvolved = existing.requester_id === meRow.id || existing.addressee_id === meRow.id;
      if (!isInvolved) {
        res.status(403).json({ error: 'You cannot modify this friendship.' });
        return;
      }
      if (existing.status === 'blocked' && existing.requester_id !== meRow.id) {
        res.status(403).json({ error: 'Only the blocker can unblock this relationship.' });
        return;
      }

      const { error: delErr } = await supabaseAdmin
        .from('friendships')
        .delete()
        .eq('id', friendshipId);
      if (delErr) throw delErr;

      res.json({ deleted: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to remove friendship.',
      });
    }
  });

  // Group/Member DM Privacy Gating & Message Requests
  async function openOrCreateDmPair(
    supabaseAdmin: NonNullable<ReturnType<typeof resolveSupabaseAdmin>>,
    userA: string,
    userB: string
  ): Promise<string> {
    const pairKey = userA < userB ? `${userA}:${userB}` : `${userB}:${userA}`;
    const { data: existing } = await supabaseAdmin
      .from('conversations')
      .select('id')
      .eq('dm_pair_key', pairKey)
      .maybeSingle();

    if (existing?.id) {
      return String(existing.id);
    }

    const { data: created, error: createErr } = await supabaseAdmin
      .from('conversations')
      .insert({
        type: 'dm',
        dm_pair_key: pairKey,
        created_by: userA,
      })
      .select('id')
      .single();

    if (createErr || !created?.id) {
      const { data: raceExisting } = await supabaseAdmin
        .from('conversations')
        .select('id')
        .eq('dm_pair_key', pairKey)
        .maybeSingle();
      if (raceExisting?.id) return String(raceExisting.id);
      throw new Error(createErr?.message || 'Unable to create direct message conversation.');
    }

    const convId = String(created.id);
    await supabaseAdmin.from('conversation_members').upsert(
      [
        { conversation_id: convId, user_id: userA, role: 'member' },
        { conversation_id: convId, user_id: userB, role: 'member' },
      ],
      { onConflict: 'conversation_id,user_id' }
    );
    return convId;
  }

  router.post('/dm/start', authMiddleware, async (req: AuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const targetUserId = typeof req.body?.targetUserId === 'string' ? req.body.targetUserId.trim() : '';
    const groupId = typeof req.body?.groupId === 'string' && UUID_RE.test(req.body.groupId.trim())
      ? req.body.groupId.trim()
      : null;
    const initialMessage = typeof req.body?.initialMessage === 'string'
      ? req.body.initialMessage.trim().slice(0, 300)
      : '';

    if (!UUID_RE.test(targetUserId)) {
      res.status(400).json({ error: 'Valid targetUserId is required.' });
      return;
    }

    try {
      const { data: meRow } = await supabaseAdmin
        .from('profiles')
        .select('id, display_name, username, avatar_url')
        .eq('firebase_uid', fbUser.uid)
        .maybeSingle();
      if (!meRow?.id) {
        res.status(404).json({ error: 'Your profile was not found.' });
        return;
      }
      if (meRow.id === targetUserId) {
        res.status(400).json({ error: 'You cannot message yourself.' });
        return;
      }

      const blocked = await isBlockedPair(supabaseAdmin, meRow.id, targetUserId);
      if (blocked) {
        res.status(403).json({ error: 'Cannot message a blocked user.' });
        return;
      }

      const pairKey = meRow.id < targetUserId ? `${meRow.id}:${targetUserId}` : `${targetUserId}:${meRow.id}`;
      const { data: existingDm } = await supabaseAdmin
        .from('conversations')
        .select('id')
        .eq('dm_pair_key', pairKey)
        .maybeSingle();

      // Always preserve existing DM threads
      if (existingDm?.id) {
        res.json({ status: 'opened', conversationId: String(existingDm.id) });
        return;
      }

      // Accepted friends can always DM directly
      const { data: friendship } = await supabaseAdmin
        .from('friendships')
        .select('id, status')
        .or(
          `and(requester_id.eq.${meRow.id},addressee_id.eq.${targetUserId}),and(requester_id.eq.${targetUserId},addressee_id.eq.${meRow.id})`
        )
        .maybeSingle();

      if (friendship?.status === 'accepted') {
        const conversationId = await openOrCreateDmPair(supabaseAdmin, meRow.id, targetUserId);
        res.json({ status: 'opened', conversationId });
        return;
      }

      // Check shared group DM privacy settings
      let allowDirectMessages = true;
      let allowMessageRequests = true;
      if (groupId) {
        const { data: group } = await supabaseAdmin
          .from('conversations')
          .select('id, name, allow_direct_messages, allow_message_requests')
          .eq('id', groupId)
          .eq('type', 'group')
          .maybeSingle();
        if (group) {
          allowDirectMessages = group.allow_direct_messages !== false;
          allowMessageRequests = group.allow_message_requests !== false;
        }
      }

      if (allowDirectMessages) {
        const conversationId = await openOrCreateDmPair(supabaseAdmin, meRow.id, targetUserId);
        res.json({ status: 'opened', conversationId });
        return;
      }

      if (!allowMessageRequests) {
        res.status(403).json({
          error: 'Direct messages from this server are disabled for non-friends.',
          code: 'DM_DISABLED',
        });
        return;
      }

      // Check if an accepted request already exists
      const { data: existingReq } = await supabaseAdmin
        .from('dm_message_requests')
        .select('*')
        .eq('sender_id', meRow.id)
        .eq('recipient_id', targetUserId)
        .maybeSingle();

      if (existingReq?.status === 'accepted') {
        const conversationId = await openOrCreateDmPair(supabaseAdmin, meRow.id, targetUserId);
        res.json({ status: 'opened', conversationId });
        return;
      }
      if (existingReq?.status === 'blocked') {
        res.status(403).json({ error: 'This user declined or blocked message requests from you.' });
        return;
      }

      const { data: savedReq, error: reqErr } = await supabaseAdmin
        .from('dm_message_requests')
        .upsert(
          {
            sender_id: meRow.id,
            recipient_id: targetUserId,
            group_id: groupId,
            initial_message: initialMessage || null,
            status: 'pending',
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'sender_id,recipient_id' }
        )
        .select('*')
        .single();

      if (reqErr) {
        const msg = String(reqErr.message ?? '').toLowerCase();
        if (msg.includes('dm_message_requests') || msg.includes('does not exist')) {
          res.status(503).json({
            error: 'Apply supabase/migrations/041_ultimate_group_system_upgrade.sql to enable Message Requests.',
          });
          return;
        }
        throw reqErr;
      }

      await supabaseAdmin.from('notifications').insert({
        user_id: targetUserId,
        actor_id: meRow.id,
        type: 'dm_request',
        title: `${meRow.display_name || 'Someone'} sent you a message request`,
        body: initialMessage || 'Accept or decline this message request in your Inbox.',
        entity_id: String(savedReq.id),
      });

      res.status(202).json({ status: 'request_sent', request: savedReq });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to start direct message.',
      });
    }
  });

  router.get('/dm/requests', authMiddleware, async (req: AuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    try {
      const { data: meRow } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .eq('firebase_uid', fbUser.uid)
        .maybeSingle();
      if (!meRow?.id) {
        res.status(404).json({ error: 'Your profile was not found.' });
        return;
      }

      const { data: rows, error } = await supabaseAdmin
        .from('dm_message_requests')
        .select('*')
        .or(`recipient_id.eq.${meRow.id},sender_id.eq.${meRow.id}`)
        .order('updated_at', { ascending: false })
        .limit(60);

      if (error) {
        const msg = String(error.message ?? '').toLowerCase();
        if (msg.includes('dm_message_requests') || msg.includes('does not exist')) {
          res.json({ incoming: [], outgoing: [] });
          return;
        }
        throw error;
      }

      const list = (rows ?? []) as Array<Record<string, any>>;
      const userIds = Array.from(new Set(list.flatMap((r) => [String(r.sender_id), String(r.recipient_id)])));
      const groupIds = Array.from(new Set(list.map((r) => r.group_id).filter(Boolean) as string[]));

      const [profRes, grpRes] = await Promise.all([
        userIds.length > 0
          ? supabaseAdmin
              .from('profiles')
              .select('id, display_name, username, avatar_url, status')
              .in('id', userIds)
          : Promise.resolve({ data: [] }),
        groupIds.length > 0
          ? supabaseAdmin.from('conversations').select('id, name, icon_url').in('id', groupIds)
          : Promise.resolve({ data: [] }),
      ]);

      const profMap = new Map(((profRes.data ?? []) as Array<Record<string, any>>).map((p) => [String(p.id), p]));
      const grpMap = new Map(((grpRes.data ?? []) as Array<Record<string, any>>).map((g) => [String(g.id), g]));

      const enriched = list.map((r): Record<string, any> => ({
        ...r,
        sender: profMap.get(String(r.sender_id)),
        recipient: profMap.get(String(r.recipient_id)),
        group: r.group_id ? grpMap.get(String(r.group_id)) : undefined,
      }));

      res.json({
        incoming: enriched.filter((r) => r.recipient_id === meRow.id),
        outgoing: enriched.filter((r) => r.sender_id === meRow.id),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load message requests.',
      });
    }
  });

  router.post('/dm/requests/:requestId/respond', authMiddleware, async (req: AuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const requestId = typeof req.params.requestId === 'string' ? req.params.requestId.trim() : '';
    const action = req.body?.action === 'accept' ? 'accepted' : req.body?.action === 'block' ? 'blocked' : req.body?.action === 'decline' ? 'declined' : null;
    if (!UUID_RE.test(requestId) || !action) {
      res.status(400).json({ error: 'Valid requestId and action (accept, decline, or block) are required.' });
      return;
    }

    try {
      const { data: meRow } = await supabaseAdmin
        .from('profiles')
        .select('id, display_name')
        .eq('firebase_uid', fbUser.uid)
        .maybeSingle();
      if (!meRow?.id) {
        res.status(404).json({ error: 'Your profile was not found.' });
        return;
      }

      const { data: reqRow } = await supabaseAdmin
        .from('dm_message_requests')
        .select('*')
        .eq('id', requestId)
        .maybeSingle();
      if (!reqRow) {
        res.status(404).json({ error: 'Message request not found.' });
        return;
      }
      if (reqRow.recipient_id !== meRow.id) {
        res.status(403).json({ error: 'Only the recipient can respond to this message request.' });
        return;
      }

      const { data: updated, error: updErr } = await supabaseAdmin
        .from('dm_message_requests')
        .update({ status: action, updated_at: new Date().toISOString() })
        .eq('id', requestId)
        .select('*')
        .single();
      if (updErr) throw updErr;

      let conversationId: string | null = null;
      if (action === 'accepted') {
        conversationId = await openOrCreateDmPair(supabaseAdmin, meRow.id, String(reqRow.sender_id));
      } else if (action === 'blocked') {
        await supabaseAdmin.from('friendships').upsert(
          {
            requester_id: meRow.id,
            addressee_id: String(reqRow.sender_id),
            status: 'blocked',
          },
          { onConflict: 'requester_id,addressee_id' }
        );
      }

      res.json({ status: action, request: updated, conversationId });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to respond to message request.',
      });
    }
  });

  router.use(
    '/shop',
    createShopRouter({
      authMiddleware,
      resolveSupabaseAdmin,
    })
  );

  // Verified DM notification & push dispatch (never notifies unpersisted, self, muted, or blocked messages)
  router.post('/notifications/dm', authMiddleware, async (req: AuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const messageId = typeof req.body?.messageId === 'string' ? req.body.messageId.trim() : '';
    const conversationId =
      typeof req.body?.conversationId === 'string' ? req.body.conversationId.trim() : '';
    if (!UUID_RE.test(messageId) || !UUID_RE.test(conversationId)) {
      res.status(400).json({ error: 'Valid messageId and conversationId are required.' });
      return;
    }

    try {
      const { data: sender } = await supabaseAdmin
        .from('profiles')
        .select('id, display_name, username, avatar_url')
        .eq('firebase_uid', fbUser.uid)
        .maybeSingle();

      if (!sender?.id) {
        res.status(401).json({ error: 'Authenticated profile not found.' });
        return;
      }

      // Verify message actually exists and was persisted by the authenticated sender
      const { data: msg } = await supabaseAdmin
        .from('messages')
        .select('id, conversation_id, sender_id, content, message_type, deleted_at, created_at')
        .eq('id', messageId)
        .eq('conversation_id', conversationId)
        .eq('sender_id', sender.id)
        .is('deleted_at', null)
        .maybeSingle();

      if (!msg || msg.message_type === 'system') {
        res.status(404).json({ error: 'Persisted message not found.' });
        return;
      }

      const { data: conv } = await supabaseAdmin
        .from('conversations')
        .select('id, type, name')
        .eq('id', conversationId)
        .maybeSingle();

      if (!conv || (conv.type !== 'dm' && conv.type !== 'group')) {
        res.json({ sent: false, reason: 'unsupported_conversation' });
        return;
      }

      const isGroup = conv.type === 'group';
      const { data: members } = await supabaseAdmin
        .from('conversation_members')
        .select('user_id, muted, notify_level')
        .eq('conversation_id', conversationId)
        .neq('user_id', sender.id);

      const recipients = (members ?? []) as Array<{
        user_id: string;
        muted?: boolean;
        notify_level?: string;
      }>;

      if (recipients.length === 0) {
        res.json({ sent: false, reason: 'no_recipient' });
        return;
      }

      const previewText = formatMessagePushPreview({
        messageType: msg.message_type,
        content: msg.content,
      });

      const results = [];
      for (const rec of recipients) {
        if (!rec.user_id || rec.user_id === sender.id) continue;
        if (rec.muted || rec.notify_level === 'mute' || rec.notify_level === 'nothing') {
          results.push({ userId: rec.user_id, sent: false, reason: 'conversation_muted' });
          continue;
        }
        const blocked = await isBlockedPair(supabaseAdmin, sender.id, rec.user_id);
        if (blocked) {
          results.push({ userId: rec.user_id, sent: false, reason: 'blocked' });
          continue;
        }

        const pushTitle = isGroup
          ? `${sender.display_name || 'Member'} · ${conv.name || 'Group'}`
          : sender.display_name || 'New Message';

        const push = await sendPushToUser(
          supabaseAdmin,
          {
            recipientId: rec.user_id,
            actorId: sender.id,
            category: isGroup ? 'group_message' : 'dm_message',
            title: pushTitle,
            body: previewText,
            channelId: 'flick_messages',
            tag: `${isGroup ? 'grp' : 'dm'}:${conversationId}`,
            idempotencyKey: `msg:${msg.id}:${rec.user_id}`,
            data: {
              type: isGroup ? 'group_message' : 'dm_message',
              conversationId,
              groupId: isGroup ? conversationId : '',
              messageId: String(msg.id),
              senderId: sender.id,
              senderName: sender.display_name || 'Friend',
              senderAvatarUrl: sender.avatar_url || '',
              idempotencyKey: `msg:${msg.id}:${rec.user_id}`,
            },
          },
          { hasFirebaseAdminCredential: adminCredentialLoaded }
        );
        results.push({ userId: rec.user_id, ...push });
      }

      res.json({ ok: true, results });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to dispatch message notification.',
      });
    }
  });

  // Multi-device FCM token registration & cleanup
  router.post('/notifications/tokens', authMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const supabaseAdmin = resolveSupabaseAdmin();
      if (!supabaseAdmin || !req.firebaseUser) {
        res.status(503).json({ error: 'Database service unavailable.' });
        return;
      }
      const fcmToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
      const platform = req.body?.platform === 'web' || req.body?.platform === 'ios' ? req.body.platform : 'android';
      const deviceLabel = typeof req.body?.deviceLabel === 'string' ? req.body.deviceLabel.trim().slice(0, 80) : null;
      if (!fcmToken || fcmToken.length < 16 || fcmToken.length > 512) {
        res.status(400).json({ error: 'Valid FCM token is required.' });
        return;
      }
      const { data: me } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .eq('firebase_uid', req.firebaseUser.uid)
        .maybeSingle();
      if (!me) {
        res.status(404).json({ error: 'Profile not found.' });
        return;
      }
      const nowIso = new Date().toISOString();
      await supabaseAdmin.from('profiles').update({ push_token: fcmToken, updated_at: nowIso }).eq('id', me.id);
      await supabaseAdmin
        .from('user_fcm_tokens')
        .upsert(
          {
            user_id: me.id,
            fcm_token: fcmToken,
            platform,
            device_label: deviceLabel,
            is_active: true,
            last_seen_at: nowIso,
            updated_at: nowIso,
          },
          { onConflict: 'user_id,fcm_token' }
        )
        .then(() => undefined, () => undefined);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to register FCM token.' });
    }
  });

  router.delete('/notifications/tokens', authMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const supabaseAdmin = resolveSupabaseAdmin();
      if (!supabaseAdmin || !req.firebaseUser) {
        res.status(503).json({ error: 'Database service unavailable.' });
        return;
      }
      const fcmToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
      const { data: me } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .eq('firebase_uid', req.firebaseUser.uid)
        .maybeSingle();
      if (!me) {
        res.json({ ok: true });
        return;
      }
      if (fcmToken) {
        await supabaseAdmin
          .from('user_fcm_tokens')
          .update({ is_active: false, updated_at: new Date().toISOString() })
          .eq('user_id', me.id)
          .eq('fcm_token', fcmToken)
          .then(() => undefined, () => undefined);
        await supabaseAdmin
          .from('profiles')
          .update({ push_token: null })
          .eq('id', me.id)
          .eq('push_token', fcmToken)
          .then(() => undefined, () => undefined);
      }
      res.json({ ok: true });
    } catch {
      res.json({ ok: true });
    }
  });

  // Verified, user-scoped notifications CRUD (keeps public.notifications revoked from anon)
  router.get('/notifications', authMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const supabaseAdmin = resolveSupabaseAdmin();
      if (!supabaseAdmin || !req.firebaseUser) {
        res.status(503).json({ error: 'Database service unavailable.' });
        return;
      }
      const { data: profile, error: profErr } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .eq('firebase_uid', req.firebaseUser.uid)
        .maybeSingle();
      if (profErr || !profile) {
        res.status(404).json({ error: 'Authenticated profile not found.' });
        return;
      }

      const { data, error } = await supabaseAdmin
        .from('notifications')
        .select('*')
        .eq('user_id', profile.id)
        .order('created_at', { ascending: false })
        .limit(60);
      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }

      const rows = (data ?? []) as Array<Record<string, any>>;
      const actorIds = Array.from(
        new Set(rows.map((r) => (typeof r.actor_id === 'string' ? r.actor_id : '')).filter(Boolean))
      );
      const actorMap = new Map<string, Record<string, any>>();
      if (actorIds.length > 0) {
        const { data: actors } = await supabaseAdmin
          .from('profiles')
          .select('id, flick_id, username, display_name, avatar_url, banner_url, bio, status, show_online_status, last_seen_at, created_at')
          .in('id', actorIds);
        for (const a of actors ?? []) {
          actorMap.set(String((a as Record<string, any>).id), a as Record<string, any>);
        }
      }

      res.json({
        notifications: rows.map((r) => ({
          ...r,
          actor: r.actor_id ? actorMap.get(String(r.actor_id)) : undefined,
        })),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load notifications.',
      });
    }
  });

  router.patch('/notifications/:id/read', authMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const supabaseAdmin = resolveSupabaseAdmin();
      if (!supabaseAdmin || !req.firebaseUser) {
        res.status(503).json({ error: 'Database service unavailable.' });
        return;
      }
      const notificationId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
      if (!notificationId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(notificationId)) {
        res.status(400).json({ error: 'Valid notification ID is required.' });
        return;
      }
      const { data: profile } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .eq('firebase_uid', req.firebaseUser.uid)
        .maybeSingle();
      if (!profile) {
        res.status(404).json({ error: 'Authenticated profile not found.' });
        return;
      }
      const { error } = await supabaseAdmin
        .from('notifications')
        .update({ is_read: true })
        .eq('id', notificationId)
        .eq('user_id', profile.id);
      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to update notification.',
      });
    }
  });

  router.post('/notifications/read-all', authMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const supabaseAdmin = resolveSupabaseAdmin();
      if (!supabaseAdmin || !req.firebaseUser) {
        res.status(503).json({ error: 'Database service unavailable.' });
        return;
      }
      const { data: profile } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .eq('firebase_uid', req.firebaseUser.uid)
        .maybeSingle();
      if (!profile) {
        res.status(404).json({ error: 'Authenticated profile not found.' });
        return;
      }
      const { error } = await supabaseAdmin
        .from('notifications')
        .update({ is_read: true })
        .eq('user_id', profile.id);
      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to mark notifications read.',
      });
    }
  });

  router.delete('/notifications', authMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const supabaseAdmin = resolveSupabaseAdmin();
      if (!supabaseAdmin || !req.firebaseUser) {
        res.status(503).json({ error: 'Database service unavailable.' });
        return;
      }
      const { data: profile } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .eq('firebase_uid', req.firebaseUser.uid)
        .maybeSingle();
      if (!profile) {
        res.status(404).json({ error: 'Authenticated profile not found.' });
        return;
      }
      const { error } = await supabaseAdmin
        .from('notifications')
        .delete()
        .eq('user_id', profile.id);
      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to clear notifications.',
      });
    }
  });

  // Friend request event push dispatcher (sent, accepted, rejected, cancelled)
  router.post('/notifications/friend-request', authMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const supabaseAdmin = resolveSupabaseAdmin();
      if (!supabaseAdmin || !req.firebaseUser) {
        res.status(503).json({ error: 'Database service unavailable.' });
        return;
      }
      const recipientId = typeof req.body?.recipientId === 'string' ? req.body.recipientId.trim() : '';
      const event = typeof req.body?.event === 'string' ? req.body.event.trim().toLowerCase() : 'sent';
      if (!recipientId || !['sent', 'accepted', 'rejected', 'cancelled'].includes(event)) {
        res.status(400).json({ error: 'Valid recipientId and event are required.' });
        return;
      }
      const { data: actor } = await supabaseAdmin
        .from('profiles')
        .select('id, display_name, username')
        .eq('firebase_uid', req.firebaseUser.uid)
        .maybeSingle();
      if (!actor) {
        res.status(404).json({ error: 'Profile not found.' });
        return;
      }
      const actorName = actor.display_name || actor.username || 'Someone';
      const titleMap: Record<string, string> = {
        sent: 'New Friend Request',
        accepted: 'Friend Request Accepted',
        rejected: 'Friend Request Update',
        cancelled: 'Friend Request Cancelled',
      };
      const bodyMap: Record<string, string> = {
        sent: `${actorName} sent you a friend request.`,
        accepted: `${actorName} accepted your friend request.`,
        rejected: `${actorName} declined your friend request.`,
        cancelled: `${actorName} cancelled their friend request.`,
      };
      const typeMap: Record<string, string> = {
        sent: 'friend_request',
        accepted: 'friend_request_accepted',
        rejected: 'friend_request_rejected',
        cancelled: 'friend_request_cancelled',
      };
      const push = await sendPushToUser(
        supabaseAdmin,
        {
          recipientId,
          actorId: actor.id,
          category: 'friend_request',
          title: titleMap[event],
          body: bodyMap[event],
          channelId: 'flick_invites',
          tag: `friend:${event}:${actor.id}`,
          idempotencyKey: `fr:${event}:${actor.id}:${recipientId}:${Math.floor(Date.now() / 15_000)}`,
          data: {
            type: typeMap[event],
            actorId: actor.id,
          },
        },
        { hasFirebaseAdminCredential: adminCredentialLoaded }
      );
      res.json({ ok: true, push });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to send friend request push.' });
    }
  });

  // Public published announcements only (drafts are NEVER exposed here)
  router.get('/announcements/active', async (_req: Request, res: Response) => {
    try {
      const supabaseAdmin = resolveSupabaseAdmin();
      if (!supabaseAdmin) {
        res.json({ announcements: [] });
        return;
      }
      const { data, error } = await supabaseAdmin
        .from('app_announcements')
        .select('id, title, body, description, version, download_url, category, status, published_at, created_at')
        .eq('is_active', true)
        .order('published_at', { ascending: false, nullsFirst: false })
        .limit(10);
      if (error) {
        res.json({ announcements: [] });
        return;
      }
      const publishedOnly = (data ?? []).filter((a: any) => !a.status || a.status === 'published');
      res.json({ announcements: publishedOnly });
    } catch {
      res.json({ announcements: [] });
    }
  });

  router.get('/announcements/:id', async (req: Request, res: Response) => {
    try {
      const supabaseAdmin = resolveSupabaseAdmin();
      if (!supabaseAdmin) {
        res.status(404).json({ error: 'Announcement not found.' });
        return;
      }
      const id = String(req.params.id || '').trim();
      const { data, error } = await supabaseAdmin
        .from('app_announcements')
        .select('id, title, body, description, version, download_url, category, status, published_at, created_at')
        .eq('id', id)
        .eq('is_active', true)
        .maybeSingle();
      if (error || !data || (data.status && data.status !== 'published')) {
        res.status(404).json({ error: 'Published announcement not found.' });
        return;
      }
      res.json({ announcement: data });
    } catch {
      res.status(404).json({ error: 'Published announcement not found.' });
    }
  });

  router.use(
    '/calls',
    createCallsRouter({
      authMiddleware,
      resolveSupabaseAdmin,
      hasFirebaseAdminCredential: () => adminCredentialLoaded,
    })
  );

  router.use(
    '/groups',
    createGroupsRouter({
      authMiddleware,
      resolveSupabaseAdmin,
      isVerifiedPlatformAdmin: isVerifiedPrimeFlickOwner,
      optionalAuthUser: async (req) => {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
        try {
          return await verifier(authHeader.slice(7).trim());
        } catch {
          return null;
        }
      },
      hasFirebaseAdminCredential: () => adminCredentialLoaded,
    })
  );

  router.use(
    '/shards',
    createShardsRouter({
      authMiddleware,
      resolveSupabaseAdmin,
    })
  );

  router.use(
    '/media',
    createMediaRouter({
      authMiddleware,
      resolveSupabaseAdmin,
    })
  );

  router.use(
    '/settings',
    createSettingsRouter({
      authMiddleware,
      resolveSupabaseAdmin,
      hasFirebaseAdminCredential: () => adminCredentialLoaded,
    })
  );

  router.use(
    '/coins',
    createCoinsRouter({
      authMiddleware,
      resolveSupabaseAdmin,
    })
  );

  router.use(
    '/owner',
    createOwnerRouter({
      authMiddleware,
      resolveSupabaseAdmin,
      hasFirebaseAdminCredential: () => adminCredentialLoaded,
      isVerifiedOwner: isVerifiedPrimeFlickOwner,
    })
  );

  router.use('/app', createAppInfoRouter());

  router.use(
    '/',
    createContentAndBadgesRouter({
      authMiddleware,
      resolveSupabaseAdmin,
    })
  );

  router.use(
    '/gemini',
    createGeminiRouter({
      authMiddleware,
    })
  );

  router.use(
    '/polls',
    createPollsRouter({
      authMiddleware,
      resolveSupabaseAdmin,
      isVerifiedPlatformAdmin: isVerifiedPrimeFlickOwner,
      hasFirebaseAdminCredential: () => adminCredentialLoaded,
    })
  );

  router.use(
    '/festival',
    createFestivalRouter({
      authMiddleware,
      resolveSupabaseAdmin,
      isVerifiedPlatformAdmin: isVerifiedPrimeFlickOwner,
    })
  );

  router.use(
    '/official-board',
    createOfficialBoardPublicRouter({
      resolveSupabaseAdmin,
      authMiddleware,
    })
  );

  router.get('/app-status', async (_req: Request, res: Response) => {
    try {
      const supabaseAdmin = resolveSupabaseAdmin();
      if (!supabaseAdmin) {
        res.json({
          maintenance_mode: false,
          announcement_enabled: false,
          announcement_banner: '',
          group_creation_enabled: true,
          registration_enabled: true,
        });
        return;
      }
      const [{ data }, ownerSettingsLoaded] = await Promise.all([
        supabaseAdmin
          .from('app_config')
          .select('maintenance_mode, maintenance_message, announcement_enabled, announcement_banner, group_creation_enabled, registration_enabled, feature_flags')
          .eq('id', 'global')
          .maybeSingle(),
        loadPlatformOwnerSettings(supabaseAdmin),
      ]);
      const baseConfig = data ?? {
        maintenance_mode: false,
        announcement_enabled: false,
        announcement_banner: '',
        group_creation_enabled: true,
        registration_enabled: true,
      };
      res.json({
        ...baseConfig,
        ownerSettings: {
          uploadLimits: ownerSettingsLoaded.settings.uploadLimits,
          staffBadgeEnabled: ownerSettingsLoaded.settings.staff.staffBadgeEnabled,
          staffBadgeLabel: ownerSettingsLoaded.settings.staff.staffBadgeLabel,
          chat: ownerSettingsLoaded.settings.chat,
          media: ownerSettingsLoaded.settings.media,
          friendRequests: ownerSettingsLoaded.settings.friendRequests,
          performance: ownerSettingsLoaded.settings.performance,
          maintenance: ownerSettingsLoaded.settings.maintenance,
        },
      });
    } catch {
      res.json({
        maintenance_mode: false,
        announcement_enabled: false,
        announcement_banner: '',
        group_creation_enabled: true,
        registration_enabled: true,
      });
    }
  });

  router.use((_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  router.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const e = err as { type?: string; status?: number; statusCode?: number };
    const status = e?.status ?? e?.statusCode;
    if (e?.type === 'entity.too.large' || status === 413) {
      res.status(413).json({
        error: 'Request payload is too large. Please upload a smaller file or image.',
        code: 'PAYLOAD_TOO_LARGE',
      });
      return;
    }
    if (err instanceof SyntaxError && status === 400) {
      res.status(400).json({
        error: 'Invalid JSON payload.',
        code: 'INVALID_JSON',
      });
      return;
    }
    next(err);
  });

  return router;
}

export { requireFirebaseAuth };

async function runStartupLiveAuthVerification(): Promise<void> {
  const status: LiveAuthVerificationStatus = {
    ranAt: new Date().toISOString(),
    backfill: null,
    backfillError: null,
    existingUserPreservedCustomClaims: null,
    refreshedTokenHasRoleAuthenticated: null,
    supabaseAuthenticatedUidSucceeded: null,
    supabaseAuthRoleAuthenticated: null,
    anonGetMyFirebaseUidBlocked42501: null,
    primeOwnerIsolationVerified: true,
    error: null,
  };

  try {
    const backfill = await backfillFirebaseAuthenticatedRoleClaims();
    status.backfill = backfill;
    if (backfill.failed > 0) {
      console.warn(
        `[FLICK Auth] Startup Firebase role="authenticated" sync completed with failures (scanned=${backfill.scanned}, updated=${backfill.updated}, compliant=${backfill.alreadyCompliant}, failed=${backfill.failed}).`
      );
    } else if (backfill.updated > 0) {
      console.info(
        `[FLICK Auth] Startup Firebase role="authenticated" sync updated ${backfill.updated} account(s) (scanned=${backfill.scanned}, compliant=${backfill.alreadyCompliant}).`
      );
    } else {
      console.info(
        `[FLICK Auth] Startup Firebase role="authenticated" verified (${backfill.alreadyCompliant}/${backfill.scanned} compliant).`
      );
    }

    const adminAuth = getAdminAuth();
    const list = await adminAuth.listUsers(10);
    const allHaveAuthenticatedRole =
      list.users.length > 0 &&
      list.users.every((u) => u.customClaims?.role === 'authenticated');
    status.existingUserPreservedCustomClaims = list.users.length > 0 ? allHaveAuthenticatedRole : null;

    const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
    const supabaseAnonKey = (
      process.env.VITE_SUPABASE_ANON_KEY ||
      process.env.SUPABASE_ANON_KEY ||
      process.env.SUPABASE_PUBLISHABLE_KEY ||
      ''
    ).trim();

    if (supabaseUrl && supabaseAnonKey) {
      const anonClient = createClient(supabaseUrl, supabaseAnonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const anonRes = await anonClient.rpc('get_my_firebase_uid');
      status.anonGetMyFirebaseUidBlocked42501 = anonRes.error?.code === '42501';

      const targetUser = list.users.find((u) => !u.disabled) ?? list.users[0];
      if (targetUser) {
        let firebaseApiKey = (process.env.VITE_FIREBASE_API_KEY || '').trim();
        if (!firebaseApiKey) {
          try {
            const cfgRaw = fs.readFileSync(path.join(ROOT_DIR, 'firebase-applet-config.json'), 'utf8');
            const cfg = JSON.parse(cfgRaw) as { apiKey?: string };
            firebaseApiKey = (cfg.apiKey || '').trim();
          } catch {
            // Ignore missing config file
          }
        }

        if (firebaseApiKey) {
          const customToken = await adminAuth.createCustomToken(targetUser.uid);
          const signInRes = await fetch(
            `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${encodeURIComponent(firebaseApiKey)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ token: customToken, returnSecureToken: true }),
            }
          );
          const signInData = (await signInRes.json().catch(() => ({}))) as {
            idToken?: string;
            refreshToken?: string;
            error?: { message?: string };
          };

          let liveIdToken = signInData.idToken;
          if (signInData.refreshToken) {
            const refreshRes = await fetch(
              `https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(firebaseApiKey)}`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(signInData.refreshToken)}`,
              }
            );
            const refreshData = (await refreshRes.json().catch(() => ({}))) as {
              id_token?: string;
            };
            if (refreshData.id_token) {
              liveIdToken = refreshData.id_token;
            }
          }

          if (liveIdToken) {
            const decoded = await verifyFirebaseIdToken(liveIdToken);
            status.refreshedTokenHasRoleAuthenticated = decoded.role === 'authenticated';

            const authClient = createClient(supabaseUrl, supabaseAnonKey, {
              accessToken: async () => liveIdToken!,
              auth: { persistSession: false, autoRefreshToken: false },
            });
            const uidRpc = await authClient.rpc('get_my_firebase_uid');
            status.supabaseAuthenticatedUidSucceeded =
              !uidRpc.error && typeof uidRpc.data === 'string' && uidRpc.data === targetUser.uid;
            status.supabaseAuthRoleAuthenticated = Boolean(
              status.supabaseAuthenticatedUidSucceeded && status.anonGetMyFirebaseUidBlocked42501
            );
            if (uidRpc.error) {
              status.error = `${uidRpc.error.code ?? 'RPC'}: ${uidRpc.error.message}`;
            }
          } else {
            status.error = signInData.error?.message || 'Unable to obtain live Firebase ID token.';
          }
        }
      }
    }
  } catch (err) {
    status.backfillError = err instanceof Error ? err.message : 'Startup auth verification failed.';
    status.error = status.backfillError;
    console.warn('[FLICK Auth] Startup verification warning:', status.backfillError);
  } finally {
    liveAuthVerification = status;
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  const firebaseProjectId =
    process.env.VITE_FIREBASE_PROJECT_ID?.trim() ||
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    loadDefaultFirebaseProjectId();
  const firebaseAuthUpstreamOrigin = `https://${firebaseProjectId}.firebaseapp.com`;

  // Official same-origin reverse proxy for Firebase Auth helpers (/__/auth/* and /__/firebase/*)
  // Enables first-party storage/cookies for signInWithRedirect on custom domains once the
  // custom domain handler URI is registered in Google Cloud Console OAuth settings.
  app.use(
    ['/__/auth', '/__/firebase'],
    express.raw({ type: '*/*', limit: '2mb' }),
    async (req: Request, res: Response) => {
      const method = req.method.toUpperCase();
      if (method !== 'GET' && method !== 'HEAD' && method !== 'POST' && method !== 'OPTIONS') {
        res.status(405).json({ error: 'Method not allowed.' });
        return;
      }
      const rawUrl = req.originalUrl || req.url || '';
      const qIndex = rawUrl.indexOf('?');
      const pathname = qIndex >= 0 ? rawUrl.slice(0, qIndex) : rawUrl;
      let decodedPath = pathname;
      try {
        decodedPath = decodeURIComponent(pathname);
      } catch {
        res.status(400).send('Invalid path encoding.');
        return;
      }
      if (
        (!decodedPath.startsWith('/__/auth/') &&
          decodedPath !== '/__/auth' &&
          !decodedPath.startsWith('/__/firebase/') &&
          decodedPath !== '/__/firebase') ||
        decodedPath.includes('..') ||
        decodedPath.includes('\\')
      ) {
        res.status(400).send('Invalid auth helper path.');
        return;
      }

      const targetUrl = new URL(rawUrl, firebaseAuthUpstreamOrigin);
      if (targetUrl.origin !== firebaseAuthUpstreamOrigin) {
        res.status(400).send('Invalid proxy target.');
        return;
      }

      const forwardHeaders = new Headers();
      const allowedReqHeaders = [
        'accept',
        'accept-language',
        'content-type',
        'cookie',
        'origin',
        'referer',
        'user-agent',
        'x-requested-with',
      ];
      for (const h of allowedReqHeaders) {
        const val = req.headers[h];
        if (typeof val === 'string' && val) {
          forwardHeaders.set(h, val);
        } else if (Array.isArray(val) && val.length > 0) {
          forwardHeaders.set(h, val.join(', '));
        }
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12_000);
      try {
        const hasBody = method !== 'GET' && method !== 'HEAD' && Buffer.isBuffer(req.body) && req.body.length > 0;
        const upstream = await fetch(targetUrl.toString(), {
          method,
          headers: forwardHeaders,
          body: hasBody ? req.body : undefined,
          redirect: 'manual',
          signal: controller.signal,
        });

        res.status(upstream.status);
        const hopByHop = new Set([
          'connection',
          'keep-alive',
          'transfer-encoding',
          'content-encoding',
          'content-length',
          'proxy-authenticate',
          'proxy-authorization',
          'te',
          'trailer',
          'upgrade',
          'set-cookie',
        ]);
        upstream.headers.forEach((val, key) => {
          if (!hopByHop.has(key.toLowerCase())) {
            res.setHeader(key, val);
          }
        });
        const setCookies =
          typeof (upstream.headers as { getSetCookie?: () => string[] }).getSetCookie === 'function'
            ? (upstream.headers as { getSetCookie: () => string[] }).getSetCookie()
            : [];
        if (setCookies.length > 0) {
          res.setHeader('Set-Cookie', setCookies);
        }

        if (method === 'HEAD') {
          res.end();
          return;
        }
        const buf = Buffer.from(await upstream.arrayBuffer());
        res.send(buf);
      } catch (err) {
        console.warn(
          '[FLICK Auth] Firebase auth helper proxy failed:',
          pathname,
          err instanceof Error ? err.message : 'unknown'
        );
        res.status(502).send('Authentication helper temporarily unavailable.');
      } finally {
        clearTimeout(timeout);
      }
    }
  );

  app.use('/api', createApiRouter());

  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const e = err as { type?: string; status?: number; statusCode?: number };
    const status = e?.status ?? e?.statusCode;
    if (e?.type === 'entity.too.large' || status === 413) {
      res.status(413).json({
        error: 'Request payload is too large. Please upload a smaller file or image.',
        code: 'PAYLOAD_TOO_LARGE',
      });
      return;
    }
    next(err);
  });

  const publicAssetsDir = path.join(ROOT_DIR, 'public', 'assets');
  if (fs.existsSync(publicAssetsDir)) {
    app.use(
      '/assets',
      express.static(publicAssetsDir, {
        maxAge: '30d',
        immutable: true,
        setHeaders: (res) => {
          res.setHeader('Cache-Control', 'public, max-age=2592000, stale-while-revalidate=86400');
        },
      })
    );
  }

  const port = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(ROOT_DIR, 'dist');
    const setNoCacheHtmlHeaders = (res: Response) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    };
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            setNoCacheHtmlHeaders(res);
          } else if (
            filePath.includes(`${path.sep}assets${path.sep}`) ||
            filePath.includes(`${path.sep}decorations${path.sep}`)
          ) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      setNoCacheHtmlHeaders(res);
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`FLICK CHAT server listening on http://0.0.0.0:${port}`);
    const adminState = ensureFirebaseAdmin();
    if (adminState.hasCredential) {
      void runStartupLiveAuthVerification();
    } else {
      console.warn('[FLICK Auth] Firebase Admin credential unavailable:', adminState.error);
    }
  });
}

const isEntrypoint =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  void startServer();
}
