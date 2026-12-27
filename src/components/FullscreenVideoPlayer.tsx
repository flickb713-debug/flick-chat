import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  Download,
  Forward,
  Loader2,
  Maximize2,
  Minimize2,
  MoreVertical,
  Pause,
  Play,
  RotateCcw,
  Share2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { refreshSignedMediaUrl } from '../services/flickApi';
import { saveVideoToDevice, shareVideoMedia } from '../lib/videoActions';
import { isSignedUrlLikelyExpired } from '../lib/videoMediaCache';
import { formatDuration } from '../lib/validation';
import type { VideoFullscreenLaunchPayload } from './ChatVideoMessage';
import type { Message } from '../types/flick';

interface FullscreenVideoPlayerProps {
  session: VideoFullscreenLaunchPayload | null;
  reducedMotion?: boolean;
  onClose: () => void;
  onForward: (message: Message) => void;
  onNotice?: (msg: string) => void;
  registerBackHandler?: (fn: (() => boolean) | null) => void;
}

const AUTO_HIDE_DELAY_MS = 3000;

export const FullscreenVideoPlayer: React.FC<FullscreenVideoPlayerProps> = ({
  session,
  reducedMotion = false,
  onClose,
  onForward,
  onNotice,
  registerBackHandler,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const saveAbortRef = useRef<AbortController | null>(null);
  const refreshedOnceRef = useRef<boolean>(false);
  const appliedStartTimeRef = useRef<boolean>(false);

  const [resolvedUrl, setResolvedUrl] = useState<string>(() => session?.url ?? '');
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isBuffering, setIsBuffering] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [bufferedPct, setBufferedPct] = useState<number>(0);
  const [volume, setVolume] = useState<number>(1);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [isNativeFs, setIsNativeFs] = useState<boolean>(false);
  const [controlsVisible, setControlsVisible] = useState<boolean>(true);
  const [menuOpen, setMenuOpen] = useState<boolean>(false);
  const [busyAction, setBusyAction] = useState<'share' | 'save' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [retrySeq, setRetrySeq] = useState<number>(0);

  const showToast = useCallback(
    (msg: string) => {
      if (!msg) return;
      setToastMsg(msg);
      onNotice?.(msg);
      window.setTimeout(() => {
        setToastMsg((cur) => (cur === msg ? null : cur));
      }, 2600);
    },
    [onNotice]
  );

  // Sync session state whenever a video opens
  useEffect(() => {
    if (!session) return;
    refreshedOnceRef.current = false;
    appliedStartTimeRef.current = false;
    setResolvedUrl(session.url);
    setCurrentTime(session.startTime || 0);
    setDuration(
      session.message.duration_seconds && session.message.duration_seconds > 0
        ? session.message.duration_seconds
        : 0
    );
    setBufferedPct(0);
    setErrorMsg(null);
    setToastMsg(null);
    setIsBuffering(false);
    setControlsVisible(true);
    setMenuOpen(Boolean(session.openMenuInitially));
    setRetrySeq((n) => n + 1);
  }, [session]);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleAutoHide = useCallback(() => {
    clearHideTimer();
    if (!isPlaying || menuOpen || errorMsg) return;
    hideTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, AUTO_HIDE_DELAY_MS);
  }, [clearHideTimer, errorMsg, isPlaying, menuOpen]);

  useEffect(() => {
    if (isPlaying && !menuOpen && !errorMsg) {
      scheduleAutoHide();
    } else {
      clearHideTimer();
      setControlsVisible(true);
    }
    return clearHideTimer;
  }, [clearHideTimer, errorMsg, isPlaying, menuOpen, scheduleAutoHide]);

  const handleClose = useCallback(() => {
    saveAbortRef.current?.abort();
    const vid = videoRef.current;
    if (session?.onSyncPlayback) {
      const time = vid && Number.isFinite(vid.currentTime) ? vid.currentTime : currentTime;
      const wasPlaying = Boolean(vid && !vid.paused && !vid.ended);
      session.onSyncPlayback(time, wasPlaying);
    }
    if (vid && !vid.paused) {
      vid.pause();
    }
    if (document.fullscreenElement) {
      void document.exitFullscreen?.().catch(() => {});
    }
    setMenuOpen(false);
    onClose();
  }, [currentTime, onClose, session]);

  // Register Android hardware back button handler (closes sheet first, then player)
  useEffect(() => {
    if (!registerBackHandler) return;
    if (!session) {
      registerBackHandler(null);
      return;
    }
    registerBackHandler(() => {
      if (menuOpen) {
        setMenuOpen(false);
        return true;
      }
      handleClose();
      return true;
    });
    return () => registerBackHandler(null);
  }, [handleClose, menuOpen, registerBackHandler, session]);

  // Keyboard shortcuts (Escape, Space, ArrowLeft/Right, M)
  useEffect(() => {
    if (!session) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (menuOpen) {
          setMenuOpen(false);
        } else {
          handleClose();
        }
        return;
      }
      if (e.key === ' ') {
        e.preventDefault();
        const vid = videoRef.current;
        if (!vid) return;
        setControlsVisible(true);
        if (vid.paused || vid.ended) {
          void vid.play().catch(() => {});
        } else {
          vid.pause();
        }
        return;
      }
      if (e.key === 'm' || e.key === 'M') {
        setIsMuted((prev) => !prev);
        setControlsVisible(true);
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const vid = videoRef.current;
        if (!vid) return;
        const delta = e.key === 'ArrowRight' ? 5 : -5;
        vid.currentTime = Math.max(0, Math.min(vid.duration || Infinity, vid.currentTime + delta));
        setControlsVisible(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleClose, menuOpen, session]);

  // Pause cleanly when app moves to background
  useEffect(() => {
    if (!session) return;
    const onVisibility = () => {
      if (document.hidden) {
        const vid = videoRef.current;
        if (vid && !vid.paused) {
          vid.pause();
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [session]);

  // Track native fullscreen changes
  useEffect(() => {
    const onFsChange = () => {
      setIsNativeFs(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Sync mute & volume to `<video>`
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.muted = isMuted;
    vid.volume = volume;
  }, [isMuted, volume, retrySeq]);

  const tryRefreshUrl = useCallback(
    async (force: boolean): Promise<string> => {
      if (!session) return resolvedUrl;
      const shouldRefresh =
        force ||
        resolvedUrl.startsWith('storage://') ||
        isSignedUrlLikelyExpired(resolvedUrl);
      if (!shouldRefresh) return resolvedUrl;

      const fresh = await refreshSignedMediaUrl(session.storageRef || resolvedUrl, {
        forceRefresh: force,
      });
      if (fresh) {
        setResolvedUrl(fresh);
        return fresh;
      }
      return resolvedUrl;
    },
    [resolvedUrl, session]
  );

  const handleVideoError = useCallback(async () => {
    setIsPlaying(false);
    setIsBuffering(false);
    const vid = videoRef.current;
    const mediaErrCode = vid?.error?.code;

    if (!refreshedOnceRef.current && mediaErrCode !== 3 && mediaErrCode !== 4) {
      refreshedOnceRef.current = true;
      setIsBuffering(true);
      const nextUrl = await tryRefreshUrl(true);
      if (nextUrl && nextUrl !== resolvedUrl) {
        appliedStartTimeRef.current = false;
        setResolvedUrl(nextUrl);
        setErrorMsg(null);
        setRetrySeq((n) => n + 1);
        return;
      }
      setIsBuffering(false);
    }

    if (mediaErrCode === 3) {
      setErrorMsg('This video appears corrupted or failed to decode.');
    } else if (mediaErrCode === 4) {
      setErrorMsg('This video format is not supported on this device.');
    } else if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setErrorMsg('No internet connection. Reconnect and retry.');
    } else {
      setErrorMsg('Unable to play this video. The link may have expired.');
    }
  }, [resolvedUrl, tryRefreshUrl]);

  const handleRetry = useCallback(async () => {
    refreshedOnceRef.current = false;
    appliedStartTimeRef.current = false;
    setErrorMsg(null);
    setIsBuffering(true);
    const nextUrl = await tryRefreshUrl(true);
    setResolvedUrl(nextUrl);
    setRetrySeq((n) => n + 1);
    window.requestAnimationFrame(() => {
      const vid = videoRef.current;
      if (!vid) return;
      vid.load();
      void vid.play().catch(() => {
        setIsBuffering(false);
        setIsPlaying(false);
      });
    });
  }, [tryRefreshUrl]);

  const togglePlayPause = useCallback(() => {
    const vid = videoRef.current;
    if (!vid) return;
    setControlsVisible(true);
    if (vid.paused || vid.ended) {
      setIsBuffering(true);
      void vid.play().catch(() => {
        setIsBuffering(false);
        void handleVideoError();
      });
    } else {
      vid.pause();
    }
  }, [handleVideoError]);

  const handleSeek = useCallback((nextTime: number) => {
    const vid = videoRef.current;
    setCurrentTime(nextTime);
    if (vid && Number.isFinite(nextTime)) {
      try {
        vid.currentTime = nextTime;
      } catch {
        // Ignore seek error before ready
      }
    }
    setControlsVisible(true);
    scheduleAutoHide();
  }, [scheduleAutoHide]);

  const toggleFullscreen = useCallback(async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen?.();
      } else {
        await document.exitFullscreen?.();
      }
    } catch {
      // Some WebViews disallow element fullscreen API; overlay is already full-viewport
    }
    setControlsVisible(true);
    scheduleAutoHide();
  }, [scheduleAutoHide]);

  const handleShare = useCallback(async () => {
    if (!session || busyAction) return;
    setBusyAction('share');
    try {
      const freshUrl = await tryRefreshUrl(false);
      const res = await shareVideoMedia({
        url: freshUrl,
        title: session.message.attachment_name || 'FLICK CHAT Video',
        fileName: session.message.attachment_name,
      });
      if (!res.cancelled) {
        showToast(res.message);
      }
      if (res.ok) setMenuOpen(false);
    } finally {
      setBusyAction(null);
    }
  }, [busyAction, session, showToast, tryRefreshUrl]);

  const handleSave = useCallback(async () => {
    if (!session || busyAction) return;
    saveAbortRef.current?.abort();
    const ac = new AbortController();
    saveAbortRef.current = ac;
    setBusyAction('save');
    try {
      const freshUrl = await tryRefreshUrl(false);
      const res = await saveVideoToDevice({
        url: freshUrl,
        storageRef: session.storageRef,
        fileName: session.message.attachment_name,
        signal: ac.signal,
      });
      if (!res.cancelled) {
        showToast(res.message);
      }
      if (res.ok) setMenuOpen(false);
    } finally {
      setBusyAction(null);
    }
  }, [busyAction, session, showToast, tryRefreshUrl]);

  const handleForward = useCallback(() => {
    if (!session) return;
    setMenuOpen(false);
    const msg = session.message;
    handleClose();
    onForward(msg);
  }, [handleClose, onForward, session]);

  const updateBufferedProgress = useCallback(() => {
    const vid = videoRef.current;
    if (!vid || !Number.isFinite(vid.duration) || vid.duration <= 0) return;
    if (vid.buffered.length > 0) {
      const end = vid.buffered.end(vid.buffered.length - 1);
      setBufferedPct(Math.min(100, Math.max(0, (end / vid.duration) * 100)));
    }
  }, []);

  if (!session) return null;

  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  return (
    <AnimatePresence>
      <motion.div
        ref={containerRef}
        key="fullscreen-video-player"
        role="dialog"
        aria-modal="true"
        aria-label={session.message.attachment_name || 'Video player'}
        initial={reducedMotion ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={reducedMotion ? undefined : { opacity: 0 }}
        transition={{ duration: 0.18 }}
        onClick={() => {
          if (menuOpen) {
            setMenuOpen(false);
            return;
          }
          setControlsVisible((prev) => {
            const next = !prev;
            if (next) scheduleAutoHide();
            return next;
          });
        }}
        className="fixed inset-0 z-[95] bg-black flex flex-col justify-center items-center select-none overflow-hidden"
      >
        {/* Main centered aspect-preserving video */}
        <video
          key={`${resolvedUrl || session.url}-${retrySeq}`}
          ref={videoRef}
          src={resolvedUrl || session.url || undefined}
          poster={session.posterUrl ?? undefined}
          playsInline
          autoPlay={session.autoPlay}
          preload="metadata"
          onLoadedMetadata={(e) => {
            const vid = e.currentTarget;
            if (Number.isFinite(vid.duration) && vid.duration > 0) {
              setDuration(vid.duration);
            }
            if (!appliedStartTimeRef.current && session.startTime > 0) {
              appliedStartTimeRef.current = true;
              try {
                vid.currentTime = Math.min(
                  session.startTime,
                  Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration - 0.1 : session.startTime
                );
              } catch {
                // Ignore seek before ready
              }
            }
            if (session.autoPlay && vid.paused) {
              void vid.play().catch(() => {
                setIsPlaying(false);
                setIsBuffering(false);
              });
            }
          }}
          onProgress={updateBufferedProgress}
          onTimeUpdate={(e) => {
            setCurrentTime(e.currentTarget.currentTime || 0);
            updateBufferedProgress();
          }}
          onWaiting={() => setIsBuffering(true)}
          onCanPlay={() => setIsBuffering(false)}
          onPlaying={() => {
            setIsPlaying(true);
            setIsBuffering(false);
            setErrorMsg(null);
            scheduleAutoHide();
          }}
          onPause={() => {
            setIsPlaying(false);
            setControlsVisible(true);
          }}
          onEnded={() => {
            setIsPlaying(false);
            setControlsVisible(true);
          }}
          onError={() => void handleVideoError()}
          className="max-w-full max-h-full w-full h-full object-contain bg-black"
        />

        {/* Top bar: Close + Title + 3-dot Menu */}
        <div
          onClick={(e) => e.stopPropagation()}
          className={`absolute top-0 inset-x-0 z-20 flex items-center justify-between gap-3 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-6 bg-gradient-to-b from-black/85 via-black/45 to-transparent transition-opacity duration-200 ${
            controlsVisible || menuOpen || errorMsg ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close video player"
            className="h-11 w-11 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-white flex items-center justify-center backdrop-blur-sm cursor-pointer shrink-0 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="min-w-0 flex-1 text-center px-2">
            <p className="text-sm font-semibold text-white truncate">
              {session.message.attachment_name || 'Video'}
            </p>
            {session.message.sender?.display_name && (
              <p className="text-[11px] text-white/65 truncate">
                {session.message.sender.display_name}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="More video options"
            data-testid="fullscreen-video-menu-btn"
            className="h-11 w-11 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-white flex items-center justify-center backdrop-blur-sm cursor-pointer shrink-0 transition-colors"
          >
            <MoreVertical className="w-5 h-5" />
          </button>
        </div>

        {/* Center Play/Pause/Buffering or Error UI */}
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none"
        >
          {errorMsg ? (
            <div className="pointer-events-auto max-w-xs mx-4 p-5 rounded-3xl bg-[#111114]/95 border border-white/15 text-center space-y-3 backdrop-blur-md">
              <AlertCircle className="w-8 h-8 text-[#FF3333] mx-auto" />
              <p className="text-sm font-semibold text-white">Playback Error</p>
              <p className="text-xs text-white/75 leading-relaxed">{errorMsg}</p>
              <button
                type="button"
                onClick={() => void handleRetry()}
                className="min-h-[42px] px-5 rounded-full bg-white text-black text-xs font-bold inline-flex items-center gap-2 cursor-pointer hover:bg-zinc-200 transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
                Retry Playback
              </button>
            </div>
          ) : isBuffering ? (
            <div className="h-16 w-16 rounded-full bg-black/65 border border-white/20 flex items-center justify-center backdrop-blur-sm">
              <Loader2 className="w-7 h-7 text-white animate-spin" />
            </div>
          ) : (
            <button
              type="button"
              onClick={togglePlayPause}
              aria-label={isPlaying ? 'Pause video' : 'Play video'}
              className={`pointer-events-auto h-16 w-16 rounded-full bg-black/65 hover:bg-black/80 border border-white/25 text-white flex items-center justify-center backdrop-blur-sm cursor-pointer transition-all duration-200 ${
                controlsVisible || !isPlaying ? 'opacity-100 scale-100' : 'opacity-0 scale-90 pointer-events-none'
              }`}
            >
              {isPlaying ? (
                <Pause className="w-7 h-7 fill-current" />
              ) : (
                <Play className="w-7 h-7 fill-current ml-0.5" />
              )}
            </button>
          )}
        </div>

        {/* Bottom playback controls */}
        <div
          onClick={(e) => e.stopPropagation()}
          className={`absolute bottom-0 inset-x-0 z-20 px-4 pt-8 pb-[max(1.25rem,env(safe-area-inset-bottom))] bg-gradient-to-t from-black/90 via-black/55 to-transparent space-y-2.5 transition-opacity duration-200 ${
            controlsVisible || menuOpen || errorMsg ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          {/* Progress / Seek bar with buffered indicator */}
          <div className="relative h-6 flex items-center">
            <div className="w-full h-1.5 rounded-full bg-white/20 overflow-hidden relative pointer-events-none">
              <div
                className="absolute inset-y-0 left-0 bg-white/35 transition-[width] duration-200"
                style={{ width: `${bufferedPct}%` }}
              />
              <div
                className="absolute inset-y-0 left-0 bg-white"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <input
              type="range"
              aria-label="Seek video"
              min={0}
              max={duration > 0 ? duration : 0}
              step={0.1}
              value={Math.min(currentTime, duration > 0 ? duration : 0)}
              onChange={(e) => handleSeek(Number(e.target.value))}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={togglePlayPause}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="h-10 w-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </button>
              <span className="text-xs font-mono-tabular text-white/90">
                {formatDuration(currentTime)} <span className="text-white/45">/</span>{' '}
                {formatDuration(duration)}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="hidden sm:flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsMuted((m) => !m)}
                  aria-label={isMuted || volume === 0 ? 'Unmute video' : 'Mute video'}
                  className="h-9 w-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
                >
                  {isMuted || volume === 0 ? (
                    <VolumeX className="w-4 h-4" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                </button>
                <input
                  type="range"
                  aria-label="Volume"
                  min={0}
                  max={1}
                  step={0.05}
                  value={isMuted ? 0 : volume}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setVolume(v);
                    if (v > 0 && isMuted) setIsMuted(false);
                  }}
                  className="w-20 accent-white cursor-pointer"
                />
              </div>

              <button
                type="button"
                onClick={() => setIsMuted((m) => !m)}
                aria-label={isMuted ? 'Unmute video' : 'Mute video'}
                className="sm:hidden h-10 w-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
              >
                {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                aria-label={isNativeFs ? 'Exit fullscreen' : 'Enter fullscreen'}
                className="h-10 w-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
              >
                {isNativeFs ? (
                  <Minimize2 className="w-4 h-4" />
                ) : (
                  <Maximize2 className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Inline Toast Feedback */}
        <AnimatePresence>
          {toastMsg && (
            <motion.div
              key="video-toast"
              initial={reducedMotion ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? undefined : { opacity: 0, y: 10 }}
              className="absolute top-20 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-full bg-white text-black text-xs font-semibold shadow-xl pointer-events-none"
            >
              {toastMsg}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Rounded Premium 3-Dot Action Bottom Sheet */}
        <AnimatePresence>
          {menuOpen && (
            <>
              <motion.div
                key="video-sheet-backdrop"
                initial={reducedMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={reducedMotion ? undefined : { opacity: 0 }}
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuOpen(false);
                }}
                className="absolute inset-0 z-30 bg-black/60 backdrop-blur-[2px]"
              />
              <motion.div
                key="video-sheet"
                role="menu"
                aria-label="Video actions"
                initial={reducedMotion ? false : { y: '100%' }}
                animate={{ y: 0 }}
                exit={reducedMotion ? undefined : { y: '100%' }}
                transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                onClick={(e) => e.stopPropagation()}
                className="absolute bottom-0 inset-x-0 z-40 rounded-t-[28px] bg-[#141418] border-t border-white/15 px-4 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-1.5"
              >
                <div className="w-10 h-1 rounded-full bg-white/25 mx-auto mb-3" />
                <p className="px-2 pb-1 text-xs font-semibold text-white/60 truncate">
                  {session.message.attachment_name || 'Video Options'}
                </p>

                <button
                  type="button"
                  role="menuitem"
                  disabled={busyAction !== null}
                  onClick={() => void handleShare()}
                  className="w-full min-h-[52px] px-4 rounded-2xl bg-white/[0.05] hover:bg-white/[0.11] text-white text-sm font-medium flex items-center gap-3.5 cursor-pointer transition-colors disabled:opacity-50"
                >
                  {busyAction === 'share' ? (
                    <Loader2 className="w-5 h-5 animate-spin text-white/80" />
                  ) : (
                    <Share2 className="w-5 h-5 text-white/85" />
                  )}
                  <span>Share</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  disabled={busyAction !== null}
                  onClick={() => void handleSave()}
                  className="w-full min-h-[52px] px-4 rounded-2xl bg-white/[0.05] hover:bg-white/[0.11] text-white text-sm font-medium flex items-center gap-3.5 cursor-pointer transition-colors disabled:opacity-50"
                >
                  {busyAction === 'save' ? (
                    <Loader2 className="w-5 h-5 animate-spin text-white/80" />
                  ) : (
                    <Download className="w-5 h-5 text-white/85" />
                  )}
                  <span>Save Video</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  disabled={busyAction !== null}
                  onClick={handleForward}
                  className="w-full min-h-[52px] px-4 rounded-2xl bg-white/[0.05] hover:bg-white/[0.11] text-white text-sm font-medium flex items-center gap-3.5 cursor-pointer transition-colors disabled:opacity-50"
                >
                  <Forward className="w-5 h-5 text-white/85" />
                  <span>Forward</span>
                </button>

                <button
                  type="button"
                  onClick={() => setMenuOpen(false)}
                  className="w-full min-h-[46px] mt-2 rounded-2xl bg-transparent hover:bg-white/[0.06] text-white/70 text-sm font-medium cursor-pointer transition-colors"
                >
                  Cancel
                </button>
              </motion.div>
            </>
          )}
        </AnimatePresence>
      </motion.div>
    </AnimatePresence>
  );
};
