import { isNativeAndroid } from './capacitorBridge';

export interface AppBuildMetadata {
  appName: string;
  packageName: string;
  versionName: string;
  versionCode: number | null;
  buildTimestamp: string | null;
  buildNumber: string | null;
  buildId: string | null;
  gitCommitSha: string | null;
  launchDateIso: string | null;
  releaseNotes: string | null;
  signingCertSha256?: string | null;
  isDebuggable?: boolean;
  platform: 'android' | 'web';
  source: 'native-apk' | 'build-env' | 'server' | 'unavailable';
}

export interface AppAgeBreakdown {
  available: boolean;
  years: number;
  months: number;
  days: number;
  totalDays: number;
  label: string;
}

declare const __FLICK_BUILD_INFO__:
  | {
      versionName?: string;
      versionCode?: string;
      buildTimestamp?: string;
      gitCommitSha?: string;
      buildId?: string;
      buildNumber?: string;
      launchDate?: string;
      releaseNotes?: string;
    }
  | undefined;

export const APP_NAME = 'FLICK CHAT';
export const ANDROID_PACKAGE_NAME = 'com.flickchat.app';
export const OFFICIAL_BACKEND_URL = 'https://flick-chat.ethiodeploy.app';

function cleanMeta(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.toLowerCase() === 'unavailable' || trimmed.toLowerCase() === 'unknown') {
    return null;
  }
  return trimmed;
}

function readCompileTimeBuildInfo() {
  try {
    return typeof __FLICK_BUILD_INFO__ === 'object' && __FLICK_BUILD_INFO__
      ? __FLICK_BUILD_INFO__
      : {};
  } catch {
    return {};
  }
}

export function getWebBuildMetadata(): AppBuildMetadata {
  const raw = readCompileTimeBuildInfo();
  const env = (typeof import.meta !== 'undefined' && (import.meta as any).env) || {};
  const versionName =
    cleanMeta(raw.versionName) || cleanMeta(env.VITE_APP_VERSION) || '1.0.2';
  const rawCode = cleanMeta(raw.versionCode) || cleanMeta(env.VITE_VERSION_CODE);
  const parsedCode = rawCode ? Number.parseInt(rawCode, 10) : NaN;
  const buildTimestamp = cleanMeta(raw.buildTimestamp) || cleanMeta(env.VITE_BUILD_TIMESTAMP);
  const gitCommitSha = cleanMeta(raw.gitCommitSha) || cleanMeta(env.VITE_GIT_COMMIT_SHA);
  const buildId = cleanMeta(raw.buildId) || cleanMeta(env.VITE_BUILD_ID);
  const buildNumber = cleanMeta(raw.buildNumber) || cleanMeta(env.VITE_BUILD_NUMBER);
  const launchDateIso = cleanMeta(raw.launchDate) || cleanMeta(env.VITE_APP_LAUNCH_DATE);
  const releaseNotes = cleanMeta(raw.releaseNotes) || cleanMeta(env.VITE_RELEASE_NOTES);

  const hasBuildStamp = Boolean(buildTimestamp || gitCommitSha || buildId || buildNumber);
  return {
    appName: APP_NAME,
    packageName: ANDROID_PACKAGE_NAME,
    versionName,
    versionCode: Number.isFinite(parsedCode) && parsedCode > 0 ? parsedCode : null,
    buildTimestamp,
    buildNumber,
    buildId,
    gitCommitSha,
    launchDateIso,
    releaseNotes,
    platform: isNativeAndroid() ? 'android' : 'web',
    source: hasBuildStamp ? 'build-env' : 'unavailable',
  };
}

export interface NativeAppInfoResponse {
  packageName?: string;
  versionName?: string;
  versionCode?: number;
  buildTimestamp?: string;
  gitCommitSha?: string;
  buildId?: string;
  buildNumber?: string;
  signingCertSha256?: string;
  isDebuggable?: boolean;
}

