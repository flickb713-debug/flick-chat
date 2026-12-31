import type { ShardsTier } from '../types/flick.ts';

export type AppLogoId = 'default' | 'alt1' | 'alt2' | 'alt3';
export type QualityTierId = '2k' | '4k' | '6k';

export interface ChatBackgroundPref {
  mode: 'default' | 'custom';
  url: string | null;
}

export interface ChatSettingsPrefs {
  enterToSend: boolean;
  compactMessages: boolean;
  linkPreviews: boolean;
  autoPlayMedia: boolean;
}

export interface CallHistoryEntry {
  id: string;
  peer_id: string | null;
  peer_name: string;
  peer_avatar_url: string | null;
  call_type: 'voice' | 'video';
  direction: 'incoming' | 'outgoing';
  status: 'completed' | 'missed' | 'declined' | 'cancelled';
  duration_seconds: number;
  started_at: string;
  ended_at: string | null;
}

export type ThemeMode = 'dark' | 'light';

export interface AppLanguageOption {
  code: string;
  label: string;
  nativeLabel: string;
  dir: 'ltr' | 'rtl';
}

export const SUPPORTED_LANGUAGES: AppLanguageOption[] = [
  { code: 'en', label: 'English', nativeLabel: 'English', dir: 'ltr' },
  { code: 'ur', label: 'Urdu', nativeLabel: 'اردو', dir: 'rtl' },
  { code: 'ar', label: 'Arabic', nativeLabel: 'العربية', dir: 'rtl' },
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी', dir: 'ltr' },
  { code: 'es', label: 'Spanish', nativeLabel: 'Español', dir: 'ltr' },
  { code: 'fr', label: 'French', nativeLabel: 'Français', dir: 'ltr' },
  { code: 'de', label: 'German', nativeLabel: 'Deutsch', dir: 'ltr' },
  { code: 'pt', label: 'Portuguese', nativeLabel: 'Português', dir: 'ltr' },
  { code: 'tr', label: 'Turkish', nativeLabel: 'Türkçe', dir: 'ltr' },
  { code: 'id', label: 'Indonesian', nativeLabel: 'Bahasa Indonesia', dir: 'ltr' },
  { code: 'zh', label: 'Chinese', nativeLabel: '中文', dir: 'ltr' },
  { code: 'ja', label: 'Japanese', nativeLabel: '日本語', dir: 'ltr' },
];

export function getLanguageMeta(code: string | null | undefined): AppLanguageOption {
  if (!code) return SUPPORTED_LANGUAGES[0];
  const normalized = code.trim().toLowerCase();
  return (
    SUPPORTED_LANGUAGES.find((l) => l.code === normalized) ??
    SUPPORTED_LANGUAGES.find((l) => normalized.startsWith(`${l.code}-`)) ??
    SUPPORTED_LANGUAGES[0]
  );
}

export function isRtlLanguage(code: string | null | undefined): boolean {
  return getLanguageMeta(code).dir === 'rtl';
}

export interface QualityOptionMeta {
  id: QualityTierId;
  title: string;
  planLabel: string;
  requiredTier: ShardsTier;
  targetWidth: number;
  targetHeight: number;
  targetFps: number;
  note: string;
}

export const VIDEO_CALL_QUALITY_OPTIONS: QualityOptionMeta[] = [
  {
    id: '2k',
    title: '2K',
    planLabel: 'Free',
    requiredTier: 'free',
    targetWidth: 2560,
    targetHeight: 1440,
    targetFps: 30,
    note: 'Requests up to 2560×1440 over WebRTC; automatically adapts to your camera, device, and network.',
  },
  {
    id: '4k',
    title: '4K',
    planLabel: 'Basic Plan',
    requiredTier: 'basic',
    targetWidth: 3840,
    targetHeight: 2160,
    targetFps: 30,
    note: 'Requests up to 3840×2160 when supported by your camera sensor, encoder, and bandwidth.',
  },
  {
    id: '6k',
    title: '6K',
    planLabel: 'Shards Plan',
    requiredTier: 'shards',
    targetWidth: 6144,
    targetHeight: 3456,
    targetFps: 30,
    note: 'Requests highest available resolution from hardware. Most mobile cameras and WebRTC codecs currently cap at 1080p–4K.',
  },
];

