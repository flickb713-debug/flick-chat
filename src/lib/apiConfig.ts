import { Capacitor } from '@capacitor/core';

const DEFAULT_NATIVE_API_BASE_URL =
  'https://ais-pre-to4rkbhprtekdgk4ou2wmv-402179108700.asia-northeast1.run.app';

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

export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getApiBaseUrl(): string {
  const configured = normalizeBaseUrl(
    import.meta.env.VITE_API_BASE_URL as string | undefined
  );
  if (configured) return configured;

  if (isNativeApp()) {
    return DEFAULT_NATIVE_API_BASE_URL;
  }

  return '';
}

export function resolveApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const baseUrl = getApiBaseUrl();
  return baseUrl ? `${baseUrl}${normalizedPath}` : normalizedPath;
}
