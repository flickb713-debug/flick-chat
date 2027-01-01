import express, { type NextFunction, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_PLATFORM_OWNER_SETTINGS,
  mergePlatformOwnerSettings,
  type PlatformOwnerSettings,
} from '../src/lib/ownerSettingsSchema.ts';
import {
  BUILT_IN_TAG_OPTIONS,
  buildDisplayTagPayload,
  getReadableTextColor,
  isValidHexColor,
  normalizeHexColor,
  sanitizeCustomTagName,
  sanitizeTagIconKey,
} from '../src/lib/displayTags.ts';
import {
  computeExpiryFromMinutes,
  issueAccountShardRestriction,
  issuePlatformBan,
  issuePlatformMute,
  listAccountShardRestrictions,
  revokeAccountShardRestriction,
  revokePlatformBan,
  revokePlatformMute,
} from './banLock.ts';
import {
  listBotDeliveryLogs,
  listBotEventLogs,
  retryFailedBotDelivery,
} from './officialBotService.ts';
import { getRuntimeMetricsSnapshot } from './runtimeMetrics.ts';

export interface OwnerExtensionDeps {
  resolveSupabaseAdmin: () => SupabaseClient | null;
  requireAccess: (
    requiredPermission?: string,
    ownerOnly?: boolean
  ) => (req: any, res: Response, next: NextFunction) => void;
  writeAuditLog: (
    supabase: SupabaseClient | null,
    access: any,
    fbUser: any,
    payload: {
      action: string;
      targetType: string;
      targetId?: string | null;
      category?: string;
      details?: Record<string, unknown>;
      requestId: string;
    }
  ) => Promise<void>;
  isProtectedOwnerUser: (supabase: SupabaseClient, userId: string) => Promise<boolean>;
  sanitizeDiagnosticText: (raw: unknown) => string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUuid(raw: unknown): raw is string {
  return typeof raw === 'string' && UUID_RE.test(raw.trim());
}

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

function escapeLike(raw: string): string {
  return raw.replace(/[,()*%\\]/g, '').trim();
}

export async function loadPlatformOwnerSettings(
  supabase: SupabaseClient | null
): Promise<{ settings: PlatformOwnerSettings; version: number; updatedAt: string | null }> {
  if (!supabase) {
    return { settings: DEFAULT_PLATFORM_OWNER_SETTINGS, version: 1, updatedAt: null };
  }
  try {
    const { data, error } = await supabase
      .from('platform_owner_settings')
      .select('settings, version, updated_at')
      .eq('id', 'global')
      .maybeSingle();
    if (error || !data) {
      return { settings: DEFAULT_PLATFORM_OWNER_SETTINGS, version: 1, updatedAt: null };
    }
    return {
      settings: mergePlatformOwnerSettings(data.settings, DEFAULT_PLATFORM_OWNER_SETTINGS),
      version: Number(data.version) || 1,
      updatedAt: typeof data.updated_at === 'string' ? data.updated_at : null,
    };
  } catch {
    return { settings: DEFAULT_PLATFORM_OWNER_SETTINGS, version: 1, updatedAt: null };
  }
}

export function attachOwnerExtensionRoutes(
  router: express.Router,
  deps: OwnerExtensionDeps
): void {
  // ── A. USER ROLE ASSIGNMENT & VERIFIED STAFF TEAM BADGE ───────────────────
  router.put('/users/:id/roles', deps.requireAccess('users.assign_roles', true), async (req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const userId = String(req.params.id || '').trim();
    if (!isValidUuid(userId)) {
      res.status(400).json({ error: 'Valid user UUID required.' });
      return;
    }
    const access = (req as any).ownerAccess;
    const roleIds = Array.isArray(req.body?.roleIds)
      ? Array.from(new Set(req.body.roleIds.filter((r: unknown) => isValidUuid(r)).map((r: string) => r.trim())))
      : [];

    const { data: targetUser } = await supabase
      .from('profiles')
      .select('id, username, display_name, is_staff, staff_badge_label')
      .eq('id', userId)
      .maybeSingle();
    if (!targetUser) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    let validRoles: Array<Record<string, any>> = [];
    if (roleIds.length > 0) {
      const { data: rolesData, error: rolesErr } = await supabase
        .from('admin_roles')
        .select('id, name, slug, is_staff_role, badge_label, is_protected')
        .in('id', roleIds);
      if (rolesErr) {
        res.status(400).json({ error: deps.sanitizeDiagnosticText(rolesErr.message) });
        return;
      }
      validRoles = (rolesData ?? []).filter((r: any) => r.slug !== 'owner');
      if (validRoles.length !== roleIds.length && (rolesData ?? []).some((r: any) => r.slug === 'owner')) {
        res.status(403).json({ error: 'The protected Owner role cannot be assigned.' });
        return;
      }
    }

    await supabase.from('admin_role_assignments').delete().eq('user_id', userId);
    if (validRoles.length > 0) {
      const { error: assignErr } = await supabase.from('admin_role_assignments').insert(
        validRoles.map((r) => ({
          user_id: userId,
          role_id: r.id,
          assigned_by: access.profileId,
        }))
      );
      if (assignErr) {
        res.status(400).json({ error: deps.sanitizeDiagnosticText(assignErr.message) });
        return;
      }
    }

    // Derive verified Staff Team status cleanly from assigned roles or explicit staff flag
    const staffRole = validRoles.find((r) => r.slug === 'staff_team' || r.is_staff_role === true);
    const keepExplicitStaff = req.body?.preserveExplicitStaff !== false && Boolean(targetUser.is_staff) && roleIds.length === 0;
    const nextIsStaff = Boolean(staffRole) || keepExplicitStaff;
    const nextBadge = staffRole
      ? String(staffRole.badge_label || 'STAFF TEAM')
      : nextIsStaff
      ? String(targetUser.staff_badge_label || 'STAFF TEAM')
      : null;

    await supabase
      .from('profiles')
      .update({
        is_staff: nextIsStaff,
        staff_badge_label: nextBadge,
        staff_role_id: staffRole ? staffRole.id : null,
      })
      .eq('id', userId);

    await deps.writeAuditLog(supabase, access, (req as any).firebaseUser, {
      action: 'user.roles_updated',
      targetType: 'profile',
      targetId: userId,
      category: 'security',
      details: {
        roleIds: validRoles.map((r) => r.id),
        roleNames: validRoles.map((r) => r.name),
        isStaff: nextIsStaff,
      },
      requestId: (req as any).requestId,
    });

    res.json({
      ok: true,
      userId,
      roles: validRoles,
      is_staff: nextIsStaff,
      staff_badge_label: nextBadge,
    });
  });

  router.post('/users/:id/staff', deps.requireAccess('users.staff_badge', true), async (req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const userId = String(req.params.id || '').trim();
    if (!isValidUuid(userId)) {
      res.status(400).json({ error: 'Valid user UUID required.' });
      return;
    }
    const access = (req as any).ownerAccess;
    const isStaff = Boolean(req.body?.isStaff);
    const rawLabel = typeof req.body?.badgeLabel === 'string' ? req.body.badgeLabel.trim().slice(0, 24) : '';
    const badgeLabel = isStaff ? (rawLabel || 'STAFF TEAM') : null;

    const { data: staffRole } = await supabase
      .from('admin_roles')
      .select('id, name, slug')
      .eq('slug', 'staff_team')
      .maybeSingle();

    if (isStaff && staffRole) {
      await supabase
        .from('admin_role_assignments')
        .upsert({ user_id: userId, role_id: staffRole.id, assigned_by: access.profileId }, { onConflict: 'user_id,role_id' });
    } else if (!isStaff && staffRole) {
      await supabase
        .from('admin_role_assignments')
        .delete()
        .eq('user_id', userId)
        .eq('role_id', staffRole.id);
    }

    const { error: profErr } = await supabase
      .from('profiles')
      .update({
        is_staff: isStaff,
        staff_badge_label: badgeLabel,
        staff_role_id: isStaff && staffRole ? staffRole.id : null,
      })
      .eq('id', userId);

    if (profErr) {
      res.status(isMissingTableOrColumnError(profErr) ? 503 : 400).json({
        error: deps.sanitizeDiagnosticText(profErr.message),
      });
      return;
    }

    await deps.writeAuditLog(supabase, access, (req as any).firebaseUser, {
      action: isStaff ? 'user.staff_granted' : 'user.staff_revoked',
      targetType: 'profile',
      targetId: userId,
      category: 'security',
      details: { isStaff, badgeLabel },
      requestId: (req as any).requestId,
    });

    res.json({ ok: true, userId, is_staff: isStaff, staff_badge_label: badgeLabel });
  });

  // ── A2. CUSTOM TAG BUILDER & DECORATIVE DISPLAY TAG ASSIGNMENT ─────────────
  router.get('/tags', deps.requireAccess('roles.view'), async (_req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    let customTags: any[] = [];
    if (supabase) {
      const { data, error } = await supabase
        .from('custom_tags')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);
      if (!error && Array.isArray(data)) {
        customTags = data;
      }
    }
    res.json({
      builtInTags: BUILT_IN_TAG_OPTIONS,
      customTags,
    });
  });

