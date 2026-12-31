import type { SupabaseClient } from '@supabase/supabase-js';

interface CachedSignedUrl {
  url: string;
  expiresAt: number;
}

const SIGNED_CACHE_TTL_MS = 45 * 60 * 1000; // 45 minutes in-memory cache
const DEFAULT_SIGNED_SECONDS = 7 * 24 * 60 * 60; // 7 days signed URL
const signedUrlCache = new Map<string, CachedSignedUrl>();

/**
 * Extracts a bucket-relative object path inside `chat-media` from any of:
 * - `storage://chat-media/<path>`
 * - `https://<ref>.supabase.co/storage/v1/object/public/chat-media/<path>`
 * - `https://<ref>.supabase.co/storage/v1/object/sign/chat-media/<path>?token=...`
 * - `https://<ref>.supabase.co/storage/v1/object/authenticated/chat-media/<path>`
 */
export function extractChatMediaObjectPath(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('storage://chat-media/')) {
    const rel = trimmed.slice('storage://chat-media/'.length).replace(/^\/+/, '');
    return rel && !rel.includes('..') ? rel : null;
  }

  const markerRe = /\/storage\/v1\/object\/(?:public|sign|authenticated)\/chat-media\/([^?#]+)/i;
  const match = markerRe.exec(trimmed);
  if (!match || !match[1]) return null;
  try {
    const decoded = decodeURIComponent(match[1]).replace(/^\/+/, '');
    return decoded && !decoded.includes('..') ? decoded : null;
  } catch {
    return null;
  }
}

/**
 * Resolves a playable/displayable URL for any `chat-media` object regardless of
 * whether the Supabase Storage bucket is configured as PUBLIC or PRIVATE.
 * - Falls back gracefully to the original URL if signing is unavailable.
 * - Caches signed URLs in memory for 45 minutes to prevent redundant Storage calls.
 */
export async function resolveChatMediaAssetUrl(
  supabase: SupabaseClient,
  rawUrl?: string | null,
  ttlSeconds = DEFAULT_SIGNED_SECONDS
): Promise<string | null> {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const objectPath = extractChatMediaObjectPath(trimmed);
  if (!objectPath) return trimmed;

  const now = Date.now();
  const cached = signedUrlCache.get(objectPath);
  if (cached && cached.expiresAt > now) {
    return cached.url;
  }

  const bucket = supabase.storage?.from?.('chat-media');
  if (!bucket || typeof bucket.createSignedUrl !== 'function') {
    return trimmed;
  }

  try {
    const signed = await bucket.createSignedUrl(objectPath, ttlSeconds);
    const signedUrl = signed?.data?.signedUrl;
    if (signedUrl && typeof signedUrl === 'string') {
      signedUrlCache.set(objectPath, {
        url: signedUrl,
        expiresAt: now + SIGNED_CACHE_TTL_MS,
      });
      return signedUrl;
    }
  } catch (err) {
    console.warn('[FLICK MediaUrl] createSignedUrl failed for chat-media object:', {
      objectPath,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  return trimmed;
}

/**
 * Batch-resolves `chat-media` URLs using `createSignedUrls()` where available,
 * keeping existing non-`chat-media` URLs untouched.
 */
export async function resolveChatMediaAssetUrlsBatch(
  supabase: SupabaseClient,
  urls: Array<string | null | undefined>,
  ttlSeconds = DEFAULT_SIGNED_SECONDS
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const now = Date.now();
  const uncachedPaths: Array<{ raw: string; objectPath: string }> = [];
  const seenPaths = new Set<string>();

  for (const raw of urls) {
    if (!raw || typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const objectPath = extractChatMediaObjectPath(trimmed);
    if (!objectPath) {
      result.set(trimmed, trimmed);
      continue;
    }
    const cached = signedUrlCache.get(objectPath);
    if (cached && cached.expiresAt > now) {
      result.set(trimmed, cached.url);
      continue;
    }
    if (!seenPaths.has(objectPath)) {
      seenPaths.add(objectPath);
      uncachedPaths.push({ raw: trimmed, objectPath });
    }
  }

  if (uncachedPaths.length === 0) return result;

  const bucket = supabase.storage?.from?.('chat-media');
  if (!bucket) return result;

  if (typeof bucket.createSignedUrls === 'function' && uncachedPaths.length > 1) {
    try {
      const batch = await bucket.createSignedUrls(
        uncachedPaths.map((x) => x.objectPath),
        ttlSeconds
      );
      if (!batch.error && Array.isArray(batch.data)) {
        const byPath = new Map<string, string>();
        for (const entry of batch.data as Array<{ path?: string | null; signedUrl?: string | null }>) {
          if (entry?.path && entry?.signedUrl) {
            signedUrlCache.set(entry.path, {
              url: entry.signedUrl,
              expiresAt: now + SIGNED_CACHE_TTL_MS,
            });
            byPath.set(entry.path, entry.signedUrl);
          }
        }
        for (const raw of urls) {
          if (!raw || typeof raw !== 'string') continue;
          const trimmed = raw.trim();
          const objectPath = extractChatMediaObjectPath(trimmed);
          if (objectPath && byPath.has(objectPath)) {
            result.set(trimmed, byPath.get(objectPath)!);
          }
        }
        return result;
      }
    } catch {
      // Fall through to individual signing
    }
  }

  await Promise.all(
    uncachedPaths.map(async ({ raw, objectPath }) => {
      const resolved = await resolveChatMediaAssetUrl(supabase, raw, ttlSeconds);
      if (resolved) {
        result.set(raw, resolved);
        signedUrlCache.set(objectPath, {
          url: resolved,
          expiresAt: now + SIGNED_CACHE_TTL_MS,
        });
      }
    })
  );

  // Fill any duplicate raw strings pointing to the same objectPath
  for (const raw of urls) {
    if (!raw || typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (result.has(trimmed)) continue;
    const objectPath = extractChatMediaObjectPath(trimmed);
    if (objectPath) {
      const cached = signedUrlCache.get(objectPath);
      if (cached) result.set(trimmed, cached.url);
    }
  }

  return result;
}
