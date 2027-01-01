import type { CoinBalanceSnapshot } from '../types/flick';

const COIN_CACHE_PREFIX = 'flick_coin_balance_v1:';
const memoryCache = new Map<string, CoinBalanceSnapshot>();
const inFlightRequests = new Map<string, Promise<CoinBalanceSnapshot>>();
const subscribers = new Map<string, Set<(snapshot: CoinBalanceSnapshot) => void>>();

function notify(userId: string, snapshot: CoinBalanceSnapshot): void {
  const subs = subscribers.get(userId);
  if (!subs) return;
  for (const listener of subs) {
    try {
      listener(snapshot);
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function subscribeCoinSnapshot(
  userId: string,
  listener: (snapshot: CoinBalanceSnapshot) => void
): () => void {
  if (!userId) return () => {};
  let set = subscribers.get(userId);
  if (!set) {
    set = new Set();
    subscribers.set(userId, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
    if (set && set.size === 0) {
      subscribers.delete(userId);
    }
  };
}

export function readCachedCoinSnapshot(userId: string | null | undefined): CoinBalanceSnapshot | null {
  if (!userId) return null;
  const mem = memoryCache.get(userId);
  if (mem) return mem;

  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(`${COIN_CACHE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CoinBalanceSnapshot> | null;
    if (!parsed || typeof parsed.balance !== 'number' || !Number.isFinite(parsed.balance)) {
      return null;
    }
    // Cached balances start as unconfirmed (syncing / stale until server verifies)
    const snapshot: CoinBalanceSnapshot = {
      userId,
      balance: Math.max(0, Math.floor(parsed.balance)),
      shards: typeof parsed.shards === 'number' && Number.isFinite(parsed.shards) ? Math.max(0, Math.floor(parsed.shards)) : 0,
      confirmed: false,
      syncing: false,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date(0).toISOString(),
      source: 'cache',
    };
    memoryCache.set(userId, snapshot);
    return snapshot;
  } catch {
    return null;
  }
}

export function writeCachedCoinSnapshot(snapshot: CoinBalanceSnapshot): CoinBalanceSnapshot {
  const safe: CoinBalanceSnapshot = {
    ...snapshot,
    balance: Math.max(0, Math.floor(snapshot.balance)),
    shards: Math.max(0, Math.floor(snapshot.shards)),
  };
  memoryCache.set(snapshot.userId, safe);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(
        `${COIN_CACHE_PREFIX}${snapshot.userId}`,
        JSON.stringify({
          userId: safe.userId,
          balance: safe.balance,
          shards: safe.shards,
          updatedAt: safe.updatedAt,
        })
      );
    }
  } catch {
    // Ignore storage quota errors
  }
  notify(snapshot.userId, safe);
  return safe;
}

export function recordConfirmedCoinBalance(
  userId: string,
  balance: number,
  options?: {
    shards?: number;
    source?: CoinBalanceSnapshot['source'];
    updatedAt?: string;
  }
): CoinBalanceSnapshot {
  const prev = memoryCache.get(userId) ?? readCachedCoinSnapshot(userId);
  const incomingTime = options?.updatedAt ? Date.parse(options.updatedAt) : Date.now();
  const prevTime = prev?.updatedAt ? Date.parse(prev.updatedAt) : 0;

  // Monotonic guard: never let an older background fetch revert a newer confirmed transaction or realtime event
  if (
    prev?.confirmed &&
    options?.source !== 'transaction' &&
    options?.source !== 'realtime' &&
    Number.isFinite(incomingTime) &&
    Number.isFinite(prevTime) &&
    incomingTime < prevTime
  ) {
    return prev;
  }

  return writeCachedCoinSnapshot({
    userId,
    balance: Math.max(0, Math.floor(Number.isFinite(balance) ? balance : 0)),
    shards:
      typeof options?.shards === 'number' && Number.isFinite(options.shards)
        ? Math.max(0, Math.floor(options.shards))
        : prev?.shards ?? 0,
    confirmed: true,
    syncing: false,
    updatedAt: options?.updatedAt || new Date().toISOString(),
    source: options?.source || 'fast_balance',
  });
}

export function recordConfirmedShardBalance(
  userId: string,
  shards: number,
  options?: {
    source?: CoinBalanceSnapshot['source'];
    updatedAt?: string;
  }
): CoinBalanceSnapshot {
  const prev = memoryCache.get(userId) ?? readCachedCoinSnapshot(userId);
  return writeCachedCoinSnapshot({
    userId,
    balance: prev?.balance ?? 0,
    shards: Math.max(0, Math.floor(Number.isFinite(shards) ? shards : 0)),
    confirmed: prev?.confirmed ?? true,
    syncing: false,
    updatedAt: options?.updatedAt || new Date().toISOString(),
    source: options?.source || 'realtime',
  });
}

export function clearCachedCoinSnapshot(userId?: string): void {
  if (userId) {
    memoryCache.delete(userId);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(`${COIN_CACHE_PREFIX}${userId}`);
      }
    } catch {
      // Ignore
    }
    return;
  }
  memoryCache.clear();
}

/**
 * Deduplicates simultaneous coin balance requests for the same user.
 * Marks snapshot as `syncing: true` immediately without ever forging `confirmed: true`.
 */
export function dedupeCoinBalanceRefresh(
  userId: string,
  fetcher: () => Promise<{ balance: number; shards?: number; updatedAt?: string }>
): Promise<CoinBalanceSnapshot> {
  const existing = inFlightRequests.get(userId);
  if (existing) return existing;

  const prev = readCachedCoinSnapshot(userId);
  if (prev) {
    const syncingSnap: CoinBalanceSnapshot = { ...prev, syncing: true };
    memoryCache.set(userId, syncingSnap);
    notify(userId, syncingSnap);
  }

  const run = fetcher()
    .then((res) =>
      recordConfirmedCoinBalance(userId, res.balance, {
        shards: res.shards,
        updatedAt: res.updatedAt || new Date().toISOString(),
        source: 'fast_balance',
      })
    )
    .catch((err) => {
      const current = memoryCache.get(userId);
      if (current) {
        const settled: CoinBalanceSnapshot = { ...current, syncing: false };
        memoryCache.set(userId, settled);
        notify(userId, settled);
      }
      throw err;
    })
    .finally(() => {
      inFlightRequests.delete(userId);
    });

  inFlightRequests.set(userId, run);
  return run;
}

export function resetCoinCacheForTests(): void {
  memoryCache.clear();
  inFlightRequests.clear();
  subscribers.clear();
}
