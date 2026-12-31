import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { VerifiedFirebaseUser } from '../server.ts';
import {
  resolveChannelPermissions,
  type ChannelPermissionOverrideRecord,
} from '../src/lib/channelPermissions.ts';
import { isBlockedPair, sendPollPushBatch } from './pushService.ts';
import { DEFAULT_ROLE_PERMISSIONS } from './groupsRouter.ts';
import type { GroupRole, PollIconKind } from '../src/types/flick.ts';

interface AuthenticatedRequest extends Request {
  firebaseUser?: VerifiedFirebaseUser;
}

export interface PollsRouterDeps {
  authMiddleware: (req: Request, res: Response, next: NextFunction) => void | Promise<void>;
  resolveSupabaseAdmin: () => SupabaseClient | null;
  isVerifiedPlatformAdmin: (
    user: VerifiedFirebaseUser,
    supabaseAdmin: SupabaseClient | null
  ) => boolean | Promise<boolean>;
  hasFirebaseAdminCredential: () => boolean;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 10;

interface AuthProfileRow {
  id: string;
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
  app_role: string | null;
  is_banned?: boolean | null;
}

function isValidUuid(val: unknown): val is string {
  return typeof val === 'string' && UUID_RE.test(val.trim());
}

function sanitizeText(raw: unknown, maxLen: number): string {
  return String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function sanitizeEmoji(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s) return '📊';
  return s.slice(0, 12);
}

function sanitizeOptionalEmoji(raw: unknown): string | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  return s.slice(0, 12);
}

export function isSafePollIconUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  if (/^(blob:|data:|javascript:)/i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function normalizeIconKind(raw: unknown, hasUrl: boolean): PollIconKind {
  const lower = String(raw ?? '').trim().toLowerCase();
  if (lower === 'server_emoji' && hasUrl) return 'server_emoji';
  if (lower === 'custom' && hasUrl) return 'custom';
  if (lower === 'emoji' || lower === 'basic') return 'emoji';
  return hasUrl ? 'custom' : 'emoji';
}

function isMissingMigration056ColumnError(err: unknown): boolean {
  const msg = String((err as { message?: unknown })?.message ?? err ?? '').toLowerCase();
  return (
    msg.includes('icon_url') ||
    msg.includes('icon_kind') ||
    msg.includes('icon_server_id') ||
    msg.includes('icon_emoji')
  );
}

export interface NormalizedPollOption {
  label: string;
  iconEmoji: string | null;
  iconUrl: string | null;
  iconKind: PollIconKind | null;
  iconServerId: string | null;
}

export function normalizePollOptionsInput(raw: unknown): {
  options: string[];
  optionItems: NormalizedPollOption[];
  error?: string;
} {
  if (!Array.isArray(raw)) {
    return { options: [], optionItems: [], error: 'Poll options must be a list.' };
  }
  const seen = new Set<string>();
  const cleaned: string[] = [];
  const items: NormalizedPollOption[] = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      const label = sanitizeText(item, 180);
      if (!label) continue;
      const key = label.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      cleaned.push(label);
      items.push({ label, iconEmoji: null, iconUrl: null, iconKind: null, iconServerId: null });
      continue;
    }
    const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const label = sanitizeText(obj.label, 180);
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const iconUrl = isSafePollIconUrl(obj.iconUrl ?? obj.icon_url);
    const iconEmoji = sanitizeOptionalEmoji(obj.iconEmoji ?? obj.icon_emoji);
    const iconKindRaw = obj.iconKind ?? obj.icon_kind;
    const hasIcon = Boolean(iconUrl || iconEmoji);
    const iconKind = hasIcon ? normalizeIconKind(iconKindRaw, Boolean(iconUrl)) : null;
    const iconServerIdRaw = obj.iconServerId ?? obj.icon_server_id;
    const iconServerId =
      iconKind === 'server_emoji' && isValidUuid(iconServerIdRaw) ? String(iconServerIdRaw).trim() : null;
    cleaned.push(label);
    items.push({
      label,
      iconEmoji,
      iconUrl,
      iconKind,
      iconServerId,
    });
  }
  if (cleaned.length < MIN_OPTIONS) {
    return { options: [], optionItems: [], error: `Please provide at least ${MIN_OPTIONS} unique poll options.` };
  }
  if (cleaned.length > MAX_OPTIONS) {
    return { options: [], optionItems: [], error: `Polls can include up to ${MAX_OPTIONS} options.` };
  }
  return { options: cleaned, optionItems: items };
}

async function validateServerEmojiMembership(
  supabase: SupabaseClient,
  userId: string,
  serverIds: string[]
): Promise<{ ok: boolean; error?: string }> {
  const uniqueIds = Array.from(new Set(serverIds.filter((id) => isValidUuid(id))));
  if (uniqueIds.length === 0) return { ok: true };
  const { data: memberships, error } = await supabase
    .from('conversation_members')
    .select('conversation_id')
    .eq('user_id', userId)
    .in('conversation_id', uniqueIds);
  if (error) return { ok: false, error: 'Unable to verify server membership for emoji selection.' };
  const joinedSet = new Set((memberships || []).map((m) => String(m.conversation_id)));
  for (const sid of uniqueIds) {
    if (!joinedSet.has(sid)) {
      return { ok: false, error: 'You can only use custom emojis from servers you have joined.' };
    }
  }
  return { ok: true };
}

export function computeExpiresAt(expiresInMinutes: unknown, expiresAtRaw: unknown): string | null {
  if (typeof expiresAtRaw === 'string' && expiresAtRaw.trim()) {
    const parsed = new Date(expiresAtRaw.trim());
    if (!Number.isNaN(parsed.getTime()) && parsed.getTime() > Date.now() + 30_000) {
      return parsed.toISOString();
    }
  }
  const mins = Number(expiresInMinutes);
  if (Number.isFinite(mins) && mins >= 1 && mins <= 60 * 24 * 30) {
    return new Date(Date.now() + mins * 60_000).toISOString();
  }
  return null;
}

export function isMissingMigration055Error(err: unknown): boolean {
  const msg = String((err as { message?: unknown })?.message ?? err ?? '').toLowerCase();
  return (
    msg.includes('relation "public.polls" does not exist') ||
    msg.includes("could not find the table 'public.polls'") ||
    msg.includes('poll_options') ||
    msg.includes('poll_votes') ||
    msg.includes('poll_recipients') ||
    msg.includes('cast_poll_vote')
  );
}

async function resolveProfileByFirebaseUser(
  supabase: SupabaseClient,
  fbUser: VerifiedFirebaseUser | undefined
): Promise<AuthProfileRow | null> {
  if (!fbUser?.uid) return null;
  const { data } = await supabase
    .from('profiles')
    .select('id, display_name, username, avatar_url, app_role, is_banned')
    .eq('firebase_uid', fbUser.uid)
    .maybeSingle();
  if (data) return data as AuthProfileRow;

  if (fbUser.email) {
    const { data: byEmail } = await supabase
      .from('profiles')
      .select('id, display_name, username, avatar_url, app_role, is_banned, firebase_uid')
      .eq('email', fbUser.email)
      .maybeSingle();
    if (byEmail && (!byEmail.firebase_uid || byEmail.firebase_uid === fbUser.uid)) {
      return byEmail as AuthProfileRow;
    }
  }
  return null;
}

interface MemberRoleContext {
  isMember: boolean;
  isOwner: boolean;
  baseRole: GroupRole;
  canCreatePolls: boolean;
  canManagePolls: boolean;
  canViewChannel: boolean;
}

