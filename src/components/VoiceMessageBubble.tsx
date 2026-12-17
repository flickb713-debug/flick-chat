import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Pause, Play, RotateCcw } from 'lucide-react';
import { audioPlaybackManager } from '../lib/audioPlaybackManager';
import { formatDuration } from '../lib/validation';
import { deterministicWaveformFromId, normalizePeaks } from '../lib/voiceRecorderBridge';

interface VoiceMessageBubbleProps {
  messageId: string;
  src: string;
  durationSeconds?: number | null;
  waveformPeaks?: number[] | null;
  isOwn?: boolean;
  reducedMotion?: boolean;
  variant?: 'message' | 'preview';
}

const SPEED_STEPS: ReadonlyArray<1 | 1.5 | 2> = [1, 1.5, 2];

export const VoiceMessageBubble: React.FC<VoiceMessageBubbleProps> = ({
  messageId,
  src,
  durationSeconds,
  waveformPeaks,
  isOwn = false,
  reducedMotion = false,
  variant = 'message',
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [resolvedDuration, setResolvedDuration] = useState<number>(
    durationSeconds && durationSeconds > 0 ? durationSeconds : 0
  );
  const [playbackRate, setPlaybackRate] = useState<1 | 1.5 | 2>(1);
  const [loadError, setLoadError] = useState(false);

  const bars = useMemo(() => {
    if (Array.isArray(waveformPeaks) && waveformPeaks.length > 0) {
      return normalizePeaks(waveformPeaks, 32);
    }
    return deterministicWaveformFromId(messageId, 32);
  }, [waveformPeaks, messageId]);

  useEffect(() => {
    if (durationSeconds && durationSeconds > 0) {
      setResolvedDuration((prev) => (prev > 0 ? prev : durationSeconds));
    }
  }, [durationSeconds]);

  useEffect(() => {
    setLoadError(false);
    setIsPlaying(false);
    setIsBuffering(false);
    setCurrentTime(0);
  }, [src]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = playbackRate;
  }, [playbackRate]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const unregister = audioPlaybackManager.register(messageId, audio, () => {
      setIsPlaying(false);
      setIsBuffering(false);
    });

    const onLoadedMetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setResolvedDuration(audio.duration);
      }
      setLoadError(false);
      setIsBuffering(false);
    };

    const onTimeUpdate = () => {
      setCurrentTime(audio.currentTime || 0);
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setResolvedDuration(audio.duration);
      }
    };

    const onWaiting = () => setIsBuffering(true);
    const onCanPlay = () => setIsBuffering(false);
    const onPlaying = () => {
      setIsPlaying(true);
      setIsBuffering(false);
      setLoadError(false);
    };
    const onPause = () => {
      setIsPlaying(false);
      setIsBuffering(false);
    };
    const onEnded = () => {
      setIsPlaying(false);
      setIsBuffering(false);
      setCurrentTime(0);
      audio.currentTime = 0;
    };
    const onError = () => {
      setIsPlaying(false);
      setIsBuffering(false);
      setLoadError(true);
    };

    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('durationchange', onLoadedMetadata);
    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('canplay', onCanPlay);
    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);

    return () => {
      unregister();
      if (!audio.paused) {
        audio.pause();
      }
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('durationchange', onLoadedMetadata);
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('canplay', onCanPlay);
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
    };
  }, [messageId, src]);

  const effectiveDuration =
    resolvedDuration > 0 ? resolvedDuration : durationSeconds && durationSeconds > 0 ? durationSeconds : 1;
  const progressRatio = Math.min(1, Math.max(0, currentTime / effectiveDuration));

  const togglePlay = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const audio = audioRef.current;
    if (!audio) return;

    if (loadError) {
      setLoadError(false);
      setIsBuffering(true);
      audio.load();
    }

    if (!audio.paused) {
      audio.pause();
      return;
    }

    audioPlaybackManager.notifyPlaying(messageId);
    setIsBuffering(true);
    try {
      audio.playbackRate = playbackRate;
      await audio.play();
    } catch {
      setIsPlaying(false);
      setIsBuffering(false);
      setLoadError(true);
    }
  };

  const handleSeek = (ratio: number) => {
    const clamped = Math.min(1, Math.max(0, ratio));
    const audio = audioRef.current;
    const targetSeconds = clamped * effectiveDuration;
    setCurrentTime(targetSeconds);
    if (audio && Number.isFinite(targetSeconds)) {
      try {
        audio.currentTime = targetSeconds;
      } catch {
        // Ignore seek errors before metadata completes loading
      }
    }
  };

  const cycleSpeed = (e: React.MouseEvent) => {
    e.stopPropagation();
    const idx = SPEED_STEPS.indexOf(playbackRate);
    const next = SPEED_STEPS[(idx + 1) % SPEED_STEPS.length];
    setPlaybackRate(next);
  };

  const retryLoad = (e: React.MouseEvent) => {
    e.stopPropagation();
    const audio = audioRef.current;
    if (!audio) return;
    setLoadError(false);
    setIsBuffering(true);
    audio.load();
    audioPlaybackManager.notifyPlaying(messageId);
    void audio.play().catch(() => {
      setIsBuffering(false);
      setLoadError(true);
    });
  };

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className={`flex items-center gap-2.5 sm:gap-3 rounded-2xl border select-none ${
        variant === 'preview'
          ? 'bg-[#121218] border-[#DC2626]/40 px-3 py-2 flex-1 min-w-0'
          : isOwn
          ? 'bg-black/75 border-white/15 px-3 py-2.5 min-w-[235px] sm:min-w-[265px] max-w-[320px]'
          : 'bg-[#09090C] border-white/10 px-3 py-2.5 min-w-[235px] sm:min-w-[265px] max-w-[320px]'
      }`}
    >
      <audio ref={audioRef} src={src} preload="metadata" className="hidden" />

      <button
        type="button"
        onClick={togglePlay}
        aria-label={isPlaying ? 'Pause voice message' : 'Play voice message'}
        className={`min-h-[40px] min-w-[40px] w-10 h-10 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-transform ${
          reducedMotion ? '' : 'active:scale-95'
        } ${
          isPlaying
            ? 'bg-white text-black shadow-[0_0_16px_rgba(255,255,255,0.28)]'
            : 'bg-[#DC2626] hover:bg-[#EF4444] text-white shadow-[0_4px_14px_rgba(220,38,38,0.4)]'
        }`}
      >
        {isBuffering ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : isPlaying ? (
          <Pause className="w-4 h-4 fill-current" />
        ) : (
          <Play className="w-4 h-4 fill-current ml-0.5" />
        )}
      </button>

      <div className="flex-1 min-w-0 space-y-1.5">
        {loadError ? (
          <div className="flex items-center justify-between gap-2 py-1">
            <span className="text-[11px] text-[#FF3333] font-medium truncate">
              Audio failed to load
            </span>
            <button
              type="button"
              onClick={retryLoad}
              className="px-2 py-1 rounded-lg bg-[#1C1C22] border border-white/15 text-[11px] text-white font-semibold flex items-center gap-1 cursor-pointer shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
              Retry
            </button>
          </div>
        ) : (
          <div className="relative h-7 flex items-center gap-[2px] group">
            {bars.map((amp, idx) => {
              const barRatio = (idx + 0.5) / bars.length;
              const isPassed = barRatio <= progressRatio;
              return (
                <span
                  key={idx}
                  aria-hidden="true"
                  style={{ height: `${Math.round(Math.max(20, amp * 100))}%` }}
                  className={`flex-1 rounded-full transition-colors duration-100 ${
                    isPassed
                      ? isOwn
                        ? 'bg-white'
                        : 'bg-[#DC2626]'
                      : 'bg-white/25 group-hover:bg-white/40'
                  }`}
                />
              );
            })}

            <input
              type="range"
              min={0}
              max={1000}
              step={1}
              value={Math.round(progressRatio * 1000)}
              aria-label="Seek voice message"
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => handleSeek(Number(e.target.value) / 1000)}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
          </div>
        )}

        <div className="flex items-center justify-between gap-2 text-[11px] font-mono-tabular text-[#A1A1AA]">
          <span>
            {isPlaying || currentTime > 0
              ? `${formatDuration(Math.floor(currentTime))} / ${formatDuration(
                  Math.ceil(effectiveDuration)
                )}`
              : formatDuration(Math.round(effectiveDuration))}
          </span>

          <button
            type="button"
            onClick={cycleSpeed}
            aria-label={`Playback speed ${playbackRate}x`}
            className="px-1.5 py-0.5 rounded-md bg-white/[0.08] hover:bg-white/15 border border-white/10 text-[10px] font-bold text-white cursor-pointer transition-colors"
          >
            {playbackRate}x
          </button>
        </div>
      </div>
    </div>
  );
};
