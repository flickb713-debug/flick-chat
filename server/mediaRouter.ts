import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  getTierEntitlements,
  isAllowedChatAttachmentMime,
} from '../src/lib/shardsConfig.ts';
import { getEffectiveServerUploadLimitBytes } from '../src/lib/serverBoostConfig.ts';
import type { CustomMediaItem } from '../src/types/flick.ts';
import {
  isGifProviderConfigured,
  resolveProfileByFirebaseUid,
  resolveUserEffectiveShardsTier,
  type ShardsAuthenticatedRequest,
} from './shardsRouter.ts';
import { loadPlatformOwnerSettings } from './ownerExtensionRouter.ts';

const STORAGE_PREFIX = 'storage://chat-media/';
const KLIPY_API_BASE = 'https://api.klipy.com/api/v1';
const MAX_CUSTOM_MEDIA_BYTES = 12 * 1024 * 1024;
const ALLOWED_CUSTOM_MEDIA_MIME = new Set([
  'image/gif',
  'image/webp',
  'image/png',
  'image/jpeg',
  'image/jpg',
  'video/mp4',
  'video/webm',
]);

export interface KlipyMediaResult {
  id: string;
  slug?: string;
  title: string;
  url: string;
  previewUrl: string;
  category: string;
  source: 'klipy';
}

export interface KlipyCategoryResult {
  category: string;
  query: string;
  previewUrl: string | null;
}

function getKlipyApiKey(): string {
  return process.env.KLIPY_API_KEY?.trim() || '';
}

function redactSecret(message: string, secret: string): string {
  if (!secret) return message;
  return message
    .split(secret)
    .join('[REDACTED]')
    .split(encodeURIComponent(secret))
    .join('[REDACTED]');
}

function normalizeKlipyLocale(raw: unknown): string {
  const str = typeof raw === 'string' ? raw.trim().replace('-', '_') : '';
  if (/^[a-zA-Z]{2}(_[a-zA-Z]{2})?$/.test(str)) {
    const parts = str.split('_');
    return parts.length === 2
      ? `${parts[0].toLowerCase()}_${parts[1].toUpperCase()}`
      : parts[0].toLowerCase();
  }
  return 'us';
}

function isMissingMediaTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as { code?: unknown; message?: unknown };
  const code = typeof obj.code === 'string' ? obj.code : '';
  const msg = typeof obj.message === 'string' ? obj.message.toLowerCase() : '';
  return (
    code === '42P01' ||
    code === '42703' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    msg.includes('custom_media_items') ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

function isSafeMediaUrl(raw: string): boolean {
  if (raw.startsWith(STORAGE_PREFIX) && raw.length > STORAGE_PREFIX.length) return true;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function extFromMimeOrName(mimeType: string, fileName: string): string {
  const fromName = fileName.includes('.') ? fileName.split('.').pop()!.toLowerCase() : '';
  if (/^(gif|webp|png|jpg|jpeg|mp4|webm)$/.test(fromName)) {
    return fromName === 'jpeg' ? 'jpg' : fromName;
  }
  if (mimeType === 'image/gif') return 'gif';
  if (mimeType === 'image/webp') return 'webp';
  if (mimeType === 'image/png') return 'png';
  if (mimeType === 'image/jpeg' || mimeType === 'image/jpg') return 'jpg';
  if (mimeType === 'video/webm') return 'webm';
  if (mimeType === 'video/mp4') return 'mp4';
  return 'gif';
}

async function resolveRenderableUrl(
  supabaseAdmin: SupabaseClient,
  rawUrl: string
): Promise<string> {
  if (!rawUrl || !rawUrl.startsWith(STORAGE_PREFIX)) return rawUrl;
  const objectPath = rawUrl.slice(STORAGE_PREFIX.length).replace(/^\/+/, '');
  if (!objectPath) return rawUrl;
  try {
    const storageBucket = supabaseAdmin.storage?.from('chat-media');
    if (!storageBucket) return rawUrl;
    if (typeof storageBucket.createSignedUrl === 'function') {
      const signed = await storageBucket.createSignedUrl(objectPath, 3600);
      if (!signed.error && signed.data?.signedUrl) {
        return signed.data.signedUrl;
      }
    }
    if (typeof storageBucket.getPublicUrl === 'function') {
      const pub = storageBucket.getPublicUrl(objectPath);
      if (pub.data?.publicUrl) return pub.data.publicUrl;
    }
  } catch {
    // Keep original pointer if storage signing fails transiently
  }
  return rawUrl;
}

async function resolveRenderableItems(
  supabaseAdmin: SupabaseClient,
  items: CustomMediaItem[]
): Promise<CustomMediaItem[]> {
  return Promise.all(
    items.map(async (item) => ({
      ...item,
      url: await resolveRenderableUrl(supabaseAdmin, item.url),
    }))
  );
}

/**
 * Extracts renderable GIF/Sticker items from KLIPY API v1 JSON responses.
 * Supports both KLIPY native `file.{hd,md,sm,xs}.{gif,webp,png}` and `media_formats`.
 */
export function parseKlipyMediaResponse(
  json: unknown,
  kind: 'gif' | 'sticker',
  fallbackCategory: string
): KlipyMediaResult[] {
  if (!json || typeof json !== 'object') return [];
  const root = json as Record<string, unknown>;
  const dataObj =
    root.data && typeof root.data === 'object' ? (root.data as Record<string, unknown>) : null;
  const rawList = Array.isArray(dataObj?.data)
    ? dataObj.data
    : Array.isArray(root.data)
    ? root.data
    : Array.isArray(root.results)
    ? root.results
    : [];

  const parsed: KlipyMediaResult[] = [];
  for (const entry of rawList) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const fileObj =
      item.file && typeof item.file === 'object' ? (item.file as Record<string, any>) : null;
    const mediaFormats =
      item.media_formats && typeof item.media_formats === 'object'
        ? (item.media_formats as Record<string, any>)
        : null;

    let url = '';
    let previewUrl = '';

    if (kind === 'sticker') {
      url =
        fileObj?.hd?.webp?.url ||
        fileObj?.hd?.png?.url ||
        fileObj?.hd?.gif?.url ||
        fileObj?.md?.webp?.url ||
        fileObj?.md?.png?.url ||
        fileObj?.md?.gif?.url ||
        fileObj?.sm?.webp?.url ||
        mediaFormats?.webp?.url ||
        mediaFormats?.gif?.url ||
        mediaFormats?.tinygif?.url ||
        '';
      previewUrl =
        fileObj?.sm?.webp?.url ||
        fileObj?.sm?.png?.url ||
        fileObj?.sm?.gif?.url ||
        fileObj?.xs?.webp?.url ||
        fileObj?.md?.webp?.url ||
        mediaFormats?.tinygif?.url ||
        url;
    } else {
      url =
        fileObj?.hd?.gif?.url ||
        fileObj?.md?.gif?.url ||
        fileObj?.sm?.gif?.url ||
        fileObj?.hd?.webp?.url ||
        fileObj?.md?.webp?.url ||
        mediaFormats?.gif?.url ||
        mediaFormats?.webp?.url ||
        mediaFormats?.tinygif?.url ||
        '';
      previewUrl =
        fileObj?.sm?.gif?.url ||
        fileObj?.xs?.gif?.url ||
        fileObj?.md?.gif?.url ||
        fileObj?.sm?.webp?.url ||
        mediaFormats?.tinygif?.url ||
        url;
    }

    if (typeof url !== 'string' || !isSafeMediaUrl(url)) continue;
    const safePreview = typeof previewUrl === 'string' && isSafeMediaUrl(previewUrl) ? previewUrl : url;
    const rawId = item.id ?? item.slug ?? `${parsed.length}`;
    const title =
      (typeof item.title === 'string' && item.title.trim()) ||
      (typeof item.content_description === 'string' && item.content_description.trim()) ||
      (typeof item.slug === 'string' && item.slug.replace(/-/g, ' ').trim()) ||
      (kind === 'sticker' ? 'Sticker' : 'GIF');

    parsed.push({
      id: `klipy_${kind}_${String(rawId)}`,
      slug: typeof item.slug === 'string' ? item.slug : undefined,
      title,
      url,
      previewUrl: safePreview,
      category: fallbackCategory,
      source: 'klipy',
    });
  }

  return parsed;
}

export function parseKlipyCategoriesResponse(json: unknown): KlipyCategoryResult[] {
  if (!json || typeof json !== 'object') return [];
  const root = json as Record<string, unknown>;
  const dataObj =
    root.data && typeof root.data === 'object' ? (root.data as Record<string, unknown>) : null;
  const rawCats = Array.isArray(dataObj?.categories)
    ? dataObj.categories
    : Array.isArray(root.categories)
    ? root.categories
    : [];

  const out: KlipyCategoryResult[] = [];
  const seen = new Set<string>();
  for (const entry of rawCats) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const label = typeof obj.category === 'string' ? obj.category.trim() : '';
    const query = typeof obj.query === 'string' ? obj.query.trim() : label;
    if (!label || !query) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const preview =
      typeof obj.preview_url === 'string' && isSafeMediaUrl(obj.preview_url)
        ? obj.preview_url
        : null;
    out.push({ category: label, query, previewUrl: preview });
  }
  return out.slice(0, 16);
}

