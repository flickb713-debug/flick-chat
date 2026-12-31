import express, { type NextFunction, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getTierEntitlements } from '../src/lib/shardsConfig.ts';
import {
  resolveProfileByFirebaseUid,
  resolveUserEffectiveShardsTier,
  type ShardsAuthenticatedRequest,
} from './shardsRouter.ts';
import { resolveChatMediaAssetUrlsBatch } from './mediaUrlHelper.ts';
import { sanitizeServerTagSizeConfig } from '../src/lib/displayTags.ts';

function isMissingRelation(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as { code?: unknown; message?: unknown };
  const code = typeof obj.code === 'string' ? obj.code : '';
  const msg = typeof obj.message === 'string' ? obj.message.toLowerCase() : '';
  return (
    code === '42P01' ||
    code === '42703' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

function isSafeUuid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.trim())
  );
}

function isSafeVideoUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('storage://chat-media/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
    return null;
  } catch {
    return null;
  }
}

export function createAppInfoRouter() {
  const router = express.Router();

  router.get('/info', (_req: Request, res: Response) => {
    const versionCodeRaw = process.env.ANDROID_VERSION_CODE || process.env.VITE_VERSION_CODE || '';
    const parsedCode = Number.parseInt(versionCodeRaw, 10);
    res.json({
      appName: 'FLICK CHAT',
      packageName: 'com.flickchat.app',
      versionName: process.env.ANDROID_VERSION_NAME || process.env.VITE_APP_VERSION || '1.0.2',
      versionCode: Number.isFinite(parsedCode) && parsedCode > 0 ? parsedCode : null,
      buildTimestamp: process.env.BUILD_TIMESTAMP || process.env.VITE_BUILD_TIMESTAMP || null,
      buildNumber: process.env.BUILD_NUMBER || process.env.VITE_BUILD_NUMBER || null,
      buildId: process.env.BUILD_ID || process.env.VITE_BUILD_ID || null,
      gitCommitSha: process.env.GIT_COMMIT_SHA || process.env.VITE_GIT_COMMIT_SHA || null,
      launchDateIso: process.env.VITE_APP_LAUNCH_DATE || process.env.APP_LAUNCH_DATE || null,
      releaseNotes: process.env.VITE_RELEASE_NOTES || process.env.APP_RELEASE_NOTES || null,
    });
  });

  return router;
}

