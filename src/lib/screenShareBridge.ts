import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

interface ScreenSharePluginInterface {
  isSupported(): Promise<{ supported: boolean }>;
  startCapture(): Promise<{ started: boolean; width?: number; height?: number }>;
  stopCapture(): Promise<{ stopped: boolean }>;
  addListener(
    eventName: 'screenShareFrame',
    listenerFunc: (data: { dataUrl: string; width: number; height: number }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'screenShareStopped',
    listenerFunc: (data: { reason?: string }) => void
  ): Promise<PluginListenerHandle>;
}

const ScreenShareNative = registerPlugin<ScreenSharePluginInterface>('ScreenShare');

export interface ScreenShareCaptureSession {
  stream: MediaStream;
  source: 'native-android' | 'web-display-media';
  stop: () => Promise<void>;
}

export function isNativeAndroidScreenSharePlatform(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function isScreenShareSupported(): boolean {
  if (isNativeAndroidScreenSharePlatform()) {
    return true;
  }
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices) &&
    typeof navigator.mediaDevices.getDisplayMedia === 'function'
  );
}

/**
 * Starts platform-appropriate screen capture:
 * - On native Capacitor Android: launches MediaProjection permission + foreground service and
 *   streams captured screen frames onto an offscreen canvas exposed as a standard MediaStream.
 * - On desktop browsers: calls navigator.mediaDevices.getDisplayMedia.
 */
export async function startScreenShareCapture(options: {
  hd?: boolean;
  onSystemStop?: (reason?: string) => void;
} = {}): Promise<ScreenShareCaptureSession> {
  if (isNativeAndroidScreenSharePlatform()) {
    return startNativeAndroidScreenShare(options);
  }

  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getDisplayMedia !== 'function'
  ) {
    const unsupportedErr = new Error(
      'Screen sharing requires the FLICK CHAT Android app or a desktop browser (Chrome or Edge).'
    );
    unsupportedErr.name = 'NotSupportedError';
    throw unsupportedErr;
  }

  const displayStream = await navigator.mediaDevices.getDisplayMedia({
    video: options.hd
      ? {
          width: { ideal: 1920, max: 1920 },
          height: { ideal: 1080, max: 1080 },
          frameRate: { ideal: 30, max: 60 },
        }
      : {
          width: { ideal: 1280, max: 1280 },
          height: { ideal: 720, max: 720 },
          frameRate: { ideal: 24, max: 30 },
        },
    audio: false,
  });

  const [videoTrack] = displayStream.getVideoTracks();
  if (videoTrack) {
    videoTrack.onended = () => {
      options.onSystemStop?.('track_ended');
    };
  }

  return {
    stream: displayStream,
    source: 'web-display-media',
    stop: async () => {
      displayStream.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
    },
  };
}

export async function stopNativeScreenShareIfActive(): Promise<void> {
  if (!isNativeAndroidScreenSharePlatform()) return;
  try {
    await ScreenShareNative.stopCapture();
  } catch {
    // Ignore native cleanup failures when capture isn't active
  }
}

async function startNativeAndroidScreenShare(options: {
  hd?: boolean;
  onSystemStop?: (reason?: string) => void;
}): Promise<ScreenShareCaptureSession> {
  const canvas = document.createElement('canvas');
  canvas.width = options.hd ? 1080 : 720;
  canvas.height = options.hd ? 1920 : 1280;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to initialize canvas surface for Android screen sharing.');
  }

  ctx.fillStyle = '#050505';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (typeof canvas.captureStream !== 'function') {
    const unsupportedErr = new Error('Canvas stream capture is unsupported in this WebView.');
    unsupportedErr.name = 'NotSupportedError';
    throw unsupportedErr;
  }

  const stream = canvas.captureStream(options.hd ? 30 : 15);
  let closed = false;
  let rendering = false;
  let frameListener: PluginListenerHandle | null = null;
  let stoppedListener: PluginListenerHandle | null = null;

  const paintDataUrl = (dataUrl: string, width: number, height: number) => {
    if (closed || rendering) return;
    rendering = true;
    const img = new Image();
    img.onload = () => {
      if (!closed) {
        if (width > 0 && height > 0 && (canvas.width !== width || canvas.height !== height)) {
          canvas.width = width;
          canvas.height = height;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      }
      rendering = false;
    };
    img.onerror = () => {
      rendering = false;
    };
    img.src = dataUrl;
  };

  // Heartbeat keeps canvas track producing frames even when Android screen is static
  const keepAliveTimer = window.setInterval(() => {
    if (closed) return;
    // Touch 1px alpha corner imperceptibly or re-commit frame buffer so WebRTC maintains bitrate
    ctx.fillStyle = 'rgba(0,0,0,0.01)';
    ctx.fillRect(0, 0, 1, 1);
  }, 450);

  const teardownLocalResources = async () => {
    if (closed) return;
    closed = true;
    window.clearInterval(keepAliveTimer);
    if (frameListener) {
      await frameListener.remove().catch(() => {});
      frameListener = null;
    }
    if (stoppedListener) {
      await stoppedListener.remove().catch(() => {});
      stoppedListener = null;
    }
    stream.getTracks().forEach((track) => {
      track.onended = null;
      track.stop();
    });
  };

  try {
    frameListener = await ScreenShareNative.addListener('screenShareFrame', (frame) => {
      if (frame?.dataUrl) {
        paintDataUrl(frame.dataUrl, frame.width, frame.height);
      }
    });

    stoppedListener = await ScreenShareNative.addListener('screenShareStopped', (ev) => {
      if (closed) return;
      void teardownLocalResources().finally(() => {
        options.onSystemStop?.(ev?.reason || 'system_stopped');
      });
    });

    const res = await ScreenShareNative.startCapture();
    if (res?.width && res?.height) {
      canvas.width = res.width;
      canvas.height = res.height;
    }
  } catch (err) {
    await teardownLocalResources();
    throw err;
  }

  return {
    stream,
    source: 'native-android',
    stop: async () => {
      await teardownLocalResources();
      await stopNativeScreenShareIfActive();
    },
  };
}
