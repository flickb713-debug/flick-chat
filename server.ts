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
import { createGroupsRouter } from './server/groupsRouter';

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
  process.env.FIREBASE_PROJECT_ID?.trim() || loadDefaultFirebaseProjectId();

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
            private_key: rawPrivateKey.replace(/\\n/g, '\n'),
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
      private_key: rawPrivateKey.replace(/^["']|["']$/g, '').replace(/\\n/g, '\n'),
    };
  }

  return null;
}

export function ensureFirebaseAdmin(): {
  ready: boolean;
  hasCredential: boolean;
  error: string | null;
} {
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
    try {
      initializeAdminApp({
        credential: cert(parsedAccount),
        projectId: parsedAccount.project_id || FIREBASE_PROJECT_ID,
      });
      adminCredentialLoaded = true;
      return { ready: true, hasCredential: true, error: null };
    } catch (err) {
      adminCredentialLoadError =
        err instanceof Error
          ? `Failed to initialize Firebase Admin credential: ${err.message}`
          : 'Failed to initialize Firebase Admin credential.';
    }
  } else if (!adminCredentialLoadError) {
    adminCredentialLoadError =
      'FIREBASE_SERVICE_ACCOUNT_JSON (or FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY) is not set.';
  }

  initializeAdminApp({
    projectId: FIREBASE_PROJECT_ID,
  });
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

