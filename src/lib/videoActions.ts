import { buildAuthenticatedMediaStreamUrl } from '../services/flickApi';
import { getFreshFirebaseIdToken } from './supabase';
import { isSafeMediaUrl } from './validation';

export interface VideoActionResult {
  ok: boolean;
  cancelled?: boolean;
  message: string;
}

function sanitizeDownloadFilename(rawName?: string | null): string {
  const cleaned = (rawName || 'flick-video.mp4')
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  if (!cleaned) return 'flick-video.mp4';
  if (!/\.(mp4|m4v|webm|mov)$/i.test(cleaned)) {
    return `${cleaned}.mp4`;
  }
  return cleaned;
}

/**
 * Shares a video using the native Android/Web Share sheet when available,
 * falling back to copying the valid shareable URL to the clipboard.
 */
export async function shareVideoMedia(options: {
  url: string;
  title?: string | null;
  fileName?: string | null;
}): Promise<VideoActionResult> {
  const safeUrl = options.url?.trim() || '';
  if (!safeUrl || !isSafeMediaUrl(safeUrl) || safeUrl.startsWith('storage://')) {
    return { ok: false, message: 'A valid shareable video link is not ready yet.' };
  }

  const title = (options.title || options.fileName || 'FLICK CHAT Video').trim();
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;

  if (nav && typeof nav.share === 'function') {
    try {
      await nav.share({
        title,
        text: title,
        url: safeUrl,
      });
      return { ok: true, message: 'Video shared.' };
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return { ok: true, cancelled: true, message: '' };
      }
      // Fall through to clipboard fallback when native share rejects
    }
  }

  if (nav?.clipboard && typeof nav.clipboard.writeText === 'function') {
    try {
      await nav.clipboard.writeText(safeUrl);
      return { ok: true, message: 'Video link copied to share.' };
    } catch {
      return { ok: false, message: 'Could not copy video link. Please try again.' };
    }
  }

  return { ok: false, message: 'Sharing is not supported on this device.' };
}

/**
 * Saves a video to the user's device.
 * Prefers the authenticated `/api/media/stream?download=1` proxy for private
 * storage objects (avoiding CORS blocks), then falls back to direct blob fetch.
 */
export async function saveVideoToDevice(options: {
  url: string;
  storageRef?: string | null;
  fileName?: string | null;
  signal?: AbortSignal;
}): Promise<VideoActionResult> {
  const fileName = sanitizeDownloadFilename(options.fileName);
  const safeUrl = options.url?.trim() || '';

  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return { ok: false, message: 'Saving videos is unavailable in this environment.' };
  }

  const triggerBlobDownload = (blob: Blob) => {
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = fileName;
    link.rel = 'noopener noreferrer';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // Ignore cleanup errors
      }
    }, 1500);
  };

  // 1. Authenticated streaming proxy download for private storage objects
  if (options.storageRef) {
    const proxyUrl = buildAuthenticatedMediaStreamUrl(options.storageRef, {
      download: true,
      fileName,
    });
    if (proxyUrl) {
      try {
        const token = await getFreshFirebaseIdToken().catch(() => null);
        const headers: Record<string, string> = {};
        if (token) headers.Authorization = `Bearer ${token}`;
        const res = await fetch(proxyUrl, {
          method: 'GET',
          headers,
          signal: options.signal,
        });
        if (res.ok) {
          const blob = await res.blob();
          if (blob.size > 0) {
            triggerBlobDownload(blob);
            return { ok: true, message: `Saved ${fileName}.` };
          }
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') {
          return { ok: false, cancelled: true, message: 'Save cancelled.' };
        }
        // Continue to direct signed URL download fallback
      }
    }
  }

  if (!safeUrl || !isSafeMediaUrl(safeUrl) || safeUrl.startsWith('storage://')) {
    return { ok: false, message: 'Video URL is expired or unavailable. Retry playback first.' };
  }

  // 2. Direct blob fetch from signed URL
  try {
    const res = await fetch(safeUrl, { method: 'GET', signal: options.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const blob = await res.blob();
    if (blob.size <= 0) {
      throw new Error('Empty file');
    }
    triggerBlobDownload(blob);
    return { ok: true, message: `Saved ${fileName}.` };
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') {
      return { ok: false, cancelled: true, message: 'Save cancelled.' };
    }
    // 3. Last-resort browser download trigger (safe anchor without window.open)
    try {
      const link = document.createElement('a');
      link.href = safeUrl;
      link.download = fileName;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      link.remove();
      return { ok: true, message: `Download started for ${fileName}.` };
    } catch {
      return { ok: false, message: 'Unable to save video. Check storage permissions and connection.' };
    }
  }
}
