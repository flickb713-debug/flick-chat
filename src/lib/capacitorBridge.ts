import { Capacitor, registerPlugin } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Keyboard } from '@capacitor/keyboard';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { PushNotifications } from '@capacitor/push-notifications';

export interface NativeGoogleSignInResult {
  idToken: string;
  email?: string;
  displayName?: string;
  photoUrl?: string;
}

interface FlickGoogleAuthPluginInterface {
  signIn(options?: { serverClientId?: string }): Promise<NativeGoogleSignInResult>;
  signOut(): Promise<void>;
  openExternalAuthUrl?(options: { url: string }): Promise<{ opened: boolean }>;
}

interface FlickDevicePluginInterface {
  ensureCallPermissions(options: {
    camera: boolean;
    microphone: boolean;
  }): Promise<{ camera: string; microphone: string }>;
  configureVoiceAudio(options: {
    active: boolean;
    speaker?: boolean;
  }): Promise<{ voiceModeActive: boolean; speakerphoneOn: boolean }>;
}

export interface UnityAdsNativeStatus {
  supported: boolean;
  supportsPause: boolean;
  initialized: boolean;
  isInitializing: boolean;
  isLoading: boolean;
  isShowing: boolean;
  isLoaded: boolean;
  isOnline: boolean;
  testMode: boolean;
  gameId: string;
  rewardedPlacementId: string;
  orgCoreId: string;
}

export interface UnityAdsShowResult {
  placementId: string;
  completionState: 'COMPLETED' | 'SKIPPED' | string;
  completed: boolean;
  rewardEligible: boolean;
}

interface UnityAdsPluginInterface {
  getStatus(): Promise<UnityAdsNativeStatus>;
  initialize(options: { gameId: string; testMode: boolean }): Promise<{
    initialized: boolean;
    gameId: string;
    testMode: boolean;
  }>;
  loadRewarded(options: { placementId: string }): Promise<{
    loaded: boolean;
    placementId: string;
  }>;
  showRewarded(options: { placementId: string; sessionId?: string }): Promise<UnityAdsShowResult>;
  addListener(
    eventName:
      | 'onAdStarted'
      | 'onAdCompleted'
      | 'onAdLoadFailed'
      | 'onAdShowFailed'
      | 'onInitializationFailed',
    listenerFunc: (data: Record<string, unknown>) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

const FlickGoogleAuth = registerPlugin<FlickGoogleAuthPluginInterface>('FlickGoogleAuth');
const FlickDevice = registerPlugin<FlickDevicePluginInterface>('FlickDevice');
const UnityAdsNative = registerPlugin<UnityAdsPluginInterface>('UnityAds');

export const UNITY_ADS_DEFAULTS = {
  androidGameId: '800554800',
  rewardedPlacementId: 'BP_Rewarded_Android',
  orgCoreId: '18968577091386',
  supportsPause: false,
} as const;

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function ensureNativeCallPermissions(options: {
  camera: boolean;
  microphone: boolean;
}): Promise<{ cameraGranted: boolean; microphoneGranted: boolean }> {
  if (!isNativeAndroid()) {
    return { cameraGranted: true, microphoneGranted: true };
  }
  try {
    const result = await FlickDevice.ensureCallPermissions({
      camera: options.camera,
      microphone: options.microphone,
    });
    return {
      cameraGranted: !options.camera || result.camera === 'granted',
      microphoneGranted: !options.microphone || result.microphone === 'granted',
    };
  } catch {
    // Allow browser WebView fallback if native bridge isn't registered (e.g. mocked tests)
    return { cameraGranted: true, microphoneGranted: true };
  }
}

export async function configureNativeVoiceAudio(active: boolean, speaker = true): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await FlickDevice.configureVoiceAudio({ active, speaker });
  } catch {
    // Ignore native audio routing errors on unsupported emulators
  }
}

export async function nativeGoogleSignIn(
  serverClientId?: string
): Promise<NativeGoogleSignInResult> {
  if (!isNativeAndroid()) {
    throw new Error('Native Google Sign-In plugin is only available on Android.');
  }
  return FlickGoogleAuth.signIn(
    serverClientId ? { serverClientId } : undefined
  );
}

