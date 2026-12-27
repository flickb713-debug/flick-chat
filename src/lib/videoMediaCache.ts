/**
 * Client-side media URL cache, signed-URL batch resolver, thumbnail extractor,
 * and video metadata helper for FLICK CHAT.
 *
 * Root-cause fix:
 * - Previously `fetchMessages()` called `createSignedUrl()` per message on every
 *   fetch/refetch with no cache or deduplication, producing a new `?token=...`
 *   query string every time and busting browser & Android WebView HTTP/Range cache.
 * - This module caches signed URLs with a safety expiry buffer, deduplicates
 *   concurrent signing calls, batches uncached paths via `createSignedUrls()`,
 *   maps signed URLs back to their canonical `storage://` refs for auto-refresh,
 *   and captures lightweight poster thumbnails lazily without downloading full files.
 */

export const CHAT_MEDIA_PREFIX = 'storage://chat-media/';
export const VOICE_MEDIA_PREFIX = 'storage://voice-messages/';
export const DEFAULT_SIGNED_URL_TTL_SECONDS = 3600;
const EXPIRY_SAFETY_BUFFER_MS = 5 * 60 * 1000; // Refresh 5 min before expiry
const MAX_URL_CACHE_ENTRIES = 600;
const MAX_THUMBNAIL_CACHE_ENTRIES = 120;

export interface ParsedStorageRef {
  bucket: 'chat-media' | 'voice-messages';
  objectPath: string;
  rawRef: string;
}

interface CachedSignedUrl {
  signedUrl: string;
  expiresAtMs: number;
}

interface VideoMetadataResult {
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
}

const signedUrlCache = new Map<string, CachedSignedUrl>();
const signedToRawRefMap = new Map<string, string>();
const inflightSignMap = new Map<string, Promise<string | null>>();
const thumbnailCache = new Map<string, string>();
const inflightThumbnailMap = new Map<string, Promise<string | null>>();

export interface MinimalStorageClient {
  storage: {
    from: (bucket: string) => {
      createSignedUrl: (
        path: string,
        expiresIn: number
      ) => Promise<{ data: { signedUrl?: string } | null; error?: unknown }>;
      createSignedUrls?: (
        paths: string[],
        expiresIn: number
      ) => Promise<{
        data: Array<{ path?: string | null; signedUrl?: string | null; error?: string | null }> | null;
        error?: unknown;
      }>;
    };
  };
}

export function parseStorageRef(raw: string | null | undefined): ParsedStorageRef | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.startsWith(CHAT_MEDIA_PREFIX)) {
    const objectPath = trimmed.slice(CHAT_MEDIA_PREFIX.length).replace(/^\/+/, '');
    if (!objectPath || objectPath.includes('..')) return null;
    return { bucket: 'chat-media', objectPath, rawRef: `${CHAT_MEDIA_PREFIX}${objectPath}` };
  }
  if (trimmed.startsWith(VOICE_MEDIA_PREFIX)) {
    const objectPath = trimmed.slice(VOICE_MEDIA_PREFIX.length).replace(/^\/+/, '');
    if (!objectPath || objectPath.includes('..')) return null;
    return { bucket: 'voice-messages', objectPath, rawRef: `${VOICE_MEDIA_PREFIX}${objectPath}` };
  }
  return null;
}

export function isStorageRef(raw: string | null | undefined): boolean {
  return parseStorageRef(raw) !== null;
}

function pruneMapLru<K, V>(map: Map<K, V>, maxEntries: number): void {
  if (map.size <= maxEntries) return;
  const overflow = map.size - maxEntries;
  let removed = 0;
  for (const key of map.keys()) {
    map.delete(key);
    removed += 1;
    if (removed >= overflow) break;
  }
}

export function getCachedSignedUrl(rawRef: string, nowMs = Date.now()): string | null {
  const parsed = parseStorageRef(rawRef);
  if (!parsed) return null;
  const entry = signedUrlCache.get(parsed.rawRef);
  if (!entry) return null;
  if (nowMs >= entry.expiresAtMs - EXPIRY_SAFETY_BUFFER_MS) {
    signedUrlCache.delete(parsed.rawRef);
    return null;
  }
  // Refresh LRU order on read
  signedUrlCache.delete(parsed.rawRef);
  signedUrlCache.set(parsed.rawRef, entry);
  return entry.signedUrl;
}

