import express, { type NextFunction, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getApps as getAdminApps } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';

export interface SettingsVerifiedUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
  role?: string | null;
}

export interface SettingsAuthenticatedRequest extends Request {
  firebaseUser?: SettingsVerifiedUser;
}

export interface SettingsRouterDeps {
  authMiddleware: (
    req: SettingsAuthenticatedRequest,
    res: Response,
    next: NextFunction
  ) => Promise<void> | void;
  resolveSupabaseAdmin: () => SupabaseClient | null;
  hasFirebaseAdminCredential?: () => boolean;
}

const USERNAME_PATTERN = /^[a-z0-9_]{3,24}$/;
const SUPPORT_CATEGORIES = new Set([
  'account',
  'privacy',
  'friends',
  'calls',
  'groups',
  'payments',
  'bug',
  'other',
]);

function isMissingRelationOrColumnError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown };
  const code = typeof e.code === 'string' ? e.code : '';
  const msg = typeof e.message === 'string' ? e.message.toLowerCase() : '';
  return (
    code === '42P01' ||
    code === '42703' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

function isSafeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function createSettingsRouter(deps: SettingsRouterDeps) {
  const router = express.Router();

  async function resolveCallerProfile(
    req: SettingsAuthenticatedRequest,
    supabase: SupabaseClient
  ): Promise<Record<string, any> | null> {
    const fbUser = req.firebaseUser;
    if (!fbUser?.uid) return null;
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('firebase_uid', fbUser.uid)
      .maybeSingle();
    if (error || !data) return null;
    return data as Record<string, any>;
  }

  function tryGetAdminAuth() {
    if (deps.hasFirebaseAdminCredential && !deps.hasFirebaseAdminCredential()) {
      return null;
    }
    if (getAdminApps().length === 0) return null;
    try {
      return getAdminAuth();
    } catch {
      return null;
    }
  }

  // 1. Real Account Information (profile + Firebase Auth metadata)
  router.get('/account-info', deps.authMiddleware, async (req: SettingsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const fbUser = req.firebaseUser!;
    const profile = await resolveCallerProfile(req, supabase);
    if (!profile) {
      res.status(404).json({ error: 'Authenticated profile not found.' });
      return;
    }

    let firebaseMeta: {
      uid: string;
      email: string | null;
      emailVerified: boolean;
      phoneNumber: string | null;
      creationTime: string | null;
      lastSignInTime: string | null;
      tokensValidAfterTime: string | null;
      providers: string[];
    } = {
      uid: fbUser.uid,
      email: fbUser.email ?? profile.email ?? null,
      emailVerified: Boolean(fbUser.emailVerified),
      phoneNumber: typeof profile.phone_number === 'string' ? profile.phone_number : null,
      creationTime: typeof profile.created_at === 'string' ? profile.created_at : null,
      lastSignInTime: null,
      tokensValidAfterTime: null,
      providers: [],
    };

    const adminAuth = tryGetAdminAuth();
    if (adminAuth) {
      try {
        const record = await adminAuth.getUser(fbUser.uid);
        firebaseMeta = {
          uid: record.uid,
          email: record.email ?? firebaseMeta.email,
          emailVerified: Boolean(record.emailVerified),
          phoneNumber: record.phoneNumber ?? firebaseMeta.phoneNumber,
          creationTime: record.metadata?.creationTime ?? firebaseMeta.creationTime,
          lastSignInTime: record.metadata?.lastSignInTime ?? null,
          tokensValidAfterTime: record.tokensValidAfterTime ?? null,
          providers: Array.isArray(record.providerData)
            ? record.providerData.map((p) => p.providerId).filter(Boolean)
            : [],
        };
      } catch {
        // Non-fatal fallback when Firebase Admin lookup fails
      }
    }

    res.json({
      profile,
      firebase: firebaseMeta,
    });
  });

  // 2. Update Username (validated, unique across Supabase)
  router.patch('/username', deps.authMiddleware, async (req: SettingsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const profile = await resolveCallerProfile(req, supabase);
    if (!profile) {
      res.status(404).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const rawUsername = typeof req.body?.username === 'string' ? req.body.username : '';
    const normalized = rawUsername.trim().replace(/^@+/, '').toLowerCase();
    if (!USERNAME_PATTERN.test(normalized)) {
      res.status(400).json({
        error: 'Username must be 3–24 characters using lowercase letters, numbers, or underscores.',
      });
      return;
    }

    if (String(profile.username || '').trim().toLowerCase() === normalized) {
      res.json({ profile, username: normalized });
      return;
    }

    const existing = await supabase
      .from('profiles')
      .select('id')
      .ilike('username', normalized)
      .neq('id', profile.id)
      .limit(1)
      .maybeSingle();

    if (!existing.error && existing.data) {
      res.status(409).json({ error: 'That username is already taken. Choose another one.' });
      return;
    }

    const existingPrefs =
      profile.notification_prefs && typeof profile.notification_prefs === 'object'
        ? (profile.notification_prefs as Record<string, unknown>)
        : {};

    let updateRes = await supabase
      .from('profiles')
      .update({
        username: normalized,
        last_seen_at: new Date().toISOString(),
      })
      .eq('id', profile.id)
      .select('*')
      .single();

    if (updateRes.error && isMissingRelationOrColumnError(updateRes.error)) {
      updateRes = await supabase
        .from('profiles')
        .update({
          notification_prefs: { ...existingPrefs, username: normalized },
          last_seen_at: new Date().toISOString(),
        })
        .eq('id', profile.id)
        .select('*')
        .single();
    }

    if (updateRes.error) {
      const code = (updateRes.error as { code?: string }).code;
      if (code === '23505') {
        res.status(409).json({ error: 'That username is already taken. Choose another one.' });
        return;
      }
      res.status(500).json({ error: updateRes.error.message || 'Unable to update username.' });
      return;
    }

    res.json({ profile: updateRes.data, username: normalized });
  });

  // 3. Update Account Display Name
  router.patch('/display-name', deps.authMiddleware, async (req: SettingsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const profile = await resolveCallerProfile(req, supabase);
    if (!profile) {
      res.status(404).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const rawName = typeof req.body?.display_name === 'string' ? req.body.display_name.trim() : '';
    if (rawName.length < 2 || rawName.length > 32) {
      res.status(400).json({ error: 'Account name must be between 2 and 32 characters.' });
      return;
    }

    const updateRes = await supabase
      .from('profiles')
      .update({ display_name: rawName, last_seen_at: new Date().toISOString() })
      .eq('id', profile.id)
      .select('*')
      .single();

    if (updateRes.error || !updateRes.data) {
      res.status(500).json({ error: updateRes.error?.message || 'Unable to update account name.' });
      return;
    }

    const adminAuth = tryGetAdminAuth();
    if (adminAuth) {
      try {
        await adminAuth.updateUser(req.firebaseUser!.uid, { displayName: rawName });
      } catch {
        // Non-fatal Firebase displayName sync
      }
    }

    res.json({ profile: updateRes.data });
  });

  // 4. Sync Verified Firebase Phone Number (never trusts unverified client phone input)
  router.patch('/phone', deps.authMiddleware, async (req: SettingsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const fbUser = req.firebaseUser!;
    const profile = await resolveCallerProfile(req, supabase);
    if (!profile) {
      res.status(404).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const adminAuth = tryGetAdminAuth();
    if (!adminAuth) {
      res.status(503).json({
        error: 'Phone verification sync requires Firebase Admin credentials on the server.',
      });
      return;
    }

    let verifiedPhone: string | null = null;
    try {
      const record = await adminAuth.getUser(fbUser.uid);
      verifiedPhone = record.phoneNumber ?? null;
    } catch {
      res.status(502).json({ error: 'Unable to verify phone number with Firebase Authentication.' });
      return;
    }

    if (!verifiedPhone) {
      res.status(400).json({
        error: 'No verified phone number is linked to your Firebase Authentication account yet.',
      });
      return;
    }

    const updateRes = await supabase
      .from('profiles')
      .update({ phone_number: verifiedPhone, last_seen_at: new Date().toISOString() })
      .eq('id', profile.id)
      .select('*')
      .single();

    if (updateRes.error) {
      if (isMissingRelationOrColumnError(updateRes.error)) {
        res.json({
          profile: { ...profile, phone_number: verifiedPhone },
          phoneNumber: verifiedPhone,
          migrationPending: true,
        });
        return;
      }
      res.status(500).json({ error: updateRes.error.message });
      return;
    }

    res.json({ profile: updateRes.data, phoneNumber: verifiedPhone });
  });

  // 5. Call History (paginated, real records only)
  router.get('/call-history', deps.authMiddleware, async (req: SettingsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const profile = await resolveCallerProfile(req, supabase);
    if (!profile) {
      res.status(404).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const rawLimit = Number(req.query.limit);
    const rawOffset = Number(req.query.offset);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.round(rawLimit), 1), 50) : 20;
    const offset = Number.isFinite(rawOffset) ? Math.max(Math.round(rawOffset), 0) : 0;

    const queryRes = await supabase
      .from('call_history')
      .select('*', { count: 'exact' })
      .eq('user_id', profile.id)
      .order('started_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (queryRes.error) {
      if (isMissingRelationOrColumnError(queryRes.error)) {
        res.json({ calls: [], total: 0, hasMore: false, migration031Pending: true });
        return;
      }
      res.status(500).json({ error: queryRes.error.message });
      return;
    }

    const total = typeof queryRes.count === 'number' ? queryRes.count : (queryRes.data ?? []).length;
    res.json({
      calls: queryRes.data ?? [],
      total,
      hasMore: offset + limit < total,
      migration031Pending: false,
    });
  });

  router.post('/call-history', deps.authMiddleware, async (req: SettingsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const profile = await resolveCallerProfile(req, supabase);
    if (!profile) {
      res.status(404).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const callType = body.call_type === 'video' ? 'video' : body.call_type === 'voice' ? 'voice' : null;
    const direction =
      body.direction === 'incoming' ? 'incoming' : body.direction === 'outgoing' ? 'outgoing' : null;
    const validStatuses = new Set(['completed', 'missed', 'declined', 'cancelled']);
    const status = typeof body.status === 'string' && validStatuses.has(body.status) ? body.status : null;

    if (!callType || !direction || !status) {
      res.status(400).json({ error: 'Invalid call history payload.' });
      return;
    }

    const peerId =
      typeof body.peer_id === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.peer_id.trim())
        ? body.peer_id.trim()
        : null;
    const peerName =
      typeof body.peer_name === 'string' && body.peer_name.trim()
        ? body.peer_name.trim().slice(0, 64)
        : 'Unknown User';
    const peerAvatar = isSafeHttpUrl(body.peer_avatar_url);
    const duration =
      typeof body.duration_seconds === 'number' && Number.isFinite(body.duration_seconds)
        ? Math.max(0, Math.min(86_400, Math.round(body.duration_seconds)))
        : 0;
    const startedAt =
      typeof body.started_at === 'string' && Number.isFinite(Date.parse(body.started_at))
        ? new Date(body.started_at).toISOString()
        : new Date().toISOString();
    const endedAt =
      typeof body.ended_at === 'string' && Number.isFinite(Date.parse(body.ended_at))
        ? new Date(body.ended_at).toISOString()
        : new Date().toISOString();

    const insertRes = await supabase
      .from('call_history')
      .insert({
        user_id: profile.id,
        peer_id: peerId,
        peer_name: peerName,
        peer_avatar_url: peerAvatar,
        call_type: callType,
        direction,
        status,
        duration_seconds: duration,
        started_at: startedAt,
        ended_at: endedAt,
      })
      .select('*')
      .single();

    if (insertRes.error) {
      if (isMissingRelationOrColumnError(insertRes.error)) {
        res.status(200).json({ call: null, migration031Pending: true });
        return;
      }
      res.status(500).json({ error: insertRes.error.message });
      return;
    }

    res.status(201).json({ call: insertRes.data, migration031Pending: false });
  });

  router.delete('/call-history', deps.authMiddleware, async (req: SettingsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const profile = await resolveCallerProfile(req, supabase);
    if (!profile) {
      res.status(404).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const delRes = await supabase.from('call_history').delete().eq('user_id', profile.id);
    if (delRes.error && !isMissingRelationOrColumnError(delRes.error)) {
      res.status(500).json({ error: delRes.error.message });
      return;
    }

    res.json({ cleared: true });
  });

  // 6. Help Center Support / Bug Report Submission
  router.post('/support', deps.authMiddleware, async (req: SettingsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const fbUser = req.firebaseUser!;
    const profile = await resolveCallerProfile(req, supabase);
    if (!profile) {
      res.status(404).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const category =
      typeof body.category === 'string' && SUPPORT_CATEGORIES.has(body.category)
        ? body.category
        : 'other';
    const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
    const message = typeof body.message === 'string' ? body.message.trim() : '';

    if (subject.length < 3 || subject.length > 120) {
      res.status(400).json({ error: 'Subject must be between 3 and 120 characters.' });
      return;
    }
    if (message.length < 10 || message.length > 2000) {
      res.status(400).json({ error: 'Message must be between 10 and 2000 characters.' });
      return;
    }

    const insertRes = await supabase
      .from('support_requests')
      .insert({
        user_id: profile.id,
        category,
        subject,
        message,
        contact_email: fbUser.email ?? profile.email ?? null,
        status: 'open',
      })
      .select('*')
      .single();

    if (insertRes.error) {
      if (isMissingRelationOrColumnError(insertRes.error)) {
        res.status(503).json({
          error:
            'Support requests table is not set up yet. Run supabase/migrations/031_settings_and_call_history.sql in Supabase SQL Editor.',
        });
        return;
      }
      res.status(500).json({ error: insertRes.error.message });
      return;
    }

    res.status(201).json({ ticket: insertRes.data });
  });

  // 7. Active Sessions & Sign Out Other Sessions
  router.get('/sessions', deps.authMiddleware, async (req: SettingsAuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    let lastSignInTime: string | null = null;
    let tokensValidAfterTime: string | null = null;
    let providers: string[] = [];

    const adminAuth = tryGetAdminAuth();
    if (adminAuth) {
      try {
        const record = await adminAuth.getUser(fbUser.uid);
        lastSignInTime = record.metadata?.lastSignInTime ?? null;
        tokensValidAfterTime = record.tokensValidAfterTime ?? null;
        providers = Array.isArray(record.providerData)
          ? record.providerData.map((p) => p.providerId).filter(Boolean)
          : [];
      } catch {
        // Non-fatal fallback
      }
    }

    res.json({
      uid: fbUser.uid,
      email: fbUser.email,
      userAgent: String(req.headers['user-agent'] || '').slice(0, 200) || null,
      lastSignInTime,
      tokensValidAfterTime,
      providers,
      canRevokeSessions: Boolean(adminAuth),
    });
  });

  router.post('/revoke-sessions', deps.authMiddleware, async (req: SettingsAuthenticatedRequest, res) => {
    const adminAuth = tryGetAdminAuth();
    if (!adminAuth) {
      res.status(503).json({
        error: 'Session revocation requires Firebase Admin credentials on the server.',
      });
      return;
    }
    try {
      await adminAuth.revokeRefreshTokens(req.firebaseUser!.uid);
      res.json({ revoked: true, revokedAt: new Date().toISOString() });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to revoke active sessions.',
      });
    }
  });

  // 8. Fast single-roundtrip preference updates (status, privacy, notification_prefs, appearance, language)
  router.patch('/preferences', deps.authMiddleware, async (req: SettingsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const fbUser = req.firebaseUser!;
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const updatePatch: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (
      body.status === 'online' ||
      body.status === 'away' ||
      body.status === 'dnd' ||
      body.status === 'offline'
    ) {
      updatePatch.status = body.status;
    }
    if (
      body.privacy_profile === 'public' ||
      body.privacy_profile === 'friends' ||
      body.privacy_profile === 'private'
    ) {
      updatePatch.privacy_profile = body.privacy_profile;
    }
    if (typeof body.show_online_status === 'boolean') {
      updatePatch.show_online_status = body.show_online_status;
    }

    // Merge notification_prefs safely if requested
    if (body.notification_prefs && typeof body.notification_prefs === 'object') {
      const existing = await resolveCallerProfile(req, supabase);
      if (!existing) {
        res.status(404).json({ error: 'Authenticated profile not found.' });
        return;
      }
      const prevPrefs =
        existing.notification_prefs && typeof existing.notification_prefs === 'object'
          ? { ...(existing.notification_prefs as Record<string, unknown>) }
          : {};
      const incoming = body.notification_prefs as Record<string, unknown>;
      for (const [k, v] of Object.entries(incoming)) {
        if (k === 'username' || k === 'is_staff' || k === 'app_role') continue;
        if (typeof v === 'boolean' || typeof v === 'string' || typeof v === 'number') {
          prevPrefs[k] = typeof v === 'string' ? v.slice(0, 120) : v;
        }
      }
      updatePatch.notification_prefs = prevPrefs;
    }

    const { data, error } = await supabase
      .from('profiles')
      .update(updatePatch)
      .eq('firebase_uid', fbUser.uid)
      .select('*')
      .maybeSingle();

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    if (!data) {
      res.status(404).json({ error: 'Authenticated profile not found.' });
      return;
    }
    res.json({ profile: data, savedAt: updatePatch.updated_at });
  });

  return router;
}