async function evaluateServerPollPermissions(
  supabase: SupabaseClient,
  params: {
    conversationId: string;
    channelId?: string | null;
    userId: string;
    createdBy?: string | null;
  }
): Promise<MemberRoleContext> {
  const { data: membership } = await supabase
    .from('conversation_members')
    .select('role, custom_role_id, additional_role_ids')
    .eq('conversation_id', params.conversationId)
    .eq('user_id', params.userId)
    .maybeSingle();

  if (!membership) {
    return {
      isMember: false,
      isOwner: false,
      baseRole: 'member',
      canCreatePolls: false,
      canManagePolls: false,
      canViewChannel: false,
    };
  }

  const baseRoleRaw = String(membership.role || 'member').toLowerCase();
  const baseRole: GroupRole =
    baseRoleRaw === 'owner' ||
    baseRoleRaw === 'admin' ||
    baseRoleRaw === 'moderator' ||
    baseRoleRaw === 'staff'
      ? (baseRoleRaw as GroupRole)
      : 'member';

  const isOwner = baseRole === 'owner' || (Boolean(params.createdBy) && params.createdBy === params.userId);
  if (isOwner) {
    return {
      isMember: true,
      isOwner: true,
      baseRole: 'owner',
      canCreatePolls: true,
      canManagePolls: true,
      canViewChannel: true,
    };
  }

  const defaults = DEFAULT_ROLE_PERMISSIONS[baseRole] || DEFAULT_ROLE_PERMISSIONS.member;
  const mergedPerms: Record<string, boolean> = { ...defaults };
  const roleSlugs = new Set<string>([baseRole, 'member', 'everyone']);

  try {
    const { data: roles } = await supabase
      .from('group_roles')
      .select('id, slug, permissions')
      .eq('conversation_id', params.conversationId);

    const assignedIds = new Set<string>();
    if (membership.custom_role_id) assignedIds.add(String(membership.custom_role_id));
    if (Array.isArray(membership.additional_role_ids)) {
      for (const rid of membership.additional_role_ids) {
        if (rid) assignedIds.add(String(rid));
      }
    }

    if (Array.isArray(roles)) {
      for (const r of roles) {
        const slugLower = String(r.slug || '').toLowerCase();
        const isMatched =
          assignedIds.has(String(r.id)) ||
          slugLower === baseRole ||
          slugLower === 'member' ||
          slugLower === 'everyone';
        if (!isMatched) continue;
        if (slugLower) roleSlugs.add(slugLower);
        if (r.permissions && typeof r.permissions === 'object') {
          for (const [k, v] of Object.entries(r.permissions as Record<string, unknown>)) {
            if (typeof v === 'boolean') {
              // Explicit true from assigned custom role overrides false defaults for member role;
              // for @everyone we apply directly unless already elevated by a higher role.
              if (slugLower === 'member' || slugLower === 'everyone') {
                if (baseRole === 'member' && assignedIds.size === 0) {
                  mergedPerms[k] = v;
                }
              } else {
                mergedPerms[k] = Boolean(mergedPerms[k] || v);
                if (k === 'create_polls' && v === false && assignedIds.has(String(r.id))) {
                  mergedPerms[k] = false;
                }
              }
            }
          }
        }
      }
    }
  } catch {
    // Keep base defaults if group_roles unavailable
  }

  let canCreatePolls = Boolean(mergedPerms.administrator || mergedPerms.create_polls !== false);
  let canManagePolls = Boolean(
    mergedPerms.administrator || mergedPerms.manage_polls || mergedPerms.manage_messages
  );
  let canViewChannel = Boolean(mergedPerms.administrator || mergedPerms.view_channels !== false);

  if (params.channelId) {
    try {
      const [{ data: channel }, { data: overrides }] = await Promise.all([
        supabase
          .from('group_channels')
          .select('id, category_id, is_private, is_readonly')
          .eq('id', params.channelId)
          .eq('conversation_id', params.conversationId)
          .maybeSingle(),
        supabase
          .from('channel_permission_overrides')
          .select('*')
          .eq('conversation_id', params.conversationId),
      ]);

      let category: { id: string; is_private?: boolean } | null = null;
      if (channel?.category_id) {
        const { data: catRow } = await supabase
          .from('group_categories')
          .select('id, is_private')
          .eq('id', channel.category_id)
          .maybeSingle();
        if (catRow) category = catRow as { id: string; is_private?: boolean };
      }

      if (channel) {
        const evaluated = resolveChannelPermissions({
          isOwner: false,
          userId: params.userId,
          roleSlugs: Array.from(roleSlugs),
          rolePermissions: mergedPerms,
          channel,
          category,
          overrides: (overrides || []) as ChannelPermissionOverrideRecord[],
        });
        canViewChannel = evaluated.permissions.view_channel;
        canCreatePolls = evaluated.permissions.create_polls && evaluated.permissions.send_messages;
        if (evaluated.permissions.manage_messages) {
          canManagePolls = true;
        }
      }
    } catch {
      // If override tables missing, rely on role-level permissions
    }
  }

  return {
    isMember: true,
    isOwner: false,
    baseRole,
    canCreatePolls,
    canManagePolls,
    canViewChannel,
  };
}

async function insertNotificationsDeduped(
  supabase: SupabaseClient,
  rows: Array<{
    user_id: string;
    actor_id: string | null;
    type: 'poll' | 'poll_announcement';
    title: string;
    body: string;
    entity_id: string;
    metadata: Record<string, unknown>;
    is_read: boolean;
  }>
): Promise<number> {
  if (rows.length === 0) return 0;
  let inserted = 0;
  const CHUNK_SIZE = 100;
  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const chunk = rows.slice(i, i + CHUNK_SIZE);
    const { error } = await supabase
      .from('notifications')
      .upsert(chunk, {
        onConflict: 'user_id,type,entity_id',
        ignoreDuplicates: true,
      });
    if (!error) {
      inserted += chunk.length;
    } else {
      // Fallback row-by-row insert if partial unique index isn't matched by PostgREST
      for (const row of chunk) {
        const { data: existing } = await supabase
          .from('notifications')
          .select('id')
          .eq('user_id', row.user_id)
          .eq('type', row.type)
          .eq('entity_id', row.entity_id)
          .maybeSingle();
        if (existing) continue;
        const { error: singleErr } = await supabase.from('notifications').insert(row);
        if (!singleErr) inserted += 1;
      }
    }
  }
  return inserted;
}