export const STREAMING_QUALITY_OPTIONS: QualityOptionMeta[] = [
  {
    id: '2k',
    title: '2K',
    planLabel: 'Free',
    requiredTier: 'free',
    targetWidth: 2560,
    targetHeight: 1440,
    targetFps: 30,
    note: 'Standard capture profile adapting dynamically to device screen and connection speed.',
  },
  {
    id: '4k',
    title: '4K',
    planLabel: 'Basic Plan',
    requiredTier: 'basic',
    targetWidth: 3840,
    targetHeight: 2160,
    targetFps: 60,
    note: 'High-bitrate screen sharing profile when supported by your display and WebRTC encoder.',
  },
  {
    id: '6k',
    title: '6K HD',
    planLabel: 'Shards Plan',
    requiredTier: 'shards',
    targetWidth: 6144,
    targetHeight: 3456,
    targetFps: 60,
    note: 'Highest pipeline preset. Actual output is capped by the browser/Android WebRTC encoder and display resolution; true 6K broadcast requires dedicated hardware encoding.',
  },
];

const TIER_RANK: Record<ShardsTier, number> = {
  free: 0,
  basic: 1,
  shards: 2,
};

export function isQualityTierUnlocked(
  requiredTier: ShardsTier,
  effectiveUserTier: ShardsTier | null | undefined
): boolean {
  const userTier: ShardsTier =
    effectiveUserTier === 'shards' || effectiveUserTier === 'basic'
      ? effectiveUserTier
      : 'free';
  return TIER_RANK[userTier] >= TIER_RANK[requiredTier];
}

export const STORAGE_KEYS = {
  appLogo: 'flick:app-logo',
  chatBackground: 'flick:chat-background',
  videoQuality: 'flick:video-call-quality',
  streamQuality: 'flick:streaming-quality',
  language: 'flick:language',
  theme: 'flick:theme',
  chatSettings: 'flick:chat-settings',
  callHistory: 'flick:call-history',
} as const;

export const APP_EVENTS = {
  logoChange: 'flick:logo-change',
  chatBackgroundChange: 'flick:chat-background-change',
  videoQualityChange: 'flick:video-quality-change',
  streamQualityChange: 'flick:stream-quality-change',
  languageChange: 'flick:language-change',
  themeChange: 'flick:theme-change',
  chatSettingsChange: 'flick:chat-settings-change',
  callHistoryChange: 'flick:call-history-change',
  expressionsUpdated: 'flick:expressions-updated',
} as const;

const VALID_LOGOS = new Set<AppLogoId>(['default', 'alt1', 'alt2', 'alt3']);
const VALID_QUALITIES = new Set<QualityTierId>(['2k', '4k', '6k']);

function canUseStorage(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

function emitEvent<T = undefined>(name: string, detail?: T) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(name, detail !== undefined ? { detail } : undefined));
  }
}

export function getAppLogo(): AppLogoId {
  if (!canUseStorage()) return 'default';
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.appLogo) as AppLogoId | null;
    if (raw && VALID_LOGOS.has(raw)) return raw;
  } catch {
    // Ignore storage errors
  }
  return 'default';
}

export function setAppLogo(logo: AppLogoId): void {
  if (!canUseStorage()) return;
  try {
    window.localStorage.setItem(STORAGE_KEYS.appLogo, VALID_LOGOS.has(logo) ? logo : 'default');
  } catch {
    // Ignore storage errors
  }
  emitEvent(APP_EVENTS.logoChange);
}

