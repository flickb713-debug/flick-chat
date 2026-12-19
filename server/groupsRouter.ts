import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  GroupChannelType,
  GroupPermissionKey,
  GroupPermissions,
  GroupRole,
} from '../src/types/flick.ts';

export interface GroupsVerifiedUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
  role?: string | null;
}

export interface GroupsAuthenticatedRequest extends Request {
  firebaseUser?: GroupsVerifiedUser;
}

export const ALL_PERMISSION_KEYS: GroupPermissionKey[] = [
  'manage_messages',
  'delete_messages',
  'pin_messages',
  'manage_members',
  'invite_members',
  'kick_members',
  'ban_members',
  'manage_channels',
  'manage_roles',
  'edit_group_info',
  'manage_group_settings',
  'manage_announcements',
  'view_audit_log',
  'mute_members',
];

export const DEFAULT_ROLE_PERMISSIONS: Record<GroupRole, GroupPermissions> = {
  owner: {
    manage_messages: true,
    delete_messages: true,
    pin_messages: true,
    manage_members: true,
    invite_members: true,
    kick_members: true,
    ban_members: true,
    manage_channels: true,
    manage_roles: true,
    edit_group_info: true,
    manage_group_settings: true,
    manage_announcements: true,
    view_audit_log: true,
    mute_members: true,
  },
  admin: {
    manage_messages: true,
    delete_messages: true,
    pin_messages: true,
    manage_members: true,
    invite_members: true,
    kick_members: true,
    ban_members: true,
    manage_channels: true,
    manage_roles: true,
    edit_group_info: true,
    manage_group_settings: true,
    manage_announcements: true,
    view_audit_log: true,
    mute_members: true,
  },
  moderator: {
    manage_messages: true,
    delete_messages: true,
    pin_messages: true,
    manage_members: true,
    invite_members: true,
    kick_members: true,
    ban_members: false,
    manage_channels: false,
    manage_roles: false,
    edit_group_info: false,
    manage_group_settings: false,
    manage_announcements: true,
    view_audit_log: true,
    mute_members: true,
  },
  staff: {
    manage_messages: false,
    delete_messages: false,
    pin_messages: true,
    manage_members: false,
    invite_members: true,
    kick_members: false,
    ban_members: false,
    manage_channels: false,
    manage_roles: false,
    edit_group_info: false,
    manage_group_settings: false,
    manage_announcements: true,
    view_audit_log: false,
    mute_members: false,
  },
  member: {
    manage_messages: false,
    delete_messages: false,
    pin_messages: false,
    manage_members: false,
    invite_members: false,
    kick_members: false,
    ban_members: false,
    manage_channels: false,
    manage_roles: false,
    edit_group_info: false,
    manage_group_settings: false,
    manage_announcements: false,
    view_audit_log: false,
    mute_members: false,
  },
};

export const ROLE_RANK: Record<GroupRole, number> = {
  owner: 100,
  admin: 80,
  moderator: 60,
  staff: 40,
  member: 10,
};

export function normalizePermissions(raw: unknown, fallbackRole: GroupRole = 'member'): GroupPermissions {
  const base = { ...DEFAULT_ROLE_PERMISSIONS[fallbackRole] };
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;
  for (const key of ALL_PERMISSION_KEYS) {
    if (typeof obj[key] === 'boolean') {
      base[key] = obj[key] as boolean;
    }
  }
  return base;
}

export function computeEffectivePermissions(params: {
  role: GroupRole;
  canPostAnnouncements?: boolean;
  systemRoleRow?: { permissions?: unknown } | null;
  customRoleRow?: { permissions?: unknown } | null;
}): GroupPermissions {
  if (params.role === 'owner') {
    return { ...DEFAULT_ROLE_PERMISSIONS.owner };
  }
  const sysPerms = normalizePermissions(params.systemRoleRow?.permissions, params.role);
  const customPerms = params.customRoleRow?.permissions
    ? normalizePermissions(params.customRoleRow.permissions, 'member')
    : null;
  const merged = { ...sysPerms };
  if (customPerms) {
    for (const key of ALL_PERMISSION_KEYS) {
      merged[key] = Boolean(merged[key] || customPerms[key]);
    }
  }
  if (params.canPostAnnouncements) {
    merged.manage_announcements = true;
  }
  return merged;
}

export function isMissingMigration009TableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown };
  const code = typeof e.code === 'string' ? e.code : '';
  const msg = typeof e.message === 'string' ? e.message.toLowerCase() : '';
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

function isSafeHttpUrl(url: unknown): string | null {
  if (typeof url !== 'string' || !url.trim()) return null;
  const trimmed = url.trim();
  if (trimmed.startsWith('/src/assets/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? trimmed : null;
  } catch {
    return null;
  }
}

function slugify(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'channel';
}

function makeInviteToken(): string {
  return 'FLK-' + crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 6);
}

// Sliding-window rate limiter per user+action
const rateBuckets = new Map<string, number[]>();

