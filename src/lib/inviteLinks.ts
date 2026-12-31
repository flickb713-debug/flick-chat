/**
 * Canonical FLICK CHAT Invite URL helpers & strict URL parser.
 * - Produces canonical production URLs (never accidental temporary dev hosts).
 * - Parses existing invite links across production, legacy flick-chat.app,
 *   current origin, and preview/local hosts while ignoring unrelated URLs.
 */

export const DEFAULT_PRODUCTION_APP_URL = 'https://flick-chat.ethiodeploy.app';

const TEMP_HOST_RE = /^(?:ais-dev-|ais-pre-|localhost\b|127\.0\.0\.1\b|0\.0\.0\.0\b)/i;

const KNOWN_INVITE_HOST_RE =
  /^(?:(?:www\.)?flick-chat\.ethiodeploy\.app|(?:www\.)?flick-chat\.app|localhost(?::\d+)?|127\.0\.0\.1(?::\d+)?|ais-(?:dev|pre)-[a-z0-9-]+\.[a-z0-9.-]+\.run\.app)$/i;

export function getCanonicalAppBaseUrl(): string {
  try {
    const envUrl =
      (typeof import.meta !== 'undefined' &&
        (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_PUBLIC_APP_URL) ||
      '';
    const trimmed = envUrl.trim().replace(/\/+$/, '');
    if (trimmed && /^https?:\/\//i.test(trimmed)) {
      const host = new URL(trimmed).host;
      if (!TEMP_HOST_RE.test(host)) {
        return trimmed;
      }
    }
  } catch {
    // Fall back to default production URL
  }
  return DEFAULT_PRODUCTION_APP_URL;
}

export function buildCanonicalInviteUrl(token: string): string {
  const clean = token.trim();
  if (!clean) return '';
  return `${getCanonicalAppBaseUrl()}/invite/${encodeURIComponent(clean)}`;
}

function isAllowedInviteHost(hostname: string, hostWithPort: string): boolean {
  if (KNOWN_INVITE_HOST_RE.test(hostname) || KNOWN_INVITE_HOST_RE.test(hostWithPort)) {
    return true;
  }
  if (typeof window !== 'undefined' && window.location?.host) {
    if (hostWithPort.toLowerCase() === window.location.host.toLowerCase()) {
      return true;
    }
  }
  try {
    const envBase = getCanonicalAppBaseUrl();
    const envHost = new URL(envBase).host.toLowerCase();
    if (hostWithPort.toLowerCase() === envHost) return true;
  } catch {
    // ignore
  }
  return false;
}

function normalizeToken(raw?: string | null): string | null {
  if (!raw) return null;
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = raw;
  }
  const clean = decoded.trim().replace(/[),.!?;:'"]+$/g, '');
  if (!/^[A-Za-z0-9_-]{3,64}$/.test(clean)) return null;
  return clean;
}

/**
 * Extracts unique, validated FLICK CHAT invite tokens from arbitrary message text.
 * Strictly ignores unrelated external URLs (e.g., YouTube, Google, GitHub, Discord).
 */
export function extractInviteTokensFromText(text?: string | null): string[] {
  if (!text || typeof text !== 'string') return [];
  const urlMatches = text.match(/https?:\/\/[^\s<>"']+/gi) ?? [];
  const seen = new Set<string>();
  const tokens: string[] = [];

  for (const rawUrl of urlMatches) {
    const stripped = rawUrl.replace(/[),.!?;:'"]+$/g, '');
    let parsed: URL;
    try {
      parsed = new URL(stripped);
    } catch {
      continue;
    }

    if (!isAllowedInviteHost(parsed.hostname, parsed.host)) {
      continue;
    }

    let candidate: string | null = null;
    const pathMatch = /^\/invite\/([^/?#]+)\/?$/i.exec(parsed.pathname);
    if (pathMatch && pathMatch[1]) {
      candidate = normalizeToken(pathMatch[1]);
    } else if (parsed.searchParams.has('invite')) {
      candidate = normalizeToken(parsed.searchParams.get('invite'));
    }

    if (candidate && !seen.has(candidate.toLowerCase())) {
      seen.add(candidate.toLowerCase());
      tokens.push(candidate);
    }
  }

  return tokens;
}

export function isStandaloneInviteMessage(
  text?: string | null,
  extractedTokens?: string[]
): boolean {
  if (!text || typeof text !== 'string') return false;
  const tokens = extractedTokens ?? extractInviteTokensFromText(text);
  if (tokens.length !== 1) return false;
  const remainder = text.replace(/https?:\/\/[^\s<>"']+/gi, '').trim();
  return remainder.length === 0;
}