async function fetchKlipyMedia(params: {
  kind: 'gif' | 'sticker';
  query: string;
  customerId?: string;
  locale?: string;
  page?: number;
  perPage?: number;
}): Promise<{
  items: KlipyMediaResult[];
  providerConfigured: boolean;
  providerName: string | null;
  providerError: string | null;
}> {
  const klipyKey = getKlipyApiKey();
  if (!klipyKey) {
    return { items: [], providerConfigured: false, providerName: null, providerError: null };
  }

  const trimmedQ = params.query.trim();
  const resource = params.kind === 'sticker' ? 'stickers' : 'gifs';
  const action = trimmedQ ? 'search' : 'trending';
  const page = Math.max(1, Math.floor(params.page ?? 1));
  const perPage = Math.max(1, Math.min(50, Math.floor(params.perPage ?? 24)));
  const locale = normalizeKlipyLocale(params.locale);

  const qs = new URLSearchParams({
    page: String(page),
    per_page: String(perPage),
    locale,
    content_filter: 'medium',
  });
  if (trimmedQ) qs.set('q', trimmedQ);
  if (params.customerId) {
    qs.set('customer_id', params.customerId.slice(0, 64));
  }

  const endpoint = `${KLIPY_API_BASE}/${encodeURIComponent(klipyKey)}/${resource}/${action}?${qs.toString()}`;
  const label = params.kind === 'sticker' ? 'stickers' : 'GIFs';

  try {
    const resp = await fetch(endpoint, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });

    if (!resp.ok) {
      return {
        items: [],
        providerConfigured: true,
        providerName: 'KLIPY',
        providerError:
          resp.status === 401 || resp.status === 403
            ? `KLIPY rejected the API key (HTTP ${resp.status}). Verify KLIPY_API_KEY on the server.`
            : `KLIPY returned HTTP ${resp.status} while loading ${label}. Please retry.`,
      };
    }

    const json = (await resp.json()) as { result?: boolean; message?: string };
    if (json && json.result === false) {
      const safeMsg =
        typeof json.message === 'string' && json.message.trim()
          ? redactSecret(json.message.trim(), klipyKey)
          : `KLIPY reported an error while loading ${label}.`;
      return {
        items: [],
        providerConfigured: true,
        providerName: 'KLIPY',
        providerError: safeMsg,
      };
    }

    const items = parseKlipyMediaResponse(json, params.kind, trimmedQ || 'Trending');
    return {
      items,
      providerConfigured: true,
      providerName: 'KLIPY',
      providerError: null,
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Network error';
    return {
      items: [],
      providerConfigured: true,
      providerName: 'KLIPY',
      providerError: `Unable to reach KLIPY ${label} API: ${redactSecret(rawMsg, klipyKey)}`,
    };
  }
}

async function fetchKlipyCategories(params: {
  kind: 'gif' | 'sticker';
  locale?: string;
}): Promise<KlipyCategoryResult[]> {
  const klipyKey = getKlipyApiKey();
  if (!klipyKey) return [];
  const resource = params.kind === 'sticker' ? 'stickers' : 'gifs';
  const locale = normalizeKlipyLocale(params.locale);
  const endpoint = `${KLIPY_API_BASE}/${encodeURIComponent(klipyKey)}/${resource}/categories?locale=${encodeURIComponent(locale)}`;

  try {
    const resp = await fetch(endpoint, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(6_000),
    });
    if (!resp.ok) return [];
    const json = await resp.json();
    return parseKlipyCategoriesResponse(json);
  } catch {
    return [];
  }
}

