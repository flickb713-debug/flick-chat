import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { sanitizeOverrideMap } from '../src/lib/channelPermissions.ts';
import type { GroupChannelType } from '../src/types/flick.ts';

export interface TemplateRoleItem {
  sourceId: string;
  name: string;
  slug: string;
  color: string;
  position: number;
  is_system: boolean;
  permissions: Record<string, boolean>;
  icon_emoji?: string | null;
  display_separately?: boolean;
  allow_mention?: boolean;
}

export interface TemplateCategoryItem {
  sourceId: string;
  name: string;
  position: number;
  is_collapsed_default: boolean;
  is_private: boolean;
  description: string;
  permissions: Record<string, boolean>;
}

export interface TemplateChannelItem {
  sourceId: string;
  categorySourceId: string | null;
  name: string;
  slug: string;
  description: string;
  channel_type: GroupChannelType;
  position: number;
  is_private: boolean;
  allowed_roles: string[];
  is_readonly: boolean;
  slowmode_seconds: number;
  notify_default: 'all' | 'mentions' | 'none';
}

export interface TemplateOverrideItem {
  target_type: 'category' | 'channel';
  targetSourceId: string;
  subject_type: 'role';
  subjectRoleSlugOrSourceId: string;
  overrides: Record<string, 'allow' | 'deny' | 'inherit'>;
}

export interface ServerTemplateStructure {
  version: 1;
  categories: TemplateCategoryItem[];
  channels: TemplateChannelItem[];
  roles: TemplateRoleItem[];
  overrides: TemplateOverrideItem[];
  serverConfig: {
    server_template?: string | null;
    theme_preset?: string | null;
    default_notifications?: string | null;
    slowmode_seconds?: number | null;
    community_enabled?: boolean;
    security_verification_level?: string | null;
  };
}

const ALLOWED_TEMPLATE_CATEGORIES = new Set([
  'Gaming',
  'Community',
  'Friends',
  'Anime',
  'General',
  'Custom',
]);

const ALLOWED_CHANNEL_TYPES = new Set([
  'general',
  'text',
  'announcement',
  'media',
  'memes',
  'staff',
  'voice',
]);

function isMissingTemplateTable(err: unknown): boolean {
  const msg = String((err as { message?: unknown; code?: unknown })?.message ?? '');
  const code = String((err as { code?: unknown })?.code ?? '');
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    /server_templates|schema cache|does not exist/i.test(msg)
  );
}

function generateShortCode(): string {
  return crypto.randomBytes(6).toString('base64url').replace(/[^A-Za-z0-9]/g, '').slice(0, 10) ||
    crypto.randomBytes(5).toString('hex');
}

export function extractTemplateCodeFromInput(raw: string): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  // Direct code
  if (/^[A-Za-z0-9_-]{6,32}$/.test(trimmed)) return trimmed;
  // URL form: https://.../template/<CODE> or ?template=<CODE>
  try {
    const parsed = new URL(trimmed);
    const qCode = parsed.searchParams.get('template') || parsed.searchParams.get('code');
    if (qCode && /^[A-Za-z0-9_-]{6,32}$/.test(qCode)) return qCode;
    const segments = parsed.pathname.split('/').filter(Boolean);
    const idx = segments.findIndex((s) => s.toLowerCase() === 'template' || s.toLowerCase() === 'templates');
    if (idx >= 0 && segments[idx + 1] && /^[A-Za-z0-9_-]{6,32}$/.test(segments[idx + 1])) {
      return segments[idx + 1];
    }
    const last = segments[segments.length - 1];
    if (last && /^[A-Za-z0-9_-]{6,32}$/.test(last)) return last;
  } catch {
    const m = /template[s]?\/([A-Za-z0-9_-]{6,32})/i.exec(trimmed);
    if (m && m[1]) return m[1];
  }
  return null;
}

function buildShareUrl(req: Request, shortCode: string): string {
  const envBase = (process.env.APP_URL || process.env.VITE_APP_URL || '').trim().replace(/\/+$/, '');
  if (envBase && /^https?:\/\//i.test(envBase)) {
    return `${envBase}/template/${encodeURIComponent(shortCode)}`;
  }
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'flick-chat.ethiodeploy.app').split(',')[0].trim();
  return `${proto}://${host}/template/${encodeURIComponent(shortCode)}`;
}

