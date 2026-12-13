import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Keyboard } from '@capacitor/keyboard';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { PushNotifications } from '@capacitor/push-notifications';

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function initializeCapacitorRuntime(
  onHardwareBack: () => boolean
): Promise<() => void> {
  const cleanups: Array<() => void> = [];

  if (!Capacitor.isNativePlatform()) {
    return () => {};
  }

  try {
    await StatusBar.setStyle({ style: Style.Dark });
    await StatusBar.setBackgroundColor({ color: '#050505' });
  } catch {
    // Ignore on platforms where status bar customization is unsupported
  }

  try {
    await SplashScreen.hide({ fadeOutDuration: 250 });
  } catch {
    // Ignore splash hide errors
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
      const regListener = PushNotifications.addListener('registration', async (token) => {
        await onToken(token.value);
        void regListener.then((l) => l.remove());
        resolve({ status: 'granted', token: token.value });
      });

      const errListener = PushNotifications.addListener('registrationError', () => {
        void errListener.then((l) => l.remove());
        resolve({ status: 'denied' });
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
