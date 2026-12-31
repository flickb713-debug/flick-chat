export interface RuntimeMetricsSnapshot {
  totalRequests: number;
  totalErrors5xx: number;
  totalAuthDenied401: number;
  totalForbidden403: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  maxLatencyMs: number;
  uptimeSeconds: number;
  recentSampleCount: number;
  routes: Array<{ path: string; count: number; avgMs: number; errors: number }>;
}

const MAX_SAMPLES = 250;
const recentDurations: number[] = [];
let totalRequests = 0;
let totalErrors5xx = 0;
let totalAuthDenied401 = 0;
let totalForbidden403 = 0;

const routeStats = new Map<string, { count: number; totalMs: number; errors: number }>();

export function recordApiRequestMetric(routePath: string, statusCode: number, durationMs: number): void {
  totalRequests += 1;
  if (statusCode >= 500) totalErrors5xx += 1;
  else if (statusCode === 401) totalAuthDenied401 += 1;
  else if (statusCode === 403) totalForbidden403 += 1;

  const cleanDuration = Math.max(0, Math.round(durationMs));
  recentDurations.push(cleanDuration);
  if (recentDurations.length > MAX_SAMPLES) {
    recentDurations.shift();
  }

  const normalizedRoute = routePath
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '/:id')
    .split('?')[0]
    .slice(0, 80);

  if (routeStats.size > 150 && !routeStats.has(normalizedRoute)) {
    const oldestKey = routeStats.keys().next().value;
    if (oldestKey) routeStats.delete(oldestKey);
  }
  const existing = routeStats.get(normalizedRoute) ?? { count: 0, totalMs: 0, errors: 0 };
  existing.count += 1;
  existing.totalMs += cleanDuration;
  if (statusCode >= 500) existing.errors += 1;
  routeStats.set(normalizedRoute, existing);
}

export function getRuntimeMetricsSnapshot(): RuntimeMetricsSnapshot {
  const sorted = [...recentDurations].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const avgLatencyMs = sorted.length > 0 ? Math.round(sum / sorted.length) : 0;
  const p95Index = sorted.length > 0 ? Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95)) : 0;
  const p95LatencyMs = sorted.length > 0 ? sorted[p95Index] : 0;
  const maxLatencyMs = sorted.length > 0 ? sorted[sorted.length - 1] : 0;

  const routes = Array.from(routeStats.entries())
    .map(([path, stat]) => ({
      path,
      count: stat.count,
      avgMs: stat.count > 0 ? Math.round(stat.totalMs / stat.count) : 0,
      errors: stat.errors,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 15);

  return {
    totalRequests,
    totalErrors5xx,
    totalAuthDenied401,
    totalForbidden403,
    avgLatencyMs,
    p95LatencyMs,
    maxLatencyMs,
    uptimeSeconds: Math.round(process.uptime()),
    recentSampleCount: sorted.length,
    routes,
  };
}