function sanitizeSlug(raw: string, fallback = 'channel'): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return cleaned.length >= 1 ? cleaned : fallback;
}

function makeUniqueSlug(baseSlug: string, existing: Set<string>): string {
  let candidate = baseSlug.slice(0, 48);
  let i = 2;
  while (existing.has(candidate)) {
    const suffix = `-${i}`;
    candidate = `${baseSlug.slice(0, 48 - suffix.length)}${suffix}`;
    i += 1;
  }
  existing.add(candidate);
  return candidate;
}

function sanitizeRolePermissionsForTemplate(perms: unknown): Record<string, boolean> {
  if (!perms || typeof perms !== 'object') return {};
  const out: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(perms as Record<string, unknown>)) {
    if (typeof v !== 'boolean') continue;
    // Never auto-copy dangerous super-admin flags via shared templates
    if (k === 'administrator' || k === 'manage_webhooks') continue;
    out[k] = v;
  }
  return out;
}

export function isValidTemplateStructure(s: unknown): s is ServerTemplateStructure {
  if (!s || typeof s !== 'object') return false;
  const obj = s as Partial<ServerTemplateStructure>;
  return (
    Array.isArray(obj.categories) &&
    Array.isArray(obj.channels) &&
    Array.isArray(obj.roles)
  );
}

