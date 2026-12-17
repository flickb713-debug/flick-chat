import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { ensureNativeCallPermissions, isNativeAndroid } from './capacitorBridge';

interface VoiceRecorderPluginInterface {
  checkPermission(): Promise<{ granted: boolean }>;
  requestPermission(): Promise<{ granted: boolean }>;
  startRecording(): Promise<{ recording: boolean }>;
  stopRecording(): Promise<{
    base64: string;
    mimeType: string;
    fileName: string;
    durationSeconds: number;
    peaks?: number[];
  }>;
  cancelRecording(): Promise<{ cancelled: boolean }>;
  addListener(
    eventName: 'voiceRecordingAmplitude',
    listenerFunc: (data: { level: number; elapsedMs: number }) => void
  ): Promise<PluginListenerHandle>;
}

const VoiceRecorderNative = registerPlugin<VoiceRecorderPluginInterface>('VoiceRecorder');

export interface RecordedVoiceNote {
  file: File;
  previewUrl: string;
  durationSeconds: number;
  peaks: number[];
}

export interface VoiceRecordingController {
  source: 'web' | 'native-android';
  stop: () => Promise<RecordedVoiceNote>;
  cancel: () => Promise<void>;
}

const DEFAULT_PEAKS_COUNT = 32;
const MAX_RECORDING_MS = 180_000;

export function normalizePeaks(samples: number[], targetCount = DEFAULT_PEAKS_COUNT): number[] {
  if (!Array.isArray(samples) || samples.length === 0) {
    return Array.from({ length: targetCount }, (_, i) =>
      Number((0.25 + 0.35 * Math.abs(Math.sin((i + 1) * 0.7))).toFixed(2))
    );
  }
  if (samples.length <= targetCount) {
    return Array.from({ length: targetCount }, (_, idx) => {
      const srcIdx = Math.min(
        samples.length - 1,
        Math.floor((idx / targetCount) * samples.length)
      );
      const val = samples[srcIdx] ?? 0.25;
      return Number(Math.min(1, Math.max(0.12, val)).toFixed(2));
    });
  }
  const bucket = samples.length / targetCount;
  return Array.from({ length: targetCount }, (_, i) => {
    const start = Math.floor(i * bucket);
    const end = Math.min(samples.length, Math.max(start + 1, Math.floor((i + 1) * bucket)));
    let maxVal = 0.12;
    for (let j = start; j < end; j++) {
      if (samples[j] > maxVal) maxVal = samples[j];
    }
    return Number(Math.min(1, Math.max(0.12, maxVal)).toFixed(2));
  });
}

export function deterministicWaveformFromId(seed: string, count = DEFAULT_PEAKS_COUNT): number[] {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Array.from({ length: count }, (_, idx) => {
    hash ^= idx + 31;
    hash = Math.imul(hash, 16777619);
    const norm = ((hash >>> 0) % 1000) / 1000;
    const envelope = Math.sin(((idx + 1) / (count + 1)) * Math.PI);
    const bar = 0.18 + (0.28 + 0.54 * norm) * (0.45 + 0.55 * envelope);
    return Number(Math.min(0.98, Math.max(0.16, bar)).toFixed(2));
  });
}

export function revokeVoicePreviewUrl(url?: string | null): void {
  if (!url || typeof URL === 'undefined' || !url.startsWith('blob:')) return;
  try {
    URL.revokeObjectURL(url);
  } catch {
    // Ignore revoke errors
  }
}

function selectSupportedRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/aac',
  ];
  for (const candidate of candidates) {
    try {
      if (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(candidate)) {
        return candidate;
      }
    } catch {
      // Ignore probe error
    }
  }
  return '';
}

function base64ToAudioFile(base64: string, fileName: string, mimeType: string): File {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const cleanMime = mimeType.split(';')[0].trim() || 'audio/mp4';
  const blob = new Blob([bytes], { type: cleanMime });
  return new File([blob], fileName, { type: cleanMime });
}

function extensionForMime(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('mp4') || lower.includes('m4a')) return 'm4a';
  if (lower.includes('aac')) return 'aac';
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('wav')) return 'wav';
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3';
  return 'webm';
}