export function cacheSignedUrl(
  rawRef: string,
  signedUrl: string,
  ttlSeconds = DEFAULT_SIGNED_URL_TTL_SECONDS,
  nowMs = Date.now()
): void {
  const parsed = parseStorageRef(rawRef);
  if (!parsed || !signedUrl || typeof signedUrl !== 'string') return;
  const expiresAtMs = nowMs + Math.max(60, ttlSeconds) * 1000;
  signedUrlCache.delete(parsed.rawRef);
  signedUrlCache.set(parsed.rawRef, { signedUrl, expiresAtMs });
  signedToRawRefMap.set(signedUrl, parsed.rawRef);
  pruneMapLru(signedUrlCache, MAX_URL_CACHE_ENTRIES);
  pruneMapLru(signedToRawRefMap, MAX_URL_CACHE_ENTRIES * 2);
}

export function invalidateCachedSignedUrl(rawRefOrSignedUrl: string): void {
  const raw = lookupStorageRefForUrl(rawRefOrSignedUrl) || rawRefOrSignedUrl;
  const parsed = parseStorageRef(raw);
  if (!parsed) return;
  const existing = signedUrlCache.get(parsed.rawRef);
  if (existing) {
    signedToRawRefMap.delete(existing.signedUrl);
    signedUrlCache.delete(parsed.rawRef);
  }
  signedToRawRefMap.delete(rawRefOrSignedUrl);
}

export function lookupStorageRefForUrl(urlOrRef: string | null | undefined): string | null {
  if (!urlOrRef) return null;
  const parsed = parseStorageRef(urlOrRef);
  if (parsed) return parsed.rawRef;
  return signedToRawRefMap.get(urlOrRef) ?? null;
}

/**
 * Checks whether a signed Supabase URL looks expired based on its query `exp`
 * or JWT payload `exp` claim (best-effort; never throws).
 */
export function isSignedUrlLikelyExpired(url: string, nowMs = Date.now()): boolean {
  try {
    const parsed = new URL(url);
    const token = parsed.searchParams.get('token');
    if (token && token.split('.').length === 3) {
      const payloadSegment = token.split('.')[1]
        .replace(/-/g, '+')
        .replace(/_/g, '/');
      const padded = payloadSegment.padEnd(
        payloadSegment.length + ((4 - (payloadSegment.length % 4)) % 4),
        '='
      );
      if (typeof atob === 'function') {
        const json = JSON.parse(atob(padded)) as { exp?: unknown };
        if (typeof json.exp === 'number' && Number.isFinite(json.exp)) {
          return nowMs >= json.exp * 1000 - 30_000;
        }
      }
    }
  } catch {
    // Non-standard or relative URL — ignore
  }
  return false;
}

/**
 * Batch-resolves `storage://` references using cache + in-flight dedup +
 * `createSignedUrls()` batching (with per-item fallback to `createSignedUrl()`).
 */