  router.post('/tags', deps.requireAccess('tags.manage'), async (req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const nameCheck = sanitizeCustomTagName(req.body?.name);
    if (!nameCheck.valid) {
      res.status(400).json({ error: nameCheck.error || 'Invalid tag name.' });
      return;
    }
    const rawBg = req.body?.bgColor ?? req.body?.bg_color;
    if (rawBg !== undefined && rawBg !== null && String(rawBg).trim() !== '' && !isValidHexColor(rawBg)) {
      res.status(400).json({ error: 'Invalid HEX color. Use #RRGGBB format.' });
      return;
    }
    const bgColor = isValidHexColor(rawBg) ? normalizeHexColor(rawBg) : '#DC2626';
    const textColor = getReadableTextColor(bgColor);
    const showIcon = req.body?.showIcon !== false && req.body?.show_icon !== false;
    const iconKey = sanitizeTagIconKey(req.body?.iconKey ?? req.body?.icon_key, showIcon ? 'star' : null);

    const access = (req as any).ownerAccess;
    const { data, error } = await supabase
      .from('custom_tags')
      .insert({
        name: nameCheck.value,
        bg_color: bgColor,
        text_color: textColor,
        icon_key: iconKey,
        show_icon: showIcon,
        created_by: access.profileId,
      })
      .select('*')
      .single();

    if (error) {
      res.status(isMissingTableOrColumnError(error) ? 503 : 400).json({
        error: isMissingTableOrColumnError(error)
          ? 'Apply Migration 044 in Supabase SQL Editor to store custom tags.'
          : deps.sanitizeDiagnosticText(error.message),
      });
      return;
    }

    await deps.writeAuditLog(supabase, access, (req as any).firebaseUser, {
      action: 'custom_tag.created',
      targetType: 'custom_tag',
      targetId: String(data.id),
      category: 'config',
      details: { name: nameCheck.value, bgColor, iconKey, showIcon },
      requestId: (req as any).requestId,
    });

    res.status(201).json({ tag: data });
  });

  router.patch('/tags/:id', deps.requireAccess('tags.manage'), async (req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const tagId = String(req.params.id || '').trim();
    if (!isValidUuid(tagId)) {
      res.status(400).json({ error: 'Valid tag UUID required.' });
      return;
    }
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (req.body?.name !== undefined) {
      const nameCheck = sanitizeCustomTagName(req.body.name);
      if (!nameCheck.valid) {
        res.status(400).json({ error: nameCheck.error || 'Invalid tag name.' });
        return;
      }
      patch.name = nameCheck.value;
    }
    if (req.body?.bgColor !== undefined || req.body?.bg_color !== undefined) {
      const rawBg = req.body?.bgColor ?? req.body?.bg_color;
      if (!isValidHexColor(rawBg)) {
        res.status(400).json({ error: 'Background color must be a valid #RRGGBB hex code.' });
        return;
      }
      const normalized = normalizeHexColor(rawBg);
      patch.bg_color = normalized;
      patch.text_color = getReadableTextColor(normalized);
    }
    if (req.body?.iconKey !== undefined || req.body?.icon_key !== undefined) {
      patch.icon_key = sanitizeTagIconKey(req.body?.iconKey ?? req.body?.icon_key, null);
    }
    if (typeof req.body?.showIcon === 'boolean' || typeof req.body?.show_icon === 'boolean') {
      patch.show_icon = req.body?.showIcon ?? req.body?.show_icon;
    }

    const { data, error } = await supabase
      .from('custom_tags')
      .update(patch)
      .eq('id', tagId)
      .select('*')
      .single();

    if (error) {
      res.status(400).json({ error: deps.sanitizeDiagnosticText(error.message) });
      return;
    }

    await deps.writeAuditLog(supabase, (req as any).ownerAccess, (req as any).firebaseUser, {
      action: 'custom_tag.updated',
      targetType: 'custom_tag',
      targetId: tagId,
      category: 'config',
      details: patch,
      requestId: (req as any).requestId,
    });

    res.json({ tag: data });
  });

  router.delete('/tags/:id', deps.requireAccess('tags.manage'), async (req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const tagId = String(req.params.id || '').trim();
    if (!isValidUuid(tagId)) {
      res.status(400).json({ error: 'Valid tag UUID required.' });
      return;
    }
    const { error } = await supabase.from('custom_tags').delete().eq('id', tagId);
    if (error) {
      res.status(400).json({ error: deps.sanitizeDiagnosticText(error.message) });
      return;
    }

    await deps.writeAuditLog(supabase, (req as any).ownerAccess, (req as any).firebaseUser, {
      action: 'custom_tag.deleted',
      targetType: 'custom_tag',
      targetId: tagId,
      category: 'config',
      requestId: (req as any).requestId,
    });

    res.json({ deleted: true });
  });