export function createContentAndBadgesRouter(deps: {
  authMiddleware: (req: Request, res: Response, next: NextFunction) => void | Promise<void>;
  resolveSupabaseAdmin: () => SupabaseClient | null;
}) {
  const router = express.Router();
  router.use(['/me', '/shayari', '/shorts', '/expressions'], deps.authMiddleware);

  // ── TAG CELEBRATION POPUP (ONE-TIME, BACKEND PERSISTED) ──────────────────
  router.get('/me/pending-tag-celebration', async (req: ShardsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const profile = await resolveProfileByFirebaseUid(supabase, req.firebaseUser!.uid);
    if (!profile) {
      res.json({ event: null });
      return;
    }
    const { data, error } = await supabase
      .from('tag_assignment_events')
      .select('*')
      .eq('user_id', profile.id)
      .is('popup_dismissed_at', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      if (isMissingRelation(error)) {
        res.json({ event: null, migrationRequired: true });
        return;
      }
      res.status(400).json({ error: error.message });
      return;
    }
    res.json({ event: data ?? null });
  });

  router.post('/me/tag-celebrations/:id/dismiss', async (req: ShardsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const eventId = String(req.params.id || '').trim();
    if (!isSafeUuid(eventId)) {
      res.status(400).json({ error: 'Valid event UUID required.' });
      return;
    }
    const profile = await resolveProfileByFirebaseUid(supabase, req.firebaseUser!.uid);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }
    const { error } = await supabase
      .from('tag_assignment_events')
      .update({ popup_dismissed_at: new Date().toISOString() })
      .eq('id', eventId)
      .eq('user_id', profile.id);

    if (error && !isMissingRelation(error)) {
      res.status(400).json({ error: error.message });
      return;
    }
    res.json({ ok: true });
  });

  // ── OFFICIAL BADGES & SERVER BADGES (USER READ + EQUIP ONLY OWNED) ───────
  router.get('/me/badges', async (req: ShardsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const profile = await resolveProfileByFirebaseUid(supabase, req.firebaseUser!.uid);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }

    const [officialRes, serverBadgeRes, memberRes, profResInitial] = await Promise.all([
      supabase
        .from('user_official_badges')
        .select('id, badge_id, assigned_at, official_badges(*)')
        .eq('user_id', profile.id)
        .order('assigned_at', { ascending: false }),
      supabase
        .from('user_server_badges')
        .select('badge_id, awarded_at, conversation_id, server_badges(*), conversations(name)')
        .eq('user_id', profile.id)
        .order('awarded_at', { ascending: false }),
      supabase
        .from('conversation_members')
        .select('conversation_id')
        .eq('user_id', profile.id),
      supabase
        .from('profiles')
        .select(
          'id, equipped_official_badge_id, equipped_server_badge_id, equipped_official_badge_ref, show_assigned_official_tag, display_tag_type, display_tag_label, display_tag_bg, display_tag_color, display_tag_icon, display_tag_show_icon, updated_at'
        )
        .eq('id', profile.id)
        .maybeSingle(),
    ]);

    let profRes = profResInitial as any;
    if (
      profRes.error &&
      /equipped_official_badge_ref|show_assigned_official_tag|schema cache/i.test(
        String(profRes.error.message || '')
      )
    ) {
      profRes = await supabase
        .from('profiles')
        .select(
          'id, equipped_official_badge_id, equipped_server_badge_id, display_tag_type, display_tag_label, display_tag_bg, display_tag_color, display_tag_icon, display_tag_show_icon, updated_at'
        )
        .eq('id', profile.id)
        .maybeSingle();
    }

    const warnings: string[] = [];
    let migrationRequired = false;

    // 1. Resolve ALL owner-assigned Official Badges (never lose assignments to join cache issues)
    let officialBadges: any[] = [];
    if (officialRes.error) {
      if (isMissingRelation(officialRes.error)) {
        migrationRequired = true;
        warnings.push('Apply Migration 047 in Supabase SQL Editor to enable Official Badges.');
      } else {
        warnings.push(officialRes.error.message);
      }
    } else {
      const rawRows = (officialRes.data ?? []) as any[];
      const missingBadgeIds = rawRows
        .filter((row) => !row.official_badges && row.badge_id)
        .map((row) => String(row.badge_id));

      const fallbackMap = new Map<string, any>();
      if (missingBadgeIds.length > 0) {
        const fbRes = await supabase
          .from('official_badges')
          .select('*')
          .in('id', Array.from(new Set(missingBadgeIds)));
        if (!fbRes.error && Array.isArray(fbRes.data)) {
          for (const b of fbRes.data as any[]) {
            fallbackMap.set(String(b.id), b);
          }
        }
      }

      const seenOfficial = new Set<string>();
      officialBadges = rawRows
        .map((row) => {
          const badge = row.official_badges ?? fallbackMap.get(String(row.badge_id));
          if (!badge || !badge.id || seenOfficial.has(String(badge.id))) return null;
          seenOfficial.add(String(badge.id));
          return { ...badge, source: 'official_badge', assigned_at: row.assigned_at };
        })
        .filter(Boolean);
    }

    // 1b. Surface Owner-assigned profile display tag (e.g. VIP) inside Official Badges
    //     without overwriting or replacing any user_official_badges rows.
    const profData = (profRes.data ?? null) as any;
    const rawDisplayTagType =
      typeof profData?.display_tag_type === 'string' ? profData.display_tag_type.trim() : '';
    let syntheticDisplayTagId: string | null = null;
    if (rawDisplayTagType && rawDisplayTagType !== 'none') {
      syntheticDisplayTagId = `profile_display_tag:${profile.id}`;
      const displayTagLabel =
        (typeof profData?.display_tag_label === 'string' && profData.display_tag_label.trim()) ||
        rawDisplayTagType.replace(/_/g, ' ').replace(/\b\w/g, (c: string) => c.toUpperCase());
      const alreadyHasEquivalent = officialBadges.some(
        (b) =>
          String(b?.id || '') === syntheticDisplayTagId ||
          String(b?.slug || '').toLowerCase() === rawDisplayTagType.toLowerCase()
      );
      if (!alreadyHasEquivalent) {
        officialBadges.unshift({
          id: syntheticDisplayTagId,
          slug: rawDisplayTagType,
          name: displayTagLabel,
          description: 'Assigned to your account via Owner Panel',
          icon_key: profData?.display_tag_icon || 'gem',
          bg_color: profData?.display_tag_bg || '#EAB308',
          text_color: profData?.display_tag_color || '#0B0B0B',
          is_active: true,
          source: 'display_tag',
          assigned_at: profData?.updated_at || undefined,
        });
      }
    }

    // 2. Build unified Server Badges from real Group Settings server tags + any user_server_badges
    const serverBadges: any[] = [];
    const seenServerBadgeIds = new Set<string>();

    const convIds = Array.from(
      new Set(
        ((memberRes.data ?? []) as Array<{ conversation_id?: string | null }>)
          .map((m) => String(m.conversation_id || '').trim())
          .filter(Boolean)
      )
    );

    if (convIds.length > 0) {
      let convRes = await supabase
        .from('conversations')
        .select(
          'id, name, server_tag, server_tag_icon_key, server_tag_icon_url, server_tag_bg_color, server_tag_text_color, server_tag_size_config, updated_at'
        )
        .in('id', convIds)
        .eq('type', 'group')
        .not('server_tag', 'is', null);

      if (
        convRes.error &&
        /server_tag_size_config|schema cache/i.test(
          String(convRes.error.message || '')
        )
      ) {
        convRes = (await supabase
          .from('conversations')
          .select(
            'id, name, server_tag, server_tag_icon_key, server_tag_icon_url, server_tag_bg_color, server_tag_text_color, updated_at'
          )
          .in('id', convIds)
          .eq('type', 'group')
          .not('server_tag', 'is', null)) as any;
      }

      if (
        convRes.error &&
        /server_tag_bg_color|server_tag_text_color|schema cache/i.test(
          String(convRes.error.message || '')
        )
      ) {
        convRes = (await supabase
          .from('conversations')
          .select('id, name, server_tag, server_tag_icon_key, server_tag_icon_url, updated_at')
          .in('id', convIds)
          .eq('type', 'group')
          .not('server_tag', 'is', null)) as any;
      }

      if (convRes.error && /server_tag_icon_key|server_tag_icon_url|schema cache/i.test(String(convRes.error.message || ''))) {
        convRes = await supabase
          .from('conversations')
          .select('id, name, server_tag, updated_at')
          .in('id', convIds)
          .eq('type', 'group')
          .not('server_tag', 'is', null) as any;
      }

      if (!convRes.error && Array.isArray(convRes.data)) {
        const iconMap = await resolveChatMediaAssetUrlsBatch(
          supabase,
          (convRes.data as any[]).map((c) => c.server_tag_icon_url)
        );
        for (const c of convRes.data as any[]) {
          const tagText = String(c.server_tag || '').trim();
          if (!tagText) continue;
          const id = String(c.id);
          seenServerBadgeIds.add(id);
          const rawIconUrl = typeof c.server_tag_icon_url === 'string' ? c.server_tag_icon_url.trim() : '';
          const resolvedIconUrl = rawIconUrl ? iconMap.get(rawIconUrl) || rawIconUrl : null;
          serverBadges.push({
            id,
            conversation_id: id,
            server_name: c.name || 'Server',
            name: tagText,
            description: `${c.name || 'Server'} tag`,
            icon_key: c.server_tag_icon_key ?? '',
            bg_color: c.server_tag_bg_color || '#16161A',
            text_color: c.server_tag_text_color || '#FFFFFF',
            awarded_at: c.updated_at || undefined,
            source: 'server_tag',
            server_tag: tagText,
            server_tag_icon_key: c.server_tag_icon_key ?? null,
            server_tag_icon_url: resolvedIconUrl,
            server_tag_bg_color: c.server_tag_bg_color ?? null,
            server_tag_text_color: c.server_tag_text_color ?? null,
            server_tag_size_config: sanitizeServerTagSizeConfig(c.server_tag_size_config),
          });
        }
      }
    }

    if (!serverBadgeRes.error && Array.isArray(serverBadgeRes.data)) {
      for (const row of serverBadgeRes.data as any[]) {
        if (!row.server_badges || !row.server_badges.id) continue;
        const id = String(row.server_badges.id);
        if (seenServerBadgeIds.has(id)) continue;
        seenServerBadgeIds.add(id);
        serverBadges.push({
          ...row.server_badges,
          awarded_at: row.awarded_at,
          server_name: row.conversations?.name || undefined,
          source: 'server_badge',
        });
      }
    }

    const equippedRef =
      typeof profData?.equipped_official_badge_ref === 'string' &&
      profData.equipped_official_badge_ref.trim()
        ? profData.equipped_official_badge_ref.trim()
        : null;
    const equippedOfficialBadgeId =
      equippedRef ||
      profData?.equipped_official_badge_id ||
      (syntheticDisplayTagId && profData?.show_assigned_official_tag !== false
        ? syntheticDisplayTagId
        : null);

    res.json({
      officialBadges,
      serverBadges,
      equippedOfficialBadgeId,
      equippedServerBadgeId: profData?.equipped_server_badge_id ?? null,
      showAssignedOfficialTag: profData?.show_assigned_official_tag !== false,
      migrationRequired: migrationRequired || undefined,
      warning: warnings.length > 0 ? warnings.join(' ') : undefined,
    });
  });

  router.patch('/me/badges/equip', async (req: ShardsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const profile = await resolveProfileByFirebaseUid(supabase, req.firebaseUser!.uid);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }
    const kind = req.body?.kind === 'official' || req.body?.kind === 'server' ? req.body.kind : null;
    if (!kind) {
      res.status(400).json({ error: 'Badge kind must be official or server.' });
      return;
    }
    const rawId = req.body?.badgeId;
    const badgeId = rawId === null || rawId === '' ? null : String(rawId || '').trim();
    const displayTagPrefix = 'profile_display_tag:';
    const isDisplayTagSelection =
      kind === 'official' && Boolean(badgeId && badgeId.startsWith(displayTagPrefix));

    if (badgeId !== null && !isDisplayTagSelection && !isSafeUuid(badgeId)) {
      res.status(400).json({ error: 'Valid badge UUID or null required.' });
      return;
    }

    if (badgeId) {
      if (kind === 'official') {
        if (isDisplayTagSelection) {
          const targetProfileId = badgeId.slice(displayTagPrefix.length);
          if (targetProfileId !== profile.id) {
            res.status(403).json({
              error: 'Forbidden: you can only select Official Badges assigned to your account.',
            });
            return;
          }
          const profCheck = await supabase
            .from('profiles')
            .select('display_tag_type')
            .eq('id', profile.id)
            .maybeSingle();
          const dt = String((profCheck.data as any)?.display_tag_type || '').trim();
          if (!dt || dt === 'none') {
            res.status(403).json({
              error: 'No assigned official display tag is active on your account.',
            });
            return;
          }
        } else {
          const ownership = await supabase
            .from('user_official_badges')
            .select('id')
            .eq('user_id', profile.id)
            .eq('badge_id', badgeId)
            .maybeSingle();
          if (ownership.error) {
            res.status(isMissingRelation(ownership.error) ? 503 : 400).json({
              error: isMissingRelation(ownership.error)
                ? 'Apply Migration 047 in Supabase SQL Editor to enable Official Badges.'
                : ownership.error.message,
            });
            return;
          }
          if (!ownership.data) {
            res.status(403).json({ error: 'Forbidden: you can only select Official Badges assigned to your account.' });
            return;
          }
        }
      } else {
        // Check EITHER membership in a server with a configured server_tag OR a user_server_badges row
        let authorized = false;
        const memberCheck = await supabase
          .from('conversation_members')
          .select('conversation_id')
          .eq('user_id', profile.id)
          .eq('conversation_id', badgeId)
          .maybeSingle();
        if (memberCheck.data) {
          const convCheck = await supabase
            .from('conversations')
            .select('id, server_tag')
            .eq('id', badgeId)
            .maybeSingle();
          if (convCheck.data && String((convCheck.data as any).server_tag || '').trim()) {
            authorized = true;
          }
        }
        if (!authorized) {
          const badgeCheck = await supabase
            .from('user_server_badges')
            .select('id')
            .eq('user_id', profile.id)
            .eq('badge_id', badgeId)
            .maybeSingle();
          if (!badgeCheck.error && badgeCheck.data) {
            authorized = true;
          }
        }
        if (!authorized) {
          res.status(403).json({ error: 'Forbidden: you are not authorized to use this server badge.' });
          return;
        }
      }
    }

    const nowIso = new Date().toISOString();
    let updatePayload: Record<string, unknown>;
    if (kind === 'official') {
      updatePayload = isDisplayTagSelection
        ? {
            equipped_official_badge_id: null,
            equipped_official_badge_ref: badgeId,
            show_assigned_official_tag: true,
            updated_at: nowIso,
          }
        : badgeId
        ? {
            equipped_official_badge_id: badgeId,
            equipped_official_badge_ref: badgeId,
            show_assigned_official_tag: false,
            updated_at: nowIso,
          }
        : {
            equipped_official_badge_id: null,
            equipped_official_badge_ref: null,
            show_assigned_official_tag: false,
            updated_at: nowIso,
          };
    } else {
      updatePayload = {
        equipped_server_badge_id: badgeId,
        updated_at: nowIso,
      };
    }

    let updateRes = await supabase
      .from('profiles')
      .update(updatePayload)
      .eq('id', profile.id);

    if (
      updateRes.error &&
      kind === 'official' &&
      /equipped_official_badge_ref|show_assigned_official_tag|schema cache/i.test(
        String(updateRes.error.message || '')
      )
    ) {
      if (isDisplayTagSelection) {
        // Migration 049 not yet applied; display tag is already stored on profiles.display_tag_*
        res.status(503).json({
          error:
            'Database Migration 049 is required to persist Official Display Tag selection. Run supabase/migrations/049_server_tag_colors_and_perf_indexes.sql in Supabase SQL Editor.',
          migrationRequired: true,
        });
        return;
      }
      updateRes = await supabase
        .from('profiles')
        .update({ equipped_official_badge_id: badgeId, updated_at: nowIso })
        .eq('id', profile.id);
    }

    if (updateRes.error) {
      res.status(isMissingRelation(updateRes.error) ? 503 : 400).json({ error: updateRes.error.message });
      return;
    }
    res.json({ ok: true, kind, equippedBadgeId: badgeId });
  });

  // ── SHAYARI SYSTEM (STRICTLY SEPARATE FROM CHAT & SHORTS) ────────────────
  router.get('/shayari', async (req: ShardsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const profile = await resolveProfileByFirebaseUid(supabase, req.firebaseUser!.uid);
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';

    let query = supabase
      .from('shayari_posts')
      .select('*, author:profiles!author_id(id, username, display_name, avatar_url, is_staff, display_tag_type, display_tag_label, display_tag_bg, display_tag_color, display_tag_icon, display_tag_show_icon)')
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .limit(50);

    if (category && category !== 'All') {
      query = query.eq('category', category);
    }

    const { data, error } = await query;
    if (error) {
      if (isMissingRelation(error)) {
        res.json({ posts: [], migrationRequired: true });
        return;
      }
      res.status(400).json({ error: error.message });
      return;
    }

    let likedSet = new Set<string>();
    if (profile && Array.isArray(data) && data.length > 0) {
      const ids = data.map((p: any) => p.id);
      const { data: likes } = await supabase
        .from('shayari_likes')
        .select('shayari_id')
        .eq('user_id', profile.id)
        .in('shayari_id', ids);
      likedSet = new Set((likes ?? []).map((l: any) => String(l.shayari_id)));
    }

    res.json({
      posts: (data ?? []).map((p: any) => ({ ...p, liked_by_me: likedSet.has(String(p.id)) })),
    });
  });

  router.post('/shayari', async (req: ShardsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const profile = await resolveProfileByFirebaseUid(supabase, req.firebaseUser!.uid);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }
    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 100) : null;
    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    const category = typeof req.body?.category === 'string' ? req.body.category.trim().slice(0, 32) : 'General';
    const language = typeof req.body?.language === 'string' ? req.body.language.trim().slice(0, 32) : 'English';
    if (content.length < 3 || content.length > 2000) {
      res.status(400).json({ error: 'Shayari must be between 3 and 2000 characters.' });
      return;
    }

    const { data, error } = await supabase
      .from('shayari_posts')
      .insert({
        author_id: profile.id,
        title: title || null,
        content,
        category: category || 'General',
        language: language || 'English',
      })
      .select('*, author:profiles!author_id(id, username, display_name, avatar_url, is_staff, display_tag_type, display_tag_label, display_tag_bg, display_tag_color, display_tag_icon, display_tag_show_icon)')
      .single();

    if (error) {
      res.status(isMissingRelation(error) ? 503 : 400).json({
        error: isMissingRelation(error)
          ? 'Apply Migration 047 in Supabase SQL Editor to enable Shayari.'
          : error.message,
      });
      return;
    }
    res.status(201).json({ post: { ...data, liked_by_me: false } });
  });

  router.patch('/shayari/:id', async (req: ShardsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const postId = String(req.params.id || '').trim();
    if (!isSafeUuid(postId)) {
      res.status(400).json({ error: 'Valid Shayari UUID required.' });
      return;
    }
    const profile = await resolveProfileByFirebaseUid(supabase, req.firebaseUser!.uid);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }
    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 100) : null;
    if (content.length < 3 || content.length > 2000) {
      res.status(400).json({ error: 'Shayari must be between 3 and 2000 characters.' });
      return;
    }
    const { data, error } = await supabase
      .from('shayari_posts')
      .update({ content, title: title || null, updated_at: new Date().toISOString() })
      .eq('id', postId)
      .eq('author_id', profile.id)
      .select('*')
      .maybeSingle();

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    if (!data) {
      res.status(404).json({ error: 'Shayari not found or you are not the author.' });
      return;
    }
    res.json({ post: data });
  });

  router.delete('/shayari/:id', async (req: ShardsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const postId = String(req.params.id || '').trim();
    if (!isSafeUuid(postId)) {
      res.status(400).json({ error: 'Valid Shayari UUID required.' });
      return;
    }
    const profile = await resolveProfileByFirebaseUid(supabase, req.firebaseUser!.uid);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }
    const { error } = await supabase
      .from('shayari_posts')
      .update({ is_deleted: true, updated_at: new Date().toISOString() })
      .eq('id', postId)
      .eq('author_id', profile.id);
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    res.json({ deleted: true });
  });

  router.post('/shayari/:id/like', async (req: ShardsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const postId = String(req.params.id || '').trim();
    if (!isSafeUuid(postId)) {
      res.status(400).json({ error: 'Valid Shayari UUID required.' });
      return;
    }
    const profile = await resolveProfileByFirebaseUid(supabase, req.firebaseUser!.uid);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }

    const existing = await supabase
      .from('shayari_likes')
      .select('shayari_id')
      .eq('shayari_id', postId)
      .eq('user_id', profile.id)
      .maybeSingle();

    let liked = false;
    if (existing.data) {
      await supabase.from('shayari_likes').delete().eq('shayari_id', postId).eq('user_id', profile.id);
      liked = false;
    } else {
      await supabase.from('shayari_likes').insert({ shayari_id: postId, user_id: profile.id });
      liked = true;
    }

    const { count } = await supabase
      .from('shayari_likes')
      .select('shayari_id', { count: 'exact', head: true })
      .eq('shayari_id', postId);
    const likesCount = count ?? 0;
    await supabase.from('shayari_posts').update({ likes_count: likesCount }).eq('id', postId);
    res.json({ liked, likes_count: likesCount });
  });

  router.get('/shayari/:id/comments', async (req: ShardsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const postId = String(req.params.id || '').trim();
    if (!isSafeUuid(postId)) {
      res.status(400).json({ error: 'Valid Shayari UUID required.' });
      return;
    }
    const { data, error } = await supabase
      .from('shayari_comments')
      .select('*, author:profiles!author_id(id, username, display_name, avatar_url)')
      .eq('shayari_id', postId)
      .eq('is_deleted', false)
      .order('created_at', { ascending: true })
      .limit(100);
    if (error) {
      res.status(isMissingRelation(error) ? 503 : 400).json({ error: error.message });
      return;
    }
    res.json({ comments: data ?? [] });
  });

  router.post('/shayari/:id/comments', async (req: ShardsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const postId = String(req.params.id || '').trim();
    if (!isSafeUuid(postId)) {
      res.status(400).json({ error: 'Valid Shayari UUID required.' });
      return;
    }
    const profile = await resolveProfileByFirebaseUid(supabase, req.firebaseUser!.uid);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }
    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    if (!content || content.length > 600) {
      res.status(400).json({ error: 'Comment must be between 1 and 600 characters.' });
      return;
    }
    const { data, error } = await supabase
      .from('shayari_comments')
      .insert({ shayari_id: postId, author_id: profile.id, content })
      .select('*, author:profiles!author_id(id, username, display_name, avatar_url)')
      .single();
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    const { count } = await supabase
      .from('shayari_comments')
      .select('id', { count: 'exact', head: true })
      .eq('shayari_id', postId)
      .eq('is_deleted', false);
    await supabase.from('shayari_posts').update({ comments_count: count ?? 0 }).eq('id', postId);
    res.status(201).json({ comment: data, comments_count: count ?? 0 });
  });

  router.post('/shayari/:id/report', async (req: ShardsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const postId = String(req.params.id || '').trim();
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (!isSafeUuid(postId) || reason.length < 3 || reason.length > 500) {
      res.status(400).json({ error: 'Valid Shayari UUID and reason (3–500 chars) required.' });
      return;
    }
    const profile = await resolveProfileByFirebaseUid(supabase, req.firebaseUser!.uid);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }
    await supabase.from('shayari_reports').insert({
      shayari_id: postId,
      reporter_id: profile.id,
      reason,
    });
    res.status(201).json({ reported: true });
  });

  // ── SHORTS VIDEO SYSTEM (STRICTLY SEPARATE FROM CHAT & SHAYARI) ──────────
  router.get('/shorts', async (req: ShardsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const profile = await resolveProfileByFirebaseUid(supabase, req.firebaseUser!.uid);
    const { data, error } = await supabase
      .from('shorts_posts')
      .select('*, author:profiles!author_id(id, username, display_name, avatar_url, is_staff, display_tag_type, display_tag_label, display_tag_bg, display_tag_color, display_tag_icon, display_tag_show_icon)')
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .limit(30);

    if (error) {
      if (isMissingRelation(error)) {
        res.json({ posts: [], migrationRequired: true });
        return;
      }
      res.status(400).json({ error: error.message });
      return;
    }

    let likedSet = new Set<string>();
    if (profile && Array.isArray(data) && data.length > 0) {
      const ids = data.map((p: any) => p.id);
      const { data: likes } = await supabase
        .from('shorts_likes')
        .select('short_id')
        .eq('user_id', profile.id)
        .in('short_id', ids);
      likedSet = new Set((likes ?? []).map((l: any) => String(l.short_id)));
    }

    res.json({
      posts: (data ?? []).map((p: any) => ({ ...p, liked_by_me: likedSet.has(String(p.id)) })),
    });
  });

  router.post('/shorts', async (req: ShardsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const profile = await resolveProfileByFirebaseUid(supabase, req.firebaseUser!.uid);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const description = typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 1000) : '';
    const videoUrl = isSafeVideoUrl(req.body?.videoUrl ?? req.body?.video_url);
    const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim().toLowerCase() : 'video/mp4';
    const fileSize = Number(req.body?.fileSize ?? req.body?.file_size ?? 0) || 0;

    if (title.length < 2 || title.length > 120) {
      res.status(400).json({ error: 'Short title must be between 2 and 120 characters.' });
      return;
    }
    if (!videoUrl) {
      res.status(400).json({ error: 'Valid HTTPS video URL or storage pointer is required.' });
      return;
    }
    if (!mimeType.startsWith('video/')) {
      res.status(415).json({ error: 'Shorts must be a video file (MP4, WebM, MOV).' });
      return;
    }

    const { effectiveTier } = await resolveUserEffectiveShardsTier(supabase, profile.id);
    const ent = getTierEntitlements(effectiveTier);
    if (fileSize > ent.uploadLimitBytes) {
      res.status(413).json({
        error: `Video exceeds your ${ent.label} upload limit (${ent.uploadLimitLabel}).`,
      });
      return;
    }

    const { data, error } = await supabase
      .from('shorts_posts')
      .insert({
        author_id: profile.id,
        title,
        description,
        video_url: videoUrl,
        mime_type: mimeType,
        file_size: Math.max(0, Math.floor(fileSize)),
      })
      .select('*, author:profiles!author_id(id, username, display_name, avatar_url, is_staff, display_tag_type, display_tag_label, display_tag_bg, display_tag_color, display_tag_icon, display_tag_show_icon)')
      .single();

    if (error) {
      res.status(isMissingRelation(error) ? 503 : 400).json({
        error: isMissingRelation(error)
          ? 'Apply Migration 047 in Supabase SQL Editor to enable Shorts.'
          : error.message,
      });
      return;
    }
    res.status(201).json({ post: { ...data, liked_by_me: false } });
  });

  router.delete('/shorts/:id', async (req: ShardsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const shortId = String(req.params.id || '').trim();
    if (!isSafeUuid(shortId)) {
      res.status(400).json({ error: 'Valid Short UUID required.' });
      return;
    }
    const profile = await resolveProfileByFirebaseUid(supabase, req.firebaseUser!.uid);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }
    const { error } = await supabase
      .from('shorts_posts')
      .update({ is_deleted: true, updated_at: new Date().toISOString() })
      .eq('id', shortId)
      .eq('author_id', profile.id);
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    res.json({ deleted: true });
  });

  router.post('/shorts/:id/like', async (req: ShardsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const shortId = String(req.params.id || '').trim();
    if (!isSafeUuid(shortId)) {
      res.status(400).json({ error: 'Valid Short UUID required.' });
      return;
    }
    const profile = await resolveProfileByFirebaseUid(supabase, req.firebaseUser!.uid);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }

    const existing = await supabase
      .from('shorts_likes')
      .select('short_id')
      .eq('short_id', shortId)
      .eq('user_id', profile.id)
      .maybeSingle();

    let liked = false;
    if (existing.data) {
      await supabase.from('shorts_likes').delete().eq('short_id', shortId).eq('user_id', profile.id);
      liked = false;
    } else {
      await supabase.from('shorts_likes').insert({ short_id: shortId, user_id: profile.id });
      liked = true;
    }

    const { count } = await supabase
      .from('shorts_likes')
      .select('short_id', { count: 'exact', head: true })
      .eq('short_id', shortId);
    const likesCount = count ?? 0;
    await supabase.from('shorts_posts').update({ likes_count: likesCount }).eq('id', shortId);
    res.json({ liked, likes_count: likesCount });
  });

  router.post('/shorts/:id/report', async (req: ShardsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const shortId = String(req.params.id || '').trim();
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (!isSafeUuid(shortId) || reason.length < 3 || reason.length > 500) {
      res.status(400).json({ error: 'Valid Short UUID and reason (3–500 chars) required.' });
      return;
    }
    const profile = await resolveProfileByFirebaseUid(supabase, req.firebaseUser!.uid);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }
    await supabase.from('shorts_reports').insert({
      short_id: shortId,
      reporter_id: profile.id,
      reason,
    });
    res.status(201).json({ reported: true });
  });

  // Authorized server emojis & stickers available for DM use (backend-enforced entitlements)
  router.get('/expressions/available-for-dm', async (req: ShardsAuthenticatedRequest, res) => {
    const supabase = deps.resolveSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }
    const profile = await resolveProfileByFirebaseUid(supabase, req.firebaseUser!.uid);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }

    const effective = await resolveUserEffectiveShardsTier(supabase, profile.id);
    const tier = effective.effectiveTier;
    const ent = getTierEntitlements(tier);

    const { data: memberships } = await supabase
      .from('conversation_members')
      .select('conversation_id')
      .eq('user_id', profile.id)
      .limit(40);

    const groupIds = (memberships ?? [])
      .map((m: any) => String(m.conversation_id || ''))
      .filter(Boolean);

    if (groupIds.length === 0) {
      res.json({ tier, expressions: [] });
      return;
    }

    const [{ data: groups }, exprRes] = await Promise.all([
      supabase
        .from('conversations')
        .select('id, name, icon_url, type')
        .in('id', groupIds)
        .eq('type', 'group'),
      supabase
        .from('community_expressions')
        .select('id, conversation_id, kind, name, url, is_animated, mime_type')
        .in('conversation_id', groupIds)
        .in('kind', ['emoji', 'sticker'])
        .order('created_at', { ascending: false })
        .limit(120),
    ]);

    if (exprRes.error) {
      if (isMissingRelation(exprRes.error)) {
        res.json({ tier, expressions: [] });
        return;
      }
      res.status(400).json({ error: exprRes.error.message });
      return;
    }

    const groupMap = new Map<string, { name: string; icon_url: string | null }>();
    for (const g of groups ?? []) {
      groupMap.set(String((g as any).id), {
        name: String((g as any).name || 'Server'),
        icon_url: (g as any).icon_url ?? null,
      });
    }

    const filteredExprs = (exprRes.data ?? []).filter((e: any) =>
      groupMap.has(String(e.conversation_id))
    );
    const signedExprMap = await resolveChatMediaAssetUrlsBatch(
      supabase,
      filteredExprs.flatMap((e: any) => [e.url, e.thumbnail_url])
    );

    const expressions = filteredExprs.map((e: any) => {
        const rawUrl = String(e.url || '').trim();
        const rawThumb = typeof e.thumbnail_url === 'string' ? e.thumbnail_url.trim() : '';
        const resolvedUrl = rawUrl ? signedExprMap.get(rawUrl) || rawUrl : '';
        const resolvedThumb = rawThumb ? signedExprMap.get(rawThumb) || rawThumb : null;
        const isAnimated = Boolean(
          e.is_animated ||
            e.mime_type === 'image/gif' ||
            /\.gif(\?|$)/i.test(resolvedUrl)
        );
        let allowedInDm = false;
        let lockReason: string | null = null;
        if (e.kind === 'emoji') {
          if (isAnimated) {
            allowedInDm = false;
            lockReason = 'Animated server emojis cannot be used in Direct Messages.';
          } else if (!ent.customEmojiAnywhere) {
            allowedInDm = false;
            lockReason = 'Static server emojis in DMs require Basic or Shards plan.';
          } else {
            allowedInDm = true;
          }
        } else if (e.kind === 'sticker') {
          if (tier === 'shards') {
            allowedInDm = true;
          } else {
            allowedInDm = false;
            lockReason = 'Server stickers in DMs require the Shards plan.';
          }
        }
        const meta = groupMap.get(String(e.conversation_id))!;
        return {
          id: String(e.id),
          conversation_id: String(e.conversation_id),
          server_name: meta.name,
          server_icon_url: meta.icon_url,
          kind: e.kind,
          name: String(e.name || 'expression'),
          url: resolvedUrl,
          media_url: resolvedUrl,
          thumbnail_url: resolvedThumb,
          is_animated: isAnimated,
          allowedInDm,
          lockReason,
        };
      });

    res.json({ tier, expressions });
  });

  return router;
}

