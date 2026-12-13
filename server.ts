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

let adminCredentialLoaded = false;
function ensureFirebaseAdmin(): { ready: boolean; hasCredential: boolean } {
  if (getAdminApps().length > 0) {
    return { ready: true, hasCredential: adminCredentialLoaded };
  }
  const rawServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawServiceAccount) {
    try {
      const parsed = JSON.parse(rawServiceAccount) as Record<string, string>;
      initializeAdminApp({
        credential: cert(parsed),
        projectId: parsed.project_id || FIREBASE_PROJECT_ID,
      });
      adminCredentialLoaded = true;
      return { ready: true, hasCredential: true };
    } catch {
      // Fall back to projectId-only Admin SDK initialization for ID token signature verification
    }
  }

  initializeAdminApp({
    projectId: FIREBASE_PROJECT_ID,
  });
  adminCredentialLoaded = false;
  return { ready: true, hasCredential: false };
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

export function createApiRouter(
  verifier: (token: string) => Promise<VerifiedFirebaseUser> = verifyFirebaseIdToken
) {
  const router = express.Router();
  router.use(express.json({ limit: '64kb' }));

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

  router.get('/health', (_req, res) => {
    const hasServiceRole = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
    const hasJwtSecret = Boolean(process.env.SUPABASE_JWT_SECRET?.trim());
    const hasSupabaseUrl = Boolean(
      (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim()
    );
    res.json({
      ok: true,
      firebaseProjectId: FIREBASE_PROJECT_ID,
      supabaseBridgeReady: hasSupabaseUrl && hasServiceRole,
      hasSupabaseUrl,
      hasServiceRole,
      hasJwtSecret,
      firebaseAdminSdkReady: true,
      hasFirebaseAdmin: Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim()),
    });
  });

  // Exchange a verified Firebase ID token for the user's synced Supabase profile & RLS JWT
  router.post('/auth/session', authMiddleware, async (req: AuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = getSupabaseAdminClient();
    if (!supabaseAdmin) {
      res.status(503).json({
        error:
          'Backend database bridge is not configured. Set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and SUPABASE_JWT_SECRET on the server.',
      });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      displayName?: unknown;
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
        const flickId = await generateUniqueFlickId(supabaseAdmin);
        const displayName = sanitizeDisplayName(body.displayName ?? fbUser.name, fbUser.email);
        const gender = sanitizeGender(body.gender);
        const avatarUrl = isSafeHttpsUrl(fbUser.picture);

        const { data: inserted, error: insertErr } = await supabaseAdmin
          .from('profiles')
          .insert({
            id: crypto.randomUUID(),
            firebase_uid: fbUser.uid,
            email: fbUser.email,
            flick_id: flickId,
            display_name: displayName,
            avatar_url: avatarUrl,
            gender,
            status: 'online',
          })
          .select('*')
          .single();

        if (insertErr) throw insertErr;
        profile = inserted;

        await supabaseAdmin.from('notifications').insert({
          user_id: profile.id,
          type: 'system',
          title: 'Welcome to flick • Chat',
          body: `Your unique FLICK ID is ${flickId}. Share it to connect with friends.`,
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
      const hasAuthenticatedRoleClaim = fbUser.role === 'authenticated';
      const { hasCredential } = ensureFirebaseAdmin();
      if (!hasAuthenticatedRoleClaim && hasCredential) {
        try {
          const userRecord = await getAdminAuth().getUser(fbUser.uid);
          const existingClaims = (userRecord.customClaims ?? {}) as Record<string, unknown>;
          if (existingClaims.role !== 'authenticated') {
            await getAdminAuth().setCustomUserClaims(fbUser.uid, {
              ...existingClaims,
              role: 'authenticated',
            });
            customRoleClaimAssigned = true;
          }
        } catch (claimErr) {
          console.warn(
            '[AuthSession] Unable to assign Firebase authenticated custom claim:',
            claimErr instanceof Error ? claimErr.message : 'unknown error'
          );
        }
      }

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
        profile,
        supabaseAccessToken: minted.token,
        expiresAt: minted.expiresAt,
        linkedExisting,
        hasAuthenticatedRoleClaim: hasAuthenticatedRoleClaim || customRoleClaimAssigned,
        customRoleClaimAssigned,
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
    const supabaseAdmin = getSupabaseAdminClient();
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

      res.json({ profile: updated });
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

  return router;
}

export { requireFirebaseAuth };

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