  // Strictly decorative primary tag assignment — NEVER modifies app_role, is_staff, or admin_role_assignments
  router.put('/users/:id/display-tag', deps.requireAccess('tags.manage'), async (req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const userId = String(req.params.id || '').trim();
    if (!isValidUuid(userId)) {
      res.status(400).json({ error: 'Valid user UUID required.' });
      return;
    }

    const colorMode: 'default' | 'custom' =
      req.body?.colorMode === 'custom' || req.body?.color_mode === 'custom'
        ? 'custom'
        : req.body?.colorMode === 'default' || req.body?.color_mode === 'default'
        ? 'default'
        : req.body?.type === 'custom'
        ? 'custom'
        : 'default';

    const presetIdRaw = req.body?.presetId ?? req.body?.preset_id;
    const presetId = typeof presetIdRaw === 'string' && isValidUuid(presetIdRaw) ? presetIdRaw : null;

    const built = buildDisplayTagPayload({
      type: (req.body?.type || 'none') as any,
      label: req.body?.label ?? req.body?.name ?? null,
      bgColor: req.body?.bgColor ?? req.body?.bg_color ?? null,
      textColor: req.body?.textColor ?? req.body?.text_color ?? null,
      iconKey: req.body?.iconKey ?? req.body?.icon_key ?? null,
      showIcon: req.body?.showIcon !== false && req.body?.show_icon !== false,
      colorMode,
      presetId,
    });

    if (!built.ok) {
      res.status(400).json({ error: built.error || 'Invalid display tag payload.' });
      return;
    }

    const access = (req as any).ownerAccess;
    const fullUpdate: Record<string, unknown> = {
      ...built.tag,
      updated_at: new Date().toISOString(),
    };

    let { error } = await supabase
      .from('profiles')
      .update(fullUpdate)
      .eq('id', userId);

    // Graceful compatibility if Migration 047 hasn't been executed in Supabase yet
    if (error && isMissingTableOrColumnError(error)) {
      const legacyPayload = {
        display_tag_type: built.tag.display_tag_type,
        display_tag_label: built.tag.display_tag_label,
        display_tag_bg: built.tag.display_tag_bg,
        display_tag_color: built.tag.display_tag_color,
        display_tag_icon: built.tag.display_tag_icon,
        display_tag_show_icon: built.tag.display_tag_show_icon,
        updated_at: fullUpdate.updated_at,
      };
      const retry = await supabase.from('profiles').update(legacyPayload).eq('id', userId);
      error = retry.error;
    }

    if (error) {
      res.status(isMissingTableOrColumnError(error) ? 503 : 400).json({
        error: isMissingTableOrColumnError(error)
          ? 'Apply Migration 044/047 in Supabase SQL Editor to persist display tags.'
          : deps.sanitizeDiagnosticText(error.message),
      });
      return;
    }

    // Create celebration event + in-app notification + FCM push ONLY after DB save succeeded
    let notificationSent = false;
    let tagEventId: string | null = null;
    if (built.tag.display_tag_type !== 'none' && built.tag.display_tag_label) {
      const idempKey = `tag_assigned:${userId}:${built.tag.display_tag_type}:${built.tag.display_tag_label}:${built.tag.display_tag_bg}:${Date.now().toString(36).slice(0, -1)}`;
      try {
        const notifRes = await supabase
          .from('notifications')
          .insert({
            user_id: userId,
            actor_id: access.profileId || null,
            type: 'system',
            title: 'New Tag Assigned!',
            body: `Congratulations! You received the "${built.tag.display_tag_label}" tag.`,
            metadata: {
              kind: 'tag_assigned',
              tag_type: built.tag.display_tag_type,
              tag_label: built.tag.display_tag_label,
              bg_color: built.tag.display_tag_bg,
              text_color: built.tag.display_tag_color,
              icon_key: built.tag.display_tag_icon,
              show_icon: built.tag.display_tag_show_icon,
              color_mode: built.tag.display_tag_color_mode,
            },
            is_read: false,
          })
          .select('id')
          .maybeSingle();

        const notificationId = notifRes.data?.id ? String(notifRes.data.id) : null;

        const evRes = await supabase
          .from('tag_assignment_events')
          .insert({
            user_id: userId,
            assigned_by: access.profileId || null,
            tag_type: built.tag.display_tag_type,
            tag_label: built.tag.display_tag_label,
            bg_color: built.tag.display_tag_bg || '#2563EB',
            text_color: built.tag.display_tag_color || '#FFFFFF',
            icon_key: built.tag.display_tag_icon,
            show_icon: built.tag.display_tag_show_icon,
            color_mode: built.tag.display_tag_color_mode,
            notification_id: notificationId,
            idempotency_key: idempKey,
          })
          .select('id')
          .maybeSingle();

        if (!evRes.error && evRes.data?.id) {
          tagEventId = String(evRes.data.id);
        }

        const { sendPushToUser } = await import('./pushService.ts');
        const pushRes = await sendPushToUser(supabase, {
          recipientId: userId,
          actorId: access.profileId || null,
          category: 'system',
          title: 'Congratulations! New Tag Assigned',
          body: `You received the "${built.tag.display_tag_label}" tag on FLICK CHAT.`,
          channelId: 'flick_general',
          tag: `tag-${userId}`,
          idempotencyKey: idempKey,
          data: {
            type: 'tag_assigned',
            tagEventId: tagEventId || '',
            tagLabel: built.tag.display_tag_label,
            bgColor: built.tag.display_tag_bg || '#2563EB',
            textColor: built.tag.display_tag_color || '#FFFFFF',
          },
        });
        notificationSent = Boolean(pushRes.sent || notificationId);
      } catch {
        // Non-fatal: tag save already succeeded
      }
    }

    await deps.writeAuditLog(supabase, access, (req as any).firebaseUser, {
      action: 'user.display_tag_updated',
      targetType: 'profile',
      targetId: userId,
      category: 'config',
      details: built.tag,
      requestId: (req as any).requestId,
    });

    res.json({
      ok: true,
      userId,
      notificationSent,
      tagEventId,
      displayTag: built.tag,
    });
  });

  // Official Badges (owner-assigned only — never self-granted)
  router.get('/official-badges', deps.requireAccess('users.view'), async (_req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const { data, error } = await supabase
      .from('official_badges')
      .select('*')
      .order('created_at', { ascending: true });
    if (error) {
      res.status(isMissingTableOrColumnError(error) ? 503 : 400).json({
        error: isMissingTableOrColumnError(error)
          ? 'Apply Migration 047 in Supabase SQL Editor to enable Official Badges.'
          : deps.sanitizeDiagnosticText(error.message),
      });
      return;
    }
    res.json({ badges: data ?? [] });
  });

  router.get('/users/:id/official-badges', deps.requireAccess('users.view'), async (req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const userId = String(req.params.id || '').trim();
    if (!isValidUuid(userId)) {
      res.status(400).json({ error: 'Valid user UUID required.' });
      return;
    }
    const { data, error } = await supabase
      .from('user_official_badges')
      .select('id, badge_id, assigned_at, official_badges(*)')
      .eq('user_id', userId)
      .order('assigned_at', { ascending: false });
    if (error) {
      res.status(isMissingTableOrColumnError(error) ? 503 : 400).json({
        error: isMissingTableOrColumnError(error)
          ? 'Apply Migration 047 in Supabase SQL Editor to manage Official Badges.'
          : deps.sanitizeDiagnosticText(error.message),
      });
      return;
    }
    const assignedBadges = (data ?? [])
      .map((row: any) => (row.official_badges ? { ...row.official_badges, assigned_at: row.assigned_at } : { id: row.badge_id, assigned_at: row.assigned_at }))
      .filter(Boolean);
    res.json({ assignedBadges });
  });

  router.post('/users/:id/official-badges', deps.requireAccess('tags.manage'), async (req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const userId = String(req.params.id || '').trim();
    const badgeId = String(req.body?.badgeId || '').trim();
    if (!isValidUuid(userId) || !isValidUuid(badgeId)) {
      res.status(400).json({ error: 'Valid user UUID and badge UUID required.' });
      return;
    }
    const access = (req as any).ownerAccess;
    const { error } = await supabase.from('user_official_badges').upsert(
      {
        user_id: userId,
        badge_id: badgeId,
        assigned_by: access.profileId || null,
      },
      { onConflict: 'user_id,badge_id' }
    );
    if (error) {
      res.status(isMissingTableOrColumnError(error) ? 503 : 400).json({
        error: isMissingTableOrColumnError(error)
          ? 'Apply Migration 047 in Supabase SQL Editor to assign Official Badges.'
          : deps.sanitizeDiagnosticText(error.message),
      });
      return;
    }
    await deps.writeAuditLog(supabase, access, (req as any).firebaseUser, {
      action: 'user.official_badge_assigned',
      targetType: 'profile',
      targetId: userId,
      category: 'config',
      details: { badgeId },
      requestId: (req as any).requestId,
    });
    res.json({ ok: true });
  });