async function hydratePolls(
  supabase: SupabaseClient,
  polls: Array<Record<string, unknown>>,
  viewerUserId: string,
  isPlatformOwner: boolean
): Promise<Array<Record<string, unknown>>> {
  if (polls.length === 0) return [];
  const pollIds = polls.map((p) => String(p.id));
  const creatorIds = Array.from(new Set(polls.map((p) => String(p.creator_id)).filter(Boolean)));
  const convIds = Array.from(
    new Set(polls.map((p) => (p.conversation_id ? String(p.conversation_id) : '')).filter(Boolean))
  );

  const loadPollOptions = async () => {
    const full = await supabase
      .from('poll_options')
      .select('id, poll_id, label, position, vote_count, icon_emoji, icon_url, icon_kind, icon_server_id')
      .in('poll_id', pollIds)
      .order('position', { ascending: true });
    if (!full.error) return full;
    if (isMissingMigration056ColumnError(full.error)) {
      return supabase
        .from('poll_options')
        .select('id, poll_id, label, position, vote_count')
        .in('poll_id', pollIds)
        .order('position', { ascending: true });
    }
    return full;
  };

  const [optionsRes, myVotesRes, creatorsRes, groupsRes] = await Promise.all([
    loadPollOptions(),
    supabase
      .from('poll_votes')
      .select('poll_id, option_id')
      .in('poll_id', pollIds)
      .eq('user_id', viewerUserId),
    creatorIds.length > 0
      ? supabase
          .from('profiles')
          .select('id, display_name, username, avatar_url, app_role')
          .in('id', creatorIds)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    convIds.length > 0
      ? supabase.from('conversations').select('id, name').in('id', convIds)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
  ]);

  const optionsByPoll = new Map<string, Array<Record<string, unknown>>>();
  for (const opt of optionsRes.data || []) {
    const pid = String(opt.poll_id);
    const list = optionsByPoll.get(pid) || [];
    list.push(opt as Record<string, unknown>);
    optionsByPoll.set(pid, list);
  }

  const votesByPoll = new Map<string, string[]>();
  for (const v of myVotesRes.data || []) {
    const pid = String(v.poll_id);
    const list = votesByPoll.get(pid) || [];
    list.push(String(v.option_id));
    votesByPoll.set(pid, list);
  }

  const creatorMap = new Map<string, Record<string, unknown>>();
  for (const c of creatorsRes.data || []) {
    creatorMap.set(String(c.id), c as Record<string, unknown>);
  }

  const groupNameMap = new Map<string, string>();
  for (const g of groupsRes.data || []) {
    if (g.name) groupNameMap.set(String(g.id), String(g.name));
  }

  const nowMs = Date.now();
  return polls.map((p) => {
    const pid = String(p.id);
    const myOptionIds = votesByPoll.get(pid) || [];
    const expiresAt = typeof p.expires_at === 'string' ? p.expires_at : null;
    const isExpired = expiresAt ? new Date(expiresAt).getTime() <= nowMs : false;
    const effectiveStatus = p.status === 'active' && isExpired ? 'closed' : p.status;
    return {
      ...p,
      status: effectiveStatus,
      options: optionsByPoll.get(pid) || [],
      my_option_ids: myOptionIds,
      has_voted: myOptionIds.length > 0,
      can_manage: isPlatformOwner || String(p.creator_id) === viewerUserId,
      creator: creatorMap.get(String(p.creator_id)) || null,
      group_name: p.conversation_id ? groupNameMap.get(String(p.conversation_id)) || null : null,
    };
  });
}

async function resolveDefaultServerChannelId(
  supabase: SupabaseClient,
  conversationId: string
): Promise<string | null> {
  const { data } = await supabase
    .from('group_channels')
    .select('id, channel_type, position')
    .eq('conversation_id', conversationId)
    .neq('channel_type', 'voice')
    .order('position', { ascending: true })
    .limit(5);
  if (!Array.isArray(data) || data.length === 0) return null;
  const general = data.find((c) => c.channel_type === 'general' || c.channel_type === 'announcement');
  return String((general || data[0]).id);
}

