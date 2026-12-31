import React, { useState } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';

/**
 * Unified monochrome FLICK CHAT loading system.
 * Subtle black-and-white animations, motion-reduce safe, zero oversized spinners.
 */

export const ButtonLoader: React.FC<{
  inverted?: boolean;
  className?: string;
  label?: string;
}> = ({ inverted = false, className = '', label = 'Loading' }) => (
  <span
    role="status"
    aria-label={label}
    className={`inline-block h-3.5 w-3.5 shrink-0 rounded-full border-[1.75px] animate-spin motion-reduce:animate-pulse ${
      inverted
        ? 'border-black/20 border-t-black'
        : 'border-white/25 border-t-white'
    } ${className}`}
  />
);

export const PollCardSkeleton: React.FC<{ compact?: boolean }> = ({ compact = false }) => (
  <div
    aria-busy="true"
    aria-label="Loading poll"
    className={`w-full ${compact ? '' : 'max-w-md'} rounded-2xl border border-white/12 bg-[#0D0D0D] p-4 space-y-3.5`}
  >
    <div className="flex items-start gap-3">
      <div className="h-11 w-11 shrink-0 rounded-xl bg-white/[0.07] animate-pulse" />
      <div className="flex-1 space-y-2 pt-0.5">
        <div className="h-3.5 w-2/3 rounded-md bg-white/[0.09] animate-pulse" />
        <div className="h-2.5 w-1/2 rounded-md bg-white/[0.05] animate-pulse" />
      </div>
    </div>
    <div className="space-y-2">
      <div className="h-10 rounded-xl border border-white/[0.06] bg-white/[0.04] animate-pulse" />
      <div className="h-10 rounded-xl border border-white/[0.06] bg-white/[0.04] animate-pulse" />
    </div>
    <div className="flex items-center justify-between border-t border-white/10 pt-3">
      <div className="h-3 w-24 rounded-md bg-white/[0.06] animate-pulse" />
      <div className="h-8 w-24 rounded-xl bg-white/[0.1] animate-pulse" />
    </div>
  </div>
);

export const ServerLogoLoader: React.FC<{
  size?: number;
  className?: string;
}> = ({ size = 36, className = '' }) => (
  <div
    aria-hidden="true"
    style={{ width: size, height: size }}
    className={`rounded-xl border border-white/10 bg-white/[0.06] animate-pulse shrink-0 ${className}`}
  />
);

export const EmojiPickerLoader: React.FC<{ count?: number }> = ({ count = 18 }) => (
  <div
    aria-busy="true"
    aria-label="Loading emojis"
    className="grid grid-cols-6 gap-1.5 py-2"
  >
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        className="h-9 w-full rounded-lg bg-white/[0.06] animate-pulse"
      />
    ))}
  </div>
);

export const ImagePlaceholder: React.FC<{
  src: string;
  alt: string;
  className?: string;
  imgClassName?: string;
  fallback?: React.ReactNode;
}> = ({ src, alt, className = '', imgClassName = '', fallback = null }) => {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div className={`flex items-center justify-center bg-white/[0.06] text-white/50 ${className}`}>
        {fallback}
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden bg-white/[0.05] ${className}`}>
      {!loaded && (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-white/[0.07] animate-pulse"
        />
      )}
      <img
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
        className={`h-full w-full transition-opacity duration-200 ${
          loaded ? 'opacity-100' : 'opacity-0'
        } ${imgClassName}`}
      />
    </div>
  );
};

export const FullPageLoader: React.FC<{ label?: string; className?: string }> = ({
  label = 'Loading…',
  className = '',
}) => (
  <div
    role="status"
    aria-live="polite"
    className={`flex min-h-[260px] w-full flex-col items-center justify-center gap-3 p-6 text-white ${className}`}
  >
    <span className="h-7 w-7 rounded-full border-2 border-white/15 border-t-white animate-spin motion-reduce:animate-pulse" />
    <span className="text-xs font-medium tracking-wide text-white/55">{label}</span>
  </div>
);

export const InlineRetryError: React.FC<{
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  compact?: boolean;
}> = ({ message, onRetry, retryLabel = 'Retry', compact = false }) => (
  <div
    role="alert"
    className={`flex items-center justify-between gap-3 rounded-2xl border border-white/15 bg-[#111111] ${
      compact ? 'px-3 py-2 text-[11px]' : 'px-4 py-3 text-xs'
    } text-white/85`}
  >
    <div className="flex min-w-0 items-center gap-2">
      <AlertCircle className="h-4 w-4 shrink-0 text-white/70" />
      <span className="truncate">{message}</span>
    </div>
    {onRetry && (
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-white px-2.5 py-1.5 text-[11px] font-bold text-black hover:bg-neutral-200 cursor-pointer"
      >
        <RefreshCw className="h-3 w-3" />
        {retryLabel}
      </button>
    )}
  </div>
);
