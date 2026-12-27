import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Download,
  Forward,
  Loader2,
  Maximize2,
  MoreVertical,
  Pause,
  Play,
  RotateCcw,
  Share2,
  X,
} from 'lucide-react';
import {
  captureVideoThumbnail,
  getCachedVideoThumbnail,
  isSignedUrlLikelyExpired,
} from '../lib/videoMediaCache';
import { saveVideoToDevice, shareVideoMedia } from '../lib/videoActions';
import { refreshSignedMediaUrl } from '../services/flickApi';
import { formatBytes, formatDuration } from '../lib/validation';
import type { Message } from '../types/flick';

export interface VideoFullscreenLaunchPayload {
  message: Message;
  url: string;
  storageRef?: string | null;
  posterUrl?: string | null;
  startTime: number;
  autoPlay: boolean;
  openMenuInitially?: boolean;
  onSyncPlayback?: (time: number, wasPlaying: boolean) => void;
}

interface ChatVideoMessageProps {
  message: Message;
  src: string;
  reducedMotion?: boolean;
  onOpenFullscreen: (payload: VideoFullscreenLaunchPayload) => void;
  onForwardMessage?: (message: Message) => void;
}

const DOUBLE_TAP_WINDOW_MS = 310;

export const ChatVideoMessage: React.FC<ChatVideoMessageProps> = ({
  message,
  src,
  reducedMotion = false,
  onOpenFullscreen,
  onForwardMessage,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastTapAtRef = useRef<number>(0);
  const singleTapTimerRef = useRef<number | null>(null);
  const refreshedOnceRef = useRef<boolean>(false);

  const storageRef = message.attachment_storage_ref ?? null;
  const cacheKey = storageRef || message.id;

  const [inView, setInView] = useState<boolean>(() => typeof IntersectionObserver === 'undefined');
  const [resolvedSrc, setResolvedSrc] = useState<string>(src);
  const [posterUrl, setPosterUrl] = useState<string | null>(() => getCachedVideoThumbnail(cacheKey));
  const [activated, setActivated] = useState<boolean>(false);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isBuffering, setIsBuffering] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(
    message.duration_seconds && message.duration_seconds > 0 ? message.duration_seconds : 0
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState<number>(0);
  const [menuOpen, setMenuOpen] = useState<boolean>(false);
  const [busyAction, setBusyAction] = useState<'share' | 'save' | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  useEffect(() => {
    setResolvedSrc(src);
    refreshedOnceRef.current = false;
    setErrorMsg(null);
  }, [src]);

  useEffect(() => {
    if (message.duration_seconds && message.duration_seconds > 0) {
      setDuration((prev) => (prev > 0 ? prev : message.duration_seconds!));
    }
  }, [message.duration_seconds]);

  // Lazy-load video thumbnail only when bubble is scrolled near viewport
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '220px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Capture a lightweight poster frame once near viewport (abortable & cached)
  useEffect(() => {
    if (!inView || !resolvedSrc || posterUrl) return;
    if (resolvedSrc.startsWith('storage://')) return;
    const ac = new AbortController();
    void captureVideoThumbnail(resolvedSrc, cacheKey, { signal: ac.signal }).then((thumb) => {
      if (!ac.signal.aborted && thumb) {
        setPosterUrl(thumb);
      }
    });
    return () => ac.abort();
  }, [inView, resolvedSrc, cacheKey, posterUrl]);

  // Clean up tap timer on unmount
  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
      }
    };
  }, []);

  const ensureFreshUrl = useCallback(async (force = false): Promise<string> => {
    const shouldRefresh =
      force ||
      resolvedSrc.startsWith('storage://') ||
      isSignedUrlLikelyExpired(resolvedSrc);
    if (!shouldRefresh) return resolvedSrc;

    const refreshed = await refreshSignedMediaUrl(storageRef || resolvedSrc, {
      forceRefresh: force,
    });
    if (refreshed) {
      setResolvedSrc(refreshed);
      return refreshed;
    }
    return resolvedSrc;
  }, [resolvedSrc, storageRef]);

  const handleVideoError = useCallback(async () => {
    setIsPlaying(false);
    setIsBuffering(false);
    if (!refreshedOnceRef.current && (storageRef || resolvedSrc)) {
      refreshedOnceRef.current = true;
      setIsBuffering(true);
      const nextUrl = await ensureFreshUrl(true);
      if (nextUrl && nextUrl !== resolvedSrc) {
        setResolvedSrc(nextUrl);
        setErrorMsg(null);
        setRetryCount((c) => c + 1);
        return;
      }
      setIsBuffering(false);
    }
    setErrorMsg('Video could not be loaded.');
  }, [ensureFreshUrl, resolvedSrc, storageRef]);

  const syncFromFullscreen = useCallback((time: number, wasPlaying: boolean) => {
    setCurrentTime(time);
    const el = videoRef.current;
    if (el) {
      try {
        if (Number.isFinite(time) && time >= 0) {
          el.currentTime = time;
        }
      } catch {
        // Ignore seek failure before metadata loads
      }
      if (wasPlaying) {
        setActivated(true);
        void el.play().catch(() => setIsPlaying(false));
      } else {
        el.pause();
        setIsPlaying(false);
      }
    }
  }, []);

  const launchFullscreen = useCallback(
    (openMenuInitially = false) => {
      const el = videoRef.current;
      const startTime = el && Number.isFinite(el.currentTime) ? el.currentTime : currentTime;
      const wasPlaying = Boolean(el && !el.paused && !el.ended);
      if (el && !el.paused) {
        el.pause();
      }
      setIsPlaying(false);

      onOpenFullscreen({
        message: {
          ...message,
          attachment_url: resolvedSrc,
          attachment_storage_ref: storageRef,
        },
        url: resolvedSrc,
        storageRef,
        posterUrl,
        startTime,
        autoPlay: openMenuInitially ? wasPlaying : true,
        openMenuInitially,
        onSyncPlayback: syncFromFullscreen,
      });
    },
    [currentTime, message, onOpenFullscreen, posterUrl, resolvedSrc, storageRef, syncFromFullscreen]
  );

  const toggleInlinePlay = useCallback(async () => {
    setErrorMsg(null);
    if (!activated) {
      setActivated(true);
      setIsBuffering(true);
      const urlToUse = await ensureFreshUrl(false);
      if (urlToUse !== resolvedSrc) {
        setResolvedSrc(urlToUse);
      }
      window.requestAnimationFrame(() => {
        const v = videoRef.current;
        if (!v) return;
        void v.play().catch(() => {
          setIsBuffering(false);
          setIsPlaying(false);
        });
      });
      return;
    }

    const v = videoRef.current;
    if (!v) return;
    if (v.paused || v.ended) {
      setIsBuffering(true);
      void v.play().catch(() => {
        setIsBuffering(false);
        void handleVideoError();
      });
    } else {
      v.pause();
      setIsPlaying(false);
    }
  }, [activated, ensureFreshUrl, handleVideoError, resolvedSrc]);

  const handleSurfaceTap = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      // Never trigger fullscreen/play when interacting with explicit menu/action buttons
      if ((e.target as HTMLElement)?.closest('[data-video-action="true"]')) {
        return;
      }
      e.stopPropagation();

      const now = Date.now();
      if (now - lastTapAtRef.current < DOUBLE_TAP_WINDOW_MS) {
        lastTapAtRef.current = 0;
        if (singleTapTimerRef.current !== null) {
          window.clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        launchFullscreen(false);
        return;
      }

      lastTapAtRef.current = now;
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
      }
      singleTapTimerRef.current = window.setTimeout(() => {
        singleTapTimerRef.current = null;
        void toggleInlinePlay();
      }, DOUBLE_TAP_WINDOW_MS - 30);
    },
    [launchFullscreen, toggleInlinePlay]
  );

  const handleRetry = useCallback(
    async (e: React.MouseEvent) => {
      e.stopPropagation();
      refreshedOnceRef.current = false;
      setErrorMsg(null);
      setIsBuffering(true);
      setActivated(true);
      const nextUrl = await ensureFreshUrl(true);
      setResolvedSrc(nextUrl);
      setRetryCount((c) => c + 1);
      window.requestAnimationFrame(() => {
        const v = videoRef.current;
        if (v) {
          v.load();
          void v.play().catch(() => {
            setIsBuffering(false);
            setIsPlaying(false);
          });
        }
      });
    },
    [ensureFreshUrl]
  );

  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  return (
    <div
      ref={containerRef}
      role="group"
      aria-label={message.attachment_name || 'Video message'}
      onClick={handleSurfaceTap}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement)?.closest('[data-video-action="true"]')) return;
        e.stopPropagation();
        if (singleTapTimerRef.current !== null) {
          window.clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        lastTapAtRef.current = 0;
        launchFullscreen(false);
      }}
      data-testid={`chat-video-${message.id}`}
      className="relative w-full min-w-[220px] max-w-[320px] rounded-2xl overflow-hidden bg-black border border-white/15 select-none cursor-pointer group"
    >
      {/* Aspect-preserving video/thumbnail stage */}
      <div className="relative aspect-[16/10] w-full bg-black flex items-center justify-center overflow-hidden">
        {posterUrl && (!activated || !isPlaying) && (
          <img
            src={posterUrl}
            alt={message.attachment_name || 'Video thumbnail'}
            className="absolute inset-0 w-full h-full object-cover"
          />
        )}

        {inView && activated && !errorMsg && (
          <video
            key={`${resolvedSrc}-${retryCount}`}
            ref={videoRef}
            src={resolvedSrc}
            poster={posterUrl ?? undefined}
            playsInline
            preload="metadata"
            onLoadedMetadata={(e) => {
              const vid = e.currentTarget;
              if (Number.isFinite(vid.duration) && vid.duration > 0) {
                setDuration(vid.duration);
              }
              if (currentTime > 0 && currentTime < (vid.duration || Infinity)) {
                try {
                  vid.currentTime = currentTime;
                } catch {
                  // Ignore
                }
              }
            }}
            onTimeUpdate={(e) => {
              setCurrentTime(e.currentTarget.currentTime || 0);
            }}
            onWaiting={() => setIsBuffering(true)}
            onCanPlay={() => setIsBuffering(false)}
            onPlaying={() => {
              setIsBuffering(false);
              setIsPlaying(true);
              setErrorMsg(null);
            }}
            onPause={() => setIsPlaying(false)}
            onEnded={() => {
              setIsPlaying(false);
              setCurrentTime(0);
            }}
            onError={() => void handleVideoError()}
            className="w-full h-full object-cover bg-black"
          />
        )}

        {/* Dark subtle scrim when paused/thumbnail */}
        {(!isPlaying || !activated || errorMsg) && (
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-black/40 pointer-events-none" />
        )}

        {/* Top action bar: Fullscreen + 3-dot menu (never triggers fullscreen accidentally on 3-dot) */}
        <div className="absolute top-2 right-2 flex items-center gap-1.5 z-10">
          <button
            type="button"
            data-video-action="true"
            aria-label="Open video fullscreen"
            onClick={(e) => {
              e.stopPropagation();
              launchFullscreen(false);
            }}
            className="h-8 w-8 rounded-full bg-black/65 hover:bg-black/85 border border-white/15 text-white flex items-center justify-center backdrop-blur-sm cursor-pointer transition-colors"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            data-video-action="true"
            aria-label="Video options"
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen(true);
            }}
            className="h-8 w-8 rounded-full bg-black/65 hover:bg-black/85 border border-white/15 text-white flex items-center justify-center backdrop-blur-sm cursor-pointer transition-colors"
          >
            <MoreVertical className="w-4 h-4" />
          </button>
        </div>

        {/* Center Play / Pause / Buffering / Error overlay */}
        {errorMsg ? (
          <div className="relative z-10 flex flex-col items-center gap-2 px-4 text-center">
            <AlertCircle className="w-6 h-6 text-[#FF3333]" />
            <p className="text-[11px] font-medium text-white/90">{errorMsg}</p>
            <button
              type="button"
              data-video-action="true"
              onClick={(e) => void handleRetry(e)}
              className="min-h-[34px] px-3 rounded-full bg-white text-black text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-zinc-200 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Retry
            </button>
          </div>
        ) : (
          <div
            className={`relative z-10 h-12 w-12 rounded-full bg-black/70 border border-white/25 text-white flex items-center justify-center backdrop-blur-sm ${
              reducedMotion ? '' : 'transition-transform group-hover:scale-105'
            } ${isPlaying && !isBuffering ? 'opacity-0 group-hover:opacity-100' : 'opacity-100'}`}
          >
            {isBuffering ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : isPlaying ? (
              <Pause className="w-5 h-5 fill-current" />
            ) : (
              <Play className="w-5 h-5 fill-current ml-0.5" />
            )}
          </div>
        )}

        {/* Bottom metadata badges + slim progress bar */}
        <div className="absolute bottom-0 inset-x-0 z-10 px-2.5 pb-2 pt-3 flex items-center justify-between gap-2 pointer-events-none">
          <div className="inline-flex items-center gap-1.5 text-[10px] font-mono-tabular text-white/90 bg-black/60 border border-white/10 rounded-full px-2 py-0.5 backdrop-blur-sm">
            <span>{duration > 0 ? formatDuration(isPlaying ? currentTime : duration) : 'Video'}</span>
            {message.attachment_size ? (
              <>
                <span className="text-white/40">·</span>
                <span>{formatBytes(message.attachment_size)}</span>
              </>
            ) : null}
          </div>
          {!isPlaying && !errorMsg && (
            <span className="text-[10px] font-medium text-white/80 bg-black/55 rounded-full px-2 py-0.5 backdrop-blur-sm">
              Double-tap
            </span>
          )}
        </div>

        {activated && progressPct > 0 && (
          <div className="absolute bottom-0 inset-x-0 h-[3px] bg-white/20 z-20 pointer-events-none">
            <div
              className="h-full bg-white transition-[width] duration-150"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}
      </div>

      {actionNotice && (
        <div
          data-video-action="true"
          className="px-3 py-1.5 bg-[#141418] border-t border-white/10 text-[11px] text-white/90 text-center"
        >
          {actionNotice}
        </div>
      )}

      {menuOpen && (
        <div
          data-video-action="true"
          className="fixed inset-0 z-[98] bg-black/60 backdrop-blur-[2px] flex items-end justify-center"
          onClick={(e) => {
            e.stopPropagation();
            setMenuOpen(false);
          }}
        >
          <div
            role="menu"
            aria-label="Video actions"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-t-[28px] bg-[#141418] border-t border-white/15 px-4 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-1.5"
          >
            <div className="flex items-center justify-between px-2 pb-1">
              <p className="text-xs font-semibold text-white/70 truncate">
                {message.attachment_name || 'Video Options'}
              </p>
              <button
                type="button"
                aria-label="Close video options"
                onClick={() => setMenuOpen(false)}
                className="h-8 w-8 rounded-full hover:bg-white/10 text-white/70 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              role="menuitem"
              disabled={busyAction !== null}
              onClick={() => {
                setBusyAction('share');
                void (async () => {
                  try {
                    const url = await ensureFreshUrl(false);
                    const res = await shareVideoMedia({
                      url,
                      title: message.attachment_name || 'FLICK CHAT Video',
                      fileName: message.attachment_name,
                    });
                    if (!res.cancelled && res.message) {
                      setActionNotice(res.message);
                      window.setTimeout(() => setActionNotice(null), 2600);
                    }
                    if (res.ok) setMenuOpen(false);
                  } finally {
                    setBusyAction(null);
                  }
                })();
              }}
              className="w-full min-h-[50px] px-4 rounded-2xl bg-white/[0.05] hover:bg-white/[0.11] text-white text-sm font-medium flex items-center gap-3.5 cursor-pointer disabled:opacity-50"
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
              onClick={() => {
                setBusyAction('save');
                void (async () => {
                  try {
                    const url = await ensureFreshUrl(false);
                    const res = await saveVideoToDevice({
                      url,
                      storageRef,
                      fileName: message.attachment_name,
                    });
                    if (!res.cancelled && res.message) {
                      setActionNotice(res.message);
                      window.setTimeout(() => setActionNotice(null), 2600);
                    }
                    if (res.ok) setMenuOpen(false);
                  } finally {
                    setBusyAction(null);
                  }
                })();
              }}
              className="w-full min-h-[50px] px-4 rounded-2xl bg-white/[0.05] hover:bg-white/[0.11] text-white text-sm font-medium flex items-center gap-3.5 cursor-pointer disabled:opacity-50"
            >
              {busyAction === 'save' ? (
                <Loader2 className="w-5 h-5 animate-spin text-white/80" />
              ) : (
                <Download className="w-5 h-5 text-white/85" />
              )}
              <span>Save Video</span>
            </button>

            {onForwardMessage && (
              <button
                type="button"
                role="menuitem"
                disabled={busyAction !== null}
                onClick={() => {
                  setMenuOpen(false);
                  onForwardMessage({
                    ...message,
                    attachment_url: resolvedSrc,
                    attachment_storage_ref: storageRef,
                  });
                }}
                className="w-full min-h-[50px] px-4 rounded-2xl bg-white/[0.05] hover:bg-white/[0.11] text-white text-sm font-medium flex items-center gap-3.5 cursor-pointer disabled:opacity-50"
              >
                <Forward className="w-5 h-5 text-white/85" />
                <span>Forward</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