export function createPollsRouter(deps: PollsRouterDeps): express.Router {
  const router = express.Router();
  router.use(deps.authMiddleware);

  // Upload custom poll / option icon image (PNG, JPG, JPEG, WebP, max 4 MB) -> permanent HTTPS URL
  router.post('/icon-upload', async (req: Request, res: Response) => {
    try {
      const supabase = deps.resolveSupabaseAdmin();
      if (!supabase) {
        res.status(503).json({ error: 'Database unavailable.' });
        return;
      }
      const fbUser = (req as AuthenticatedRequest).firebaseUser;
      const profile = await resolveProfileByFirebaseUser(supabase, fbUser);
      if (!profile) {
        res.status(401).json({ error: 'User profile not found.' });
        return;
      }
      if (profile.is_banned) {
        res.status(403).json({ error: 'Account is suspended.' });
        return;
      }

      const rawDataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl.trim() : '';
      if (!rawDataUrl.startsWith('data:image/')) {
        res.status(400).json({ error: 'Please upload a valid PNG, JPG, JPEG, or WebP image.' });
        return;
      }
      const commaIdx = rawDataUrl.indexOf(',');
      if (commaIdx <= 0) {
        res.status(400).json({ error: 'Malformed image data URL.' });
        return;
      }
      const header = rawDataUrl.slice(0, commaIdx);
      const base64Body = rawDataUrl.slice(commaIdx + 1).replace(/\s+/g, '');
      const match = /^data:(image\/(?:png|jpeg|jpg|webp));base64$/i.exec(header);
      if (!match || !/^[A-Za-z0-9+/=]+$/.test(base64Body)) {
        res.status(400).json({ error: 'Only PNG, JPG, JPEG, or WebP images are supported for poll icons.' });
        return;
      }
      const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
      const fileBuf = Buffer.from(base64Body, 'base64');
      const MAX_BYTES = 4 * 1024 * 1024;
      if (fileBuf.length <= 0 || fileBuf.length > MAX_BYTES) {
        res.status(413).json({ error: 'Poll icon image must be 4 MB or smaller.' });
        return;
      }

      const ext = mimeType === 'image/webp' ? 'webp' : mimeType === 'image/png' ? 'png' : 'jpg';
      const objectPath = `poll-icons/${profile.id}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
      const bucket = supabase.storage.from('chat-media');
      const uploadRes = await bucket.upload(objectPath, fileBuf, {
        contentType: mimeType,
        cacheControl: '31536000',
        upsert: false,
      });

      if (uploadRes.error) {
        res.status(500).json({ error: uploadRes.error.message || 'Failed to store poll icon image.' });
        return;
      }

      let finalUrl = '';
      const signed = await bucket.createSignedUrl(objectPath, 31536000);
      if (signed?.data?.signedUrl) {
        finalUrl = signed.data.signedUrl;
      } else {
        finalUrl = bucket.getPublicUrl(objectPath)?.data?.publicUrl || '';
      }
      const safeUrl = isSafePollIconUrl(finalUrl);
      if (!safeUrl) {
        res.status(500).json({ error: 'Unable to resolve uploaded poll icon URL.' });
        return;
      }
      res.status(201).json({ iconUrl: safeUrl, mimeType });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to upload poll icon.' });
    }
  });

  // List polls visible to the authenticated user (for notification center & active feed)
  router.get('/feed', async (req: Request, res: Response) => {
    try {
      const supabase = deps.resolveSupabaseAdmin();
      if (!supabase) {
        res.status(503).json({ error: 'Database unavailable.' });
        return;
      }
      const fbUser = (req as AuthenticatedRequest).firebaseUser;
      const profile = await resolveProfileByFirebaseUser(supabase, fbUser);
      if (!profile) {
        res.status(401).json({ error: 'User profile not found.' });
        return;
      }
      if (profile.is_banned) {
        res.status(403).json({ error: 'Account is suspended.' });
        return;
      }

      const { data: memberships } = await supabase
        .from('conversation_members')
        .select('conversation_id')
        .eq('user_id', profile.id);
      const memberConvIds = (memberships || []).map((m) => String(m.conversation_id)).filter(Boolean);

      const { data: globalPolls, error: globalErr } = await supabase
        .from('polls')
        .select('*')
        .eq('scope', 'global')
        .order('published_at', { ascending: false })
        .limit(30);

      if (globalErr) {
        if (isMissingMigration055Error(globalErr)) {
          res.status(503).json({
            error: 'Poll database migration (055) has not been applied yet.',
            code: 'migration_055_missing',
          });
          return;
        }
        throw globalErr;
      }

      let scopedPolls: Array<Record<string, unknown>> = [];
      if (memberConvIds.length > 0) {
        const { data } = await supabase
          .from('polls')
          .select('*')
          .in('conversation_id', memberConvIds)
          .order('published_at', { ascending: false })
          .limit(50);
        scopedPolls = (data || []) as Array<Record<string, unknown>>;
      }

      const mergedMap = new Map<string, Record<string, unknown>>();
      for (const p of [...(globalPolls || []), ...scopedPolls]) {
        mergedMap.set(String(p.id), p as Record<string, unknown>);
      }
      const merged = Array.from(mergedMap.values()).sort(
        (a, b) => new Date(String(b.published_at || 0)).getTime() - new Date(String(a.published_at || 0)).getTime()
      );

      const hydrated = await hydratePolls(
        supabase,
        merged.slice(0, 60),
        profile.id,
        fbUser ? Boolean(await deps.isVerifiedPlatformAdmin(fbUser, supabase)) : false
      );
      res.json({ polls: hydrated });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load polls.' });
    }
  });

  // Owner-only list of owner-published polls
  router.get('/owner', async (req: Request, res: Response) => {
    try {
      const fbUser = (req as AuthenticatedRequest).firebaseUser;
      const supabase = deps.resolveSupabaseAdmin();
      if (!supabase) {
        res.status(503).json({ error: 'Database unavailable.' });
        return;
      }
      if (!fbUser || !(await deps.isVerifiedPlatformAdmin(fbUser, supabase))) {
        res.status(403).json({ error: 'Owner permission required.' });
        return;
      }
      const profile = await resolveProfileByFirebaseUser(supabase, fbUser);
      if (!profile) {
        res.status(401).json({ error: 'Owner profile not found.' });
        return;
      }

      const { data, error } = await supabase
        .from('polls')
        .select('*')
        .eq('source_type', 'owner')
        .order('published_at', { ascending: false })
        .limit(100);

      if (error) {
        if (isMissingMigration055Error(error)) {
          res.status(503).json({
            error: 'Poll database migration (055) has not been applied yet.',
            code: 'migration_055_missing',
          });
          return;
        }
        throw error;
      }

      const hydrated = await hydratePolls(
        supabase,
        (data || []) as Array<Record<string, unknown>>,
        profile.id,
        true
      );
      res.json({ polls: hydrated });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load owner polls.' });
    }
  });

  // Owner-only: Create & publish a global or server-targeted poll
  router.post('/owner', async (req: Request, res: Response) => {
    try {
      const fbUser = (req as AuthenticatedRequest).firebaseUser;
      const supabase = deps.resolveSupabaseAdmin();
      if (!supabase) {
        res.status(503).json({ error: 'Database unavailable.' });
        return;
      }
      if (!fbUser || !(await deps.isVerifiedPlatformAdmin(fbUser, supabase))) {
        res.status(403).json({ error: 'Owner permission required to publish official polls.' });
        return;
      }
      const profile = await resolveProfileByFirebaseUser(supabase, fbUser);
      if (!profile) {
        res.status(401).json({ error: 'Owner profile not found.' });
        return;
      }

      const title = sanitizeText(req.body?.title, 180);
      const description = sanitizeText(req.body?.description, 1000);
      const iconEmoji = sanitizeEmoji(req.body?.iconEmoji ?? req.body?.icon_emoji);
      const iconUrl = isSafePollIconUrl(req.body?.iconUrl ?? req.body?.icon_url);
      const iconKind = normalizeIconKind(req.body?.iconKind ?? req.body?.icon_kind, Boolean(iconUrl));
      const iconServerId =
        iconKind === 'server_emoji' && isValidUuid(req.body?.iconServerId ?? req.body?.icon_server_id)
          ? String(req.body?.iconServerId ?? req.body?.icon_server_id).trim()
          : null;
      const allowMultipleChoice = Boolean(req.body?.allowMultipleChoice ?? req.body?.allow_multiple_choice);
      const isAnonymous = Boolean(req.body?.isAnonymous ?? req.body?.is_anonymous);
      const scopeRaw = String(req.body?.scope || 'global').toLowerCase();
      const scope: 'global' | 'server' = scopeRaw === 'server' ? 'server' : 'global';
      const conversationId = scope === 'server' && isValidUuid(req.body?.conversationId)
        ? String(req.body.conversationId).trim()
        : null;
      let channelId = scope === 'server' && isValidUuid(req.body?.channelId)
        ? String(req.body.channelId).trim()
        : null;
      const expiresAt = computeExpiresAt(req.body?.expiresInMinutes, req.body?.expiresAt);

      if (!title) {
        res.status(400).json({ error: 'Poll name is required.' });
        return;
      }
      const { optionItems, error: optError } = normalizePollOptionsInput(req.body?.options);
      if (optError) {
        res.status(400).json({ error: optError });
        return;
      }
      if (scope === 'server' && !conversationId) {
        res.status(400).json({ error: 'Please select a destination server for this poll.' });
        return;
      }

      const serverEmojiRefs = [
        ...(iconKind === 'server_emoji' && iconServerId ? [iconServerId] : []),
        ...optionItems
          .filter((opt) => opt.iconKind === 'server_emoji' && opt.iconServerId)
          .map((opt) => String(opt.iconServerId)),
      ];
      if (serverEmojiRefs.length > 0) {
        const membershipCheck = await validateServerEmojiMembership(supabase, profile.id, serverEmojiRefs);
        if (!membershipCheck.ok) {
          res.status(403).json({ error: membershipCheck.error || 'Server emoji access denied.' });
          return;
        }
      }

      let serverName: string | null = null;
      if (scope === 'server' && conversationId) {
        const { data: conv } = await supabase
          .from('conversations')
          .select('id, type, name')
          .eq('id', conversationId)
          .maybeSingle();
        if (!conv || conv.type !== 'group') {
          res.status(404).json({ error: 'Selected server was not found.' });
          return;
        }
        serverName = conv.name || 'Server';
        if (!channelId) {
          channelId = await resolveDefaultServerChannelId(supabase, conversationId);
        }
      }

      const basePollPayload = {
        source_type: 'owner',
        scope,
        conversation_id: conversationId,
        channel_id: channelId,
        creator_id: profile.id,
        title,
        description,
        icon_emoji: iconEmoji,
        allow_multiple_choice: allowMultipleChoice,
        is_anonymous: isAnonymous,
        status: 'active',
        expires_at: expiresAt,
        total_votes: 0,
      };
      let { data: createdPoll, error: pollErr } = await supabase
        .from('polls')
        .insert({
          ...basePollPayload,
          icon_url: iconUrl,
          icon_kind: iconKind,
          icon_server_id: iconServerId,
        })
        .select('*')
        .single();

      if (pollErr && isMissingMigration056ColumnError(pollErr)) {
        const retry = await supabase.from('polls').insert(basePollPayload).select('*').single();
        createdPoll = retry.data;
        pollErr = retry.error;
      }

      if (pollErr || !createdPoll) {
        if (isMissingMigration055Error(pollErr)) {
          res.status(503).json({
            error: 'Poll database migration (055) has not been applied yet.',
            code: 'migration_055_missing',
          });
          return;
        }
        throw pollErr || new Error('Failed to create poll.');
      }

      const fullOptionRows = optionItems.map((opt, idx) => ({
        poll_id: createdPoll.id,
        label: opt.label,
        position: idx,
        vote_count: 0,
        icon_emoji: opt.iconEmoji,
        icon_url: opt.iconUrl,
        icon_kind: opt.iconKind,
        icon_server_id: opt.iconServerId,
      }));
      let { data: insertedOptions, error: optsErr } = await supabase
        .from('poll_options')
        .insert(fullOptionRows)
        .select('*')
        .order('position', { ascending: true });
      if (optsErr && isMissingMigration056ColumnError(optsErr)) {
        const fallbackRows = optionItems.map((opt, idx) => ({
          poll_id: createdPoll.id,
          label: opt.label,
          position: idx,
          vote_count: 0,
        }));
        const retryOpts = await supabase
          .from('poll_options')
          .insert(fallbackRows)
          .select('*')
          .order('position', { ascending: true });
        insertedOptions = retryOpts.data;
        optsErr = retryOpts.error;
      }
      if (optsErr) throw optsErr;

      // Post poll message card inside target server channel if server destination selected
      let messageId: string | null = null;
      if (scope === 'server' && conversationId) {
        const { data: msg } = await supabase
          .from('messages')
          .insert({
            conversation_id: conversationId,
            channel_id: channelId,
            sender_id: profile.id,
            content: `${iconEmoji} ${title}`,
            message_type: 'poll',
            poll_id: createdPoll.id,
          })
          .select('id')
          .maybeSingle();
        if (msg?.id) {
          messageId = String(msg.id);
          await supabase.from('polls').update({ message_id: messageId }).eq('id', createdPoll.id);
          await supabase
            .from('conversations')
            .update({ updated_at: new Date().toISOString() })
            .eq('id', conversationId);
        }
      }

      // Resolve eligible recipients
      let recipientIds: string[] = [];
      if (scope === 'global') {
        const { data: users } = await supabase
          .from('profiles')
          .select('id, is_banned')
          .limit(5000);
        recipientIds = (users || [])
          .filter((u) => !u.is_banned && String(u.id) !== profile.id)
          .map((u) => String(u.id));
      } else if (conversationId) {
        const { data: members } = await supabase
          .from('conversation_members')
          .select('user_id')
          .eq('conversation_id', conversationId);
        recipientIds = (members || [])
          .map((m) => String(m.user_id))
          .filter((uid) => uid && uid !== profile.id);
      }

      const notifType: 'poll' | 'poll_announcement' = scope === 'global' ? 'poll_announcement' : 'poll';
      const notifTitle =
        scope === 'global'
          ? `${iconEmoji} Official Poll: ${title}`.slice(0, 120)
          : `${iconEmoji} ${serverName || 'Server'} Poll: ${title}`.slice(0, 120);
      const notifBody = (description || 'Cast your vote now.').slice(0, 220);

      const notifRows = recipientIds.map((uid) => ({
        user_id: uid,
        actor_id: profile.id,
        type: notifType,
        title: notifTitle,
        body: notifBody,
        entity_id: String(createdPoll.id),
        metadata: {
          poll_id: createdPoll.id,
          poll_title: title,
          poll_description: description,
          poll_icon: iconEmoji,
          poll_icon_url: iconUrl || undefined,
          poll_icon_kind: iconKind,
          poll_total_votes: 0,
          poll_status: 'active',
          poll_completed: false,
          poll_scope: scope,
          conversation_id: conversationId || undefined,
          group_id: conversationId || undefined,
          group_name: serverName || undefined,
          channel_id: channelId || null,
          message_id: messageId || undefined,
        },
        is_read: false,
      }));

      const notificationsCreated = await insertNotificationsDeduped(supabase, notifRows);

      // Record recipients
      if (recipientIds.length > 0) {
        const recRows = recipientIds.map((uid) => ({ poll_id: createdPoll.id, user_id: uid }));
        await supabase
          .from('poll_recipients')
          .upsert(recRows, { onConflict: 'poll_id,user_id', ignoreDuplicates: true })
          .then(() => undefined, () => undefined);
      }

      // Send FCM push notifications (respects user prefs & idempotency)
      const pushResult = await sendPollPushBatch(supabase, {
        pollId: String(createdPoll.id),
        title,
        description,
        iconEmoji,
        scope,
        actorId: profile.id,
        conversationId,
        channelId,
        senderLabel: serverName,
        idempotencyKey: `poll:${createdPoll.id}`,
        recipientIds,
        hasFirebaseAdminCredential: deps.hasFirebaseAdminCredential(),
      });

      res.status(201).json({
        poll: {
          ...createdPoll,
          message_id: messageId,
          options: insertedOptions || [],
          my_option_ids: [],
          has_voted: false,
          can_manage: true,
          creator: {
            id: profile.id,
            display_name: profile.display_name,
            username: profile.username,
            avatar_url: profile.avatar_url,
          },
          group_name: serverName,
        },
        notificationsCreated,
        pushSent: pushResult.sentCount,
        pushSkipped: pushResult.skippedCount,
        recipientCount: recipientIds.length,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to publish poll.' });
    }
  });

  // Create & publish a Server or DM poll
  router.post('/', async (req: Request, res: Response) => {
    try {
      const fbUser = (req as AuthenticatedRequest).firebaseUser;
      const supabase = deps.resolveSupabaseAdmin();
      if (!supabase) {
        res.status(503).json({ error: 'Database unavailable.' });
        return;
      }
      const profile = await resolveProfileByFirebaseUser(supabase, fbUser);
      if (!profile) {
        res.status(401).json({ error: 'User profile not found.' });
        return;
      }
      if (profile.is_banned) {
        res.status(403).json({ error: 'Account is suspended.' });
        return;
      }

      const conversationId = isValidUuid(req.body?.conversationId) ? String(req.body.conversationId).trim() : '';
      let channelId = isValidUuid(req.body?.channelId) ? String(req.body.channelId).trim() : null;
      const title = sanitizeText(req.body?.title, 180);
      const description = sanitizeText(req.body?.description, 1000);
      const iconEmoji = sanitizeEmoji(req.body?.iconEmoji ?? req.body?.icon_emoji);
      const iconUrl = isSafePollIconUrl(req.body?.iconUrl ?? req.body?.icon_url);
      const iconKind = normalizeIconKind(req.body?.iconKind ?? req.body?.icon_kind, Boolean(iconUrl));
      const iconServerId =
        iconKind === 'server_emoji' && isValidUuid(req.body?.iconServerId ?? req.body?.icon_server_id)
          ? String(req.body?.iconServerId ?? req.body?.icon_server_id).trim()
          : null;
      const allowMultipleChoice = Boolean(req.body?.allowMultipleChoice ?? req.body?.allow_multiple_choice);
      const isAnonymous = Boolean(req.body?.isAnonymous ?? req.body?.is_anonymous);
      const expiresAt = computeExpiresAt(req.body?.expiresInMinutes, req.body?.expiresAt);

      if (!conversationId) {
        res.status(400).json({ error: 'A valid server or DM conversation ID is required.' });
        return;
      }
      if (!title) {
        res.status(400).json({ error: 'Poll question/name is required.' });
        return;
      }
      const { optionItems, error: optError } = normalizePollOptionsInput(req.body?.options);
      if (optError) {
        res.status(400).json({ error: optError });
        return;
      }

      const serverEmojiRefs = [
        ...(iconKind === 'server_emoji' && iconServerId ? [iconServerId] : []),
        ...optionItems
          .filter((opt) => opt.iconKind === 'server_emoji' && opt.iconServerId)
          .map((opt) => String(opt.iconServerId)),
      ];
      if (serverEmojiRefs.length > 0) {
        const membershipCheck = await validateServerEmojiMembership(supabase, profile.id, serverEmojiRefs);
        if (!membershipCheck.ok) {
          res.status(403).json({ error: membershipCheck.error || 'Server emoji access denied.' });
          return;
        }
      }

      const { data: conv } = await supabase
        .from('conversations')
        .select('id, type, name, created_by')
        .eq('id', conversationId)
        .maybeSingle();

      if (!conv) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }

      const isGroup = conv.type === 'group';
      const scope: 'server' | 'dm' = isGroup ? 'server' : 'dm';
      const sourceType: 'server' | 'dm' = isGroup ? 'server' : 'dm';

      const { data: members } = await supabase
        .from('conversation_members')
        .select('user_id')
        .eq('conversation_id', conversationId);
      const memberIds = (members || []).map((m) => String(m.user_id)).filter(Boolean);

      if (!memberIds.includes(profile.id)) {
        res.status(403).json({ error: 'You are not a member of this conversation.' });
        return;
      }

      if (isGroup) {
        if (!channelId) {
          channelId = await resolveDefaultServerChannelId(supabase, conversationId);
        }
        const perms = await evaluateServerPollPermissions(supabase, {
          conversationId,
          channelId,
          userId: profile.id,
          createdBy: conv.created_by ? String(conv.created_by) : null,
        });
        if (!perms.canViewChannel || !perms.canCreatePolls) {
          res.status(403).json({
            error: 'You do not have permission to create polls in this channel.',
          });
          return;
        }
      } else {
        // DM poll: verify participants are not blocked
        const peerId = memberIds.find((uid) => uid !== profile.id);
        if (peerId) {
          const blocked = await isBlockedPair(supabase, profile.id, peerId).catch(() => false);
          if (blocked) {
            res.status(403).json({ error: 'Cannot create a poll in a blocked conversation.' });
            return;
          }
        }
        channelId = null;
      }

      const basePollPayload = {
        source_type: sourceType,
        scope,
        conversation_id: conversationId,
        channel_id: channelId,
        creator_id: profile.id,
        title,
        description,
        icon_emoji: iconEmoji,
        allow_multiple_choice: allowMultipleChoice,
        is_anonymous: isAnonymous,
        status: 'active',
        expires_at: expiresAt,
        total_votes: 0,
      };
      let { data: createdPoll, error: pollErr } = await supabase
        .from('polls')
        .insert({
          ...basePollPayload,
          icon_url: iconUrl,
          icon_kind: iconKind,
          icon_server_id: iconServerId,
        })
        .select('*')
        .single();

      if (pollErr && isMissingMigration056ColumnError(pollErr)) {
        const retry = await supabase.from('polls').insert(basePollPayload).select('*').single();
        createdPoll = retry.data;
        pollErr = retry.error;
      }

      if (pollErr || !createdPoll) {
        if (isMissingMigration055Error(pollErr)) {
          res.status(503).json({
            error: 'Poll database migration (055) has not been applied yet.',
            code: 'migration_055_missing',
          });
          return;
        }
        throw pollErr || new Error('Failed to create poll.');
      }

      const fullOptionRows = optionItems.map((opt, idx) => ({
        poll_id: createdPoll.id,
        label: opt.label,
        position: idx,
        vote_count: 0,
        icon_emoji: opt.iconEmoji,
        icon_url: opt.iconUrl,
        icon_kind: opt.iconKind,
        icon_server_id: opt.iconServerId,
      }));
      let { data: insertedOptions, error: optsErr } = await supabase
        .from('poll_options')
        .insert(fullOptionRows)
        .select('*')
        .order('position', { ascending: true });
      if (optsErr && isMissingMigration056ColumnError(optsErr)) {
        const fallbackRows = optionItems.map((opt, idx) => ({
          poll_id: createdPoll.id,
          label: opt.label,
          position: idx,
          vote_count: 0,
        }));
        const retryOpts = await supabase
          .from('poll_options')
          .insert(fallbackRows)
          .select('*')
          .order('position', { ascending: true });
        insertedOptions = retryOpts.data;
        optsErr = retryOpts.error;
      }
      if (optsErr) throw optsErr;

      // Insert poll message inside the server channel or DM thread
      const { data: createdMessage, error: msgErr } = await supabase
        .from('messages')
        .insert({
          conversation_id: conversationId,
          channel_id: channelId,
          sender_id: profile.id,
          content: `${iconEmoji} ${title}`,
          message_type: 'poll',
          poll_id: createdPoll.id,
        })
        .select('*')
        .single();

      if (!msgErr && createdMessage?.id) {
        await supabase
          .from('polls')
          .update({ message_id: createdMessage.id })
          .eq('id', createdPoll.id);
        await supabase
          .from('conversations')
          .update({ updated_at: new Date().toISOString() })
          .eq('id', conversationId);
      }

      // Eligible recipients: exclude creator; for DMs exclude blocked; for private channels respect view_channel
      const rawRecipients = memberIds.filter((uid) => uid !== profile.id);
      const recipientIds: string[] = [];
      for (const uid of rawRecipients) {
        if (!isGroup) {
          recipientIds.push(uid);
          continue;
        }
        if (channelId) {
          const p = await evaluateServerPollPermissions(supabase, {
            conversationId,
            channelId,
            userId: uid,
            createdBy: conv.created_by ? String(conv.created_by) : null,
          });
          if (!p.canViewChannel) continue;
        }
        recipientIds.push(uid);
      }

      const actorName = profile.display_name || profile.username || 'Someone';
      const senderLabel = isGroup ? (conv.name || 'Server') : actorName;
      const notifTitle = isGroup
        ? `${iconEmoji} ${senderLabel}: ${title}`.slice(0, 120)
        : `${iconEmoji} ${actorName} started a poll`.slice(0, 120);
      const notifBody = isGroup
        ? `${actorName} posted a poll — Tap to vote`.slice(0, 220)
        : `${title}${description ? ` — ${description}` : ''}`.slice(0, 220);

      await insertNotificationsDeduped(
        supabase,
        recipientIds.map((uid) => ({
          user_id: uid,
          actor_id: profile.id,
          type: 'poll',
          title: notifTitle,
          body: notifBody,
          entity_id: String(createdPoll.id),
          metadata: {
            poll_id: createdPoll.id,
            poll_title: title,
            poll_description: description,
            poll_icon: iconEmoji,
            poll_icon_url: iconUrl || undefined,
            poll_icon_kind: iconKind,
            poll_total_votes: 0,
            poll_status: 'active',
            poll_completed: false,
            poll_scope: scope,
            conversation_id: conversationId,
            group_id: isGroup ? conversationId : undefined,
            group_name: isGroup ? conv.name || undefined : undefined,
            channel_id: channelId,
            message_id: createdMessage?.id || undefined,
          },
          is_read: false,
        }))
      );

      if (recipientIds.length > 0) {
        await supabase
          .from('poll_recipients')
          .upsert(
            recipientIds.map((uid) => ({ poll_id: createdPoll.id, user_id: uid })),
            { onConflict: 'poll_id,user_id', ignoreDuplicates: true }
          )
          .then(() => undefined, () => undefined);
      }

      const pushResult = await sendPollPushBatch(supabase, {
        pollId: String(createdPoll.id),
        title,
        description,
        iconEmoji,
        scope,
        actorId: profile.id,
        conversationId,
        channelId,
        senderLabel,
        idempotencyKey: `poll:${createdPoll.id}`,
        recipientIds,
        hasFirebaseAdminCredential: deps.hasFirebaseAdminCredential(),
      });

      const hydratedPoll = {
        ...createdPoll,
        message_id: createdMessage?.id || null,
        options: insertedOptions || [],
        my_option_ids: [],
        has_voted: false,
        can_manage: true,
        creator: {
          id: profile.id,
          display_name: profile.display_name,
          username: profile.username,
          avatar_url: profile.avatar_url,
        },
        group_name: isGroup ? conv.name || null : null,
      };

      res.status(201).json({
        poll: hydratedPoll,
        message: createdMessage
          ? {
              ...createdMessage,
              sender: hydratedPoll.creator,
              poll: hydratedPoll,
            }
          : null,
        pushSent: pushResult.sentCount,
        pushSkipped: pushResult.skippedCount,
        recipientCount: recipientIds.length,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create poll.' });
    }
  });

  // Fetch single poll with authorization checks
  router.get('/:pollId', async (req: Request, res: Response) => {
    try {
      const pollId = String(req.params.pollId || '').trim();
      if (!isValidUuid(pollId)) {
        res.status(400).json({ error: 'Invalid poll ID.' });
        return;
      }
      const fbUser = (req as AuthenticatedRequest).firebaseUser;
      const supabase = deps.resolveSupabaseAdmin();
      if (!supabase) {
        res.status(503).json({ error: 'Database unavailable.' });
        return;
      }
      const profile = await resolveProfileByFirebaseUser(supabase, fbUser);
      if (!profile) {
        res.status(401).json({ error: 'User profile not found.' });
        return;
      }

      const { data: poll, error } = await supabase
        .from('polls')
        .select('*')
        .eq('id', pollId)
        .maybeSingle();

      if (error) {
        if (isMissingMigration055Error(error)) {
          res.status(503).json({ error: 'Poll database migration (055) has not been applied yet.' });
          return;
        }
        throw error;
      }
      if (!poll) {
        res.status(404).json({ error: 'Poll not found.' });
        return;
      }

      const isPlatformOwner = fbUser
        ? Boolean(await deps.isVerifiedPlatformAdmin(fbUser, supabase))
        : false;
      if (poll.scope !== 'global' && !isPlatformOwner && poll.creator_id !== profile.id) {
        if (!poll.conversation_id) {
          res.status(403).json({ error: 'Access denied.' });
          return;
        }
        const perms = await evaluateServerPollPermissions(supabase, {
          conversationId: String(poll.conversation_id),
          channelId: poll.channel_id ? String(poll.channel_id) : null,
          userId: profile.id,
        });
        if (!perms.isMember || (poll.scope === 'server' && poll.channel_id && !perms.canViewChannel)) {
          res.status(403).json({ error: 'You do not have access to this poll.' });
          return;
        }
      }

      const [hydrated] = await hydratePolls(
        supabase,
        [poll as Record<string, unknown>],
        profile.id,
        isPlatformOwner
      );
      res.json({ poll: hydrated });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load poll.' });
    }
  });

  // Cast vote (atomic RPC + duplicate-vote guard + updates notification completed state)
  router.post('/:pollId/vote', async (req: Request, res: Response) => {
    try {
      const pollId = String(req.params.pollId || '').trim();
      if (!isValidUuid(pollId)) {
        res.status(400).json({ error: 'Invalid poll ID.' });
        return;
      }
      const optionIdsRaw = Array.isArray(req.body?.optionIds)
        ? req.body.optionIds
        : req.body?.optionId
        ? [req.body.optionId]
        : [];
      const optionIds = Array.from(
        new Set(optionIdsRaw.map((id: unknown) => String(id || '').trim()).filter((id: string) => UUID_RE.test(id)))
      ) as string[];
      if (optionIds.length === 0) {
        res.status(400).json({ error: 'Please select at least one option.' });
        return;
      }

      const fbUser = (req as AuthenticatedRequest).firebaseUser;
      const supabase = deps.resolveSupabaseAdmin();
      if (!supabase) {
        res.status(503).json({ error: 'Database unavailable.' });
        return;
      }
      const profile = await resolveProfileByFirebaseUser(supabase, fbUser);
      if (!profile) {
        res.status(401).json({ error: 'User profile not found.' });
        return;
      }
      if (profile.is_banned) {
        res.status(403).json({ error: 'Account is suspended.' });
        return;
      }

      const { data: poll } = await supabase
        .from('polls')
        .select('*')
        .eq('id', pollId)
        .maybeSingle();

      if (!poll) {
        res.status(404).json({ error: 'Poll not found.' });
        return;
      }

      const isPlatformOwner = fbUser
        ? Boolean(await deps.isVerifiedPlatformAdmin(fbUser, supabase))
        : false;
      if (poll.scope !== 'global' && !isPlatformOwner && poll.creator_id !== profile.id) {
        const { data: member } = await supabase
          .from('conversation_members')
          .select('user_id')
          .eq('conversation_id', poll.conversation_id)
          .eq('user_id', profile.id)
          .maybeSingle();
        if (!member) {
          res.status(403).json({ error: 'You are not eligible to vote in this poll.' });
          return;
        }
      }

      if (poll.status !== 'active') {
        res.status(409).json({ error: 'This poll is closed.' });
        return;
      }
      if (poll.expires_at && new Date(poll.expires_at).getTime() <= Date.now()) {
        await supabase.from('polls').update({ status: 'closed' }).eq('id', pollId);
        res.status(409).json({ error: 'This poll has expired.' });
        return;
      }
      if (!poll.allow_multiple_choice && optionIds.length > 1) {
        res.status(400).json({ error: 'Only one option can be selected for this poll.' });
        return;
      }

      // Use atomic cast_poll_vote RPC
      const rpcRes = await supabase.rpc('cast_poll_vote', {
        p_poll_id: pollId,
        p_option_ids: optionIds,
        p_user_id: profile.id,
      });

      let alreadyVoted = false;
      if (rpcRes.error) {
        const msg = String(rpcRes.error.message || '');
        if (msg.includes('POLL_CLOSED') || msg.includes('POLL_EXPIRED')) {
          res.status(409).json({ error: 'This poll is closed.' });
          return;
        }
        if (msg.includes('SINGLE_CHOICE_ONLY')) {
          res.status(400).json({ error: 'Only one option can be selected for this poll.' });
          return;
        }
        if (msg.includes('INVALID_OPTION')) {
          res.status(400).json({ error: 'Selected option does not belong to this poll.' });
          return;
        }
        if (msg.includes('POLL_NOT_FOUND')) {
          res.status(404).json({ error: 'Poll not found.' });
          return;
        }
        // Fallback manual atomic guard if RPC is unavailable
        const { data: validOpts } = await supabase
          .from('poll_options')
          .select('id')
          .eq('poll_id', pollId)
          .in('id', optionIds);
        if (!validOpts || validOpts.length !== optionIds.length) {
          res.status(400).json({ error: 'Invalid poll option.' });
          return;
        }
        const { data: existingVotes } = await supabase
          .from('poll_votes')
          .select('id')
          .eq('poll_id', pollId)
          .eq('user_id', profile.id);
        if (existingVotes && existingVotes.length > 0) {
          alreadyVoted = true;
        } else {
          const { error: insErr } = await supabase.from('poll_votes').insert(
            optionIds.map((oid) => ({ poll_id: pollId, option_id: oid, user_id: profile.id }))
          );
          if (insErr) {
            if (insErr.code === '23505') {
              alreadyVoted = true;
            } else {
              throw insErr;
            }
          } else {
            const { data: allVotes } = await supabase
              .from('poll_votes')
              .select('option_id')
              .eq('poll_id', pollId);
            const counts = new Map<string, number>();
            for (const v of allVotes || []) {
              const oid = String(v.option_id);
              counts.set(oid, (counts.get(oid) || 0) + 1);
            }
            const { data: pollOpts } = await supabase
              .from('poll_options')
              .select('id')
              .eq('poll_id', pollId);
            for (const opt of pollOpts || []) {
              await supabase
                .from('poll_options')
                .update({ vote_count: counts.get(String(opt.id)) || 0 })
                .eq('id', opt.id);
            }
            await supabase
              .from('polls')
              .update({ total_votes: (allVotes || []).length, updated_at: new Date().toISOString() })
              .eq('id', pollId);
          }
        }
      } else if (Array.isArray(rpcRes.data) && rpcRes.data[0]?.already_voted) {
        alreadyVoted = true;
      }

      if (alreadyVoted) {
        const { data: latestPoll } = await supabase.from('polls').select('*').eq('id', pollId).single();
        const [hydrated] = await hydratePolls(
          supabase,
          latestPoll ? [latestPoll as Record<string, unknown>] : [poll as Record<string, unknown>],
          profile.id,
          isPlatformOwner
        );
        res.status(409).json({
          error: 'You have already voted in this poll.',
          alreadyVoted: true,
          poll: hydrated,
        });
        return;
      }

      // Mark caller's poll notification as read/completed WITHOUT deleting the poll or history
      const { data: latestPoll } = await supabase.from('polls').select('*').eq('id', pollId).single();
      const newTotal = Number(latestPoll?.total_votes ?? 0);

      const { data: userNotifs } = await supabase
        .from('notifications')
        .select('id, metadata')
        .eq('user_id', profile.id)
        .eq('entity_id', pollId)
        .in('type', ['poll', 'poll_announcement']);

      for (const n of userNotifs || []) {
        const nextMeta = {
          ...((n.metadata && typeof n.metadata === 'object' ? n.metadata : {}) as Record<string, unknown>),
          poll_completed: true,
          poll_total_votes: newTotal,
        };
        await supabase
          .from('notifications')
          .update({ is_read: true, metadata: nextMeta })
          .eq('id', n.id);
      }

      const [hydrated] = await hydratePolls(
        supabase,
        latestPoll ? [latestPoll as Record<string, unknown>] : [poll as Record<string, unknown>],
        profile.id,
        isPlatformOwner
      );

      res.json({
        poll: hydrated,
        alreadyVoted: false,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to submit vote.' });
    }
  });

  // Close a poll (creator, server admin/owner/manage_polls, or platform owner)
  router.patch('/:pollId/close', async (req: Request, res: Response) => {
    try {
      const pollId = String(req.params.pollId || '').trim();
      if (!isValidUuid(pollId)) {
        res.status(400).json({ error: 'Invalid poll ID.' });
        return;
      }
      const fbUser = (req as AuthenticatedRequest).firebaseUser;
      const supabase = deps.resolveSupabaseAdmin();
      if (!supabase) {
        res.status(503).json({ error: 'Database unavailable.' });
        return;
      }
      const profile = await resolveProfileByFirebaseUser(supabase, fbUser);
      if (!profile) {
        res.status(401).json({ error: 'User profile not found.' });
        return;
      }
      const { data: poll } = await supabase.from('polls').select('*').eq('id', pollId).maybeSingle();
      if (!poll) {
        res.status(404).json({ error: 'Poll not found.' });
        return;
      }

      const isPlatformOwner = fbUser
        ? Boolean(await deps.isVerifiedPlatformAdmin(fbUser, supabase))
        : false;
      let allowed = isPlatformOwner || poll.creator_id === profile.id;
      if (!allowed && poll.scope === 'server' && poll.conversation_id) {
        const perms = await evaluateServerPollPermissions(supabase, {
          conversationId: String(poll.conversation_id),
          channelId: poll.channel_id ? String(poll.channel_id) : null,
          userId: profile.id,
        });
        allowed = perms.isOwner || perms.canManagePolls;
      }
      if (!allowed) {
        res.status(403).json({ error: 'You do not have permission to close this poll.' });
        return;
      }

      const { data: updated, error } = await supabase
        .from('polls')
        .update({ status: 'closed', updated_at: new Date().toISOString() })
        .eq('id', pollId)
        .select('*')
        .single();
      if (error) throw error;

      const [hydrated] = await hydratePolls(supabase, [updated as Record<string, unknown>], profile.id, isPlatformOwner);
      res.json({ poll: hydrated });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to close poll.' });
    }
  });

  // Delete a poll (creator, server admin/owner/manage_polls, or platform owner)
  router.delete('/:pollId', async (req: Request, res: Response) => {
    try {
      const pollId = String(req.params.pollId || '').trim();
      if (!isValidUuid(pollId)) {
        res.status(400).json({ error: 'Invalid poll ID.' });
        return;
      }
      const fbUser = (req as AuthenticatedRequest).firebaseUser;
      const supabase = deps.resolveSupabaseAdmin();
      if (!supabase) {
        res.status(503).json({ error: 'Database unavailable.' });
        return;
      }
      const profile = await resolveProfileByFirebaseUser(supabase, fbUser);
      if (!profile) {
        res.status(401).json({ error: 'User profile not found.' });
        return;
      }
      const { data: poll } = await supabase.from('polls').select('*').eq('id', pollId).maybeSingle();
      if (!poll) {
        res.status(404).json({ error: 'Poll not found.' });
        return;
      }

      const isPlatformOwner = fbUser
        ? Boolean(await deps.isVerifiedPlatformAdmin(fbUser, supabase))
        : false;
      let allowed = isPlatformOwner || poll.creator_id === profile.id;
      if (!allowed && poll.scope === 'server' && poll.conversation_id) {
        const perms = await evaluateServerPollPermissions(supabase, {
          conversationId: String(poll.conversation_id),
          channelId: poll.channel_id ? String(poll.channel_id) : null,
          userId: profile.id,
        });
        allowed = perms.isOwner || perms.canManagePolls;
      }
      if (!allowed) {
        res.status(403).json({ error: 'You do not have permission to delete this poll.' });
        return;
      }

      await supabase.from('polls').delete().eq('id', pollId);
      res.json({ deleted: true, pollId });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete poll.' });
    }
  });

  // Register FCM device push token into user_fcm_tokens + legacy profiles.push_token
  router.post('/device-token', async (req: Request, res: Response) => {
    try {
      const fbUser = (req as AuthenticatedRequest).firebaseUser;
      const supabase = deps.resolveSupabaseAdmin();
      if (!supabase) {
        res.status(503).json({ error: 'Database unavailable.' });
        return;
      }
      const profile = await resolveProfileByFirebaseUser(supabase, fbUser);
      if (!profile) {
        res.status(401).json({ error: 'User profile not found.' });
        return;
      }
      const token = String(req.body?.token || '').trim();
      const platform = String(req.body?.platform || 'android').toLowerCase() === 'web' ? 'web' : 'android';
      if (!token || token.length < 16 || token.length > 4096) {
        res.status(400).json({ error: 'Invalid push token.' });
        return;
      }
      await supabase
        .from('profiles')
        .update({ push_token: token })
        .eq('id', profile.id);

      await supabase
        .from('user_fcm_tokens')
        .upsert(
          {
            user_id: profile.id,
            fcm_token: token,
            platform,
            is_active: true,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'user_id,fcm_token' }
        )
        .then(() => undefined, () => undefined);

      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to register push token.' });
    }
  });

  return router;
}
