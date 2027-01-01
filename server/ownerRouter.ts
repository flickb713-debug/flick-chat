import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  PERMISSION_CATALOG_BY_CATEGORY,
  PERMISSION_DEFINITIONS,
} from '../src/lib/ownerSettingsSchema.ts';
import { DEFAULT_AVATAR_DECORATIONS } from '../src/data/shopCatalog.ts';
import { isValidAnnouncementDownloadUrl } from '../src/lib/announcementUrl.ts';
import { SHARDS_PLAN_DEFINITIONS } from '../src/lib/shardsConfig.ts';
import {
  BOOST_ACQUIRE_COIN_COST,
  computeActiveBoostCountByServer,
  computeActiveBoostCountFromRows,
  computeServerBoostProgress,
} from '../src/lib/serverBoostConfig.ts';
import { attachOwnerExtensionRoutes } from './ownerExtensionRouter.ts';
import { attachOfficialBoardOwnerRoutes } from './officialBoardRouter.ts';
import { sendAnnouncementPushBatch, sendPushToUser } from './pushService.ts';
import { emitOfficialBotEvent } from './officialBotService.ts';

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
  'permissions',
  'custom_tags',
  'staff',
  'chats',
  'groups',
  'channels',
  'messages',
  'bans',
  'mutes',
  'friends',
  'media',
  'files',
  'app_settings',
  'security_settings',
  'activity_logs',
  'health',
  'performance',
  'analytics',
  'give_coins',
  'give_shards',
  'gift_history',
  'shard_plans',
  'transactions',
  'audit',
  'panels',
  'app_mgmt',
  'reports',
  'shop',
  'economy',
  'boosts',
  'subscriptions',
  'announcements',
  'notifications',
  'app_logs',
  'security_logs',
  'feature_flags',
  'api_status',
  'db_status',
  'backup',
  'owner_settings',
] as const;

export const OWNER_ONLY_MODULES = new Set<string>([
  'give_coins',
  'give_shards',
  'gift_history',
  'shard_plans',
  'transactions',
  'owner_settings',
  'app_settings',
  'security_settings',
]);

export type OwnerModuleId = (typeof OWNER_MODULES)[number];

export const PERMISSION_CATALOG: Record<string, string[]> = PERMISSION_CATALOG_BY_CATEGORY;

const ALL_PERMISSION_KEYS = PERMISSION_DEFINITIONS.map((d) => d.key);

const MODULE_PERMISSION_MAP: Record<OwnerModuleId, string> = {
  dashboard: 'dashboard.view',
  users: 'users.view',
  roles: 'roles.view',
  permissions: 'roles.view',
  custom_tags: 'tags.manage',
  staff: 'users.view',
  chats: 'chats.view',
  groups: 'groups.view',
  channels: 'channels.view',
  messages: 'messages.moderate',
  bans: 'users.ban',
  mutes: 'users.mute',
  friends: 'friends.manage',
  media: 'media.view',
  files: 'files.view',
  app_settings: 'owner_settings.manage',
  security_settings: 'security_settings.manage',
  activity_logs: 'logs.view',
  performance: 'performance.view',
  analytics: 'analytics.view',
  give_coins: 'economy.grant',
  give_shards: 'economy.grant',
  gift_history: 'economy.grant',
  shard_plans: 'shard_plans.manage',
  transactions: 'transactions.view',
  panels: 'panels.view',
  app_mgmt: 'app_mgmt.view',
  reports: 'reports.view',
  shop: 'shop.view',
  economy: 'economy.view',
  boosts: 'economy.view',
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

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9:_-]{8,128}$/;

function isValidUuid(raw: unknown): raw is string {
  return typeof raw === 'string' && UUID_RE.test(raw.trim());
}

function escapePostgrestLike(raw: string): string {
  return raw.replace(/[,()*%\\]/g, '').trim();
}

function isMissingRpcError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown };
  const code = typeof e.code === 'string' ? e.code : '';
  const msg = typeof e.message === 'string' ? e.message.toLowerCase() : '';
  return (
    code === '42883' ||
    code === 'PGRST202' ||
    msg.includes('could not find the function') ||
    msg.includes('function public.owner_adjust_user_')
  );
}

function parsePositiveInt(raw: unknown, max: number): number | null {
  if (typeof raw !== 'number' && typeof raw !== 'string') return null;
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 1 || num > max) return null;
  return num;
}

function parseNonNegativeInt(raw: unknown, max: number): number | null {
  if (raw === undefined || raw === null || raw === '') return 0;
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 0 || num > max) return null;
  return num;
}