export async function getNativeAppInfo(): Promise<NativeAppInfoResponse | null> {
  if (typeof window === 'undefined' || !isNativeAndroid()) return null;
  try {
    const cap = (window as unknown as {
      Capacitor?: {
        Plugins?: {
          FlickDevice?: { getAppInfo?: () => Promise<NativeAppInfoResponse> };
        };
      };
    }).Capacitor;
    const fn = cap?.Plugins?.FlickDevice?.getAppInfo;
    if (typeof fn !== 'function') return null;
    const info = await fn();
    return info && typeof info === 'object' ? info : null;
  } catch {
    return null;
  }
}

export async function resolveFullAppBuildMetadata(serverInfo?: Partial<AppBuildMetadata> | null): Promise<AppBuildMetadata> {
  const web = getWebBuildMetadata();
  const native = await getNativeAppInfo();

  const packageName = cleanMeta(native?.packageName) || cleanMeta(serverInfo?.packageName) || web.packageName;
  const versionName = cleanMeta(native?.versionName) || web.versionName || cleanMeta(serverInfo?.versionName) || '1.0.2';
  const versionCode =
    typeof native?.versionCode === 'number' && native.versionCode > 0
      ? native.versionCode
      : web.versionCode ?? (typeof serverInfo?.versionCode === 'number' ? serverInfo.versionCode : null);

  const buildTimestamp =
    cleanMeta(native?.buildTimestamp) || web.buildTimestamp || cleanMeta(serverInfo?.buildTimestamp) || null;
  const gitCommitSha =
    cleanMeta(native?.gitCommitSha) || web.gitCommitSha || cleanMeta(serverInfo?.gitCommitSha) || null;
  const buildId =
    cleanMeta(native?.buildId) || web.buildId || cleanMeta(serverInfo?.buildId) || null;
  const buildNumber =
    cleanMeta(native?.buildNumber) || web.buildNumber || cleanMeta(serverInfo?.buildNumber) || null;
  const launchDateIso =
    cleanMeta(serverInfo?.launchDateIso) || web.launchDateIso || null;
  const releaseNotes =
    cleanMeta(serverInfo?.releaseNotes) || web.releaseNotes || null;

  const source: AppBuildMetadata['source'] = native?.buildTimestamp || native?.versionName
    ? 'native-apk'
    : serverInfo?.buildTimestamp || serverInfo?.buildId
    ? 'server'
    : buildTimestamp || gitCommitSha || buildId
    ? 'build-env'
    : 'unavailable';

  return {
    appName: APP_NAME,
    packageName,
    versionName,
    versionCode,
    buildTimestamp,
    buildNumber,
    buildId,
    gitCommitSha,
    launchDateIso,
    releaseNotes,
    signingCertSha256: cleanMeta(native?.signingCertSha256) || null,
    isDebuggable: Boolean(native?.isDebuggable),
    platform: native ? 'android' : web.platform,
    source,
  };
}

/**
 * Calculates calendar-accurate elapsed age (Years, Months, Days) from an explicit launch date.
 * Never falls back to `new Date()` as the launch date; returns `available: false` when missing or future.
 */
