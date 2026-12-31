import React, { useEffect, useRef, useState } from 'react';
import { perfDiagnostics } from '../lib/perfDiagnostics';

export type MediaAssetKind = 'emoji' | 'sticker' | 'server_icon' | 'decoration' | 'attachment';

export interface MediaAssetRendererProps {
  src?: string | null;
  alt: string;
  kind: MediaAssetKind;
  className?: string;
  imgClassName?: string;
  eager?: boolean;
  fallbackLabel?: string;
  fallbackIcon?: React.ReactNode;
  onError?: () => void;
}

const DEFAULT_CONTAINER_CLASSES: Record<MediaAssetKind, string> = {
  emoji: 'w-6 h-6 inline-flex align-middle',
  sticker: 'w-32 h-32 inline-flex',
  server_icon: 'w-3.5 h-3.5 rounded-[3px] inline-flex',
  decoration: 'w-full h-full inline-flex',
  attachment: 'max-w-full max-h-64 inline-flex rounded-xl',
};

const DEFAULT_IMG_CLASSES: Record<MediaAssetKind, string> = {
  emoji: 'w-full h-full object-contain select-none',
  sticker: 'w-full h-full object-contain select-none',
  server_icon: 'w-full h-full object-contain select-none',
  decoration: 'w-full h-full object-contain pointer-events-none select-none',
  attachment: 'w-full h-full object-cover rounded-xl',
};

function isSafeRenderableSrc(raw?: string | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  if (/^(https?:\/\/|data:image\/)/i.test(trimmed)) return trimmed;
  return '';
}

/**
 * Reusable global media renderer for Web & Android WebView.
 * - Preserves PNG/WebP transparency and aspect ratio (object-contain for icons/emojis/stickers/decorations).
 * - Checks imgRef.current.complete && naturalWidth > 0 to avoid stuck opacity-0 on cached WebView images.
 * - Shows a subtle shimmer while loading and a clean, non-blank fallback when missing or broken.
 */
export const MediaAssetRenderer: React.FC<MediaAssetRendererProps> = ({
  src,
  alt,
  kind,
  className,
  imgClassName,
  eager = false,
  fallbackLabel,
  fallbackIcon,
  onError,
}) => {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const cleanSrc = isSafeRenderableSrc(src);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    if (!cleanSrc) {
      setLoaded(false);
      return;
    }
    const el = imgRef.current;
    if (el && el.complete) {
      if (el.naturalWidth > 0) {
        setLoaded(true);
        return;
      }
      setFailed(true);
      return;
    }
    setLoaded(false);
    const timeoutId = window.setTimeout(() => {
      const current = imgRef.current;
      if (current && current.complete && current.naturalWidth > 0) {
        setLoaded(true);
      } else {
        setFailed(true);
      }
    }, 6500);
    return () => window.clearTimeout(timeoutId);
  }, [cleanSrc]);

  const containerCls = className ?? DEFAULT_CONTAINER_CLASSES[kind];
  const resolvedImgCls = imgClassName ?? DEFAULT_IMG_CLASSES[kind];

  if (!cleanSrc || failed) {
    if (kind === 'decoration') return null;
    if (fallbackIcon !== undefined) {
      return (
        <span
          aria-label={alt}
          title={alt}
          className={`relative items-center justify-center shrink-0 ${containerCls}`}
        >
          {fallbackIcon}
        </span>
      );
    }
    const shortFallback =
      fallbackLabel ??
      (kind === 'emoji'
        ? `:${alt.replace(/^:|:$/g, '').slice(0, 6)}:`
        : kind === 'sticker'
        ? alt.replace(/^:|:$/g, '').slice(0, 14) || 'Sticker'
        : '');

    if (kind === 'server_icon') {
      return null;
    }

    return (
      <span
        aria-label={alt}
        title={alt}
        data-media-kind={kind}
        data-media-fallback="true"
        className={`relative items-center justify-center shrink-0 rounded-md bg-[#1A1A1F] border border-white/15 text-[#A1A1AA] font-mono leading-none px-1 ${
          kind === 'emoji' ? 'text-[9px]' : 'text-[11px] text-center'
        } ${containerCls}`}
      >
        <span className="truncate max-w-full">{shortFallback}</span>
      </span>
    );
  }

  return (
    <span
      data-media-kind={kind}
      className={`relative items-center justify-center shrink-0 ${containerCls}`}
    >
      {!loaded && (
        <span
          aria-hidden="true"
          className="absolute inset-0 rounded-md bg-white/10 animate-pulse"
        />
      )}
      <img
        ref={imgRef}
        src={cleanSrc}
        alt={alt}
        loading={eager || kind === 'server_icon' ? 'eager' : 'lazy'}
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={() => setLoaded(true)}
        onError={() => {
          perfDiagnostics.recordImageFailure(cleanSrc, kind);
          if (import.meta.env.DEV) {
            console.warn('[FLICK MediaDiag] Asset failed to load', {
              kind,
              alt,
              src: cleanSrc.slice(0, 160),
            });
          }
          setFailed(true);
          onError?.();
        }}
        className={`${resolvedImgCls} transition-opacity duration-150 ${
          loaded ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </span>
  );
};