export function createMediaRouter(deps: {
  authMiddleware: (req: Request, res: Response, next: NextFunction) => void | Promise<void>;
  resolveSupabaseAdmin: () => SupabaseClient | null;
}) {
  const router = express.Router();
  router.use(deps.authMiddleware);

  /**
   * POST /api/media/validate-upload
   * Enforces server-verified tier upload limits: Free 100 MB, Basic 550 MB, Shards 2 GB.
   */
  router.post('/validate-upload', async (req: ShardsAuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const body = (req.body ?? {}) as {
      fileName?: unknown;
      mimeType?: unknown;
      fileSize?: unknown;
      conversationId?: unknown;
    };

    const fileName = typeof body.fileName === 'string' ? body.fileName.trim() : '';
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim() : '';
    const conversationId =
      typeof body.conversationId === 'string' && body.conversationId.trim()
        ? body.conversationId.trim()
        : null;
    const fileSize =
      typeof body.fileSize === 'number' && Number.isFinite(body.fileSize) && body.fileSize > 0
        ? Math.floor(body.fileSize)
        : 0;

    if (!fileName || fileSize <= 0) {
      res.status(400).json({ error: 'Valid fileName and positive fileSize are required.' });
      return;
    }

    if (!isAllowedChatAttachmentMime(mimeType, fileName)) {
      res.status(415).json({
        error: 'This file type is not permitted for chat uploads.',
        code: 'DISALLOWED_MIME_TYPE',
      });
      return;
    }

    try {
      const profile = await resolveProfileByFirebaseUid(supabaseAdmin, fbUser.uid);
      if (!profile) {
        res.status(404).json({ error: 'Player profile not found.' });
        return;
      }

      const [{ effectiveTier }, ownerLoaded, convRes] = await Promise.all([
        resolveUserEffectiveShardsTier(supabaseAdmin, profile.id),
        loadPlatformOwnerSettings(supabaseAdmin),
        conversationId
          ? supabaseAdmin
              .from('conversations')
              .select('id, type, boost_count, boost_level, activated_boost_level')
              .eq('id', conversationId)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);
      const ent = getTierEntitlements(effectiveTier);
      const extMatch = fileName.toLowerCase().match(/\.[a-z0-9]+$/);
      const blockedExts = ownerLoaded.settings.uploadLimits.blockedExtensions
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      if (extMatch && blockedExts.includes(extMatch[0])) {
        res.status(415).json({
          error: `Extension ${extMatch[0]} is disabled by platform policy.`,
          code: 'DISALLOWED_MIME_TYPE',
        });
        return;
      }

      const ownerCapMb =
        effectiveTier === 'shards'
          ? ownerLoaded.settings.uploadLimits.shardsMaxMb
          : effectiveTier === 'basic'
          ? ownerLoaded.settings.uploadLimits.basicMaxMb
          : ownerLoaded.settings.uploadLimits.freeMaxMb;
      const tierLimitBytes =
        ownerCapMb > 0 ? Math.min(ent.uploadLimitBytes, ownerCapMb * 1024 * 1024) : ent.uploadLimitBytes;
      const tierLimitLabel =
        ownerCapMb > 0 && ownerCapMb * 1024 * 1024 < ent.uploadLimitBytes
          ? `${ownerCapMb} MB`
          : ent.uploadLimitLabel;

      const convRow = convRes.data as {
        id?: string;
        type?: string;
        boost_count?: number;
        boost_level?: number;
        activated_boost_level?: number;
      } | null;

      let effectiveLimitBytes = tierLimitBytes;
      let effectiveLimitLabel = tierLimitLabel;
      let serverBoostLevel: number | null = null;

      if (convRow && convRow.type === 'group') {
        const activated = Math.max(0, Math.min(3, Number(convRow.activated_boost_level ?? 0)));
        serverBoostLevel = activated;
        const boostCapBytes = getEffectiveServerUploadLimitBytes(activated, effectiveTier);
        const boostCapLabel =
          boostCapBytes >= 1024 * 1024 * 1024
            ? `${Math.round(boostCapBytes / (1024 * 1024 * 1024))} GB`
            : `${Math.round(boostCapBytes / (1024 * 1024))} MB`;
        effectiveLimitBytes =
          effectiveTier === 'free'
            ? boostCapBytes
            : Math.min(tierLimitBytes, Math.max(tierLimitBytes, boostCapBytes));
        effectiveLimitLabel = effectiveTier === 'free' ? boostCapLabel : tierLimitLabel;
      }

      if (fileSize > effectiveLimitBytes) {
        const serverHint =
          serverBoostLevel !== null && effectiveTier === 'free'
            ? ` Boost this server (${serverBoostLevel < 2 ? 'Level 2 = 50 MB, Level 3 = 100 MB' : 'Level 3 = 100 MB'}) or upgrade Shards.`
            : ' Upgrade to Shards for up to 2 GB uploads.';
        res.status(413).json({
          error: `File exceeds your upload limit (${effectiveLimitLabel}).${serverHint}`,
          code: 'UPLOAD_LIMIT_EXCEEDED',
          tier: effectiveTier,
          limitBytes: effectiveLimitBytes,
          limitLabel: effectiveLimitLabel,
          serverBoostLevel,
          fileSize,
        });
        return;
      }

      res.json({
        allowed: true,
        tier: effectiveTier,
        limitBytes: effectiveLimitBytes,
        limitLabel: effectiveLimitLabel,
        serverBoostLevel,
        maxFilesPerBatch: ownerLoaded.settings.uploadLimits.maxFilesPerBatch,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to validate upload.',
      });
    }
  });

  /**
   * GET /api/media/gifs?q=&category=&page=&per_page=&locale=
   * Merges real KLIPY trending/search GIFs & categories with user-uploaded custom GIFs.
   * Never exposes KLIPY_API_KEY and never returns fake trending GIFs.
   */
  router.get('/gifs', async (req: ShardsAuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const lowerCat = category.toLowerCase();
    const page = Number(req.query.page ?? 1) || 1;
    const perPage = Number(req.query.per_page ?? 24) || 24;
    const locale = typeof req.query.locale === 'string' ? req.query.locale : undefined;

    try {
      const profile = await resolveProfileByFirebaseUid(supabaseAdmin, fbUser.uid);
      const externalQuery =
        q || (lowerCat && lowerCat !== 'trending' && lowerCat !== 'all' && lowerCat !== 'custom' ? category : '');
      const gifProviderInfo = isGifProviderConfigured();

      const [external, klipyCategories] = await Promise.all([
        lowerCat === 'custom'
          ? Promise.resolve({
              items: [] as KlipyMediaResult[],
              providerConfigured: gifProviderInfo.configured,
              providerName: gifProviderInfo.providerName,
              providerError: null as string | null,
            })
          : fetchKlipyMedia({
              kind: 'gif',
              query: externalQuery,
              customerId: profile?.id || fbUser.uid,
              locale,
              page,
              perPage,
            }),
        fetchKlipyCategories({ kind: 'gif', locale }),
      ]);

      let custom: CustomMediaItem[] = [];
      let categories: string[] = [];
      let migration023Applied = true;
      let customError: string | null = null;

      let customQuery = supabaseAdmin
        .from('custom_media_items')
        .select('*')
        .eq('kind', 'gif')
        .order('created_at', { ascending: false })
        .limit(60);

      if (profile) {
        customQuery = customQuery.or(`is_public.eq.true,owner_id.eq.${profile.id}`);
      } else {
        customQuery = customQuery.eq('is_public', true);
      }

      const customRes = await customQuery;
      if (customRes.error) {
        if (isMissingMediaTableError(customRes.error)) {
          migration023Applied = false;
        } else {
          console.warn('[MediaRouter] GIF custom query error:', customRes.error);
          customError =
            typeof (customRes.error as { message?: unknown }).message === 'string'
              ? (customRes.error as { message: string }).message
              : 'Unable to load custom GIFs.';
        }
      } else if (Array.isArray(customRes.data)) {
        const allCustom = customRes.data as CustomMediaItem[];
        categories = Array.from(
          new Set(allCustom.map((item) => (item.category || 'Custom').trim()).filter(Boolean))
        ).sort();
        const lowerQ = q.toLowerCase();
        const filtered = allCustom.filter((item) => {
          if (lowerCat && lowerCat !== 'all' && lowerCat !== 'trending' && lowerCat !== 'custom') {
            if ((item.category || '').toLowerCase() !== lowerCat) return false;
          }
          if (lowerQ) {
            return (
              item.title.toLowerCase().includes(lowerQ) ||
              (item.category || '').toLowerCase().includes(lowerQ) ||
              (item.pack_name || '').toLowerCase().includes(lowerQ)
            );
          }
          return true;
        });
        custom = await resolveRenderableItems(supabaseAdmin, filtered);
      }

      res.json({
        trending: external.items,
        custom,
        categories,
        klipyCategories,
        providerConfigured: external.providerConfigured || gifProviderInfo.configured,
        providerName: external.providerName || gifProviderInfo.providerName,
        providerError: external.providerError,
        customError,
        migration023Applied,
      });
    } catch (err) {
      console.warn('[MediaRouter] GET /gifs error:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load GIFs.',
      });
    }
  });

  /**
   * GET /api/media/stickers?q=&pack=&category=&page=&per_page=&locale=
   * Merges real KLIPY trending/search stickers & categories with custom uploaded stickers.
   */
  router.get('/stickers', async (req: ShardsAuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const pack = typeof req.query.pack === 'string' ? req.query.pack.trim().toLowerCase() : '';
    const lowerQ = q.toLowerCase();
    const lowerCat = category.toLowerCase();
    const page = Number(req.query.page ?? 1) || 1;
    const perPage = Number(req.query.per_page ?? 24) || 24;
    const locale = typeof req.query.locale === 'string' ? req.query.locale : undefined;

    try {
      const profile = await resolveProfileByFirebaseUid(supabaseAdmin, fbUser.uid);
      const stickerProviderInfo = isGifProviderConfigured();
      const skipKlipy = Boolean(pack) || lowerCat === 'custom';
      const externalQuery =
        q || (lowerCat && lowerCat !== 'all' && lowerCat !== 'trending' && lowerCat !== 'custom' ? category : '');

      const [external, klipyCategories] = await Promise.all([
        skipKlipy
          ? Promise.resolve({
              items: [] as KlipyMediaResult[],
              providerConfigured: stickerProviderInfo.configured,
              providerName: stickerProviderInfo.providerName,
              providerError: null as string | null,
            })
          : fetchKlipyMedia({
              kind: 'sticker',
              query: externalQuery,
              customerId: profile?.id || fbUser.uid,
              locale,
              page,
              perPage,
            }),
        fetchKlipyCategories({ kind: 'sticker', locale }),
      ]);

      let resolvedCustomAll: CustomMediaItem[] = [];
      let custom: CustomMediaItem[] = [];
      let trendingCustom: CustomMediaItem[] = [];
      let packs: string[] = [];
      let categories: string[] = [];
      let migration023Applied = true;
      let customError: string | null = null;

      let query = supabaseAdmin
        .from('custom_media_items')
        .select('*')
        .eq('kind', 'sticker')
        .order('created_at', { ascending: false })
        .limit(80);

      if (profile) {
        query = query.or(`is_public.eq.true,owner_id.eq.${profile.id}`);
      } else {
        query = query.eq('is_public', true);
      }

      const dbRes = await query;
      if (dbRes.error) {
        if (isMissingMediaTableError(dbRes.error)) {
          migration023Applied = false;
        } else {
          console.warn('[MediaRouter] Sticker custom query error:', dbRes.error);
          customError =
            typeof (dbRes.error as { message?: unknown }).message === 'string'
              ? (dbRes.error as { message: string }).message
              : 'Unable to load custom stickers.';
        }
      } else {
        const allRaw = (Array.isArray(dbRes.data) ? dbRes.data : []) as CustomMediaItem[];
        packs = Array.from(
          new Set(allRaw.map((s) => (s.pack_name || 'Custom').trim()).filter(Boolean))
        ).sort();
        categories = Array.from(
          new Set(allRaw.map((s) => (s.category || 'Custom').trim()).filter(Boolean))
        ).sort();

        const filteredRaw = allRaw.filter((item) => {
          if (pack && (item.pack_name || 'custom').toLowerCase() !== pack) return false;
          if (lowerCat && lowerCat !== 'all' && lowerCat !== 'trending' && lowerCat !== 'custom') {
            if ((item.category || '').toLowerCase() !== lowerCat) return false;
          }
          if (lowerCat === 'custom' && profile && item.owner_id !== profile.id) {
            if ((item.category || '').toLowerCase() !== 'custom') return false;
          }
          if (lowerQ) {
            return (
              item.title.toLowerCase().includes(lowerQ) ||
              (item.category || '').toLowerCase().includes(lowerQ) ||
              (item.pack_name || '').toLowerCase().includes(lowerQ)
            );
          }
          return true;
        });

        resolvedCustomAll = await resolveRenderableItems(supabaseAdmin, filteredRaw);
        custom = resolvedCustomAll.filter(
          (item) => (profile && item.owner_id === profile.id) || (item.category || '').toLowerCase() === 'custom'
        );
        trendingCustom = resolvedCustomAll.filter((item) => item.is_public);
      }

      res.json({
        stickers: resolvedCustomAll,
        trending: trendingCustom,
        externalTrending: external.items,
        custom,
        packs,
        categories,
        klipyCategories,
        providerConfigured: external.providerConfigured || stickerProviderInfo.configured,
        providerName: external.providerName || stickerProviderInfo.providerName,
        providerError: external.providerError,
        customError,
        migration023Applied,
      });
    } catch (err) {
      console.warn('[MediaRouter] GET /stickers error:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load stickers.',
      });
    }
  });

  /**
   * POST /api/media/upload-file
   * Authenticated binary upload endpoint storing custom GIFs/stickers in Supabase Storage
   * via the server service role (avoiding broken client RLS uuid casts on `custom-media/`).
   */
  router.post(
    '/upload-file',
    express.raw({ type: ['image/*', 'video/*'], limit: '12mb' }),
    async (req: ShardsAuthenticatedRequest, res) => {
      const fbUser = req.firebaseUser!;
      const supabaseAdmin = deps.resolveSupabaseAdmin();
      if (!supabaseAdmin) {
        res.status(503).json({ error: 'Database service unavailable.' });
        return;
      }

      const kindHeader = String(req.headers['x-media-kind'] || '').trim().toLowerCase();
      const kind = kindHeader === 'gif' || kindHeader === 'sticker' ? kindHeader : null;
      const rawTitle = decodeURIComponent(String(req.headers['x-media-title'] || '').trim());
      const rawCategory = decodeURIComponent(String(req.headers['x-media-category'] || '').trim());
      const rawPack = decodeURIComponent(String(req.headers['x-media-pack'] || '').trim());
      const rawFileName = decodeURIComponent(String(req.headers['x-media-file-name'] || '').trim());
      const isPublic = String(req.headers['x-media-public'] || '').toLowerCase() === 'true';
      const contentType = String(req.headers['content-type'] || '')
        .split(';')[0]
        .trim()
        .toLowerCase();

      if (!kind) {
        res.status(400).json({ error: 'X-Media-Kind header must be gif or sticker.' });
        return;
      }
      if (!ALLOWED_CUSTOM_MEDIA_MIME.has(contentType)) {
        res.status(415).json({
          error: 'Unsupported file type. Upload a GIF, WebP, PNG, JPG, MP4, or WebM file.',
          code: 'DISALLOWED_MIME_TYPE',
        });
        return;
      }

      const fileBuffer = Buffer.isBuffer(req.body) ? req.body : null;
      if (!fileBuffer || fileBuffer.length <= 0) {
        res.status(400).json({ error: 'Uploaded file is empty.' });
        return;
      }
      if (fileBuffer.length > MAX_CUSTOM_MEDIA_BYTES) {
        res.status(413).json({ error: 'Custom GIF or sticker must be 12 MB or smaller.' });
        return;
      }

      try {
        const profile = await resolveProfileByFirebaseUid(supabaseAdmin, fbUser.uid);
        if (!profile) {
          res.status(404).json({ error: 'Player profile not found.' });
          return;
        }

        const { effectiveTier } = await resolveUserEffectiveShardsTier(supabaseAdmin, profile.id);
        const ent = getTierEntitlements(effectiveTier);
        if (!ent.customMediaUploads) {
          res.status(403).json({
            error: 'Custom GIF and sticker uploads require an active Shards subscription.',
            code: 'SHARDS_REQUIRED',
            tier: effectiveTier,
          });
          return;
        }

        const ext = extFromMimeOrName(contentType, rawFileName);
        const randomSuffix = crypto.randomBytes(6).toString('hex');
        const objectPath = `custom-media/${profile.id}/${kind}-${Date.now()}-${randomSuffix}.${ext}`;
        const bucket = supabaseAdmin.storage.from('chat-media');

        const uploadRes = await bucket.upload(objectPath, fileBuffer, {
          contentType,
          cacheControl: '3600',
          upsert: false,
        });
        if (uploadRes.error) {
          throw new Error(
            uploadRes.error.message || 'Unable to store file in Supabase Storage (chat-media).'
          );
        }

        const storageRef = `${STORAGE_PREFIX}${objectPath}`;
        const title = (rawTitle || rawFileName.replace(/\.[^.]+$/, '') || (kind === 'gif' ? 'Custom GIF' : 'Custom Sticker')).slice(0, 60);
        const category = (rawCategory || 'Custom').slice(0, 32);
        const packName = (rawPack || (kind === 'sticker' ? 'My Stickers' : 'Custom GIFs')).slice(0, 48);

        const insertRes = await supabaseAdmin
          .from('custom_media_items')
          .insert({
            owner_id: profile.id,
            kind,
            title,
            category,
            pack_name: packName,
            url: storageRef,
            mime_type: contentType,
            file_size: fileBuffer.length,
            is_public: isPublic,
            moderation_status: 'approved',
          })
          .select('*')
          .single();

        if (insertRes.error) {
          await bucket.remove([objectPath]).catch(() => undefined);
          if (isMissingMediaTableError(insertRes.error)) {
            res.status(503).json({
              error: 'Custom media requires Supabase migrations 023 and 025 to be applied.',
              code: 'MIGRATION_023_REQUIRED',
            });
            return;
          }
          throw insertRes.error;
        }

        const saved = insertRes.data as CustomMediaItem;
        const previewUrl = await resolveRenderableUrl(supabaseAdmin, saved.url);
        res.status(201).json({ item: { ...saved, url: previewUrl } });
      } catch (err) {
        console.warn('[MediaRouter] POST /upload-file error:', err);
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to upload custom media file.',
        });
      }
    }
  );

  /**
   * POST /api/media/custom
   * Creates a custom GIF or Sticker entry — gated behind verified Shards tier entitlement.
   */
  router.post('/custom', async (req: ShardsAuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const body = (req.body ?? {}) as {
      kind?: unknown;
      title?: unknown;
      category?: unknown;
      packName?: unknown;
      url?: unknown;
      mimeType?: unknown;
      fileSize?: unknown;
      isPublic?: unknown;
    };

    const kind = body.kind === 'gif' || body.kind === 'sticker' ? body.kind : null;
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 60) : '';
    const category = typeof body.category === 'string' ? body.category.trim().slice(0, 32) : 'Custom';
    const packName = typeof body.packName === 'string' ? body.packName.trim().slice(0, 48) : 'Custom';
    const url = typeof body.url === 'string' ? body.url.trim() : '';
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : 'image/gif';
    const rawFileSize =
      typeof body.fileSize === 'number' && Number.isFinite(body.fileSize)
        ? Math.floor(body.fileSize)
        : 1;
    const fileSize = rawFileSize > 0 ? rawFileSize : 1;
    const isPublic = Boolean(body.isPublic);

    if (!kind || !title || !isSafeMediaUrl(url)) {
      res.status(400).json({ error: 'Valid kind (gif|sticker), title, and HTTPS url are required.' });
      return;
    }

    if (!mimeType.startsWith('image/') && !mimeType.startsWith('video/')) {
      res.status(415).json({ error: 'Custom GIFs and stickers must be image or video files.' });
      return;
    }

    try {
      const profile = await resolveProfileByFirebaseUid(supabaseAdmin, fbUser.uid);
      if (!profile) {
        res.status(404).json({ error: 'Player profile not found.' });
        return;
      }

      const { effectiveTier } = await resolveUserEffectiveShardsTier(supabaseAdmin, profile.id);
      const ent = getTierEntitlements(effectiveTier);

      if (!ent.customMediaUploads) {
        res.status(403).json({
          error: 'Custom GIF and sticker uploads require an active Shards subscription.',
          code: 'SHARDS_REQUIRED',
          tier: effectiveTier,
        });
        return;
      }

      const insertRes = await supabaseAdmin
        .from('custom_media_items')
        .insert({
          owner_id: profile.id,
          kind,
          title,
          category: category || 'Custom',
          pack_name: packName || 'Custom',
          url,
          mime_type: mimeType,
          file_size: fileSize,
          is_public: isPublic,
          moderation_status: 'approved',
        })
        .select('*')
        .single();

      if (insertRes.error) {
        if (isMissingMediaTableError(insertRes.error)) {
          res.status(503).json({
            error: 'Custom media requires Supabase migration 023 to be applied.',
            code: 'MIGRATION_023_REQUIRED',
          });
          return;
        }
        throw insertRes.error;
      }

      const saved = insertRes.data as CustomMediaItem;
      const previewUrl = await resolveRenderableUrl(supabaseAdmin, saved.url);
      res.status(201).json({ item: { ...saved, url: previewUrl } });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to save custom media item.',
      });
    }
  });

  /**
   * DELETE /api/media/custom/:id
   * Owner-only delete for custom GIF/sticker items.
   */
  router.delete('/custom/:id', async (req: ShardsAuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const itemId = String(req.params.id || '').trim();
    if (!itemId) {
      res.status(400).json({ error: 'Item ID is required.' });
      return;
    }

    try {
      const profile = await resolveProfileByFirebaseUid(supabaseAdmin, fbUser.uid);
      if (!profile) {
        res.status(404).json({ error: 'Player profile not found.' });
        return;
      }

      const existing = await supabaseAdmin
        .from('custom_media_items')
        .select('id, owner_id, url')
        .eq('id', itemId)
        .maybeSingle();

      if (existing.error) {
        if (isMissingMediaTableError(existing.error)) {
          res.status(404).json({ error: 'Custom media table not available yet.' });
          return;
        }
        throw existing.error;
      }
      if (!existing.data) {
        res.status(404).json({ error: 'Custom media item not found.' });
        return;
      }
      if (existing.data.owner_id !== profile.id) {
        res.status(403).json({ error: 'You can only delete your own custom media items.' });
        return;
      }

      const delRes = await supabaseAdmin.from('custom_media_items').delete().eq('id', itemId);
      if (delRes.error) throw delRes.error;

      const storedUrl = String((existing.data as { url?: unknown }).url || '');
      if (storedUrl.startsWith(STORAGE_PREFIX)) {
        const objPath = storedUrl.slice(STORAGE_PREFIX.length);
        if (objPath && typeof supabaseAdmin.storage?.from('chat-media')?.remove === 'function') {
          await supabaseAdmin.storage.from('chat-media').remove([objPath]).catch(() => undefined);
        }
      }

      res.json({ deleted: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to delete custom media item.',
      });
    }
  });

  /**
   * GET /api/media/stream?ref=storage://chat-media/<conversationId>/<file>&download=0|1
   * Authenticated HTTP Range streaming proxy for private Supabase Storage media.
   * Verifies Firebase auth + conversation membership, forwards Range requests,
   * returns 206 Partial Content with Accept-Ranges: bytes, and never exposes service keys.
   */
  router.get('/stream', async (req: ShardsAuthenticatedRequest, res) => {
    const fbUser = req.firebaseUser!;
    const supabaseAdmin = deps.resolveSupabaseAdmin();
    if (!supabaseAdmin) {
      res.status(503).json({ error: 'Database service unavailable.' });
      return;
    }

    const rawRef = typeof req.query.ref === 'string' ? req.query.ref.trim() : '';
    const refMatch = rawRef.match(/^storage:\/\/(chat-media|voice-messages)\/([A-Za-z0-9._/-]+)$/);
    if (!refMatch || refMatch[2].includes('..') || refMatch[2].includes('//')) {
      res.status(400).json({ error: 'Invalid media storage reference.' });
      return;
    }

    const bucket = refMatch[1] as 'chat-media' | 'voice-messages';
    const objectPath = refMatch[2].replace(/^\/+/, '');
    const segments = objectPath.split('/').filter(Boolean);
    if (segments.length < 2) {
      res.status(400).json({ error: 'Invalid media object path.' });
      return;
    }

    const firstSegment = segments[0];
    const wantDownload = String(req.query.download || '') === '1';
    const requestedName = typeof req.query.name === 'string' ? req.query.name.trim() : '';

    try {
      const profile = await resolveProfileByFirebaseUid(supabaseAdmin, fbUser.uid);
      if (!profile) {
        res.status(404).json({ error: 'Player profile not found.' });
        return;
      }

      if (firstSegment === 'custom-media') {
        const ownerId = segments[1] || '';
        if (ownerId !== profile.id) {
          const itemCheck = await supabaseAdmin
            .from('custom_media_items')
            .select('id, is_public, moderation_status')
            .eq('url', rawRef)
            .maybeSingle();
          const row = itemCheck.data as { is_public?: boolean; moderation_status?: string } | null;
          if (!row || !row.is_public || row.moderation_status !== 'approved') {
            res.status(403).json({ error: 'You do not have access to this media item.' });
            return;
          }
        }
      } else {
        const memberCheck = await supabaseAdmin
          .from('conversation_members')
          .select('user_id')
          .eq('conversation_id', firstSegment)
          .eq('user_id', profile.id)
          .maybeSingle();
        if (memberCheck.error) throw memberCheck.error;
        if (!memberCheck.data) {
          res.status(403).json({ error: 'You do not have access to this conversation media.' });
          return;
        }
      }

      const storageBucket = supabaseAdmin.storage?.from(bucket);
      if (!storageBucket || typeof storageBucket.createSignedUrl !== 'function') {
        res.status(503).json({ error: 'Storage service unavailable.' });
        return;
      }

      const signedRes = await storageBucket.createSignedUrl(objectPath, 300);
      const signedUrl = signedRes?.data?.signedUrl;
      if (!signedUrl) {
        res.status(404).json({ error: 'Media file not found or unavailable.' });
        return;
      }

      const abortController = new AbortController();
      const onClose = () => {
        if (!res.writableEnded) {
          abortController.abort();
        }
      };
      req.on('close', onClose);

      const upstreamHeaders: Record<string, string> = {};
      const incomingRange = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
      if (incomingRange && /^bytes=\d*-\d*$/i.test(incomingRange)) {
        upstreamHeaders.Range = incomingRange;
      }

      const upstream = await fetch(signedUrl, {
        method: 'GET',
        headers: upstreamHeaders,
        signal: abortController.signal,
      });

      if (!upstream.ok && upstream.status !== 206) {
        req.off('close', onClose);
        res.status(upstream.status === 416 ? 416 : 502).json({
          error:
            upstream.status === 416
              ? 'Requested byte range not satisfiable.'
              : 'Unable to stream media from storage.',
        });
        return;
      }

      res.status(upstream.status);
      const copyHeader = (name: string) => {
        const val = upstream.headers.get(name);
        if (val) res.setHeader(name, val);
      };
      copyHeader('content-type');
      copyHeader('content-length');
      copyHeader('content-range');
      copyHeader('etag');
      copyHeader('last-modified');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.setHeader('X-Content-Type-Options', 'nosniff');

      if (wantDownload) {
        const fallbackName = segments[segments.length - 1] || 'flick-video.mp4';
        const safeName = (requestedName || fallbackName)
          .replace(/[^A-Za-z0-9._-]+/g, '_')
          .slice(0, 80) || 'flick-video.mp4';
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      }

      if (!upstream.body) {
        req.off('close', onClose);
        res.end();
        return;
      }

      const nodeStream = Readable.fromWeb(upstream.body as unknown as NodeWebReadableStream);
      nodeStream.on('error', () => {
        if (!res.writableEnded) res.destroy();
      });
      nodeStream.on('end', () => {
        req.off('close', onClose);
      });
      nodeStream.pipe(res);
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return;
      }
      console.warn('[MediaRouter] GET /stream error:', err);
      if (!res.headersSent) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to stream media.',
        });
      }
    }
  });

  return router;
}