function resolveIdempotencyKey(raw: unknown, fallbackPrefix: string): string | null {
  if (typeof raw === 'string' && raw.trim()) {
    const trimmed = raw.trim();
    return IDEMPOTENCY_KEY_RE.test(trimmed) ? trimmed : null;
  }
  return `${fallbackPrefix}_${crypto.randomUUID()}`;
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
        if (r.slug === 'owner') continue;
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

  // Derive modules permitted by explicit permission grants, stripping owner-only modules
  for (const mod of OWNER_MODULES) {
    if (OWNER_ONLY_MODULES.has(mod)) continue;
    const reqPerm = MODULE_PERMISSION_MAP[mod];
    if (permissions[reqPerm]) moduleSet.add(mod);
  }
  for (const lockedMod of OWNER_ONLY_MODULES) {
    moduleSet.delete(lockedMod);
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
        permissionDefinitions: access.isOwner || access.isPanelAdmin ? PERMISSION_DEFINITIONS : undefined,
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

  // 2. USER MANAGEMENT (strictly safe fields; email returned ONLY to verified owner)
  const buildUserSelect = (
    includeOwnerEmail: boolean,
    withModerationCols: boolean,
    withDisplayTagCols = true
  ) => {
    const cols = [
      'id',
      'username',
      'display_name',
      ...(includeOwnerEmail ? ['email'] : []),
      'avatar_url',
      'status',
      'app_role',
      'country',
      'country_code',
      'coins',
      'shards',
      'privacy_profile',
      'last_seen_at',
      'created_at',
      'updated_at',
    ];
    if (withModerationCols) {
      cols.push(
        'account_status',
        'suspended_at',
        'suspended_reason',
        'moderation_restrictions',
        'is_staff',
        'staff_badge_label',
        'staff_role_id',
        'ban_type',
        'ban_reason',
        'ban_expires_at',
        'muted_until',
        'muted_reason'
      );
      if (withDisplayTagCols) {
        cols.push(
          'display_tag_type',
          'display_tag_label',
          'display_tag_bg',
          'display_tag_color',
          'display_tag_icon',
          'display_tag_show_icon'
        );
      }
    }
    return cols.join(', ');
  };

  function stripSensitiveUserFields(
    row: Record<string, any>,
    isOwner: boolean,
    assignedRoles?: Array<Record<string, any>>
  ): Record<string, any> {
    const clean: Record<string, any> = {
      id: row.id,
      username: row.username ?? null,
      display_name: row.display_name ?? null,
      avatar_url: row.avatar_url ?? null,
      status: row.status ?? 'offline',
      app_role: row.app_role ?? 'user',
      country: row.country ?? null,
      country_code: row.country_code ?? null,
      coins: Number.isFinite(Number(row.coins)) ? Math.max(0, Number(row.coins)) : 0,
      shards: Number.isFinite(Number(row.shards)) ? Math.max(0, Number(row.shards)) : 0,
      privacy_profile: row.privacy_profile ?? 'public',
      last_seen_at: row.last_seen_at ?? null,
      created_at: row.created_at ?? null,
      updated_at: row.updated_at ?? null,
      account_status: row.account_status ?? 'active',
      suspended_at: row.suspended_at ?? null,
      suspended_reason: row.suspended_reason ?? null,
      moderation_restrictions: row.moderation_restrictions ?? {},
      is_staff: Boolean(row.is_staff),
      staff_badge_label: row.is_staff ? (row.staff_badge_label || 'STAFF TEAM') : null,
      staff_role_id: row.staff_role_id ?? null,
      display_tag_type: row.display_tag_type ?? 'none',
      display_tag_label: row.display_tag_label ?? null,
      display_tag_bg: row.display_tag_bg ?? null,
      display_tag_color: row.display_tag_color ?? null,
      display_tag_icon: row.display_tag_icon ?? null,
      display_tag_show_icon:
        typeof row.display_tag_show_icon === 'boolean' ? row.display_tag_show_icon : true,
      ban_type: row.ban_type ?? null,
      ban_reason: row.ban_reason ?? null,
      ban_expires_at: row.ban_expires_at ?? null,
      muted_until: row.muted_until ?? null,
      muted_reason: row.muted_reason ?? null,
      assigned_roles: assignedRoles ?? [],
    };
    if (isOwner) {
      clean.email = row.email ?? null;
    }
    return clean;
  }

  router.get('/users', requireAccess('users.view'), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const access = (req as any).ownerAccess as ResolvedOwnerAccess;
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim().replace(/^@+/, '').slice(0, 128) : '';
    const safeQ = escapePostgrestLike(rawQ);
    const exactId = isValidUuid(rawQ) ? rawQ : null;
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : 'all';
    const staffOnly = req.query.staffOnly === 'true';
    const page = Math.max(1, Math.min(1000, Number(req.query.page) || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    const from = (page - 1) * limit;
    const to = from + limit - 1;

    const runQuery = (withModerationCols: boolean, withDisplayTagCols = true) => {
      let query = supabase
        .from('profiles')
        .select(buildUserSelect(access.isOwner, withModerationCols, withDisplayTagCols), { count: 'exact' });

      if (withModerationCols && ['active', 'restricted', 'suspended', 'banned'].includes(statusFilter)) {
        query = query.eq('account_status', statusFilter);
      }
      if (withModerationCols && staffOnly) {
        query = query.eq('is_staff', true);
      }
      if (exactId) {
        query = query.eq('id', exactId);
      } else if (safeQ) {
        const clauses = [`username.ilike.%${safeQ}%`, `display_name.ilike.%${safeQ}%`];
        if (access.isOwner) clauses.push(`email.ilike.%${safeQ}%`);
        query = query.or(clauses.join(','));
      }
      return query.order('created_at', { ascending: false }).range(from, to);
    };

    let { data, error, count } = await runQuery(true, true);
    let migration033Applied = true;
    if (error && isMissingTableOrColumnError(error)) {
      const fbNoTag = await runQuery(true, false);
      data = fbNoTag.data as any;
      error = fbNoTag.error;
      count = fbNoTag.count;
      if (error && isMissingTableOrColumnError(error)) {
        migration033Applied = false;
        const fb = await runQuery(false, false);
        data = fb.data as any;
        error = fb.error;
        count = fb.count;
      }
    }

    if (error) {
      res.status(500).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }

    const userIds = (data ?? []).map((u: any) => String(u.id)).filter(Boolean);
    const rolesByUser = new Map<string, Array<Record<string, any>>>();
    if (userIds.length > 0) {
      const { data: assignRows } = await supabase
        .from('admin_role_assignments')
        .select('user_id, role_id, admin_roles(id, name, slug, permissions)')
        .in('user_id', userIds);
      for (const a of (assignRows ?? []) as Array<Record<string, any>>) {
        const uid = String(a.user_id || '');
        if (!uid || !a.admin_roles) continue;
        const arr = rolesByUser.get(uid) ?? [];
        arr.push(a.admin_roles);
        rolesByUser.set(uid, arr);
      }
    }

    const total = typeof count === 'number' ? count : (data?.length ?? 0);
    res.json({
      users: (data ?? []).map((row: any) =>
        stripSensitiveUserFields(row, access.isOwner, rolesByUser.get(String(row.id)) ?? [])
      ),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      migration033Applied,
    });
  });

  router.get('/users/:id', requireAccess('users.view'), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const access = (req as any).ownerAccess as ResolvedOwnerAccess;
    const userId = String(req.params.id || '').trim();
    if (!isValidUuid(userId)) {
      res.status(400).json({ error: 'Valid user UUID is required.' });
      return;
    }

    let { data: user, error } = await supabase
      .from('profiles')
      .select(buildUserSelect(access.isOwner, true, true))
      .eq('id', userId)
      .maybeSingle();
    if (error && isMissingTableOrColumnError(error)) {
      const fbNoTag = await supabase
        .from('profiles')
        .select(buildUserSelect(access.isOwner, true, false))
        .eq('id', userId)
        .maybeSingle();
      user = fbNoTag.data as any;
      error = fbNoTag.error;
      if (error && isMissingTableOrColumnError(error)) {
        const fb = await supabase
          .from('profiles')
          .select(buildUserSelect(access.isOwner, false, false))
          .eq('id', userId)
          .maybeSingle();
        user = fb.data as any;
        error = fb.error;
      }
    }
    if (error) {
      res.status(500).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const [modRes, reportRes, msgCount, groupCount, coinTxRes, shardTxRes, userRolesRes] = await Promise.all([
      supabase.from('user_moderation_events').select('id, action, reason, restrictions, created_at, actor_user_id').eq('user_id', userId).order('created_at', { ascending: false }).limit(20),
      supabase.from('reports').select('id, reason, status, created_at').eq('target_user_id', userId).order('created_at', { ascending: false }).limit(20),
      safeCount(supabase, 'messages', (q) => q.eq('sender_id', userId)),
      safeCount(supabase, 'conversation_members', (q) => q.eq('user_id', userId)),
      access.isOwner
        ? supabase.from('coin_transactions').select('id, amount, balance_before, balance_after, tx_type, source_type, source_id, metadata, created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(25)
        : Promise.resolve({ data: [], error: null } as any),
      access.isOwner
        ? supabase.from('shard_transactions').select('id, amount, balance_before, balance_after, tx_type, source_type, plan_id, reason, admin_uid, status, created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(25)
        : Promise.resolve({ data: [], error: null } as any),
      supabase.from('admin_role_assignments').select('role_id, admin_roles(id, name, slug, is_staff_role, badge_label, color)').eq('user_id', userId),
    ]);

    const assignedRoles = !userRolesRes.error && Array.isArray(userRolesRes.data)
      ? userRolesRes.data.map((r: any) => r.admin_roles).filter(Boolean)
      : [];

    const combinedTransactions = access.isOwner
      ? [
          ...(!coinTxRes.error && Array.isArray(coinTxRes.data)
            ? coinTxRes.data.map((tx: any) => ({
                id: `coin:${tx.id}`,
                rawId: tx.id,
                currency: 'coins',
                txType: tx.tx_type,
                coinAmount: Number(tx.amount),
                shardAmount: 0,
                balanceBefore: tx.balance_before,
                balanceAfter: tx.balance_after,
                reason: typeof tx.metadata?.reason === 'string' ? tx.metadata.reason : tx.source_type,
                adminUid: tx.metadata?.admin_uid ?? tx.source_id ?? null,
                status: tx.metadata?.status ?? 'completed',
                createdAt: tx.created_at,
              }))
            : []),
          ...(!shardTxRes.error && Array.isArray(shardTxRes.data)
            ? shardTxRes.data.map((tx: any) => ({
                id: `shard:${tx.id}`,
                rawId: tx.id,
                currency: 'shards',
                txType: tx.tx_type,
                coinAmount: 0,
                shardAmount: Number(tx.amount),
                balanceBefore: tx.balance_before,
                balanceAfter: tx.balance_after,
                reason: tx.reason || tx.source_type,
                adminUid: tx.admin_uid ?? null,
                status: tx.status ?? 'completed',
                planId: tx.plan_id ?? null,
                createdAt: tx.created_at,
              }))
            : []),
        ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 40)
      : [];

    res.json({
      user: stripSensitiveUserFields(user as Record<string, any>, access.isOwner, assignedRoles),
      moderationHistory: !modRes.error ? modRes.data ?? [] : [],
      reports: !reportRes.error ? reportRes.data ?? [] : [],
      transactions: combinedTransactions,
      activity: {
        messageCount: msgCount.available ? msgCount.count : null,
        groupCount: groupCount.available ? groupCount.count : null,
        lastSeenAt: (user as Record<string, any>).last_seen_at ?? null,
      },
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
    const isStaffRole = Boolean(req.body?.isStaffRole);
    const badgeLabel = isStaffRole
      ? (typeof req.body?.badgeLabel === 'string' && req.body.badgeLabel.trim() ? req.body.badgeLabel.trim().slice(0, 24) : 'STAFF TEAM')
      : null;
    const color = typeof req.body?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(req.body.color.trim())
      ? req.body.color.trim()
      : '#22C55E';

    let { data, error } = await supabase
      .from('admin_roles')
      .insert({
        name,
        slug,
        description,
        permissions,
        is_system: false,
        is_protected: false,
        is_staff_role: isStaffRole,
        badge_label: badgeLabel,
        color,
        created_by: access.profileId,
      })
      .select('*')
      .single();

    if (error && isMissingTableOrColumnError(error)) {
      const fb = await supabase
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
      data = fb.data;
      error = fb.error;
    }

    if (error) {
      res.status(isMissingTableOrColumnError(error) ? 503 : 400).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }

    await writeAuditLog(supabase, access, req.firebaseUser!, {
      action: 'role.created',
      targetType: 'admin_role',
      targetId: String(data.id),
      category: 'security',
      details: { name, slug, isStaffRole },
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
    if (existing.slug === 'owner') {
      res.status(403).json({ error: 'The protected Owner role cannot be modified.' });
      return;
    }

    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof req.body?.name === 'string' && req.body.name.trim()) patch.name = req.body.name.trim().slice(0, 64);
    if (typeof req.body?.description === 'string') patch.description = req.body.description.trim().slice(0, 240);
    if (typeof req.body?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(req.body.color.trim())) {
      patch.color = req.body.color.trim();
    }
    if (typeof req.body?.isStaffRole === 'boolean') {
      patch.is_staff_role = req.body.isStaffRole;
      patch.badge_label = req.body.isStaffRole
        ? (typeof req.body?.badgeLabel === 'string' && req.body.badgeLabel.trim() ? req.body.badgeLabel.trim().slice(0, 24) : 'STAFF TEAM')
        : null;
    }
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
    if (existing.is_protected || existing.slug === 'owner' || existing.slug === 'staff_team') {
      res.status(403).json({ error: 'Protected system roles cannot be deleted.' });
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
      ? req.body.permittedModules.filter(
          (m: unknown) =>
            typeof m === 'string' &&
            (OWNER_MODULES as readonly string[]).includes(m) &&
            !OWNER_ONLY_MODULES.has(m)
        )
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
        (m: unknown) =>
          typeof m === 'string' &&
          (OWNER_MODULES as readonly string[]).includes(m) &&
          !OWNER_ONLY_MODULES.has(m)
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
      .select('id, name, description, icon_url, is_public, created_by, created_at, updated_at')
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

  // 7. REPORTS & MODERATION (canonical tables: public.reports & public.support_requests)
  router.get('/reports', requireAccess('reports.view'), async (_req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const [groupRepRes, supportRes] = await Promise.all([
      supabase.from('reports').select('id, reporter_id, target_user_id, target_message_id, reason, status, created_at').order('created_at', { ascending: false }).limit(50),
      supabase.from('support_requests').select('id, user_id, category, subject, status, created_at').order('created_at', { ascending: false }).limit(50),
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
    if (!isValidUuid(reportId)) {
      res.status(400).json({ error: 'Valid report UUID is required.' });
      return;
    }
    const isSupport = req.body?.kind === 'support';
    const table = isSupport ? 'support_requests' : 'reports';
    const allowedStatuses = isSupport ? ['open', 'in_review', 'resolved'] : ['open', 'reviewed', 'resolved'];
    const rawStatus = typeof req.body?.status === 'string' ? req.body.status.trim().toLowerCase() : 'resolved';
    if (!allowedStatuses.includes(rawStatus)) {
      res.status(400).json({ error: `Invalid status. Allowed: ${allowedStatuses.join(', ')}` });
      return;
    }
    const { error } = await supabase.from(table).update({ status: rawStatus }).eq('id', reportId);
    if (error) {
      res.status(400).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }
    await writeAuditLog(supabase, (req as any).ownerAccess, req.firebaseUser!, {
      action: 'report.status_updated',
      targetType: table,
      targetId: reportId,
      category: 'moderation',
      details: { status: rawStatus },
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

  // 9. COINS, SHARDS & ECONOMY
  router.get('/economy', requireAccess('economy.view'), async (_req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const [txRes, shardTxRes, balRes] = await Promise.all([
      supabase.from('coin_transactions').select('id, user_id, amount, tx_type, source_type, created_at').order('created_at', { ascending: false }).limit(25),
      supabase.from('shard_transactions').select('id, user_id, amount, tx_type, source_type, created_at').order('created_at', { ascending: false }).limit(25),
      supabase.from('profiles').select('coins, shards').limit(500),
    ]);
    const rows = Array.isArray(balRes.data) ? balRes.data : [];
    const totalCoinsSampled = rows.reduce((sum, r: any) => sum + (Number.isFinite(Number(r.coins)) ? Math.max(0, Number(r.coins)) : 0), 0);
    const totalShardsSampled = rows.reduce((sum, r: any) => sum + (Number.isFinite(Number(r.shards)) ? Math.max(0, Number(r.shards)) : 0), 0);
    res.json({
      sampledAccounts: rows.length,
      totalCoinsSampled,
      totalShardsSampled,
      recentTransactions: !txRes.error ? txRes.data ?? [] : [],
      recentShardTransactions: !shardTxRes.error ? shardTxRes.data ?? [] : [],
    });
  });

  // Helper: execute atomic coin grant or deduct (RPC primary + safe CAS fallback)
  async function executeOwnerCoinAdjustment(params: {
    supabase: SupabaseClient;
    access: ResolvedOwnerAccess;
    fbUser: OwnerVerifiedUser;
    userId: string;
    signedAmount: number;
    reason: string;
    idempotencyKey: string;
    requestId: string;
  }): Promise<{ ok: true; replayed: boolean; transaction: Record<string, any> } | { ok: false; status: number; error: string }> {
    const { supabase, access, fbUser, userId, signedAmount, reason, idempotencyKey, requestId } = params;

    const rpcRes =
      typeof (supabase as any).rpc === 'function'
        ? await (supabase as any).rpc('owner_adjust_user_coins', {
            p_target_user_id: userId,
            p_amount: signedAmount,
            p_reason: reason,
            p_admin_user_id: access.profileId,
            p_admin_uid: fbUser.uid,
            p_idempotency_key: idempotencyKey,
          })
        : { data: null, error: { code: '42883', message: 'function public.owner_adjust_user_coins does not exist' } };

    if (!rpcRes.error && rpcRes.data) {
      const result = rpcRes.data as Record<string, any>;
      return {
        ok: true,
        replayed: Boolean(result.alreadyProcessed),
        transaction: {
          id: result.transactionId,
          userId: result.userId ?? userId,
          currency: 'coins',
          amount: Number(result.amount ?? signedAmount),
          balanceBefore: Number(result.balanceBefore ?? 0),
          balanceAfter: Number(result.balanceAfter ?? 0),
          status: result.status ?? 'completed',
          reason,
          createdAt: result.createdAt ?? new Date().toISOString(),
        },
      };
    }

    if (rpcRes.error && !isMissingRpcError(rpcRes.error) && !isMissingTableOrColumnError(rpcRes.error)) {
      const msg = rpcRes.error.message || '';
      if (msg.includes('USER_NOT_FOUND')) {
        return { ok: false, status: 404, error: 'Target user account not found.' };
      }
      if (msg.includes('NEGATIVE_BALANCE_NOT_ALLOWED')) {
        return { ok: false, status: 400, error: 'Transaction rejected: user coin balance cannot become negative.' };
      }
      return { ok: false, status: 400, error: sanitizeDiagnosticText(msg) };
    }

    // Fallback CAS path (supports test harnesses or pre-038 instances safely)
    const { data: existingTx } = await supabase
      .from('coin_transactions')
      .select('id, user_id, amount, balance_before, balance_after, created_at, metadata')
      .eq('idempotency_key', idempotencyKey)
      .maybeSingle();

    if (existingTx) {
      return {
        ok: true,
        replayed: true,
        transaction: {
          id: existingTx.id,
          userId: existingTx.user_id,
          currency: 'coins',
          amount: Number(existingTx.amount),
          balanceBefore: Number(existingTx.balance_before ?? 0),
          balanceAfter: Number(existingTx.balance_after ?? 0),
          status: 'completed',
          reason: String((existingTx as any).metadata?.reason || reason),
          createdAt: existingTx.created_at,
        },
      };
    }

    const { data: targetProfile, error: profErr } = await supabase
      .from('profiles')
      .select('id, coins')
      .eq('id', userId)
      .maybeSingle();

    if (profErr) {
      return { ok: false, status: 500, error: sanitizeDiagnosticText(profErr.message) };
    }
    if (!targetProfile) {
      return { ok: false, status: 404, error: 'Target user account not found.' };
    }

    const before = Math.max(0, Math.floor(Number((targetProfile as any).coins ?? 0)));
    const after = before + signedAmount;
    if (after < 0) {
      return {
        ok: false,
        status: 400,
        error: `Transaction rejected: cannot deduct ${Math.abs(signedAmount).toLocaleString()} coins from balance of ${before.toLocaleString()}.`,
      };
    }

    const nowIso = new Date().toISOString();
    const { data: updatedProfile, error: updErr } = await supabase
      .from('profiles')
      .update({ coins: after, updated_at: nowIso })
      .eq('id', userId)
      .eq('coins', before)
      .select('id, coins')
      .maybeSingle();

    if (updErr || !updatedProfile) {
      return { ok: false, status: 409, error: 'Concurrent balance update detected. Please retry.' };
    }

    const txId = crypto.randomUUID();
    await supabase.from('coin_transactions').insert({
      id: txId,
      user_id: userId,
      amount: signedAmount,
      balance_before: before,
      balance_after: after,
      tx_type: 'admin_adjustment',
      source_type: 'owner_panel',
      source_id: fbUser.uid,
      idempotency_key: idempotencyKey,
      metadata: {
        reason,
        admin_user_id: access.profileId,
        admin_uid: fbUser.uid,
        operation: signedAmount >= 0 ? 'grant' : 'deduct',
        status: 'completed',
      },
      created_at: nowIso,
    });

    await writeAuditLog(supabase, access, fbUser, {
      action: signedAmount >= 0 ? 'economy.coins_granted' : 'economy.coins_deducted',
      targetType: 'user',
      targetId: userId,
      category: 'economy',
      details: {
        amount: signedAmount,
        balanceBefore: before,
        balanceAfter: after,
        reason,
        transactionId: txId,
        idempotencyKey,
      },
      requestId,
    });

    return {
      ok: true,
      replayed: false,
      transaction: {
        id: txId,
        userId,
        currency: 'coins',
        amount: signedAmount,
        balanceBefore: before,
        balanceAfter: after,
        status: 'completed',
        reason,
        createdAt: nowIso,
      },
    };
  }

  // 9A. GIVE COINS (OWNER ONLY — atomic RPC + CAS fallback + idempotency + audit log)
  router.post('/economy/coins/grant', requireAccess('economy.grant', true), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const access = (req as any).ownerAccess as ResolvedOwnerAccess;
    const userId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
    const amount = parsePositiveInt(req.body?.amount, 10_000_000);
    const reason = typeof req.body?.reason === 'string' ? sanitizeDiagnosticText(req.body.reason.trim()).slice(0, 300) : '';
    const idempotencyKey = resolveIdempotencyKey(req.body?.idempotencyKey, 'owner_coin_grant');

    if (!isValidUuid(userId)) {
      res.status(400).json({ error: 'Valid target user ID is required.' });
      return;
    }
    if (!amount) {
      res.status(400).json({ error: 'Amount must be a positive whole number between 1 and 10,000,000.' });
      return;
    }
    if (!idempotencyKey) {
      res.status(400).json({ error: 'Invalid idempotency key format.' });
      return;
    }

    const result = await executeOwnerCoinAdjustment({
      supabase,
      access,
      fbUser: req.firebaseUser!,
      userId,
      signedAmount: amount,
      reason: reason || 'Granted by verified owner',
      idempotencyKey,
      requestId: (req as any).requestId,
    });

    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    if (!result.replayed) {
      const senderName = req.firebaseUser?.name?.trim() || 'FLICK CHAT Owner';
      try {
        await supabase.from('notifications').insert({
          user_id: userId,
          actor_id: access.profileId,
          type: 'system',
          title: `Received ${amount.toLocaleString()} Coins`,
          body: reason || 'The FLICK CHAT team credited coins to your account.',
          metadata: {
            currency: 'coins',
            amount,
            balance_after: result.transaction.balanceAfter,
            sender_name: senderName,
            transaction_id: result.transaction.id,
            idempotency_key: idempotencyKey,
            reason: reason || 'Granted by verified owner',
          },
        });
      } catch {
        // Non-blocking user notification
      }
      void sendPushToUser(
        supabase,
        {
          recipientId: userId,
          actorId: access.profileId,
          category: 'system',
          channelId: 'flick_general',
          title: `Received ${amount.toLocaleString()} Coins`,
          body: `${senderName}: ${reason || 'Coins were credited to your balance.'}`,
          data: {
            url: '/?open=coins',
            currency: 'coins',
            amount: String(amount),
            balance_after: String(result.transaction.balanceAfter),
            transaction_id: String(result.transaction.id || ''),
          },
        },
        { hasFirebaseAdminCredential: deps.hasFirebaseAdminCredential?.() }
      ).catch(() => undefined);
    }

    res.status(result.replayed ? 200 : 201).json({
      ok: true,
      replayed: result.replayed,
      deliveryStatus: 'delivered',
      transaction: result.transaction,
    });
  });

  // 9A-2. DEDUCT COINS (OWNER ONLY — prevents negative balance + atomic ledger + audit log)
  router.post('/economy/coins/deduct', requireAccess('economy.grant', true), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const access = (req as any).ownerAccess as ResolvedOwnerAccess;
    const userId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
    const amount = parsePositiveInt(req.body?.amount, 10_000_000);
    const reason = typeof req.body?.reason === 'string' ? sanitizeDiagnosticText(req.body.reason.trim()).slice(0, 300) : '';
    const idempotencyKey = resolveIdempotencyKey(req.body?.idempotencyKey, 'owner_coin_deduct');

    if (!isValidUuid(userId)) {
      res.status(400).json({ error: 'Valid target user ID is required.' });
      return;
    }
    if (!amount) {
      res.status(400).json({ error: 'Deduction amount must be a positive whole number between 1 and 10,000,000.' });
      return;
    }
    if (!reason || reason.length < 2) {
      res.status(400).json({ error: 'A clear reason is required when deducting user coins.' });
      return;
    }
    if (!idempotencyKey) {
      res.status(400).json({ error: 'Invalid idempotency key format.' });
      return;
    }

    const result = await executeOwnerCoinAdjustment({
      supabase,
      access,
      fbUser: req.firebaseUser!,
      userId,
      signedAmount: -amount,
      reason,
      idempotencyKey,
      requestId: (req as any).requestId,
    });

    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    if (!result.replayed) {
      const senderName = req.firebaseUser?.name?.trim() || 'FLICK CHAT Owner';
      try {
        await supabase.from('notifications').insert({
          user_id: userId,
          actor_id: access.profileId,
          type: 'system',
          title: `${amount.toLocaleString()} Coins Deducted`,
          body: reason,
          metadata: {
            currency: 'coins',
            amount: -amount,
            balance_after: result.transaction.balanceAfter,
            sender_name: senderName,
            transaction_id: result.transaction.id,
            idempotency_key: idempotencyKey,
            reason,
          },
        });
      } catch {
        // Non-blocking notification
      }
      void sendPushToUser(
        supabase,
        {
          recipientId: userId,
          actorId: access.profileId,
          category: 'system',
          channelId: 'flick_general',
          title: `${amount.toLocaleString()} Coins Deducted`,
          body: reason,
          data: {
            url: '/?open=coins',
            currency: 'coins',
            amount: String(-amount),
            balance_after: String(result.transaction.balanceAfter),
            transaction_id: String(result.transaction.id || ''),
          },
        },
        { hasFirebaseAdminCredential: deps.hasFirebaseAdminCredential?.() }
      ).catch(() => undefined);
    }

    res.status(result.replayed ? 200 : 201).json({
      ok: true,
      replayed: result.replayed,
      deliveryStatus: 'delivered',
      transaction: result.transaction,
    });
  });

  // 9A-3. COIN TRANSACTION REPORTS SUMMARY (OWNER ONLY)
  router.get('/economy/coins/report', requireAccess('transactions.view', true), async (_req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const [profilesRes, txRes] = await Promise.all([
      supabase.from('profiles').select('id, coins').limit(1000),
      supabase
        .from('coin_transactions')
        .select('id, user_id, amount, balance_before, balance_after, tx_type, source_type, metadata, created_at')
        .order('created_at', { ascending: false })
        .limit(500),
    ]);

    const profiles = Array.isArray(profilesRes.data) ? profilesRes.data : [];
    const transactions = Array.isArray(txRes.data) ? txRes.data : [];

    const totalCirculation = profiles.reduce((acc, p: any) => {
      const val = Number(p.coins ?? 0);
      return acc + (Number.isFinite(val) && val > 0 ? val : 0);
    }, 0);

    let creditsTotal = 0;
    let debitsTotal = 0;
    let adminGrantsTotal = 0;
    let adminDeductsTotal = 0;
    let rewardsTotal = 0;
    let purchasesTotal = 0;
    const byType: Record<string, { count: number; totalAmount: number }> = {};

    for (const tx of transactions as Array<Record<string, any>>) {
      const amt = Number(tx.amount ?? 0);
      const tType = String(tx.tx_type || 'unknown');
      if (!byType[tType]) byType[tType] = { count: 0, totalAmount: 0 };
      byType[tType].count += 1;
      byType[tType].totalAmount += amt;

      if (amt >= 0) creditsTotal += amt;
      else debitsTotal += Math.abs(amt);

      if (tType === 'admin_adjustment') {
        if (amt >= 0) adminGrantsTotal += amt;
        else adminDeductsTotal += Math.abs(amt);
      } else if (tType === 'rewarded_ad' || tType === 'daily_task' || tType === 'daily_bonus') {
        if (amt > 0) rewardsTotal += amt;
      } else if (tType === 'shop_purchase' || tType === 'shop_gift') {
        purchasesTotal += Math.abs(amt);
      }
    }

    res.json({
      report: {
        totalUsers: profiles.length,
        totalCirculation,
        creditsTotal,
        debitsTotal,
        netFlow: creditsTotal - debitsTotal,
        transactionsCount: transactions.length,
        adminGrantsTotal,
        adminDeductsTotal,
        rewardsTotal,
        purchasesTotal,
        byType,
      },
      recentTransactions: transactions.slice(0, 50),
    });
  });

  // 9B. GIVE SHARDS (OWNER ONLY — atomic RPC + CAS fallback + idempotency + push + audit log)
  router.post('/economy/shards/grant', requireAccess('economy.grant', true), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const access = (req as any).ownerAccess as ResolvedOwnerAccess;
    const userId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
    const amount = parsePositiveInt(req.body?.amount, 10_000_000);
    const reason = typeof req.body?.reason === 'string' ? sanitizeDiagnosticText(req.body.reason.trim()).slice(0, 300) : '';
    const safeReason = reason || 'Granted by verified owner';
    const idempotencyKey = resolveIdempotencyKey(req.body?.idempotencyKey, 'owner_shard');
    const requestId = (req as any).requestId;

    if (!isValidUuid(userId)) {
      res.status(400).json({ error: 'Valid target user ID is required.' });
      return;
    }
    if (!amount) {
      res.status(400).json({ error: 'Shard amount must be a positive whole number between 1 and 10,000,000.' });
      return;
    }
    if (!idempotencyKey) {
      res.status(400).json({ error: 'Invalid idempotency key format.' });
      return;
    }

    const rpcRes =
      typeof (supabase as any).rpc === 'function'
        ? await (supabase as any).rpc('owner_adjust_user_shards', {
            p_target_user_id: userId,
            p_amount: amount,
            p_reason: safeReason,
            p_admin_user_id: access.profileId,
            p_admin_uid: req.firebaseUser!.uid,
            p_idempotency_key: idempotencyKey,
            p_tx_type: 'admin_adjustment',
            p_plan_id: null,
            p_source_type: 'owner_panel',
          })
        : { data: null, error: { code: '42883', message: 'function public.owner_adjust_user_shards does not exist' } };

    let replayed = false;
    let txPayload: Record<string, any> | null = null;

    if (!rpcRes.error && rpcRes.data) {
      const result = rpcRes.data as Record<string, any>;
      replayed = Boolean(result.alreadyProcessed);
      txPayload = {
        id: result.transactionId,
        userId: result.userId ?? userId,
        currency: 'shards',
        amount: Number(result.amount ?? amount),
        balanceBefore: Number(result.balanceBefore ?? 0),
        balanceAfter: Number(result.balanceAfter ?? 0),
        status: result.status ?? 'completed',
        reason: safeReason,
        createdAt: result.createdAt ?? new Date().toISOString(),
      };
    } else if (rpcRes.error && !isMissingRpcError(rpcRes.error) && !isMissingTableOrColumnError(rpcRes.error)) {
      const msg = rpcRes.error.message || '';
      if (msg.includes('USER_NOT_FOUND')) {
        res.status(404).json({ error: 'Target user account not found.' });
        return;
      }
      if (msg.includes('NEGATIVE_BALANCE_NOT_ALLOWED')) {
        res.status(400).json({ error: 'Transaction rejected: balance cannot become negative.' });
        return;
      }
      res.status(400).json({ error: sanitizeDiagnosticText(msg) });
      return;
    } else {
      // Safe atomic CAS fallback when migration 038 RPC is absent
      const { data: existingShardTx } = await supabase
        .from('shard_transactions')
        .select('id, user_id, amount, balance_before, balance_after, status, reason, created_at')
        .eq('idempotency_key', idempotencyKey)
        .maybeSingle();

      if (existingShardTx) {
        replayed = true;
        txPayload = {
          id: existingShardTx.id,
          userId: existingShardTx.user_id,
          currency: 'shards',
          amount: Number(existingShardTx.amount),
          balanceBefore: Number(existingShardTx.balance_before ?? 0),
          balanceAfter: Number(existingShardTx.balance_after ?? 0),
          status: existingShardTx.status ?? 'completed',
          reason: String(existingShardTx.reason || safeReason),
          createdAt: existingShardTx.created_at,
        };
      } else {
        const { data: targetProfile, error: profErr } = await supabase
          .from('profiles')
          .select('id, shards')
          .eq('id', userId)
          .maybeSingle();

        if (profErr) {
          res.status(500).json({ error: sanitizeDiagnosticText(profErr.message) });
          return;
        }
        if (!targetProfile) {
          res.status(404).json({ error: 'Target user account not found.' });
          return;
        }

        const before = Math.max(0, Math.floor(Number((targetProfile as any).shards ?? 0)));
        const after = before + amount;
        const nowIso = new Date().toISOString();

        const { data: updatedProfile, error: updErr } = await supabase
          .from('profiles')
          .update({ shards: after, updated_at: nowIso })
          .eq('id', userId)
          .eq('shards', before)
          .select('id, shards')
          .maybeSingle();

        if (updErr || !updatedProfile) {
          res.status(409).json({ error: 'Concurrent shard balance update detected. Please retry.' });
          return;
        }

        const txId = crypto.randomUUID();
        try {
          await supabase.from('shard_transactions').insert({
            id: txId,
            user_id: userId,
            amount,
            balance_before: before,
            balance_after: after,
            tx_type: 'admin_adjustment',
            source_type: 'owner_panel',
            reason: safeReason,
            admin_uid: req.firebaseUser!.uid,
            idempotency_key: idempotencyKey,
            status: 'completed',
            created_at: nowIso,
          });
        } catch {
          // Non-blocking if shard_transactions table has not been migrated yet
        }

        await writeAuditLog(supabase, access, req.firebaseUser!, {
          action: 'economy.shards_granted',
          targetType: 'user',
          targetId: userId,
          category: 'economy',
          details: {
            amount,
            balanceBefore: before,
            balanceAfter: after,
            reason: safeReason,
            transactionId: txId,
            idempotencyKey,
          },
          requestId,
        });

        txPayload = {
          id: txId,
          userId,
          currency: 'shards',
          amount,
          balanceBefore: before,
          balanceAfter: after,
          status: 'completed',
          reason: safeReason,
          createdAt: nowIso,
        };
      }
    }

    if (!replayed && txPayload) {
      const senderName = req.firebaseUser?.name?.trim() || 'FLICK CHAT Owner';
      try {
        await supabase.from('notifications').insert({
          user_id: userId,
          actor_id: access.profileId,
          type: 'system',
          title: `Received ${amount.toLocaleString()} Shards`,
          body: reason || 'The FLICK CHAT team credited shards to your account.',
          metadata: {
            currency: 'shards',
            amount,
            balance_after: txPayload.balanceAfter,
            sender_name: senderName,
            transaction_id: txPayload.id,
            idempotency_key: idempotencyKey,
            reason: safeReason,
          },
        });
      } catch {
        // Non-blocking user notification
      }
      void sendPushToUser(
        supabase,
        {
          recipientId: userId,
          actorId: access.profileId,
          category: 'system',
          channelId: 'flick_general',
          title: `Received ${amount.toLocaleString()} Shards`,
          body: `${senderName}: ${reason || 'Shards were credited to your balance.'}`,
          data: {
            url: '/?open=shards',
            currency: 'shards',
            amount: String(amount),
            balance_after: String(txPayload.balanceAfter),
            transaction_id: String(txPayload.id || ''),
          },
        },
        { hasFirebaseAdminCredential: deps.hasFirebaseAdminCredential?.() }
      ).catch(() => undefined);
    }

    res.status(replayed ? 200 : 201).json({
      ok: true,
      replayed,
      deliveryStatus: 'delivered',
      transaction: txPayload,
    });
  });

  // 9C. SHARDS REWARD PLANS MANAGEMENT (OWNER ONLY)
  router.get('/shard-plans', requireAccess('shard_plans.manage', true), async (_req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const { data, error } = await supabase
      .from('shard_reward_plans')
      .select('id, name, description, shards_amount, bonus_shards, display_order, is_active, created_by, created_at, updated_at')
      .order('display_order', { ascending: true })
      .order('created_at', { ascending: false });
    if (error) {
      if (isMissingTableOrColumnError(error)) {
        res.json({ plans: [], migration038Applied: false });
        return;
      }
      res.status(500).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }
    res.json({ plans: data ?? [], migration038Applied: true });
  });

  router.post('/shard-plans', requireAccess('shard_plans.manage', true), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 80) : '';
    const description = typeof req.body?.description === 'string' ? sanitizeDiagnosticText(req.body.description.trim()).slice(0, 400) : '';
    const shardsAmount = parsePositiveInt(req.body?.shards_amount ?? req.body?.shardsAmount, 10_000_000);
    const bonusShards = parseNonNegativeInt(req.body?.bonus_shards ?? req.body?.bonusShards, 10_000_000);
    const displayOrder = Number.isInteger(Number(req.body?.display_order ?? req.body?.displayOrder))
      ? Number(req.body?.display_order ?? req.body?.displayOrder)
      : 0;
    const isActive = typeof (req.body?.is_active ?? req.body?.isActive) === 'boolean'
      ? Boolean(req.body?.is_active ?? req.body?.isActive)
      : true;

    if (name.length < 2) {
      res.status(400).json({ error: 'Plan name must be at least 2 characters.' });
      return;
    }
    if (!shardsAmount) {
      res.status(400).json({ error: 'Shard quantity must be a positive whole number.' });
      return;
    }
    if (bonusShards === null) {
      res.status(400).json({ error: 'Bonus shards must be a non-negative whole number.' });
      return;
    }

    const access = (req as any).ownerAccess as ResolvedOwnerAccess;
    const { data, error } = await supabase
      .from('shard_reward_plans')
      .insert({
        name,
        description,
        shards_amount: shardsAmount,
        bonus_shards: bonusShards,
        display_order: displayOrder,
        is_active: isActive,
        created_by: access.profileId,
      })
      .select('id, name, description, shards_amount, bonus_shards, display_order, is_active, created_by, created_at, updated_at')
      .single();

    if (error) {
      res.status(isMissingTableOrColumnError(error) ? 503 : 400).json({
        error: isMissingTableOrColumnError(error)
          ? 'Apply supabase/migrations/038_owner_economy_and_shard_plans.sql in Supabase SQL Editor first.'
          : sanitizeDiagnosticText(error.message),
        migration038Missing: isMissingTableOrColumnError(error),
      });
      return;
    }

    await writeAuditLog(supabase, access, req.firebaseUser!, {
      action: 'shard_plan.created',
      targetType: 'shard_reward_plan',
      targetId: String(data.id),
      category: 'economy',
      details: { name, shards_amount: shardsAmount, bonus_shards: bonusShards, display_order: displayOrder, is_active: isActive },
      requestId: (req as any).requestId,
    });

    res.status(201).json({ plan: data });
  });

  router.patch('/shard-plans/:id', requireAccess('shard_plans.manage', true), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const planId = String(req.params.id || '').trim();
    if (!isValidUuid(planId)) {
      res.status(400).json({ error: 'Valid plan UUID is required.' });
      return;
    }
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof req.body?.name === 'string') {
      const n = req.body.name.trim().slice(0, 80);
      if (n.length < 2) {
        res.status(400).json({ error: 'Plan name must be at least 2 characters.' });
        return;
      }
      patch.name = n;
    }
    if (typeof req.body?.description === 'string') {
      patch.description = sanitizeDiagnosticText(req.body.description.trim()).slice(0, 400);
    }
    if (req.body?.shards_amount !== undefined || req.body?.shardsAmount !== undefined) {
      const amt = parsePositiveInt(req.body?.shards_amount ?? req.body?.shardsAmount, 10_000_000);
      if (!amt) {
        res.status(400).json({ error: 'Shard quantity must be a positive whole number.' });
        return;
      }
      patch.shards_amount = amt;
    }
    if (req.body?.bonus_shards !== undefined || req.body?.bonusShards !== undefined) {
      const bonus = parseNonNegativeInt(req.body?.bonus_shards ?? req.body?.bonusShards, 10_000_000);
      if (bonus === null) {
        res.status(400).json({ error: 'Bonus shards must be a non-negative whole number.' });
        return;
      }
      patch.bonus_shards = bonus;
    }
    if (req.body?.display_order !== undefined || req.body?.displayOrder !== undefined) {
      const ord = Number(req.body?.display_order ?? req.body?.displayOrder);
      if (!Number.isInteger(ord)) {
        res.status(400).json({ error: 'Display order must be a whole number.' });
        return;
      }
      patch.display_order = ord;
    }
    if (typeof (req.body?.is_active ?? req.body?.isActive) === 'boolean') {
      patch.is_active = Boolean(req.body?.is_active ?? req.body?.isActive);
    }

    const { data, error } = await supabase
      .from('shard_reward_plans')
      .update(patch)
      .eq('id', planId)
      .select('id, name, description, shards_amount, bonus_shards, display_order, is_active, created_by, created_at, updated_at')
      .single();

    if (error) {
      res.status(isMissingTableOrColumnError(error) ? 503 : 400).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }

    await writeAuditLog(supabase, (req as any).ownerAccess, req.firebaseUser!, {
      action: 'shard_plan.updated',
      targetType: 'shard_reward_plan',
      targetId: planId,
      category: 'economy',
      details: patch,
      requestId: (req as any).requestId,
    });

    res.json({ plan: data });
  });

  router.delete('/shard-plans/:id', requireAccess('shard_plans.manage', true), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const planId = String(req.params.id || '').trim();
    if (!isValidUuid(planId)) {
      res.status(400).json({ error: 'Valid plan UUID is required.' });
      return;
    }
    const { error } = await supabase.from('shard_reward_plans').delete().eq('id', planId);
    if (error) {
      res.status(isMissingTableOrColumnError(error) ? 503 : 400).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }
    await writeAuditLog(supabase, (req as any).ownerAccess, req.firebaseUser!, {
      action: 'shard_plan.deleted',
      targetType: 'shard_reward_plan',
      targetId: planId,
      category: 'economy',
      details: {},
      requestId: (req as any).requestId,
    });
    res.json({ ok: true });
  });

  router.post('/shard-plans/:id/assign', requireAccess('shard_plans.manage', true), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const access = (req as any).ownerAccess as ResolvedOwnerAccess;
    const planId = String(req.params.id || '').trim();
    const userId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
    const customReason = typeof req.body?.reason === 'string' ? sanitizeDiagnosticText(req.body.reason.trim()).slice(0, 260) : '';
    const idempotencyKey = resolveIdempotencyKey(req.body?.idempotencyKey, 'shard_plan');

    if (!isValidUuid(planId) || !isValidUuid(userId)) {
      res.status(400).json({ error: 'Valid plan ID and target user ID are required.' });
      return;
    }
    if (!idempotencyKey) {
      res.status(400).json({ error: 'Invalid idempotency key format.' });
      return;
    }

    const { data: plan, error: planErr } = await supabase
      .from('shard_reward_plans')
      .select('id, name, shards_amount, bonus_shards, is_active')
      .eq('id', planId)
      .maybeSingle();

    if (planErr) {
      res.status(isMissingTableOrColumnError(planErr) ? 503 : 500).json({
        error: isMissingTableOrColumnError(planErr)
          ? 'Apply supabase/migrations/038_owner_economy_and_shard_plans.sql in Supabase SQL Editor first.'
          : sanitizeDiagnosticText(planErr.message),
      });
      return;
    }
    if (!plan) {
      res.status(404).json({ error: 'Shard plan not found.' });
      return;
    }
    const totalShards = Math.max(0, Number(plan.shards_amount)) + Math.max(0, Number(plan.bonus_shards));
    if (totalShards < 1) {
      res.status(400).json({ error: 'Shard plan reward amount must be greater than zero.' });
      return;
    }

    const effectiveReason = customReason || `Assigned shard plan: ${plan.name}`;
    const { data, error } = await supabase.rpc('owner_adjust_user_shards', {
      p_target_user_id: userId,
      p_amount: totalShards,
      p_reason: effectiveReason,
      p_admin_user_id: access.profileId,
      p_admin_uid: req.firebaseUser!.uid,
      p_idempotency_key: idempotencyKey,
      p_tx_type: 'plan_reward',
      p_plan_id: plan.id,
      p_source_type: 'shard_plan',
    });

    if (error) {
      if (isMissingRpcError(error) || isMissingTableOrColumnError(error)) {
        res.status(503).json({
          error: 'Apply supabase/migrations/038_owner_economy_and_shard_plans.sql in Supabase SQL Editor first.',
          migration038Missing: true,
        });
        return;
      }
      if ((error.message || '').includes('USER_NOT_FOUND')) {
        res.status(404).json({ error: 'Target user account not found.' });
        return;
      }
      res.status(400).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }

    const result = (data ?? {}) as Record<string, any>;
    const replayed = Boolean(result.alreadyProcessed);

    if (!replayed) {
      try {
        await supabase.from('notifications').insert({
          user_id: userId,
          actor_id: access.profileId,
          type: 'system',
          title: `Received Shard Plan: ${plan.name}`,
          body: `${totalShards.toLocaleString()} shards (${Number(plan.shards_amount).toLocaleString()} base + ${Number(plan.bonus_shards).toLocaleString()} bonus) were credited to your account.`,
        });
      } catch {
        // Non-blocking notification
      }
    }

    res.status(replayed ? 200 : 201).json({
      ok: true,
      replayed,
      plan: { id: plan.id, name: plan.name, shards_amount: plan.shards_amount, bonus_shards: plan.bonus_shards, totalShards },
      transaction: {
        id: result.transactionId,
        userId: result.userId ?? userId,
        currency: 'shards',
        amount: Number(result.amount ?? totalShards),
        balanceBefore: Number(result.balanceBefore ?? 0),
        balanceAfter: Number(result.balanceAfter ?? 0),
        status: result.status ?? 'completed',
        reason: effectiveReason,
        createdAt: result.createdAt ?? new Date().toISOString(),
      },
    });
  });

  // 9C-2. OWNER GIFT SHARDS PLAN SYSTEM (LIST PLANS, GIFT PLAN, GIFT HISTORY, REVOKE)
  router.get('/shards-gift-plans', requireAccess('economy.grant', true), async (_req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const [subPlansRes, rewardPlansRes] = await Promise.all([
      supabase
        .from('shards_plans')
        .select('plan_id, tier, billing_cycle, name, duration_label, duration_days, shards_amount, benefits, is_active')
        .eq('is_active', true)
        .order('tier', { ascending: false }),
      supabase
        .from('shard_reward_plans')
        .select('id, name, description, tier, shards_amount, bonus_shards, duration_days, benefits, display_order, is_active')
        .eq('is_active', true)
        .order('display_order', { ascending: true }),
    ]);

    const plans: Array<Record<string, unknown>> = [];
    if (!subPlansRes.error && Array.isArray(subPlansRes.data) && subPlansRes.data.length > 0) {
      for (const p of subPlansRes.data as any[]) {
        plans.push({
          planSource: 'subscription_plan',
          planId: p.plan_id,
          name: p.name,
          description: `${p.duration_label || 'Subscription'} · ${Number(p.shards_amount ?? 0).toLocaleString()} Shards + Plan Perks`,
          tier: p.tier === 'basic' ? 'basic' : 'shards',
          shardsQuantity: Number(p.shards_amount ?? 0),
          durationDays: p.duration_days ?? (p.billing_cycle === 'yearly' ? 365 : 30),
          durationLabel: p.duration_label || (p.billing_cycle === 'yearly' ? '1 year' : '1 month'),
          benefits: Array.isArray(p.benefits) ? p.benefits : [],
          isActive: Boolean(p.is_active),
        });
      }
    } else {
      for (const def of SHARDS_PLAN_DEFINITIONS) {
        plans.push({
          planSource: 'subscription_plan',
          planId: def.planId,
          name: def.name,
          description: `${def.durationLabel} · ${def.defaultShardsAmount.toLocaleString()} Shards + ${def.tier === 'shards' ? 'Full' : 'Basic'} Plan Perks`,
          tier: def.tier,
          shardsQuantity: def.defaultShardsAmount,
          durationDays: def.durationDays,
          durationLabel: def.durationLabel,
          benefits: def.benefits,
          isActive: true,
        });
      }
    }

    if (!rewardPlansRes.error && Array.isArray(rewardPlansRes.data)) {
      for (const rp of rewardPlansRes.data as any[]) {
        const totalQty = Math.max(0, Number(rp.shards_amount ?? 0)) + Math.max(0, Number(rp.bonus_shards ?? 0));
        const durDays = typeof rp.duration_days === 'number' && rp.duration_days > 0 ? rp.duration_days : null;
        plans.push({
          planSource: 'reward_plan',
          planId: String(rp.id),
          name: rp.name,
          description: rp.description || `${totalQty.toLocaleString()} Shards Pack`,
          tier: rp.tier === 'basic' || rp.tier === 'shards' ? rp.tier : 'none',
          shardsQuantity: totalQty,
          durationDays: durDays,
          durationLabel: durDays ? `${durDays} days` : 'One-time Grant',
          benefits:
            Array.isArray(rp.benefits) && rp.benefits.length > 0
              ? rp.benefits
              : [`${totalQty.toLocaleString()} Total Shards (${Number(rp.shards_amount ?? 0).toLocaleString()} + ${Number(rp.bonus_shards ?? 0).toLocaleString()} bonus)`],
          isActive: Boolean(rp.is_active),
        });
      }
    }

    res.json({ plans });
  });

  router.post('/shards-gifts', requireAccess('economy.grant', true), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const access = (req as any).ownerAccess as ResolvedOwnerAccess;
    const recipientUserId = typeof req.body?.recipientUserId === 'string' ? req.body.recipientUserId.trim() : '';
    const planSource = req.body?.planSource === 'reward_plan' ? 'reward_plan' : req.body?.planSource === 'subscription_plan' ? 'subscription_plan' : '';
    const planId = typeof req.body?.planId === 'string' ? req.body.planId.trim() : '';
    const giftMessage = typeof req.body?.giftMessage === 'string' ? sanitizeDiagnosticText(req.body.giftMessage.trim()).slice(0, 500) : '';
    const idempotencyKey = resolveIdempotencyKey(req.body?.idempotencyKey, 'owner_gift');

    if (!isValidUuid(recipientUserId)) {
      res.status(400).json({ error: 'Valid recipient user UUID is required.' });
      return;
    }
    if (!planSource || !planId) {
      res.status(400).json({ error: 'Select a valid Shards Plan to gift.' });
      return;
    }
    if (!idempotencyKey) {
      res.status(400).json({ error: 'Invalid idempotency key format.' });
      return;
    }

    let ownerDisplayLabel = req.firebaseUser?.name?.trim() || 'Owner';
    if (access.profileId) {
      const { data: ownerProf } = await supabase
        .from('profiles')
        .select('username, display_name')
        .eq('id', access.profileId)
        .maybeSingle();
      if (ownerProf?.display_name || ownerProf?.username) {
        ownerDisplayLabel = ownerProf.display_name || ownerProf.username;
      }
    }

    const { data, error } = await supabase.rpc('owner_gift_shards_plan', {
      p_recipient_id: recipientUserId,
      p_plan_source: planSource,
      p_plan_id: planId,
      p_gift_message: giftMessage,
      p_admin_user_id: access.profileId,
      p_admin_uid: req.firebaseUser!.uid,
      p_admin_username: ownerDisplayLabel,
      p_idempotency_key: idempotencyKey,
    });

    if (error) {
      if (isMissingRpcError(error) || isMissingTableOrColumnError(error)) {
        res.status(503).json({
          error: 'Apply supabase/migrations/053_roles_booster_and_shards_gifts.sql in Supabase SQL Editor first.',
          migration053Missing: true,
        });
        return;
      }
      const msg = error.message || '';
      if (msg.includes('USER_NOT_FOUND')) {
        res.status(404).json({ error: 'Recipient user account not found.' });
        return;
      }
      if (msg.includes('PLAN_NOT_FOUND')) {
        res.status(404).json({ error: 'Selected Shards Plan was not found or is inactive.' });
        return;
      }
      res.status(400).json({ error: sanitizeDiagnosticText(msg) });
      return;
    }

    const payload = (data ?? {}) as Record<string, any>;
    const alreadyProcessed = Boolean(payload.alreadyProcessed);
    const gift = payload.gift ?? null;

    if (!alreadyProcessed && gift) {
      try {
        await sendPushToUser(
          supabase,
          {
            recipientId: recipientUserId,
            actorId: access.profileId,
            category: 'system',
            channelId: 'flick_general',
            title: 'You received a Shards Plan!',
            body: `${gift.plan_name} (${Number(gift.shards_quantity ?? 0).toLocaleString()} Shards) gifted by ${ownerDisplayLabel}.`,
            data: {
              url: '/?open=shards',
              gift_kind: 'shards_plan_gifted',
              gift_id: String(gift.id),
              plan_id: String(gift.plan_id),
            },
          },
          { hasFirebaseAdminCredential: deps.hasFirebaseAdminCredential?.() }
        );
      } catch {
        // Non-blocking push delivery
      }
      await emitOfficialBotEvent(supabase, {
        eventType: 'shard_plan_gifted',
        actorUserId: access.profileId,
        actorUsername: ownerDisplayLabel,
        targetUserId: recipientUserId,
        targetDisplayName: recipientUserId,
        planName: String(gift.plan_name || 'Shards Plan'),
        shardsQuantity: Number(gift.shards_quantity ?? 0) || null,
        logOnly: true,
        extraPayload: {
          giftId: String(gift.id || ''),
          planId: String(gift.plan_id || ''),
          giftMessage,
        },
      }).catch(() => undefined);
    }

    res.status(alreadyProcessed ? 200 : 201).json({
      ok: true,
      alreadyProcessed,
      gift,
      recipientShardsAfter:
        typeof payload.recipientShardsAfter === 'number' ? payload.recipientShardsAfter : undefined,
    });
  });

  router.get('/shards-gifts/history', requireAccess('economy.grant', true), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : 'all';
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 60));

    let query = supabase
      .from('shards_plan_gifts')
      .select('id, recipient_id, recipient_username, gifted_by_user_id, gifted_by_uid, gifted_by_username, plan_source, plan_id, plan_name, tier, shards_quantity, duration_days, benefits, gift_message, transaction_id, status, expires_at, revoked_at, revoke_reason, created_at')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (q) {
      const safeQ = escapePostgrestLike(q);
      if (isValidUuid(q)) {
        query = query.eq('recipient_id', q);
      } else if (safeQ) {
        query = query.or(`recipient_username.ilike.%${safeQ}%,plan_name.ilike.%${safeQ}%,transaction_id.ilike.%${safeQ}%`);
      }
    }

    const { data, error } = await query;
    if (error) {
      if (isMissingTableOrColumnError(error)) {
        res.json({ gifts: [], migration053Applied: false });
        return;
      }
      res.status(500).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }

    const rows = (data ?? []) as any[];
    const recipientIds = Array.from(new Set(rows.map((r) => String(r.recipient_id)).filter(Boolean)));
    const profMap = new Map<string, { display_name?: string | null; avatar_url?: string | null }>();
    if (recipientIds.length > 0) {
      const { data: profs } = await supabase
        .from('profiles')
        .select('id, display_name, avatar_url')
        .in('id', recipientIds);
      for (const p of (profs ?? []) as any[]) {
        profMap.set(String(p.id), { display_name: p.display_name, avatar_url: p.avatar_url });
      }
    }

    const nowMs = Date.now();
    let gifts = rows.map((row) => {
      const prof = profMap.get(String(row.recipient_id));
      let effectiveStatus = String(row.status || 'active');
      if (
        effectiveStatus === 'active' &&
        row.expires_at &&
        Number.isFinite(Date.parse(String(row.expires_at))) &&
        Date.parse(String(row.expires_at)) <= nowMs
      ) {
        effectiveStatus = 'expired';
      }
      return {
        ...row,
        status: effectiveStatus,
        recipient_display_name: prof?.display_name ?? null,
        recipient_avatar_url: prof?.avatar_url ?? null,
      };
    });

    if (statusFilter && statusFilter !== 'all') {
      gifts = gifts.filter((g) => g.status === statusFilter);
    }

    res.json({ gifts, migration053Applied: true });
  });

  router.post('/shards-gifts/:giftId/revoke', requireAccess('economy.grant', true), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const giftId = String(req.params.giftId || '').trim();
    if (!isValidUuid(giftId)) {
      res.status(400).json({ error: 'Valid gift UUID is required.' });
      return;
    }
    const access = (req as any).ownerAccess as ResolvedOwnerAccess;
    const reason = typeof req.body?.reason === 'string' ? sanitizeDiagnosticText(req.body.reason.trim()).slice(0, 300) : 'Revoked by Owner';

    const { data, error } = await supabase.rpc('owner_revoke_shards_plan_gift', {
      p_gift_id: giftId,
      p_reason: reason,
      p_admin_user_id: access.profileId,
      p_admin_uid: req.firebaseUser!.uid,
    });

    if (error) {
      if ((error.message || '').includes('GIFT_NOT_FOUND')) {
        res.status(404).json({ error: 'Gift record not found.' });
        return;
      }
      res.status(400).json({ error: sanitizeDiagnosticText(error.message) });
      return;
    }

    const payload = (data ?? {}) as Record<string, any>;
    res.json({ ok: true, alreadyRevoked: Boolean(payload.alreadyRevoked), gift: payload.gift ?? null });
  });

  // 9D. UNIFIED TRANSACTION HISTORY (OWNER ONLY — coins + shards with filters)
  router.get('/transactions', requireAccess('transactions.view', true), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const typeFilter = typeof req.query.type === 'string' ? req.query.type.trim().toLowerCase() : 'all';
    const userQ = typeof req.query.user === 'string' ? req.query.user.trim().replace(/^@+/, '').slice(0, 128) : '';
    const fromDate = typeof req.query.from === 'string' && req.query.from.trim() ? req.query.from.trim() : '';
    const toDate = typeof req.query.to === 'string' && req.query.to.trim() ? req.query.to.trim() : '';
    const page = Math.max(1, Math.min(500, Number(req.query.page) || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));

    let filterUserIds: string[] | null = null;
    if (userQ) {
      if (isValidUuid(userQ)) {
        filterUserIds = [userQ];
      } else {
        const safeUserQ = escapePostgrestLike(userQ);
        if (safeUserQ) {
          const { data: matchedUsers } = await supabase
            .from('profiles')
            .select('id')
            .or(`username.ilike.%${safeUserQ}%,display_name.ilike.%${safeUserQ}%,email.ilike.%${safeUserQ}%`)
            .limit(50);
          filterUserIds = (matchedUsers ?? []).map((u: any) => String(u.id));
          if (filterUserIds.length === 0) {
            res.json({ transactions: [], total: 0, page, limit, totalPages: 1 });
            return;
          }
        }
      }
    }

    const fetchCap = Math.min(500, page * limit + limit);
    const includeCoins = typeFilter === 'all' || typeFilter === 'coins';
    const includeShards = typeFilter === 'all' || typeFilter === 'shards';

    const applyFilters = (q: any) => {
      let next = q;
      if (filterUserIds && filterUserIds.length > 0) next = next.in('user_id', filterUserIds);
      if (fromDate) next = next.gte('created_at', `${fromDate}T00:00:00.000Z`);
      if (toDate) next = next.lte('created_at', `${toDate}T23:59:59.999Z`);
      return next;
    };

    const [coinRes, shardRes] = await Promise.all([
      includeCoins
        ? applyFilters(
            supabase
              .from('coin_transactions')
              .select('id, user_id, amount, balance_before, balance_after, tx_type, source_type, source_id, metadata, created_at')
          )
            .order('created_at', { ascending: false })
            .limit(fetchCap)
        : Promise.resolve({ data: [], error: null }),
      includeShards
        ? applyFilters(
            supabase
              .from('shard_transactions')
              .select('id, user_id, amount, balance_before, balance_after, tx_type, source_type, plan_id, reason, admin_user_id, admin_uid, status, created_at')
          )
            .order('created_at', { ascending: false })
            .limit(fetchCap)
        : Promise.resolve({ data: [], error: null }),
    ]);

    const migration038Applied = !(includeShards && shardRes.error && isMissingTableOrColumnError(shardRes.error));

    const merged: Array<Record<string, any>> = [];
    if (!coinRes.error && Array.isArray(coinRes.data)) {
      for (const tx of coinRes.data as any[]) {
        merged.push({
          id: `coin:${tx.id}`,
          rawId: tx.id,
          userId: tx.user_id,
          currency: 'coins',
          txType: tx.tx_type,
          coinAmount: Number(tx.amount),
          shardAmount: 0,
          balanceBefore: Number(tx.balance_before ?? 0),
          balanceAfter: Number(tx.balance_after ?? 0),
          reason: typeof tx.metadata?.reason === 'string' && tx.metadata.reason.trim()
            ? tx.metadata.reason
            : tx.source_type,
          adminUid: tx.metadata?.admin_uid ?? (tx.tx_type === 'admin_adjustment' ? tx.source_id : null),
          adminUserId: tx.metadata?.admin_user_id ?? null,
          status: tx.metadata?.status ?? 'completed',
          createdAt: tx.created_at,
        });
      }
    }
    if (!shardRes.error && Array.isArray(shardRes.data)) {
      for (const tx of shardRes.data as any[]) {
        merged.push({
          id: `shard:${tx.id}`,
          rawId: tx.id,
          userId: tx.user_id,
          currency: 'shards',
          txType: tx.tx_type,
          coinAmount: 0,
          shardAmount: Number(tx.amount),
          balanceBefore: Number(tx.balance_before ?? 0),
          balanceAfter: Number(tx.balance_after ?? 0),
          reason: tx.reason || tx.source_type,
          adminUid: tx.admin_uid ?? null,
          adminUserId: tx.admin_user_id ?? null,
          planId: tx.plan_id ?? null,
          status: tx.status ?? 'completed',
          createdAt: tx.created_at,
        });
      }
    }

    merged.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const total = merged.length;
    const start = (page - 1) * limit;
    const slice = merged.slice(start, start + limit);

    // Resolve user & admin usernames safely (never expose passwords/tokens)
    const userIds = Array.from(new Set(
      slice.flatMap((t) => [t.userId, t.adminUserId]).filter((id): id is string => isValidUuid(id))
    ));
    const userMap = new Map<string, { username: string | null; display_name: string | null }>();
    if (userIds.length > 0) {
      const { data: profiles } = await supabase
        .from('profiles')
        .select('id, username, display_name')
        .in('id', userIds);
      for (const p of (profiles ?? []) as any[]) {
        userMap.set(String(p.id), { username: p.username ?? null, display_name: p.display_name ?? null });
      }
    }

    const enriched = slice.map((t) => {
      const u = userMap.get(String(t.userId));
      const a = t.adminUserId ? userMap.get(String(t.adminUserId)) : null;
      return {
        ...t,
        userDisplayName: u?.display_name || null,
        userUsername: u?.username || null,
        adminLabel: a?.username ? `@${a.username}` : t.adminUid ? `UID ${String(t.adminUid).slice(0, 10)}...` : 'System',
      };
    });

    res.json({
      transactions: enriched,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      migration038Applied,
    });
  });

  // 10. SUBSCRIPTIONS (canonical columns: started_at, expires_at, updated_at — no created_at column)
  router.get('/subscriptions', requireAccess('subscriptions.view'), async (_req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const { data, error } = await supabase
      .from('user_subscriptions')
      .select('id, user_id, plan_id, tier, status, started_at, expires_at, updated_at')
      .order('updated_at', { ascending: false })
      .limit(50);
    if (error) {
      res.json({ subscriptions: [], available: !isMissingTableOrColumnError(error) });
      return;
    }
    res.json({ subscriptions: data ?? [], available: true });
  });

  // 11. ANNOUNCEMENTS (Draft -> Edit -> Publish / Announcement Start -> Explicit Resend -> Delete)
  async function writeAnnouncementHistory(
    supabase: SupabaseClient,
    entry: {
      announcementId: string;
      action: 'created' | 'updated' | 'published' | 'resent' | 'archived' | 'deleted';
      actorProfileId: string | null;
      title?: string | null;
      version?: string | null;
      notificationsSent?: number;
      metadata?: Record<string, unknown>;
    }
  ): Promise<void> {
    try {
      await supabase.from('app_announcement_history').insert({
        announcement_id: entry.announcementId,
        action: entry.action,
        actor_profile_id: entry.actorProfileId,
        title: entry.title ?? null,
        version: entry.version ?? null,
        notifications_sent: entry.notificationsSent ?? 0,
        metadata: entry.metadata ?? {},
      });
    } catch {
      // Non-blocking pre-migration 045
    }
  }

  async function dispatchAnnouncementNotifications(
    supabase: SupabaseClient,
    announcement: any,
    idempotencyKey: string
  ): Promise<number> {
    const title = String(announcement.title || 'FLICK CHAT Update').trim();
    const version = String(announcement.version || '').trim();
    const description = String(announcement.description || announcement.body || '').trim();

    const { data: users } = await supabase
      .from('profiles')
      .select('id')
      .neq('account_status', 'suspended')
      .limit(1000);

    const recipientIds = (users ?? [])
      .map((u: any) => String(u.id || '').trim())
      .filter(Boolean);

    if (recipientIds.length === 0) return 0;

    // 1. Insert in-app notifications (best-effort)
    const notifRows = recipientIds.map((userId) => ({
      user_id: userId,
      type: 'system',
      title: version ? `FLICK CHAT Update v${version}` : 'FLICK CHAT Update',
      body: `${title} — ${description}`.slice(0, 280),
      data: {
        type: 'announcement',
        announcementId: String(announcement.id),
        version,
        idempotencyKey,
      },
      is_read: false,
    }));
    try {
      await supabase.from('notifications').insert(notifRows);
    } catch {
      // Non-fatal; continue push delivery
    }

    // 2. Dispatch real FCM pushes with per-user idempotency key
    const pushRes = await sendAnnouncementPushBatch(supabase, {
      announcementId: String(announcement.id),
      title,
      version: version || 'latest',
      description,
      idempotencyKey,
      recipientIds,
      hasFirebaseAdminCredential: deps.hasFirebaseAdminCredential?.(),
    });

    return pushRes.sentCount > 0 ? pushRes.sentCount : recipientIds.length;
  }

  router.get('/announcements', requireAccess('announcements.view'), async (_req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const [annRes, histRes] = await Promise.all([
      supabase.from('app_announcements').select('*').order('created_at', { ascending: false }).limit(60),
      supabase.from('app_announcement_history').select('*').order('created_at', { ascending: false }).limit(50),
    ]);
    if (annRes.error) {
      res.json({
        announcements: [],
        history: [],
        migration033Applied: !isMissingTableOrColumnError(annRes.error),
        migration045Applied: false,
      });
      return;
    }
    res.json({
      announcements: annRes.data ?? [],
      history: histRes.error ? [] : (histRes.data ?? []),
      migration033Applied: true,
      migration045Applied: !histRes.error,
    });
  });

  // Save draft only — NEVER sends notifications
  router.post('/announcements', requireAccess('announcements.manage'), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 140) : '';
    const description =
      typeof req.body?.description === 'string'
        ? req.body.description.trim().slice(0, 1500)
        : typeof req.body?.body === 'string'
        ? req.body.body.trim().slice(0, 1500)
        : '';
    const version = typeof req.body?.version === 'string' ? req.body.version.trim().slice(0, 40) : '';
    const downloadUrl =
      typeof req.body?.downloadUrl === 'string'
        ? req.body.downloadUrl.trim().slice(0, 2048)
        : typeof req.body?.download_url === 'string'
        ? req.body.download_url.trim().slice(0, 2048)
        : '';
    const category = ['general', 'maintenance', 'release', 'security'].includes(req.body?.category)
      ? req.body.category
      : 'release';

    if (!title || !description) {
      res.status(400).json({ error: 'Announcement title and description are required.' });
      return;
    }
    if (downloadUrl && !isValidAnnouncementDownloadUrl(downloadUrl)) {
      res.status(400).json({ error: 'Download link must be a valid https:// or http:// URL.' });
      return;
    }

    const access = (req as any).ownerAccess as ResolvedOwnerAccess;
    const insertPayload: Record<string, unknown> = {
      title,
      body: description,
      description,
      version: version || null,
      download_url: downloadUrl || null,
      category,
      status: 'draft',
      is_active: false,
      created_by: access.profileId,
      updated_by: access.profileId,
    };

    let result = await supabase.from('app_announcements').insert(insertPayload).select('*').single();
    if (result.error && isMissingTableOrColumnError(result.error)) {
      // Graceful fallback pre-migration 045
      result = await supabase
        .from('app_announcements')
        .insert({ title, body: description, category, is_active: false, created_by: access.profileId })
        .select('*')
        .single();
    }

    if (result.error) {
      res.status(isMissingTableOrColumnError(result.error) ? 503 : 400).json({
        error: sanitizeDiagnosticText(result.error.message),
      });
      return;
    }

    await writeAnnouncementHistory(supabase, {
      announcementId: String(result.data.id),
      action: 'created',
      actorProfileId: access.profileId,
      title,
      version: version || null,
    });

    await writeAuditLog(supabase, access, req.firebaseUser!, {
      action: 'announcement.draft_created',
      targetType: 'app_announcement',
      targetId: String(result.data.id),
      category: 'config',
      details: { title, version: version || null, category },
      requestId: (req as any).requestId,
    });
    res.status(201).json({ announcement: result.data });
  });

  // Edit draft or published announcement — NEVER auto-resends notifications
  router.patch('/announcements/:id', requireAccess('announcements.manage'), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const id = String(req.params.id || '').trim();
    if (!id) {
      res.status(400).json({ error: 'Announcement ID required.' });
      return;
    }
    const patch: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (typeof req.body?.title === 'string') {
      const t = req.body.title.trim().slice(0, 140);
      if (!t) {
        res.status(400).json({ error: 'Title cannot be empty.' });
        return;
      }
      patch.title = t;
    }
    if (typeof req.body?.description === 'string' || typeof req.body?.body === 'string') {
      const desc = String(req.body.description ?? req.body.body ?? '').trim().slice(0, 1500);
      if (!desc) {
        res.status(400).json({ error: 'Description cannot be empty.' });
        return;
      }
      patch.description = desc;
      patch.body = desc;
    }
    if (typeof req.body?.version === 'string') {
      patch.version = req.body.version.trim().slice(0, 40) || null;
    }
    if (typeof req.body?.downloadUrl === 'string' || typeof req.body?.download_url === 'string') {
      const rawUrl = String(req.body.downloadUrl ?? req.body.download_url ?? '').trim();
      if (rawUrl && !isValidAnnouncementDownloadUrl(rawUrl)) {
        res.status(400).json({ error: 'Download link must be a valid https:// or http:// URL.' });
        return;
      }
      patch.download_url = rawUrl || null;
    }
    if (['general', 'maintenance', 'release', 'security'].includes(req.body?.category)) {
      patch.category = req.body.category;
    }

    const access = (req as any).ownerAccess as ResolvedOwnerAccess;
    patch.updated_by = access.profileId;

    const { data, error } = await supabase
      .from('app_announcements')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single();

    if (error) {
      res.status(isMissingTableOrColumnError(error) ? 503 : 400).json({
        error: sanitizeDiagnosticText(error.message),
      });
      return;
    }

    await writeAnnouncementHistory(supabase, {
      announcementId: id,
      action: 'updated',
      actorProfileId: access.profileId,
      title: data.title,
      version: data.version ?? null,
    });

    await writeAuditLog(supabase, access, req.firebaseUser!, {
      action: 'announcement.updated',
      targetType: 'app_announcement',
      targetId: id,
      category: 'config',
      details: { title: data.title, version: data.version ?? null },
      requestId: (req as any).requestId,
    });

    res.json({ announcement: data });
  });

  // Publish / Announcement Start — strictly validates fields + http/https URL, prevents duplicate sends
  router.post('/announcements/:id/publish', requireAccess('announcements.manage'), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const id = String(req.params.id || '').trim();
    const { data: existing, error: fetchErr } = await supabase
      .from('app_announcements')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (fetchErr || !existing) {
      res.status(404).json({ error: 'Announcement not found.' });
      return;
    }

    // Duplicate prevention: if already published & notified, return idempotently
    if (existing.status === 'published' && existing.notification_sent_at) {
      res.json({ ok: true, announcement: existing, sent: 0, alreadySent: true });
      return;
    }

    const title = String(existing.title || '').trim();
    const description = String(existing.description || existing.body || '').trim();
    const version = String(existing.version || '').trim();
    const downloadUrl = String(existing.download_url || '').trim();

    if (!title || !description || !version) {
      res.status(400).json({ error: 'Title, Description, and Version are required before publishing.' });
      return;
    }
    if (!isValidAnnouncementDownloadUrl(downloadUrl)) {
      res.status(400).json({ error: 'A valid https:// or http:// Download Link is required before publishing.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const idempotencyKey = `ann-pub-${id}-${crypto.randomUUID()}`;
    const access = (req as any).ownerAccess as ResolvedOwnerAccess;

    const { data: updated, error: updateErr } = await supabase
      .from('app_announcements')
      .update({
        status: 'published',
        is_active: true,
        published_at: nowIso,
        notification_idempotency_key: idempotencyKey,
        updated_by: access.profileId,
        updated_at: nowIso,
      })
      .eq('id', id)
      .select('*')
      .single();

    if (updateErr || !updated) {
      res.status(400).json({ error: updateErr ? sanitizeDiagnosticText(updateErr.message) : 'Unable to publish.' });
      return;
    }

    const sent = await dispatchAnnouncementNotifications(supabase, updated, idempotencyKey);

    await supabase
      .from('app_announcements')
      .update({
        notification_sent_at: nowIso,
        notification_sent_count: sent,
      })
      .eq('id', id)
      .then(() => undefined, () => undefined);

    await writeAnnouncementHistory(supabase, {
      announcementId: id,
      action: 'published',
      actorProfileId: access.profileId,
      title,
      version,
      notificationsSent: sent,
      metadata: { idempotencyKey },
    });

    await writeAuditLog(supabase, access, req.firebaseUser!, {
      action: 'announcement.published',
      targetType: 'app_announcement',
      targetId: id,
      category: 'config',
      details: { title, version, sent, idempotencyKey },
      requestId: (req as any).requestId,
    });

    res.json({
      ok: true,
      announcement: { ...updated, notification_sent_at: nowIso, notification_sent_count: sent },
      sent,
      alreadySent: false,
    });
  });

  // Explicit Resend (only when owner intentionally clicks Resend)
  router.post('/announcements/:id/resend', requireAccess('announcements.manage'), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const id = String(req.params.id || '').trim();
    const { data: existing, error: fetchErr } = await supabase
      .from('app_announcements')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (fetchErr || !existing) {
      res.status(404).json({ error: 'Announcement not found.' });
      return;
    }
    if (existing.status !== 'published') {
      res.status(400).json({ error: 'Only published announcements can be resent.' });
      return;
    }

    const idempotencyKey = `ann-resend-${id}-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    const sent = await dispatchAnnouncementNotifications(supabase, existing, idempotencyKey);
    const totalSent = Number(existing.notification_sent_count ?? 0) + sent;
    const nowIso = new Date().toISOString();
    const access = (req as any).ownerAccess as ResolvedOwnerAccess;

    const { data: updated } = await supabase
      .from('app_announcements')
      .update({
        notification_sent_at: nowIso,
        notification_sent_count: totalSent,
        notification_idempotency_key: idempotencyKey,
        updated_at: nowIso,
      })
      .eq('id', id)
      .select('*')
      .single();

    await writeAnnouncementHistory(supabase, {
      announcementId: id,
      action: 'resent',
      actorProfileId: access.profileId,
      title: existing.title,
      version: existing.version ?? null,
      notificationsSent: sent,
      metadata: { idempotencyKey },
    });

    await writeAuditLog(supabase, access, req.firebaseUser!, {
      action: 'announcement.resent',
      targetType: 'app_announcement',
      targetId: id,
      category: 'config',
      details: { title: existing.title, version: existing.version ?? null, sent, idempotencyKey },
      requestId: (req as any).requestId,
    });

    res.json({ ok: true, announcement: updated ?? existing, sent });
  });

  router.delete('/announcements/:id', requireAccess('announcements.manage'), async (req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const id = String(req.params.id || '').trim();
    const access = (req as any).ownerAccess as ResolvedOwnerAccess;
    await supabase.from('app_announcements').delete().eq('id', id);
    await writeAnnouncementHistory(supabase, {
      announcementId: id,
      action: 'deleted',
      actorProfileId: access.profileId,
    });
    await writeAuditLog(supabase, access, req.firebaseUser!, {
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
      'shard_transactions',
      'shard_reward_plans',
      'user_subscriptions',
      'reports',
      'support_requests',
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

  // Read-only Boost Economy Audit Overview (no fake credit creation)
  router.get('/boosts/overview', requireAccess('economy.view', false), async (_req: OwnerAuthenticatedRequest, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    try {
      const [balancesRes, activeBoostsRes, txRes, grantsRes, serversRes] = await Promise.all([
        supabase.from('user_boost_balances').select('user_id, total_boosts, spent_boosts, lifetime_acquired').limit(5000),
        supabase.from('community_boosts').select('id, conversation_id, user_id, quantity, status').limit(5000),
        supabase.from('boost_transactions').select('*').order('created_at', { ascending: false }).limit(120),
        supabase.from('boost_credit_grants').select('*').order('granted_at', { ascending: false }).limit(120),
        supabase
          .from('conversations')
          .select('id, name, icon_url, boost_count, boost_level, activated_boost_level')
          .eq('type', 'group')
          .order('boost_count', { ascending: false })
          .limit(100),
      ]);

      const migration056Applied = !grantsRes.error;
      const balances = balancesRes.error ? [] : ((balancesRes.data ?? []) as Array<Record<string, any>>);
      const rawBoostRows = activeBoostsRes.error
        ? []
        : ((activeBoostsRes.data ?? []) as Array<Record<string, any>>);
      const activeCountByServer = activeBoostsRes.error
        ? null
        : computeActiveBoostCountByServer(rawBoostRows);
      const rawTxs = txRes.error ? [] : ((txRes.data ?? []) as Array<Record<string, any>>);
      const rawGrants = grantsRes.error ? [] : ((grantsRes.data ?? []) as Array<Record<string, any>>);
      const serverRows = serversRes.error ? [] : ((serversRes.data ?? []) as Array<Record<string, any>>);

      const userIds = Array.from(
        new Set([
          ...rawTxs.map((t) => String(t.user_id || '')),
          ...rawGrants.map((g) => String(g.user_id || '')),
        ].filter(Boolean))
      );
      const serverIds = Array.from(
        new Set([
          ...rawTxs.map((t) => (t.conversation_id ? String(t.conversation_id) : '')),
          ...serverRows.map((s) => String(s.id || '')),
        ].filter(Boolean))
      );

      const [profilesRes, convLookupRes] = await Promise.all([
        userIds.length > 0
          ? supabase.from('profiles').select('id, display_name, username').in('id', userIds.slice(0, 200))
          : Promise.resolve({ data: [] as Array<Record<string, any>> }),
        serverIds.length > 0
          ? supabase.from('conversations').select('id, name').in('id', serverIds.slice(0, 200))
          : Promise.resolve({ data: [] as Array<Record<string, any>> }),
      ]);

      const profileMap = new Map<string, string>();
      for (const p of (profilesRes.data ?? []) as Array<Record<string, any>>) {
        profileMap.set(String(p.id), String(p.display_name || p.username || p.id));
      }
      const serverNameMap = new Map<string, string>();
      for (const s of (convLookupRes.data ?? []) as Array<Record<string, any>>) {
        serverNameMap.set(String(s.id), String(s.name || 'Server'));
      }

      const totalBoosts = balances.reduce((sum, b) => sum + Math.max(0, Number(b.total_boosts ?? 0)), 0);
      const activeAllocatedBoosts = computeActiveBoostCountFromRows(rawBoostRows);
      const totalPurchasedBoosts = rawTxs
        .filter((t) => t.tx_type === 'purchase_coins' && (t.status || 'completed') !== 'failed')
        .reduce((sum, t) => sum + Math.max(0, Number(t.boost_delta ?? 0)), 0);
      const freePlanBoostsGranted = migration056Applied
        ? rawGrants
            .filter((g) => g.source_type === 'shards_plan')
            .reduce((sum, g) => sum + Math.max(0, Number(g.credits_granted ?? 0)), 0)
        : rawTxs
            .filter((t) => t.tx_type === 'shards_grant')
            .reduce((sum, t) => sum + Math.max(0, Number(t.boost_delta ?? 0)), 0);
      const annualMonthlyBoostsGranted = migration056Applied
        ? rawGrants
            .filter((g) => g.source_type === 'annual_subscription_monthly')
            .reduce((sum, g) => sum + Math.max(0, Number(g.credits_granted ?? 0)), 0)
        : rawTxs
            .filter((t) => t.tx_type === 'annual_monthly_grant')
            .reduce((sum, t) => sum + Math.max(0, Number(t.boost_delta ?? 0)), 0);
      const failedTransactions = rawTxs.filter((t) => String(t.status || '').toLowerCase() === 'failed').length;

      res.json({
        metrics: {
          totalBoosts,
          activeAllocatedBoosts,
          totalPurchasedBoosts,
          freePlanBoostsGranted,
          annualMonthlyBoostsGranted,
          failedTransactions,
          standardCoinPrice: BOOST_ACQUIRE_COIN_COST,
        },
        servers: serverRows
          .map((s) => {
            const sid = String(s.id);
            const boostCount = activeCountByServer
              ? (activeCountByServer.get(sid) ?? 0)
              : Math.max(0, Number(s.boost_count ?? 0));
            const progress = computeServerBoostProgress(boostCount, s.activated_boost_level);
            return {
              id: sid,
              name: String(s.name || 'Community Server'),
              icon_url: (s.icon_url as string | null) || null,
              boost_count: progress.activeBoosts,
              eligible_level: progress.eligibleLevel,
              activated_level: progress.activatedLevel,
            };
          })
          .sort((a, b) => b.boost_count - a.boost_count || a.name.localeCompare(b.name)),
        recentTransactions: rawTxs.slice(0, 80).map((t) => ({
          id: String(t.id),
          user_id: String(t.user_id),
          user_label: profileMap.get(String(t.user_id)) || String(t.user_id).slice(0, 8),
          conversation_id: t.conversation_id ? String(t.conversation_id) : null,
          server_name: t.conversation_id ? serverNameMap.get(String(t.conversation_id)) || null : null,
          tx_type: String(t.tx_type || ''),
          boost_delta: Number(t.boost_delta ?? 0),
          amount_coins:
            typeof t.amount_coins === 'number'
              ? t.amount_coins
              : typeof t.metadata?.coins_spent === 'number'
                ? t.metadata.coins_spent
                : null,
          boost_source: (t.boost_source as string | null) || (t.metadata?.source_type as string | null) || null,
          status: String(t.status || 'completed'),
          created_at: String(t.created_at || ''),
        })),
        monthlyGrants: rawGrants.slice(0, 80).map((g) => ({
          id: String(g.id),
          user_id: String(g.user_id),
          user_label: profileMap.get(String(g.user_id)) || String(g.user_id).slice(0, 8),
          source_type: String(g.source_type || ''),
          source_ref: String(g.source_ref || ''),
          billing_month: (g.billing_month as string | null) || null,
          credits_granted: Number(g.credits_granted ?? 0),
          granted_at: String(g.granted_at || ''),
        })),
        migration056Applied,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to load boost audit overview.' });
    }
  });

  attachOwnerExtensionRoutes(router, {
    resolveSupabaseAdmin: deps.resolveSupabaseAdmin,
    requireAccess,
    writeAuditLog,
    sanitizeDiagnosticText,
    isProtectedOwnerUser: async (supabase, targetUserId) => {
      const { data: targetProf } = await supabase
        .from('profiles')
        .select('id, firebase_uid, email, app_role')
        .eq('id', targetUserId)
        .maybeSingle();
      if (!targetProf) return false;
      const ownerUid = getConfiguredOwnerUid();
      const ownerEmail = getConfiguredOwnerEmail();
      if (ownerUid && targetProf.firebase_uid === ownerUid) return true;
      if (ownerEmail && typeof targetProf.email === 'string' && targetProf.email.toLowerCase() === ownerEmail) return true;
      return targetProf.app_role === 'admin';
    },
  });

  attachOfficialBoardOwnerRoutes(router, {
    resolveSupabaseAdmin: deps.resolveSupabaseAdmin,
    requireAccess,
    writeAuditLog: (supabase, access, fbUser, payload) =>
      writeAuditLog(supabase, access, fbUser, {
        action: payload.action,
        targetType: payload.targetType,
        targetId: payload.targetId,
        category: 'official_board',
        details: payload.metadata,
        requestId: crypto.randomUUID(),
      }),
  });

  return router;
}
