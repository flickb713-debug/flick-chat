import type {
  AppNotification,
  AvatarDecoration,
  Conversation,
  Friendship,
  Message,
  ProfileEffect,
} from '../types/flick';

const WORKSPACE_SNAPSHOT_PREFIX = 'flick_fast_ws_v1:';
const WORKSPACE_INDEX_KEY = 'flick_fast_ws_uid_v1';
const MESSAGE_CACHE_STORAGE_KEY = 'flick_fast_msgs_v1';
const WORKSPACE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHED_CONVS = 15;
const MAX_MESSAGES_PER_CONV = 30;

export interface WorkspaceSnapshot {
  version: 1;
  userId: string;
  savedAt: number;
  friendships: Friendship[];
  conversations: Conversation[];
  publicGroups: Conversation[];
  notifications: AppNotification[];
  ownedDecorationIds?: string[];
  ownedProfileEffectIds?: string[];
  shopCatalog?: AvatarDecoration[];
  profileEffectsCatalog?: ProfileEffect[];
}

function getSafeStorage(kind: 'local' | 'session'): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return kind === 'local' ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

export function readWorkspaceSnapshot(userId: string): WorkspaceSnapshot | null {
  const uid = (userId ?? '').trim();
  if (!uid) return null;
  const storage = getSafeStorage('local');
  if (!storage) return null;
  try {
    const raw = storage.getItem(`${WORKSPACE_SNAPSHOT_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WorkspaceSnapshot>;
    if (
      parsed.version !== 1 ||
      parsed.userId !== uid ||
      typeof parsed.savedAt !== 'number' ||
      Date.now() - parsed.savedAt > WORKSPACE_TTL_MS
    ) {
      return null;
    }
    return {
      version: 1,
      userId: uid,
      savedAt: parsed.savedAt,
      friendships: Array.isArray(parsed.friendships) ? parsed.friendships : [],
      conversations: Array.isArray(parsed.conversations) ? parsed.conversations : [],
      publicGroups: Array.isArray(parsed.publicGroups) ? parsed.publicGroups : [],
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
      ownedDecorationIds: Array.isArray(parsed.ownedDecorationIds)
        ? parsed.ownedDecorationIds
        : undefined,
      ownedProfileEffectIds: Array.isArray(parsed.ownedProfileEffectIds)
        ? parsed.ownedProfileEffectIds
        : undefined,
      shopCatalog: Array.isArray(parsed.shopCatalog) ? parsed.shopCatalog : undefined,
      profileEffectsCatalog: Array.isArray(parsed.profileEffectsCatalog)
        ? parsed.profileEffectsCatalog
        : undefined,
    };
  } catch {
    return null;
  }
}

export function writeWorkspaceSnapshot(
  userId: string,
  data: Omit<WorkspaceSnapshot, 'version' | 'userId' | 'savedAt'>
): void {
  const uid = (userId ?? '').trim();
  if (!uid) return;
  const storage = getSafeStorage('local');
  if (!storage) return;
  try {
    const prevUid = storage.getItem(WORKSPACE_INDEX_KEY);
    if (prevUid && prevUid !== uid) {
      storage.removeItem(`${WORKSPACE_SNAPSHOT_PREFIX}${prevUid}`);
    }
    const payload: WorkspaceSnapshot = {
      version: 1,
      userId: uid,
      savedAt: Date.now(),
      friendships: data.friendships.slice(0, 80),
      conversations: data.conversations.slice(0, 60),
      publicGroups: data.publicGroups.slice(0, 30),
      notifications: data.notifications.slice(0, 30),
      ownedDecorationIds: data.ownedDecorationIds?.slice(0, 64),
      ownedProfileEffectIds: data.ownedProfileEffectIds?.slice(0, 64),
      shopCatalog: data.shopCatalog?.slice(0, 64),
      profileEffectsCatalog: data.profileEffectsCatalog?.slice(0, 32),
    };
    storage.setItem(`${WORKSPACE_SNAPSHOT_PREFIX}${uid}`, JSON.stringify(payload));
    storage.setItem(WORKSPACE_INDEX_KEY, uid);
  } catch {
    // Best-effort cache write; ignore storage quota exhaustion
  }
}

export function clearWorkspaceSnapshot(userId?: string): void {
  const storage = getSafeStorage('local');
  if (storage) {
    try {
      const targetUid = userId?.trim() || storage.getItem(WORKSPACE_INDEX_KEY);
      if (targetUid) {
        storage.removeItem(`${WORKSPACE_SNAPSHOT_PREFIX}${targetUid}`);
      }
      if (!userId) {
        storage.removeItem(WORKSPACE_INDEX_KEY);
      }
    } catch {
      // Ignore storage error
    }
  }
  invalidateCachedMessages();
}

// ── Bounded LRU Per-Conversation Message Cache ───────────────────────────────
const memoryMessageCache = new Map<string, Message[]>();
let hydratedSessionMsgs = false;

function buildMessageCacheKey(convId: string, channelId?: string | null): string {
  const cleanConv = convId.trim();
  const cleanChan = channelId?.trim();
  return cleanChan ? `${cleanConv}::${cleanChan}` : cleanConv;
}

function hydrateMessageCacheFromSession(): void {
  if (hydratedSessionMsgs) return;
  hydratedSessionMsgs = true;
  const session = getSafeStorage('session');
  if (!session) return;
  try {
    const raw = session.getItem(MESSAGE_CACHE_STORAGE_KEY);
    if (!raw) return;
    const entries = JSON.parse(raw) as Array<[string, Message[]]>;
    if (!Array.isArray(entries)) return;
    for (const [k, msgs] of entries.slice(-MAX_CACHED_CONVS)) {
      if (typeof k === 'string' && Array.isArray(msgs)) {
        memoryMessageCache.set(k, msgs.slice(-MAX_MESSAGES_PER_CONV));
      }
    }
  } catch {
    // Ignore malformed sessionStorage payload
  }
}

function persistMessageCacheToSession(): void {
  const session = getSafeStorage('session');
  if (!session) return;
  try {
    const entries = Array.from(memoryMessageCache.entries()).slice(-MAX_CACHED_CONVS);
    session.setItem(MESSAGE_CACHE_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Best-effort persistence
  }
}

export function readCachedMessages(
  convId: string,
  channelId?: string | null
): Message[] | null {
  if (!convId) return null;
  hydrateMessageCacheFromSession();
  const key = buildMessageCacheKey(convId, channelId);
  const existing = memoryMessageCache.get(key);
  if (!existing) return null;
  // Refresh LRU recency order
  memoryMessageCache.delete(key);
  memoryMessageCache.set(key, existing);
  return existing;
}

export function writeCachedMessages(
  convId: string,
  messages: Message[],
  channelId?: string | null
): void {
  if (!convId || !Array.isArray(messages)) return;
  hydrateMessageCacheFromSession();
  const key = buildMessageCacheKey(convId, channelId);
  const trimmed = messages.slice(-MAX_MESSAGES_PER_CONV);
  if (memoryMessageCache.has(key)) {
    memoryMessageCache.delete(key);
  }
  memoryMessageCache.set(key, trimmed);
  while (memoryMessageCache.size > MAX_CACHED_CONVS) {
    const oldestKey = memoryMessageCache.keys().next().value;
    if (oldestKey === undefined) break;
    memoryMessageCache.delete(oldestKey);
  }
  persistMessageCacheToSession();
}

export function invalidateCachedMessages(convId?: string): void {
  hydrateMessageCacheFromSession();
  if (!convId) {
    memoryMessageCache.clear();
    const session = getSafeStorage('session');
    try {
      session?.removeItem(MESSAGE_CACHE_STORAGE_KEY);
    } catch {
      // Ignore
    }
    return;
  }
  const prefix = `${convId.trim()}::`;
  for (const key of Array.from(memoryMessageCache.keys())) {
    if (key === convId.trim() || key.startsWith(prefix)) {
      memoryMessageCache.delete(key);
    }
  }
  persistMessageCacheToSession();
}

export function getMessageCacheStats(): { size: number; maxEntries: number } {
  hydrateMessageCacheFromSession();
  return { size: memoryMessageCache.size, maxEntries: MAX_CACHED_CONVS };
}

// ── Idle & Intent Chunk Prefetcher ───────────────────────────────────────────
const prefetchedChunkNames = new Set<string>();

export function prefetchLazyChunk(
  chunkName: string,
  loader: () => Promise<unknown>
): Promise<void> {
  if (!chunkName || prefetchedChunkNames.has(chunkName)) {
    return Promise.resolve();
  }
  prefetchedChunkNames.add(chunkName);
  return loader()
    .then(() => undefined)
    .catch(() => {
      // Allow future retries if transient network glitch occurs
      prefetchedChunkNames.delete(chunkName);
    });
}

export function scheduleIdleTask(fn: () => void, timeoutMs = 1200): () => void {
  if (typeof window === 'undefined') return () => {};
  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (typeof win.requestIdleCallback === 'function') {
    const id = win.requestIdleCallback(fn, { timeout: timeoutMs });
    return () => {
      win.cancelIdleCallback?.(id);
    };
  }
  const timer = window.setTimeout(fn, Math.min(timeoutMs, 260));
  return () => window.clearTimeout(timer);
}

export function hasPrefetchedChunk(chunkName: string): boolean {
  return prefetchedChunkNames.has(chunkName);
}

export function resetPrefetchedChunks(): void {
  prefetchedChunkNames.clear();
}
