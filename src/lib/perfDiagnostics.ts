/**
 * Development Performance Diagnostics for FLICK CHAT
 * Tracks slow API/DB calls, repeated API calls, duplicate Realtime events,
 * expensive renders, failed navigations, and image load errors without polluting production UI.
 */

export interface PerfApiMetric {
  key: string;
  durationMs: number;
  status: 'ok' | 'error' | 'cache_hit' | 'deduped';
  at: number;
}

export interface PerfSnapshot {
  slowApiCalls: PerfApiMetric[];
  repeatedApiCalls: Record<string, number>;
  duplicateRealtimeEvents: number;
  realtimeEventsByTable: Record<string, number>;
  slowRenders: Array<{ component: string; durationMs: number; at: number }>;
  failedNavigations: Array<{ target: string; reason: string; at: number }>;
  failedImages: Array<{ src: string; kind?: string; at: number }>;
  apiCounts: Record<string, number>;
  cacheHits: number;
  dedupedCalls: number;
}

const SLOW_API_THRESHOLD_MS = 180;
const SLOW_RENDER_THRESHOLD_MS = 24;
const REPEAT_WINDOW_MS = 1500;
const REALTIME_DEDUPE_WINDOW_MS = 800;

class PerfDiagnosticsStore {
  private slowApiCalls: PerfApiMetric[] = [];
  private apiCounts = new Map<string, number>();
  private recentCallTimes = new Map<string, number[]>();
  private repeatedApiCalls = new Map<string, number>();
  private recentRealtimeKeys = new Map<string, number>();
  private realtimeEventsByTable = new Map<string, number>();
  private duplicateRealtimeEvents = 0;
  private slowRenders: Array<{ component: string; durationMs: number; at: number }> = [];
  private failedNavigations: Array<{ target: string; reason: string; at: number }> = [];
  private failedImages: Array<{ src: string; kind?: string; at: number }> = [];
  private cacheHits = 0;
  private dedupedCalls = 0;

  private isEnabled(): boolean {
    if (typeof import.meta !== 'undefined' && import.meta.env) {
      if (import.meta.env.DEV || import.meta.env.MODE === 'test') return true;
    }
    return typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production';
  }

  recordApiCall(
    key: string,
    durationMs: number,
    status: PerfApiMetric['status'] = 'ok'
  ): void {
    if (!this.isEnabled()) return;
    const now = Date.now();
    this.apiCounts.set(key, (this.apiCounts.get(key) ?? 0) + 1);

    if (status === 'cache_hit') {
      this.cacheHits += 1;
      return;
    }
    if (status === 'deduped') {
      this.dedupedCalls += 1;
      return;
    }

    const windowTimestamps = (this.recentCallTimes.get(key) ?? []).filter(
      (ts) => now - ts <= REPEAT_WINDOW_MS
    );
    windowTimestamps.push(now);
    this.recentCallTimes.set(key, windowTimestamps);
    if (windowTimestamps.length > 1) {
      this.repeatedApiCalls.set(key, (this.repeatedApiCalls.get(key) ?? 0) + 1);
    }

    if (durationMs >= SLOW_API_THRESHOLD_MS) {
      this.slowApiCalls.push({ key, durationMs: Math.round(durationMs), status, at: now });
      if (this.slowApiCalls.length > 100) this.slowApiCalls.shift();
    }
  }

  recordCacheHit(key: string): void {
    this.recordApiCall(key, 0, 'cache_hit');
  }

  /**
   * Records a Realtime event and returns true when it is a burst duplicate within the dedupe window.
   */
  recordRealtimeEvent(table: string, eventKey: string): boolean {
    const now = Date.now();
    this.realtimeEventsByTable.set(table, (this.realtimeEventsByTable.get(table) ?? 0) + 1);
    const fullKey = `${table}:${eventKey}`;
    const prev = this.recentRealtimeKeys.get(fullKey);
    this.recentRealtimeKeys.set(fullKey, now);

    // Trim stale keys occasionally
    if (this.recentRealtimeKeys.size > 400) {
      for (const [k, ts] of this.recentRealtimeKeys.entries()) {
        if (now - ts > REALTIME_DEDUPE_WINDOW_MS * 4) {
          this.recentRealtimeKeys.delete(k);
        }
      }
    }

    if (prev !== undefined && now - prev < REALTIME_DEDUPE_WINDOW_MS) {
      this.duplicateRealtimeEvents += 1;
      return true;
    }
    return false;
  }

  recordRenderCost(component: string, durationMs: number): void {
    if (!this.isEnabled() || durationMs < SLOW_RENDER_THRESHOLD_MS) return;
    this.slowRenders.push({
      component,
      durationMs: Math.round(durationMs * 10) / 10,
      at: Date.now(),
    });
    if (this.slowRenders.length > 80) this.slowRenders.shift();
  }

  recordNavigationFailure(target: string, reason: string): void {
    this.failedNavigations.push({ target, reason, at: Date.now() });
    if (this.failedNavigations.length > 40) this.failedNavigations.shift();
  }

  recordImageFailure(src: string, kind?: string): void {
    this.failedImages.push({ src: src.slice(0, 160), kind, at: Date.now() });
    if (this.failedImages.length > 60) this.failedImages.shift();
  }

  async measureAsync<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
    try {
      const res = await fn();
      const end = typeof performance !== 'undefined' ? performance.now() : Date.now();
      this.recordApiCall(key, end - start, 'ok');
      return res;
    } catch (err) {
      const end = typeof performance !== 'undefined' ? performance.now() : Date.now();
      this.recordApiCall(key, end - start, 'error');
      throw err;
    }
  }

  getSnapshot(): PerfSnapshot {
    return {
      slowApiCalls: [...this.slowApiCalls],
      repeatedApiCalls: Object.fromEntries(this.repeatedApiCalls.entries()),
      duplicateRealtimeEvents: this.duplicateRealtimeEvents,
      realtimeEventsByTable: Object.fromEntries(this.realtimeEventsByTable.entries()),
      slowRenders: [...this.slowRenders],
      failedNavigations: [...this.failedNavigations],
      failedImages: [...this.failedImages],
      apiCounts: Object.fromEntries(this.apiCounts.entries()),
      cacheHits: this.cacheHits,
      dedupedCalls: this.dedupedCalls,
    };
  }

  reset(): void {
    this.slowApiCalls = [];
    this.apiCounts.clear();
    this.recentCallTimes.clear();
    this.repeatedApiCalls.clear();
    this.recentRealtimeKeys.clear();
    this.realtimeEventsByTable.clear();
    this.duplicateRealtimeEvents = 0;
    this.slowRenders = [];
    this.failedNavigations = [];
    this.failedImages = [];
    this.cacheHits = 0;
    this.dedupedCalls = 0;
  }
}

export const perfDiagnostics = new PerfDiagnosticsStore();

if (typeof window !== 'undefined' && import.meta.env?.DEV) {
  (window as Window & { __FLICK_PERF__?: PerfDiagnosticsStore }).__FLICK_PERF__ = perfDiagnostics;
}