function isExplicitPermissionDeniedError(err: unknown): boolean {
  const name =
    err && typeof err === 'object' && 'name' in err ? String((err as { name: unknown }).name) : '';
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    /permission.*denied/i.test(msg)
  );
}

export async function startUnifiedVoiceRecording(callbacks: {
  onAmplitude: (liveBars: number[]) => void;
  onElapsedMs: (elapsedMs: number) => void;
  onAutoStopped?: (note: RecordedVoiceNote) => void;
  onError?: (message: string) => void;
}): Promise<VoiceRecordingController> {
  // Always ensure Android OS runtime RECORD_AUDIO permission first when running natively
  if (isNativeAndroid()) {
    const perms = await ensureNativeCallPermissions({ camera: false, microphone: true });
    if (!perms.microphoneGranted) {
      throw new Error(
        'Microphone permission denied. Allow microphone access in your browser or Android App Settings.'
      );
    }
  }

  const canTryWebMediaRecorder =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined';

  if (canTryWebMediaRecorder) {
    try {
      return await startWebVoiceRecorder(callbacks);
    } catch (webErr) {
      if (isExplicitPermissionDeniedError(webErr)) {
        throw new Error(
          'Microphone permission denied. Allow microphone access in your browser or Android App Settings.'
        );
      }
      if (!isNativeAndroid()) {
        throw webErr;
      }
      // Fall through to native Android MediaRecorder plugin on WebView audio codec issues
    }
  } else if (!Capacitor.isNativePlatform()) {
    throw new Error('Voice recording is not supported in this browser.');
  }

  return await startNativeAndroidVoiceRecorder(callbacks);
}

async function startWebVoiceRecorder(callbacks: {
  onAmplitude: (liveBars: number[]) => void;
  onElapsedMs: (elapsedMs: number) => void;
  onAutoStopped?: (note: RecordedVoiceNote) => void;
}): Promise<VoiceRecordingController> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
    video: false,
  });

  const preferredMime = selectSupportedRecorderMimeType();
  const recorder = preferredMime
    ? new MediaRecorder(stream, { mimeType: preferredMime })
    : new MediaRecorder(stream);

  const chunks: BlobPart[] = [];
  const rawSamples: number[] = [];
  const liveBars = Array.from({ length: 16 }, () => 0.16);
  const startedAt = Date.now();
  let stopped = false;
  let cancelled = false;
  let meterTimer: number | null = null;
  let autoStopTimer: number | null = null;

  let audioCtx: AudioContext | null = null;
  let analyser: AnalyserNode | null = null;
  let freqData: Uint8Array<ArrayBuffer> | null = null;

  try {
    const AudioCtx =
      typeof window !== 'undefined'
        ? (window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
        : undefined;
    if (AudioCtx) {
      audioCtx = new AudioCtx();
      const source = audioCtx.createMediaStreamSource(stream);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);
      freqData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    }
  } catch {
    audioCtx = null;
    analyser = null;
  }

  const cleanupStreams = () => {
    if (meterTimer) {
      window.clearInterval(meterTimer);
      meterTimer = null;
    }
    if (autoStopTimer) {
      window.clearTimeout(autoStopTimer);
      autoStopTimer = null;
    }
    stream.getTracks().forEach((track) => track.stop());
    if (audioCtx) {
      void audioCtx.close().catch(() => {});
      audioCtx = null;
    }
  };

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      chunks.push(ev.data);
    }
  };

  const stopPromise = new Promise<RecordedVoiceNote>((resolve, reject) => {
    recorder.onerror = () => {
      cleanupStreams();
      reject(new Error('Microphone recording failed unexpectedly.'));
    };

    recorder.onstop = () => {
      cleanupStreams();
      if (cancelled) {
        reject(new Error('Recording cancelled.'));
        return;
      }
      const elapsedMs = Math.max(0, Date.now() - startedAt);
      const rawMime = recorder.mimeType || preferredMime || 'audio/webm';
      const baseMime = rawMime.split(';')[0].trim() || 'audio/webm';
      const blob = new Blob(chunks, { type: baseMime });
      if (blob.size < 128) {
        reject(new Error('Recording was too short. Hold or speak slightly longer.'));
        return;
      }
      const ext = extensionForMime(baseMime);
      const file = new File([blob], `voice-${Date.now()}.${ext}`, { type: baseMime });
      const previewUrl = typeof URL !== 'undefined' ? URL.createObjectURL(blob) : '';
      const durationSeconds = Math.max(1, Math.round(elapsedMs / 1000));
      const peaks = normalizePeaks(rawSamples, DEFAULT_PEAKS_COUNT);
      resolve({ file, previewUrl, durationSeconds, peaks });
    };
  });

  recorder.start(150);

  meterTimer = window.setInterval(() => {
    if (stopped || cancelled) return;
    const elapsedMs = Date.now() - startedAt;
    callbacks.onElapsedMs(elapsedMs);

    let level = 0.22;
    if (analyser && freqData) {
      analyser.getByteFrequencyData(freqData);
      let sum = 0;
      const sampleCount = Math.min(16, freqData.length);
      for (let i = 0; i < sampleCount; i++) {
        sum += freqData[i];
      }
      const avg = sampleCount > 0 ? sum / (sampleCount * 255) : 0;
      level = Math.min(1, Math.max(0.12, Math.sqrt(avg) * 1.15));
    } else {
      level = 0.18 + Math.random() * 0.25;
    }

    rawSamples.push(level);
    liveBars.shift();
    liveBars.push(level);
    callbacks.onAmplitude([...liveBars]);
  }, 85);

  const doStop = async (): Promise<RecordedVoiceNote> => {
    if (stopped) return stopPromise;
    stopped = true;
    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
    return stopPromise;
  };

  autoStopTimer = window.setTimeout(() => {
    if (!stopped && !cancelled) {
      void doStop()
        .then((note) => callbacks.onAutoStopped?.(note))
        .catch(() => {});
    }
  }, MAX_RECORDING_MS);

  return {
    source: 'web',
    stop: doStop,
    cancel: async () => {
      cancelled = true;
      stopped = true;
      if (recorder.state !== 'inactive') {
        recorder.stop();
      } else {
        cleanupStreams();
      }
      await stopPromise.catch(() => {});
    },
  };
}

