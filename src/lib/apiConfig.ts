import { Capacitor } from '@capacitor/core';

const AI_STUDIO_PREVIEW_HOST_RE = /^ais-(dev|pre)-.*\.run\.app$/i;

function normalizeBaseUrl(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
    }
  } catch {
    // Ignore malformed base URL
  }
  return '';
}

export function isAiStudioPreviewUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return AI_STUDIO_PREVIEW_HOST_RE.test(parsed.hostname);
  } catch {
    return false;
  }
}

export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getApiBaseUrl(): string {
  const normalized = normalizeBaseUrl(import.meta.env.VITE_API_BASE_URL as string | undefined);
  if (!normalized) return '';
  if (isNativeApp() && isAiStudioPreviewUrl(normalized)) {
    return '';
  }
  return normalized;
}

export function resolveApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const baseUrl = getApiBaseUrl();
  if (baseUrl) {
    return `${baseUrl}${normalizedPath}`;
  }
  if (isNativeApp()) {
    throw new Error(
      'Backend API URL is not configured for Android. Set VITE_API_BASE_URL to your EthioDeploy backend URL before building the APK.'
    );
  }
  return normalizedPath;
}

export function formatNetworkFetchError(err: unknown, contextLabel = 'FLICK CHAT backend'): string {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'You appear to be offline. Check your internet connection and tap Retry.';
  }

  const rawMsg = err instanceof Error ? err.message : String(err ?? '');
  const lower = rawMsg.toLowerCase();

  if (err instanceof Error && err.name === 'AbortError') {
    return `Connection to ${contextLabel} timed out. Check your internet and try again.`;
  }

  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('load failed') ||
    lower.includes('err_connection') ||
    lower.includes('err_name_not_resolved')
  ) {
    const configuredBase = getApiBaseUrl();
    if (isNativeApp() && !configuredBase) {
      return 'Android APK backend URL is missing or invalid. Rebuild with production VITE_API_BASE_URL (not an AI Studio preview link).';
    }
    if (configuredBase) {
      return `Unable to reach ${contextLabel} (${configuredBase}). Check your internet or server status and tap Retry.`;
    }
    return `Unable to reach ${contextLabel}. Check your connection or backend configuration and tap Retry.`;
  }

  return rawMsg || `Unable to reach ${contextLabel}.`;
}

export async function apiFetchWithRetry(
  path: string,
  init: RequestInit = {},
  options?: {
    retries?: number;
    retryDelayMs?: number;
    timeoutMs?: number;
    contextLabel?: string;
  }
): Promise<Response> {
  const url = resolveApiUrl(path);
  const method = (init.method ?? 'GET').toUpperCase();
  const maxRetries = options?.retries ?? (method === 'GET' ? 2 : 1);
  const retryDelayMs = options?.retryDelayMs ?? 400;
  const timeoutMs = options?.timeoutMs ?? 15_000;
  const contextLabel = options?.contextLabel ?? 'FLICK CHAT backend';

  let lastError: unknown = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (init.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const controller = new AbortController();
    const onExternalAbort = () => controller.abort();
    init.signal?.addEventListener('abort', onExternalAbort, { once: true });
    const timer =
      typeof window !== 'undefined'
        ? window.setTimeout(() => controller.abort(), timeoutMs)
        : setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        ...init,
        signal: controller.signal,
      });
      if (
        attempt < maxRetries &&
        (response.status === 502 || response.status === 503 || response.status === 504)
      ) {
        await new Promise((r) => setTimeout(r, retryDelayMs * (attempt + 1)));
        continue;
      }
      return response;
    } catch (err) {
      lastError = err;
      if (init.signal?.aborted) {
        throw err;
      }
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, retryDelayMs * (attempt + 1)));
        continue;
      }
    } finally {
      clearTimeout(timer);
      init.signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  throw new Error(formatNetworkFetchError(lastError, contextLabel));
}

export async function checkBackendConnectivity(): Promise<{
  ok: boolean;
  error: string | null;
}> {
  try {
    const res = await apiFetchWithRetry(
      '/api/health',
      { method: 'GET', headers: { Accept: 'application/json' } },
      { retries: 1, timeoutMs: 10_000, contextLabel: 'FLICK CHAT backend' }
    );
    if (!res.ok) {
      return {
        ok: false,
        error: `Backend responded with HTTP ${res.status}. Verify EthioDeploy service health.`,
      };
    }
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      supabaseBridgeReady?: boolean;
    };
    if (!body.ok) {
      return { ok: false, error: 'Backend health check returned an invalid response.' };
    }
    if (body.supabaseBridgeReady === false) {
      return {
        ok: false,
        error: 'Backend database bridge is incomplete on server (check SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY).',
      };
    }
    return { ok: true, error: null };
  } catch (err) {
    return {
      ok: false,
      error: formatNetworkFetchError(err, 'FLICK CHAT backend'),
    };
  }
}