  router.delete('/users/:id/official-badges/:badgeId', deps.requireAccess('tags.manage'), async (req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const userId = String(req.params.id || '').trim();
    const badgeId = String(req.params.badgeId || '').trim();
    if (!isValidUuid(userId) || !isValidUuid(badgeId)) {
      res.status(400).json({ error: 'Valid user UUID and badge UUID required.' });
      return;
    }
    const { error } = await supabase
      .from('user_official_badges')
      .delete()
      .eq('user_id', userId)
      .eq('badge_id', badgeId);
    if (error) {
      res.status(400).json({ error: deps.sanitizeDiagnosticText(error.message) });
      return;
    }
    res.json({ ok: true });
  });

  // Effective RBAC permissions inspector for any user (strictly separated from display_tag)
  router.get('/users/:id/permissions', deps.requireAccess('users.view'), async (req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const userId = String(req.params.id || '').trim();
    if (!isValidUuid(userId)) {
      res.status(400).json({ error: 'Valid user UUID required.' });
      return;
    }

    const [{ data: profile }, { data: assignments }, isProtectedOwner] = await Promise.all([
      supabase
        .from('profiles')
        .select('id, is_staff, display_tag_type, display_tag_label, display_tag_bg, display_tag_color, display_tag_icon, display_tag_show_icon')
        .eq('id', userId)
        .maybeSingle(),
      supabase
        .from('admin_role_assignments')
        .select('role_id, admin_roles(id, name, slug, color, permissions, is_staff_role)')
        .eq('user_id', userId),
      deps.isProtectedOwnerUser(supabase, userId),
    ]);

    if (!profile) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const roles = (assignments ?? []).map((a: any) => a.admin_roles).filter(Boolean);
    const permSet = new Set<string>();
    for (const r of roles) {
      const perms = r.permissions && typeof r.permissions === 'object' ? (r.permissions as Record<string, unknown>) : {};
      for (const [k, v] of Object.entries(perms)) {
        if (v === true) permSet.add(k);
      }
    }

    res.json({
      userId,
      isProtectedOwner,
      isStaff: Boolean((profile as any).is_staff),
      roles,
      effectivePermissions: Array.from(permSet).sort(),
      displayTag: {
        display_tag_type: (profile as any).display_tag_type ?? 'none',
        display_tag_label: (profile as any).display_tag_label ?? null,
        display_tag_bg: (profile as any).display_tag_bg ?? null,
        display_tag_color: (profile as any).display_tag_color ?? null,
        display_tag_icon: (profile as any).display_tag_icon ?? null,
        display_tag_show_icon:
          typeof (profile as any).display_tag_show_icon === 'boolean'
            ? (profile as any).display_tag_show_icon
            : true,
      },
    });
  });

  // ── B. GLOBAL BAN & MUTE ENFORCEMENT ──────────────────────────────────────
  router.post('/users/:id/ban', deps.requireAccess('users.ban'), async (req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const userId = String(req.params.id || '').trim();
    if (!isValidUuid(userId)) {
      res.status(400).json({ error: 'Valid user UUID required.' });
      return;
    }
    const access = (req as any).ownerAccess;
    const banType = req.body?.banType === 'temporary' ? 'temporary' : 'permanent';
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';

    let expiresAt: string | null = null;
    if (banType === 'temporary') {
      if (typeof req.body?.expiresAt === 'string' && req.body.expiresAt.trim()) {
        expiresAt = req.body.expiresAt.trim();
      } else {
        const exp = computeExpiryFromMinutes(req.body?.durationMinutes ?? 60);
        if (!exp.valid || !exp.expiresAt) {
          res.status(400).json({ error: exp.error || 'Invalid temporary ban duration.' });
          return;
        }
        expiresAt = exp.expiresAt;
      }
    }

    const isProtected = await deps.isProtectedOwnerUser(supabase, userId);
    const result = await issuePlatformBan(supabase, {
      targetUserId: userId,
      actorUserId: access.profileId,
      banType,
      reason,
      expiresAt,
      isProtectedTarget: isProtected,
    });
    if (!result.ok) {
      res.status(result.statusCode || 400).json({ error: result.error });
      return;
    }

    await deps.writeAuditLog(supabase, access, (req as any).firebaseUser, {
      action: 'user.banned',
      targetType: 'profile',
      targetId: userId,
      category: 'moderation',
      details: { banType, expiresAt, reason },
      requestId: (req as any).requestId,
    });

    res.json({ ok: true, ban: result.ban });
  });

  router.post('/users/:id/unban', deps.requireAccess('users.ban'), async (req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const userId = String(req.params.id || '').trim();
    if (!isValidUuid(userId)) {
      res.status(400).json({ error: 'Valid user UUID required.' });
      return;
    }
    const access = (req as any).ownerAccess;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
    const result = await revokePlatformBan(supabase, {
      targetUserId: userId,
      actorUserId: access.profileId,
      reason,
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }

    await deps.writeAuditLog(supabase, access, (req as any).firebaseUser, {
      action: 'user.unbanned',
      targetType: 'profile',
      targetId: userId,
      category: 'moderation',
      details: { reason },
      requestId: (req as any).requestId,
    });

    res.json({ ok: true, userId });
  });

  router.post('/users/:id/mute', deps.requireAccess('users.mute'), async (req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const userId = String(req.params.id || '').trim();
    if (!isValidUuid(userId)) {
      res.status(400).json({ error: 'Valid user UUID required.' });
      return;
    }
    const access = (req as any).ownerAccess;
    const muteType = req.body?.muteType === 'permanent' ? 'permanent' : 'temporary';
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';

    let expiresAt: string | null = null;
    if (muteType === 'temporary') {
      if (typeof req.body?.expiresAt === 'string' && req.body.expiresAt.trim()) {
        expiresAt = req.body.expiresAt.trim();
      } else {
        const exp = computeExpiryFromMinutes(req.body?.durationMinutes ?? 60);
        if (!exp.valid || !exp.expiresAt) {
          res.status(400).json({ error: exp.error || 'Invalid temporary mute duration.' });
          return;
        }
        expiresAt = exp.expiresAt;
      }
    }

    const isProtected = await deps.isProtectedOwnerUser(supabase, userId);
    const result = await issuePlatformMute(supabase, {
      targetUserId: userId,
      actorUserId: access.profileId,
      muteType,
      reason,
      expiresAt,
      isProtectedTarget: isProtected,
    });
    if (!result.ok) {
      res.status(result.statusCode || 400).json({ error: result.error });
      return;
    }

    await deps.writeAuditLog(supabase, access, (req as any).firebaseUser, {
      action: 'user.muted',
      targetType: 'profile',
      targetId: userId,
      category: 'moderation',
      details: { muteType, expiresAt, reason },
      requestId: (req as any).requestId,
    });

    res.json({ ok: true, mute: result.mute });
  });

  router.post('/users/:id/unmute', deps.requireAccess('users.mute'), async (req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const userId = String(req.params.id || '').trim();
    if (!isValidUuid(userId)) {
      res.status(400).json({ error: 'Valid user UUID required.' });
      return;
    }
    const access = (req as any).ownerAccess;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
    await revokePlatformMute(supabase, { targetUserId: userId, actorUserId: access.profileId, reason });

    await deps.writeAuditLog(supabase, access, (req as any).firebaseUser, {
      action: 'user.unmuted',
      targetType: 'profile',
      targetId: userId,
      category: 'moderation',
      details: { reason },
      requestId: (req as any).requestId,
    });

    res.json({ ok: true, userId });
  });

  router.get('/bans', deps.requireAccess('users.ban'), async (req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.json({ bans: [] });
      return;
    }
    const activeOnly = req.query.active === 'true';
    let query = supabase
      .from('platform_bans')
      .select('*, target:profiles!platform_bans_user_id_fkey(id, username, display_name, avatar_url, account_status)')
      .order('created_at', { ascending: false })
      .limit(100);
    if (activeOnly) query = query.eq('is_active', true);

    const { data, error } = await query;
    if (error) {
      if (isMissingTableOrColumnError(error)) {
        // Fallback to suspended/banned profiles list
        const fb = await supabase
          .from('profiles')
          .select('id, username, display_name, avatar_url, account_status, suspended_at, suspended_reason')
          .in('account_status', ['suspended', 'banned'])
          .limit(100);
        res.json({
          bans: (fb.data ?? []).map((p: any) => ({
            id: p.id,
            user_id: p.id,
            ban_type: 'permanent',
            reason: p.suspended_reason || 'Suspended',
            is_active: true,
            created_at: p.suspended_at,
            target: p,
          })),
        });
        return;
      }
      res.status(500).json({ error: deps.sanitizeDiagnosticText(error.message) });
      return;
    }
    res.json({ bans: data ?? [] });
  });