export async function resolveStorageRefsBatch(
  client: MinimalStorageClient,
  rawRefs: Array<string | null | undefined>,
  options?: { ttlSeconds?: number; forceRefresh?: boolean }
): Promise<Map<string, string>> {
  const ttlSeconds = options?.ttlSeconds ?? DEFAULT_SIGNED_URL_TTL_SECONDS;
  const forceRefresh = Boolean(options?.forceRefresh);
  const result = new Map<string, string>();
  const uniqueRefs = new Set<string>();

  for (const ref of rawRefs) {
    const parsed = parseStorageRef(ref);
    if (!parsed) continue;
    uniqueRefs.add(parsed.rawRef);
  }
  if (uniqueRefs.size === 0) return result;

  const missingByBucket: Record<'chat-media' | 'voice-messages', ParsedStorageRef[]> = {
    'chat-media': [],
    'voice-messages': [],
  };
  const pendingPromises: Promise<void>[] = [];

  for (const rawRef of uniqueRefs) {
    if (!forceRefresh) {
      const cached = getCachedSignedUrl(rawRef);
      if (cached) {
        result.set(rawRef, cached);
        continue;
      }
      const inflight = inflightSignMap.get(rawRef);
      if (inflight) {
        pendingPromises.push(
          inflight.then((url) => {
            if (url) result.set(rawRef, url);
          })
        );
        continue;
      }
    }
    const parsed = parseStorageRef(rawRef);
    if (parsed) missingByBucket[parsed.bucket].push(parsed);
  }

  for (const bucketName of ['chat-media', 'voice-messages'] as const) {
    const items = missingByBucket[bucketName];
    if (items.length === 0) continue;

    const bucketApi = client.storage.from(bucketName);
    const paths = items.map((i) => i.objectPath);

    // Prefer single batched HTTP call when available and multiple paths are needed
    if (items.length > 1 && typeof bucketApi.createSignedUrls === 'function') {
      const resolvers = new Map<string, (url: string | null) => void>();
      for (const item of items) {
        const p = new Promise<string | null>((resolve) => {
          resolvers.set(item.rawRef, resolve);
        });
        if (!forceRefresh) {
          inflightSignMap.set(item.rawRef, p);
        }
        pendingPromises.push(
          p.then((url) => {
            if (url) result.set(item.rawRef, url);
          })
        );
      }

      try {
        const batchRes = await bucketApi.createSignedUrls(paths, ttlSeconds);
        const rows = Array.isArray(batchRes.data) ? batchRes.data : [];
        const matched = new Set<string>();
        for (const row of rows) {
          const path = typeof row.path === 'string' ? row.path.replace(/^\/+/, '') : '';
          const signedUrl = typeof row.signedUrl === 'string' ? row.signedUrl : '';
          if (!path || !signedUrl) continue;
          const rawRef = `${bucketName === 'chat-media' ? CHAT_MEDIA_PREFIX : VOICE_MEDIA_PREFIX}${path}`;
          cacheSignedUrl(rawRef, signedUrl, ttlSeconds);
          matched.add(rawRef);
          resolvers.get(rawRef)?.(signedUrl);
          if (!forceRefresh) inflightSignMap.delete(rawRef);
        }

        // Fall back individually for any unreturned path
        const remaining = items.filter((i) => !matched.has(i.rawRef));
        await Promise.all(
          remaining.map(async (item) => {
            try {
              const single = await bucketApi.createSignedUrl(item.objectPath, ttlSeconds);
              const signedUrl = single?.data?.signedUrl ?? null;
              if (signedUrl) cacheSignedUrl(item.rawRef, signedUrl, ttlSeconds);
              resolvers.get(item.rawRef)?.(signedUrl);
            } catch {
              resolvers.get(item.rawRef)?.(null);
            } finally {
              if (!forceRefresh) inflightSignMap.delete(item.rawRef);
            }
          })
        );
      } catch {
        // Fallback to individual signing if batch API fails
        await Promise.all(
          items.map(async (item) => {
            try {
              const single = await bucketApi.createSignedUrl(item.objectPath, ttlSeconds);
              const signedUrl = single?.data?.signedUrl ?? null;
              if (signedUrl) cacheSignedUrl(item.rawRef, signedUrl, ttlSeconds);
              resolvers.get(item.rawRef)?.(signedUrl);
            } catch {
              resolvers.get(item.rawRef)?.(null);
            } finally {
              if (!forceRefresh) inflightSignMap.delete(item.rawRef);
            }
          })
        );
      }
      continue;
    }

    // Single-item path or clients without `createSignedUrls`
    for (const item of items) {
      const signPromise = (async () => {
        try {
          const single = await bucketApi.createSignedUrl(item.objectPath, ttlSeconds);
          const signedUrl = single?.data?.signedUrl ?? null;
          if (signedUrl) {
            cacheSignedUrl(item.rawRef, signedUrl, ttlSeconds);
          }
          return signedUrl;
        } catch {
          return null;
        } finally {
          if (!forceRefresh) inflightSignMap.delete(item.rawRef);
        }
      })();
      if (!forceRefresh) inflightSignMap.set(item.rawRef, signPromise);
      pendingPromises.push(
        signPromise.then((url) => {
          if (url) result.set(item.rawRef, url);
        })
      );
    }
  }

  await Promise.all(pendingPromises);
  return result;
}

/**
 * Extracts lightweight video metadata (`duration`, `width`, `height`) from a local File
 * before uploading, using metadata-only loading and a strict timeout so uploads never hang.
 */
export async function probeVideoFileMetadata(
  file: File,
  timeoutMs = 3500
): Promise<VideoMetadataResult> {
  const empty: VideoMetadataResult = { durationSeconds: null, width: null, height: null };
  if (typeof document === 'undefined' || typeof URL?.createObjectURL !== 'function') {
    return empty;
  }

  return new Promise<VideoMetadataResult>((resolve) => {
    let settled = false;
    let objectUrl = '';
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    const cleanup = () => {
      if (timeoutId) window.clearTimeout(timeoutId);
      video.removeEventListener('loadedmetadata', onLoaded);
      video.removeEventListener('error', onError);
      try {
        video.removeAttribute('src');
        video.load();
      } catch {
        // Ignore teardown issues in headless/WebView environments
      }
      if (objectUrl) {
        try {
          URL.revokeObjectURL(objectUrl);
        } catch {
          // Ignore
        }
        objectUrl = '';
      }
    };

    const finish = (res: VideoMetadataResult) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(res);
    };

    const onLoaded = () => {
      const dur = Number.isFinite(video.duration) && video.duration > 0
        ? Math.round(video.duration)
        : null;
      const w = video.videoWidth > 0 ? video.videoWidth : null;
      const h = video.videoHeight > 0 ? video.videoHeight : null;
      finish({ durationSeconds: dur, width: w, height: h });
    };

    const onError = () => finish(empty);
    const timeoutId = window.setTimeout(() => finish(empty), timeoutMs);

    try {
      objectUrl = URL.createObjectURL(file);
      video.addEventListener('loadedmetadata', onLoaded);
      video.addEventListener('error', onError);
      video.src = objectUrl;
    } catch {
      finish(empty);
    }
  });
}

