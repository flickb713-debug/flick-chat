import React, { useEffect, useRef, useState } from 'react';
import { isSafeMediaUrl } from '../lib/validation';
import type { UserStatus } from '../types/flick';
import {
  AnimatedAvatarDecoration,
  isSupportedDecorationId,
} from './AnimatedAvatarDecoration';

interface AvatarProps {
  src?: string | null;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl';
  fitWithinPx?: number;
  shape?: 'rounded' | 'circle';
  status?: UserStatus;
  showStatus?: boolean;
  ring?: boolean;
  decorationId?: string | null;
  animatedDecoration?: boolean;
  className?: string;
}

const SIZE_MAP: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'w-7 h-7 text-[11px]',
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-14 h-14 text-base',
  xl: 'w-20 h-20 text-xl',
  '2xl': 'w-28 h-28 sm:w-32 sm:h-32 text-3xl',
};

const STATUS_COLOR: Record<UserStatus, string> = {
  online: 'bg-white',
  away: 'bg-[#B3B3B3]',
  dnd: 'bg-[#FF3333]',
  offline: 'bg-[#525252]',
};

export const Avatar: React.FC<AvatarProps> = (props) => {
  if (isSupportedDecorationId(props.decorationId)) {
    return (
      <AnimatedAvatarDecoration
        avatarUrl={props.src}
        decorationId={props.decorationId}
        size={props.size}
        fitWithinPx={props.fitWithinPx}
        animated={props.animatedDecoration ?? true}
        name={props.name}
        shape={props.shape}
        status={props.status}
        showStatus={props.showStatus}
        ring={props.ring}
        className={props.className}
      />
    );
  }
  return <BaseAvatar {...props} />;
};

const loadedAvatarUrlCache = new Set<string>();

const BaseAvatar: React.FC<AvatarProps> = ({
  src,
  name,
  size = 'md',
  shape = 'rounded',
  status,
  showStatus = false,
  ring = false,
  className = '',
}) => {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(() =>
    Boolean(src && isSafeMediaUrl(src) && loadedAvatarUrlCache.has(src))
  );
  const imgRef = useRef<HTMLImageElement | null>(null);

  const safeSrc = !failed && isSafeMediaUrl(src) ? src! : null;

  useEffect(() => {
    setFailed(false);
    setLoaded(Boolean(src && isSafeMediaUrl(src) && loadedAvatarUrlCache.has(src)));
  }, [src]);

  useEffect(() => {
    const img = imgRef.current;
    if (safeSrc && img && img.complete && img.naturalWidth > 0) {
      loadedAvatarUrlCache.add(safeSrc);
      setLoaded(true);
    }
  }, [safeSrc]);

  const initials = (name || 'F')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  const radiusClass = shape === 'circle' ? 'rounded-full' : 'rounded-xl';

  return (
    <div className={`relative inline-flex shrink-0 ${className}`}>
      <div
        className={`relative ${SIZE_MAP[size]} ${radiusClass} overflow-hidden flex items-center justify-center font-display font-bold text-white light:text-[#0A0A0B] bg-[#111111] light:bg-[#EDEDF0] ${
          ring
            ? 'border-2 border-white light:border-[#0A0A0B]'
            : 'border border-[#292929] light:border-black/15'
        }`}
      >
        <span
          aria-hidden="true"
          className={`select-none transition-opacity duration-200 ${
            safeSrc && loaded ? 'opacity-0' : 'opacity-100'
          }`}
        >
          {initials || 'FC'}
        </span>

        {safeSrc && !loaded && (
          <span
            aria-hidden="true"
            className="absolute inset-0 fc-skeleton opacity-45 pointer-events-none"
          />
        )}

        {safeSrc && (
          <img
            ref={imgRef}
            src={safeSrc}
            alt={name}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onLoad={() => {
              if (safeSrc) loadedAvatarUrlCache.add(safeSrc);
              setLoaded(true);
            }}
            onError={() => {
              if (safeSrc) loadedAvatarUrlCache.delete(safeSrc);
              setFailed(true);
              setLoaded(false);
            }}
            className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-200 ${
              loaded ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )}
      </div>

      {showStatus && status && (
        <span
          title={`Status: ${status}`}
          aria-label={`Status ${status}`}
          className={`absolute ${
            shape === 'circle' ? 'bottom-1 right-1' : '-bottom-0.5 -right-0.5'
          } w-3.5 h-3.5 rounded-full border-2 border-black light:border-white ${STATUS_COLOR[status]}`}
        />
      )}
    </div>
  );
};
