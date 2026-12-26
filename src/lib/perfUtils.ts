export interface DebouncedTask {
  schedule: () => void;
  flush: () => void;
  cancel: () => void;
}

/**
 * Creates a debounced task scheduler with explicit `schedule`, `flush`, and `cancel`
 * lifecycle controls so React effects can cleanly prevent leaked timers on unmount.
 */
export function createDebouncedTask(fn: () => void, delayMs: number): DebouncedTask {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending = false;

  const cancel = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    pending = false;
  };

  const flush = () => {
    if (!pending) return;
    cancel();
    fn();
  };

  const schedule = () => {
    if (timer !== null) {
      clearTimeout(timer);
    }
    pending = true;
    timer = setTimeout(() => {
      timer = null;
      pending = false;
      fn();
    }, Math.max(0, delayMs));
  };

  return { schedule, flush, cancel };
}

export interface RequestDeduper {
  run: <T>(key: string, fn: () => Promise<T>) => Promise<T>;
  clear: (key?: string) => void;
}

/**
 * Coalesces concurrent in-flight async calls sharing the same cache key into a single
 * network request, cleaning up automatically once settled.
 */
export function createRequestDeduper(): RequestDeduper {
  const inflight = new Map<string, Promise<unknown>>();

  return {
    run<T>(key: string, fn: () => Promise<T>): Promise<T> {
      const existing = inflight.get(key) as Promise<T> | undefined;
      if (existing) return existing;

      const promise = Promise.resolve()
        .then(fn)
        .finally(() => {
          if (inflight.get(key) === promise) {
            inflight.delete(key);
          }
        });

      inflight.set(key, promise);
      return promise;
    },

    clear(key?: string) {
      if (typeof key === 'string') {
        inflight.delete(key);
      } else {
        inflight.clear();
      }
    },
  };
}

export interface TtlCache<T> {
  get: (key: string) => T | undefined;
  set: (key: string, value: T, ttlMs?: number) => void;
  invalidate: (key: string) => void;
  invalidatePrefix: (prefix: string) => void;
  clear: () => void;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

/**
 * Lightweight bounded TTL cache for workspace profiles, feeds, and coin/shop snapshots.
 */
export function createTtlCache<T>(defaultTtlMs = 30_000): TtlCache<T> {
  const store = new Map<string, CacheEntry<T>>();

  return {
    get(key: string): T | undefined {
      const entry = store.get(key);
      if (!entry) return undefined;
      if (Date.now() > entry.expiresAt) {
        store.delete(key);
        return undefined;
      }
      return entry.value;
    },

    set(key: string, value: T, ttlMs?: number) {
      const ttl = Math.max(0, ttlMs ?? defaultTtlMs);
      store.set(key, {
        value,
        expiresAt: Date.now() + ttl,
      });
    },

    invalidate(key: string) {
      store.delete(key);
    },

    invalidatePrefix(prefix: string) {
      for (const key of store.keys()) {
        if (key.startsWith(prefix)) {
          store.delete(key);
        }
      }
    },

    clear() {
      store.clear();
    },
  };
}