export function getChatBackground(): ChatBackgroundPref {
  if (!canUseStorage()) return { mode: 'default', url: null };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.chatBackground);
    if (!raw) return { mode: 'default', url: null };
    const parsed = JSON.parse(raw) as Partial<ChatBackgroundPref>;
    if (parsed.mode === 'custom' && typeof parsed.url === 'string' && parsed.url.trim()) {
      return { mode: 'custom', url: parsed.url.trim() };
    }
  } catch {
    // Ignore storage errors
  }
  return { mode: 'default', url: null };
}

export function setChatBackground(pref: ChatBackgroundPref): void {
  if (!canUseStorage()) return;
  try {
    if (pref.mode === 'default' || !pref.url) {
      window.localStorage.removeItem(STORAGE_KEYS.chatBackground);
    } else {
      window.localStorage.setItem(
        STORAGE_KEYS.chatBackground,
        JSON.stringify({ mode: 'custom', url: pref.url })
      );
    }
  } catch {
    throw new Error('Image is too large to store locally. Choose a smaller JPG, PNG, or WEBP image.');
  }
  emitEvent(APP_EVENTS.chatBackgroundChange);
}

export function isAllowedBackgroundFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  const allowedMimes = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
  if (allowedMimes.has(mime)) return true;
  return /\.(jpe?g|png|webp)$/i.test(name);
}

export function getVideoCallQuality(): QualityTierId {
  if (!canUseStorage()) return '2k';
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.videoQuality) as QualityTierId | null;
    if (raw && VALID_QUALITIES.has(raw)) return raw;
  } catch {
    // Ignore storage errors
  }
  return '2k';
}

export function setVideoCallQuality(quality: QualityTierId): void {
  if (!canUseStorage()) return;
  try {
    window.localStorage.setItem(STORAGE_KEYS.videoQuality, VALID_QUALITIES.has(quality) ? quality : '2k');
  } catch {
    // Ignore storage errors
  }
  emitEvent(APP_EVENTS.videoQualityChange);
}

export function getStreamingQuality(): QualityTierId {
  if (!canUseStorage()) return '2k';
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.streamQuality) as QualityTierId | null;
    if (raw && VALID_QUALITIES.has(raw)) return raw;
  } catch {
    // Ignore storage errors
  }
  return '2k';
}

export function setStreamingQuality(quality: QualityTierId): void {
  if (!canUseStorage()) return;
  try {
    window.localStorage.setItem(STORAGE_KEYS.streamQuality, VALID_QUALITIES.has(quality) ? quality : '2k');
  } catch {
    // Ignore storage errors
  }
  emitEvent(APP_EVENTS.streamQualityChange);
}

export function getEffectiveVideoConstraints(
  facingMode: 'user' | 'environment'
): MediaTrackConstraints {
  const quality = getVideoCallQuality();
  const preset =
    VIDEO_CALL_QUALITY_OPTIONS.find((q) => q.id === quality) ?? VIDEO_CALL_QUALITY_OPTIONS[0];
  return {
    facingMode: { ideal: facingMode },
    width: { ideal: Math.min(preset.targetWidth, 3840) },
    height: { ideal: Math.min(preset.targetHeight, 2160) },
    frameRate: { ideal: preset.targetFps, max: 60 },
  };
}

export function applyDocumentLanguage(code: string | null | undefined): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  const meta = getLanguageMeta(code);
  document.documentElement.lang = meta.code;
  document.documentElement.dir = meta.dir;
}

export function getLanguage(userId?: string | null): string {
  if (!canUseStorage()) return 'en';
  try {
    if (userId) {
      const userRaw = window.localStorage.getItem(`${STORAGE_KEYS.language}:${userId}`);
      if (userRaw && SUPPORTED_LANGUAGES.some((l) => l.code === userRaw)) return userRaw;
    }
    const raw = window.localStorage.getItem(STORAGE_KEYS.language);
    if (raw && SUPPORTED_LANGUAGES.some((l) => l.code === raw)) return raw;
  } catch {
    // Ignore storage errors
  }
  return 'en';
}