export async function nativeGoogleSignOut(): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await FlickGoogleAuth.signOut();
  } catch {
    // Ignore native credential clear errors
  }
}

export async function openNativeExternalAuthUrl(url: string): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    if (typeof FlickGoogleAuth.openExternalAuthUrl !== 'function') {
      return false;
    }
    const res = await FlickGoogleAuth.openExternalAuthUrl({ url });
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export async function subscribeDeepLinkAuthCallback(
  onAuthCallbackUrl: (url: string) => void
): Promise<() => void> {
  if (!Capacitor.isNativePlatform()) {
    return () => {};
  }

  let removed = false;
  const handledUrls = new Set<string>();
  const dispatchOnce = (rawUrl: string | undefined | null) => {
    if (!rawUrl || removed) return;
    if (!rawUrl.startsWith('flickchat://auth')) return;
    if (handledUrls.has(rawUrl)) return;
    handledUrls.add(rawUrl);
    onAuthCallbackUrl(rawUrl);
  };

  try {
    const launch = await CapApp.getLaunchUrl();
    dispatchOnce(launch?.url);
  } catch {
    // Ignore launch URL lookup errors
  }

  try {
    const listener = await CapApp.addListener('appUrlOpen', (event) => {
      dispatchOnce(event.url);
    });
    return () => {
      removed = true;
      void listener.remove();
    };
  } catch {
    return () => {
      removed = true;
    };
  }
}

export async function hideNativeSplashScreen(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await SplashScreen.hide({ fadeOutDuration: 180 });
  } catch {
    // Ignore splash hide errors
  }
}

export async function initializeCapacitorRuntime(
  onHardwareBack: () => boolean
): Promise<() => void> {
  const cleanups: Array<() => void> = [];

  if (!Capacitor.isNativePlatform()) {
    return () => {};
  }

  try {
    await StatusBar.setOverlaysWebView({ overlay: false });
    await StatusBar.setStyle({ style: Style.Dark });
    await StatusBar.setBackgroundColor({ color: '#050505' });
  } catch {
    // Ignore on platforms where status bar customization is unsupported
  }

  try {
    const backListener = await CapApp.addListener('backButton', ({ canGoBack }) => {
      const handled = onHardwareBack();
      if (!handled && !canGoBack) {
        void CapApp.minimizeApp();
      }
    });
    cleanups.push(() => {
      void backListener.remove();
    });
  } catch {
    // Ignore listener errors
  }

  try {
    const kbShow = await Keyboard.addListener('keyboardWillShow', (info) => {
      document.documentElement.style.setProperty('--keyboard-height', `${info.keyboardHeight}px`);
    });
    const kbHide = await Keyboard.addListener('keyboardWillHide', () => {
      document.documentElement.style.setProperty('--keyboard-height', '0px');
    });
    cleanups.push(() => {
      void kbShow.remove();
      void kbHide.remove();
    });
  } catch {
    // Ignore keyboard listener errors
  }

  return () => {
    cleanups.forEach((fn) => fn());
  };
}

export async function pickNativeImageAsFile(): Promise<File | null> {
  if (!Capacitor.isNativePlatform()) {
    return null;
  }

  const perms = await Camera.requestPermissions({ permissions: ['photos', 'camera'] });
  if (perms.photos === 'denied' && perms.camera === 'denied') {
    throw new Error('Camera and photo gallery permission denied on Android.');
  }

  const photo = await Camera.getPhoto({
    quality: 85,
    allowEditing: false,
    resultType: CameraResultType.Uri,
    source: CameraSource.Prompt,
  });

  if (!photo.webPath) return null;
  const response = await fetch(photo.webPath);
  const blob = await response.blob();
  const ext = photo.format || 'jpeg';
  return new File([blob], `flick-capture-${Date.now()}.${ext}`, {
    type: blob.type || `image/${ext}`,
  });
}

export interface PushNotificationActionData {
  type?: string;
  category?: string;
  title?: string;
  body?: string;
  callId?: string;
  callerId?: string;
  callType?: string;
  conversationId?: string;
  inviteToken?: string;
  groupId?: string;
  announcementId?: string;
  pollId?: string;
  channelId?: string;
  version?: string;
  idempotencyKey?: string;
}