export function getCachedVideoThumbnail(cacheKey: string | null | undefined): string | null {
  if (!cacheKey) return null;
  return thumbnailCache.get(cacheKey) ?? null;
}

export function setCachedVideoThumbnail(cacheKey: string, dataUrl: string): void {
  if (!cacheKey || !dataUrl) return;
  thumbnailCache.delete(cacheKey);
  thumbnailCache.set(cacheKey, dataUrl);
  pruneMapLru(thumbnailCache, MAX_THUMBNAIL_CACHE_ENTRIES);
}

/**
 * Generates a lightweight JPEG poster thumbnail from a video URL using canvas.
 * - Uses `preload="metadata"` and a strict timeout so it never stalls chat scrolling.
 * - Deduplicates concurrent captures for the same key.
 * - Gracefully returns `null` when CORS or WebView blocks canvas export.
 */
export async function captureVideoThumbnail(
  src: string,
  cacheKey: string,
  options?: { signal?: AbortSignal; timeoutMs?: number }
): Promise<string | null> {
  if (!src || typeof document === 'undefined') return null;
  const cached = getCachedVideoThumbnail(cacheKey);
  if (cached) return cached;
  const existing = inflightThumbnailMap.get(cacheKey);
  if (existing) return existing;
  if (options?.signal?.aborted) return null;

  const task = new Promise<string | null>((resolve) => {
    let settled = false;
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.crossOrigin = 'anonymous';

    const timeoutMs = options?.timeoutMs ?? 6000;
    let timeoutId: number | null = null;

    const cleanup = () => {
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      options?.signal?.removeEventListener('abort', onAbort);
      video.removeEventListener('loadeddata', onLoadedData);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {
        // Ignore teardown issues
      }
    };

    const finish = (dataUrl: string | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (dataUrl) setCachedVideoThumbnail(cacheKey, dataUrl);
      resolve(dataUrl);
    };

    const captureFrame = () => {
      try {
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        if (!vw || !vh) {
          finish(null);
          return;
        }
        const maxDim = 480;
        const scale = Math.min(1, maxDim / Math.max(vw, vh));
        const cw = Math.max(1, Math.round(vw * scale));
        const ch = Math.max(1, Math.round(vh * scale));
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(null);
          return;
        }
        ctx.drawImage(video, 0, 0, cw, ch);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        finish(dataUrl.startsWith('data:image/') ? dataUrl : null);
      } catch {
        // Tainted canvas or codec limitation — fail softly
        finish(null);
      }
    };

    const onLoadedData = () => {
      const targetTime =
        Number.isFinite(video.duration) && video.duration > 0.6
          ? Math.min(0.4, video.duration * 0.1)
          : 0;
      if (targetTime > 0) {
        try {
          video.currentTime = targetTime;
          return;
        } catch {
          // Capture initial frame if seeking isn't permitted yet
        }
      }
      captureFrame();
    };

    const onSeeked = () => captureFrame();
    const onError = () => finish(null);
    const onAbort = () => finish(null);

    timeoutId = window.setTimeout(() => finish(null), timeoutMs);
    options?.signal?.addEventListener('abort', onAbort, { once: true });
    video.addEventListener('loadeddata', onLoadedData, { once: true });
    video.addEventListener('seeked', onSeeked, { once: true });
    video.addEventListener('error', onError, { once: true });

    try {
      video.src = src;
    } catch {
      finish(null);
    }
  });

  inflightThumbnailMap.set(cacheKey, task);
  try {
    return await task;
  } finally {
    inflightThumbnailMap.delete(cacheKey);
  }
}

export function clearVideoMediaCacheForTests(): void {
  signedUrlCache.clear();
  signedToRawRefMap.clear();
  inflightSignMap.clear();
  thumbnailCache.clear();
  inflightThumbnailMap.clear();
}

export function getVideoMediaCacheStats(): {
  signedUrls: number;
  thumbnails: number;
  inflightSigns: number;
} {
  return {
    signedUrls: signedUrlCache.size,
    thumbnails: thumbnailCache.size,
    inflightSigns: inflightSignMap.size,
  };
}