async function startNativeAndroidVoiceRecorder(callbacks: {
  onAmplitude: (liveBars: number[]) => void;
  onElapsedMs: (elapsedMs: number) => void;
  onAutoStopped?: (note: RecordedVoiceNote) => void;
}): Promise<VoiceRecordingController> {
  const liveBars = Array.from({ length: 16 }, () => 0.16);
  let ampListener: PluginListenerHandle | null = null;
  let stopped = false;

  const cleanupListener = async () => {
    if (ampListener) {
      await ampListener.remove().catch(() => {});
      ampListener = null;
    }
  };

  ampListener = await VoiceRecorderNative.addListener('voiceRecordingAmplitude', (ev) => {
    if (stopped) return;
    const level = typeof ev?.level === 'number' ? Math.min(1, Math.max(0.1, ev.level)) : 0.2;
    liveBars.shift();
    liveBars.push(level);
    callbacks.onAmplitude([...liveBars]);
    if (typeof ev?.elapsedMs === 'number') {
      callbacks.onElapsedMs(ev.elapsedMs);
    }
  });

  try {
    await VoiceRecorderNative.startRecording();
  } catch (err) {
    await cleanupListener();
    throw err;
  }

  return {
    source: 'native-android',
    stop: async () => {
      stopped = true;
      await cleanupListener();
      const res = await VoiceRecorderNative.stopRecording();
      const file = base64ToAudioFile(res.base64, res.fileName, res.mimeType);
      const previewUrl = typeof URL !== 'undefined' ? URL.createObjectURL(file) : '';
      const peaks = normalizePeaks(res.peaks ?? [], DEFAULT_PEAKS_COUNT);
      return {
        file,
        previewUrl,
        durationSeconds: Math.max(1, Math.round(res.durationSeconds || 1)),
        peaks,
      };
    },
    cancel: async () => {
      stopped = true;
      await cleanupListener();
      await VoiceRecorderNative.cancelRecording().catch(() => {});
    },
  };
}
