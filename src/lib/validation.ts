export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const USERNAME_REGEX = /^[A-Za-z0-9_]{3,24}$/;
export const USERNAME_SEARCH_REGEX = /^[A-Za-z0-9_]{1,24}$/;

export function sanitizeUsernameSearchQuery(raw: string): string {
  return raw
    .trim()
    .replace(/^@+/, '')
    .replace(/\s+/g, '')
    .slice(0, 24);
}

export function validateUsernameSearchQuery(raw: string): string | null {
  const cleaned = sanitizeUsernameSearchQuery(raw);
  if (!cleaned) {
    return 'Enter a username to search.';
  }
  if (!USERNAME_SEARCH_REGEX.test(cleaned)) {
    return 'Usernames can only contain English letters, numbers, and underscores.';
  }
  return null;
}

export function sanitizeUsernameInput(raw: string): {
  value: string;
  hadSpaces: boolean;
  hadInvalidChars: boolean;
} {
  const hadSpaces = /\s/.test(raw);
  const withoutSpaces = raw.replace(/\s+/g, '');
  const hadInvalidChars = /[^A-Za-z0-9_]/.test(withoutSpaces);
  const value = withoutSpaces.slice(0, 24);
  return { value, hadSpaces, hadInvalidChars };
}

export function validateUsername(raw: string): string | null {
  if (!raw) {
    return 'Enter a username (3-24 characters).';
  }
  if (/\s/.test(raw)) {
    return 'Spaces are not allowed in usernames.';
  }
  if (!/^[A-Za-z0-9_]+$/.test(raw)) {
    return 'Use only English letters, numbers, and underscores.';
  }
  if (raw.length < 3 || raw.length > 24) {
    return 'Username must be between 3 and 24 characters.';
  }
  return null;
}

export function isValidUsername(raw: string): boolean {
  return validateUsername(raw) === null;
}

export function generateUsernameCandidates(rawBase: string, count = 12): string[] {
  const cleaned = rawBase.replace(/[^A-Za-z0-9_]/g, '');
  const strippedTrailingDigits = cleaned.replace(/_?\d+$/, '');
  const stemSource = strippedTrailingDigits.length >= 2 ? strippedTrailingDigits : cleaned || 'player';
  const stem = stemSource.slice(0, 17).replace(/_+$/, '') || 'player';

  const seen = new Set<string>([cleaned.toLowerCase()]);
  const out: string[] = [];
  let attempts = 0;

  while (out.length < count && attempts < count * 8) {
    attempts += 1;
    const randNum = Math.floor(10000 + Math.random() * 89999);
    const candidate = `${stem}_${randNum}`.slice(0, 24);
    const lower = candidate.toLowerCase();
    if (!seen.has(lower) && USERNAME_REGEX.test(candidate)) {
      seen.add(lower);
      out.push(candidate);
    }
  }
  return out;
}

export function isValidEmail(email: string): boolean {
  return EMAIL_REGEX.test(email.trim());
}

export function validatePasswordStrength(password: string): string | null {
  if (password.length < 8) {
    return 'Password must be at least 8 characters.';
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must include at least one letter and one number.';
  }
  return null;
}

export function validateDateOfBirth(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return 'Please select your date of birth.';
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return 'Enter a valid date of birth (YYYY-MM-DD).';
  }
  const [yStr, mStr, dStr] = trimmed.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return 'Please choose a valid calendar date.';
  }
  if (year < 1900) {
    return 'Birth year must be 1900 or later.';
  }
  const now = new Date();
  const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (parsed > todayUtc) {
    return 'Date of birth cannot be in the future.';
  }
  let age = now.getUTCFullYear() - year;
  const monthDiff = now.getUTCMonth() + 1 - month;
  if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < day)) {
    age -= 1;
  }
  if (age < 13) {
    return 'You must be at least 13 years old to join FLICK CHAT.';
  }
  return null;
}

export function isValidDateOfBirth(raw: string): boolean {
  return validateDateOfBirth(raw) === null;
}

export function isSafeMediaUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  if (url.startsWith('/src/assets/') || url.startsWith('blob:')) {
    return true;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const IMAGE_EXT_TO_MIME: Record<string, { mime: string; ext: string }> = {
  jpg: { mime: 'image/jpeg', ext: 'jpg' },
  jpeg: { mime: 'image/jpeg', ext: 'jpg' },
  png: { mime: 'image/png', ext: 'png' },
  webp: { mime: 'image/webp', ext: 'webp' },
  gif: { mime: 'image/gif', ext: 'gif' },
};

export function resolveSafeImageContentType(file: Pick<File, 'name' | 'type'>): {
  mime: string;
  ext: string;
} {
  const rawType = (file.type || '').trim().toLowerCase();
  const rawExt = (file.name.split('.').pop() || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');

  if (rawType === 'image/jpg' || rawType === 'image/jpeg') {
    return { mime: 'image/jpeg', ext: rawExt === 'jpeg' ? 'jpeg' : 'jpg' };
  }
  if (rawType === 'image/png') {
    return { mime: 'image/png', ext: 'png' };
  }
  if (rawType === 'image/webp') {
    return { mime: 'image/webp', ext: 'webp' };
  }
  if (rawType === 'image/gif') {
    return { mime: 'image/gif', ext: 'gif' };
  }

  // Only infer MIME from extension when mobile/Android file pickers omit file.type
  if (!rawType && rawExt && IMAGE_EXT_TO_MIME[rawExt]) {
    return IMAGE_EXT_TO_MIME[rawExt];
  }

  return { mime: rawType, ext: rawExt || 'png' };
}

export function generateCollisionResistantSuffix(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 10);
  }
  return Math.random().toString(36).slice(2, 12);
}

