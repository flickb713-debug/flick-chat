import type { CommunityExpression } from '../types/flick';
import * as api from '../services/flickApi';

interface CacheEntry {
  items: CommunityExpression[];
  savedAt: number;
}

const TTL_MS = 2 * 60 * 1000;
const MAX_SERVERS = 30;
const cache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<CommunityExpression[]>>();

/**
 * Fetches and caches custom emojis for a specific joined server.
 * Deduplicates concurrent requests and caps memory to MAX_SERVERS.
 */
export async function fetchServerEmojisCached(
  serverId: string,
  opts?: { force?: boolean }
): Promise<CommunityExpression[]> {
  const key = serverId.trim();
  if (!key) return [];

  if (!opts?.force) {
    const existing = cache.get(key);
    if (existing && Date.now() - existing.savedAt < TTL_MS) {
      // Refresh LRU position
      cache.delete(key);
      cache.set(key, existing);
      return existing.items;
    }
    const pending = inFlight.get(key);
    if (pending) return pending;
  } else {
    cache.delete(key);
  }

  const promise = api
    .fetchGroupExpressions(key)
    .then((rows) => {
      const emojisOnly = (rows || []).filter(
        (item) => (item.kind === 'emoji' || !item.kind) && Boolean(item.url || item.media_url)
      );
      if (cache.has(key)) cache.delete(key);
      cache.set(key, { items: emojisOnly, savedAt: Date.now() });
      while (cache.size > MAX_SERVERS) {
        const oldest = cache.keys().next().value;
        if (!oldest) break;
        cache.delete(oldest);
      }
      return emojisOnly;
    })
    .finally(() => {
      inFlight.delete(key);
    });

  inFlight.set(key, promise);
  return promise;
}

export function invalidateServerEmojiCache(serverId?: string): void {
  if (!serverId) {
    cache.clear();
    inFlight.clear();
    return;
  }
  const key = serverId.trim();
  cache.delete(key);
  inFlight.delete(key);
}

export function getCachedServerEmojis(serverId: string): CommunityExpression[] | null {
  const entry = cache.get(serverId.trim());
  if (!entry) return null;
  if (Date.now() - entry.savedAt >= TTL_MS) return null;
  return entry.items;
}