export function registerServerTemplateRoutes(
  router: express.Router,
  deps: {
    authMiddleware: (req: Request, res: Response, next: NextFunction) => void | Promise<void>;
    resolveSupabaseAdmin: () => SupabaseClient | null;
    resolveCallerProfile: (req: any, supabase: SupabaseClient) => Promise<{ id: string } | null>;
    getGroupContext: (supabase: SupabaseClient, groupId: string, userId: string) => Promise<any>;
    recordAudit: (supabase: SupabaseClient, entry: any) => Promise<void>;
  }
) {
  // List templates created by the authenticated user
  router.get('/templates/mine', deps.authMiddleware, async (req: any, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await deps.resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { data, error } = await supabase
      .from('server_templates')
      .select('id, short_code, name, description, category, uses_count, is_active, created_at, updated_at, structure')
      .eq('creator_id', caller.id)
      .eq('is_active', true)
      .order('created_at', { ascending: false })
      .limit(30);

    if (error) {
      if (isMissingTemplateTable(error)) {
        res.status(503).json({
          error: 'Database Migration 050 is required for Server Templates. Run supabase/migrations/050_server_templates_and_community_setup.sql in Supabase SQL Editor.',
          migrationRequired: true,
          templates: [],
        });
        return;
      }
      res.status(400).json({ error: error.message });
      return;
    }

    const templates = (data ?? []).map((t: any) => ({
      id: t.id,
      short_code: t.short_code,
      name: t.name,
      description: t.description || '',
      category: t.category || 'Custom',
      uses_count: t.uses_count ?? 0,
      shareUrl: buildShareUrl(req, t.short_code),
      created_at: t.created_at,
      counts: {
        categories: Array.isArray(t.structure?.categories) ? t.structure.categories.length : 0,
        channels: Array.isArray(t.structure?.channels) ? t.structure.channels.length : 0,
        roles: Array.isArray(t.structure?.roles) ? t.structure.roles.length : 0,
      },
    }));

    res.json({ templates });
  });

  // Preview a template by short code or URL (public structure only — zero secrets/members)
  router.get('/templates/preview/:code', deps.authMiddleware, async (req: any, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const rawCode = String(req.params.code || '').trim();
    const code = extractTemplateCodeFromInput(rawCode);
    if (!code) {
      res.status(400).json({ error: 'Invalid template code or URL.' });
      return;
    }

    const { data, error } = await supabase
      .from('server_templates')
      .select('id, short_code, name, description, category, structure, uses_count, is_active, created_at')
      .eq('short_code', code)
      .eq('is_active', true)
      .maybeSingle();

    if (error) {
      if (isMissingTemplateTable(error)) {
        res.status(503).json({
          error: 'Database Migration 050 is required for Server Templates. Run supabase/migrations/050_server_templates_and_community_setup.sql in Supabase SQL Editor.',
          migrationRequired: true,
        });
        return;
      }
      res.status(400).json({ error: error.message });
      return;
    }

    if (!data || !isValidTemplateStructure(data.structure)) {
      res.status(404).json({ error: 'Template not found, expired, or unavailable.' });
      return;
    }

    res.json({
      template: {
        id: data.id,
        short_code: data.short_code,
        name: data.name,
        description: data.description || '',
        category: data.category || 'Custom',
        uses_count: data.uses_count ?? 0,
        created_at: data.created_at,
        shareUrl: buildShareUrl(req, data.short_code),
        structure: data.structure,
      },
    });
  });

  // Create a reusable template from an existing server (structure ONLY — never members/messages/secrets)
  router.post('/:groupId/templates', deps.authMiddleware, async (req: any, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await deps.resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId } = req.params;
    const ctx = await deps.getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group) {
      res.status(404).json({ error: 'Server not found.' });
      return;
    }
    if (!ctx.permissions.manage_group_settings && !ctx.permissions.manage_community && !ctx.permissions.administrator && ctx.group.created_by !== caller.id) {
      res.status(403).json({ error: 'Forbidden: only the server owner or admins can create templates.' });
      return;
    }

    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 64) : '';
    const description = typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 500) : '';
    const rawCat = typeof req.body?.category === 'string' ? req.body.category.trim() : 'Custom';
    const category = ALLOWED_TEMPLATE_CATEGORIES.has(rawCat) ? rawCat : 'Custom';

    if (name.length < 2) {
      res.status(400).json({ error: 'Template name must be at least 2 characters.' });
      return;
    }

    const [catRes, chRes, roleRes, ovRes] = await Promise.all([
      supabase
        .from('group_categories')
        .select('id, name, position, is_collapsed_default, is_private, description, permissions')
        .eq('conversation_id', groupId)
        .order('position', { ascending: true }),
      supabase
        .from('group_channels')
        .select('id, category_id, name, slug, description, channel_type, position, is_private, allowed_roles, is_readonly, slowmode_seconds, notify_default')
        .eq('conversation_id', groupId)
        .order('position', { ascending: true }),
      supabase
        .from('group_roles')
        .select('id, name, slug, color, position, is_system, permissions, icon_emoji, display_separately, allow_mention')
        .eq('conversation_id', groupId)
        .order('position', { ascending: true }),
      supabase
        .from('channel_permission_overrides')
        .select('target_type, target_id, subject_type, subject_id, overrides')
        .eq('conversation_id', groupId)
        .eq('subject_type', 'role'),
    ]);

    const rawCategories = catRes.error ? [] : (catRes.data ?? []) as any[];
    const rawChannels = chRes.error ? [] : (chRes.data ?? []) as any[];
    const rawRoles = roleRes.error ? [] : (roleRes.data ?? []) as any[];
    const rawOverrides = ovRes.error ? [] : (ovRes.data ?? []) as any[];

    const roleIdToSlug = new Map<string, string>();
    for (const r of rawRoles) {
      roleIdToSlug.set(String(r.id), String(r.slug));
    }

    const categories: TemplateCategoryItem[] = rawCategories.map((c, idx) => ({
      sourceId: String(c.id),
      name: String(c.name || 'CATEGORY').slice(0, 60),
      position: typeof c.position === 'number' ? c.position : idx,
      is_collapsed_default: Boolean(c.is_collapsed_default),
      is_private: Boolean(c.is_private),
      description: String(c.description || '').slice(0, 240),
      permissions: sanitizeRolePermissionsForTemplate(c.permissions),
    }));

    const channels: TemplateChannelItem[] = rawChannels.map((ch, idx) => {
      const type = ALLOWED_CHANNEL_TYPES.has(String(ch.channel_type))
        ? (String(ch.channel_type) as GroupChannelType)
        : 'text';
      const notify =
        ch.notify_default === 'mentions' || ch.notify_default === 'none'
          ? ch.notify_default
          : 'all';
      return {
        sourceId: String(ch.id),
        categorySourceId: ch.category_id ? String(ch.category_id) : null,
        name: String(ch.name || 'channel').slice(0, 48),
        slug: sanitizeSlug(String(ch.slug || ch.name || 'channel')),
        description: String(ch.description || '').slice(0, 240),
        channel_type: type,
        position: typeof ch.position === 'number' ? ch.position : idx,
        is_private: Boolean(ch.is_private),
        allowed_roles: Array.isArray(ch.allowed_roles)
          ? ch.allowed_roles.filter((r: unknown): r is string => typeof r === 'string').slice(0, 12)
          : ['owner', 'admin', 'moderator', 'staff', 'member'],
        is_readonly: Boolean(ch.is_readonly),
        slowmode_seconds: Math.max(0, Math.min(21600, Number(ch.slowmode_seconds) || 0)),
        notify_default: notify,
      };
    });

    const roles: TemplateRoleItem[] = rawRoles
      .filter((r) => String(r.slug || '').toLowerCase() !== 'owner')
      .map((r, idx) => ({
        sourceId: String(r.id),
        name: String(r.name || 'Role').slice(0, 32),
        slug: sanitizeSlug(String(r.slug || r.name || 'role'), 'role').slice(0, 32),
        color: typeof r.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(r.color) ? r.color : '#FFFFFF',
        position: typeof r.position === 'number' ? r.position : idx + 1,
        is_system: Boolean(r.is_system),
        permissions: sanitizeRolePermissionsForTemplate(r.permissions),
        icon_emoji: typeof r.icon_emoji === 'string' ? r.icon_emoji.slice(0, 8) : null,
        display_separately: Boolean(r.display_separately),
        allow_mention: r.allow_mention !== false,
      }));

    // Only keep role-based permission overrides (never copy member-specific IDs!)
    const overrides: TemplateOverrideItem[] = rawOverrides
      .filter((ov) => ov.target_type === 'category' || ov.target_type === 'channel')
      .map((ov) => {
        const subjectRaw = String(ov.subject_id || '');
        const resolvedSubject = roleIdToSlug.get(subjectRaw) || subjectRaw;
        return {
          target_type: ov.target_type as 'category' | 'channel',
          targetSourceId: String(ov.target_id),
          subject_type: 'role' as const,
          subjectRoleSlugOrSourceId: resolvedSubject,
          overrides: sanitizeOverrideMap(ov.overrides) as Record<string, 'allow' | 'deny' | 'inherit'>,
        };
      })
      .filter((ov) => Object.keys(ov.overrides).length > 0);

    const structure: ServerTemplateStructure = {
      version: 1,
      categories,
      channels,
      roles,
      overrides,
      serverConfig: {
        server_template: ctx.group.server_template ?? null,
        theme_preset: ctx.group.theme_preset ?? 'monochrome',
        default_notifications: ctx.group.default_notifications ?? 'all',
        slowmode_seconds: Number(ctx.group.slowmode_seconds) || 0,
        community_enabled: Boolean(ctx.group.community_enabled),
        security_verification_level: ctx.group.security_verification_level ?? 'low',
      },
    };

    const shortCode = generateShortCode();
    const { data: created, error: insErr } = await supabase
      .from('server_templates')
      .insert({
        short_code: shortCode,
        creator_id: caller.id,
        source_group_id: groupId,
        name,
        description,
        category,
        structure,
        is_active: true,
      })
      .select('id, short_code, name, description, category, uses_count, created_at')
      .single();

    if (insErr) {
      if (isMissingTemplateTable(insErr)) {
        res.status(503).json({
          error: 'Database Migration 050 is required for Server Templates. Run supabase/migrations/050_server_templates_and_community_setup.sql in Supabase SQL Editor.',
          migrationRequired: true,
        });
        return;
      }
      res.status(400).json({ error: insErr.message || 'Unable to save server template.' });
      return;
    }

    await deps.recordAudit(supabase, {
      conversationId: groupId,
      actorId: caller.id,
      action: 'server_template_created',
      targetType: 'template',
      targetId: String(created.id),
      details: {
        name,
        category,
        categoriesCount: categories.length,
        channelsCount: channels.length,
        rolesCount: roles.length,
      },
    });

    res.status(201).json({
      template: {
        ...created,
        shareUrl: buildShareUrl(req, created.short_code),
        counts: {
          categories: categories.length,
          channels: channels.length,
          roles: roles.length,
        },
      },
    });
  });

  // Apply a shared template to a destination server (safe role/category/channel remapping + duplicate handling)
  router.post('/:groupId/templates/apply', deps.authMiddleware, async (req: any, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await deps.resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }

    const { groupId } = req.params;
    const ctx = await deps.getGroupContext(supabase, groupId, caller.id);
    if (!ctx.group) {
      res.status(404).json({ error: 'Destination server not found.' });
      return;
    }
    if (
      ctx.group.created_by !== caller.id &&
      ctx.member?.role !== 'owner' &&
      !ctx.permissions.administrator
    ) {
      res.status(403).json({ error: 'Forbidden: only the destination server owner or administrator can load a template.' });
      return;
    }

    const code = extractTemplateCodeFromInput(String(req.body?.templateUrlOrCode || req.body?.shortCode || ''));
    if (!code) {
      res.status(400).json({ error: 'Please provide a valid Server Template URL or code.' });
      return;
    }

    const tplRes = await supabase
      .from('server_templates')
      .select('id, short_code, name, structure, uses_count, is_active')
      .eq('short_code', code)
      .eq('is_active', true)
      .maybeSingle();

    if (tplRes.error) {
      if (isMissingTemplateTable(tplRes.error)) {
        res.status(503).json({
          error: 'Database Migration 050 is required for Server Templates. Run supabase/migrations/050_server_templates_and_community_setup.sql in Supabase SQL Editor.',
          migrationRequired: true,
        });
        return;
      }
      res.status(400).json({ error: tplRes.error.message });
      return;
    }

    const tpl = tplRes.data as any;
    if (!tpl || !isValidTemplateStructure(tpl.structure)) {
      res.status(404).json({ error: 'Template not found, expired, or invalid.' });
      return;
    }

    const structure = tpl.structure as ServerTemplateStructure;
    const createdRoleIds: string[] = [];
    const createdCategoryIds: string[] = [];
    const createdChannelIds: string[] = [];

    try {
      // 1. Load existing destination roles, categories, channels to prevent collisions
      const [existingRolesRes, existingCatsRes, existingChsRes] = await Promise.all([
        supabase.from('group_roles').select('id, slug').eq('conversation_id', groupId),
        supabase.from('group_categories').select('id, name, position').eq('conversation_id', groupId),
        supabase.from('group_channels').select('id, slug, position').eq('conversation_id', groupId),
      ]);

      const roleSlugToDestId = new Map<string, string>();
      const existingRoleSlugs = new Set<string>();
      for (const r of existingRolesRes.data ?? []) {
        const slug = String((r as any).slug || '').toLowerCase();
        if (slug) {
          existingRoleSlugs.add(slug);
          roleSlugToDestId.set(slug, String((r as any).id));
        }
      }

      // 2. Recreate roles safely (never overwrite owner, never grant administrator/manage_webhooks)
      const sourceRoleSlugToDestRoleId = new Map<string, string>();
      for (const role of structure.roles.slice(0, 40)) {
        const baseSlug = sanitizeSlug(role.slug || role.name, 'role').slice(0, 32);
        if (baseSlug === 'owner') continue;
        if (existingRoleSlugs.has(baseSlug)) {
          sourceRoleSlugToDestRoleId.set(baseSlug, roleSlugToDestId.get(baseSlug)!);
          continue;
        }
        const safePerms = sanitizeRolePermissionsForTemplate(role.permissions);
        const insRole = await supabase
          .from('group_roles')
          .insert({
            conversation_id: groupId,
            name: String(role.name || 'Role').slice(0, 32),
            slug: baseSlug,
            color: /^#[0-9A-Fa-f]{6}$/.test(role.color) ? role.color : '#FFFFFF',
            position: typeof role.position === 'number' ? role.position : 10,
            is_system: false,
            permissions: safePerms,
          })
          .select('id, slug')
          .single();

        if (!insRole.error && insRole.data) {
          const destId = String((insRole.data as any).id);
          createdRoleIds.push(destId);
          existingRoleSlugs.add(baseSlug);
          roleSlugToDestId.set(baseSlug, destId);
          sourceRoleSlugToDestRoleId.set(baseSlug, destId);
        }
      }

      // 3. Recreate categories in order (reusing existing categories with matching names)
      const catSourceToDestId = new Map<string, string>();
      const existingCatByName = new Map<string, string>();
      let nextCatPos = 0;
      for (const c of existingCatsRes.data ?? []) {
        existingCatByName.set(String((c as any).name || '').trim().toUpperCase(), String((c as any).id));
        nextCatPos = Math.max(nextCatPos, (Number((c as any).position) || 0) + 1);
      }

      for (const cat of structure.categories.slice(0, 30)) {
        const cleanName = String(cat.name || 'CATEGORY').trim().slice(0, 60);
        const key = cleanName.toUpperCase();
        if (existingCatByName.has(key)) {
          catSourceToDestId.set(cat.sourceId, existingCatByName.get(key)!);
          continue;
        }
        const insCat = await supabase
          .from('group_categories')
          .insert({
            conversation_id: groupId,
            name: cleanName,
            position: nextCatPos++,
            is_collapsed_default: Boolean(cat.is_collapsed_default),
            is_private: Boolean(cat.is_private),
            description: String(cat.description || '').slice(0, 240),
            permissions: sanitizeRolePermissionsForTemplate(cat.permissions),
          })
          .select('id')
          .single();

        if (!insCat.error && insCat.data) {
          const destId = String((insCat.data as any).id);
          createdCategoryIds.push(destId);
          existingCatByName.set(key, destId);
          catSourceToDestId.set(cat.sourceId, destId);
        }
      }

      // 4. Recreate channels in order with safe duplicate-slug handling
      const chSourceToDestId = new Map<string, string>();
      const existingChSlugs = new Set<string>();
      let nextChPos = 0;
      for (const ch of existingChsRes.data ?? []) {
        existingChSlugs.add(String((ch as any).slug || '').toLowerCase());
        nextChPos = Math.max(nextChPos, (Number((ch as any).position) || 0) + 1);
      }

      for (const ch of structure.channels.slice(0, 60)) {
        const baseSlug = sanitizeSlug(ch.slug || ch.name, 'channel');
        const uniqueSlug = makeUniqueSlug(baseSlug, existingChSlugs);
        const destCatId = ch.categorySourceId ? catSourceToDestId.get(ch.categorySourceId) ?? null : null;
        const safeType = ALLOWED_CHANNEL_TYPES.has(ch.channel_type) ? ch.channel_type : 'text';

        let insCh = await supabase
          .from('group_channels')
          .insert({
            conversation_id: groupId,
            category_id: destCatId,
            name: String(ch.name || uniqueSlug).slice(0, 48),
            slug: uniqueSlug,
            description: String(ch.description || '').slice(0, 240),
            channel_type: safeType,
            position: nextChPos++,
            is_private: Boolean(ch.is_private),
            allowed_roles: Array.isArray(ch.allowed_roles) && ch.allowed_roles.length > 0
              ? ch.allowed_roles
              : ['owner', 'admin', 'moderator', 'staff', 'member'],
            is_readonly: Boolean(ch.is_readonly),
            slowmode_seconds: Math.max(0, Math.min(21600, Number(ch.slowmode_seconds) || 0)),
            notify_default: ch.notify_default === 'mentions' || ch.notify_default === 'none' ? ch.notify_default : 'all',
            creator_id: caller.id,
          })
          .select('id')
          .single();

        if (insCh.error && /channel_type/i.test(String(insCh.error.message || ''))) {
          insCh = await supabase
            .from('group_channels')
            .insert({
              conversation_id: groupId,
              category_id: destCatId,
              name: String(ch.name || uniqueSlug).slice(0, 48),
              slug: uniqueSlug,
              description: String(ch.description || '').slice(0, 240),
              channel_type: safeType === 'memes' ? 'media' : 'text',
              position: nextChPos - 1,
              is_private: Boolean(ch.is_private),
              allowed_roles: ['owner', 'admin', 'moderator', 'staff', 'member'],
              is_readonly: Boolean(ch.is_readonly),
            })
            .select('id')
            .single();
        }

        if (!insCh.error && insCh.data) {
          const destId = String((insCh.data as any).id);
          createdChannelIds.push(destId);
          chSourceToDestId.set(ch.sourceId, destId);
        }
      }

      // 5. Remap role-based channel permission overrides to new destination IDs
      let overridesApplied = 0;
      for (const ov of (structure.overrides ?? []).slice(0, 120)) {
        const destTargetId =
          ov.target_type === 'category'
            ? catSourceToDestId.get(ov.targetSourceId)
            : chSourceToDestId.get(ov.targetSourceId);
        if (!destTargetId) continue;

        const key = String(ov.subjectRoleSlugOrSourceId || '').toLowerCase();
        const destRoleId = sourceRoleSlugToDestRoleId.get(key) || roleSlugToDestId.get(key);
        const subjectId = destRoleId || (['admin', 'moderator', 'staff', 'member'].includes(key) ? key : null);
        if (!subjectId) continue;

        const safeOverrides = sanitizeOverrideMap(ov.overrides);
        if (Object.keys(safeOverrides).length === 0) continue;

        const ovRes = await supabase
          .from('channel_permission_overrides')
          .upsert(
            {
              conversation_id: groupId,
              target_type: ov.target_type,
              target_id: destTargetId,
              subject_type: 'role',
              subject_id: subjectId,
              overrides: safeOverrides,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'conversation_id,target_type,target_id,subject_type,subject_id' }
          );
        if (!ovRes.error) overridesApplied += 1;
      }

      // 6. Apply safe server config preset (without overwriting name, icon, members, or owner!)
      if (structure.serverConfig?.theme_preset) {
        await supabase
          .from('conversations')
          .update({
            server_template: tpl.short_code,
            theme_preset: structure.serverConfig.theme_preset,
            updated_at: new Date().toISOString(),
          })
          .eq('id', groupId);
      }

      // Increment template uses counter
      await supabase
        .from('server_templates')
        .update({ uses_count: (Number(tpl.uses_count) || 0) + 1, updated_at: new Date().toISOString() })
        .eq('id', tpl.id);

      await deps.recordAudit(supabase, {
        conversationId: groupId,
        actorId: caller.id,
        action: 'server_template_applied',
        targetType: 'template',
        targetId: String(tpl.id),
        details: {
          templateName: tpl.name,
          rolesCreated: createdRoleIds.length,
          categoriesCreated: createdCategoryIds.length,
          channelsCreated: createdChannelIds.length,
          overridesApplied,
        },
      });

      res.json({
        ok: true,
        applied: {
          templateId: tpl.id,
          templateName: tpl.name,
          rolesCreated: createdRoleIds.length,
          categoriesCreated: createdCategoryIds.length,
          channelsCreated: createdChannelIds.length,
          overridesApplied,
        },
      });
    } catch (err) {
      // Best-effort rollback of newly created records so the destination server stays clean
      if (createdChannelIds.length > 0) {
        await supabase.from('group_channels').delete().in('id', createdChannelIds).eq('conversation_id', groupId);
      }
      if (createdCategoryIds.length > 0) {
        await supabase.from('group_categories').delete().in('id', createdCategoryIds).eq('conversation_id', groupId);
      }
      if (createdRoleIds.length > 0) {
        await supabase.from('group_roles').delete().in('id', createdRoleIds).eq('conversation_id', groupId);
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to apply server template. Changes were rolled back.',
      });
    }
  });

  // Creator-only template deletion
  router.delete('/templates/:templateId', deps.authMiddleware, async (req: any, res: Response) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const caller = await deps.resolveCallerProfile(req, supabase);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated profile not found.' });
      return;
    }
    const { templateId } = req.params;
    const { data, error } = await supabase
      .from('server_templates')
      .delete()
      .eq('id', templateId)
      .eq('creator_id', caller.id)
      .select('id')
      .maybeSingle();

    if (error) {
      res.status(isMissingTemplateTable(error) ? 503 : 400).json({ error: error.message });
      return;
    }
    if (!data) {
      res.status(404).json({ error: 'Template not found or you are not its creator.' });
      return;
    }
    res.json({ deleted: true, id: data.id });
  });
}