export function calculateAppAge(
  launchDateIso?: string | null,
  now: Date = new Date()
): AppAgeBreakdown {
  if (!launchDateIso || typeof launchDateIso !== 'string' || !launchDateIso.trim()) {
    return {
      available: false,
      years: 0,
      months: 0,
      days: 0,
      totalDays: 0,
      label: 'Launch date not configured',
    };
  }
  const trimmed = launchDateIso.trim();
  const launch = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? new Date(`${trimmed}T00:00:00Z`)
    : new Date(trimmed);

  if (Number.isNaN(launch.getTime())) {
    return {
      available: false,
      years: 0,
      months: 0,
      days: 0,
      totalDays: 0,
      label: 'Invalid launch date',
    };
  }

  const startUtc = new Date(Date.UTC(launch.getUTCFullYear(), launch.getUTCMonth(), launch.getUTCDate()));
  const endUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  if (startUtc.getTime() > endUtc.getTime()) {
    return {
      available: false,
      years: 0,
      months: 0,
      days: 0,
      totalDays: 0,
      label: 'Scheduled launch date is in the future',
    };
  }

  const totalDays = Math.floor((endUtc.getTime() - startUtc.getTime()) / (24 * 60 * 60 * 1000));

  let years = endUtc.getUTCFullYear() - startUtc.getUTCFullYear();
  let months = endUtc.getUTCMonth() - startUtc.getUTCMonth();
  let days = endUtc.getUTCDate() - startUtc.getUTCDate();

  if (days < 0) {
    months -= 1;
    const prevMonthEnd = new Date(Date.UTC(endUtc.getUTCFullYear(), endUtc.getUTCMonth(), 0));
    days += prevMonthEnd.getUTCDate();
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }

  const yLabel = `${years} ${years === 1 ? 'Year' : 'Years'}`;
  const mLabel = `${months} ${months === 1 ? 'Month' : 'Months'}`;
  const dLabel = `${days} ${days === 1 ? 'Day' : 'Days'}`;

  return {
    available: true,
    years,
    months,
    days,
    totalDays,
    label: `${yLabel}, ${mLabel}, ${dLabel}`,
  };
}

export function formatBuildTimestamp(iso?: string | null): string {
  const cleaned = cleanMeta(iso);
  if (!cleaned) return 'Unavailable';
  const d = new Date(cleaned);
  if (Number.isNaN(d.getTime())) return cleaned;
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  });
}

export function parseDeviceFromUserAgent(ua?: string | null): {
  deviceName: string;
  deviceType: 'Android App' | 'Android Browser' | 'iOS' | 'Desktop' | 'Unknown';
  browserOrApp: string;
} {
  const raw = typeof ua === 'string' ? ua.trim() : '';
  if (!raw) {
    return {
      deviceName: 'Unknown Device',
      deviceType: 'Unknown',
      browserOrApp: 'Unavailable',
    };
  }
  const lower = raw.toLowerCase();
  const isCapacitorOrWv = lower.includes('wv)') || lower.includes('; wv') || lower.includes('flickchat');
  const isAndroid = lower.includes('android');
  const isIphone = lower.includes('iphone');
  const isIpad = lower.includes('ipad');
  const isWindows = lower.includes('windows');
  const isMac = lower.includes('mac os x') || lower.includes('macintosh');
  const isLinux = lower.includes('linux') && !isAndroid;

  let browserOrApp = 'Web Browser';
  if (isCapacitorOrWv && isAndroid) browserOrApp = 'FLICK CHAT Android App';
  else if (lower.includes('edg/')) browserOrApp = 'Microsoft Edge';
  else if (lower.includes('opr/') || lower.includes('opera')) browserOrApp = 'Opera';
  else if (lower.includes('firefox/')) browserOrApp = 'Firefox';
  else if (lower.includes('chrome/')) browserOrApp = 'Chrome';
  else if (lower.includes('safari/') && !lower.includes('chrome/')) browserOrApp = 'Safari';

  if (isAndroid) {
    const modelMatch = raw.match(/Android\s+[\d.]+;\s*([^;)]+?)(?:\s+Build\/|[;)])/i);
    const model = modelMatch?.[1]?.trim();
    return {
      deviceName: model && model !== 'K' ? model : 'Android Device',
      deviceType: isCapacitorOrWv ? 'Android App' : 'Android Browser',
      browserOrApp,
    };
  }
  if (isIphone) return { deviceName: 'iPhone', deviceType: 'iOS', browserOrApp };
  if (isIpad) return { deviceName: 'iPad', deviceType: 'iOS', browserOrApp };
  if (isWindows) return { deviceName: 'Windows PC', deviceType: 'Desktop', browserOrApp };
  if (isMac) return { deviceName: 'Mac', deviceType: 'Desktop', browserOrApp };
  if (isLinux) return { deviceName: 'Linux PC', deviceType: 'Desktop', browserOrApp };

  return { deviceName: 'Browser Session', deviceType: 'Unknown', browserOrApp };
}
