import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_AVATAR_DECORATIONS } from '../src/data/shopCatalog.ts';

export interface OwnerVerifiedUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
  role?: string | null;
}

export interface OwnerAuthenticatedRequest extends Request {
  firebaseUser?: OwnerVerifiedUser;
}

export interface OwnerRouterDeps {
  authMiddleware: (
    req: OwnerAuthenticatedRequest,
    res: Response,
    next: NextFunction
  ) => Promise<void> | void;
  resolveSupabaseAdmin: () => SupabaseClient | null;
  hasFirebaseAdminCredential?: () => boolean;
  isVerifiedOwner?: (
    fbUser: OwnerVerifiedUser,
    supabaseAdmin: SupabaseClient | null
  ) => Promise<boolean>;
}

const DEFAULT_OWNER_EMAIL = 'flickblaze7@gmail.com';

export const OWNER_MODULES = [
  'dashboard',
  'users',
  'roles',
  'panels',
  'app_mgmt',
  'groups',
  'reports',
  'shop',
  'economy',
  'subscriptions',
  'announcements',
  'notifications',
  'app_logs',
  'security_logs',
  'audit',
  'health',
  'feature_flags',
  'api_status',
  'db_status',
  'backup',
  'owner_settings',
] as const;

export type OwnerModuleId = (typeof OWNER_MODULES)[number];

export const PERMISSION_CATALOG: Record<string, string[]> = {
  Overview: ['dashboard.view', 'health.view', 'integrations.view', 'database.view', 'backups.view'],
  Users: ['users.view', 'users.moderate', 'users.suspend'],
  Access: ['roles.view', 'roles.manage', 'panels.view', 'panels.manage'],
  Application: ['app_mgmt.view', 'app_mgmt.manage', 'feature_flags.manage', 'owner_settings.manage'],
  Communities: ['groups.view', 'groups.manage', 'reports.view', 'reports.manage'],
  Monetization: ['shop.view', 'shop.manage', 'economy.view', 'subscriptions.view'],
  Messaging: ['announcements.view', 'announcements.manage', 'notifications.send'],
  Logs: ['logs.view', 'logs.export', 'security_logs.view', 'audit.view'],
};

const ALL_PERMISSION_KEYS = Object.values(PERMISSION_CATALOG).flat();

const MODULE_PERMISSION_MAP: Record<OwnerModuleId, string> = {
  dashboard: 'dashboard.view',
  users: 'users.view',
  roles: 'roles.view',
  panels: 'panels.view',
  app_mgmt: 'app_mgmt.view',
  groups: 'groups.view',
  reports: 'reports.view',
  shop: 'shop.view',
  economy: 'economy.view',
  subscriptions: 'subscriptions.view',
  announcements: 'announcements.view',
  notifications: 'notifications.send',
  app_logs: 'logs.view',
  security_logs: 'security_logs.view',
  audit: 'audit.view',
  health: 'health.view',
  feature_flags: 'feature_flags.manage',
  api_status: 'integrations.view',
  db_status: 'database.view',
  backup: 'backups.view',
  owner_settings: 'owner_settings.manage',
};

const DEFAULT_APP_CONFIG = {
  id: 'global',
  maintenance_mode: false,
  maintenance_message: 'FLICK CHAT is undergoing scheduled maintenance.',
  announcement_enabled: false,
  announcement_banner: '',
  group_creation_enabled: true,
  registration_enabled: true,
  feature_flags: {
    shop_enabled: true,
    coin_center_enabled: true,
    voice_calls_enabled: true,
    video_calls_enabled: true,
    media_picker_enabled: true,
    chat_streaks_enabled: true,
    public_discovery_enabled: true,
  },
};

function isMissingTableOrColumnError(err: unknown): boolean {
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

function getConfiguredOwnerEmail(): string {
  return (
    process.env.FLICK_CHAT_OWNER_EMAIL?.trim() ||
    process.env.PRIME_FLICK_OWNER_EMAIL?.trim() ||
    DEFAULT_OWNER_EMAIL
  ).toLowerCase();
}

function getConfiguredOwnerUid(): string {
  return (
    process.env.FLICK_CHAT_OWNER_UID ||
    process.env.PRIME_FLICK_OWNER_UID ||
    ''
  ).trim();
}

export function sanitizeDiagnosticText(raw: unknown): string {
  const input = typeof raw === 'string' ? raw : String(raw ?? '');
  return input
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, '[REDACTED_JWT]')
    .replace(/(password|secret|api[_-]?key|service[_-]?role|token)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]')
    .slice(0, 600);
}

function makeRequestId(req: Request): string {
  const incoming = req.header('x-request-id');
  if (incoming && /^[A-Za-z0-9_-]{6,64}$/.test(incoming)) return incoming;
  return `req_${crypto.randomBytes(8).toString('hex')}`;
}

