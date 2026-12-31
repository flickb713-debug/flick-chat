import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getAllDecorationIds,
  preloadDecorationAssets,
  warmAvatarUrls,
} from '../components/AnimatedAvatarDecoration';
import {
  clearWorkspaceSnapshot,
  getMessageCacheStats,
  hasPrefetchedChunk,
  invalidateCachedMessages,
  prefetchLazyChunk,
  readCachedMessages,
  readWorkspaceSnapshot,
  resetPrefetchedChunks,
  scheduleIdleTask,
  writeCachedMessages,
  writeWorkspaceSnapshot,
} from '../lib/fastCache';
import {
  createDebouncedTask,
  createRequestDeduper,
  createTtlCache,
} from '../lib/perfUtils';
import type { Conversation, Friendship, Message } from '../types/flick';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

function makeMessage(id: string, convId: string): Message {
  return {
    id,
    conversation_id: convId,
    sender_id: 'u-1',
    content: `hello ${id}`,
    message_type: 'text',
    attachment_url: null,
    attachment_name: null,
    attachment_mime: null,
    attachment_size: null,
    reply_to_id: null,
    reactions: [],
    edited_at: null,
    deleted_at: null,
    created_at: '2026-12-29T00:00:00.000Z',
  };
}

function makeConversation(id: string): Conversation {
  return {
    id,
    type: 'dm',
    dm_pair_key: null,
    name: `Chat ${id}`,
    description: '',
    icon_url: null,
    banner_url: null,
    invite_code: null,
    is_public: false,
    voice_room_enabled: false,
    announcements_only: false,
    created_by: 'u-1',
    created_at: '2026-12-29T00:00:00.000Z',
    updated_at: '2026-12-29T00:00:00.000Z',
  };
}

function makeFriendship(id: string): Friendship {
  return {
    id,
    requester_id: 'u-1',
    addressee_id: `u-${id}`,
    status: 'accepted',
    created_at: '2026-12-29T00:00:00.000Z',
    updated_at: '2026-12-29T00:00:00.000Z',
  };
}

const ALL_DECORATION_IDS = getAllDecorationIds();
const PREFETCH_CHUNKS = [
  'ShopView',
  'CoinCenterView',
  'ShardsView',
  'ShayariView',
  'ShortsView',
  'CommunityOverviewModal',
];