export function checkSlidingRateLimit(
  bucketKey: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const prev = rateBuckets.get(bucketKey) ?? [];
  const valid = prev.filter((ts) => now - ts < windowMs);
  if (valid.length >= maxRequests) {
    const oldest = valid[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    rateBuckets.set(bucketKey, valid);
    return { allowed: false, retryAfterSec };
  }
  valid.push(now);
  rateBuckets.set(bucketKey, valid);
  return { allowed: true, retryAfterSec: 0 };
}

export function resetRateLimitsForTests() {
  rateBuckets.clear();
}

export interface GroupsRouterDeps {
  authMiddleware: (
    req: GroupsAuthenticatedRequest,
    res: Response,
    next: NextFunction
  ) => Promise<void> | void;
  resolveSupabaseAdmin: () => SupabaseClient | null;
  isVerifiedPlatformAdmin: (
    fbUser: GroupsVerifiedUser,
    supabaseAdmin: SupabaseClient | null
  ) => Promise<boolean>;
}

const VALID_ROLES = new Set<GroupRole>(['owner', 'admin', 'moderator', 'staff', 'member']);
const VALID_CHANNEL_TYPES = new Set<GroupChannelType>([
  'general',
  'text',
  'announcement',
  'media',
  'staff',
  'voice',
]);
const VALID_CATEGORIES = new Set([
  'Gaming',
  'Esports',
  'FPS',
  'MOBA',
  'RPG',
  'Battle Royale',
  'Streaming',
  'Community',
]);

export function createGroupsRouter(deps: GroupsRouterDeps) {
  const router = express.Router();

  async function resolveCallerProfile(req: GroupsAuthenticatedRequest, supabase: SupabaseClient) {
    const fbUser = req.firebaseUser;
    if (!fbUser) return null;
    const colsWithUsername = 'id, display_name, username, avatar_url, app_role, status, firebase_uid, email';
    const colsLegacy = 'id, display_name, flick_id, avatar_url, app_role, status, firebase_uid, email';

    const primary = await supabase
      .from('profiles')
      .select(colsWithUsername)
      .eq('firebase_uid', fbUser.uid)
      .maybeSingle();

    if (!primary.error && primary.data) {
      return primary.data as {
        id: string;
        display_name: string;
        username?: string | null;
        flick_id?: string | null;
        avatar_url?: string | null;
        app_role?: string | null;
        status?: string;
      };
    }

    if (primary.error && isMissingMigration009TableError(primary.error)) {
      const legacy = await supabase
        .from('profiles')
        .select(colsLegacy)
        .eq('firebase_uid', fbUser.uid)
        .maybeSingle();
      if (!legacy.error && legacy.data) {
        return legacy.data as {
          id: string;
          display_name: string;
          username?: string | null;
          flick_id?: string | null;
          avatar_url?: string | null;
          app_role?: string | null;
          status?: string;
        };
      }
    }

    if (fbUser.emailVerified && fbUser.email) {
      let byEmailRes = await supabase
        .from('profiles')
        .select(colsWithUsername)
        .ilike('email', fbUser.email.trim())
        .limit(1)
        .maybeSingle();

      if (byEmailRes.error && isMissingMigration009TableError(byEmailRes.error)) {
        byEmailRes = (await supabase
          .from('profiles')
          .select(colsLegacy)
          .ilike('email', fbUser.email.trim())
          .limit(1)
          .maybeSingle()) as unknown as typeof byEmailRes;
      }

      const byEmail = byEmailRes.data;
      if (!byEmailRes.error && byEmail && (!byEmail.firebase_uid || byEmail.firebase_uid === fbUser.uid)) {
        if (!byEmail.firebase_uid) {
          await supabase
            .from('profiles')
            .update({ firebase_uid: fbUser.uid })
            .eq('id', byEmail.id);
        }
        return byEmail as {
          id: string;
          display_name: string;
          username?: string | null;
          flick_id?: string | null;
          avatar_url?: string | null;
          app_role?: string | null;
          status?: string;
        };
      }
    }

    return null;
  }

  async function getGroupContext(
    supabase: SupabaseClient,
    groupId: string,
    callerId: string
  ): Promise<{
    group: Record<string, any> | null;
    member: Record<string, any> | null;
    roles: Array<Record<string, any>>;
    permissions: GroupPermissions;
    isBanned: boolean;
  }> {
    const { data: group } = await supabase
      .from('conversations')
      .select('*')
      .eq('id', groupId)
      .eq('type', 'group')
      .maybeSingle();

    if (!group) {
      return {
        group: null,
        member: null,
        roles: [],
        permissions: { ...DEFAULT_ROLE_PERMISSIONS.member },
        isBanned: false,
      };
    }

    const [{ data: member }, rolesRes, banRes] = await Promise.all([
      supabase
        .from('conversation_members')
        .select('*')
        .eq('conversation_id', groupId)
        .eq('user_id', callerId)
        .maybeSingle(),
      supabase.from('group_roles').select('*').eq('conversation_id', groupId).order('position', { ascending: true }),
      supabase
        .from('group_bans')
        .select('id')
        .eq('conversation_id', groupId)
        .eq('user_id', callerId)
        .maybeSingle(),
    ]);

    const roles = rolesRes.error ? [] : ((rolesRes.data ?? []) as Array<Record<string, any>>);
    const isBanned = !banRes.error && Boolean(banRes.data);
    const isCreatorOwner = group.created_by === callerId;

    if (isBanned) {
      return {
        group,
        member: member ?? null,
        roles,
        permissions: { ...DEFAULT_ROLE_PERMISSIONS.member },
        isBanned,
      };
    }

    let resolvedMember = member;
    if (isCreatorOwner && (!resolvedMember || resolvedMember.role !== 'owner')) {
      const { data: repaired } = await supabase
        .from('conversation_members')
        .upsert(
          {
            conversation_id: groupId,
            user_id: callerId,
            role: 'owner',
            can_post_announcements: true,
          },
          { onConflict: 'conversation_id,user_id' }
        )
        .select('*')
        .maybeSingle();
      resolvedMember = repaired ?? {
        conversation_id: groupId,
        user_id: callerId,
        role: 'owner',
        can_post_announcements: true,
      };
    }

    if (!resolvedMember) {
      return {
        group,
        member: null,
        roles,
        permissions: { ...DEFAULT_ROLE_PERMISSIONS.member },
        isBanned: false,
      };
    }

    const normalizedRawRole =
      typeof resolvedMember.role === 'string'
        ? resolvedMember.role.trim().toLowerCase()
        : 'member';
    const roleSlug = (
      isCreatorOwner
        ? 'owner'
        : VALID_ROLES.has(normalizedRawRole as GroupRole)
        ? normalizedRawRole
        : 'member'
    ) as GroupRole;
    const systemRoleRow = roles.find((r) => r.slug === roleSlug) ?? null;
    const customRoleRow = resolvedMember.custom_role_id
      ? roles.find((r) => r.id === resolvedMember.custom_role_id) ?? null
      : null;

    const permissions = computeEffectivePermissions({
      role: roleSlug,
      canPostAnnouncements: Boolean(resolvedMember.can_post_announcements),
      systemRoleRow,
      customRoleRow,
    });

    return { group, member: { ...resolvedMember, role: roleSlug }, roles, permissions, isBanned };
  }

  async function recordAudit(
    supabase: SupabaseClient,
    params: {
      conversationId: string;
      actorId: string;
      action: string;
      targetType: string;
      targetId?: string | null;
      details?: Record<string, unknown>;
    }
  ) {
    try {
      await supabase.from('group_audit_logs').insert({
        conversation_id: params.conversationId,
        actor_id: params.actorId,
        action: params.action,
        target_type: params.targetType,
        target_id: params.targetId ?? null,
        details: params.details ?? {},
      });
    } catch {
      // Non-fatal if Migration 009 hasn't been applied yet
    }
  }

  async function fetchProfilesMap(supabase: SupabaseClient, ids: string[]) {
    const unique = Array.from(new Set(ids.filter(Boolean)));
    if (unique.length === 0) return new Map<string, Record<string, unknown>>();
    const colsWithUsername =
      'id, flick_id, username, display_name, avatar_url, banner_url, bio, status, show_online_status, last_seen_at, created_at';
    const colsLegacy =
      'id, flick_id, display_name, avatar_url, banner_url, bio, status, show_online_status, last_seen_at, created_at';
    const primary = await supabase.from('profiles').select(colsWithUsername).in('id', unique);
    let rows = primary.data as Array<Record<string, unknown>> | null;
    if (primary.error && isMissingMigration009TableError(primary.error)) {
      const legacy = await supabase.from('profiles').select(colsLegacy).in('id', unique);
      rows = legacy.data as Array<Record<string, unknown>> | null;
    }
    const map = new Map<string, Record<string, unknown>>();
    for (const row of rows ?? []) {
      map.set(String(row.id), row);
    }
    return map;
  }

  // 1. Honest Schema Status Check (verifies whether Migration 009 is live)
  router.get('/schema-status', deps.authMiddleware, async (_req, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const requiredTables = [
      'group_roles',
      'group_channels',
      'group_invites',
      'group_bans',
      'group_join_requests',
      'group_audit_logs',
      'channel_reads',
    ];
    const missingTables: string[] = [];

    for (const tbl of requiredTables) {
      const check = await supabase.from(tbl).select('*', { head: true, count: 'exact' }).limit(1);
      if (check.error && isMissingMigration009TableError(check.error)) {
        missingTables.push(tbl);
      }
    }

    res.json({
      migration009Applied: missingTables.length === 0,
      missingTables,
    });
  });

  // 2. Discover Public Communities
  router.get('/discover', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const featuredOnly = req.query.featured === 'true';

    try {
      const { data: groups, error } = await supabase
        .from('conversations')
        .select('*')
        .eq('type', 'group')
        .eq('is_public', true)
        .order('updated_at', { ascending: false })
        .limit(60);

      if (error) throw error;

      const filtered = ((groups ?? []) as Array<Record<string, any>>).filter((g) => {
        if (g.discoverable === false) return false;
        if (featuredOnly && !g.is_featured) return false;
        if (category && category !== 'All' && (g.category || 'Gaming') !== category) return false;
        if (q) {
          const hay = `${g.name || ''} ${g.description || ''} ${g.category || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      const ids = filtered.map((g) => g.id as string);
      const countMap = new Map<string, { members: number; online: number }>();
      const myMemberSet = new Set<string>();
      const pendingRequestSet = new Set<string>();

      if (ids.length > 0) {
        const [{ data: memRows }, reqRowsRes] = await Promise.all([
          supabase.from('conversation_members').select('conversation_id, user_id').in('conversation_id', ids),
          supabase
            .from('group_join_requests')
            .select('conversation_id, status')
            .eq('user_id', caller.id)
            .eq('status', 'pending')
            .in('conversation_id', ids),
        ]);

        const memberRows = (memRows ?? []) as Array<{ conversation_id: string; user_id: string }>;
        const userIds = Array.from(new Set(memberRows.map((m) => m.user_id)));
        const profMap = await fetchProfilesMap(supabase, userIds);

        for (const m of memberRows) {
          const cur = countMap.get(m.conversation_id) ?? { members: 0, online: 0 };
          cur.members += 1;
          const prof = profMap.get(m.user_id);
          if (prof && prof.status && prof.status !== 'offline') {
            cur.online += 1;
          }
          countMap.set(m.conversation_id, cur);
          if (m.user_id === caller.id) myMemberSet.add(m.conversation_id);
        }

        if (!reqRowsRes.error) {
          for (const r of (reqRowsRes.data ?? []) as Array<{ conversation_id: string }>) {
            pendingRequestSet.add(r.conversation_id);
          }
        }
      }

      const enriched = filtered.map((g) => {
        const counts = countMap.get(g.id) ?? { members: 0, online: 0 };
        // Never leak invite_code for approval-gated groups to non-members
        const safeGroup = { ...g };
        if (safeGroup.require_approval && !myMemberSet.has(g.id)) {
          safeGroup.invite_code = null;
        }
        return {
          ...safeGroup,
          member_count: counts.members,
          online_count: counts.online,
          is_member: myMemberSet.has(g.id),
          has_pending_request: pendingRequestSet.has(g.id),
        };
      });

      res.json({ groups: enriched });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load public communities.' });
    }
  });

  // 3. Create Group (with default Discord channels, roles, invite link, audit log, & 005 fallback)
  router.post('/', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const cleanName = typeof body.name === 'string' ? body.name.trim() : '';
    if (cleanName.length < 2 || cleanName.length > 48) {
      res.status(400).json({ error: 'Group name must be between 2 and 48 characters.' });
      return;
    }
    const description =
      typeof body.description === 'string' ? body.description.trim().slice(0, 300) : '';
    const isPublic = Boolean(body.isPublic);
    const requireApproval = Boolean(body.requireApproval);
    const category =
      typeof body.category === 'string' && VALID_CATEGORIES.has(body.category)
        ? body.category
        : 'Gaming';
    const iconUrl = isSafeHttpUrl(body.iconUrl);
    const bannerUrl = isSafeHttpUrl(body.bannerUrl);
    const accentColor =
      typeof body.accentColor === 'string' && /^#[0-9A-Fa-f]{6}$/.test(body.accentColor)
        ? body.accentColor
        : '#DC2626';
    const inviteCode = makeInviteToken();

    try {
      const fullPayload: Record<string, unknown> = {
        type: 'group',
        name: cleanName,
        description,
        is_public: isPublic,
        discoverable: isPublic,
        require_approval: requireApproval,
        privacy_level: requireApproval ? 'approval' : isPublic ? 'open' : 'invite_only',
        category,
        accent_color: accentColor,
        icon_url: iconUrl,
        banner_url: bannerUrl,
        invite_code: inviteCode,
        created_by: caller.id,
      };

      let convRes = await supabase.from('conversations').insert(fullPayload).select('*').single();
      if (convRes.error && isMissingMigration009TableError(convRes.error)) {
        // Fallback cleanly to Migration 005 columns if 009 is not yet applied
        convRes = await supabase
          .from('conversations')
          .insert({
            type: 'group',
            name: cleanName,
            description,
            is_public: isPublic,
            icon_url: iconUrl,
            banner_url: bannerUrl,
            invite_code: inviteCode,
            created_by: caller.id,
          })
          .select('*')
          .single();
      }

      if (convRes.error || !convRes.data) {
        throw convRes.error || new Error('Failed to create group.');
      }

      const convId = convRes.data.id as string;

      const { error: memErr } = await supabase.from('conversation_members').insert({
        conversation_id: convId,
        user_id: caller.id,
        role: 'owner',
        can_post_announcements: true,
      });
      if (memErr) throw memErr;

      // Best-effort seed default Discord roles, channels, and invite (succeeds when Migration 009 is applied)
      let generalChannelId: string | null = null;
      const roleSeeds = (Object.keys(DEFAULT_ROLE_PERMISSIONS) as GroupRole[]).map((slug, idx) => ({
        conversation_id: convId,
        name: slug.charAt(0).toUpperCase() + slug.slice(1),
        slug,
        color:
          slug === 'owner'
            ? '#FF3333'
            : slug === 'admin'
            ? '#EF4444'
            : slug === 'moderator'
            ? '#F59E0B'
            : slug === 'staff'
            ? '#38BDF8'
            : '#B3B3B3',
        position: idx + 1,
        is_system: true,
        permissions: DEFAULT_ROLE_PERMISSIONS[slug],
      }));

      const roleSeedRes = await supabase
        .from('group_roles')
        .upsert(roleSeeds, { onConflict: 'conversation_id,slug' });
      if (!roleSeedRes.error) {
        const chRes = await supabase
          .from('group_channels')
          .upsert(
            [
              {
                conversation_id: convId,
                name: 'general',
                slug: 'general',
                description: 'Main community chat & squad lobby',
                channel_type: 'general',
                position: 0,
                is_private: false,
                allowed_roles: ['owner', 'admin', 'moderator', 'staff', 'member'],
                is_readonly: false,
              },
              {
                conversation_id: convId,
                name: 'announcements',
                slug: 'announcements',
                description: 'Official squad updates and match schedules',
                channel_type: 'announcement',
                position: 1,
                is_private: false,
                allowed_roles: ['owner', 'admin', 'moderator', 'staff', 'member'],
                is_readonly: true,
              },
              {
                conversation_id: convId,
                name: 'media-clips',
                slug: 'media-clips',
                description: 'Screenshots, clips, and shared files',
                channel_type: 'media',
                position: 2,
                is_private: false,
                allowed_roles: ['owner', 'admin', 'moderator', 'staff', 'member'],
                is_readonly: false,
              },
              {
                conversation_id: convId,
                name: 'staff-room',
                slug: 'staff-room',
                description: 'Private moderation & staff coordination',
                channel_type: 'staff',
                position: 3,
                is_private: true,
                allowed_roles: ['owner', 'admin', 'moderator', 'staff'],
                is_readonly: false,
              },
              {
                conversation_id: convId,
                name: 'voice-lobby',
                slug: 'voice-lobby',
                description: 'Live squad voice comms channel',
                channel_type: 'voice',
                position: 4,
                is_private: false,
                allowed_roles: ['owner', 'admin', 'moderator', 'staff', 'member'],
                is_readonly: false,
              },
            ],
            { onConflict: 'conversation_id,slug' }
          )
          .select('id, slug');
        if (!chRes.error && chRes.data) {
          generalChannelId =
            (chRes.data as Array<{ id: string; slug: string }>).find((c) => c.slug === 'general')
              ?.id ?? null;
        }

        await supabase.from('group_invites').insert({
          conversation_id: convId,
          token: inviteCode,
          created_by: caller.id,
        });
      }

      const sysMsgPayload: Record<string, unknown> = {
        conversation_id: convId,
        sender_id: caller.id,
        content: 'Created the community.',
        message_type: 'system',
        ...(generalChannelId ? { channel_id: generalChannelId } : {}),
      };
      await supabase.from('messages').insert(sysMsgPayload);

      await recordAudit(supabase, {
        conversationId: convId,
        actorId: caller.id,
        action: 'group_created',
        targetType: 'group',
        targetId: convId,
        details: { name: cleanName, isPublic, category },
      });

      res.status(201).json({ conversationId: convId, group: convRes.data });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to create group.',
      });
    }
  });

  // 4. Join Group (Invite links with expiry & usage limits, bans, & join approval workflow)
  router.post('/join', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const rate = checkSlidingRateLimit(`join:${caller.id}`, 15, 60_000);
    if (!rate.allowed) {
      res.status(429).json({ error: `Too many join attempts. Retry in ${rate.retryAfterSec}s.` });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    let code = typeof body.codeOrId === 'string' ? body.codeOrId.trim() : '';
    const requestMessage = typeof body.message === 'string' ? body.message.trim().slice(0, 300) : '';
    if (!code) {
      res.status(400).json({ error: 'Invite code or group ID is required.' });
      return;
    }

    if (code.toLowerCase().includes('invite=')) {
      code = code.split(/invite=/i).pop()!.split('&')[0]!.trim();
    } else if (code.includes('/')) {
      code = code.split('/').filter(Boolean).pop()!.trim();
    }

    try {
      let inviteRow: Record<string, any> | null = null;
      let groupRow: Record<string, any> | null = null;

      const invRes = await supabase
        .from('group_invites')
        .select('*')
        .ilike('token', code)
        .maybeSingle();

      if (!invRes.error && invRes.data) {
        inviteRow = invRes.data as Record<string, any>;
        if (inviteRow.is_revoked) {
          res.status(410).json({ error: 'This invite link has been revoked.' });
          return;
        }
        if (inviteRow.expires_at && new Date(inviteRow.expires_at).getTime() <= Date.now()) {
          res.status(410).json({ error: 'This invite link has expired.' });
          return;
        }
        if (inviteRow.max_uses !== null && inviteRow.uses_count >= inviteRow.max_uses) {
          res.status(410).json({ error: 'This invite link has reached its maximum usage limit.' });
          return;
        }
        const gRes = await supabase
          .from('conversations')
          .select('*')
          .eq('id', inviteRow.conversation_id)
          .eq('type', 'group')
          .maybeSingle();
        groupRow = gRes.data;
      } else {
        const byCodeRes = await supabase
          .from('conversations')
          .select('*')
          .eq('type', 'group')
          .ilike('invite_code', code)
          .maybeSingle();
        if (byCodeRes.data) {
          groupRow = byCodeRes.data;
        } else if (/^[0-9a-f-]{36}$/i.test(code)) {
          const byIdRes = await supabase
            .from('conversations')
            .select('*')
            .eq('type', 'group')
            .eq('is_public', true)
            .eq('id', code)
            .maybeSingle();
          groupRow = byIdRes.data;
        }
      }

      if (!groupRow) {
        res.status(404).json({ error: 'Invalid group invite code or private group.' });
        return;
      }

      const banRes = await supabase
        .from('group_bans')
        .select('id, reason')
        .eq('conversation_id', groupRow.id)
        .eq('user_id', caller.id)
        .maybeSingle();
      if (!banRes.error && banRes.data) {
        res.status(403).json({
          error: `You are banned from this group${banRes.data.reason ? `: ${banRes.data.reason}` : '.'}`,
        });
        return;
      }

      const { data: existingMem } = await supabase
        .from('conversation_members')
        .select('user_id')
        .eq('conversation_id', groupRow.id)
        .eq('user_id', caller.id)
        .maybeSingle();

      if (existingMem) {
        res.json({ status: 'joined', conversationId: groupRow.id });
        return;
      }

      if (!inviteRow && (groupRow.require_approval || groupRow.privacy_level === 'approval')) {
        const reqUpsert = await supabase
          .from('group_join_requests')
          .upsert(
            {
              conversation_id: groupRow.id,
              user_id: caller.id,
              message: requestMessage || 'Requested to join from Community Discovery',
              status: 'pending',
            },
            { onConflict: 'conversation_id,user_id' }
          )
          .select('*')
          .single();

        if (reqUpsert.error && isMissingMigration009TableError(reqUpsert.error)) {
          res.status(503).json({
            error: 'Join request queue requires Migration 009 in Supabase SQL Editor.',
          });
          return;
        }
        if (reqUpsert.error) throw reqUpsert.error;

        res.status(202).json({
          status: 'pending_approval',
          conversationId: groupRow.id,
          request: reqUpsert.data,
          message: 'Join request sent! A group moderator or admin will review your request.',
        });
        return;
      }

      const { error: joinErr } = await supabase.from('conversation_members').insert({
        conversation_id: groupRow.id,
        user_id: caller.id,
        role: 'member',
      });
      if (joinErr) throw joinErr;

      if (inviteRow) {
        await supabase
          .from('group_invites')
          .update({ uses_count: (inviteRow.uses_count ?? 0) + 1 })
          .eq('id', inviteRow.id);
      }

      await recordAudit(supabase, {
        conversationId: groupRow.id,
        actorId: caller.id,
        action: 'member_joined',
        targetType: 'member',
        targetId: caller.id,
        details: { viaInvite: Boolean(inviteRow) },
      });

      res.json({ status: 'joined', conversationId: groupRow.id });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to join group.',
      });
    }
  });

  // 5. Full Group Workspace & Dashboard (Permissions-filtered on server)
  router.get('/:groupId/workspace', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group) {
      res.status(404).json({ error: 'Group not found.' });
      return;
    }
    if (ctx.isBanned || !ctx.member) {
      res.status(403).json({ error: 'You do not have access to this group.' });
      return;
    }

    try {
      const [{ data: memRows }, chRes, invRes, banRes, jrRes, repRes, auditRes, msgCountRes, msg24Res] =
        await Promise.all([
          supabase.from('conversation_members').select('*').eq('conversation_id', groupId),
          supabase.from('group_channels').select('*').eq('conversation_id', groupId).order('position', { ascending: true }),
          ctx.permissions.invite_members || ctx.permissions.manage_group_settings
            ? supabase.from('group_invites').select('*').eq('conversation_id', groupId).order('created_at', { ascending: false })
            : Promise.resolve({ data: [], error: null }),
          ctx.permissions.ban_members || ctx.permissions.view_audit_log
            ? supabase.from('group_bans').select('*').eq('conversation_id', groupId).order('created_at', { ascending: false })
            : Promise.resolve({ data: [], error: null }),
          ctx.permissions.manage_members
            ? supabase.from('group_join_requests').select('*').eq('conversation_id', groupId).order('created_at', { ascending: false })
            : Promise.resolve({ data: [], error: null }),
          ctx.permissions.manage_messages
            ? supabase.from('reports').select('*').eq('conversation_id', groupId).order('created_at', { ascending: false }).limit(50)
            : Promise.resolve({ data: [], error: null }),
          ctx.permissions.view_audit_log
            ? supabase.from('group_audit_logs').select('*').eq('conversation_id', groupId).order('created_at', { ascending: false }).limit(80)
            : Promise.resolve({ data: [], error: null }),
          supabase.from('messages').select('id', { count: 'exact', head: true }).eq('conversation_id', groupId).is('deleted_at', null),
          supabase
            .from('messages')
            .select('id', { count: 'exact', head: true })
            .eq('conversation_id', groupId)
            .is('deleted_at', null)
            .gte('created_at', new Date(Date.now() - 86_400_000).toISOString()),
        ]);

      const migration009Applied = !chRes.error || !isMissingMigration009TableError(chRes.error);

      const members = (memRows ?? []) as Array<Record<string, any>>;
      const allProfileIds = [
        ...members.map((m) => m.user_id),
        ...((invRes.data ?? []) as Array<Record<string, any>>).map((i) => i.created_by),
        ...((banRes.data ?? []) as Array<Record<string, any>>).flatMap((b) => [b.user_id, b.banned_by]),
        ...((jrRes.data ?? []) as Array<Record<string, any>>).map((r) => r.user_id),
        ...((repRes.data ?? []) as Array<Record<string, any>>).flatMap((r) => [r.reporter_id, r.target_user_id]),
        ...((auditRes.data ?? []) as Array<Record<string, any>>).map((a) => a.actor_id),
      ].filter(Boolean);

      const profileMap = await fetchProfilesMap(supabase, allProfileIds);
      const roleById = new Map(ctx.roles.map((r) => [r.id as string, r]));
      const callerRole = ctx.member.role as GroupRole;
      const callerCustomSlug = ctx.member.custom_role_id
        ? roleById.get(ctx.member.custom_role_id)?.slug ?? null
        : null;

      const visibleChannels = (chRes.error ? [] : ((chRes.data ?? []) as Array<Record<string, any>>)).filter(
        (ch) => {
          if (!ch.is_private) return true;
          if (callerRole === 'owner' || callerRole === 'admin' || ctx.permissions.manage_channels) return true;
          const allowed = Array.isArray(ch.allowed_roles) ? ch.allowed_roles : [];
          return allowed.includes(callerRole) || (callerCustomSlug && allowed.includes(callerCustomSlug));
        }
      );

      const onlineMembers = members.filter((m) => {
        const prof = profileMap.get(m.user_id);
        return prof && prof.status && prof.status !== 'offline';
      }).length;

      const enrichedMembers = members.map((m) => ({
        ...m,
        role: m.user_id === ctx.group!.created_by ? 'owner' : m.role,
        profile: profileMap.get(m.user_id),
        custom_role: m.custom_role_id ? roleById.get(m.custom_role_id) ?? null : null,
      }));

      const invites: Array<Record<string, any>> = invRes.error
        ? []
        : ((invRes.data ?? []) as Array<Record<string, any>>).map((inv) => ({
            ...inv,
            creator: inv.created_by ? profileMap.get(inv.created_by) : undefined,
          }));

      const bans: Array<Record<string, any>> = banRes.error
        ? []
        : ((banRes.data ?? []) as Array<Record<string, any>>).map((b) => ({
            ...b,
            profile: profileMap.get(b.user_id),
            banner: b.banned_by ? profileMap.get(b.banned_by) : undefined,
          }));

      const joinRequests: Array<Record<string, any>> = jrRes.error
        ? []
        : ((jrRes.data ?? []) as Array<Record<string, any>>).map((jr) => ({
            ...jr,
            profile: profileMap.get(jr.user_id),
          }));

      const reports: Array<Record<string, any>> = repRes.error
        ? []
        : ((repRes.data ?? []) as Array<Record<string, any>>).map((r) => ({
            ...r,
            reporter: profileMap.get(r.reporter_id),
            target_user: r.target_user_id ? profileMap.get(r.target_user_id) : undefined,
          }));

      const auditLogs: Array<Record<string, any>> = auditRes.error
        ? []
        : ((auditRes.data ?? []) as Array<Record<string, any>>).map((a) => ({
            ...a,
            actor: a.actor_id ? profileMap.get(a.actor_id) : undefined,
          }));

      res.json({
        group: {
          ...ctx.group,
          members: enrichedMembers,
          channels: visibleChannels,
          roles: ctx.roles,
        },
        myPermissions: ctx.permissions,
        stats: {
          totalMembers: members.length,
          onlineMembers,
          totalMessages: msgCountRes.count ?? 0,
          messagesLast24h: msg24Res.count ?? 0,
          pendingJoinRequests: joinRequests.filter((j) => j.status === 'pending').length,
          openReportsCount: reports.filter((r) => r.status === 'open').length,
          activeInvitesCount: invites.filter(
            (i) => !i.is_revoked && (!i.expires_at || new Date(i.expires_at).getTime() > Date.now())
          ).length,
          channelCount: visibleChannels.length,
        },
        roles: ctx.roles,
        channels: visibleChannels,
        invites,
        bans,
        joinRequests,
        reports,
        auditLogs,
        migration009Applied,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load workspace.' });
    }
  });

  // 6. Update Group Overview, Personalization, Discovery, Notifications, Privacy & Security
  router.patch('/:groupId/settings', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group) {
      res.status(404).json({ error: 'Group not found.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const bodyKeys = Object.keys(body);
    if (bodyKeys.length === 0) {
      res.status(400).json({ error: 'No group settings fields provided.' });
      return;
    }

    const immutableKeys = ['id', 'type', 'dm_pair_key', 'created_by', 'created_at', 'invite_code'];
    if (bodyKeys.some((k) => immutableKeys.includes(k))) {
      res.status(403).json({ error: 'Forbidden: immutable or restricted conversation fields cannot be updated here.' });
      return;
    }

    const infoKeys = new Set([
      'name',
      'description',
      'icon_url',
      'banner_url',
      'accent_color',
      'icon_emoji',
      'category',
    ]);
    const settingsKeys = new Set([
      'is_public',
      'discoverable',
      'require_approval',
      'voice_room_enabled',
      'announcements_only',
      'privacy_level',
      'default_notifications',
      'slowmode_seconds',
    ]);
    const badgeKeys = new Set(['is_verified', 'is_featured']);

    const touchesBadges = bodyKeys.some((k) => badgeKeys.has(k));
    const touchesInfo = bodyKeys.some((k) => infoKeys.has(k));
    const touchesSettings = bodyKeys.some((k) => settingsKeys.has(k));
    const hasRecognizedKey = touchesBadges || touchesInfo || touchesSettings;

    if (!hasRecognizedKey) {
      res.status(400).json({ error: 'No valid group settings fields provided.' });
      return;
    }

    const isPlatformAdmin = touchesBadges
      ? await deps.isVerifiedPlatformAdmin(req.firebaseUser!, supabase)
      : false;

    if (touchesBadges && !isPlatformAdmin) {
      res.status(403).json({
        error: 'Forbidden: Only verified PRIME FLICK platform admins may assign verification or featured badges.',
      });
      return;
    }

    if (touchesInfo && !ctx.permissions.edit_group_info) {
      res.status(403).json({ error: 'Forbidden: missing edit_group_info permission.' });
      return;
    }

    if (touchesSettings && !ctx.permissions.manage_group_settings) {
      res.status(403).json({ error: 'Forbidden: missing manage_group_settings permission.' });
      return;
    }

    const updatePayload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if ('name' in body) {
      if (typeof body.name !== 'string') {
        res.status(400).json({ error: 'Group name must be a text string.' });
        return;
      }
      const clean = body.name.trim();
      if (clean.length < 2 || clean.length > 48) {
        res.status(400).json({ error: 'Group name must be between 2 and 48 characters.' });
        return;
      }
      updatePayload.name = clean;
    }

    if ('description' in body) {
      if (typeof body.description !== 'string') {
        res.status(400).json({ error: 'Group description must be a text string.' });
        return;
      }
      updatePayload.description = body.description.trim().slice(0, 300);
    }

    if ('icon_url' in body) {
      if (body.icon_url === null) {
        updatePayload.icon_url = null;
      } else {
        const safeUrl = isSafeHttpUrl(body.icon_url);
        if (!safeUrl) {
          res.status(400).json({ error: 'Invalid group icon URL.' });
          return;
        }
        updatePayload.icon_url = safeUrl;
      }
    }

    if ('banner_url' in body) {
      if (body.banner_url === null) {
        updatePayload.banner_url = null;
      } else {
        const safeUrl = isSafeHttpUrl(body.banner_url);
        if (!safeUrl) {
          res.status(400).json({ error: 'Invalid group banner URL.' });
          return;
        }
        updatePayload.banner_url = safeUrl;
      }
    }

    if ('accent_color' in body) {
      if (typeof body.accent_color !== 'string' || !/^#[0-9A-Fa-f]{6}$/.test(body.accent_color)) {
        res.status(400).json({ error: 'Accent color must be a valid 6-digit hex color.' });
        return;
      }
      updatePayload.accent_color = body.accent_color;
    }

    if ('icon_emoji' in body) {
      if (body.icon_emoji !== null && typeof body.icon_emoji !== 'string') {
        res.status(400).json({ error: 'Invalid group icon emoji.' });
        return;
      }
      updatePayload.icon_emoji =
        typeof body.icon_emoji === 'string' ? body.icon_emoji.trim().slice(0, 8) || null : null;
    }

    if ('category' in body) {
      if (typeof body.category !== 'string' || !VALID_CATEGORIES.has(body.category)) {
        res.status(400).json({ error: 'Invalid community category.' });
        return;
      }
      updatePayload.category = body.category;
    }

    if ('is_public' in body) {
      if (typeof body.is_public !== 'boolean') {
        res.status(400).json({ error: 'is_public must be a boolean.' });
        return;
      }
      updatePayload.is_public = body.is_public;
    }

    if ('discoverable' in body) {
      if (typeof body.discoverable !== 'boolean') {
        res.status(400).json({ error: 'discoverable must be a boolean.' });
        return;
      }
      updatePayload.discoverable = body.discoverable;
    }

    if ('require_approval' in body) {
      if (typeof body.require_approval !== 'boolean') {
        res.status(400).json({ error: 'require_approval must be a boolean.' });
        return;
      }
      updatePayload.require_approval = body.require_approval;
    }

    if ('voice_room_enabled' in body) {
      if (typeof body.voice_room_enabled !== 'boolean') {
        res.status(400).json({ error: 'voice_room_enabled must be a boolean.' });
        return;
      }
      updatePayload.voice_room_enabled = body.voice_room_enabled;
    }

    if ('announcements_only' in body) {
      if (typeof body.announcements_only !== 'boolean') {
        res.status(400).json({ error: 'announcements_only must be a boolean.' });
        return;
      }
      updatePayload.announcements_only = body.announcements_only;
    }

    if ('privacy_level' in body) {
      if (
        body.privacy_level !== 'open' &&
        body.privacy_level !== 'approval' &&
        body.privacy_level !== 'invite_only'
      ) {
        res.status(400).json({ error: 'Invalid privacy_level value.' });
        return;
      }
      updatePayload.privacy_level = body.privacy_level;
    }

    if ('default_notifications' in body) {
      if (
        body.default_notifications !== 'all' &&
        body.default_notifications !== 'mentions' &&
        body.default_notifications !== 'none'
      ) {
        res.status(400).json({ error: 'Invalid default_notifications value.' });
        return;
      }
      updatePayload.default_notifications = body.default_notifications;
    }

    if ('slowmode_seconds' in body) {
      if (
        typeof body.slowmode_seconds !== 'number' ||
        !Number.isFinite(body.slowmode_seconds) ||
        body.slowmode_seconds < 0 ||
        body.slowmode_seconds > 21600
      ) {
        res.status(400).json({ error: 'slowmode_seconds must be between 0 and 21600.' });
        return;
      }
      updatePayload.slowmode_seconds = Math.round(body.slowmode_seconds);
    }

    if ('is_verified' in body) {
      if (typeof body.is_verified !== 'boolean') {
        res.status(400).json({ error: 'is_verified must be a boolean.' });
        return;
      }
      updatePayload.is_verified = body.is_verified;
    }

    if ('is_featured' in body) {
      if (typeof body.is_featured !== 'boolean') {
        res.status(400).json({ error: 'is_featured must be a boolean.' });
        return;
      }
      updatePayload.is_featured = body.is_featured;
    }

    try {
      let updateRes = await supabase
        .from('conversations')
        .update(updatePayload)
        .eq('id', groupId)
        .select('*')
        .single();

      if (updateRes.error && isMissingMigration009TableError(updateRes.error)) {
        // Fallback cleanly to Migration 005 columns when Migration 009 columns aren't applied yet
        const legacyAllowedKeys = [
          'name',
          'description',
          'icon_url',
          'banner_url',
          'is_public',
          'voice_room_enabled',
          'announcements_only',
          'updated_at',
        ] as const;
        const legacyPayload: Record<string, unknown> = {};
        for (const k of legacyAllowedKeys) {
          if (k in updatePayload) {
            legacyPayload[k] = updatePayload[k];
          }
        }
        const meaningfulLegacyKeys = Object.keys(legacyPayload).filter((k) => k !== 'updated_at');
        if (meaningfulLegacyKeys.length === 0) {
          res.status(400).json({
            error:
              'These advanced community fields require database Migration 009 to be applied in Supabase SQL Editor.',
          });
          return;
        }
        updateRes = await supabase
          .from('conversations')
          .update(legacyPayload)
          .eq('id', groupId)
          .select('*')
          .single();
      }

      if (updateRes.error || !updateRes.data) {
        throw updateRes.error || new Error('Unable to update settings.');
      }

      await recordAudit(supabase, {
        conversationId: groupId,
        actorId: caller.id,
        action: 'settings_updated',
        targetType: 'group',
        targetId: groupId,
        details: { updatedKeys: Object.keys(updatePayload).filter((k) => k !== 'updated_at') },
      });

      res.json({ group: updateRes.data });
    } catch (err) {
      const errObj = err && typeof err === 'object' ? (err as { code?: string; message?: string }) : null;
      const status = errObj?.code === '42501' ? 403 : 500;
      const message =
        err instanceof Error
          ? err.message
          : typeof errObj?.message === 'string' && errObj.message.trim()
          ? errObj.code
            ? `[${errObj.code}] ${errObj.message}`
            : errObj.message
          : 'Unable to update settings.';
      res.status(status).json({ error: message });
    }
  });

  // 7. Transfer Ownership (Owner Only)
  router.post('/:groupId/transfer-ownership', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const groupId = req.params.groupId;
    const newOwnerId = typeof req.body?.newOwnerId === 'string' ? req.body.newOwnerId.trim() : '';
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group || ctx.member?.role !== 'owner') {
      res.status(403).json({ error: 'Only the current group owner can transfer ownership.' });
      return;
    }
    if (!newOwnerId || newOwnerId === caller.id) {
      res.status(400).json({ error: 'Select another existing member to receive ownership.' });
      return;
    }

    const { data: targetMem } = await supabase
      .from('conversation_members')
      .select('user_id')
      .eq('conversation_id', groupId)
      .eq('user_id', newOwnerId)
      .maybeSingle();
    if (!targetMem) {
      res.status(404).json({ error: 'Target member does not belong to this group.' });
      return;
    }

    await supabase
      .from('conversation_members')
      .update({ role: 'admin' })
      .eq('conversation_id', groupId)
      .eq('user_id', caller.id);
    await supabase
      .from('conversation_members')
      .update({ role: 'owner', can_post_announcements: true })
      .eq('conversation_id', groupId)
      .eq('user_id', newOwnerId);
    await supabase
      .from('conversations')
      .update({ created_by: newOwnerId, updated_at: new Date().toISOString() })
      .eq('id', groupId);

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'ownership_transferred',
      targetType: 'member',
      targetId: newOwnerId,
      details: { previousOwnerId: caller.id, newOwnerId },
    });

    res.json({ ok: true, newOwnerId });
  });

  // 8. Delete Group (Owner Only with Name Confirmation)
  router.delete('/:groupId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const groupId = req.params.groupId;
    const confirmName = typeof req.body?.confirmName === 'string' ? req.body.confirmName.trim() : '';
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group) {
      res.status(404).json({ error: 'Group not found.' });
      return;
    }
    if (ctx.member?.role !== 'owner') {
      res.status(403).json({ error: 'Only the group owner can permanently delete this group.' });
      return;
    }
    if (confirmName !== (ctx.group.name || '').trim()) {
      res.status(400).json({ error: 'Confirmation group name does not match.' });
      return;
    }

    const { error } = await supabase.from('conversations').delete().eq('id', groupId);
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    res.json({ deleted: true });
  });

  // 9. Leave Group (Blocks sole owner from leaving without transferring ownership)
  router.post('/:groupId/leave', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group || !ctx.member) {
      res.status(404).json({ error: 'Membership not found.' });
      return;
    }
    if (ctx.member.role === 'owner') {
      res.status(400).json({
        error: 'Group owners must transfer ownership to another member or delete the group before leaving.',
      });
      return;
    }

    await supabase
      .from('voice_room_participants')
      .delete()
      .eq('conversation_id', groupId)
      .eq('user_id', caller.id);
    const { error } = await supabase
      .from('conversation_members')
      .delete()
      .eq('conversation_id', groupId)
      .eq('user_id', caller.id);
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'member_left',
      targetType: 'member',
      targetId: caller.id,
    });

    res.json({ left: true });
  });

  // 10. Custom Roles CRUD
  router.post('/:groupId/roles', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_roles) {
      res.status(403).json({ error: 'Missing manage_roles permission.' });
      return;
    }

    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (name.length < 2 || name.length > 32) {
      res.status(400).json({ error: 'Role name must be between 2 and 32 characters.' });
      return;
    }
    const color =
      typeof req.body?.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(req.body.color)
        ? req.body.color
        : '#DC2626';
    const slug = `${slugify(name).slice(0, 24)}-${crypto.randomBytes(2).toString('hex')}`;
    const permissions = normalizePermissions(req.body?.permissions, 'member');

    const { data, error } = await supabase
      .from('group_roles')
      .insert({
        conversation_id: groupId,
        name,
        slug,
        color,
        position: 20,
        is_system: false,
        permissions,
      })
      .select('*')
      .single();

    if (error) {
      res.status(isMissingMigration009TableError(error) ? 503 : 400).json({ error: error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'role_created',
      targetType: 'role',
      targetId: data.id,
      details: { name, color },
    });

    res.status(201).json({ role: data });
  });

  router.patch('/:groupId/roles/:roleId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, roleId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_roles) {
      res.status(403).json({ error: 'Missing manage_roles permission.' });
      return;
    }

    const { data: targetRole } = await supabase
      .from('group_roles')
      .select('*')
      .eq('id', roleId)
      .eq('conversation_id', groupId)
      .maybeSingle();

    if (!targetRole) {
      res.status(404).json({ error: 'Role not found.' });
      return;
    }
    if (targetRole.slug === 'owner') {
      res.status(403).json({ error: 'Owner role permissions are immutable.' });
      return;
    }
    if (targetRole.slug === 'admin' && ctx.member?.role !== 'owner') {
      res.status(403).json({ error: 'Only the group owner can modify Admin permissions.' });
      return;
    }

    const updatePayload: Record<string, unknown> = {};
    if (!targetRole.is_system && typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) {
      updatePayload.name = req.body.name.trim().slice(0, 32);
    }
    if (typeof req.body?.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(req.body.color)) {
      updatePayload.color = req.body.color;
    }
    if (req.body?.permissions && typeof req.body.permissions === 'object') {
      updatePayload.permissions = normalizePermissions(req.body.permissions, 'member');
    }

    const { data, error } = await supabase
      .from('group_roles')
      .update(updatePayload)
      .eq('id', roleId)
      .select('*')
      .single();

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'role_updated',
      targetType: 'role',
      targetId: roleId,
      details: { slug: targetRole.slug },
    });

    res.json({ role: data });
  });

  router.delete('/:groupId/roles/:roleId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, roleId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_roles) {
      res.status(403).json({ error: 'Missing manage_roles permission.' });
      return;
    }

    const { data: targetRole } = await supabase
      .from('group_roles')
      .select('id, is_system, name')
      .eq('id', roleId)
      .eq('conversation_id', groupId)
      .maybeSingle();

    if (!targetRole) {
      res.status(404).json({ error: 'Role not found.' });
      return;
    }
    if (targetRole.is_system) {
      res.status(403).json({ error: 'Built-in system roles cannot be deleted.' });
      return;
    }

    await supabase.from('group_roles').delete().eq('id', roleId);
    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'role_deleted',
      targetType: 'role',
      targetId: roleId,
      details: { name: targetRole.name },
    });

    res.json({ deleted: true });
  });

  // 11. Member Role Assignment & Self Notification Preference
  router.patch('/:groupId/members/:userId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, userId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group || !ctx.member) {
      res.status(403).json({ error: 'You are not a member of this group.' });
      return;
    }

    const { data: targetMem } = await supabase
      .from('conversation_members')
      .select('*')
      .eq('conversation_id', groupId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!targetMem) {
      res.status(404).json({ error: 'Target member not found.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const updatePayload: Record<string, unknown> = {};

    if (body.notify_level === 'all' || body.notify_level === 'mentions' || body.notify_level === 'mute') {
      if (userId !== caller.id) {
        res.status(403).json({ error: 'Only members can change their own notification preferences.' });
        return;
      }
      updatePayload.notify_level = body.notify_level;
      updatePayload.muted = body.notify_level === 'mute';
    }

    if ('role' in body || 'custom_role_id' in body) {
      const callerRole = ctx.member.role as GroupRole;
      if (callerRole !== 'owner' && !ctx.permissions.manage_roles) {
        res.status(403).json({ error: 'Forbidden: missing manage_roles permission.' });
        return;
      }
      if (targetMem.role === 'owner' || userId === ctx.group.created_by) {
        res.status(403).json({ error: 'Owner role can only be changed via Transfer Ownership.' });
        return;
      }
      if (typeof body.role === 'string') {
        if (!VALID_ROLES.has(body.role as GroupRole) || body.role === 'owner') {
          res.status(400).json({ error: 'Invalid assignable role.' });
          return;
        }
        if (callerRole !== 'owner' && (targetMem.role === 'admin' || body.role === 'admin')) {
          res.status(403).json({ error: 'Only the group owner can assign or revoke Admin role.' });
          return;
        }
        updatePayload.role = body.role;
      }
      if ('custom_role_id' in body) {
        updatePayload.custom_role_id =
          typeof body.custom_role_id === 'string' && body.custom_role_id.trim()
            ? body.custom_role_id.trim()
            : null;
      }
    }

    if (Object.keys(updatePayload).length === 0) {
      res.status(400).json({ error: 'No valid member fields provided.' });
      return;
    }

    const { data, error } = await supabase
      .from('conversation_members')
      .update(updatePayload)
      .eq('conversation_id', groupId)
      .eq('user_id', userId)
      .select('*')
      .single();

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    if ('role' in updatePayload || 'custom_role_id' in updatePayload) {
      await recordAudit(supabase, {
        conversationId: groupId,
        actorId: caller.id,
        action: 'member_role_updated',
        targetType: 'member',
        targetId: userId,
        details: updatePayload,
      });
    }

    res.json({ member: data });
  });

  // 12. Mute, Kick, Ban, Unban
  router.post('/:groupId/members/:userId/mute', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const rate = checkSlidingRateLimit(`mod:${caller.id}`, 25, 60_000);
    if (!rate.allowed) {
      res.status(429).json({ error: `Rate limit reached. Retry in ${rate.retryAfterSec}s.` });
      return;
    }

    const { groupId, userId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.mute_members) {
      res.status(403).json({ error: 'Forbidden: missing mute_members permission.' });
      return;
    }

    const { data: targetMem } = await supabase
      .from('conversation_members')
      .select('role')
      .eq('conversation_id', groupId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!targetMem) {
      res.status(404).json({ error: 'Member not found.' });
      return;
    }
    const targetRole = (userId === ctx.group?.created_by ? 'owner' : targetMem.role) as GroupRole;
    if (targetRole === 'owner' || ROLE_RANK[targetRole] >= ROLE_RANK[ctx.member!.role as GroupRole]) {
      res.status(403).json({ error: 'Cannot mute a member with equal or higher rank.' });
      return;
    }

    const minutes = Number(req.body?.minutes ?? 30);
    const mutedUntil =
      minutes > 0 ? new Date(Date.now() + Math.min(minutes, 43200) * 60_000).toISOString() : null;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 200) : null;

    const { error } = await supabase
      .from('conversation_members')
      .update({ muted_until: mutedUntil, muted_reason: mutedUntil ? reason : null })
      .eq('conversation_id', groupId)
      .eq('user_id', userId);

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: mutedUntil ? 'member_muted' : 'member_unmuted',
      targetType: 'member',
      targetId: userId,
      details: { minutes, reason },
    });

    res.json({ ok: true, mutedUntil });
  });

  router.post('/:groupId/members/:userId/kick', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const rate = checkSlidingRateLimit(`mod:${caller.id}`, 25, 60_000);
    if (!rate.allowed) {
      res.status(429).json({ error: `Rate limit reached. Retry in ${rate.retryAfterSec}s.` });
      return;
    }

    const { groupId, userId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.kick_members) {
      res.status(403).json({ error: 'Forbidden: missing kick_members permission.' });
      return;
    }

    const { data: targetMem } = await supabase
      .from('conversation_members')
      .select('role')
      .eq('conversation_id', groupId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!targetMem) {
      res.status(404).json({ error: 'Member not found.' });
      return;
    }
    const targetRole = (userId === ctx.group?.created_by ? 'owner' : targetMem.role) as GroupRole;
    if (targetRole === 'owner' || ROLE_RANK[targetRole] >= ROLE_RANK[ctx.member!.role as GroupRole]) {
      res.status(403).json({ error: 'Cannot kick a member with equal or higher rank.' });
      return;
    }

    await supabase.from('voice_room_participants').delete().eq('conversation_id', groupId).eq('user_id', userId);
    const { error } = await supabase
      .from('conversation_members')
      .delete()
      .eq('conversation_id', groupId)
      .eq('user_id', userId);

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'member_kicked',
      targetType: 'member',
      targetId: userId,
    });

    res.json({ kicked: true });
  });

  router.post('/:groupId/members/:userId/ban', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const rate = checkSlidingRateLimit(`mod:${caller.id}`, 25, 60_000);
    if (!rate.allowed) {
      res.status(429).json({ error: `Rate limit reached. Retry in ${rate.retryAfterSec}s.` });
      return;
    }

    const { groupId, userId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.ban_members) {
      res.status(403).json({ error: 'Forbidden: missing ban_members permission.' });
      return;
    }

    const { data: targetMem } = await supabase
      .from('conversation_members')
      .select('role')
      .eq('conversation_id', groupId)
      .eq('user_id', userId)
      .maybeSingle();

    if (targetMem && (targetMem.role === 'owner' || ROLE_RANK[targetMem.role as GroupRole] >= ROLE_RANK[ctx.member!.role as GroupRole])) {
      res.status(403).json({ error: 'Cannot ban the group owner or equal/higher ranked members.' });
      return;
    }

    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';
    const { error: banErr } = await supabase.from('group_bans').upsert(
      {
        conversation_id: groupId,
        user_id: userId,
        banned_by: caller.id,
        reason,
      },
      { onConflict: 'conversation_id,user_id' }
    );
    if (banErr) {
      res.status(isMissingMigration009TableError(banErr) ? 503 : 400).json({ error: banErr.message });
      return;
    }

    await supabase.from('voice_room_participants').delete().eq('conversation_id', groupId).eq('user_id', userId);
    await supabase.from('conversation_members').delete().eq('conversation_id', groupId).eq('user_id', userId);

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'member_banned',
      targetType: 'member',
      targetId: userId,
      details: { reason },
    });

    res.json({ banned: true });
  });

  router.delete('/:groupId/bans/:userId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, userId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.ban_members) {
      res.status(403).json({ error: 'Forbidden: missing ban_members permission.' });
      return;
    }

    await supabase.from('group_bans').delete().eq('conversation_id', groupId).eq('user_id', userId);
    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'member_unbanned',
      targetType: 'member',
      targetId: userId,
    });
    res.json({ unbanned: true });
  });

  // 13. Join Requests Approve/Reject
  router.post('/:groupId/join-requests/:requestId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, requestId } = req.params;
    const action = req.body?.action === 'approved' ? 'approved' : req.body?.action === 'rejected' ? 'rejected' : null;
    if (!action) {
      res.status(400).json({ error: 'Invalid action; expected approved or rejected.' });
      return;
    }

    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_members) {
      res.status(403).json({ error: 'Forbidden: missing manage_members permission.' });
      return;
    }

    const { data: jr } = await supabase
      .from('group_join_requests')
      .select('*')
      .eq('id', requestId)
      .eq('conversation_id', groupId)
      .maybeSingle();

    if (!jr) {
      res.status(404).json({ error: 'Join request not found.' });
      return;
    }

    await supabase
      .from('group_join_requests')
      .update({ status: action, reviewed_by: caller.id, reviewed_at: new Date().toISOString() })
      .eq('id', requestId);

    if (action === 'approved') {
      await supabase
        .from('conversation_members')
        .upsert({ conversation_id: groupId, user_id: jr.user_id, role: 'member' }, { onConflict: 'conversation_id,user_id' });
      await supabase.from('notifications').insert({
        user_id: jr.user_id,
        actor_id: caller.id,
        type: 'group_invite',
        title: `Approved for ${ctx.group?.name || 'Community'}`,
        body: 'Your request to join was approved. Welcome to the squad!',
        entity_id: groupId,
      });
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: `join_request_${action}`,
      targetType: 'member',
      targetId: jr.user_id,
    });

    res.json({ ok: true, status: action });
  });

  // 14. Invites with Expiration & Usage Limits
  router.post('/:groupId/invites', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const rate = checkSlidingRateLimit(`invite:${caller.id}`, 10, 60_000);
    if (!rate.allowed) {
      res.status(429).json({ error: `Invite rate limit exceeded. Retry in ${rate.retryAfterSec}s.` });
      return;
    }

    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.invite_members) {
      res.status(403).json({ error: 'Forbidden: missing invite_members permission.' });
      return;
    }

    const expiresInHours = req.body?.expiresInHours ? Number(req.body.expiresInHours) : null;
    const maxUses = req.body?.maxUses ? Number(req.body.maxUses) : null;

    const expiresAt =
      expiresInHours && Number.isFinite(expiresInHours) && expiresInHours > 0
        ? new Date(Date.now() + Math.min(expiresInHours, 720) * 3_600_000).toISOString()
        : null;
    const cleanMaxUses =
      maxUses && Number.isFinite(maxUses) && maxUses > 0 ? Math.min(1000, Math.round(maxUses)) : null;

    const token = makeInviteToken();
    const { data, error } = await supabase
      .from('group_invites')
      .insert({
        conversation_id: groupId,
        token,
        created_by: caller.id,
        max_uses: cleanMaxUses,
        expires_at: expiresAt,
      })
      .select('*')
      .single();

    if (error) {
      res.status(isMissingMigration009TableError(error) ? 503 : 400).json({ error: error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'invite_created',
      targetType: 'invite',
      targetId: data.id,
      details: { maxUses: cleanMaxUses, expiresAt },
    });

    res.status(201).json({ invite: data });
  });

  router.delete('/:groupId/invites/:inviteId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, inviteId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.invite_members && !ctx.permissions.manage_group_settings) {
      res.status(403).json({ error: 'Forbidden: missing permission to revoke invite links.' });
      return;
    }

    await supabase
      .from('group_invites')
      .update({ is_revoked: true })
      .eq('id', inviteId)
      .eq('conversation_id', groupId);

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'invite_revoked',
      targetType: 'invite',
      targetId: inviteId,
    });

    res.json({ revoked: true });
  });

  // 15. Channels CRUD & Reordering
  router.post('/:groupId/channels', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_channels) {
      res.status(403).json({ error: 'Forbidden: missing manage_channels permission.' });
      return;
    }

    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (name.length < 1 || name.length > 48) {
      res.status(400).json({ error: 'Channel name must be between 1 and 48 characters.' });
      return;
    }
    const channelType = VALID_CHANNEL_TYPES.has(req.body?.channel_type)
      ? (req.body.channel_type as GroupChannelType)
      : 'text';
    const description =
      typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 240) : '';
    const isPrivate = Boolean(req.body?.is_private || channelType === 'staff');
    const isReadonly = Boolean(req.body?.is_readonly || channelType === 'announcement');
    const allowedRoles = Array.isArray(req.body?.allowed_roles)
      ? (req.body.allowed_roles as string[]).filter(Boolean)
      : isPrivate
      ? ['owner', 'admin', 'moderator', 'staff']
      : ['owner', 'admin', 'moderator', 'staff', 'member'];
    const slug = `${slugify(name)}-${crypto.randomBytes(2).toString('hex')}`;

    const { data: existingCount } = await supabase
      .from('group_channels')
      .select('id', { count: 'exact', head: true })
      .eq('conversation_id', groupId);

    const { data, error } = await supabase
      .from('group_channels')
      .insert({
        conversation_id: groupId,
        name,
        slug,
        description,
        channel_type: channelType,
        position: (existingCount as unknown as { count?: number })?.count ?? 10,
        is_private: isPrivate,
        allowed_roles: allowedRoles,
        is_readonly: isReadonly,
      })
      .select('*')
      .single();

    if (error) {
      res.status(isMissingMigration009TableError(error) ? 503 : 400).json({ error: error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'channel_created',
      targetType: 'channel',
      targetId: data.id,
      details: { name, channelType, isPrivate },
    });

    res.status(201).json({ channel: data });
  });

  router.patch('/:groupId/channels/:channelId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, channelId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_channels) {
      res.status(403).json({ error: 'Forbidden: missing manage_channels permission.' });
      return;
    }

    const updatePayload: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 1) {
      updatePayload.name = req.body.name.trim().slice(0, 48);
    }
    if (typeof req.body?.description === 'string') {
      updatePayload.description = req.body.description.trim().slice(0, 240);
    }
    if (typeof req.body?.is_private === 'boolean') {
      updatePayload.is_private = req.body.is_private;
    }
    if (typeof req.body?.is_readonly === 'boolean') {
      updatePayload.is_readonly = req.body.is_readonly;
    }
    if (Array.isArray(req.body?.allowed_roles)) {
      updatePayload.allowed_roles = req.body.allowed_roles.filter((r: unknown) => typeof r === 'string');
    }

    const { data, error } = await supabase
      .from('group_channels')
      .update(updatePayload)
      .eq('id', channelId)
      .eq('conversation_id', groupId)
      .select('*')
      .single();

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'channel_updated',
      targetType: 'channel',
      targetId: channelId,
    });

    res.json({ channel: data });
  });

  router.delete('/:groupId/channels/:channelId', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, channelId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_channels) {
      res.status(403).json({ error: 'Forbidden: missing manage_channels permission.' });
      return;
    }

    const { data: ch } = await supabase
      .from('group_channels')
      .select('slug, name')
      .eq('id', channelId)
      .eq('conversation_id', groupId)
      .maybeSingle();

    if (!ch) {
      res.status(404).json({ error: 'Channel not found.' });
      return;
    }
    if (ch.slug === 'general') {
      res.status(400).json({ error: 'The default #general channel cannot be deleted.' });
      return;
    }

    await supabase.from('group_channels').delete().eq('id', channelId).eq('conversation_id', groupId);
    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'channel_deleted',
      targetType: 'channel',
      targetId: channelId,
      details: { name: ch.name },
    });

    res.json({ deleted: true });
  });

  router.post('/:groupId/channels/reorder', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const groupId = req.params.groupId;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_channels) {
      res.status(403).json({ error: 'Forbidden: missing manage_channels permission.' });
      return;
    }

    const orderedIds = Array.isArray(req.body?.channelIds)
      ? (req.body.channelIds as unknown[]).filter((id): id is string => typeof id === 'string')
      : [];

    for (let i = 0; i < orderedIds.length; i++) {
      await supabase
        .from('group_channels')
        .update({ position: i })
        .eq('id', orderedIds[i])
        .eq('conversation_id', groupId);
    }

    res.json({ ok: true });
  });

  // 16. Reports Resolution & Message Pin / Forward
  router.post('/:groupId/reports/:reportId/resolve', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, reportId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.manage_messages) {
      res.status(403).json({ error: 'Forbidden: missing manage_messages permission.' });
      return;
    }

    const status = req.body?.status === 'reviewed' ? 'reviewed' : 'resolved';
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 300) : null;

    const { data, error } = await supabase
      .from('reports')
      .update({
        status,
        resolution_note: note,
        resolved_by: caller.id,
        resolved_at: new Date().toISOString(),
      })
      .eq('id', reportId)
      .eq('conversation_id', groupId)
      .select('*')
      .single();

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'report_resolved',
      targetType: 'report',
      targetId: reportId,
      details: { status },
    });

    res.json({ report: data });
  });

  router.post('/:groupId/messages/:messageId/pin', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId, messageId } = req.params;
    const ctx = await getGroupContext(supabase, groupId, caller.id);
    if (!ctx.permissions.pin_messages) {
      res.status(403).json({ error: 'Forbidden: missing pin_messages permission.' });
      return;
    }

    const { data: msg } = await supabase
      .from('messages')
      .select('id, pinned_at, deleted_at')
      .eq('id', messageId)
      .eq('conversation_id', groupId)
      .maybeSingle();

    if (!msg || msg.deleted_at) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }

    const nextPinnedAt = msg.pinned_at ? null : new Date().toISOString();
    const { data, error } = await supabase
      .from('messages')
      .update({
        pinned_at: nextPinnedAt,
        pinned_by: nextPinnedAt ? caller.id : null,
      })
      .eq('id', messageId)
      .select('*')
      .single();

    if (error) {
      res.status(isMissingMigration009TableError(error) ? 503 : 400).json({ error: error.message });
      return;
    }

    await recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: nextPinnedAt ? 'message_pinned' : 'message_unpinned',
      targetType: 'message',
      targetId: messageId,
    });

    res.json({ message: data });
  });

  // Fetch real reads & reactions for messages inside a verified conversation membership
  router.get('/conversations/:conversationId/message-meta', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const conversationId = String(req.params.conversationId || '').trim();
    if (!conversationId) {
      res.status(400).json({ error: 'conversationId is required.' });
      return;
    }

    const { data: membership, error: memErr } = await supabase
      .from('conversation_members')
      .select('user_id')
      .eq('conversation_id', conversationId)
      .eq('user_id', caller.id)
      .maybeSingle();
    if (memErr) {
      res.status(500).json({ error: 'Failed to verify conversation membership.' });
      return;
    }
    if (!membership) {
      res.status(403).json({ error: 'Forbidden: membership required in this conversation.' });
      return;
    }

    const rawIds = typeof req.query?.ids === 'string' ? req.query.ids : '';
    const requestedIds = Array.from(
      new Set(
        rawIds
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      )
    ).slice(0, 100);

    if (requestedIds.length === 0) {
      res.json({ reactions: [], reads: [] });
      return;
    }

    // Scope strictly to message IDs that belong to this conversation
    const { data: validMsgs, error: msgErr } = await supabase
      .from('messages')
      .select('id')
      .eq('conversation_id', conversationId)
      .in('id', requestedIds);
    if (msgErr) {
      res.status(500).json({ error: 'Failed to verify messages in conversation.' });
      return;
    }
    const validIds = (validMsgs ?? []).map((m) => String(m.id));
    if (validIds.length === 0) {
      res.json({ reactions: [], reads: [] });
      return;
    }

    const [{ data: reactions }, { data: reads }] = await Promise.all([
      supabase.from('message_reactions').select('id, message_id, user_id, emoji, created_at').in('message_id', validIds),
      supabase.from('message_reads').select('message_id, user_id, read_at').in('message_id', validIds),
    ]);

    res.json({
      reactions: reactions ?? [],
      reads: reads ?? [],
    });
  });

  // Mark incoming messages as read securely (never allows self-read receipts)
  router.post('/conversations/:conversationId/reads', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const conversationId = String(req.params.conversationId || '').trim();
    if (!conversationId) {
      res.status(400).json({ error: 'conversationId is required.' });
      return;
    }

    const { data: membership, error: memErr } = await supabase
      .from('conversation_members')
      .select('user_id')
      .eq('conversation_id', conversationId)
      .eq('user_id', caller.id)
      .maybeSingle();
    if (memErr) {
      res.status(500).json({ error: 'Failed to verify conversation membership.' });
      return;
    }
    if (!membership) {
      res.status(403).json({ error: 'Forbidden: membership required in this conversation.' });
      return;
    }

    const readAt = new Date().toISOString();
    await supabase
      .from('conversation_members')
      .update({ last_read_at: readAt })
      .eq('conversation_id', conversationId)
      .eq('user_id', caller.id);

    const rawIds = Array.isArray(req.body?.messageIds) ? req.body.messageIds : [];
    const candidateIds = Array.from(
      new Set(
        rawIds
          .filter((id: unknown): id is string => typeof id === 'string')
          .map((id: string) => id.trim())
          .filter(Boolean)
      )
    ).slice(0, 100);

    if (candidateIds.length === 0) {
      res.json({ markedIds: [], readAt });
      return;
    }

    // Only allow marking messages that belong to this conversation and were sent by someone else
    const { data: targetMsgs, error: msgErr } = await supabase
      .from('messages')
      .select('id, sender_id')
      .eq('conversation_id', conversationId)
      .in('id', candidateIds);
    if (msgErr) {
      res.status(500).json({ error: 'Failed to validate messages for read receipt.' });
      return;
    }

    const eligibleIds = (targetMsgs ?? [])
      .filter((m) => m.sender_id !== caller.id)
      .map((m) => String(m.id));

    if (eligibleIds.length === 0) {
      res.json({ markedIds: [], readAt });
      return;
    }

    const rows = eligibleIds.map((id) => ({
      message_id: id,
      user_id: caller.id,
      read_at: readAt,
    }));

    const { error: upsertErr } = await supabase
      .from('message_reads')
      .upsert(rows, { onConflict: 'message_id,user_id', ignoreDuplicates: true });
    if (upsertErr) {
      res.status(400).json({ error: upsertErr.message });
      return;
    }

    res.json({ markedIds: eligibleIds, readAt });
  });

  // Toggle a message reaction securely with duplicate prevention
  router.post('/messages/:messageId/reactions', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const messageId = String(req.params.messageId || '').trim();
    const emoji = typeof req.body?.emoji === 'string' ? req.body.emoji.trim() : '';
    if (!messageId || !emoji || emoji.length > 16) {
      res.status(400).json({ error: 'Valid messageId and emoji are required.' });
      return;
    }

    const { data: msgRow, error: msgErr } = await supabase
      .from('messages')
      .select('id, conversation_id, deleted_at')
      .eq('id', messageId)
      .maybeSingle();
    if (msgErr) {
      res.status(500).json({ error: 'Failed to load message.' });
      return;
    }
    if (!msgRow || msgRow.deleted_at) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }

    const { data: membership, error: memErr } = await supabase
      .from('conversation_members')
      .select('user_id')
      .eq('conversation_id', msgRow.conversation_id)
      .eq('user_id', caller.id)
      .maybeSingle();
    if (memErr) {
      res.status(500).json({ error: 'Failed to verify conversation membership.' });
      return;
    }
    if (!membership) {
      res.status(403).json({ error: 'Forbidden: membership required to react in this conversation.' });
      return;
    }

    const { data: existingRows, error: findErr } = await supabase
      .from('message_reactions')
      .select('id')
      .eq('message_id', messageId)
      .eq('user_id', caller.id)
      .eq('emoji', emoji);
    if (findErr) {
      res.status(500).json({ error: findErr.message });
      return;
    }

    let action: 'added' | 'removed' = 'added';
    if (existingRows && existingRows.length > 0) {
      const { error: delErr } = await supabase
        .from('message_reactions')
        .delete()
        .eq('message_id', messageId)
        .eq('user_id', caller.id)
        .eq('emoji', emoji);
      if (delErr) {
        res.status(400).json({ error: delErr.message });
        return;
      }
      action = 'removed';
    } else {
      const { error: insErr } = await supabase
        .from('message_reactions')
        .insert({ message_id: messageId, user_id: caller.id, emoji });
      if (insErr && insErr.code !== '23505') {
        res.status(400).json({ error: insErr.message });
        return;
      }
      action = 'added';
    }

    const { data: reactions } = await supabase
      .from('message_reactions')
      .select('id, message_id, user_id, emoji, created_at')
      .eq('message_id', messageId)
      .order('created_at', { ascending: true });

    res.json({
      action,
      messageId,
      conversationId: msgRow.conversation_id,
      reactions: reactions ?? [],
    });
  });

  router.post('/messages/:messageId/forward', deps.authMiddleware, async (req: GroupsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { messageId } = req.params;
    const targetConvId = typeof req.body?.targetConversationId === 'string' ? req.body.targetConversationId.trim() : '';
    const targetChannelId =
      typeof req.body?.targetChannelId === 'string' && req.body.targetChannelId.trim()
        ? req.body.targetChannelId.trim()
        : null;

    if (!targetConvId) {
      res.status(400).json({ error: 'targetConversationId is required.' });
      return;
    }

    const { data: srcMsg, error: srcErr } = await supabase
      .from('messages')
      .select('*')
      .eq('id', messageId)
      .maybeSingle();
    if (srcErr) {
      res.status(500).json({ error: 'Failed to load source message.' });
      return;
    }
    if (!srcMsg || srcMsg.deleted_at) {
      res.status(404).json({ error: 'Source message not found.' });
      return;
    }

    // Verify caller belongs to BOTH source and target conversations using base schema columns
    // so missing optional columns (like muted_until on pre-Migration-009 DBs) never cause false 403s.
    const [srcMemRes, dstMemRes] = await Promise.all([
      supabase
        .from('conversation_members')
        .select('user_id')
        .eq('conversation_id', srcMsg.conversation_id)
        .eq('user_id', caller.id)
        .maybeSingle(),
      supabase
        .from('conversation_members')
        .select('user_id')
        .eq('conversation_id', targetConvId)
        .eq('user_id', caller.id)
        .maybeSingle(),
    ]);

    if (srcMemRes.error || dstMemRes.error) {
      res.status(500).json({ error: 'Unable to verify conversation membership.' });
      return;
    }

    if (!srcMemRes.data) {
      res.status(403).json({ error: 'Forbidden: you are not a member of the source conversation.' });
      return;
    }
    if (!dstMemRes.data) {
      res.status(403).json({ error: 'Forbidden: you are not a member of the target conversation.' });
      return;
    }

    // Optional mute check only when muted_until column exists on this database schema
    const muteRes = await supabase
      .from('conversation_members')
      .select('muted_until')
      .eq('conversation_id', targetConvId)
      .eq('user_id', caller.id)
      .maybeSingle();
    if (!muteRes.error && muteRes.data?.muted_until) {
      if (new Date(String(muteRes.data.muted_until)).getTime() > Date.now()) {
        res.status(403).json({ error: 'You are currently muted in the target group.' });
        return;
      }
    }

    const { data: srcSender } = await supabase
      .from('profiles')
      .select('display_name')
      .eq('id', srcMsg.sender_id)
      .maybeSingle();

    const forwardedFromName =
      (typeof srcMsg.forwarded_from_name === 'string' && srcMsg.forwarded_from_name.trim()) ||
      srcSender?.display_name ||
      'FLICK Member';

    const insertPayload: Record<string, unknown> = {
      conversation_id: targetConvId,
      sender_id: caller.id,
      content: srcMsg.content || '',
      message_type: srcMsg.message_type === 'system' ? 'text' : srcMsg.message_type,
      attachment_url: srcMsg.attachment_url,
      attachment_name: srcMsg.attachment_name,
      attachment_mime: srcMsg.attachment_mime,
      attachment_size: srcMsg.attachment_size,
      duration_seconds: srcMsg.duration_seconds,
      ...(targetChannelId ? { channel_id: targetChannelId } : {}),
      forwarded_from_id: srcMsg.id,
      forwarded_from_name: forwardedFromName,
    };

    let created = await supabase.from('messages').insert(insertPayload).select('*').single();
    if (created.error && isMissingMigration009TableError(created.error)) {
      delete insertPayload.forwarded_from_id;
      delete insertPayload.forwarded_from_name;
      delete insertPayload.channel_id;
      created = await supabase.from('messages').insert(insertPayload).select('*').single();
    }

    if (created.error) {
      res.status(400).json({ error: created.error.message });
      return;
    }

    res.status(201).json({
      message: {
        ...created.data,
        forwarded_from_id: created.data.forwarded_from_id ?? srcMsg.id,
        forwarded_from_name: created.data.forwarded_from_name ?? forwardedFromName,
      },
    });
  });

  return router;
}