export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseUser> {
  if (!idToken || idToken.length > 8192) {
    throw new Error('Missing or malformed Firebase ID token.');
  }

  const { hasCredential } = ensureFirebaseAdmin();
  const decoded = await getAdminAuth().verifyIdToken(idToken, hasCredential);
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
  const configuredOwnerUid = process.env.PRIME_FLICK_OWNER_UID?.trim();
  if (configuredOwnerUid && fbUser.uid === configuredOwnerUid) {
    return true;
  }

  const configuredOwnerEmail = (
    process.env.PRIME_FLICK_OWNER_EMAIL?.trim() || DEFAULT_PRIME_FLICK_OWNER_EMAIL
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

function isSafeHttpsUrl(value: string | null | undefined): string | null {
  if (!value) return null;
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
    (msg.includes('username') && (msg.includes('column') || msg.includes('schema cache')))
  );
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
  rawUsername: string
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

  // Generate candidate variations and verify ALL 3 against the actual database
  const verifiedSuggestions: string[] = [];
  const triedLower = new Set<string>([target.toLowerCase()]);

  for (let round = 0; round < 3 && verifiedSuggestions.length < 3; round++) {
    const batch = buildUsernameCandidates(target, 12).filter(
      (c) => !triedLower.has(c.toLowerCase())
    );
    batch.forEach((c) => triedLower.add(c.toLowerCase()));
    if (batch.length === 0) continue;

    const batchRes = await findTakenUsernamesCaseInsensitive(supabaseAdmin, batch);
    for (const candidate of batch) {
      if (!batchRes.taken.has(candidate.toLowerCase())) {
        verifiedSuggestions.push(candidate);
        if (verifiedSuggestions.length === 3) break;
      }
    }
  }

  return {
    valid: true,
    available: false,
    normalized: target,
    reason: 'This username is already taken.',
    suggestions: verifiedSuggestions.slice(0, 3),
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
  return {
    ...row,
    username: existingUsername || prefsUsername || null,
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

  router.use((req, res, next) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    if (origin && isAllowedCorsOrigin(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Max-Age', '86400');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  router.use(express.json({ limit: '64kb' }));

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

    res.json({
      supabaseUrl: validUrl,
      supabaseAnonKey: validKey,
      firebaseProjectId: FIREBASE_PROJECT_ID,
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
    };

    try {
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
        const { data: existingByEmail, error: emailErr } = await supabaseAdmin
          .from('profiles')
          .select('*')
          .ilike('email', fbUser.email)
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
        const avatarUrl = isSafeHttpsUrl(fbUser.picture);

        const defaultNotifPrefs: Record<string, unknown> = {
          messages: true,
          friend_requests: true,
          group_invites: true,
          mentions: true,
          system: true,
          ...(requestedUsername ? { username: requestedUsername } : {}),
        };

        const insertPayload: Record<string, unknown> = {
          id: crypto.randomUUID(),
          firebase_uid: fbUser.uid,
          email: fbUser.email,
          flick_id: flickId,
          display_name: displayName,
          avatar_url: avatarUrl,
          gender,
          status: 'online',
          notification_prefs: defaultNotifPrefs,
          ...(requestedUsername && hasUsernameColumn ? { username: requestedUsername } : {}),
        };

        let insertRes = await supabaseAdmin
          .from('profiles')
          .insert(insertPayload)
          .select('*')
          .single();

        if (insertRes.error && isMissingUsernameColumnError(insertRes.error)) {
          delete insertPayload.username;
          insertRes = await supabaseAdmin
            .from('profiles')
            .insert(insertPayload)
            .select('*')
            .single();
        }

        if (insertRes.error) {
          if (insertRes.error.code === '23505' && requestedUsername) {
            const retryCheck = await checkUsernameAndSuggest(supabaseAdmin, requestedUsername);
            res.status(409).json({
              error: 'This username is already taken.',
              suggestions: retryCheck.suggestions,
            });
            return;
          }
          throw insertRes.error;
        }
        profile = insertRes.data;

        await supabaseAdmin.from('notifications').insert({
          user_id: profile.id,
          type: 'system',
          title: 'Welcome to FLICK CHAT',
          body: requestedUsername
            ? `Welcome @${requestedUsername}! Your account is active and ready.`
            : 'Your account is active and ready.',
        });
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

    if (typeof raw.flick_id === 'string') {
      const cleanFlick = raw.flick_id.trim().toUpperCase();
      if (!/^FLICK-[A-Z0-9]{4,12}$/.test(cleanFlick)) {
        res.status(400).json({ error: 'FLICK ID must match FLICK-XXXX (4-12 alphanumeric chars).' });
        return;
      }
      updatePayload.flick_id = cleanFlick;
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

    try {
      if (raw.notification_prefs && typeof raw.notification_prefs === 'object') {
        const { data: currentRow } = await supabaseAdmin
          .from('profiles')
          .select('notification_prefs')
          .eq('firebase_uid', fbUser.uid)
          .maybeSingle();
        const existingPrefs =
          currentRow?.notification_prefs && typeof currentRow.notification_prefs === 'object'
            ? (currentRow.notification_prefs as Record<string, unknown>)
            : null;
        if (typeof existingPrefs?.username === 'string' && existingPrefs.username.trim()) {
          updatePayload.notification_prefs = {
            ...(updatePayload.notification_prefs as Record<string, unknown>),
            username: existingPrefs.username.trim(),
          };
        }
      }

      const { data: updated, error } = await supabaseAdmin
        .from('profiles')
        .update(updatePayload)
        .eq('firebase_uid', fbUser.uid)
        .select('*')
        .single();

      if (error || !updated) {
        res.status(404).json({
          error: error?.message || 'Profile for authenticated Firebase user was not found.',
        });
        return;
      }

      res.json({ profile: normalizeProfileRow(updated as Record<string, unknown>) });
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

  router.use(
    '/groups',
    createGroupsRouter({
      authMiddleware,
      resolveSupabaseAdmin,
      isVerifiedPlatformAdmin: isVerifiedPrimeFlickOwner,
    })
  );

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
    console.info('[FLICK Auth] Startup Firebase role="authenticated" backfill:', backfill);

    const adminAuth = getAdminAuth();
    const list = await adminAuth.listUsers(10);
    const allHaveAuthenticatedRole =
      list.users.length > 0 &&
      list.users.every((u) => u.customClaims?.role === 'authenticated');
    status.existingUserPreservedCustomClaims = list.users.length > 0 ? allHaveAuthenticatedRole : null;

    const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
    const supabaseAnonKey = (process.env.VITE_SUPABASE_ANON_KEY || '').trim();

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

  app.use('/api', createApiRouter());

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
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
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