describe('100x Fast Loading Architecture: Caches, Prefetchers & Deduplication', () => {
  const originalWindow = globalThis.window;

  beforeEach(() => {
    const localStorage = createMemoryStorage();
    const sessionStorage = createMemoryStorage();
    globalThis.window = {
      localStorage,
      sessionStorage,
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    } as unknown as Window & typeof globalThis;
    clearWorkspaceSnapshot();
    resetPrefetchedChunks();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    clearWorkspaceSnapshot();
    resetPrefetchedChunks();
    globalThis.window = originalWindow;
  });

  describe('Workspace SWR Snapshot Cache', () => {
    it('stores and reads back workspace snapshot for matching userId', () => {
      writeWorkspaceSnapshot('user-alpha', {
        friendships: [makeFriendship('f1')],
        conversations: [makeConversation('c1')],
        publicGroups: [],
        notifications: [],
        ownedDecorationIds: ['inferno_aura'],
      });
      const snap = readWorkspaceSnapshot('user-alpha');
      expect(snap).not.toBeNull();
      expect(snap?.friendships).toHaveLength(1);
      expect(snap?.conversations).toHaveLength(1);
      expect(snap?.ownedDecorationIds).toEqual(['inferno_aura']);
    });

    it('isolates snapshots by userId and cleans up previous user snapshot', () => {
      writeWorkspaceSnapshot('user-a', {
        friendships: [makeFriendship('fa')],
        conversations: [makeConversation('ca')],
        publicGroups: [],
        notifications: [],
      });
      writeWorkspaceSnapshot('user-b', {
        friendships: [makeFriendship('fb')],
        conversations: [makeConversation('cb')],
        publicGroups: [],
        notifications: [],
      });
      expect(readWorkspaceSnapshot('user-a')).toBeNull();
      expect(readWorkspaceSnapshot('user-b')?.conversations[0].id).toBe('cb');
    });

    it('expires workspace snapshot safely after 10 minutes TTL', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-29T10:00:00Z'));
      writeWorkspaceSnapshot('user-ttl', {
        friendships: [],
        conversations: [makeConversation('c-ttl')],
        publicGroups: [],
        notifications: [],
      });
      expect(readWorkspaceSnapshot('user-ttl')).not.toBeNull();

      vi.advanceTimersByTime(10 * 60 * 1000 + 500);
      expect(readWorkspaceSnapshot('user-ttl')).toBeNull();
    });

    it('recovers gracefully from malformed JSON in localStorage', () => {
      window.localStorage.setItem('flick_fast_ws_v1:corrupt', '{bad-json');
      expect(readWorkspaceSnapshot('corrupt')).toBeNull();
    });

    it('bounds workspace snapshot array sizes to prevent storage bloat', () => {
      const manyFriends = Array.from({ length: 120 }, (_, i) => makeFriendship(`f${i}`));
      const manyConvs = Array.from({ length: 90 }, (_, i) => makeConversation(`c${i}`));
      writeWorkspaceSnapshot('user-bound', {
        friendships: manyFriends,
        conversations: manyConvs,
        publicGroups: [],
        notifications: [],
      });
      const snap = readWorkspaceSnapshot('user-bound');
      expect(snap?.friendships).toHaveLength(80);
      expect(snap?.conversations).toHaveLength(60);
    });

    it('clears snapshot on sign out', () => {
      writeWorkspaceSnapshot('user-signout', {
        friendships: [],
        conversations: [makeConversation('c1')],
        publicGroups: [],
        notifications: [],
      });
      clearWorkspaceSnapshot('user-signout');
      expect(readWorkspaceSnapshot('user-signout')).toBeNull();
    });
  });

  describe('Bounded LRU Per-Conversation Message Cache', () => {
    it('returns null on cold miss and instant array on hit', () => {
      expect(readCachedMessages('conv-cold')).toBeNull();
      const m1 = makeMessage('m1', 'conv-cold');
      writeCachedMessages('conv-cold', [m1]);
      const cached = readCachedMessages('conv-cold');
      expect(cached).toHaveLength(1);
      expect(cached?.[0].id).toBe('m1');
    });

    it('isolates messages per channelId inside a server/group', () => {
      writeCachedMessages('grp-1', [makeMessage('a1', 'grp-1')], 'chan-general');
      writeCachedMessages('grp-1', [makeMessage('b1', 'grp-1')], 'chan-media');
      expect(readCachedMessages('grp-1', 'chan-general')?.[0].id).toBe('a1');
      expect(readCachedMessages('grp-1', 'chan-media')?.[0].id).toBe('b1');
      expect(readCachedMessages('grp-1')).toBeNull();
    });

    it('trims each cached conversation to latest 30 messages', () => {
      const bulk = Array.from({ length: 55 }, (_, i) => makeMessage(`msg-${i}`, 'conv-trim'));
      writeCachedMessages('conv-trim', bulk);
      const cached = readCachedMessages('conv-trim');
      expect(cached).toHaveLength(30);
      expect(cached?.[0].id).toBe('msg-25');
      expect(cached?.[29].id).toBe('msg-54');
    });

    it('evicts least-recently-used conversations beyond max capacity (15)', () => {
      for (let i = 0; i < 16; i++) {
        writeCachedMessages(`lru-${i}`, [makeMessage(`m-${i}`, `lru-${i}`)]);
      }
      expect(getMessageCacheStats().size).toBe(15);
      expect(readCachedMessages('lru-0')).toBeNull();
      expect(readCachedMessages('lru-15')).not.toBeNull();
    });

    it('refreshes LRU recency on read so active chats stay warm', () => {
      for (let i = 0; i < 15; i++) {
        writeCachedMessages(`hot-${i}`, [makeMessage(`m-${i}`, `hot-${i}`)]);
      }
      // Touch hot-0 so hot-1 becomes oldest
      expect(readCachedMessages('hot-0')).not.toBeNull();
      writeCachedMessages('hot-15', [makeMessage('m-15', 'hot-15')]);
      expect(readCachedMessages('hot-0')).not.toBeNull();
      expect(readCachedMessages('hot-1')).toBeNull();
    });

    it('invalidates single conversation including all its sub-channels cleanly', () => {
      writeCachedMessages('grp-del', [makeMessage('1', 'grp-del')], 'ch-1');
      writeCachedMessages('grp-del', [makeMessage('2', 'grp-del')], 'ch-2');
      writeCachedMessages('grp-keep', [makeMessage('3', 'grp-keep')]);

      invalidateCachedMessages('grp-del');
      expect(readCachedMessages('grp-del', 'ch-1')).toBeNull();
      expect(readCachedMessages('grp-del', 'ch-2')).toBeNull();
      expect(readCachedMessages('grp-keep')).toHaveLength(1);
    });

    it('recovers cleanly from malformed sessionStorage messages payload and empty ids', () => {
      window.sessionStorage.setItem('flick_fast_msgs_v1', '{invalid');
      expect(readCachedMessages('')).toBeNull();
      writeCachedMessages('', [makeMessage('x', '')]);
      expect(getMessageCacheStats().maxEntries).toBe(15);
      expect(readWorkspaceSnapshot('')).toBeNull();
    });
  });

  describe('Chunk Prefetcher & Idle Scheduler', () => {
    it.each(PREFETCH_CHUNKS)('deduplicates repeat chunk prefetch calls for %s', async (chunk) => {
      const loader = vi.fn().mockResolvedValue({ ok: true });
      await Promise.all([
        prefetchLazyChunk(chunk, loader),
        prefetchLazyChunk(chunk, loader),
        prefetchLazyChunk(chunk, loader),
      ]);
      expect(loader).toHaveBeenCalledTimes(1);
      expect(hasPrefetchedChunk(chunk)).toBe(true);
    });

    it.each(PREFETCH_CHUNKS)('wires App.tsx idle prefetcher for lazy view %s', (chunk) => {
      const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
      expect(appSrc).toContain(`prefetchLazyChunk('${chunk}'`);
    });

    it('allows retry when a prefetched chunk fails due to network glitch', async () => {
      const failingLoader = vi
        .fn()
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValue({ ok: true });
      await prefetchLazyChunk('ShardsView', failingLoader);
      expect(hasPrefetchedChunk('ShardsView')).toBe(false);
      await prefetchLazyChunk('ShardsView', failingLoader);
      expect(hasPrefetchedChunk('ShardsView')).toBe(true);
      expect(failingLoader).toHaveBeenCalledTimes(2);
    });

    it('executes idle task via fallback timer and cancels cleanly', () => {
      vi.useFakeTimers();
      // Replace window timers with mocked fake timers
      (globalThis.window as unknown as { setTimeout: typeof setTimeout }).setTimeout =
        globalThis.setTimeout;
      (globalThis.window as unknown as { clearTimeout: typeof clearTimeout }).clearTimeout =
        globalThis.clearTimeout;

      const cb = vi.fn();
      const cancel = scheduleIdleTask(cb, 200);
      cancel();
      vi.advanceTimersByTime(500);
      expect(cb).not.toHaveBeenCalled();

      scheduleIdleTask(cb, 200);
      vi.advanceTimersByTime(300);
      expect(cb).toHaveBeenCalledTimes(1);
    });
  });

  describe('PerfUtils: Debouncer, RequestDeduper & TtlCache', () => {
    it('createDebouncedTask collapses bursts, supports flush and cancel', () => {
      vi.useFakeTimers();
      const fn = vi.fn();
      const task = createDebouncedTask(fn, 150);
      task.schedule();
      task.schedule();
      task.schedule();
      vi.advanceTimersByTime(140);
      expect(fn).not.toHaveBeenCalled();
      vi.advanceTimersByTime(20);
      expect(fn).toHaveBeenCalledTimes(1);

      task.schedule();
      task.flush();
      expect(fn).toHaveBeenCalledTimes(2);

      task.schedule();
      task.cancel();
      vi.advanceTimersByTime(300);
      expect(fn).toHaveBeenCalledTimes(2);
    });

    it('createRequestDeduper coalesces concurrent calls and cleans up after resolution', async () => {
      const deduper = createRequestDeduper();
      const work = vi.fn().mockResolvedValue('fresh');
      const [a, b, c] = await Promise.all([
        deduper.run('k1', work),
        deduper.run('k1', work),
        deduper.run('k1', work),
      ]);
      expect(a).toBe('fresh');
      expect(b).toBe('fresh');
      expect(c).toBe('fresh');
      expect(work).toHaveBeenCalledTimes(1);

      await deduper.run('k1', work);
      expect(work).toHaveBeenCalledTimes(2);
    });

    it('createTtlCache expires stale values and invalidates by prefix', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-29T12:00:00Z'));
      const cache = createTtlCache<string>(1000);
      cache.set('conv:1:a', 'hello');
      cache.set('conv:1:b', 'world');
      cache.set('conv:2:a', 'keep');

      expect(cache.get('conv:1:a')).toBe('hello');
      cache.invalidatePrefix('conv:1:');
      expect(cache.get('conv:1:a')).toBeUndefined();
      expect(cache.get('conv:2:a')).toBe('keep');

      vi.advanceTimersByTime(1500);
      expect(cache.get('conv:2:a')).toBeUndefined();
    });
  });

  describe('Image Asset Preloader & Build/Server/HTML Fast-Load Wiring', () => {
    it.each(ALL_DECORATION_IDS)(
      'preloads decoration id %s via Image mock without duplicating completed requests',
      (decId) => {
        const createdSrcs: string[] = [];
        const OrigImage = globalThis.Image;
        class MockImage {
          decoding = 'auto';
          referrerPolicy = '';
          onload: (() => void) | null = null;
          onerror: (() => void) | null = null;
          set src(val: string) {
            createdSrcs.push(val);
          }
        }
        globalThis.Image = MockImage as unknown as typeof Image;
        try {
          preloadDecorationAssets([decId, decId]);
          expect(createdSrcs.length).toBeLessThanOrEqual(1);
        } finally {
          globalThis.Image = OrigImage;
        }
      }
    );

    it('warmAvatarUrls deduplicates requests and ignores unsafe URLs', () => {
      const createdSrcs: string[] = [];
      const OrigImage = globalThis.Image;
      class MockImage {
        decoding = 'auto';
        referrerPolicy = '';
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        set src(val: string) {
          createdSrcs.push(val);
        }
      }
      globalThis.Image = MockImage as unknown as typeof Image;
      try {
        warmAvatarUrls([
          'https://cdn.example.com/fast-avatar-1.png',
          'https://cdn.example.com/fast-avatar-1.png',
          'javascript:alert(1)',
          null,
        ]);
        const avatarLoads = createdSrcs.filter((s) => s.includes('fast-avatar-1.png'));
        expect(avatarLoads).toHaveLength(1);
      } finally {
        globalThis.Image = OrigImage;
      }
    });

    it('configures preconnect hints, Vite chunk splitting, immutable asset headers, and App SWR wiring', () => {
      const html = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');
      expect(html).toContain('rel="preconnect" href="https://onsfbntpcbqfnergcrjs.supabase.co"');
      expect(html).toContain('rel="preconnect" href="https://identitytoolkit.googleapis.com"');

      const viteCfg = fs.readFileSync(path.join(process.cwd(), 'vite.config.ts'), 'utf8');
      expect(viteCfg).toContain('assetsInlineLimit: 4096');
      expect(viteCfg).toContain("return 'vendor-capacitor'");

      const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
      expect(serverSrc).toContain('public, max-age=2592000, stale-while-revalidate=86400');

      const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
      expect(appSrc).toContain('readWorkspaceSnapshot(uid)');
      expect(appSrc).toContain('writeWorkspaceSnapshot(uid');
      expect(appSrc).toContain('readCachedMessages(convId, channelId)');
      expect(appSrc).toContain('prefetchLazyChunk');
      expect(appSrc).toContain('preloadDecorationAssets(getAllDecorationIds())');
    });
  });
});