function slugify(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

function csvCell(val: unknown): string {
  const safe = sanitizeDiagnosticText(val).replace(/\r?\n/g, ' ');
  if (/[",]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

export interface ResolvedOwnerAccess {
  isOwner: boolean;
  isPanelAdmin: boolean;
  profileId: string | null;
  permissions: Record<string, boolean>;
  permittedModules: string[];
  roles: Array<{ id: string; name: string; slug: string }>;
  panels: Array<{ id: string; name: string; slug: string; description: string; permitted_modules: string[] }>;
}

async function resolveOwnerAccessForRequest(
  fbUser: OwnerVerifiedUser,
  supabase: SupabaseClient | null,
  deps: OwnerRouterDeps
): Promise<ResolvedOwnerAccess> {
  const configuredUid = getConfiguredOwnerUid();
  const configuredEmail = getConfiguredOwnerEmail();

  let isOwner = Boolean(
    (configuredUid && fbUser.uid === configuredUid) ||
      (fbUser.emailVerified &&
        fbUser.email &&
        fbUser.email.toLowerCase() === configuredEmail)
  );

  // Never trust unverified email or client fields; optionally consult injected server verifier
  if (!isOwner && deps.isVerifiedOwner) {
    try {
      isOwner = await deps.isVerifiedOwner(fbUser, supabase);
    } catch {
      isOwner = false;
    }
  }

  let profileId: string | null = null;
  if (supabase) {
    const { data: prof } = await supabase
      .from('profiles')
      .select('id, app_role')
      .eq('firebase_uid', fbUser.uid)
      .maybeSingle();
    if (prof) {
      profileId = String(prof.id);
    }
  }

  if (isOwner) {
    const allPerms: Record<string, boolean> = {};
    for (const k of ALL_PERMISSION_KEYS) allPerms[k] = true;
    return {
      isOwner: true,
      isPanelAdmin: true,
      profileId,
      permissions: allPerms,
      permittedModules: [...OWNER_MODULES],
      roles: [{ id: 'owner', name: 'Owner', slug: 'owner' }],
      panels: [],
    };
  }

  // Check database-enforced RBAC assignments for delegated panel admins
  const permissions: Record<string, boolean> = {};
  const moduleSet = new Set<string>();
  const roles: Array<{ id: string; name: string; slug: string }> = [];
  const panels: Array<{ id: string; name: string; slug: string; description: string; permitted_modules: string[] }> = [];

  if (supabase && profileId) {
    const { data: assignments, error: assignErr } = await supabase
      .from('admin_role_assignments')
      .select('role_id, admin_roles(id, name, slug, permissions, is_protected)')
      .eq('user_id', profileId);

    if (!assignErr && Array.isArray(assignments) && assignments.length > 0) {
      const roleIds: string[] = [];
      for (const row of assignments as Array<Record<string, any>>) {
        const r = row.admin_roles;
        if (!r || !r.id) continue;
        // Safety: delegated role assignments never grant owner escalation if slug === 'owner' unless verified owner
        if (r.slug === 'owner' || r.is_protected) continue;
        roleIds.push(String(r.id));
        roles.push({ id: String(r.id), name: String(r.name), slug: String(r.slug) });
        const perms = (r.permissions && typeof r.permissions === 'object') ? r.permissions : {};
        for (const [k, v] of Object.entries(perms)) {
          if (v === true && ALL_PERMISSION_KEYS.includes(k)) {
            permissions[k] = true;
          }
        }
      }

      if (roleIds.length > 0) {
        const { data: panelRows, error: panelErr } = await supabase
          .from('admin_panels')
          .select('id, name, slug, description, permitted_modules, is_enabled')
          .in('role_id', roleIds)
          .eq('is_enabled', true);

        if (!panelErr && Array.isArray(panelRows)) {
          for (const p of panelRows as Array<Record<string, any>>) {
            const mods = Array.isArray(p.permitted_modules)
              ? p.permitted_modules.filter((m: unknown) => typeof m === 'string')
              : [];
            for (const m of mods) moduleSet.add(m);
            panels.push({
              id: String(p.id),
              name: String(p.name),
              slug: String(p.slug),
              description: String(p.description || ''),
              permitted_modules: mods,
            });
          }
        }
      }
    }
  }

  // Derive modules permitted by explicit permission grants
  for (const mod of OWNER_MODULES) {
    const reqPerm = MODULE_PERMISSION_MAP[mod];
    if (permissions[reqPerm]) moduleSet.add(mod);
  }

  const isPanelAdmin = roles.length > 0 && moduleSet.size > 0;
  return {
    isOwner: false,
    isPanelAdmin,
    profileId,
    permissions,
    permittedModules: Array.from(moduleSet),
    roles,
    panels,
  };
}

async function safeCount(
  supabase: SupabaseClient,
  table: string,
  filter?: (q: any) => any
): Promise<{ count: number | null; available: boolean; error?: string }> {
  try {
    let q = supabase.from(table).select('*', { count: 'exact', head: true });
    if (filter) q = filter(q);
    const { count, error } = await q;
    if (error) {
      return { count: null, available: !isMissingTableOrColumnError(error), error: error.message };
    }
    return { count: typeof count === 'number' ? count : 0, available: true };
  } catch (err) {
    return { count: null, available: false, error: err instanceof Error ? err.message : 'Error' };
  }
}

export function createOwnerRouter(deps: OwnerRouterDeps) {
  const router = express.Router();

  async function writeAuditLog(
    supabase: SupabaseClient | null,
    access: ResolvedOwnerAccess,
    fbUser: OwnerVerifiedUser,
    payload: {
      action: string;
      targetType: string;
      targetId?: string | null;
      category?: string;
      details?: Record<string, unknown>;
      requestId: string;
    }
  ) {
    if (!supabase) return;
    try {
      const safeDetails: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(payload.details ?? {})) {
        if (/password|secret|token|hash|authorization|private_key/i.test(k)) continue;
        safeDetails[k] = typeof v === 'string' ? sanitizeDiagnosticText(v) : v;
      }
      await supabase.from('admin_audit_logs').insert({
        actor_user_id: access.profileId,
        actor_uid: fbUser.uid,
        action: payload.action,
        target_type: payload.targetType,
        target_id: payload.targetId ?? null,
        category: payload.category ?? 'admin',
        details: safeDetails,
        request_id: payload.requestId,
      });
    } catch {
      // Never break main flow if Migration 033 isn't applied yet
    }
  }

  async function writeAppLog(
    supabase: SupabaseClient | null,
    payload: {
      category: string;
      severity: 'info' | 'warning' | 'error' | 'critical';
      sourceModule: string;
      errorCode?: string | null;
      message: string;
      requestId?: string | null;
      metadata?: Record<string, unknown>;
    }
  ) {
    if (!supabase) return;
    try {
      await supabase.from('app_logs').insert({
        category: payload.category,
        severity: payload.severity,
        source_module: payload.sourceModule,
        error_code: payload.errorCode ?? null,
        message: sanitizeDiagnosticText(payload.message),
        request_id: payload.requestId ?? null,
        metadata: payload.metadata ?? {},
      });
    } catch {
      // Ignore if table missing
    }
  }

  function requireAccess(requiredPermission?: string, ownerOnly = false) {
    return async (req: OwnerAuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const fbUser = req.firebaseUser;
        if (!fbUser?.uid) {
          res.status(401).json({ error: 'Authentication required.' });
          return;
        }
        const supabase = deps.resolveSupabaseAdmin();
        const access = await resolveOwnerAccessForRequest(fbUser, supabase, deps);

        if (ownerOnly && !access.isOwner) {
          await writeAppLog(supabase, {
            category: 'security',
            severity: 'warning',
            sourceModule: 'ownerRouter',
            errorCode: 'HTTP_403_OWNER_ONLY',
            message: `Unauthorized owner-only access denied for uid=${fbUser.uid.slice(0, 8)}... on ${req.path}`,
            requestId: makeRequestId(req),
          });
          res.status(403).json({ error: 'HTTP 403 — Verified application owner access required.' });
          return;
        }

        if (!access.isOwner && !access.isPanelAdmin) {
          await writeAppLog(supabase, {
            category: 'security',
            severity: 'warning',
            sourceModule: 'ownerRouter',
            errorCode: 'HTTP_403_DENIED',
            message: `Unauthorized Owner Panel access denied for uid=${fbUser.uid.slice(0, 8)}... on ${req.path}`,
            requestId: makeRequestId(req),
          });
          res.status(403).json({ error: 'HTTP 403 — Owner or authorized admin access required.' });
          return;
        }

        if (requiredPermission && !access.isOwner && !access.permissions[requiredPermission]) {
          res.status(403).json({ error: `HTTP 403 — Missing permission: ${requiredPermission}` });
          return;
        }

        (req as any).ownerAccess = access;
        (req as any).requestId = makeRequestId(req);
        next();
      } catch (err) {
        res.status(500).json({ error: sanitizeDiagnosticText(err instanceof Error ? err.message : 'Authorization failed.') });
      }
    };
  }

  // All /api/owner/* routes strictly require verified Firebase auth token
  router.use(deps.authMiddleware);

  // Safe access probe so Settings UI knows whether to show Owner Panel entry
  router.get('/access', async (req: OwnerAuthenticatedRequest, res: Response) => {
    try {
      const fbUser = req.firebaseUser;
      if (!fbUser?.uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const supabase = deps.resolveSupabaseAdmin();
      const access = await resolveOwnerAccessForRequest(fbUser, supabase, deps);
      res.json({
        ...access,
        permissionCatalog: access.isOwner || access.isPanelAdmin ? PERMISSION_CATALOG : undefined,
        ownerEmailHint: access.isOwner ? getConfiguredOwnerEmail() : undefined,
      });
    } catch {
      res.status(500).json({ error: 'Unable to verify owner access.' });
    }
  });

  // 1. DASHBOARD OVERVIEW — strictly real Supabase data, zero fabricated metrics
  router.get('/dashboard', requireAccess('dashboard.view'), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    const requestId = (req as any).requestId as string;
    const t0 = Date.now();

    if (!supabase) {
      res.json({
        connected: false,
        dbLatencyMs: null,
        migration033Applied: false,
        metrics: {
          totalUsers: null,
          onlineUsers: null,
          totalGroups: null,
          totalMessages: null,
          activeSessions: null,
        },
        health: {
          backend: 'online',
          database: 'disconnected',
          firebaseAdmin: deps.hasFirebaseAdminCredential ? (deps.hasFirebaseAdminCredential() ? 'ready' : 'missing_credential') : 'unknown',
          uptimeSeconds: Math.round(process.uptime()),
        },
        recentSecurityEvents: [],
        recentAppLogs: [],
      });
      return;
    }

    const activeSinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const [
      usersCount,
      onlineCount,
      groupsCount,
      messagesCount,
      activeSessionsCount,
      auditRes,
      logsRes,
      configRes,
    ] = await Promise.all([
      safeCount(supabase, 'profiles'),
      safeCount(supabase, 'profiles', (q) => q.eq('status', 'online')),
      safeCount(supabase, 'conversations', (q) => q.eq('type', 'group')),
      safeCount(supabase, 'messages'),
      safeCount(supabase, 'profiles', (q) => q.gte('updated_at', activeSinceIso)),
      supabase.from('admin_audit_logs').select('id, actor_uid, action, target_type, target_id, category, details, request_id, created_at').order('created_at', { ascending: false }).limit(8),
      supabase.from('app_logs').select('id, timestamp, category, severity, source_module, error_code, message, request_id').order('created_at', { ascending: false }).limit(8),
      supabase.from('app_config').select('id, maintenance_mode, announcement_enabled, announcement_banner').eq('id', 'global').maybeSingle(),
    ]);

    const dbLatencyMs = Date.now() - t0;
    const migration033Applied = !isMissingTableOrColumnError(auditRes.error) && !isMissingTableOrColumnError(logsRes.error) && !isMissingTableOrColumnError(configRes.error);

    res.json({
      connected: usersCount.available,
      dbLatencyMs,
      migration033Applied,
      requestId,
      metrics: {
        totalUsers: usersCount.count,
        onlineUsers: onlineCount.count,
        totalGroups: groupsCount.count,
        totalMessages: messagesCount.count,
        activeSessions: activeSessionsCount.count,
      },
      health: {
        backend: 'online',
        database: usersCount.available ? 'healthy' : 'error',
        firebaseAdmin: deps.hasFirebaseAdminCredential
          ? deps.hasFirebaseAdminCredential()
            ? 'ready'
            : 'unconfigured'
          : 'configured',
        uptimeSeconds: Math.round(process.uptime()),
        maintenanceMode: Boolean(configRes.data?.maintenance_mode),
      },
      recentSecurityEvents: !auditRes.error && Array.isArray(auditRes.data) ? auditRes.data : [],
      recentAppLogs: !logsRes.error && Array.isArray(logsRes.data) ? logsRes.data : [],
    });
  });

  // 2. USER MANAGEMENT (strictly public/moderation fields — never passwords, tokens, private messages/media)
  const SAFE_USER_SELECT =
    'id, username, display_name, avatar_url, status, app_role, country, country_code, coins, privacy_profile, created_at, updated_at, account_status, suspended_at, suspended_reason, moderation_restrictions';
  const SAFE_USER_SELECT_FALLBACK =
    'id, username, display_name, avatar_url, status, app_role, country, country_code, coins, privacy_profile, created_at, updated_at';

  router.get('/users', requireAccess('users.view'), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const q = typeof req.query.q === 'string' ? req.query.q.trim().replace(/^@+/, '').slice(0, 64) : '';
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 25));

    let query = supabase
      .from('profiles')
      .select(SAFE_USER_SELECT)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (q) {
      query = query.or(`username.ilike.%${q}%,display_name.ilike.%${q}%`);
    }

    let { data, error } = await query;
    let migration033Applied = true;
    if (error && isMissingTableOrColumnError(error)) {
      migration033Applied = false;
      let fbQuery = supabase
        .from('profiles')
        .select(SAFE_USER_SELECT_FALLBACK)
        .order('created_at', { ascending: false })
        .limit(limit);
      if (q) fbQuery = fbQuery.or(`username.ilike.%${q}%,display_name.ilike.%${q}%`);
      const fb = await fbQuery;
      data = fb.data as any;
      error = fb.error;
    }

    if (error) {
      res.status(500).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }

    res.json({ users: data ?? [], migration033Applied });
  });

  router.get('/users/:id', requireAccess('users.view'), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const userId = String(req.params.id || '').trim();
    if (!userId) {
      res.status(400).json({ error: 'User ID required.' });
      return;
    }

    let { data: user, error } = await supabase
      .from('profiles')
      .select(SAFE_USER_SELECT)
      .eq('id', userId)
      .maybeSingle();
    if (error && isMissingTableOrColumnError(error)) {
      const fb = await supabase
        .from('profiles')
        .select(SAFE_USER_SELECT_FALLBACK)
        .eq('id', userId)
        .maybeSingle();
      user = fb.data as any;
      error = fb.error;
    }
    if (error) {
      res.status(500).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const [modRes, reportRes] = await Promise.all([
      supabase.from('user_moderation_events').select('id, action, reason, restrictions, created_at, actor_user_id').eq('user_id', userId).order('created_at', { ascending: false }).limit(20),
      supabase.from('group_reports').select('id, reason, status, created_at').eq('reported_user_id', userId).order('created_at', { ascending: false }).limit(20),
    ]);

    res.json({
      user,
      moderationHistory: !modRes.error ? modRes.data ?? [] : [],
      reports: !reportRes.error ? reportRes.data ?? [] : [],
    });
  });

  async function moderateUser(
    req: OwnerAuthenticatedRequest,
    res: Response,
    action: 'suspend' | 'restore' | 'restrict'
  ) {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const userId = String(req.params.id || '').trim();
    const reason = typeof req.body?.reason === 'string' ? sanitizeDiagnosticText(req.body.reason.trim()).slice(0, 300) : '';
    const restrictions =
      req.body?.restrictions && typeof req.body.restrictions === 'object'
        ? req.body.restrictions
        : {};
    const access = (req as any).ownerAccess as ResolvedOwnerAccess;
    const requestId = (req as any).requestId as string;

    if (userId === access.profileId && action === 'suspend') {
      res.status(400).json({ error: 'You cannot suspend your own owner account.' });
      return;
    }

    const updatePayload: Record<string, unknown> =
      action === 'suspend'
        ? {
            account_status: 'suspended',
            suspended_at: new Date().toISOString(),
            suspended_reason: reason || 'Suspended by administrator',
          }
        : action === 'restore'
        ? {
            account_status: 'active',
            suspended_at: null,
            suspended_reason: null,
            moderation_restrictions: {},
          }
        : {
            account_status: 'restricted',
            moderation_restrictions: restrictions,
          };

    const { error } = await supabase.from('profiles').update(updatePayload).eq('id', userId);
    if (error) {
      if (isMissingTableOrColumnError(error)) {
        res.status(503).json({ error: 'Run Migration 033 in Supabase SQL Editor to enable account moderation fields.' });
        return;
      }
      res.status(500).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }

    await supabase.from('user_moderation_events').insert({
      user_id: userId,
      actor_user_id: access.profileId,
      action,
      reason: reason || `${action} action applied`,
      restrictions,
    });

    await writeAuditLog(supabase, access, req.firebaseUser!, {
      action: `user.${action}`,
      targetType: 'profile',
      targetId: userId,
      category: 'moderation',
      details: { reason },
      requestId,
    });

    res.json({ ok: true, action, userId });
  }

  router.post('/users/:id/suspend', requireAccess('users.suspend'), (req, res) => void moderateUser(req, res, 'suspend'));
  router.post('/users/:id/restore', requireAccess('users.moderate'), (req, res) => void moderateUser(req, res, 'restore'));
  router.post('/users/:id/restrict', requireAccess('users.moderate'), (req, res) => void moderateUser(req, res, 'restrict'));

  // 3. ROLES & PERMISSIONS (protected owner role; server-side enforcement)
  router.get('/roles', requireAccess('roles.view'), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 64) : '';
    let query = supabase.from('admin_roles').select('*').order('is_protected', { ascending: false }).order('created_at', { ascending: true });
    if (q) query = query.or(`name.ilike.%${q}%,slug.ilike.%${q}%`);
    const { data, error } = await query;
    if (error) {
      if (isMissingTableOrColumnError(error)) {
        res.json({ roles: [], permissionCatalog: PERMISSION_CATALOG, migration033Applied: false });
        return;
      }
      res.status(500).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }

    const { data: assignments } = await supabase
      .from('admin_role_assignments')
      .select('id, role_id, user_id, created_at, profiles!admin_role_assignments_user_id_fkey(id, username, display_name, avatar_url)');

    res.json({
      roles: data ?? [],
      assignments: assignments ?? [],
      permissionCatalog: PERMISSION_CATALOG,
      migration033Applied: true,
    });
  });

  router.post('/roles', requireAccess('roles.manage', true), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 64) : '';
    const description = typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 240) : '';
    const slug = slugify(req.body?.slug || name);
    if (!name || !slug) {
      res.status(400).json({ error: 'Role name is required.' });
      return;
    }
    if (slug === 'owner') {
      res.status(400).json({ error: 'Cannot create a duplicate protected Owner role.' });
      return;
    }

    const permissions: Record<string, boolean> = {};
    if (req.body?.permissions && typeof req.body.permissions === 'object') {
      for (const [k, v] of Object.entries(req.body.permissions)) {
        if (ALL_PERMISSION_KEYS.includes(k)) permissions[k] = Boolean(v);
      }
    }

    const access = (req as any).ownerAccess as ResolvedOwnerAccess;
    const { data, error } = await supabase
      .from('admin_roles')
      .insert({
        name,
        slug,
        description,
        permissions,
        is_system: false,
        is_protected: false,
        created_by: access.profileId,
      })
      .select('*')
      .single();

    if (error) {
      res.status(isMissingTableOrColumnError(error) ? 503 : 400).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }

    await writeAuditLog(supabase, access, req.firebaseUser!, {
      action: 'role.created',
      targetType: 'admin_role',
      targetId: String(data.id),
      category: 'security',
      details: { name, slug },
      requestId: (req as any).requestId,
    });

    res.status(201).json({ role: data });
  });

  router.patch('/roles/:id', requireAccess('roles.manage', true), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const roleId = String(req.params.id || '').trim();
    const { data: existing } = await supabase.from('admin_roles').select('*').eq('id', roleId).maybeSingle();
    if (!existing) {
      res.status(404).json({ error: 'Role not found.' });
      return;
    }
    if (existing.is_protected || existing.slug === 'owner') {
      res.status(403).json({ error: 'The protected Owner role cannot be modified.' });
      return;
    }

    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof req.body?.name === 'string' && req.body.name.trim()) patch.name = req.body.name.trim().slice(0, 64);
    if (typeof req.body?.description === 'string') patch.description = req.body.description.trim().slice(0, 240);
    if (req.body?.permissions && typeof req.body.permissions === 'object') {
      const nextPerms: Record<string, boolean> = {};
      for (const [k, v] of Object.entries(req.body.permissions)) {
        if (ALL_PERMISSION_KEYS.includes(k)) nextPerms[k] = Boolean(v);
      }
      patch.permissions = nextPerms;
    }

    const { data, error } = await supabase.from('admin_roles').update(patch).eq('id', roleId).select('*').single();
    if (error) {
      res.status(400).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }

    await writeAuditLog(supabase, (req as any).ownerAccess, req.firebaseUser!, {
      action: 'role.updated',
      targetType: 'admin_role',
      targetId: roleId,
      category: 'security',
      details: { name: data.name },
      requestId: (req as any).requestId,
    });

    res.json({ role: data });
  });

  router.delete('/roles/:id', requireAccess('roles.manage', true), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const roleId = String(req.params.id || '').trim();
    const { data: existing } = await supabase.from('admin_roles').select('*').eq('id', roleId).maybeSingle();
    if (!existing) {
      res.status(404).json({ error: 'Role not found.' });
      return;
    }
    if (existing.is_protected || existing.slug === 'owner') {
      res.status(403).json({ error: 'Protected Owner role cannot be deleted.' });
      return;
    }

    const { error } = await supabase.from('admin_roles').delete().eq('id', roleId);
    if (error) {
      res.status(400).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }

    await writeAuditLog(supabase, (req as any).ownerAccess, req.firebaseUser!, {
      action: 'role.deleted',
      targetType: 'admin_role',
      targetId: roleId,
      category: 'security',
      details: { name: existing.name, slug: existing.slug },
      requestId: (req as any).requestId,
    });

    res.json({ deleted: true });
  });

  router.post('/roles/:id/assign', requireAccess('roles.manage', true), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const roleId = String(req.params.id || '').trim();
    const userId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
    if (!userId) {
      res.status(400).json({ error: 'Target userId is required.' });
      return;
    }

    const { data: role } = await supabase.from('admin_roles').select('id, slug, is_protected, name').eq('id', roleId).maybeSingle();
    if (!role) {
      res.status(404).json({ error: 'Role not found.' });
      return;
    }
    if (role.is_protected || role.slug === 'owner') {
      res.status(403).json({ error: 'Owner role cannot be delegated via assignment.' });
      return;
    }

    const access = (req as any).ownerAccess as ResolvedOwnerAccess;
    const { error } = await supabase
      .from('admin_role_assignments')
      .upsert({ user_id: userId, role_id: roleId, assigned_by: access.profileId }, { onConflict: 'user_id,role_id' });

    if (error) {
      res.status(400).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }

    await writeAuditLog(supabase, access, req.firebaseUser!, {
      action: 'role.assigned',
      targetType: 'admin_role_assignment',
      targetId: `${roleId}:${userId}`,
      category: 'security',
      details: { roleName: role.name, userId },
      requestId: (req as any).requestId,
    });

    res.json({ assigned: true });
  });

  router.delete('/roles/:id/assign/:userId', requireAccess('roles.manage', true), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const roleId = String(req.params.id || '').trim();
    const userId = String(req.params.userId || '').trim();
    await supabase.from('admin_role_assignments').delete().eq('role_id', roleId).eq('user_id', userId);
    await writeAuditLog(supabase, (req as any).ownerAccess, req.firebaseUser!, {
      action: 'role.unassigned',
      targetType: 'admin_role_assignment',
      targetId: `${roleId}:${userId}`,
      category: 'security',
      details: { roleId, userId },
      requestId: (req as any).requestId,
    });
    res.json({ removed: true });
  });

  // 4. PANEL MANAGEMENT (Owner-only mutations)
  router.get('/panels', requireAccess('panels.view'), async (_req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const { data, error } = await supabase
      .from('admin_panels')
      .select('*, admin_roles(id, name, slug)')
      .order('created_at', { ascending: false });
    if (error) {
      if (isMissingTableOrColumnError(error)) {
        res.json({ panels: [], availableModules: [...OWNER_MODULES], migration033Applied: false });
        return;
      }
      res.status(500).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }
    res.json({ panels: data ?? [], availableModules: [...OWNER_MODULES], migration033Applied: true });
  });

  router.post('/panels', requireAccess('panels.manage', true), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 64) : '';
    const description = typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 240) : '';
    const slug = slugify(req.body?.slug || name);
    const roleId = typeof req.body?.roleId === 'string' && req.body.roleId.trim() ? req.body.roleId.trim() : null;
    const permittedModules = Array.isArray(req.body?.permittedModules)
      ? req.body.permittedModules.filter((m: unknown) => typeof m === 'string' && (OWNER_MODULES as readonly string[]).includes(m))
      : [];
    if (!name || !slug) {
      res.status(400).json({ error: 'Panel name is required.' });
      return;
    }

    const access = (req as any).ownerAccess as ResolvedOwnerAccess;
    const { data, error } = await supabase
      .from('admin_panels')
      .insert({
        name,
        slug,
        description,
        role_id: roleId,
        permitted_modules: permittedModules,
        module_permissions: req.body?.modulePermissions && typeof req.body.modulePermissions === 'object' ? req.body.modulePermissions : {},
        is_enabled: req.body?.isEnabled !== false,
        created_by: access.profileId,
      })
      .select('*')
      .single();

    if (error) {
      res.status(isMissingTableOrColumnError(error) ? 503 : 400).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }

    await writeAuditLog(supabase, access, req.firebaseUser!, {
      action: 'panel.created',
      targetType: 'admin_panel',
      targetId: String(data.id),
      category: 'security',
      details: { name, permittedModules },
      requestId: (req as any).requestId,
    });

    res.status(201).json({ panel: data });
  });

  router.patch('/panels/:id', requireAccess('panels.manage', true), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const panelId = String(req.params.id || '').trim();
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof req.body?.name === 'string' && req.body.name.trim()) patch.name = req.body.name.trim().slice(0, 64);
    if (typeof req.body?.description === 'string') patch.description = req.body.description.trim().slice(0, 240);
    if (typeof req.body?.isEnabled === 'boolean') patch.is_enabled = req.body.isEnabled;
    if (Array.isArray(req.body?.permittedModules)) {
      patch.permitted_modules = req.body.permittedModules.filter(
        (m: unknown) => typeof m === 'string' && (OWNER_MODULES as readonly string[]).includes(m)
      );
    }
    if (typeof req.body?.roleId === 'string') patch.role_id = req.body.roleId.trim() || null;

    const { data, error } = await supabase.from('admin_panels').update(patch).eq('id', panelId).select('*').single();
    if (error) {
      res.status(400).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }
    await writeAuditLog(supabase, (req as any).ownerAccess, req.firebaseUser!, {
      action: 'panel.updated',
      targetType: 'admin_panel',
      targetId: panelId,
      category: 'security',
      details: { name: data.name, isEnabled: data.is_enabled },
      requestId: (req as any).requestId,
    });
    res.json({ panel: data });
  });

  router.delete('/panels/:id', requireAccess('panels.manage', true), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const panelId = String(req.params.id || '').trim();
    const { error } = await supabase.from('admin_panels').delete().eq('id', panelId);
    if (error) {
      res.status(400).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }
    await writeAuditLog(supabase, (req as any).ownerAccess, req.firebaseUser!, {
      action: 'panel.deleted',
      targetType: 'admin_panel',
      targetId: panelId,
      category: 'security',
      details: {},
      requestId: (req as any).requestId,
    });
    res.json({ deleted: true });
  });

  // 5. APP MANAGEMENT & FEATURE FLAGS
  router.get('/config', requireAccess('app_mgmt.view'), async (_req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.json({ config: DEFAULT_APP_CONFIG, migration033Applied: false });
      return;
    }
    const { data, error } = await supabase.from('app_config').select('*').eq('id', 'global').maybeSingle();
    if (error) {
      res.json({ config: DEFAULT_APP_CONFIG, migration033Applied: !isMissingTableOrColumnError(error) });
      return;
    }
    res.json({ config: data ?? DEFAULT_APP_CONFIG, migration033Applied: true });
  });

  router.patch('/config', requireAccess('app_mgmt.manage'), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const access = (req as any).ownerAccess as ResolvedOwnerAccess;
    const { data: existing } = await supabase.from('app_config').select('*').eq('id', 'global').maybeSingle();
    const nextConfig: Record<string, unknown> = {
      id: 'global',
      maintenance_mode: typeof req.body?.maintenance_mode === 'boolean' ? req.body.maintenance_mode : Boolean(existing?.maintenance_mode),
      maintenance_message: typeof req.body?.maintenance_message === 'string' ? req.body.maintenance_message.trim().slice(0, 300) : (existing?.maintenance_message ?? DEFAULT_APP_CONFIG.maintenance_message),
      announcement_enabled: typeof req.body?.announcement_enabled === 'boolean' ? req.body.announcement_enabled : Boolean(existing?.announcement_enabled),
      announcement_banner: typeof req.body?.announcement_banner === 'string' ? req.body.announcement_banner.trim().slice(0, 300) : (existing?.announcement_banner ?? ''),
      group_creation_enabled: typeof req.body?.group_creation_enabled === 'boolean' ? req.body.group_creation_enabled : (existing?.group_creation_enabled ?? true),
      registration_enabled: typeof req.body?.registration_enabled === 'boolean' ? req.body.registration_enabled : (existing?.registration_enabled ?? true),
      feature_flags: req.body?.feature_flags && typeof req.body.feature_flags === 'object'
        ? { ...(existing?.feature_flags ?? DEFAULT_APP_CONFIG.feature_flags), ...req.body.feature_flags }
        : (existing?.feature_flags ?? DEFAULT_APP_CONFIG.feature_flags),
      updated_by: access.profileId,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase.from('app_config').upsert(nextConfig, { onConflict: 'id' }).select('*').single();
    if (error) {
      res.status(isMissingTableOrColumnError(error) ? 503 : 400).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }

    await writeAuditLog(supabase, access, req.firebaseUser!, {
      action: req.body?.maintenance_mode !== undefined ? 'app.maintenance_mode_changed' : 'app.config_updated',
      targetType: 'app_config',
      targetId: 'global',
      category: 'config',
      details: {
        maintenance_mode: data.maintenance_mode,
        group_creation_enabled: data.group_creation_enabled,
        registration_enabled: data.registration_enabled,
      },
      requestId: (req as any).requestId,
    });

    res.json({ config: data });
  });

  // 6. GROUPS MANAGEMENT (metadata only — no private message contents)
  router.get('/groups', requireAccess('groups.view'), async (_req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const { data, error } = await supabase
      .from('conversations')
      .select('id, name, description, avatar_url, is_public, created_by, created_at, updated_at')
      .eq('type', 'group')
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) {
      res.status(500).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }
    res.json({ groups: data ?? [] });
  });

  router.patch('/groups/:id', requireAccess('groups.manage'), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const groupId = String(req.params.id || '').trim();
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof req.body?.is_public === 'boolean') patch.is_public = req.body.is_public;
    if (typeof req.body?.name === 'string' && req.body.name.trim()) patch.name = req.body.name.trim().slice(0, 80);

    const { data, error } = await supabase
      .from('conversations')
      .update(patch)
      .eq('id', groupId)
      .eq('type', 'group')
      .select('id, name, is_public, updated_at')
      .single();
    if (error) {
      res.status(400).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }
    await writeAuditLog(supabase, (req as any).ownerAccess, req.firebaseUser!, {
      action: 'group.updated',
      targetType: 'group',
      targetId: groupId,
      category: 'moderation',
      details: patch,
      requestId: (req as any).requestId,
    });
    res.json({ group: data });
  });

  // 7. REPORTS & MODERATION
  router.get('/reports', requireAccess('reports.view'), async (_req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const [groupRepRes, supportRes] = await Promise.all([
      supabase.from('group_reports').select('id, conversation_id, reason, status, created_at').order('created_at', { ascending: false }).limit(50),
      supabase.from('support_tickets').select('id, category, subject, status, created_at').order('created_at', { ascending: false }).limit(50),
    ]);
    res.json({
      groupReports: !groupRepRes.error ? groupRepRes.data ?? [] : [],
      supportTickets: !supportRes.error ? supportRes.data ?? [] : [],
    });
  });

  router.patch('/reports/:id', requireAccess('reports.manage'), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const reportId = String(req.params.id || '').trim();
    const kind = req.body?.kind === 'support' ? 'support_tickets' : 'group_reports';
    const nextStatus = typeof req.body?.status === 'string' ? req.body.status.trim() : 'resolved';
    const { error } = await supabase.from(kind).update({ status: nextStatus }).eq('id', reportId);
    if (error) {
      res.status(400).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }
    await writeAuditLog(supabase, (req as any).ownerAccess, req.firebaseUser!, {
      action: 'report.status_updated',
      targetType: kind,
      targetId: reportId,
      category: 'moderation',
      details: { status: nextStatus },
      requestId: (req as any).requestId,
    });
    res.json({ ok: true });
  });

  // 8. SHOP MANAGEMENT
  router.get('/shop', requireAccess('shop.view'), async (_req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    let dbCount = 0;
    if (supabase) {
      const c = await safeCount(supabase, 'user_decorations');
      dbCount = c.count ?? 0;
    }
    res.json({
      decorations: DEFAULT_AVATAR_DECORATIONS,
      totalOwnedRecords: dbCount,
    });
  });

  // 9. COINS & ECONOMY
  router.get('/economy', requireAccess('economy.view'), async (_req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const [txRes, balRes] = await Promise.all([
      supabase.from('coin_transactions').select('id, amount, tx_type, source_type, created_at').order('created_at', { ascending: false }).limit(25),
      supabase.from('profiles').select('coins').limit(500),
    ]);
    const rows = Array.isArray(balRes.data) ? balRes.data : [];
    const totalCoinsSampled = rows.reduce((sum, r: any) => sum + (Number.isFinite(Number(r.coins)) ? Math.max(0, Number(r.coins)) : 0), 0);
    res.json({
      sampledAccounts: rows.length,
      totalCoinsSampled,
      recentTransactions: !txRes.error ? txRes.data ?? [] : [],
    });
  });

  // 10. SUBSCRIPTIONS
  router.get('/subscriptions', requireAccess('subscriptions.view'), async (_req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const { data, error } = await supabase
      .from('user_subscriptions')
      .select('id, user_id, plan_id, tier, status, expires_at, created_at')
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) {
      res.json({ subscriptions: [], available: !isMissingTableOrColumnError(error) });
      return;
    }
    res.json({ subscriptions: data ?? [], available: true });
  });

  // 11. ANNOUNCEMENTS
  router.get('/announcements', requireAccess('announcements.view'), async (_req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const { data, error } = await supabase.from('app_announcements').select('*').order('created_at', { ascending: false }).limit(50);
    if (error) {
      res.json({ announcements: [], migration033Applied: !isMissingTableOrColumnError(error) });
      return;
    }
    res.json({ announcements: data ?? [], migration033Applied: true });
  });

  router.post('/announcements', requireAccess('announcements.manage'), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 120) : '';
    const body = typeof req.body?.body === 'string' ? req.body.body.trim().slice(0, 1000) : '';
    const category = ['general', 'maintenance', 'release', 'security'].includes(req.body?.category)
      ? req.body.category
      : 'general';
    if (!title || !body) {
      res.status(400).json({ error: 'Announcement title and message are required.' });
      return;
    }
    const access = (req as any).ownerAccess as ResolvedOwnerAccess;
    const { data, error } = await supabase
      .from('app_announcements')
      .insert({ title, body, category, is_active: true, created_by: access.profileId })
      .select('*')
      .single();
    if (error) {
      res.status(isMissingTableOrColumnError(error) ? 503 : 400).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }
    await writeAuditLog(supabase, access, req.firebaseUser!, {
      action: 'announcement.created',
      targetType: 'app_announcement',
      targetId: String(data.id),
      category: 'config',
      details: { title, category },
      requestId: (req as any).requestId,
    });
    res.status(201).json({ announcement: data });
  });

  router.delete('/announcements/:id', requireAccess('announcements.manage'), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const id = String(req.params.id || '').trim();
    await supabase.from('app_announcements').delete().eq('id', id);
    await writeAuditLog(supabase, (req as any).ownerAccess, req.firebaseUser!, {
      action: 'announcement.deleted',
      targetType: 'app_announcement',
      targetId: id,
      category: 'config',
      requestId: (req as any).requestId,
    });
    res.json({ deleted: true });
  });

  // 12. NOTIFICATIONS BROADCAST
  router.post('/notifications/broadcast', requireAccess('notifications.send', true), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 100) : '';
    const body = typeof req.body?.body === 'string' ? req.body.body.trim().slice(0, 400) : '';
    if (!title || !body) {
      res.status(400).json({ error: 'Notification title and message are required.' });
      return;
    }
    const { data: users, error: uErr } = await supabase.from('profiles').select('id').limit(200);
    if (uErr || !Array.isArray(users) || users.length === 0) {
      res.status(400).json({ error: 'No target users found.' });
      return;
    }
    const rows = users.map((u: any) => ({
      user_id: u.id,
      type: 'system',
      title,
      body,
      is_read: false,
    }));
    const { error } = await supabase.from('notifications').insert(rows);
    if (error) {
      res.status(400).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }
    await writeAuditLog(supabase, (req as any).ownerAccess, req.firebaseUser!, {
      action: 'notifications.broadcast',
      targetType: 'notifications',
      category: 'admin',
      details: { title, recipientCount: rows.length },
      requestId: (req as any).requestId,
    });
    res.json({ sent: rows.length });
  });

  // 13. APP LOGS (filtered, paginated, sanitized, exportable)
  router.get('/logs/app', requireAccess('logs.view'), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.json({ logs: [], total: 0, page: 1, migration033Applied: false });
      return;
    }
    const severity = typeof req.query.severity === 'string' ? req.query.severity.toLowerCase().trim() : 'all';
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 64) : '';
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
    const fromDate = typeof req.query.from === 'string' && req.query.from.trim() ? req.query.from.trim() : '';
    const toDate = typeof req.query.to === 'string' && req.query.to.trim() ? req.query.to.trim() : '';

    let query = supabase
      .from('app_logs')
      .select('id, timestamp, category, severity, source_module, error_code, message, request_id', { count: 'exact' })
      .order('timestamp', { ascending: false })
      .range((page - 1) * limit, page * limit - 1);

    if (['info', 'warning', 'error', 'critical'].includes(severity)) query = query.eq('severity', severity);
    if (q) query = query.or(`message.ilike.%${q}%,source_module.ilike.%${q}%,error_code.ilike.%${q}%`);
    if (fromDate) query = query.gte('timestamp', fromDate);
    if (toDate) query = query.lte('timestamp', toDate);

    const { data, count, error } = await query;
    if (error) {
      res.json({ logs: [], total: 0, page, migration033Applied: !isMissingTableOrColumnError(error) });
      return;
    }
    res.json({
      logs: (data ?? []).map((l: any) => ({ ...l, message: sanitizeDiagnosticText(l.message) })),
      total: count ?? 0,
      page,
      limit,
      migration033Applied: true,
    });
  });

  router.get('/logs/app/export', requireAccess('logs.export'), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const format = req.query.format === 'json' ? 'json' : 'csv';
    const { data, error } = await supabase
      .from('app_logs')
      .select('timestamp, category, severity, source_module, error_code, message, request_id')
      .order('timestamp', { ascending: false })
      .limit(500);
    if (error) {
      res.status(isMissingTableOrColumnError(error) ? 503 : 500).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }
    const safeRows = (data ?? []).map((r: any) => ({ ...r, message: sanitizeDiagnosticText(r.message) }));

    await writeAuditLog(supabase, (req as any).ownerAccess, req.firebaseUser!, {
      action: 'logs.exported',
      targetType: 'app_logs',
      category: 'security',
      details: { format, rowCount: safeRows.length },
      requestId: (req as any).requestId,
    });

    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', 'attachment; filename="flick-chat-app-logs.json"');
      res.send(JSON.stringify(safeRows, null, 2));
      return;
    }

    const header = 'timestamp,category,severity,source_module,error_code,message,request_id';
    const lines = safeRows.map((r: any) =>
      [r.timestamp, r.category, r.severity, r.source_module, r.error_code ?? '', r.message, r.request_id ?? '']
        .map(csvCell)
        .join(',')
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="flick-chat-app-logs.csv"');
    res.send([header, ...lines].join('\n'));
  });

  // 14. SECURITY LOGS & 15. AUDIT HISTORY (append-only; NO delete route exists)
  router.get('/logs/security', requireAccess('security_logs.view'), async (_req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.json({ events: [], migration033Applied: false });
      return;
    }
    const { data, error } = await supabase
      .from('app_logs')
      .select('id, timestamp, category, severity, source_module, error_code, message, request_id')
      .eq('category', 'security')
      .order('timestamp', { ascending: false })
      .limit(100);
    if (error) {
      res.json({ events: [], migration033Applied: !isMissingTableOrColumnError(error) });
      return;
    }
    res.json({ events: data ?? [], migration033Applied: true });
  });

  router.get('/logs/audit', requireAccess('audit.view'), async (_req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.json({ logs: [], migration033Applied: false });
      return;
    }
    const { data, error } = await supabase
      .from('admin_audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) {
      res.json({ logs: [], migration033Applied: !isMissingTableOrColumnError(error) });
      return;
    }
    res.json({ logs: data ?? [], migration033Applied: true });
  });

  // 16. SYSTEM HEALTH, 18. INTEGRATIONS, 19. DATABASE, 20. BACKUPS, 21. OWNER SETTINGS
  router.get('/health', requireAccess('health.view'), async (_req: OwnerAuthenticatedRequest, res: Response) => {
    const mem = process.memoryUsage();
    const supabase = deps.resolveSupabaseAdmin();
    const t0 = Date.now();
    const dbCheck = supabase ? await safeCount(supabase, 'profiles') : { available: false, count: null };
    res.json({
      status: dbCheck.available ? 'healthy' : 'degraded',
      nodeVersion: process.version,
      uptimeSeconds: Math.round(process.uptime()),
      memoryMb: {
        rss: Math.round(mem.rss / (1024 * 1024)),
        heapUsed: Math.round(mem.heapUsed / (1024 * 1024)),
        heapTotal: Math.round(mem.heapTotal / (1024 * 1024)),
      },
      database: { connected: dbCheck.available, latencyMs: Date.now() - t0 },
      checkedAt: new Date().toISOString(),
    });
  });

  router.get('/integrations', requireAccess('integrations.view'), async (_req: OwnerAuthenticatedRequest, res: Response) => {
    res.json({
      integrations: [
        {
          id: 'supabase',
          name: 'Supabase Database & Realtime',
          configured: Boolean(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL),
          mode: process.env.SUPABASE_SERVICE_ROLE_KEY ? 'service_role_active' : 'limited',
        },
        {
          id: 'firebase_admin',
          name: 'Firebase Admin SDK',
          configured: deps.hasFirebaseAdminCredential ? deps.hasFirebaseAdminCredential() : false,
          mode: 'server_verified_tokens',
        },
        {
          id: 'unity_ads',
          name: 'Unity Rewarded Ads',
          configured: Boolean(process.env.UNITY_ANDROID_GAME_ID || '800554800'),
          mode: process.env.UNITY_LIVE_MONETIZATION_ENABLED === 'true' ? 'live' : 'test_mode',
        },
        {
          id: 'klipy',
          name: 'KLIPY GIF & Sticker API',
          configured: Boolean(process.env.KLIPY_API_KEY?.trim()),
          mode: process.env.KLIPY_API_KEY?.trim() ? 'configured' : 'not_configured',
        },
      ],
    });
  });

  router.get('/database', requireAccess('database.view'), async (_req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const tables = [
      'profiles',
      'conversations',
      'messages',
      'friendships',
      'notifications',
      'user_decorations',
      'coin_transactions',
      'daily_tasks',
      'chat_streaks',
      'admin_roles',
      'admin_panels',
      'app_config',
      'app_logs',
      'admin_audit_logs',
    ];
    const results = await Promise.all(
      tables.map(async (t) => {
        const c = await safeCount(supabase, t);
        return { table: t, available: c.available, rowCount: c.count };
      })
    );
    res.json({ tables: results, checkedAt: new Date().toISOString() });
  });

  router.get('/backups', requireAccess('backups.view'), async (_req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.json({ backups: [], migration033Applied: false });
      return;
    }
    const { data, error } = await supabase.from('backup_records').select('*').order('created_at', { ascending: false }).limit(20);
    if (error) {
      res.json({ backups: [], migration033Applied: !isMissingTableOrColumnError(error) });
      return;
    }
    res.json({ backups: data ?? [], migration033Applied: true });
  });

  router.post('/backups/snapshot', requireAccess('owner_settings.manage', true), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const [p, c, m] = await Promise.all([
      safeCount(supabase, 'profiles'),
      safeCount(supabase, 'conversations'),
      safeCount(supabase, 'messages'),
    ]);
    const access = (req as any).ownerAccess as ResolvedOwnerAccess;
    const { data, error } = await supabase
      .from('backup_records')
      .insert({
        backup_type: 'metadata_snapshot',
        status: 'completed',
        summary: { profiles: p.count, conversations: c.count, messages: m.count },
        created_by: access.profileId,
      })
      .select('*')
      .single();
    if (error) {
      res.status(isMissingTableOrColumnError(error) ? 503 : 400).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }
    await writeAuditLog(supabase, access, req.firebaseUser!, {
      action: 'backup.snapshot_recorded',
      targetType: 'backup_record',
      targetId: String(data.id),
      category: 'admin',
      details: data.summary,
      requestId: (req as any).requestId,
    });
    res.status(201).json({ backup: data });
  });

  router.get('/settings', requireAccess('owner_settings.manage', true), async (_req: OwnerAuthenticatedRequest, res: Response) => {
    res.json({
      ownerEmail: getConfiguredOwnerEmail(),
      ownerUidConfigured: Boolean(getConfiguredOwnerUid()),
      firebaseAdminReady: deps.hasFirebaseAdminCredential ? deps.hasFirebaseAdminCredential() : false,
      unityTestMode: process.env.UNITY_LIVE_MONETIZATION_ENABLED !== 'true',
      liveMonetizationEnabled: process.env.UNITY_LIVE_MONETIZATION_ENABLED === 'true',
    });
  });

  return router;
}
