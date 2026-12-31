export interface AnnouncementRecord {
  id: string;
  title: string;
  body?: string;
  description?: string | null;
  version?: string | null;
  download_url?: string | null;
  category?: string;
  status?: 'draft' | 'published' | 'archived';
  is_active?: boolean;
  published_at?: string | null;
  notification_sent_at?: string | null;
  notification_sent_count?: number;
  notification_idempotency_key?: string | null;
  created_at?: string;
  updated_at?: string;
}

/**
 * Strictly validates an external announcement download URL.
 * Only http:// and https:// URLs with a non-empty hostname are allowed.
 * Blocks javascript:, data:, file:, vbscript:, blob:, and malformed links.
 */
export function isValidAnnouncementDownloadUrl(raw: string | null | undefined): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (!parsed.hostname || parsed.hostname.length < 2) return false;
    return true;
  } catch {
    return false;
  }
}

export function normalizeAnnouncementText(a: AnnouncementRecord): {
  title: string;
  description: string;
  version: string;
  downloadUrl: string;
} {
  return {
    title: (a.title || '').trim(),
    description: (a.description || a.body || '').trim(),
    version: (a.version || '').trim(),
    downloadUrl: (a.download_url || '').trim(),
  };
}