export function setLanguage(code: string, userId?: string | null): void {
  const safeCode = SUPPORTED_LANGUAGES.some((l) => l.code === code) ? code : 'en';
  if (canUseStorage()) {
    try {
      window.localStorage.setItem(STORAGE_KEYS.language, safeCode);
      if (userId) {
        window.localStorage.setItem(`${STORAGE_KEYS.language}:${userId}`, safeCode);
      }
    } catch {
      // Ignore storage errors
    }
  }
  applyDocumentLanguage(safeCode);
  emitEvent(APP_EVENTS.languageChange, safeCode);
}

export function applyDocumentTheme(mode: ThemeMode): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  const safe: ThemeMode = mode === 'light' ? 'light' : 'dark';
  const root = document.documentElement;
  root.classList.remove('dark', 'light');
  root.classList.add(safe);
  root.setAttribute('data-theme', safe);
  root.style.colorScheme = safe;
}

export function getTheme(userId?: string | null): ThemeMode {
  if (!canUseStorage()) return 'dark';
  try {
    if (userId) {
      const userRaw = window.localStorage.getItem(`${STORAGE_KEYS.theme}:${userId}`);
      if (userRaw === 'light' || userRaw === 'dark') return userRaw;
    }
    const raw = window.localStorage.getItem(STORAGE_KEYS.theme);
    if (raw === 'light' || raw === 'dark') return raw;
  } catch {
    // Ignore storage errors
  }
  return 'dark';
}

export function setTheme(mode: ThemeMode, userId?: string | null): void {
  const safe: ThemeMode = mode === 'light' ? 'light' : 'dark';
  if (canUseStorage()) {
    try {
      window.localStorage.setItem(STORAGE_KEYS.theme, safe);
      if (userId) {
        window.localStorage.setItem(`${STORAGE_KEYS.theme}:${userId}`, safe);
      }
    } catch {
      // Ignore storage errors
    }
  }
  applyDocumentTheme(safe);
  emitEvent(APP_EVENTS.themeChange, safe);
}

export const DEFAULT_CHAT_SETTINGS: ChatSettingsPrefs = {
  enterToSend: true,
  compactMessages: false,
  linkPreviews: true,
  autoPlayMedia: true,
};

export function getChatSettings(): ChatSettingsPrefs {
  if (!canUseStorage()) return { ...DEFAULT_CHAT_SETTINGS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.chatSettings);
    if (!raw) return { ...DEFAULT_CHAT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<ChatSettingsPrefs>;
    return {
      enterToSend: typeof parsed.enterToSend === 'boolean' ? parsed.enterToSend : true,
      compactMessages: typeof parsed.compactMessages === 'boolean' ? parsed.compactMessages : false,
      linkPreviews: typeof parsed.linkPreviews === 'boolean' ? parsed.linkPreviews : true,
      autoPlayMedia: typeof parsed.autoPlayMedia === 'boolean' ? parsed.autoPlayMedia : true,
    };
  } catch {
    return { ...DEFAULT_CHAT_SETTINGS };
  }
}

export function setChatSettings(prefs: ChatSettingsPrefs): void {
  if (!canUseStorage()) return;
  try {
    window.localStorage.setItem(STORAGE_KEYS.chatSettings, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
  emitEvent(APP_EVENTS.chatSettingsChange);
}

export function getLocalCallHistory(): CallHistoryEntry[] {
  if (!canUseStorage()) return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.callHistory);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CallHistoryEntry[]) : [];
  } catch {
    return [];
  }
}

export function appendLocalCallHistory(entry: CallHistoryEntry): void {
  if (!canUseStorage()) return;
  try {
    const prev = getLocalCallHistory().filter((item) => item.id !== entry.id);
    const next = [entry, ...prev].slice(0, 100);
    window.localStorage.setItem(STORAGE_KEYS.callHistory, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  emitEvent(APP_EVENTS.callHistoryChange);
}

export function clearLocalCallHistory(): void {
  if (!canUseStorage()) return;
  try {
    window.localStorage.removeItem(STORAGE_KEYS.callHistory);
  } catch {
    // Ignore storage errors
  }
  emitEvent(APP_EVENTS.callHistoryChange);
}
