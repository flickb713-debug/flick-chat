import React, { useState } from 'react';
import { BarChart2 } from 'lucide-react';
import type { PollIconKind } from '../../types/flick';

export function isSafePollIconUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) return trimmed;
  return null;
}

export interface PollIconDisplayProps {
  iconEmoji?: string | null;
  iconUrl?: string | null;
  iconKind?: PollIconKind | null;
  alt?: string;
  sizeClass?: string;
  textClass?: string;
  className?: string;
}

/**
 * Renders any poll icon (basic emoji character, server custom emoji image, or uploaded custom icon).
 * Gracefully falls back to emoji/icon if a deleted server emoji or image fails to load.
 */
export const PollIconDisplay: React.FC<PollIconDisplayProps> = ({
  iconEmoji,
  iconUrl,
  alt = 'Poll icon',
  sizeClass = 'h-11 w-11',
  textClass = 'text-xl',
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const safeUrl = !imgFailed ? isSafePollIconUrl(iconUrl) : null;

  if (safeUrl) {
    return (
      <div
        className={`relative flex ${sizeClass} shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/15 bg-black ${className}`}
      >
        <img
          src={safeUrl}
          alt={alt}
          loading="lazy"
          decoding="async"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  const label = (iconEmoji || '').trim();
  return (
    <div
      className={`flex ${sizeClass} shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/5 ${textClass} ${className}`}
    >
      {label ? <span role="img" aria-label={alt}>{label}</span> : <BarChart2 className="h-5 w-5 text-white/70" />}
    </div>
  );
};

export default PollIconDisplay;