/**
 * Safely opens an external http:// or https:// URL outside the WebView.
 * Blocks javascript:, data:, file:, vbscript:, and malformed URLs.
 */
export async function openExternalValidatedUrl(rawUrl: string): Promise<boolean> {
  try {
    const parsed = new URL((rawUrl || '').trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    const safeUrl = parsed.toString();
    if (isNativeAndroid()) {
      const openedViaPlugin = await openNativeExternalAuthUrl(safeUrl);
      if (openedViaPlugin) return true;
    }
    if (typeof window !== 'undefined') {
      window.open(safeUrl, '_blank', 'noopener,noreferrer');
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function subscribePushNotificationActions(handlers: {
  onForegroundReceived?: (data: PushNotificationActionData) => void;
  onActionPerformed?: (data: PushNotificationActionData) => void;
}): Promise<() => void> {
  const cleanups: Array<() => void> = [];

  if (typeof window !== 'undefined') {
    const winAny = window as unknown as { __FLICK_PENDING_NOTIF__?: PushNotificationActionData };
    if (winAny.__FLICK_PENDING_NOTIF__) {
      const initialData = winAny.__FLICK_PENDING_NOTIF__;
      delete winAny.__FLICK_PENDING_NOTIF__;
      handlers.onActionPerformed?.(initialData);
    }

    const onWindowNotifTap = (event: Event) => {
      const detail = (event as CustomEvent<PushNotificationActionData>).detail;
      if (detail) handlers.onActionPerformed?.(detail);
    };
    window.addEventListener('flick:notification-tap', onWindowNotifTap);
    cleanups.push(() => {
      window.removeEventListener('flick:notification-tap', onWindowNotifTap);
    });
  }

  if (!Capacitor.isNativePlatform()) {
    return () => {
      cleanups.forEach((fn) => fn());
    };
  }

  try {
    const recv = await PushNotifications.addListener('pushNotificationReceived', (notif) => {
      const raw = (notif.data ?? {}) as PushNotificationActionData;
      handlers.onForegroundReceived?.({
        ...raw,
        title: raw.title || notif.title,
        body: raw.body || notif.body,
      });
    });
    cleanups.push(() => {
      void recv.remove();
    });
  } catch {
    // Ignore when push notifications plugin unavailable
  }

  try {
    const act = await PushNotifications.addListener('pushNotificationActionPerformed', (event) => {
      const rawData = (event.notification?.data ?? {}) as PushNotificationActionData;
      handlers.onActionPerformed?.(rawData);
    });
    cleanups.push(() => {
      void act.remove();
    });
  } catch {
    // Ignore when push notifications plugin unavailable
  }

  return () => {
    cleanups.forEach((fn) => fn());
  };
}

export async function subscribeAppResume(onResume: () => void): Promise<() => void> {
  if (!Capacitor.isNativePlatform()) {
    return () => {};
  }
  try {
    const listener = await CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) onResume();
    });
    return () => {
      void listener.remove();
    };
  } catch {
    return () => {};
  }
}

export async function subscribeInviteDeepLinks(
  onInviteToken: (token: string) => void
): Promise<() => void> {
  if (!Capacitor.isNativePlatform()) {
    return () => {};
  }

  const extractToken = (rawUrl: string | undefined | null): string | null => {
    if (!rawUrl) return null;
    try {
      const parsed = new URL(rawUrl);
      const qInvite = parsed.searchParams.get('invite');
      if (qInvite) return qInvite.trim();
      const match = parsed.pathname.match(/\/invite\/([^/?#]+)/i);
      if (match?.[1]) return decodeURIComponent(match[1]).trim();
      if (parsed.protocol === 'flickchat:' && parsed.host === 'invite') {
        const seg = parsed.pathname.replace(/^\/+/, '').split('/')[0];
        if (seg) return decodeURIComponent(seg).trim();
      }
    } catch {
      const m = rawUrl.match(/\/invite\/([A-Za-z0-9_-]+)/i);
      if (m?.[1]) return m[1];
    }
    return null;
  };

  try {
    const launch = await CapApp.getLaunchUrl();
    const token = extractToken(launch?.url);
    if (token) onInviteToken(token);
  } catch {
    // Ignore
  }

  try {
    const listener = await CapApp.addListener('appUrlOpen', ({ url }) => {
      const token = extractToken(url);
      if (token) onInviteToken(token);
    });
    return () => {
      void listener.remove();
    };
  } catch {
    return () => {};
  }
}

export async function registerPushNotifications(
  onToken: (token: string) => Promise<void> | void
): Promise<{ status: 'granted' | 'denied' | 'unsupported'; token?: string }> {
  if (Capacitor.isNativePlatform()) {
    let perm = await PushNotifications.checkPermissions();
    if (perm.receive === 'prompt') {
      perm = await PushNotifications.requestPermissions();
    }
    if (perm.receive !== 'granted') {
      return { status: 'denied' };
    }

    return new Promise((resolve) => {
      let settled = false;
      const finish = (result: { status: 'granted' | 'denied' | 'unsupported'; token?: string }) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeoutId);
        void regListener.then((l) => l.remove());
        void errListener.then((l) => l.remove());
        resolve(result);
      };

      const timeoutId = window.setTimeout(() => {
        finish({ status: 'denied' });
      }, 10_000);

      const regListener = PushNotifications.addListener('registration', async (token) => {
        try {
          await onToken(token.value);
        } catch {
          // Non-fatal; caller retries later
        }
        finish({ status: 'granted', token: token.value });
      });

      const errListener = PushNotifications.addListener('registrationError', () => {
        finish({ status: 'denied' });
      });

      void PushNotifications.register();
    });
  }

  if (typeof window !== 'undefined' && 'Notification' in window) {
    const result = await window.Notification.requestPermission();
    if (result === 'granted') {
      const webToken = `web-notif-${navigator.userAgent.slice(0, 16)}`;
      await onToken(webToken);
      return { status: 'granted', token: webToken };
    }
    return { status: 'denied' };
  }

  return { status: 'unsupported' };
}

export async function getUnityAdsNativeStatus(): Promise<UnityAdsNativeStatus> {
  if (!isNativeAndroid()) {
    return {
      supported: false,
      supportsPause: false,
      initialized: false,
      isInitializing: false,
      isLoading: false,
      isShowing: false,
      isLoaded: false,
      isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
      testMode: true,
      gameId: UNITY_ADS_DEFAULTS.androidGameId,
      rewardedPlacementId: UNITY_ADS_DEFAULTS.rewardedPlacementId,
      orgCoreId: UNITY_ADS_DEFAULTS.orgCoreId,
    };
  }
  return UnityAdsNative.getStatus();
}

export async function initializeUnityAdsOnAndroid(options?: {
  gameId?: string;
  testMode?: boolean;
}): Promise<{ initialized: boolean; gameId: string; testMode: boolean }> {
  if (!isNativeAndroid()) {
    throw new Error(
      'Unity Rewarded Ads require the native FLICK CHAT Android app (Capacitor Android).'
    );
  }
  return UnityAdsNative.initialize({
    gameId: options?.gameId || UNITY_ADS_DEFAULTS.androidGameId,
    testMode: typeof options?.testMode === 'boolean' ? options.testMode : true,
  });
}

export async function playUnityRewardedAdOnAndroid(options: {
  gameId: string;
  placementId: string;
  testMode: boolean;
  sessionId: string;
  onPhaseChange?: (phase: 'initializing' | 'loading' | 'showing') => void;
}): Promise<UnityAdsShowResult> {
  if (!isNativeAndroid()) {
    throw new Error(
      'Unity Rewarded Ads require the native FLICK CHAT Android app (Capacitor Android).'
    );
  }

  options.onPhaseChange?.('initializing');
  await UnityAdsNative.initialize({
    gameId: options.gameId,
    testMode: options.testMode,
  });

  options.onPhaseChange?.('loading');
  await UnityAdsNative.loadRewarded({
    placementId: options.placementId,
  });

  options.onPhaseChange?.('showing');
  return UnityAdsNative.showRewarded({
    placementId: options.placementId,
    sessionId: options.sessionId,
  });
}