  router.get('/mutes', deps.requireAccess('users.mute'), async (req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.json({ mutes: [] });
      return;
    }
    const activeOnly = req.query.active === 'true';
    let query = supabase
      .from('platform_mutes')
      .select('*, target:profiles!platform_mutes_user_id_fkey(id, username, display_name, avatar_url)')
      .order('created_at', { ascending: false })
      .limit(100);
    if (activeOnly) query = query.eq('is_active', true);
    const { data, error } = await query;
    if (error) {
      res.json({ mutes: [] });
      return;
    }
    res.json({ mutes: data ?? [] });
  });

  // ── C. STAFF TEAM MANAGEMENT ──────────────────────────────────────────────
  router.get('/staff', deps.requireAccess('users.view'), async (_req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.json({ staff: [] });
      return;
    }
    const [{ data: staffProfiles, error }, { data: assignments }] = await Promise.all([
      supabase
        .from('profiles')
        .select('id, username, display_name, avatar_url, status, app_role, is_staff, staff_badge_label, last_seen_at, created_at')
        .or('is_staff.eq.true,app_role.eq.admin')
        .order('created_at', { ascending: false })
        .limit(100),
      supabase
        .from('admin_role_assignments')
        .select('user_id, role_id, admin_roles(id, name, slug, color, is_staff_role)'),
    ]);

    if (error && isMissingTableOrColumnError(error)) {
      const fb = await supabase
        .from('profiles')
        .select('id, username, display_name, avatar_url, status, app_role, last_seen_at, created_at')
        .eq('app_role', 'admin')
        .limit(50);
      res.json({ staff: fb.data ?? [] });
      return;
    }

    const rolesByUser = new Map<string, any[]>();
    for (const a of (assignments ?? []) as Array<Record<string, any>>) {
      const uid = String(a.user_id || '');
      if (!uid || !a.admin_roles) continue;
      const list = rolesByUser.get(uid) ?? [];
      list.push(a.admin_roles);
      rolesByUser.set(uid, list);
    }

    // Also include users assigned any RBAC role even if is_staff flag hasn't synced yet
    const mergedMap = new Map<string, Record<string, any>>();
    for (const row of (staffProfiles ?? []) as Array<Record<string, any>>) {
      mergedMap.set(String(row.id), { ...row, roles: rolesByUser.get(String(row.id)) ?? [] });
    }

    res.json({ staff: Array.from(mergedMap.values()) });
  });

  // ── D. CHAT & MESSAGE MODERATION ──────────────────────────────────────────
  router.get('/chats', deps.requireAccess('chats.view'), async (req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.json({ chats: [] });
      return;
    }
    const q = typeof req.query.q === 'string' ? escapeLike(req.query.q.slice(0, 64)) : '';
    const typeFilter = req.query.type === 'dm' || req.query.type === 'group' ? req.query.type : null;
    let query = supabase
      .from('conversations')
      .select('id, type, name, is_public, created_by, created_at, updated_at')
      .order('updated_at', { ascending: false })
      .limit(80);
    if (typeFilter) query = query.eq('type', typeFilter);
    if (q) query = query.ilike('name', `%${q}%`);
    const { data, error } = await query;
    if (error) {
      res.status(500).json({ error: deps.sanitizeDiagnosticText(error.message) });
      return;
    }
    res.json({ chats: data ?? [] });
  });

  router.get('/messages', deps.requireAccess('messages.moderate'), async (req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.json({ messages: [] });
      return;
    }
    const q = typeof req.query.q === 'string' ? escapeLike(req.query.q.slice(0, 80)) : '';
    const conversationId = typeof req.query.conversationId === 'string' && isValidUuid(req.query.conversationId) ? req.query.conversationId.trim() : null;
    let query = supabase
      .from('messages')
      .select('id, conversation_id, sender_id, content, message_type, attachment_name, is_deleted, moderation_flag, created_at, sender:profiles!messages_sender_id_fkey(id, username, display_name, avatar_url, is_staff)')
      .order('created_at', { ascending: false })
      .limit(60);
    if (conversationId) query = query.eq('conversation_id', conversationId);
    if (q) query = query.ilike('content', `%${q}%`);
    const { data, error } = await query;
    if (error && isMissingTableOrColumnError(error)) {
      const fb = await supabase
        .from('messages')
        .select('id, conversation_id, sender_id, content, message_type, created_at')
        .order('created_at', { ascending: false })
        .limit(60);
      res.json({ messages: fb.data ?? [] });
      return;
    }
    if (error) {
      res.status(500).json({ error: deps.sanitizeDiagnosticText(error.message) });
      return;
    }
    res.json({ messages: data ?? [] });
  });

  router.delete('/messages/:id', deps.requireAccess('messages.delete'), async (req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const messageId = String(req.params.id || '').trim();
    if (!isValidUuid(messageId)) {
      res.status(400).json({ error: 'Valid message UUID required.' });
      return;
    }
    const access = (req as any).ownerAccess;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 200) : 'Removed by moderation';

    // Soft-delete tombstone cleanly when column exists, otherwise delete row
    const upd = await supabase
      .from('messages')
      .update({
        content: '[Message removed by moderation]',
        is_deleted: true,
        deleted_by: access.profileId,
        moderation_flag: reason,
        attachment_url: null,
        attachment_name: null,
      })
      .eq('id', messageId);

    if (upd.error && isMissingTableOrColumnError(upd.error)) {
      const del = await supabase.from('messages').delete().eq('id', messageId);
      if (del.error) {
        res.status(400).json({ error: deps.sanitizeDiagnosticText(del.error.message) });
        return;
      }
    } else if (upd.error) {
      res.status(400).json({ error: deps.sanitizeDiagnosticText(upd.error.message) });
      return;
    }

    await deps.writeAuditLog(supabase, access, (req as any).firebaseUser, {
      action: 'message.moderated_delete',
      targetType: 'message',
      targetId: messageId,
      category: 'moderation',
      details: { reason },
      requestId: (req as any).requestId,
    });
    res.json({ deleted: true, messageId });
  });

  // ── E. FRIEND & MEDIA MANAGEMENT ──────────────────────────────────────────
  router.get('/friends', deps.requireAccess('friends.manage'), async (req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.json({ friendships: [] });
      return;
    }
    const statusFilter = typeof req.query.status === 'string' && ['accepted', 'pending', 'blocked'].includes(req.query.status)
      ? req.query.status
      : null;
    let query = supabase
      .from('friendships')
      .select('id, requester_id, addressee_id, status, created_at, requester:profiles!friendships_requester_id_fkey(id, username, display_name, avatar_url), addressee:profiles!friendships_addressee_id_fkey(id, username, display_name, avatar_url)')
      .order('created_at', { ascending: false })
      .limit(100);
    if (statusFilter) query = query.eq('status', statusFilter);
    const { data, error } = await query;
    if (error) {
      res.status(500).json({ error: deps.sanitizeDiagnosticText(error.message) });
      return;
    }
    res.json({ friendships: data ?? [] });
  });

  router.delete('/friends/:id', deps.requireAccess('friends.manage'), async (req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const friendshipId = String(req.params.id || '').trim();
    if (!isValidUuid(friendshipId)) {
      res.status(400).json({ error: 'Valid friendship UUID required.' });
      return;
    }
    const access = (req as any).ownerAccess;
    const { error } = await supabase.from('friendships').delete().eq('id', friendshipId);
    if (error) {
      res.status(400).json({ error: deps.sanitizeDiagnosticText(error.message) });
      return;
    }
    await deps.writeAuditLog(supabase, access, (req as any).firebaseUser, {
      action: 'friendship.removed',
      targetType: 'friendship',
      targetId: friendshipId,
      category: 'moderation',
      requestId: (req as any).requestId,
    });
    res.json({ deleted: true });
  });

  router.get('/media', deps.requireAccess('media.view'), async (_req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.json({ customMedia: [], chatAttachments: [] });
      return;
    }
    const [customRes, msgMediaRes] = await Promise.all([
      supabase
        .from('custom_media_items')
        .select('id, owner_id, kind, title, mime_type, file_size, is_public, created_at')
        .order('created_at', { ascending: false })
        .limit(60),
      supabase
        .from('messages')
        .select('id, conversation_id, sender_id, message_type, attachment_name, attachment_url, attachment_size, created_at')
        .not('attachment_url', 'is', null)
        .order('created_at', { ascending: false })
        .limit(60),
    ]);
    res.json({
      customMedia: !customRes.error ? customRes.data ?? [] : [],
      chatAttachments: !msgMediaRes.error ? msgMediaRes.data ?? [] : [],
    });
  });

  router.delete('/media/:source/:id', deps.requireAccess('media.delete'), async (req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const source = req.params.source === 'custom' ? 'custom' : 'message';
    const targetId = String(req.params.id || '').trim();
    if (!isValidUuid(targetId)) {
      res.status(400).json({ error: 'Valid media item UUID required.' });
      return;
    }
    const access = (req as any).ownerAccess;

    if (source === 'custom') {
      const { data: item } = await supabase
        .from('custom_media_items')
        .select('id, storage_bucket, storage_path')
        .eq('id', targetId)
        .maybeSingle();
      if (item?.storage_bucket && item?.storage_path) {
        await supabase.storage.from(String(item.storage_bucket)).remove([String(item.storage_path)]).catch(() => null);
      }
      await supabase.from('custom_media_items').delete().eq('id', targetId);
    } else {
      await supabase
        .from('messages')
        .update({
          attachment_url: null,
          attachment_name: null,
          attachment_size: null,
          content: '[Attachment removed by moderation]',
        })
        .eq('id', targetId);
    }

    await deps.writeAuditLog(supabase, access, (req as any).firebaseUser, {
      action: 'media.removed',
      targetType: source,
      targetId,
      category: 'moderation',
      requestId: (req as any).requestId,
    });

    res.json({ deleted: true, source, id: targetId });
  });

  // ── F. 13-CATEGORY OWNER SETTINGS + SECURITY SETTINGS ────────────────────
  router.get('/owner-settings', deps.requireAccess('owner_settings.manage'), async (_req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    const loaded = await loadPlatformOwnerSettings(supabase);
    res.json(loaded);
  });

  router.patch('/owner-settings', deps.requireAccess('owner_settings.manage', true), async (req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const access = (req as any).ownerAccess;
    const current = await loadPlatformOwnerSettings(supabase);
    const nextSettings = mergePlatformOwnerSettings(req.body?.settings ?? req.body, current.settings);
    const nextVersion = current.version + 1;
    const nowIso = new Date().toISOString();

    const { error } = await supabase.from('platform_owner_settings').upsert(
      {
        id: 'global',
        settings: nextSettings,
        version: nextVersion,
        updated_by: access.profileId,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    );
    if (error && isMissingTableOrColumnError(error)) {
      res.status(503).json({ error: 'Run Migration 043 to persist Owner Settings.' });
      return;
    }
    if (error) {
      res.status(400).json({ error: deps.sanitizeDiagnosticText(error.message) });
      return;
    }

    // Keep global app_config synchronized seamlessly
    await supabase.from('app_config').upsert(
      {
        id: 'global',
        maintenance_mode: nextSettings.application.maintenanceMode,
        maintenance_message: nextSettings.application.maintenanceMessage,
        announcement_enabled: nextSettings.application.announcementEnabled,
        announcement_banner: nextSettings.application.announcementBanner,
        group_creation_enabled: nextSettings.group.groupCreationEnabled,
        registration_enabled: nextSettings.application.registrationEnabled,
        updated_by: access.profileId,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    );

    const changedDiff: Record<string, { from: unknown; to: unknown }> = {};
    for (const sectionKey of Object.keys(nextSettings) as Array<keyof PlatformOwnerSettings>) {
      const prevSec = (current.settings as any)[sectionKey] ?? {};
      const nextSec = (nextSettings as any)[sectionKey] ?? {};
      for (const fieldKey of Object.keys(nextSec)) {
        if (prevSec[fieldKey] !== nextSec[fieldKey]) {
          changedDiff[`${sectionKey}.${fieldKey}`] = {
            from: prevSec[fieldKey],
            to: nextSec[fieldKey],
          };
        }
      }
    }
    const diffKeys = Object.keys(changedDiff);
    const summaryText =
      diffKeys.length > 0
        ? `Updated ${diffKeys.slice(0, 4).join(', ')}${diffKeys.length > 4 ? ` (+${diffKeys.length - 4} more)` : ''}`
        : 'Saved Owner Settings';

    // Best-effort insert into settings history table (if Migration 044 applied)
    await supabase
      .from('platform_owner_settings_history')
      .insert({
        version: nextVersion,
        changed_by: access.profileId,
        changed_by_uid: (req as any).firebaseUser?.uid ?? null,
        action: 'update',
        summary: summaryText.slice(0, 500),
        diff: changedDiff,
        previous_settings: current.settings,
        next_settings: nextSettings,
      })
      .then(() => undefined, () => undefined);

    await deps.writeAuditLog(supabase, access, (req as any).firebaseUser, {
      action: 'owner_settings.updated',
      targetType: 'platform_owner_settings',
      targetId: 'global',
      category: 'config',
      details: { version: nextVersion, summary: summaryText, changedCount: diffKeys.length },
      requestId: (req as any).requestId,
    });

    res.json({ settings: nextSettings, version: nextVersion, updatedAt: nowIso });
  });

  router.post('/owner-settings/reset-defaults', deps.requireAccess('owner_settings.manage', true), async (req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const access = (req as any).ownerAccess;
    const current = await loadPlatformOwnerSettings(supabase);
    const nextVersion = current.version + 1;
    const nowIso = new Date().toISOString();

    await supabase.from('platform_owner_settings').upsert(
      {
        id: 'global',
        settings: DEFAULT_PLATFORM_OWNER_SETTINGS,
        version: nextVersion,
        updated_by: access.profileId,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    );

    await supabase
      .from('platform_owner_settings_history')
      .insert({
        version: nextVersion,
        changed_by: access.profileId,
        changed_by_uid: (req as any).firebaseUser?.uid ?? null,
        action: 'reset_defaults',
        summary: 'Restored all Owner Settings categories to safe defaults',
        diff: {},
        previous_settings: current.settings,
        next_settings: DEFAULT_PLATFORM_OWNER_SETTINGS,
      })
      .then(() => undefined, () => undefined);

    await deps.writeAuditLog(supabase, access, (req as any).firebaseUser, {
      action: 'owner_settings.reset_defaults',
      targetType: 'platform_owner_settings',
      targetId: 'global',
      category: 'config',
      details: { version: nextVersion },
      requestId: (req as any).requestId,
    });

    res.json({ settings: DEFAULT_PLATFORM_OWNER_SETTINGS, version: nextVersion, updatedAt: nowIso });
  });

  router.get('/owner-settings/history', deps.requireAccess('owner_settings.manage'), async (_req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.json({ history: [] });
      return;
    }

    const { data, error } = await supabase
      .from('platform_owner_settings_history')
      .select('id, version, changed_by, changed_by_uid, action, summary, diff, created_at')
      .order('created_at', { ascending: false })
      .limit(40);

    if (!error && Array.isArray(data) && data.length > 0) {
      res.json({ history: data });
      return;
    }

    // Fallback to admin_audit_logs when history table is empty or pre-044
    const auditRes = await supabase
      .from('admin_audit_logs')
      .select('id, actor_user_id, actor_uid, action, details, created_at')
      .in('action', ['owner_settings.updated', 'owner_settings.reset_defaults'])
      .order('created_at', { ascending: false })
      .limit(40);

    const mapped = (!auditRes.error && Array.isArray(auditRes.data) ? auditRes.data : []).map((row: any) => ({
      id: String(row.id),
      version: Number(row.details?.version ?? 1),
      changed_by: row.actor_user_id ?? null,
      changed_by_uid: row.actor_uid ?? null,
      action: row.action === 'owner_settings.reset_defaults' ? 'reset_defaults' : 'update',
      summary: String(row.details?.summary || row.action),
      diff: row.details ?? {},
      created_at: row.created_at,
    }));

    res.json({ history: mapped });
  });

  // ── G. ACTIVITY LOGS, PERFORMANCE MONITORING & ANALYTICS ──────────────────
  router.get('/activity-logs', deps.requireAccess('logs.view'), async (_req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.json({ entries: [] });
      return;
    }
    const [auditRes, modRes] = await Promise.all([
      supabase
        .from('admin_audit_logs')
        .select('id, actor_uid, action, target_type, target_id, category, details, created_at')
        .order('created_at', { ascending: false })
        .limit(60),
      supabase
        .from('user_moderation_events')
        .select('id, user_id, actor_user_id, action, reason, created_at')
        .order('created_at', { ascending: false })
        .limit(40),
    ]);

    const entries = [
      ...(!auditRes.error && Array.isArray(auditRes.data)
        ? auditRes.data.map((a: any) => ({
            id: `audit:${a.id}`,
            source: 'admin_audit',
            action: a.action,
            category: a.category,
            target: `${a.target_type}:${a.target_id || ''}`,
            summary: JSON.stringify(a.details ?? {}),
            created_at: a.created_at,
          }))
        : []),
      ...(!modRes.error && Array.isArray(modRes.data)
        ? modRes.data.map((m: any) => ({
            id: `mod:${m.id}`,
            source: 'moderation',
            action: `moderation.${m.action}`,
            category: 'moderation',
            target: `user:${m.user_id}`,
            summary: m.reason || m.action,
            created_at: m.created_at,
          }))
        : []),
    ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    res.json({ entries: entries.slice(0, 80) });
  });

  router.get('/performance', deps.requireAccess('performance.view'), async (_req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    const mem = process.memoryUsage();
    const t0 = Date.now();
    let dbLatencyMs: number | null = null;
    if (supabase) {
      await supabase.from('profiles').select('id', { count: 'exact', head: true });
      dbLatencyMs = Date.now() - t0;
    }
    res.json({
      runtime: getRuntimeMetricsSnapshot(),
      dbLatencyMs,
      memoryMb: {
        rss: Math.round(mem.rss / (1024 * 1024)),
        heapUsed: Math.round(mem.heapUsed / (1024 * 1024)),
        heapTotal: Math.round(mem.heapTotal / (1024 * 1024)),
      },
      checkedAt: new Date().toISOString(),
    });
  });

  router.get('/analytics', deps.requireAccess('reports.view'), async (_req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.json({ summary: null });
      return;
    }
    const dayAgoIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const weekAgoIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

    const [usersTotal, users24h, users7d, msgsTotal, msgs24h, groupsTotal, activeBans, activeMutes, openReports] =
      await Promise.all([
        supabase.from('profiles').select('*', { count: 'exact', head: true }),
        supabase.from('profiles').select('*', { count: 'exact', head: true }).gte('created_at', dayAgoIso),
        supabase.from('profiles').select('*', { count: 'exact', head: true }).gte('created_at', weekAgoIso),
        supabase.from('messages').select('*', { count: 'exact', head: true }),
        supabase.from('messages').select('*', { count: 'exact', head: true }).gte('created_at', dayAgoIso),
        supabase.from('conversations').select('*', { count: 'exact', head: true }).eq('type', 'group'),
        supabase.from('platform_bans').select('*', { count: 'exact', head: true }).eq('is_active', true),
        supabase.from('platform_mutes').select('*', { count: 'exact', head: true }).eq('is_active', true),
        supabase.from('reports').select('*', { count: 'exact', head: true }).eq('status', 'open'),
      ]);

    res.json({
      summary: {
        usersTotal: usersTotal.count ?? 0,
        newUsers24h: users24h.count ?? 0,
        newUsers7d: users7d.count ?? 0,
        messagesTotal: msgsTotal.count ?? 0,
        messages24h: msgs24h.count ?? 0,
        groupsTotal: groupsTotal.count ?? 0,
        activeBans: activeBans.error ? 0 : activeBans.count ?? 0,
        activeMutes: activeMutes.error ? 0 : activeMutes.count ?? 0,
        openReports: openReports.error ? 0 : openReports.count ?? 0,
      },
      generatedAt: new Date().toISOString(),
    });
  });

  // Duplicate existing role cleanly
  router.post('/roles/:id/duplicate', deps.requireAccess('roles.manage', true), async (req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const sourceId = String(req.params.id || '').trim();
    const { data: source, error: srcErr } = await supabase
      .from('admin_roles')
      .select('*')
      .eq('id', sourceId)
      .maybeSingle();
    if (srcErr || !source) {
      res.status(404).json({ error: 'Source role not found.' });
      return;
    }
    const access = (req as any).ownerAccess;
    const baseName = `${source.name} Copy`.slice(0, 56);
    const suffix = Math.floor(1000 + Math.random() * 9000);
    const slug = `${String(source.slug || 'role').slice(0, 32)}_copy_${suffix}`;

    const { data: created, error } = await supabase
      .from('admin_roles')
      .insert({
        name: baseName,
        slug,
        description: source.description || '',
        permissions: source.permissions ?? {},
        is_system: false,
        is_protected: false,
        color: source.color || '#22C55E',
        is_staff_role: Boolean(source.is_staff_role),
        badge_label: source.is_staff_role ? source.badge_label || 'STAFF TEAM' : null,
        created_by: access.profileId,
      })
      .select('*')
      .single();

    if (error) {
      res.status(400).json({ error: deps.sanitizeDiagnosticText(error.message) });
      return;
    }

    await deps.writeAuditLog(supabase, access, (req as any).firebaseUser, {
      action: 'role.duplicated',
      targetType: 'admin_role',
      targetId: String(created.id),
      category: 'security',
      details: { sourceId, slug },
      requestId: (req as any).requestId,
    });

    res.status(201).json({ role: created });
  });

  // ── OFFICIAL FLICK CHAT BOT ACTIVITY LOGS (Owner-protected) ────────────────
  router.get('/bot/events', deps.requireAccess('logs.view'), async (req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const eventType = typeof req.query.eventType === 'string' ? req.query.eventType.trim() : 'all';
    const groupId = typeof req.query.groupId === 'string' ? req.query.groupId.trim() : 'all';
    const limit = Number(req.query.limit ?? 50);
    const offset = Number(req.query.offset ?? 0);

    const result = await listBotEventLogs(supabase, {
      eventType,
      groupId: groupId !== 'all' && isValidUuid(groupId) ? groupId : 'all',
      limit: Number.isFinite(limit) ? limit : 50,
      offset: Number.isFinite(offset) ? offset : 0,
    });
    if (result.error) {
      res.status(500).json({ error: deps.sanitizeDiagnosticText(result.error) });
      return;
    }
    res.json({
      events: result.logs,
      total: result.total,
      migration058Applied: result.migration058Applied,
    });
  });

  router.get('/bot/deliveries', deps.requireAccess('logs.view'), async (req: Request, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const eventType = typeof req.query.eventType === 'string' ? req.query.eventType.trim() : 'all';
    const groupId = typeof req.query.groupId === 'string' ? req.query.groupId.trim() : 'all';
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';
    const limit = Number(req.query.limit ?? 50);
    const offset = Number(req.query.offset ?? 0);

    const result = await listBotDeliveryLogs(supabase, {
      eventType,
      groupId: groupId !== 'all' && isValidUuid(groupId) ? groupId : 'all',
      status: ['sent', 'failed', 'retrying', 'pending'].includes(status) ? status : 'all',
      limit: Number.isFinite(limit) ? limit : 50,
      offset: Number.isFinite(offset) ? offset : 0,
    });
    if (result.error) {
      res.status(500).json({ error: deps.sanitizeDiagnosticText(result.error) });
      return;
    }
    res.json({
      deliveries: result.logs,
      total: result.total,
      migration058Applied: result.migration058Applied,
    });
  });

  router.post(
    '/bot/deliveries/:id/retry',
    deps.requireAccess('logs.view', true),
    async (req: Request, res: Response) => {
      const supabase = deps.resolveSupabaseAdmin();
      if (!supabase) {
        res.status(503).json({ error: 'Database service unavailable.' });
        return;
      }
      const deliveryId = String(req.params.id || '').trim();
      if (!isValidUuid(deliveryId)) {
        res.status(400).json({ error: 'Valid delivery log UUID required.' });
        return;
      }
      const access = (req as any).ownerAccess;
      const result = await retryFailedBotDelivery(supabase, deliveryId, access?.profileId ?? null);

      await deps.writeAuditLog(supabase, access, (req as any).firebaseUser, {
        action: 'bot.delivery_retried',
        targetType: 'bot_delivery_log',
        targetId: deliveryId,
        category: 'operations',
        details: { ok: result.ok, error: result.error || null },
        requestId: (req as any).requestId,
      });

      if (!result.ok) {
        res.status(result.statusCode || 400).json({
          error: result.error || 'Retry failed.',
          delivery: result.delivery ?? null,
        });
        return;
      }
      res.json({ ok: true, delivery: result.delivery });
    }
  );

  // ── ACCOUNT-SCOPED SHARD RESTRICTIONS (Never silently becomes a global ban) ─
  router.get(
    '/shard-restrictions',
    deps.requireAccess('users.ban'),
    async (req: Request, res: Response) => {
      const supabase = deps.resolveSupabaseAdmin();
      if (!supabase) {
        res.status(503).json({ error: 'Database service unavailable.' });
        return;
      }
      const activeOnly = req.query.activeOnly !== 'false';
      const result = await listAccountShardRestrictions(supabase, activeOnly);
      if (result.error) {
        res.status(500).json({ error: deps.sanitizeDiagnosticText(result.error) });
        return;
      }
      res.json({
        restrictions: result.restrictions,
        migration058Applied: result.migration058Applied,
      });
    }
  );

  router.post(
    '/users/:id/shard-ban',
    deps.requireAccess('users.ban', true),
    async (req: Request, res: Response) => {
      const supabase = deps.resolveSupabaseAdmin();
      if (!supabase) {
        res.status(503).json({ error: 'Database service unavailable.' });
        return;
      }
      const userId = String(req.params.id || '').trim();
      if (!isValidUuid(userId)) {
        res.status(400).json({ error: 'Valid target user UUID required.' });
        return;
      }
      const access = (req as any).ownerAccess;
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
      let expiresAt: string | null = null;
      if (typeof req.body?.expiresAt === 'string' && req.body.expiresAt.trim()) {
        expiresAt = req.body.expiresAt.trim();
      } else if (req.body?.durationMinutes) {
        const exp = computeExpiryFromMinutes(req.body.durationMinutes);
        if (!exp.valid) {
          res.status(400).json({ error: exp.error || 'Invalid shard restriction duration.' });
          return;
        }
        expiresAt = exp.expiresAt;
      }

      const isProtected = await deps.isProtectedOwnerUser(supabase, userId);
      const result = await issueAccountShardRestriction(supabase, {
        targetUserId: userId,
        actorUserId: access.profileId,
        reason,
        expiresAt,
        isProtectedTarget: isProtected,
      });
      if (!result.ok) {
        res.status(result.statusCode || 400).json({ error: result.error });
        return;
      }

      await deps.writeAuditLog(supabase, access, (req as any).firebaseUser, {
        action: 'user.shard_banned',
        targetType: 'profile',
        targetId: userId,
        category: 'moderation',
        details: { scope: 'account', targetUserId: userId, reason, expiresAt },
        requestId: (req as any).requestId,
      });

      res.status(201).json({ ok: true, restriction: result.restriction });
    }
  );

  router.post(
    '/users/:id/shard-unban',
    deps.requireAccess('users.ban', true),
    async (req: Request, res: Response) => {
      const supabase = deps.resolveSupabaseAdmin();
      if (!supabase) {
        res.status(503).json({ error: 'Database service unavailable.' });
        return;
      }
      const userId = String(req.params.id || '').trim();
      if (!isValidUuid(userId)) {
        res.status(400).json({ error: 'Valid target user UUID required.' });
        return;
      }
      const access = (req as any).ownerAccess;
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
      const result = await revokeAccountShardRestriction(supabase, {
        targetUserId: userId,
        actorUserId: access.profileId,
        reason,
      });
      if (!result.ok) {
        res.status(result.statusCode || 400).json({ error: result.error });
        return;
      }

      await deps.writeAuditLog(supabase, access, (req as any).firebaseUser, {
        action: 'user.shard_unbanned',
        targetType: 'profile',
        targetId: userId,
        category: 'moderation',
        details: { scope: 'account', targetUserId: userId, reason, revokedCount: result.revokedCount },
        requestId: (req as any).requestId,
      });

      res.json({ ok: true, revokedCount: result.revokedCount });
    }
  );
}