export const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

const VIDEO_EXT_TO_MIME: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
};

export const ALLOWED_VOICE_MIMES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/aac',
  'audio/ogg',
  'audio/mpeg',
  'audio/wav',
  'audio/3gpp',
]);

const VOICE_EXT_TO_MIME: Record<string, string> = {
  webm: 'audio/webm',
  mp4: 'audio/mp4',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  '3gp': 'audio/3gpp',
};

export const ALLOWED_DOCUMENT_MIMES = new Set([
  'application/pdf',
  'text/plain',
  'text/csv',
  'text/markdown',
  'application/json',
  'application/zip',
  'application/x-zip-compressed',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

const DOCUMENT_EXT_TO_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  txt: 'text/plain',
  csv: 'text/csv',
  md: 'text/markdown',
  json: 'application/json',
  zip: 'application/zip',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

export function validateAttachmentFile(
  file: File,
  kind: 'avatar' | 'banner' | 'group' | 'chat' | 'voice',
  options?: { maxBytes?: number; tierLabel?: string }
): { ok: true; mediaType: 'image' | 'video' | 'voice' | 'file' } | { ok: false; error: string } {
  const normalizedType = (file.type || '').trim().toLowerCase();
  const baseMime = normalizedType.split(';')[0]?.trim() || '';
  const rawExt = (file.name.split('.').pop() || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  const resolvedImage = resolveSafeImageContentType(file);
  const isImage = ALLOWED_IMAGE_MIMES.has(resolvedImage.mime);
  const inferredVideoMime = !baseMime && rawExt ? VIDEO_EXT_TO_MIME[rawExt] || '' : '';
  const isVideo = ALLOWED_VIDEO_MIMES.has(baseMime) || ALLOWED_VIDEO_MIMES.has(inferredVideoMime);
  const inferredVoiceMime = !baseMime && rawExt ? VOICE_EXT_TO_MIME[rawExt] || '' : '';
  const isVoice =
    ALLOWED_VOICE_MIMES.has(baseMime) ||
    baseMime.startsWith('audio/') ||
    ALLOWED_VOICE_MIMES.has(inferredVoiceMime);
  const inferredDocMime = !baseMime && rawExt ? DOCUMENT_EXT_TO_MIME[rawExt] || '' : '';
  const isDocument =
    ALLOWED_DOCUMENT_MIMES.has(baseMime) || ALLOWED_DOCUMENT_MIMES.has(inferredDocMime);

  if (kind === 'avatar' || kind === 'banner' || kind === 'group') {
    if (!isImage) {
      return { ok: false, error: 'Only JPEG, PNG, WEBP, or GIF images are allowed.' };
    }
    const maxBytes = kind === 'avatar' ? 5 * 1024 * 1024 : 10 * 1024 * 1024;
    if (file.size > maxBytes) {
      return {
        ok: false,
        error: `Image must be under ${kind === 'avatar' ? '5 MB' : '10 MB'}.`,
      };
    }
    return { ok: true, mediaType: 'image' };
  }

  if (kind === 'voice') {
    if (!isVoice) {
      return { ok: false, error: 'Unsupported audio recording format.' };
    }
    if (file.size > 15 * 1024 * 1024) {
      return { ok: false, error: 'Voice message size limit is 15 MB.' };
    }
    return { ok: true, mediaType: 'voice' };
  }

  if (!isImage && !isVideo && !isVoice && !isDocument) {
    return {
      ok: false,
      error: 'Unsupported attachment. Use JPEG, PNG, WEBP, GIF, MP4, WebM, Audio, PDF, ZIP, TXT, CSV, or Office docs.',
    };
  }
  const chatMaxBytes = options?.maxBytes ?? 100 * 1024 * 1024;
  if (file.size > chatMaxBytes) {
    const label = options?.tierLabel ? `${options.tierLabel} ` : '';
    return {
      ok: false,
      error: `Attachment exceeds your ${label}limit of ${formatBytes(chatMaxBytes)}.`,
    };
  }
  return {
    ok: true,
    mediaType: isVideo ? 'video' : isVoice ? 'voice' : isDocument ? 'file' : 'image',
  };
}

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  const diffMs = Date.now() - date.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatClockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDuration(seconds: number | null | undefined): string {
  if (!seconds || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}
